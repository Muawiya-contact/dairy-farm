import { afterEach, expect, it, vi } from "vitest";
import { loadHerdPickerPage } from "@/lib/animal-workspace";
import { getSupabase } from "@/lib/supabase";

vi.mock("@/lib/supabase", () => ({ getSupabase: vi.fn() }));

afterEach(() => vi.clearAllMocks());

it("searches the weight picker on the server and requests only the first matching page", async () => {
  const storageFrom = vi.fn();
  const rpc = vi.fn().mockResolvedValue({
    data: { rows: [{ id: "animal-104", tag: "104", photo_path: "104/photo.jpg", photo_thumb_path: "104/thumb.jpg" }], total: 4_500, herdSize: 5_000, average: null, gained: 0, lost: 0, types: {}, statuses: {} },
    error: null,
  });
  vi.mocked(getSupabase).mockReturnValue({ rpc, storage: { from: storageFrom } } as unknown as ReturnType<typeof getSupabase>);

  const result = await loadHerdPickerPage(" 104 ");

  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("animal_workspace", {
    p_search: "104", p_sort: "tag", p_tab: "", p_status: "", p_species: "", p_sexes: [],
    p_min_age: null, p_max_age: null, p_page: 1, p_weights: false,
  });
  expect(result.total).toBe(4_500);
  expect(result.rows).toHaveLength(1);
  expect(storageFrom).not.toHaveBeenCalled();
});
