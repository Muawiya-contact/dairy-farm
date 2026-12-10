import { afterEach, expect, it, vi } from "vitest";
import type { HistoricalTemplateRow } from "../../src/lib/historical-template-import";
import { friendlyError } from "../../src/lib/errors";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../src/lib/supabase", () => ({ getSupabase: () => ({ rpc }) }));

import { saveHistoricalTemplateRows } from "../../src/lib/historical-records";

afterEach(() => rpc.mockReset());

it("shows the historical source conflict instead of a generic save error", async () => {
  rpc.mockResolvedValue({ data: null, error: { message: "IMPORT_SOURCE_CONFLICT" } });

  const result = await saveHistoricalTemplateRows([{} as HistoricalTemplateRow]).catch((error: unknown) => error);

  expect(result).toBeInstanceOf(RangeError);
  expect(friendlyError(result)).toContain("Yeh record_id pehle mukhtalif maloomat ke sath import hua tha.");
});
