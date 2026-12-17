import { describe, expect, it } from "vitest";
import { inventoryLotTotalRow, inventoryLotTotalsByUnit } from "@/lib/inventory-report";
import type { InventoryReportLot } from "@/lib/farm-inventory";

const lot = (overrides: Partial<InventoryReportLot> = {}): InventoryReportLot => ({
  lot_id: "00000000-0000-4000-8000-000000000001",
  item_id: "00000000-0000-4000-8000-000000000002",
  item_name: "Chokar",
  category_id: "00000000-0000-4000-8000-000000000003",
  category_name: "Animal feed",
  base_unit: "kg",
  received_date: "2026-12-01",
  batch_code: "LOT-1",
  expiry_date: "2027-01-01",
  is_legacy: false,
  received_quantity: 10,
  used_quantity: 3,
  wasted_quantity: 1,
  remaining_quantity: 6,
  usable_quantity: 6,
  expired_quantity: 0,
  minimum_stock: 2,
  alert_status: "ok",
  matched_count: 2,
  remaining_by_unit: { kg: 12, litre: 4 },
  ...overrides,
});

describe("inventory batch report totals", () => {
  it("uses the server total across all filtered pages instead of summing one page", () => {
    expect([...inventoryLotTotalsByUnit([lot(), lot({ lot_id: "page-2", remaining_quantity: 6 })])])
      .toEqual([["kg", 12], ["litre", 4]]);
  });

  it("sums each unit separately when a server total is unavailable", () => {
    const first = lot({ remaining_by_unit: null, remaining_quantity: 6 });
    const second = lot({ lot_id: "lot-2", remaining_by_unit: null, remaining_quantity: 4 });
    const litre = lot({ lot_id: "lot-3", base_unit: "litre", remaining_by_unit: null, remaining_quantity: 3 });
    expect([...inventoryLotTotalsByUnit([first, second, litre])]).toEqual([["kg", 10], ["litre", 3]]);
  });

  it("builds a labeled total row for the export conclusion", () => {
    expect(inventoryLotTotalRow([lot()])).toMatchObject({
      item_name: "Kul (2 batch)",
      remaining_quantity: "12 kg · 4 litre",
      is_total: true,
    });
    expect(inventoryLotTotalRow([])).toBeNull();
  });
});
