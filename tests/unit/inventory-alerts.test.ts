import { describe, expect, it } from "vitest";
import { inventoryRiskTransitions, type InventoryAlert } from "@/lib/farm-inventory";

const itemId = "00000000-0000-4000-8000-000000000001";
const makeAlert = (overrides: Partial<InventoryAlert> = {}): InventoryAlert => ({
  alert_id: "stock:expiry:00000000-0000-4000-8000-000000000001:1",
  item_id: itemId,
  item_name: "Chokar",
  base_unit: "kg",
  alert_kind: "expiry_soon",
  severity: "warning",
  total_stock: 14,
  usable_stock: 14,
  expired_stock: 0,
  minimum_stock: 10,
  nearest_expiry: "2026-12-28",
  nearest_expiry_lot: "LOT-1",
  nearest_state: "expiring",
  expiring_quantity: 2,
  expired_lots: 0,
  expiring_lots: 1,
  is_read: false,
  started_at: "2026-12-13T12:00:00Z",
  ...overrides,
});

describe("inventory risk alert transitions", () => {
  it("only signals a newly crossed low-stock threshold", () => {
    const before = [makeAlert()];
    const after = [makeAlert({ alert_kind: "low_stock", alert_id: "stock:low:item:1", usable_stock: 7, total_stock: 7 })];
    expect(inventoryRiskTransitions(before, after, [itemId])).toEqual([itemId]);
    expect(inventoryRiskTransitions(after, after, [itemId])).toEqual([]);
  });

  it("signals usable stock reaching zero even when an expiry alert already existed", () => {
    const before = [makeAlert({ usable_stock: 1, total_stock: 4, expired_stock: 3 })];
    const after = [makeAlert({ alert_kind: "out_of_stock", alert_id: "stock:empty:item:1", usable_stock: 0, total_stock: 0 })];
    expect(inventoryRiskTransitions(before, after, [itemId])).toEqual([itemId]);
  });

  it("signals a new empty-stock episode when no prior alert was active", () => {
    const after = [makeAlert({ alert_kind: "out_of_stock", alert_id: "stock:empty:item:1", usable_stock: 0, total_stock: 0 })];
    expect(inventoryRiskTransitions([], after, [itemId])).toEqual([itemId]);
  });

  it("signals newly expired lots, but not an unchanged expired state", () => {
    const before = [makeAlert({ expired_lots: 1, expired_stock: 2 })];
    const after = [makeAlert({ expired_lots: 2, expired_stock: 3 })];
    expect(inventoryRiskTransitions(before, after, [itemId])).toEqual([itemId]);
    expect(inventoryRiskTransitions(after, after, [itemId])).toEqual([]);
  });

  it("does not create a save-time warning for purchase/recovery or missing snapshots", () => {
    const low = [makeAlert({ alert_kind: "low_stock", alert_id: "stock:low:item:1", usable_stock: 7 })];
    const recovered = [makeAlert({ usable_stock: 16, total_stock: 16 })];
    expect(inventoryRiskTransitions(low, recovered, [itemId])).toEqual([]);
    expect(inventoryRiskTransitions(undefined, low, [itemId])).toEqual([]);
  });

  it("returns unique transitioned item ids only", () => {
    const before = [makeAlert(), makeAlert({ item_id: "item-2", alert_id: "stock:expiry:item-2:1" })];
    const after = [
      makeAlert({ alert_kind: "low_stock", alert_id: "stock:low:item:1", usable_stock: 7 }),
      makeAlert({ item_id: "item-2", alert_id: "stock:low:item-2:1", alert_kind: "low_stock", usable_stock: 7 }),
    ];
    expect(inventoryRiskTransitions(before, after, [itemId, itemId, "item-2"])).toEqual([itemId, "item-2"]);
  });
});
