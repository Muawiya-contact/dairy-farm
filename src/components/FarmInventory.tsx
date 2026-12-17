"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { amount, farmToday, money, shortDate } from "@/lib/farm-data";
import {
  createInventoryCategory, createInventoryItem, getInventoryHistory, getInventoryStock,
  getInventoryItems, getInventoryReportSummary, getInventoryActivity, getInventoryLotBalances, getInventoryReportLots, assignLegacyStockToLot, INVENTORY_UNITS, INVENTORY_UNIT_LABEL, loadInventorySetup,
  recordInventoryAdjustment, recordInventoryPurchase, recordInventoryUsage,
  updateInventoryCategory, updateInventoryItem,
  inventoryRiskTransitions, type InventoryAlert, type InventoryCategory, type InventoryItem, type InventoryStock, type InventoryUnit, type InventoryLotBalance,
} from "@/lib/farm-inventory";
import { INVENTORY_ALERTS_QUERY_KEY } from "@/lib/farm-inventory";
import { friendlyError } from "@/lib/errors";
import { Panel } from "./ui";
import { BoxesIcon, ChartIcon, PlusIcon, SearchIcon } from "./icons";
import { CalendarIcon, CartIcon, ClockIcon, EditIcon, GridIcon, LayersIcon, RefreshIcon, SwapIcon, WarningIcon, MoreIcon, ValueIcon } from "./InventoryIcons";
import styles from "./FarmInventory.module.css";
import { FarmLoading } from "./FarmDashboard";
import { SaveErrorDialog } from "./SaveErrorDialog";
import InventoryStocktake from "./InventoryStocktake";
import { can, useFarmAccess } from "@/lib/farm-access";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const maxInventoryQuantity = "99999999.999999";
const maxInventoryRate = "99999999.9999";
const maxInventoryAmount = 9_999_999_999.99;
const unitLabel = (unit: string) => INVENTORY_UNIT_LABEL[unit as InventoryUnit] ?? unit;
const defaultCategoryLabels: Record<string, string> = {
  "Animal feed & fodder": "Janwaron ka chara",
  "Medicines & veterinary": "Dawai aur tibbi saman",
  "Farm equipment & supplies": "Farm ke auzaar aur zarooriyat",
  "Other consumables": "Doosra rozmarra ka saman",
};
const categoryLabel = (name: string) => defaultCategoryLabels[name] ?? name;
const normalizedCategoryLabel = (name: string) => categoryLabel(name).trim().toLocaleLowerCase();
const quantity = (value: number | string | null | undefined) => (Number(value) || 0).toLocaleString(undefined, { maximumFractionDigits: 6 });
const monthStart = (today: string) => `${today.slice(0, 7)}-01`;
const daysBetweenDates = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const tabs = [
  { id: "overview", label: "Overview", Icon: GridIcon },
  { id: "items", label: "Items", Icon: BoxesIcon },
  { id: "purchases", label: "Kharidari", Icon: CartIcon },
  { id: "history", label: "Stock History", Icon: ClockIcon },
  { id: "batches", label: "Batch & Miyaad", Icon: LayersIcon },
  { id: "stocktake", label: "Stock ginti", Icon: ValueIcon },
] as const;
const PURANA_LOT_ID = "__purana__";
const unitFamily = (unit: InventoryUnit) =>
  unit === "kg" || unit === "g" || unit === "ton" ? "weight" :
  unit === "litre" || unit === "ml" ? "volume" : unit;
const compatibleUnits = (baseUnit: InventoryUnit) =>
  INVENTORY_UNITS.filter((unit) => unitFamily(unit) === unitFamily(baseUnit));
const unitFactor: Record<InventoryUnit, number> = {
  kg: 1, g: 0.001, ton: 1000, litre: 1, ml: 0.001,
  bag: 1, bori: 1, piece: 1, bottle: 1,
};
const toStockUnit = (value: number, from: InventoryUnit, to: InventoryUnit) =>
  value * unitFactor[from] / unitFactor[to];
const lotName = (lot: InventoryLotBalance) => lot.is_legacy ? "Purana stock" : lot.batch_code || "Batch bina code";
const lotStateLabel = (state: string) => ({ expired: "Miyaad guzri", expiring: "Miyaad qareeb", ok: "Qabil-e-istemaal", no_expiry: "Miyaad nahi", purana: "Purana" }[state] ?? state);
const movementLabels: Record<string, string> = {
  opening: "Shuru ka stock", purchase: "Khareed", usage: "Istemal / jari", wastage: "Zaya", adjustment: "Durustgi",
};
type Operation = "item" | "adjustment" | "categories" | null;
type PendingRequest = { id: string; signature: string };

function StockStatus({ item }: { item: InventoryStock }) {
  const expiredOnly = item.current_stock > 0 && item.usable_stock <= 0 && item.expired_stock > 0;
  const unusableOnly = item.current_stock > 0 && item.usable_stock <= 0;
  const tone = item.out_of_stock || expiredOnly ? styles.out : item.low_stock ? styles.low : styles.available;
  const label = expiredOnly ? "Miyaad guzri" : unusableOnly ? "Qabil-e-istemaal 0" : item.out_of_stock ? "Stock khatam" : item.low_stock ? "Stock kam" : "Theek";
  return <span className={`${styles.badge} ${tone}`}>{label}</span>;
}

function purchaseTotal(form: HTMLFormElement) {
  const data = new FormData(form);
  const quantity = Math.round(Number(data.get("quantity")) * 1e6);
  const rate = Math.round(Number(data.get("rate")) * 1e4);
  if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(rate) || quantity <= 0 || rate <= 0) return "";
  // Match PostgreSQL's positive numeric rounding at the paisa boundary.
  const cents = (BigInt(quantity) * BigInt(rate) + BigInt(50_000_000)) / BigInt(100_000_000);
  return `${cents / BigInt(100)}.${String(cents % BigInt(100)).padStart(2, "0")}`;
}

function validateTrimmedInput(event: FormEvent<HTMLFormElement>, name: string, minimumLength = 1) {
  const input = event.currentTarget.elements.namedItem(name);
  if (!(input instanceof HTMLInputElement) || input.value.trim().length >= minimumLength) return true;
  event.preventDefault();
  input.setCustomValidity(minimumLength === 1
    ? "Khali jagah ke bajaye yahan matn likhein."
    : `Yahan kam az kam ${minimumLength} haroof likhein.`);
  input.reportValidity();
  return false;
}

export default function FarmInventory() {
  const searchParams = useSearchParams();
  const routeQuery = searchParams?.toString() ?? "";
  return <FarmInventoryContent key={routeQuery} routeQuery={routeQuery} />;
}

function FarmInventoryContent({ routeQuery }: { routeQuery: string }) {
  const access = useFarmAccess();
  const isOwner = access.role === "admin";
  const canRelabelLegacyStock = can(access, "inventory.edit");
  const initialParams = new URLSearchParams(routeQuery);
  const requestedTab = initialParams.get("tab");
  const initialTab = tabs.some((item) => item.id === requestedTab)
    ? requestedTab as (typeof tabs)[number]["id"] : "overview";
  const initialItem = initialParams.get("item") ?? "";
  const requestedEntry = initialParams.get("entry");
  const initialEntryItem = requestedEntry === "purchase" || requestedEntry === "usage" ? initialItem : "";
  const today = farmToday();
  const qc = useQueryClient();
  const [asOf, setAsOf] = useState("");
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>(initialTab);
  const [stocktakeTargetId, setStocktakeTargetId] = useState("");
  const [entryMode, setEntryMode] = useState<"purchase" | "usage">(requestedEntry === "usage" ? "usage" : "purchase");
  const [entryItem, setEntryItem] = useState(initialEntryItem);
  const [entrySelectedItemId, setEntrySelectedItemId] = useState(initialEntryItem);
  const [entryAccountId, setEntryAccountId] = useState("");
  const [total, setTotal] = useState("");
  const [page, setPage] = useState(0);
  const [actionItem, setActionItem] = useState("");
  const [actionMenuPosition, setActionMenuPosition] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const [drawerItemId, setDrawerItemId] = useState(initialItem);
  const [batchPage, setBatchPage] = useState(0);
  const [batchStatus, setBatchStatus] = useState<"all" | "expired" | "expiring" | "ok" | "no_expiry" | "purana">("all");
  const [entryDate, setEntryDate] = useState(today);
  const [entryQuantity, setEntryQuantity] = useState("");
  const [entryUnit, setEntryUnit] = useState<InventoryUnit>("kg");
  const [entryLotId, setEntryLotId] = useState("");
  const [adjustmentLotId, setAdjustmentLotId] = useState("");
  const [adjustmentLotMode, setAdjustmentLotMode] = useState<"fefo" | "lot" | "new" | "purana">("fefo");
  const [adjustmentDirection, setAdjustmentDirection] = useState<-1 | 1>(-1);
  const [adjustmentDate, setAdjustmentDate] = useState(today);
  const [assigningLot, setAssigningLot] = useState<InventoryLotBalance | null>(null);
  const [assignError, setAssignError] = useState("");
  const entryPanel = useRef<HTMLElement>(null);
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [selectedItemId, setSelectedItemId] = useState(initialItem);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockRiskFilter, setStockRiskFilter] = useState<"all" | "low" | "usable_out">("all");
  const [search, setSearch] = useState("");
  const [operation, setOperation] = useState<Operation>(null);
  const [adjustmentType, setAdjustmentType] = useState<"adjustment" | "wastage">("adjustment");
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [editingCategory, setEditingCategory] = useState<InventoryCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pending = useRef(new Map<string, PendingRequest>());
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const stock = useQuery({ queryKey: ["inventory", "stock", asOf || today], queryFn: () => getInventoryStock(asOf || today), placeholderData: keepPreviousData });
  const currentStock = useQuery({ queryKey: ["inventory", "stock", today], queryFn: () => getInventoryStock(today) });
  const items = useQuery({ queryKey: ["inventory", "items"], queryFn: getInventoryItems });
  const setup = useQuery({ queryKey: ["inventory", "setup"], queryFn: loadInventorySetup });
  const history = useQuery({
    queryKey: ["inventory", "history", selectedItemId, from, to],
    queryFn: () => getInventoryHistory(selectedItemId, from, to),
    enabled: !!selectedItemId && !!from && !!to && from <= to && to <= today,
  });
  const entryLots = useQuery({
    queryKey: ["inventory", "lots", entrySelectedItemId || entryItem || "none", entryDate],
    queryFn: () => getInventoryLotBalances(entrySelectedItemId || entryItem, entryDate),
    enabled: Boolean(entrySelectedItemId || entryItem) && entryDate <= today,
  });
  const drawerLots = useQuery({
    queryKey: ["inventory", "lots", drawerItemId || "none", asOf || today],
    queryFn: () => getInventoryLotBalances(drawerItemId, asOf || today),
    enabled: Boolean(drawerItemId),
  });
  const adjustmentLots = useQuery({
    queryKey: ["inventory", "lots", "adjustment", selectedItemId || "none", adjustmentDate],
    queryFn: () => getInventoryLotBalances(selectedItemId, adjustmentDate),
    enabled: operation === "adjustment" && Boolean(selectedItemId) && adjustmentDate <= today,
  });
  const batchLots = useQuery({
    queryKey: ["inventory", "batch-report", from, to, categoryFilter, search, batchStatus, batchPage],
    queryFn: () => getInventoryReportLots({ from, to, categoryId: categoryFilter === "all" ? null : categoryFilter,
      search, expiryStates: batchStatus === "all" ? [] : [batchStatus], limit: 50, offset: batchPage * 50 }),
    enabled: tab === "batches" && Boolean(from && to && from <= to && to <= today),
    placeholderData: keepPreviousData,
  });
  const searchLots = useQuery({
    queryKey: ["inventory", "batch-search", today, search],
    queryFn: () => getInventoryReportLots({ from: today, to: today, search, limit: 200, offset: 0 }),
    enabled: Boolean(search.trim()) && (tab === "overview" || tab === "items"), staleTime: 30_000,
  });
  const dailyPurchases = useQuery({
    queryKey: ["inventory", "daily-purchases", today],
    queryFn: () => getInventoryReportSummary(today, today, null, null),
  });
  const activity = useQuery({
    queryKey: ["inventory", "activity", today],
    queryFn: () => getInventoryActivity({ to: today, limit: 2 }),
  });
  const movements = useQuery({
    queryKey: ["inventory", "movements", tab, from, to, page],
    queryFn: () => getInventoryActivity({ from, to, purchases: tab === "purchases", limit: 15, offset: page * 15 }),
    enabled: (tab === "purchases" || (tab === "history" && !selectedItemId)) && !!from && from <= to && to <= today,
  });
  const stockRows = useMemo(() => stock.data ?? [], [stock.data]);
  const categories = setup.data?.categories ?? [];
  const activeCategories = categories.filter((item) => item.active);
  const editCategories = editingItem && !activeCategories.some((item) => item.id === editingItem.category_id)
    ? [...activeCategories, ...categories.filter((item) => item.id === editingItem.category_id)]
    : activeCategories;
  const activeItems = (items.data ?? []).filter((item) => item.active);
  const drawerItem = (items.data ?? []).find((item) => item.id === drawerItemId);
  const drawerCategory = categories.find((category) => category.id === drawerItem?.category_id);
  const accounts = setup.data?.accounts ?? [];
  const activeAccounts = accounts.filter((item) => item.active);
  const selectedEntryItem = items.data?.find((item) => item.id === (entrySelectedItemId || entryItem));
  const selectedEntryCategory = categories.find((item) => item.id === selectedEntryItem?.category_id);
  const autoOpenBatchFields = normalizedCategoryLabel(selectedEntryCategory?.name ?? "") === "dawai aur tibbi saman";
  const farmExpenseCategories = (setup.data?.expenseCategories ?? []).filter((item) => item.active && item.is_farm_cost && !item.is_salary);
  const staff = setup.data?.staff ?? [];
  const selectedCurrentStock = currentStock.data?.find((item) => item.item_id === selectedItemId);
  const purchaseTotalTooLarge = entryMode === "purchase" && Number(total) > maxInventoryAmount;
  const batchSearchIds = useMemo(() => new Set((searchLots.data ?? []).map((lot) => lot.item_id)), [searchLots.data]);
  const filteredStock = useMemo(() => stockRows.filter((item) =>
    (categoryFilter === "all" || item.category_id === categoryFilter) &&
    (stockRiskFilter === "all" || (stockRiskFilter === "low" ? item.low_stock : item.usable_out_of_stock)) &&
    (!search.trim() || item.item_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) || batchSearchIds.has(item.item_id))),
  [stockRows, categoryFilter, stockRiskFilter, search, batchSearchIds]);
  const lowCount = (currentStock.data ?? []).filter((item) => item.active && item.low_stock).length;
  const expiredCount = (currentStock.data ?? []).filter((item) => item.active).reduce((sum, item) => sum + Number(item.expired_lots || 0), 0);
  const expiringCount = (currentStock.data ?? []).filter((item) => item.active).reduce((sum, item) => sum + Number(item.expiring_lots || 0), 0);
  const todayTotal = dailyPurchases.data?.reduce((cents, row) => cents + Math.round(Number(row.purchase_amount) * 100), 0);
  const canPurchase = activeAccounts.length > 0 && farmExpenseCategories.length > 0;
  const entryUnavailable = !activeItems.length ? "Pehle naya item add karein." : entryMode === "purchase" && !canPurchase ? "Kharidari ke liye chalu Galla khata aur farm kharcha ki qism chahiye." : "";

  useEffect(() => {
    if (!actionItem) return;
    const closeMenu = () => {
      setActionItem("");
      setActionMenuPosition(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-inventory-action-menu]")?.getAttribute("data-inventory-action-menu") === actionItem) return;
      closeMenu();
    };
    const handleScrollIntent = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-inventory-action-menu]")) return;
      closeMenu();
    };
    document.addEventListener("wheel", handleScrollIntent, { passive: true });
    document.addEventListener("touchmove", handleScrollIntent, { passive: true });
    window.addEventListener("resize", closeMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("wheel", handleScrollIntent);
      document.removeEventListener("touchmove", handleScrollIntent);
      window.removeEventListener("resize", closeMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [actionItem]);
  const baseUnitFor = (id: string): InventoryUnit => (items.data ?? []).find((item) => item.id === id)?.base_unit as InventoryUnit
    ?? activeItems[0]?.base_unit as InventoryUnit ?? "kg";
  const visibleStock = tab === "overview" ? filteredStock.slice(page * 4, page * 4 + 4) : filteredStock;
  const currentEntryLots = (entryLots.data ?? []).filter((lot) => lot.remaining_quantity > 0)
    .sort((a, b) => Number(a.is_legacy) - Number(b.is_legacy) || Number(a.expiry_date === null) - Number(b.expiry_date === null)
      || (a.expiry_date ?? "9999-12-31").localeCompare(b.expiry_date ?? "9999-12-31")
      || (a.received_date ?? "9999-12-31").localeCompare(b.received_date ?? "9999-12-31") || (a.lot_id ?? "").localeCompare(b.lot_id ?? ""));
  const firstFefoLot = currentEntryLots.find((lot) => Number(lot.usable_quantity) > 0);
  const adjustmentIsNegative = adjustmentType === "wastage" || adjustmentDirection < 0;
  const selectedEntryLot = currentEntryLots.find((lot) => (lot.lot_id ?? PURANA_LOT_ID) === entryLotId);
  const previewBaseQuantity = toStockUnit(Number(entryQuantity) || 0, entryUnit, baseUnitFor(entrySelectedItemId || entryItem));
  const fefoPreview = (() => {
    let remaining = previewBaseQuantity;
    const rows: { lot: InventoryLotBalance; quantity: number }[] = [];
    for (const lot of currentEntryLots) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Number(lot.usable_quantity));
      if (take > 0) { rows.push({ lot, quantity: take }); remaining -= take; }
    }
    return { rows, remaining };
  })();

  if (stock.isLoading || currentStock.isLoading || items.isLoading || setup.isLoading) {
    return <FarmLoading error={stock.error ?? currentStock.error ?? items.error ?? setup.error} retry={() => { void stock.refetch(); void currentStock.refetch(); void items.refetch(); void setup.refetch(); }} />;
  }
  if (stock.error || currentStock.error || items.error || setup.error || !setup.data) {
    return <FarmLoading error={stock.error ?? currentStock.error ?? items.error ?? setup.error ?? new Error("Stock ka record dastiyab nahi.")} retry={() => { void stock.refetch(); void currentStock.refetch(); void items.refetch(); void setup.refetch(); }} />;
  }

  const invalidate = async () => Promise.all([
    qc.invalidateQueries({ queryKey: ["inventory"] }, { throwOnError: true }),
    qc.invalidateQueries({ queryKey: ["farm-data"] }, { throwOnError: true }),
    qc.invalidateQueries({ queryKey: ["galla"] }, { throwOnError: true }),
    qc.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY }, { throwOnError: true }),
  ]);

  const submit = (event: FormEvent<HTMLFormElement>, action: string, input: unknown,
    save: (requestId: string) => Promise<unknown>, message: string) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (busyRef.current) return;
    const signature = JSON.stringify(input);
    const key = `${action}:${signature}`;
    let request = pending.current.get(key);
    if (!request) {
      request = { id: crypto.randomUUID(), signature };
      pending.current.set(key, request);
    }
    busyRef.current = true; setBusy(true); setError(""); setSuccess("");
    void (async () => {
      try {
        const candidate = input && typeof input === "object" ? input as { itemId?: unknown; direction?: unknown; type?: unknown } : {};
        const changedItemId = typeof candidate.itemId === "string" ? candidate.itemId : "";
        const mayLowerStock = action === "usage"
          || (action === "adjustment" && (candidate.type === "wastage" || Number(candidate.direction) < 0));
        const alertsBefore = mayLowerStock ? qc.getQueryData<InventoryAlert[]>(INVENTORY_ALERTS_QUERY_KEY) : undefined;
        await save(request!.id);
        pending.current.delete(key);
        try {
          await invalidate();
          setSuccess(message);
          if (mayLowerStock && changedItemId) {
            const transitioned = inventoryRiskTransitions(alertsBefore,
              qc.getQueryData<InventoryAlert[]>(INVENTORY_ALERTS_QUERY_KEY), [changedItemId]);
            if (transitioned.length) window.dispatchEvent(new CustomEvent("dairy:inventory-stock-changed", { detail: { itemIds: transitioned } }));
          }
        } catch {
          setSuccess("Record mehfooz ho gaya. Naya stock na dikhe to page dobara kholein.");
        }
        form.reset();
        if (action === "purchase") {
          setTotal("");
          setEntryAccountId("");
          const expiry = form.elements.namedItem("expiry");
          if (expiry instanceof HTMLInputElement) expiry.min = today;
        }
        if (action === "adjustment" || action === "item.update") setOperation(null);
        if (action === "item.create") setOperation(null);
        if (action === "adjustment") { setAdjustmentType("adjustment"); setAdjustmentLotMode("fefo"); setAdjustmentDirection(-1); }
        if (action === "lot.assign") { setAssigningLot(null); setAssignError(""); }
        if (action === "item.update") setEditingItem(null);
        if (action === "category.create" || action === "category.update") {
          setEditingCategory(null);
          setOperation(null);
        }
      } catch (issue) {
        if (action === "lot.assign") setAssignError(friendlyError(issue));
        else setError(friendlyError(issue));
      } finally {
        busyRef.current = false; setBusy(false);
      }
    })();
  };

  const onCreateItem = (event: FormEvent<HTMLFormElement>) => {
    if (!validateTrimmedInput(event, "name")) return;
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name") ?? "").trim(), categoryId: String(form.get("category") ?? ""),
      unit: String(form.get("unit") ?? "kg") as InventoryUnit,
      type: String(form.get("type") ?? "consumable") as "consumable" | "durable",
      minimum: Number(form.get("minimum")), opening: Number(form.get("opening") || 0),
      openingUnit: String(form.get("opening_unit") ?? form.get("unit") ?? "kg") as InventoryUnit,
      openingDate: String(form.get("opening_date") || today),
      batch: String(form.get("opening_batch") ?? "").trim(), expiry: String(form.get("opening_expiry") ?? ""),
    };
    submit(event, "item.create", input, (requestId) => createInventoryItem({ requestId, ...input }), "Samaan add ho gaya.");
  };

  const onUpdateItem = (event: FormEvent<HTMLFormElement>) => {
    if (!editingItem) return;
    if (!validateTrimmedInput(event, "name")) return;
    const form = new FormData(event.currentTarget);
    const input: InventoryItem = {
      ...editingItem, name: String(form.get("name") ?? "").trim(), category_id: String(form.get("category") ?? ""),
      base_unit: String(form.get("unit") ?? "kg"), item_type: String(form.get("type") ?? "consumable"),
      minimum_stock: Number(form.get("minimum")), active: form.get("active") === "on",
    };
    submit(event, "item.update", input, () => updateInventoryItem(input), "Samaan update ho gaya.");
  };

  const onPurchase = (event: FormEvent<HTMLFormElement>) => {
    const form = new FormData(event.currentTarget);
    const input = {
      itemId: String(form.get("item") ?? ""), quantity: Number(form.get("quantity")),
      unit: String(form.get("unit") ?? "kg") as InventoryUnit, rate: Number(form.get("rate")),
      total: Number(purchaseTotal(event.currentTarget)), date: String(form.get("date") || today),
      accountId: String(form.get("account") ?? ""), expenseCategoryId: String(form.get("expense_category") ?? ""),
      supplier: String(form.get("supplier") ?? "").trim(), reference: String(form.get("reference") ?? "").trim(),
      note: String(form.get("note") ?? "").trim(), batch: String(form.get("batch") ?? "").trim(),
      expiry: String(form.get("expiry") ?? ""),
    };
    submit(event, "purchase", input, (requestId) => recordInventoryPurchase({ requestId, ...input }),
      "Khareed stock aur Kharcha mein darj hui; chune hue Galla account se raqam kati.");
  };

  const onUsage = (event: FormEvent<HTMLFormElement>) => {
    if (!validateTrimmedInput(event, "purpose")) return;
    const form = new FormData(event.currentTarget);
    const itemId = String(form.get("item") ?? "");
    const date = String(form.get("date") || today);
    const pickedLot = entryLotId ? currentEntryLots.find((lot) => (lot.lot_id ?? PURANA_LOT_ID) === entryLotId) : null;
    if (entryLotId && (!pickedLot || (pickedLot.received_date && pickedLot.received_date > date) || (pickedLot.expiry_date && pickedLot.expiry_date < date))) {
      setError("Chuna hua batch is tareekh par istemal ke qabil nahi. Tareekh ya batch dobara chunein.");
      return;
    }
    const input = {
      itemId, quantity: Number(form.get("quantity")),
      unit: String(form.get("unit") ?? "kg") as InventoryUnit, date,
      staffId: String(form.get("staff") ?? "") || null,
      purpose: String(form.get("purpose") ?? "").trim(), note: String(form.get("note") ?? "").trim(),
      lotAllocations: entryLotId ? [entryLotId === PURANA_LOT_ID
        ? { purana: true as const, quantity: toStockUnit(Number(form.get("quantity")), String(form.get("unit") ?? "kg") as InventoryUnit, baseUnitFor(itemId)) }
        : { lot_id: entryLotId, quantity: toStockUnit(Number(form.get("quantity")), String(form.get("unit") ?? "kg") as InventoryUnit, baseUnitFor(itemId)) }] : null,
    };
    submit(event, "usage", input, (requestId) => recordInventoryUsage({ requestId, ...input }),
      "Stock jari ho gaya. Naya Kharcha ya Galla record nahi bana.");
  };

  const onAdjustment = (event: FormEvent<HTMLFormElement>) => {
    if (!validateTrimmedInput(event, "reason", 3)) return;
    const form = new FormData(event.currentTarget);
    const type = String(form.get("type") ?? "adjustment") as "adjustment" | "wastage";
    const direction = (type === "wastage" ? -1 : Number(form.get("direction"))) as -1 | 1;
    const mode = String(form.get("lot_mode") ?? (direction < 0 ? "fefo" : "purana"));
    const chosenLotId = String(form.get("lot_id") ?? adjustmentLotId);
    const chosenLot = mode === "lot" ? adjustmentLots.data?.find((lot) => lot.lot_id === chosenLotId) : null;
    if (mode === "lot" && !chosenLot) { setError("Batch dobara chunein; yeh is tareekh par dastiyab nahi."); return; }
    if (chosenLot && direction < 0 && chosenLot.expired_quantity > 0 && type !== "wastage") {
      setError("Miyaad guzra batch aam stock kami mein istemal nahi ho sakta. Wastage chunein."); return;
    }
    const itemId = String(form.get("item") ?? "");
    const date = String(form.get("date") || today);
    const unit = String(form.get("unit") ?? baseUnitFor(itemId)) as InventoryUnit;
    const quantityValue = Number(form.get("quantity"));
    const batch = mode === "new" ? String(form.get("batch") ?? "").trim() : "";
    const expiry = mode === "new" ? String(form.get("expiry") ?? "") : "";
    const input = {
      itemId, quantity: quantityValue, unit, direction,
      date, type,
      reason: String(form.get("reason") ?? "").trim(), note: String(form.get("note") ?? "").trim(),
      lotAllocations: chosenLot ? [{ lot_id: chosenLot.lot_id!, quantity: toStockUnit(quantityValue, unit, baseUnitFor(itemId)) }]
        : mode === "purana" && direction < 0 ? [{ purana: true as const, quantity: toStockUnit(quantityValue, unit, baseUnitFor(itemId)) }] : null,
      batch, expiry,
    };
    submit(event, "adjustment", input, (requestId) => recordInventoryAdjustment({ requestId, ...input }), "Stock ki durustgi wajah aur audit record ke sath mehfooz ho gayi.");
  };

  const onAssignLegacy = (event: FormEvent<HTMLFormElement>) => {
    if (!validateTrimmedInput(event, "reason", 3)) return;
    const form = new FormData(event.currentTarget);
    const input = {
      itemId: assigningLot?.item_id ?? "", quantity: Number(form.get("quantity")),
      batchCode: String(form.get("batch") ?? "").trim(), expiry: String(form.get("expiry") ?? ""),
      reason: String(form.get("reason") ?? "").trim(),
    };
    if (!assigningLot || !input.itemId || !input.batchCode) { setAssignError("Batch code likhein."); return; }
    submit(event, "lot.assign", input, (requestId) => assignLegacyStockToLot({ requestId, ...input }),
      "Purana stock batch ke sath link ho gaya; stock ya paisay ki total raqam nahi badli.");
  };

  const startExpiredWastage = (itemId: string, lot?: InventoryLotBalance) => {
    setSelectedItemId(itemId); setAdjustmentType("wastage"); setAdjustmentDirection(-1);
    setAdjustmentDate(today); setAdjustmentLotMode(lot ? "lot" : "fefo"); setAdjustmentLotId(lot?.lot_id ?? "");
    setOperation("adjustment"); setDrawerItemId("");
  };

  const onCreateCategory = (event: FormEvent<HTMLFormElement>) => {
    if (!validateTrimmedInput(event, "name")) return;
    const form = new FormData(event.currentTarget);
    const input = { name: String(form.get("name") ?? "").trim(), description: String(form.get("description") ?? "").trim() };
    if (categories.some((category) => normalizedCategoryLabel(category.name) === normalizedCategoryLabel(input.name))) {
      setError("Yeh qism pehle se mojood hai.");
      return;
    }
    submit(event, "category.create", input, (requestId) => createInventoryCategory(requestId, input.name, input.description), "Nayi qism add ho gayi.");
  };

  const onUpdateCategory = (event: FormEvent<HTMLFormElement>) => {
    if (!editingCategory) return;
    if (!validateTrimmedInput(event, "name")) return;
    const form = new FormData(event.currentTarget);
    const input: InventoryCategory = {
      ...editingCategory, name: String(form.get("name") ?? "").trim(),
      description: String(form.get("description") ?? "").trim() || null, active: form.get("active") === "on",
    };
    submit(event, "category.update", input, () => updateInventoryCategory(input), "Qism update ho gayi.");
  };

  const resetItemSelection = (id: string) => {
    setSelectedItemId(id);
    setFrom(monthStart(today)); setTo(today); setPage(0); setTab("history");
  };
  const availableFor = (id: string) => currentStock.data?.find((row) => row.item_id === id);
  const updateUnitFromItem = (event: ChangeEvent<HTMLSelectElement>) => {
    setSelectedItemId(event.currentTarget.value);
    const unit = event.currentTarget.form?.elements.namedItem("unit");
    if (unit instanceof HTMLSelectElement) unit.value = baseUnitFor(event.currentTarget.value);
  };
  const updateEntryUnitFromItem = (event: ChangeEvent<HTMLSelectElement>) => {
    setEntrySelectedItemId(event.currentTarget.value);
    const nextUnit = baseUnitFor(event.currentTarget.value);
    setEntryUnit(nextUnit); setEntryLotId(""); setEntryQuantity("");
    const unit = event.currentTarget.form?.elements.namedItem("unit");
    if (unit instanceof HTMLSelectElement) unit.value = nextUnit;
  };

  const chooseTab = (next: typeof tab) => {
    if (next !== tab) setTotal("");
    setTab(next);
    setPage(0);
    setSelectedItemId("");
    setActionItem("");
    setActionMenuPosition(null);
    if (next !== "overview") setStockRiskFilter("all");
  };
  const showStockRisk = (filter: "low" | "usable_out") => {
    chooseTab("overview");
    setAsOf(""); setSearch(""); setCategoryFilter("all"); setStockRiskFilter(filter); setPage(0);
  };
  const showBatchRisk = (filter: "expired" | "expiring") => {
    chooseTab("batches");
    setSearch(""); setBatchStatus(filter); setBatchPage(0); setFrom(monthStart(today)); setTo(today);
  };
  const quickEntry = (mode: typeof entryMode, item = entryItem) => {
    setEntryMode(mode);
    setEntryItem(item);
    setEntrySelectedItemId(item);
    setEntryAccountId("");
    if (mode !== entryMode || item !== entryItem || tab !== "overview") setTotal("");
    chooseTab("overview");
    requestAnimationFrame(() => {
      entryPanel.current?.scrollIntoView({ block: "nearest" });
      entryPanel.current?.querySelector("select")?.focus({ preventScroll: true });
    });
  };
  const refresh = () => {
    void stock.refetch(); void currentStock.refetch(); void items.refetch(); void setup.refetch();
    void dailyPurchases.refetch(); void activity.refetch();
    if (tab === "batches") void batchLots.refetch();
    if (drawerItemId) void drawerLots.refetch();
    if (history.isEnabled) void history.refetch();
    if (movements.isEnabled) void movements.refetch();
  };
  const movementList = (query: typeof activity, recent = false) => {
    if (query.isLoading) return <p role="status" className={styles.message}>Record load ho raha hai…</p>;
    if (query.error) return <p role="alert" className={styles.message}>{friendlyError(query.error)} <button type="button" onClick={() => void query.refetch()}>Dobara koshish karein</button></p>;
    if (!query.data?.length) return <p className={styles.message}>Koi stock entry nahi mili.</p>;
    return <ul className={recent ? styles.activityList : styles.movementList}>{query.data.map((movement) => {
      const Icon = movement.movement_type === "purchase" ? CartIcon : SwapIcon;
      return <li key={movement.id}>
        <span className={styles.activityIcon}><Icon /></span>
        <span><strong>{movement.inventory_items?.name ?? "Samaan"}</strong> · {movementLabels[movement.movement_type]} · {quantity(movement.entered_quantity)} {unitLabel(movement.entered_unit)}{movement.total_amount !== null && ` · ${money(movement.total_amount)}`}
          {!recent && movement.note && <small>{movement.note}</small>}
        </span>
        <time dateTime={movement.movement_date}>{shortDate(movement.movement_date)}</time>
      </li>;
    })}</ul>;
  };

  return <div className={styles.workspace}>
    <header className={styles.heading}>
      <div><h1>Inventory</h1><p>Farm ka tamam saman aur stock aik jagah</p></div>
      <div className={styles.headingActions}>
        {isOwner && <>
          <button className={styles.outline} disabled={busy} onClick={() => { setEditingItem(null); setOperation("item"); }}><PlusIcon /> Naya Item</button>
          <button className={styles.primary} disabled={busy} onClick={() => quickEntry("purchase")}><CartIcon /> Kharidari Darj Karein</button>
        </>}
      </div>
    </header>

    <section className={styles.stats} aria-label="Stock ka khulasa">
      {[
        { name: "Kul Items", value: activeItems.length, Icon: BoxesIcon, action: null, risk: false, kind: "items" },
        { name: "Stock Value", value: "—", Icon: ValueIcon, desktopOnly: true, hint: "Stock ki maali qeemat dastiyab nahi.", action: null, risk: false, kind: "value" },
        { name: "Low Stock", value: lowCount, Icon: WarningIcon, action: "low" as const, risk: true, kind: "low" },
        { name: "Aaj ki Kharid", value: todayTotal === undefined ? "—" : money(todayTotal / 100), Icon: CartIcon, desktopOnly: true, hint: dailyPurchases.error ? friendlyError(dailyPurchases.error) : undefined, action: null, risk: false, kind: "purchase" },
        { name: "Miyaad guzri", value: `${expiredCount} batch`, Icon: WarningIcon, action: "expired" as const, risk: expiredCount > 0, kind: "expired" },
        { name: "30 din mein miyaad", value: `${expiringCount} batch`, Icon: ClockIcon, action: "expiring" as const, risk: expiringCount > 0, kind: "expiring" },
      ].map(({ name, value, Icon, hint, action, risk, kind, desktopOnly }) => {
        const className = `${styles.stat} ${risk ? styles.alertStat : ""} ${desktopOnly ? styles.statDesktopOnly : ""} ${kind ? styles[`stat${kind[0].toUpperCase()}${kind.slice(1)}` as keyof typeof styles] ?? "" : ""}`;
        const contents = <><span className={styles.statIcon}><Icon /></span><span><span className={styles.statLabel}>{name}</span><strong>{value}</strong>{hint && <span className="sr-only">{hint}</span>}</span></>;
        return action
          ? <button key={name} type="button" className={`${className} ${styles.statButton}`} title={hint} onClick={() => action === "low" ? showStockRisk(action) : showBatchRisk(action)}>{contents}<span className="sr-only">Mutaliqa stock rows dekhein</span></button>
          : <div key={name} className={className} title={hint}>{contents}</div>;
      })}
    </section>

    <nav className={styles.tabs} aria-label="Inventory ke hisse">
      {tabs.map(({ id, label, Icon }) => <button key={id} type="button" disabled={busy} aria-pressed={tab === id} onClick={() => chooseTab(id)}><Icon /> {label}</button>)}
      <Link href="/reports/inventory/"><ChartIcon /> Reports</Link>
    </nav>

    {tab !== "stocktake" && <div className={styles.filters}>
      {(tab === "overview" || tab === "items") ? <>
        <label className={styles.search}><SearchIcon /><input type="search" aria-label="Item ka naam" placeholder="Item ka naam..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <select aria-label="Qism" value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(0); }}>
          <option value="all">Qism: Tamam</option>{categories.map((item) => <option key={item.id} value={item.id}>{categoryLabel(item.name)}</option>)}
        </select>
        <label className={styles.date}><CalendarIcon />{asOf ? "Stock ki tareekh" : "Aaj ka stock"}<input aria-label="Stock ki tareekh" type="date" max={today} value={asOf || today} onChange={(event) => { setAsOf(event.target.value); setPage(0); }} /></label>
        {asOf && <button className={styles.outline} onClick={() => { setAsOf(""); setPage(0); }}>Aaj</button>}
        {tab === "items" && isOwner && <button className={styles.outline} disabled={busy} onClick={() => setOperation("categories")}>Qismein</button>}
        {tab === "overview" && stockRiskFilter !== "all" && <span className={styles.activeStockFilter}>
          {stockRiskFilter === "low" ? "Sirf kam stock" : "Sirf qabil-e-istemaal 0"}
          <button type="button" onClick={() => { setStockRiskFilter("all"); setPage(0); }}>Hataein ×</button>
        </span>}
      </> : tab === "batches" ? <>
        <label className={styles.search}><SearchIcon /><input type="search" aria-label="Item ya batch code" placeholder="Item ya batch code..." value={search} onChange={(event) => { setSearch(event.target.value); setBatchPage(0); }} /></label>
        <select aria-label="Batch ki miyaad" value={batchStatus} onChange={(event) => { setBatchStatus(event.target.value as typeof batchStatus); setBatchPage(0); }}>
          <option value="all">Miyaad: tamam</option><option value="expired">Miyaad guzri</option><option value="expiring">Miyaad qareeb</option><option value="ok">Qabil-e-istemaal</option><option value="no_expiry">Miyaad nahi</option><option value="purana">Purana stock</option>
        </select>
        <label className={styles.date}>Shuru<input type="date" value={from} max={to || today} onChange={(event) => { setFrom(event.target.value); setBatchPage(0); }} /></label>
        <label className={styles.date}>Aakhir<input type="date" value={to} min={from} max={today} onChange={(event) => { setTo(event.target.value); setBatchPage(0); }} /></label>
      </> : <>
        {tab === "history" && <select aria-label="History ka item" value={selectedItemId} onChange={(event) => { setSelectedItemId(event.target.value); setPage(0); }}>
          <option value="">Tamam items</option>{items.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>}
        {!(tab === "history" && selectedCurrentStock) && <>
          <label className={styles.date}>Shuru<input type="date" value={from} max={to || today} onChange={(event) => { setFrom(event.target.value); setPage(0); }} /></label>
          <label className={styles.date}>Aakhir<input type="date" value={to} min={from} max={today} onChange={(event) => { setTo(event.target.value); setPage(0); }} /></label>
        </>}
      </>}
      <button className={`${styles.outline} ${styles.refresh}`} disabled={busy || stock.isFetching || activity.isFetching} onClick={refresh}><RefreshIcon /> Refresh</button>
    </div>}

    {tab === "stocktake" && <InventoryStocktake initialCountId={stocktakeTargetId} />}

    {(tab === "overview" || tab === "items") && <div className={tab === "overview" ? styles.columns : undefined}>
      <section className={styles.panel}>
        <h2><BoxesIcon /> {tab === "overview" ? "Maujooda Stock" : "Items"}</h2>
        {stock.isPlaceholderData && <p role="status" className={styles.message}>Stock update ho raha hai?</p>}
        <div className={styles.tableWrap} aria-busy={stock.isFetching}>
          <table>
            <thead><tr><th>Item</th>{tab === "overview" && <th>Aakhri ginti</th>}<th>Qism</th><th>Miqdar</th><th>Qareebi miyaad</th><th>Kam stock ki had</th><th>Haalat</th><th>Kaam</th></tr></thead>
            <tbody>{visibleStock.map((item) => <tr key={item.item_id}>
              <th scope="row"><button className={styles.itemName} disabled={busy} onClick={() => setDrawerItemId(item.item_id)}>{item.item_name}</button></th>
              {tab === "overview" && <td data-label="Aakhri ginti">{item.last_count_date ? shortDate(item.last_count_date) : "Abhi nahi"}</td>}
              <td data-label="Qism">{categoryLabel(item.category_name)}</td>
              <td data-label="Miqdar"><strong>{quantity(item.usable_stock)} {unitLabel(item.base_unit)}</strong><span className="block text-xs text-muted">/{quantity(item.current_stock)} total</span></td>
              <td data-label="Qareebi miyaad">{item.nearest_expiry ? <><span>{shortDate(item.nearest_expiry)}</span><span className="block text-xs text-muted">{item.nearest_expiry_lot}</span></> : "—"}</td>
              <td data-label="Kam stock ki had">{quantity(item.minimum_stock)} {unitLabel(item.base_unit)}</td>
              <td data-label="Haalat"><StockStatus item={item} /></td>
              <td className={styles.rowActions}>
                <button className={styles.more} type="button" disabled={busy} aria-label={`${item.item_name} ke kaam`} aria-expanded={actionItem === item.item_id} onClick={(event) => {
                  if (actionItem === item.item_id) {
                    setActionItem("");
                    setActionMenuPosition(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const menuWidth = Math.min(180, window.innerWidth - 16);
                  const menuActions = isOwner ? (Number(item.expired_stock) > 0 ? 7 : 6) : 2;
                  const menuHeight = Math.min(window.innerHeight - 16, 44 * menuActions + 2);
                  const placeAbove = rect.bottom + menuHeight > window.innerHeight - 8 && rect.top > menuHeight + 8;
                  setActionMenuPosition({
                    top: placeAbove ? Math.max(8, rect.top - menuHeight + 3) : Math.min(window.innerHeight - menuHeight - 8, rect.bottom - 3),
                    left: Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.right - menuWidth)),
                    width: menuWidth,
                    maxHeight: menuHeight,
                  });
                  setActionItem(item.item_id);
                }}><MoreIcon /></button>
                {actionItem === item.item_id && actionMenuPosition && createPortal(<div className={styles.actionMenu} data-inventory-action-menu={item.item_id} style={{ position: "fixed", top: actionMenuPosition.top, left: actionMenuPosition.left, width: actionMenuPosition.width, maxHeight: actionMenuPosition.maxHeight, overflowY: "auto", zIndex: 1000 }}>
                  {isOwner && <>
                    <button type="button" aria-label={`${item.item_name} badlein`} onClick={() => {
                      const record = items.data?.find((entry) => entry.id === item.item_id);
                      if (record) { setEditingItem(record); setOperation("item"); setActionItem(""); setActionMenuPosition(null); }
                    }}>Badlein</button>
                    <button type="button" onClick={() => { setActionItem(""); setActionMenuPosition(null); quickEntry("purchase", item.item_id); }}>Kharidari</button>
                    <button type="button" onClick={() => { setActionItem(""); setActionMenuPosition(null); quickEntry("usage", item.item_id); }}>Istemaal</button>
                    <button type="button" onClick={() => { setSelectedItemId(item.item_id); setAdjustmentType("adjustment"); setOperation("adjustment"); setActionItem(""); setActionMenuPosition(null); }}>Stock durust karein</button>
                  </>}
                  <button type="button" onClick={() => { resetItemSelection(item.item_id); setActionItem(""); setActionMenuPosition(null); }}>Stock History</button>
                  <button className={styles.batchAction} type="button" onClick={() => { setDrawerItemId(item.item_id); setActionItem(""); setActionMenuPosition(null); }}><LayersIcon /> Batch dekhein</button>
                  {isOwner && Number(item.expired_stock) > 0 && <button type="button" onClick={() => { setSelectedItemId(item.item_id); setAdjustmentType("wastage"); setAdjustmentLotMode("fefo"); setOperation("adjustment"); setActionItem(""); setActionMenuPosition(null); }}>Miyaad guzra zaya karein</button>}
                </div>, document.body)}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        {!visibleStock.length && <p className={styles.message}>{stock.isFetching ? "Stock load ho raha hai…" : "Koi saman nahi mila."}</p>}
        {tab === "overview" && filteredStock.length > 4 && <div className={styles.pagination}>
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>Pichla</button>
          <span>{page * 4 + 1}–{Math.min(page * 4 + 4, filteredStock.length)} / {filteredStock.length}</span>
          <button disabled={(page + 1) * 4 >= filteredStock.length} onClick={() => setPage(page + 1)}>Agla</button>
        </div>}
      </section>
      {tab === "overview" && isOwner && <section ref={entryPanel} className={styles.panel}>
        <h2><EditIcon /> Asaan Entry</h2>
        <div className={styles.entryTabs}>
          <button type="button" aria-pressed={entryMode === "purchase"} disabled={busy} onClick={() => { setEntryMode("purchase"); if (entryMode !== "purchase") { setTotal(""); setEntryAccountId(""); } }}><CartIcon /> Kharidari</button>
          <button type="button" aria-pressed={entryMode === "usage"} disabled={busy} onClick={() => { setEntryMode("usage"); setEntryAccountId(""); }}><SwapIcon /> Istemaal</button>
        </div>
        {entryUnavailable && <p className={styles.message}>{entryUnavailable}</p>}
        <form key={`${entryMode}-${entryItem}`} className={styles.entry} aria-label={entryMode === "purchase" ? "Kharidari ki entry" : "Istemaal ki entry"} onSubmit={entryMode === "purchase" ? onPurchase : onUsage}
          onChange={(event) => {
            const target = event.target;
            if (target instanceof HTMLInputElement && target.name === "date") setEntryDate(target.value || today);
            if (target instanceof HTMLInputElement && target.name === "quantity") setEntryQuantity(target.value);
            if (target instanceof HTMLSelectElement && target.name === "unit") setEntryUnit(target.value as InventoryUnit);
            if (entryMode === "purchase") {
              setTotal(purchaseTotal(event.currentTarget));
              if (target instanceof HTMLInputElement && target.name === "date") {
                const expiry = event.currentTarget.elements.namedItem("expiry");
                if (expiry instanceof HTMLInputElement) expiry.min = target.value || today;
              }
              if (target instanceof HTMLSelectElement && target.name === "account") setEntryAccountId(target.value);
            }
          }}>
          <label>Item <select name="item" required defaultValue={activeItems.some((item) => item.id === entryItem) ? entryItem : ""} onChange={updateEntryUnitFromItem}>
            <option value="" disabled>Samaan chunein</option>{activeItems.map((item) => <option key={item.id} value={item.id}>{item.name}{entryMode === "usage" && ` · ${quantity(availableFor(item.id)?.current_stock)} ${unitLabel(item.base_unit)}`}</option>)}
          </select></label>
          <label>Tareekh<input name="date" required type="date" min={activeAccounts.find((item) => item.id === entryAccountId)?.opening_date || undefined} max={today} defaultValue={today} /></label>
          <div className={styles.quantityFields}>
            <label>Miqdar<input name="quantity" required type="number" min="0.000001" max={maxInventoryQuantity} step="0.000001" /></label>
            <label>Unit<select name="unit" defaultValue={baseUnitFor(entrySelectedItemId || entryItem)}>{compatibleUnits(baseUnitFor(entrySelectedItemId || entryItem)).map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}</select></label>
          </div>
          {entryMode === "purchase" ? <>
            {selectedEntryItem && <p className={`${styles.full} ${styles.minimumHint}`}>Is item ki kam stock ki had: <strong>{quantity(selectedEntryItem.minimum_stock)} {unitLabel(selectedEntryItem.base_unit)}</strong> · <button type="button" onClick={() => { setEditingItem(selectedEntryItem); setOperation("item"); }}>Had badlein</button></p>}
            <label>Unit ka rate (Rs)<input name="rate" required type="number" min="0.0001" max={maxInventoryRate} step="0.0001" /></label>
            <label>Kul raqam (Rs)<input name="total" readOnly value={total} placeholder="0.00" /></label>
            <label>Galla khata<select name="account" required defaultValue=""><option value="" disabled>Galla khata chunein</option>{activeAccounts.map((item) => <option key={item.id} value={item.id} data-opening-date={item.opening_date}>{item.name}</option>)}</select></label>
            <label>Kharcha ki qism<select name="expense_category" required defaultValue=""><option value="" disabled>Farm kharcha ki qism chunein</option>{farmExpenseCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          </> : <>
            <label>Maqsad<input name="purpose" required minLength={1} maxLength={300} onInput={(event) => event.currentTarget.setCustomValidity("")} /></label>
            <label>Kis ko diya<select name="staff" defaultValue=""><option value="">Farm ka aam istemal</option>{staff.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <fieldset className={`${styles.full} ${styles.lotChoices}`}>
              <legend>Batch chunein</legend>
              <label className={`${styles.lotChoice} ${!entryLotId ? styles.lotChoiceSelected : ""}`}>
                <input type="radio" name="lotId" value="" checked={!entryLotId} onChange={() => setEntryLotId("")} />
                <span className={styles.lotChoiceBody}><strong>FEFO · automatic taqseem</strong><span>{firstFefoLot ? `Pehle yeh: ${lotName(firstFefoLot)} · ${quantity(firstFefoLot.usable_quantity)} ${unitLabel(firstFefoLot.base_unit)}` : "Koi qabil-e-istemaal batch nahi"}</span></span>
              </label>
              {currentEntryLots.map((lot) => {
                const expired = Boolean(lot.expiry_date && lot.expiry_date < entryDate);
                const notReceived = Boolean(lot.received_date && lot.received_date > entryDate);
                const disabled = expired || notReceived || Number(lot.usable_quantity) <= 0;
                const lotId = lot.lot_id ?? PURANA_LOT_ID;
                return <label key={lotId} className={`${styles.lotChoice} ${entryLotId === lotId ? styles.lotChoiceSelected : ""} ${disabled ? styles.lotChoiceDisabled : ""}`}>
                  <input type="radio" name="lotId" value={lotId} checked={entryLotId === lotId} disabled={disabled} onChange={() => setEntryLotId(lotId)} />
                  <span className={styles.lotChoiceBody}><span className={styles.lotChoiceTitle}><strong>{lotName(lot)}</strong>{lot === firstFefoLot && <span className={styles.fefoTag}>Pehle yeh</span>}</span>
                    <span>{lot.expiry_date ? `Miyaad ${shortDate(lot.expiry_date)}` : "Miyaad nahi"} · {quantity(lot.usable_quantity)} {unitLabel(lot.base_unit)}{expired ? " · Miyaad guzri, istemal band" : notReceived ? " · Is tareekh tak receive nahi hua" : disabled ? " · Stock baqi nahi" : ""}</span>
                  </span>
                </label>;
              })}
            </fieldset>
            <p className={`${styles.full} ${styles.batchPreview}`}>
              {entryLots.isPending ? "Batch load ho rahe hain…" : entryLots.error ? `Batch load nahi huay: ${friendlyError(entryLots.error)}` : entryLotId && selectedEntryLot
                ? `Chuna hua batch: ${lotName(selectedEntryLot)} · ${quantity(previewBaseQuantity)} ${unitLabel(baseUnitFor(entrySelectedItemId || entryItem))}`
                : fefoPreview.remaining > 0 ? `FEFO se itna stock kam hai: ${quantity(fefoPreview.remaining)} ${unitLabel(baseUnitFor(entrySelectedItemId || entryItem))}`
                  : fefoPreview.rows.length ? `FEFO taqseem: ${fefoPreview.rows.map(({ lot, quantity: amountValue }) => `${lotName(lot)} ${quantity(amountValue)} ${unitLabel(lot.base_unit)}`).join(" · ")}` : "Pehle item aur miqdar chunein."}
            </p>
          </>}
          <label>Note (ikhtiyari)<input name="note" maxLength={1000} placeholder="Koi note likhein..." /></label>
          {entryMode === "purchase" && <details key={selectedEntryCategory?.id ?? "none"} className={styles.full} open={autoOpenBatchFields}>
            <summary>Bill, dukandaar aur batch</summary>
            <div className={styles.entry}>
              <label>Dukandaar<input name="supplier" maxLength={160} /></label>
              <label>Bill / hawala<input name="reference" maxLength={160} /></label>
              <label>Batch ka code<input name="batch" maxLength={100} /></label>
              <label>Miyaad ki tareekh<input name="expiry" type="date" min={today} /></label>
            </div>
          </details>}
          {purchaseTotalTooLarge && <small role="alert" className="text-udhaar">Kul raqam system ki maximum limit se zyada hai. Miqdar ya rate kam karein.</small>}
          <button className={styles.primary} disabled={busy || !!entryUnavailable || (entryMode === "purchase" && (Number(total) <= 0 || purchaseTotalTooLarge)) || (entryMode === "usage" && (entryLots.isPending || !!entryLots.error || fefoPreview.remaining > 0 || (Boolean(entryLotId) && (previewBaseQuantity > Number(selectedEntryLot?.usable_quantity ?? 0) || !selectedEntryLot))))}>{entryMode === "purchase" ? "Khareed mehfooz karein" : "Stock jari karein"}</button>
          <small>{entryMode === "purchase" ? "Raqam chune hue Galla khate se kategi." : "Istemal se stock kam hoga."}</small>
        </form>
      </section>}
    </div>}

    {tab === "batches" && <section className={`${styles.panel} ${styles.fullPanel}`} aria-label="Batch aur miyaad">
      <h2><ClockIcon /> Batch aur miyaad</h2>
      {batchLots.isError && <p role="alert" className={styles.message}>Batch records load nahi huay: {friendlyError(batchLots.error)} <button type="button" onClick={() => void batchLots.refetch()}>Dobara</button></p>}
      {batchLots.isPending && <p role="status" className={styles.message}>Batch records load ho rahe hain…</p>}
      <div className={styles.tableWrap} aria-busy={batchLots.isFetching}>
        <table><thead><tr><th>Item</th><th>Batch</th><th>Milne ki tareekh</th><th>Miyaad</th><th>Baqi</th><th>Qabil-e-istemaal</th><th>Haalat</th><th>Kaam</th></tr></thead>
          <tbody>{(batchLots.data ?? []).map((lot) => <tr key={`${lot.item_id}:${lot.lot_id ?? "purana"}`}>
            <th scope="row"><button type="button" className={styles.itemName} onClick={() => setDrawerItemId(lot.item_id)}>{lot.item_name}</button></th>
            <td data-label="Batch">{lotName(lot)}</td><td data-label="Milne ki tareekh">{lot.received_date ? shortDate(lot.received_date) : "Purana record"}</td>
            <td data-label="Miyaad">{lot.expiry_date ? shortDate(lot.expiry_date) : "Miyaad nahi"}</td>
            <td data-label="Baqi">{quantity(lot.remaining_quantity)} {unitLabel(lot.base_unit)}</td>
            <td data-label="Qabil-e-istemaal">{quantity(lot.usable_quantity)} {unitLabel(lot.base_unit)}</td>
            <td data-label="Haalat"><span className={`${styles.badge} ${lot.alert_status === "expired" ? styles.out : lot.alert_status === "expiring" ? styles.low : styles.available}`}>{lotStateLabel(lot.alert_status)}</span></td>
            <td className={styles.rowActions}><button type="button" className={styles.outline} onClick={() => setDrawerItemId(lot.item_id)}>Batch dekhein</button></td>
          </tr>)}</tbody></table>
      </div>
      {batchLots.isSuccess && !(batchLots.data ?? []).length && <p className={styles.message}>Is filter mein koi batch nahi mila.</p>}
      {(() => { const totalRows = Number(batchLots.data?.[0]?.matched_count ?? 0); return totalRows > 50 ? <div className={styles.pagination}>
        <button type="button" disabled={batchPage === 0 || batchLots.isFetching} onClick={() => setBatchPage((value) => Math.max(0, value - 1))}>Pichla</button>
        <span>{batchPage * 50 + 1}–{Math.min(batchPage * 50 + 50, totalRows)} / {totalRows}</span>
        <button type="button" disabled={(batchPage + 1) * 50 >= totalRows || batchLots.isFetching} onClick={() => setBatchPage((value) => value + 1)}>Agla</button>
      </div> : null; })()}
    </section>}

    {tab === "overview" && <section className={`${styles.panel} ${styles.activity}`}>
      <header><h2><ClockIcon /> Haliya Activity</h2><button onClick={() => chooseTab("history")} disabled={busy}>Mukammal History Dekhein →</button></header>
      {movementList(activity, true)}
    </section>}
    {success && <p role="status" className={styles.success}>{success}</p>}

    {(tab === "purchases" || (tab === "history" && !selectedCurrentStock)) && <section className={styles.panel}>
      <h2>{tab === "purchases" ? "Kharidari ka record" : "Stock ka record"}</h2>
      {!from || !to || from > to || to > today ? <p role="alert" className={styles.message}>Tareekh ki durust muddat chunein.</p> : movementList(movements)}
      {(page > 0 || movements.data?.length === 15) && <div className={styles.pagination}>
        <button disabled={page === 0 || movements.isFetching} onClick={() => setPage(page - 1)}>Pichla</button>
        <span>Safha {page + 1}</span>
        <button disabled={movements.data?.length !== 15 || movements.isFetching} onClick={() => setPage(page + 1)}>Agla</button>
      </div>}
    </section>}

    {operation && isOwner && <dialog className={styles.dialog} ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      aria-labelledby="inventory-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) { setOperation(null); setEditingCategory(null); setError(""); } }}>
      <header><h2 id="inventory-dialog-title">{operation === "item" ? (editingItem ? "Item badlein" : "Naya Item") : operation === "adjustment" ? "Stock durust karein" : "Qismein"}</h2>
        <button type="button" className={styles.outline} disabled={busy} onClick={() => { setOperation(null); setEditingCategory(null); setError(""); }}>Band karein</button>
      </header>
        {operation === "item" && <div className="mt-3">
          <h3 className="mb-3 font-semibold">{editingItem ? "Samaan badlein" : "Naya saman add karein"}</h3>
          {editingItem ? <form key={`edit-${editingItem.id}`} onSubmit={onUpdateItem} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Samaan ka naam<input name="name" required maxLength={120} defaultValue={editingItem.name} onInput={(event) => event.currentTarget.setCustomValidity("")} className={field} /></label>
            <label className="text-sm">Qism<select name="category" required defaultValue={editingItem.category_id} className={field}><option value="" disabled>Qism chunein</option>{editCategories.map((item) => <option key={item.id} value={item.id}>{categoryLabel(item.name)}{item.active ? "" : " (band hai)"}</option>)}</select></label>
            <label className="text-sm">Stock ki unit<select name="unit" defaultValue={editingItem.base_unit} className={field}>{INVENTORY_UNITS.map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}</select></label>
            <label className="text-sm">Saman ki qism<select name="type" defaultValue={editingItem.item_type} className={field}><option value="consumable">Istemaali saman</option><option value="durable">Dairpa auzaar</option></select></label>
            <label className="text-sm">Kam stock ki had (stock ki unit)<input name="minimum" type="number" min="0" max={maxInventoryQuantity} step="0.000001" required defaultValue={editingItem.minimum_stock} className={field} /></label>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-xl border border-line px-3 text-sm"><input name="active" type="checkbox" defaultChecked={editingItem.active} className="h-5 w-5" />Samaan chalu hai</label>
            <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Samaan mehfooz karein</button>
            <button type="button" disabled={busy} onClick={() => { setOperation(null); setError(""); }} className="min-h-11 rounded-xl border border-line font-semibold">Radd karein</button>
            <p className="text-xs text-muted sm:col-span-2">Stock ki entry darj hone ke baad stock ki unit nahi badal sakte. Baqi stock ho to saman band nahi kar sakte.</p>
          </form> : <form onSubmit={onCreateItem} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Samaan ka naam<input name="name" required maxLength={120} placeholder="Misal: Wanda" onInput={(event) => event.currentTarget.setCustomValidity("")} className={field} /></label>
            <label className="text-sm">Qism<select name="category" required defaultValue="" className={field}><option value="" disabled>Qism chunein</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{categoryLabel(item.name)}</option>)}</select></label>
            <label className="text-sm">Stock ki unit<select name="unit" defaultValue="kg" className={field}>{INVENTORY_UNITS.map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}</select></label>
            <label className="text-sm">Saman ki qism<select name="type" defaultValue="consumable" className={field}><option value="consumable">Istemaali saman</option><option value="durable">Dairpa auzaar</option></select></label>
            <label className="text-sm">Kam stock ki had (stock ki unit)<input name="minimum" type="number" min="0" max={maxInventoryQuantity} step="0.000001" required defaultValue="0" className={field} /></label>
            <label className="text-sm">Shuru ka stock (stock ki unit mein)<input name="opening" type="number" min="0" max={maxInventoryQuantity} step="0.000001" defaultValue="0" className={field} /></label>
            <label className="text-sm">Shuru ki tareekh<input name="opening_date" type="date" max={today} defaultValue={today} className={field} /></label>
            <label className="text-sm">Opening batch code (ikhtiyari)<input name="opening_batch" maxLength={100} className={field} /></label>
            <label className="text-sm">Opening batch ki miyaad<input name="opening_expiry" type="date" min={today} className={field} /></label>
            <p className="self-end text-xs text-muted">Shuru ka stock hisaab ke record ke sath darj hoga. Stock na ho to miktar 0 rehne dein.</p>
            <button disabled={busy || !activeCategories.length} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50 sm:col-span-2">Samaan add karein</button>
          </form>}
        </div>}

        {operation === "adjustment" && <form onSubmit={onAdjustment} className="grid gap-3 sm:grid-cols-2">
          <h3 className="font-semibold sm:col-span-2">Stock ki durustgi / zaya</h3>
          <label className="text-sm">Samaan<select name="item" required value={selectedItemId && activeItems.some((item) => item.id === selectedItemId) ? selectedItemId : ""} onChange={(event) => { updateUnitFromItem(event); setAdjustmentLotId(""); }} className={field}><option value="" disabled>Samaan chunein</option>{activeItems.map((item) => <option key={item.id} value={item.id}>{item.name} · {unitLabel(item.base_unit)}</option>)}</select></label>
          <label className="text-sm">Tareekh<input name="date" type="date" required max={today} value={adjustmentDate} onChange={(event) => { setAdjustmentDate(event.target.value); setAdjustmentLotId(""); }} className={field} /></label>
          <label className="text-sm">Durustgi ki qism<select name="type" value={adjustmentType} onChange={(event) => { setAdjustmentType(event.target.value as "adjustment" | "wastage"); if (event.target.value === "wastage") setAdjustmentLotMode("fefo"); }} className={field}><option value="adjustment">Ginti ki durustgi</option><option value="wastage">Kharabi / miyaad / zaya</option></select></label>
          {adjustmentType === "adjustment" ? <label className="text-sm">Tabdeeli<select name="direction" value={adjustmentDirection} onChange={(event) => { setAdjustmentDirection(Number(event.target.value) as -1 | 1); setAdjustmentLotId(""); setAdjustmentLotMode(Number(event.target.value) < 0 ? "fefo" : "purana"); }} className={field}><option value="1">Stock barhayein</option><option value="-1">Stock kam karein</option></select></label> : <input type="hidden" name="direction" value="-1" />}
          <label className="text-sm">Miktar<input name="quantity" type="number" min="0.000001" max={maxInventoryQuantity} step="0.000001" required className={field} /></label>
          <label className="text-sm">Miqdar ki unit<select name="unit" defaultValue={baseUnitFor(selectedItemId)} className={field}>{compatibleUnits(baseUnitFor(selectedItemId)).map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}</select></label>
          {adjustmentIsNegative ? <>
            <label className="text-sm sm:col-span-2">Stock kis batch se kam ho<select name="lot_mode" value={adjustmentLotMode === "lot" || adjustmentLotMode === "purana" ? adjustmentLotMode : "fefo"} onChange={(event) => { setAdjustmentLotMode(event.target.value as "lot" | "fefo" | "purana"); setAdjustmentLotId(""); }} className={field}>
              <option value="fefo">FEFO · qareebi miyaad wala pehle</option><option value="lot">Khaas batch chunein</option><option value="purana">Purana stock</option>
            </select></label>
            {adjustmentLotMode === "lot" && <label className="text-sm sm:col-span-2">Batch chunein<select name="lot_id" required value={adjustmentLotId} onChange={(event) => setAdjustmentLotId(event.target.value)} className={field}><option value="" disabled>Batch chunein</option>{adjustmentLots.data?.map((lot) => {
              const expired = lot.expiry_date !== null && lot.expiry_date < adjustmentDate;
              const unavailable = expired && adjustmentType !== "wastage";
              return <option key={lot.lot_id ?? PURANA_LOT_ID} value={lot.lot_id ?? PURANA_LOT_ID} disabled={unavailable || Number(lot.remaining_quantity) <= 0 || lot.is_legacy}>{lotName(lot)} · {quantity(adjustmentType === "wastage" ? lot.remaining_quantity : lot.usable_quantity)} {unitLabel(lot.base_unit)} · {lot.expiry_date ? shortDate(lot.expiry_date) : "Miyaad nahi"}{expired ? " · Miyaad guzri" : ""}</option>;
            })}</select></label>}
          </> : <>
            <label className="text-sm sm:col-span-2">Stock kahan jama ho<select name="lot_mode" value={adjustmentLotMode === "lot" || adjustmentLotMode === "new" ? adjustmentLotMode : "purana"} onChange={(event) => { setAdjustmentLotMode(event.target.value as typeof adjustmentLotMode); setAdjustmentLotId(""); }} className={field}>
              <option value="purana">Purana stock</option><option value="new">Naya batch</option><option value="lot">Maujooda batch</option>
            </select></label>
            {adjustmentLotMode === "lot" && <label className="text-sm sm:col-span-2">Batch chunein<select name="lot_id" required value={adjustmentLotId} onChange={(event) => setAdjustmentLotId(event.target.value)} className={field}><option value="" disabled>Batch chunein</option>{adjustmentLots.data?.filter((lot) => !lot.is_legacy).map((lot) => <option key={lot.lot_id ?? PURANA_LOT_ID} value={lot.lot_id ?? ""}>{lotName(lot)} · {quantity(lot.remaining_quantity)} {unitLabel(lot.base_unit)} · {lot.expiry_date ? shortDate(lot.expiry_date) : "Miyaad nahi"}</option>)}</select></label>}
            {adjustmentLotMode === "new" && <>
              <label className="text-sm">Naye batch ka code<input name="batch" required maxLength={100} className={field} /></label>
              <label className="text-sm">Miyaad ki tareekh<input name="expiry" type="date" min={adjustmentDate} className={field} /></label>
            </>}
          </>}
          <label className="text-sm sm:col-span-2">Wajah (lazmi)<input name="reason" required minLength={3} maxLength={500} placeholder="Ginti ke farq ya nuqsan ki wajah batayein" onInput={(event) => event.currentTarget.setCustomValidity("")} className={field} /></label>
          <label className="text-sm sm:col-span-2">Mazeed tafseel (ikhtiyari)<input name="note" maxLength={1000} className={field} /></label>
          <p className="text-xs text-muted sm:col-span-2">Zaya hone se stock kam hota hai. Har durustgi tareekh, darj karne wale aur hisaab ke record ke sath mehfooz hoti hai.</p>
          <button disabled={busy || !activeItems.length} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50 sm:col-span-2">Durustgi mehfooz karein</button>
        </form>}

        {operation === "categories" && <div className="grid gap-4 sm:grid-cols-2">
          <form onSubmit={onCreateCategory} className="grid content-start gap-3">
            <h3 className="font-semibold">Nayi qism add karein</h3>
            <label className="text-sm">Naam<input name="name" required maxLength={100} onInput={(event) => event.currentTarget.setCustomValidity("")} className={field} /></label>
            <label className="text-sm">Tafseel (ikhtiyari)<input name="description" maxLength={500} className={field} /></label>
            <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Qism add karein</button>
          </form>
          <div><h3 className="mb-2 font-semibold">Qismein sambhalein</h3><ul className="divide-y divide-line">{categories.map((category) => <li key={category.id} className="flex min-h-12 items-center justify-between gap-2 py-2 text-sm">
            <span>{categoryLabel(category.name)} {!category.active && <span className="text-muted">(band)</span>}</span>
            <button type="button" disabled={busy} onClick={() => setEditingCategory(category)} className="min-h-10 rounded-xl border border-line px-3 font-semibold">Badlein</button>
          </li>)}</ul>
            {editingCategory && <form key={editingCategory.id} onSubmit={onUpdateCategory} className="mt-3 grid gap-3 rounded-xl bg-ground p-3">
              <h4 className="font-semibold">Qism badlein</h4>
              <label className="text-sm">Naam<input name="name" required maxLength={100} defaultValue={editingCategory.name} onInput={(event) => event.currentTarget.setCustomValidity("")} className={field} /></label>
              <label className="text-sm">Tafseel<input name="description" maxLength={500} defaultValue={editingCategory.description ?? ""} className={field} /></label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input name="active" type="checkbox" defaultChecked={editingCategory.active} className="h-5 w-5" />Qism chalu hai</label>
              <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Qism mehfooz karein</button>
            </form>}
          </div>
        </div>}
      {error && <p role="alert" className="mt-3 text-sm text-udhaar">{error}</p>}
    </dialog>}

    {drawerItemId && <dialog className={styles.lotDrawer} ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      aria-labelledby="inventory-lot-drawer-title" onCancel={(event) => { event.preventDefault(); setDrawerItemId(""); }}>
      <header><div><h2 id="inventory-lot-drawer-title">{drawerItem?.name ?? "Item ke batches"}</h2><p>{categoryLabel(drawerCategory?.name ?? "Item")} · Kam ki had {quantity(drawerItem?.minimum_stock)} {unitLabel(drawerItem?.base_unit ?? "kg")}</p></div><button type="button" className={styles.outline} onClick={() => setDrawerItemId("")}>Band karein</button></header>
      {drawerLots.isPending && <p role="status" className={styles.message}>Batch load ho rahe hain…</p>}
      {drawerLots.error && <p role="alert" className={styles.message}>{friendlyError(drawerLots.error)} <button type="button" onClick={() => void drawerLots.refetch()}>Dobara</button></p>}
      {!drawerLots.isPending && !drawerLots.error && <>
        <div className={styles.lotTotals}>
          <span>Kul stock <strong>{quantity((drawerLots.data ?? []).reduce((sum, lot) => sum + Number(lot.remaining_quantity), 0))} {unitLabel(drawerLots.data?.[0]?.base_unit ?? baseUnitFor(drawerItemId))}</strong></span>
          <span>Qabil-e-istemaal <strong>{quantity((drawerLots.data ?? []).reduce((sum, lot) => sum + Number(lot.usable_quantity), 0))} {unitLabel(drawerLots.data?.[0]?.base_unit ?? baseUnitFor(drawerItemId))}</strong></span>
          <span>Miyaad guzri <strong>{quantity((drawerLots.data ?? []).reduce((sum, lot) => sum + Number(lot.expired_quantity), 0))} {unitLabel(drawerLots.data?.[0]?.base_unit ?? baseUnitFor(drawerItemId))}</strong></span>
        </div>
        <div className={styles.drawerSort}><strong>Batch (pehle khatam hone wala upar)</strong><span>Sort: Miyaad</span></div>
        {!drawerLots.data?.length && <p className={styles.message}>Is tareekh par koi batch baqi nahi.</p>}
        <ul className={styles.lotList}>{drawerLots.data?.map((lot) => <li key={lot.lot_id}>
          <div className={styles.lotHeading}><strong>{lotName(lot)}</strong><span className={`${styles.badge} ${lot.alert_status === "expired" ? styles.out : lot.alert_status === "expiring" ? styles.low : styles.available}`}>{lotStateLabel(lot.alert_status)}</span></div>
          <p>Milne ki tareekh: {lot.received_date ? shortDate(lot.received_date) : "Purana record"} · Miyaad: {lot.expiry_date ? `${shortDate(lot.expiry_date)} · ${daysBetweenDates(today, lot.expiry_date) < 0 ? `${Math.abs(daysBetweenDates(today, lot.expiry_date))} din pehle guzri` : `${daysBetweenDates(today, lot.expiry_date)} din baqi`}` : "Nahi"}</p>
          <p>Baqi: <strong>{quantity(lot.remaining_quantity)} {unitLabel(lot.base_unit)}</strong> · Qabil-e-istemaal: {quantity(lot.usable_quantity)} · Guzri hui: {quantity(lot.expired_quantity)}</p>
          <div className={styles.lotActions}>
            {canRelabelLegacyStock && lot.is_legacy && lot.remaining_quantity > 0 && <button type="button" className={styles.outline} onClick={() => { setAssigningLot(lot); setAssignError(""); }}>Batch dein</button>}
            {isOwner && lot.expired_quantity > 0 && <button type="button" className={styles.dangerButton} onClick={() => startExpiredWastage(lot.item_id, lot)}>Miyaad guzra zaya karein</button>}
          </div>
        </li>)}</ul>
      </>}
    </dialog>}

    {assigningLot && canRelabelLegacyStock && <dialog className={styles.dialog} ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      aria-labelledby="inventory-assign-lot-title" onCancel={(event) => { event.preventDefault(); if (!busy) { setAssigningLot(null); setAssignError(""); } }}>
      <header><div><h2 id="inventory-assign-lot-title">Purana stock ko batch dein</h2><p>{assigningLot.item_name} · {quantity(assigningLot.remaining_quantity)} {unitLabel(assigningLot.base_unit)} tak</p></div><button type="button" className={styles.outline} disabled={busy} onClick={() => setAssigningLot(null)}>Band karein</button></header>
      <p className={styles.message}>Yeh audited re-label hai. Is se stock ya paison ka total nahi badlega. Band mahine ki tareekh par yeh save nahi ho sakta.</p>
      <form onSubmit={onAssignLegacy} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Batch ka code<input name="batch" required maxLength={100} className={field} /></label>
        <label className="text-sm">Miyaad ki tareekh (ikhtiyari)<input name="expiry" type="date" min={assigningLot.received_date ?? undefined} className={field} /></label>
        <label className="text-sm">Kitna stock relabel karein<input name="quantity" required type="number" min="0.000001" max={assigningLot.remaining_quantity} step="0.000001" defaultValue={assigningLot.remaining_quantity} className={field} /></label>
        <label className="text-sm sm:col-span-2">Wajah (lazmi)<input name="reason" required minLength={3} maxLength={500} placeholder="Misal: asal batch label ab mila" className={field} /></label>
        {assignError && <p role="alert" className="text-sm text-udhaar sm:col-span-2">{assignError}</p>}
        <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50 sm:col-span-2">{busy ? "Batch save ho raha hai…" : "Batch ke sath save karein"}</button>
      </form>
    </dialog>}
      {tab === "history" && selectedCurrentStock && <Panel title="Stock ka tareekh-war record">
        <p className="mb-3 text-sm"><strong>{selectedCurrentStock.item_name}</strong> · Abhi dastiyab: {quantity(selectedCurrentStock.current_stock)} {unitLabel(selectedCurrentStock.base_unit)}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Shuru<input type="date" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} className={field} /></label>
          <label className="text-sm">Aakhir<input type="date" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} className={field} /></label>
        </div>
        {from > to && <p role="alert" className="mt-3 text-sm text-udhaar">Shuru ki tareekh aakhri tareekh se baad nahi ho sakti.</p>}
        {history.isLoading && <p role="status" className="mt-3 text-sm text-muted">Stock ka record load ho raha hai…</p>}
        {history.error && <p role="alert" className="mt-3 text-sm text-udhaar">Stock ka record load nahi hua: {friendlyError(history.error)}</p>}
        {history.data?.length ? <ol className="mt-3 divide-y divide-line">{history.data.map((movement) => {
          const increase = amount(movement.quantity_delta) > 0;
          const movementLabel = movement.movement_type === "opening" ? "Shuru ka stock" : movement.movement_type === "purchase" ? "Khareed" : movement.movement_type === "usage" ? "Istemal / jari" : movement.movement_type === "wastage" ? "Zaya" : "Durustgi";
          return <li key={movement.movement_id} className="grid gap-1 py-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-start">
            <span className="text-sm text-muted">{shortDate(movement.movement_date)}</span>
            <span className="min-w-0 text-sm"><strong className="block">{movementLabel}</strong>
              <span className="block break-words text-muted">{movement.staff_name ? `Jari kiya: ${movement.staff_name}` : movement.purpose || movement.reason || movement.supplier || movement.note || "—"}</span>
              {movement.total_amount !== null && <span className="block text-xs text-muted">{money(movement.total_amount)} {movement.account_name ?? "Galla account"} se ada · Kharcha se jura</span>}
              {movement.inventory_count_id
                ? <button type="button" className="block text-left text-xs text-berseem-deep underline" onClick={() => { setStocktakeTargetId(movement.inventory_count_id!); chooseTab("stocktake"); }}>
                    {movement.reference ? `Hawala: ${movement.reference} · ginti kholein` : "Ginti report kholein"}
                  </button>
                : movement.reference && <span className="block text-xs text-muted">Hawala: {movement.reference}</span>}
              {movement.batch_code && <span className="block text-xs text-muted">Batch: {movement.batch_code}{movement.expiry_date ? ` · Miyaad ${shortDate(movement.expiry_date)}` : ""}</span>}
              {movement.reason && <span className="block text-xs text-muted">Wajah: {movement.reason}</span>}
            </span>
            <span className="text-right text-sm"><strong className={increase ? "text-berseem-deep" : "text-udhaar"}>{increase ? "+" : "−"}{quantity(movement.entered_quantity)} {unitLabel(movement.entered_unit)}</strong><span className="block text-xs text-muted">Baqi: {quantity(movement.running_balance_after)} {unitLabel(movement.stock_unit)}</span></span>
          </li>;
        })}</ol> : !history.isLoading && !history.error && <p className="mt-3 text-sm text-muted">Is tareekh ki muddat mein koi movement nahi.</p>}
        {history.isFetching && !history.isLoading && <p role="status" className="mt-2 text-xs text-muted">Record update ho raha hai…</p>}
      </Panel>}
    {error && !operation && <SaveErrorDialog error={error} onClose={() => setError("")} />}
  </div>;
}
