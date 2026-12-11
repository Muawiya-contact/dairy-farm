import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const query = { update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() };
  query.update.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.select.mockReturnValue(query);
  return { query, remove: vi.fn() };
});

vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({
  from: () => mocks.query, storage: { from: () => ({ remove: mocks.remove }) },
}) }));

import { removeAnimalPhoto } from "@/lib/animal-photos";

const animal = {
  id: "11111111-1111-4111-8111-111111111111",
  updated_at: "v1",
  photo_path: "old/path.jpg",
  photo_thumb_path: "old/thumb/path.jpg",
};

afterEach(() => vi.clearAllMocks());

describe("private animal photo removal", () => {
  it("clears both paths before removing both private files", async () => {
    mocks.query.maybeSingle.mockResolvedValue({ data: { id: animal.id }, error: null });
    mocks.remove.mockResolvedValue({ error: null });
    await expect(removeAnimalPhoto(animal)).resolves.toEqual({ cleanupWarning: false, photoPath: null });
    expect(mocks.query.update).toHaveBeenCalledWith({ photo_path: null, photo_thumb_path: null });
    expect(mocks.remove).toHaveBeenCalledWith([animal.photo_path, animal.photo_thumb_path]);
  });

  it("retains both files when a concurrent update makes this removal stale", async () => {
    mocks.query.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(removeAnimalPhoto(animal)).rejects.toThrow("ANIMAL_STALE");
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("reports a cleanup warning when storage throws after clearing the record", async () => {
    mocks.query.maybeSingle.mockResolvedValue({ data: { id: animal.id }, error: null });
    mocks.remove.mockRejectedValue(new Error("temporary storage failure"));
    await expect(removeAnimalPhoto(animal)).resolves.toEqual({ cleanupWarning: true, photoPath: null });
  });
});
