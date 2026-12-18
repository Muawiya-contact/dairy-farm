"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { farmToday, shortDate } from "@/lib/farm-data";
import {
  addFoundInventoryCountLine, cancelInventoryStocktake, createInventoryStocktake,
  getInventoryAlerts, INVENTORY_ALERTS_QUERY_KEY, inventoryRiskTransitions, type InventoryAlert,
  getInventoryStocktakeItems, getInventoryLotBalances, getInventoryStocktakeLines, getInventoryStocktakePrintLines,
  getInventoryStocktakeSummary, getInventoryStocktakes, loadInventorySetup,
  postInventoryStocktake, recountInventoryCountLine, saveInventoryCountReviewNote,
  saveInventoryStocktakeLine, submitInventoryStocktake, INVENTORY_UNITS, INVENTORY_UNIT_LABEL,
  type InventoryStocktakeLine, type InventoryUnit,
} from "@/lib/farm-inventory";
import { friendlyError } from "@/lib/errors";
import { useFarmAccess } from "@/lib/farm-access";
import { addPdfDocumentFooter, formatPdfPrintTimestamp, getPdfLogoFormat, loadPdfDeveloperLogo, loadPdfDeveloperQr, loadPdfLogo, pdfTrackingUrl } from "@/lib/pdf-brand";
import { installPdfFonts } from "@/lib/pdf/fonts";
import { buildInventoryStocktakeCsv, buildInventoryStocktakePdfTable } from "@/lib/inventory-stocktake-report";
import { getSettings } from "@/lib/settings";
import styles from "./InventoryStocktake.module.css";

const PAGE_SIZE = 50;
const HISTORY_PAGE_SIZE = 20;
type Filter = "all" | "uncounted" | "variance" | "stale" | "review";
type LineDraft = { quantity: string; unit: InventoryUnit; note: string; markWastage: boolean };
const emptyDrafts: Record<string, LineDraft> = {};
const amount = (value: number | string | null | undefined) => value === null || value === undefined ? "—" : Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 });
const errorText = (error: unknown) => error instanceof Error ? error.message : friendlyError(error);
const statusLabel: Record<string, string> = { counting: "Ginti jaari", review: "Jaach baqi", posted: "Post ho gayi", cancelled: "Radd" };
const scopeLabel = (scope: string, categoryName?: string) => scope === "all" ? "Tamam items" : scope === "category" ? `Qism: ${categoryName ?? "Category"}` : "Chune hue items";
const toDateLabel = (value: string) => shortDate(value);
const isoToday = () => farmToday();
const countNo = (value: number) => `SC-${String(value).padStart(4, "0")}`;
const isExpired = (line: InventoryStocktakeLine, date: string) => Boolean(line.expiry_date && line.expiry_date < date);
const expiryLabel = (line: InventoryStocktakeLine) => line.expiry_date ? toDateLabel(line.expiry_date) : "—";
const unitFamily = (unit: InventoryUnit) => unit === "kg" || unit === "g" || unit === "ton" ? "weight"
  : unit === "litre" || unit === "ml" ? "volume" : unit;
const unitFactor: Record<InventoryUnit, number> = { kg: 1, g: .001, ton: 1000, litre: 1, ml: .001, bag: 1, bori: 1, piece: 1, bottle: 1 };
const toBaseUnit = (quantity: number, from: InventoryUnit, to: InventoryUnit) =>
  Math.round(quantity * unitFactor[from] / unitFactor[to] * 1_000_000) / 1_000_000;
const compatibleUnits = (base: string) => INVENTORY_UNITS.filter((unit) => unitFamily(unit) === unitFamily(base as InventoryUnit));

function quantityIssue(line: InventoryStocktakeLine, draft: LineDraft): string | null {
  const text = draft.quantity.trim();
  if (text === "") return `${line.item_name}: asal ginti likhein. Zero ke liye 0 likhein.`;
  const value = Number(text);
  if (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(text) || !Number.isFinite(value) || value > 99_999_999.999999) {
    return `${line.item_name}: zero ya us se zyada miqdar, 6 decimal places tak likhein.`;
  }
  const base = toBaseUnit(value, draft.unit, line.base_unit as InventoryUnit);
  if (value > 0 && base === 0) return `${line.item_name}: base unit mein miqdar bohat kam hai. Doosri unit chunein.`;
  if (!Number.isFinite(base) || base > 99_999_999.999999) {
    return `${line.item_name}: base unit mein miqdar system ki had se zyada hai.`;
  }
  return null;
}

function nextMonthEnd(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}
function currentMonthEnd(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}
export default function InventoryStocktake({ initialCountId = "" }: { initialCountId?: string }) {
  const access = useFarmAccess();
  const isOwner = access.role === "admin";
  const canCount = access.role === "admin" || (access.permissions["inventory.view"] === true && access.permissions["inventory.edit"] === true);
  const queryClient = useQueryClient();
  const today = isoToday();
  const [historyPage, setHistoryPage] = useState(0);
  const [selectedId, setSelectedId] = useState(initialCountId);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>(emptyDrafts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [lastSaved, setLastSaved] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [scope, setScope] = useState<"all" | "category" | "items">("all");
  const [categoryId, setCategoryId] = useState("");
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [itemSearch, setItemSearch] = useState("");
  const [blind, setBlind] = useState(true);
  const [counterIds, setCounterIds] = useState<string[]>(access.role === "assistant" && access.memberId ? [access.memberId] : []);
  const [countNote, setCountNote] = useState("");
  const [foundOpen, setFoundOpen] = useState(false);
  const [foundItemId, setFoundItemId] = useState("");
  const [foundSearch, setFoundSearch] = useState("");
  const [foundBatch, setFoundBatch] = useState("");
  const [foundExpiry, setFoundExpiry] = useState("");
  const [foundNote, setFoundNote] = useState("");
  const [foundError, setFoundError] = useState("");
  const [postOpen, setPostOpen] = useState(false);
  const [postReason, setPostReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [printRows, setPrintRows] = useState<InventoryStocktakeLine[] | null>(null);
  const [printBlank, setPrintBlank] = useState(false);
  const requestId = useRef("");
  const startRequestPayload = useRef("");
  const dialogRef = useRef<HTMLElement>(null);

  const history = useQuery({
    queryKey: ["inventory", "counts", historyPage],
    queryFn: () => getInventoryStocktakes(HISTORY_PAGE_SIZE, historyPage * HISTORY_PAGE_SIZE),
    staleTime: 0,
  });
  const selectedFromHistory = (history.data ?? []).find((count) => count.id === selectedId)
    ?? (!selectedId ? history.data?.[0] : undefined);
  const activeId = selectedFromHistory?.id ?? selectedId;
  const summary = useQuery({
    queryKey: ["inventory", "count-summary", activeId],
    queryFn: () => getInventoryStocktakeSummary(activeId),
    enabled: Boolean(activeId),
    staleTime: 0,
  });
  const selected = selectedFromHistory ?? summary.data ?? undefined;
  const sheetFilter: Filter = filter;
  const reviewFilterInitialized = useRef("");
  useEffect(() => {
    if (selected?.status === "review" && isOwner && reviewFilterInitialized.current !== selected.id) {
      reviewFilterInitialized.current = selected.id;
      setFilter("review"); setPage(0);
    }
  }, [selected?.id, selected?.status, isOwner]);
  useEffect(() => {
    if (!createOpen && !postOpen && !cancelOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
    ));
    (focusable()[0] ?? dialog).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        if (createOpen) setCreateOpen(false);
        if (postOpen) setPostOpen(false);
        if (cancelOpen) setCancelOpen(false);
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) { event.preventDefault(); dialog.focus(); return; }
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); previous?.focus(); };
  }, [createOpen, postOpen, cancelOpen, busy]);
  const lines = useQuery({
    queryKey: ["inventory", "count-lines", activeId, sheetFilter, search, page],
    queryFn: () => getInventoryStocktakeLines(activeId, sheetFilter, search, PAGE_SIZE, page * PAGE_SIZE),
    enabled: Boolean(activeId),
    staleTime: 0,
  });
  const setup = useQuery({ queryKey: ["inventory", "setup"], queryFn: loadInventorySetup });
  const items = useQuery({ queryKey: ["inventory", "stocktake-items"], queryFn: getInventoryStocktakeItems, enabled: createOpen || foundOpen });
  const stockBalances = useQuery({ queryKey: ["inventory", "lot-balances", today], queryFn: () => getInventoryLotBalances(null, today), enabled: createOpen });
  const countLines = lines.data ?? [];
  const totalLines = Number(countLines[0]?.total_count ?? selected?.line_count ?? 0);
  const matchCount = Number(countLines[0]?.matched_count ?? 0);
  const countedCount = Number(countLines[0]?.counted_count ?? selected?.counted_count ?? 0);
  const staleCount = Number(countLines[0]?.stale_count ?? selected?.stale_count ?? 0);
  const isBlindForCounter = Boolean(selected?.blind && !isOwner);
  const canEditCount = Boolean(canCount && selected?.status === "counting");
  const canRecountLine = canEditCount || Boolean(isOwner && selected?.status === "review");
  const visibleItems = useMemo(() => (items.data ?? []).filter((item) => item.active), [items.data]);
  const activeCategories = (setup.data?.categories ?? []).filter((category) => category.active);
  const activeStaff = (setup.data?.staff ?? []).filter((staff) => staff.active);
  const openCount = history.data?.find((count) => count.status === "counting" || count.status === "review");
  const lastPosted = history.data?.find((count) => count.status === "posted");
  const lastClosed = history.data?.find((count) => count.status === "posted");
  const selectedItemIds = new Set(itemIds);
  const scopeItems = visibleItems.filter((item) => scope === "all" || (scope === "category" && item.category_id === categoryId) || (scope === "items" && selectedItemIds.has(item.id)));
  const pickerMatches = visibleItems.filter((item) => item.name.toLowerCase().includes(itemSearch.trim().toLowerCase()));
  const foundMatches = visibleItems.filter((item) => item.id === foundItemId || item.name.toLowerCase().includes(foundSearch.trim().toLowerCase()));
  const selectedFoundItem = foundMatches.find((item) => item.id === foundItemId);
  const foundOptions = selectedFoundItem
    ? [selectedFoundItem, ...foundMatches.filter((item) => item.id !== foundItemId)].slice(0, 100)
    : foundMatches.slice(0, 100);
  const scopeItemIds = new Set(scopeItems.map((item) => item.id));
  const balanceCounts = new Map<string, number>();
  for (const balance of stockBalances.data ?? []) {
    if (Number(balance.remaining_quantity) > 0 && scopeItemIds.has(balance.item_id)) {
      balanceCounts.set(balance.item_id, (balanceCounts.get(balance.item_id) ?? 0) + 1);
    }
  }
  const previewLineCount = scopeItems.reduce((count, item) => count + Math.max(1, balanceCounts.get(item.id) ?? 0), 0);
  const balancePreviewLimited = (stockBalances.data?.length ?? 0) >= 1000;
  const openProgress = openCount ? Math.round(Number(openCount.counted_count) * 100 / Math.max(Number(openCount.line_count), 1)) : 0;
  const suggestedNext = lastClosed ? nextMonthEnd(lastClosed.count_date) : currentMonthEnd(today);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["inventory", "counts"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory", "count-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory", "count-lines"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory"] }),
    ]);
  };
  const draftFor = (line: InventoryStocktakeLine): LineDraft => drafts[line.line_id] ?? {
    quantity: line.entered_qty !== null && line.entered_qty !== undefined ? String(line.entered_qty) : line.counted_qty === null ? "" : String(line.counted_qty),
    unit: (line.entered_unit ?? line.base_unit) as InventoryUnit,
    note: line.note ?? "",
    markWastage: line.counted_qty === null ? isExpired(line, selected?.count_date ?? today) : line.mark_wastage,
  };
  const updateDraft = (lineId: string, update: Partial<LineDraft>) => {
    const line = countLines.find((row) => row.line_id === lineId);
    if (!line) return;
    setDrafts((current) => ({ ...current, [lineId]: { ...(current[lineId] ?? draftFor(line)), ...update } }));
  };
  const draftIsDirty = (line: InventoryStocktakeLine) => {
    const draft = drafts[line.line_id];
    if (!draft) return false;
    return draft.quantity !== (line.entered_qty === null || line.entered_qty === undefined
      ? line.counted_qty === null ? "" : String(line.counted_qty) : String(line.entered_qty))
      || draft.unit !== (line.entered_unit ?? line.base_unit)
      || draft.note !== (line.note ?? "") || draft.markWastage !== line.mark_wastage;
  };
  const validateLine = (line: InventoryStocktakeLine, draft: LineDraft) => {
    const issue = quantityIssue(line, draft);
    if (issue) throw new Error(issue);
    return Number(draft.quantity.trim());
  };
  const saveChangedLines = async () => {
    const changed = countLines.filter(draftIsDirty);
    const quantities = changed.map((line) => validateLine(line, draftFor(line)));
    const saved: string[] = [];
    try {
      for (const [index, line] of changed.entries()) {
        const draft = draftFor(line);
        await saveInventoryStocktakeLine({
          lineId: line.line_id, expectedVersion: line.version, quantity: quantities[index],
          unit: draft.unit, note: draft.note, markWastage: draft.markWastage,
        });
        saved.push(line.line_id);
      }
    } catch (issue) {
      if (saved.length) {
        setDrafts((current) => {
          const next = { ...current };
          for (const id of saved) delete next[id];
          return next;
        });
        await refresh();
      }
      throw issue;
    }
    setDrafts((current) => {
      const next = { ...current };
      for (const line of changed) delete next[line.line_id];
      return next;
    });
  };
  const hasPageEdits = countLines.some(draftIsDirty);
  const discardPageEdits = () => {
    setDrafts((current) => {
      const next = { ...current };
      for (const line of countLines) delete next[line.line_id];
      return next;
    });
    setError(""); setSuccess("");
  };
  useEffect(() => {
    if (!hasPageEdits) return;
    let leaving = false;
    const warn = (event: BeforeUnloadEvent) => { if (!leaving) event.preventDefault(); };
    const guardLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== "_self") ||
          link.origin !== window.location.origin || link.href === window.location.href) return;
      if (!window.confirm("Is safhe ki tabdeeliyan save nahi hui. Kya aap jana chahte hain?")) {
        event.preventDefault(); event.stopPropagation();
      } else {
        leaving = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guardLink, true);
    };
  }, [hasPageEdits]);

  const startCount = async () => {
    if (!canCount || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      if (scope === "category" && !categoryId) throw new Error("Ginti ke liye active category chunein.");
      if (scope === "items" && !itemIds.length) throw new Error("Kam az kam ek active item chunein.");
      if (!isOwner && !counterIds.length) throw new Error("Ginti karne wala Super worker chunein.");
      const input = {
        countDate: today, scope, categoryId: scope === "category" ? categoryId : null,
        itemIds: scope === "items" ? itemIds : [], blind, counterIds, note: countNote,
      };
      const payload = JSON.stringify(input);
      if (startRequestPayload.current !== payload || !requestId.current) {
        startRequestPayload.current = payload;
        requestId.current = crypto.randomUUID();
      }
      const id = await createInventoryStocktake({
        requestId: requestId.current, ...input,
      });
      requestId.current = ""; startRequestPayload.current = "";
      setSelectedId(id); setHistoryPage(0); setPage(0); setSearch(""); setFilter("all");
      setCreateOpen(false); setCountNote("");
      await refresh();
      setSuccess("Ginti shuru ho gayi. Har batch aur purane stock ko alag line par ginein.");
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };

  const savePage = async () => {
    if (!activeId || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await saveChangedLines();
      await refresh();
      setLastSaved(new Intl.DateTimeFormat("en-PK", { hour: "numeric", minute: "2-digit" }).format(new Date()));
      setSuccess("Is safhe ki ginti save ho gayi.");
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const submitForReview = async () => {
    if (!activeId || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await saveChangedLines();
      await submitInventoryStocktake(activeId);
      if (isOwner) setFilter("review");
      await refresh();
      setSuccess("Ginti malik ki jaach ke liye bhej di gayi.");
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const postCount = async () => {
    if (!selected || busy) return;
    const reason = postReason.trim();
    if (reason.length < 3) { setError("Malik ki tasdeeq ki wajah kam az kam 3 harf mein likhein."); return; }
    setBusy(true); setError(""); setSuccess("");
    try {
      const reasonChanges = countLines.filter((line) => {
        if (line.counted_qty === null || line.counted_qty === line.expected_qty) return false;
        return draftFor(line).note.trim() !== (line.note ?? "");
      });
      for (const line of reasonChanges) {
        const note = draftFor(line).note.trim();
        if (note.length < 3) throw new Error(`${line.item_name}: har farq ki wajah kam az kam 3 harf mein likhein.`);
        await saveInventoryCountReviewNote(line.line_id, line.version, note);
      }
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const alertsBefore = queryClient.getQueryData<InventoryAlert[]>(INVENTORY_ALERTS_QUERY_KEY)
        ?? await queryClient.fetchQuery({ queryKey: INVENTORY_ALERTS_QUERY_KEY, queryFn: () => getInventoryAlerts() }).catch(() => undefined);
      await postInventoryStocktake(activeId, requestId.current, reason);
      requestId.current = "";
      setDrafts({});
      setPostOpen(false); setPostReason("");
      await refresh();
      setSuccess("Stock ginti post ho gayi. Adjustment stock history mein audited hai; paison par asar nahi hua.");
      // Refresh the shared bell and banner after the stock transaction commits.
      try {
        await queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY, refetchType: "none" });
        const alertsAfter = await queryClient.fetchQuery({ queryKey: INVENTORY_ALERTS_QUERY_KEY, queryFn: () => getInventoryAlerts(), staleTime: 0 });
        const transitioned = inventoryRiskTransitions(alertsBefore, alertsAfter, alertsAfter.map((alert) => alert.item_id));
        if (transitioned.length) window.dispatchEvent(new CustomEvent("dairy:inventory-stock-changed", { detail: { itemIds: transitioned } }));
      } catch { /* Posting succeeded; the alerts can refresh on the next visit. */ }
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const cancelCount = async () => {
    if (!selected || cancelReason.trim().length < 3 || busy) {
      if (cancelReason.trim().length < 3) setError("Radd karne ki wajah kam az kam 3 harf mein likhein.");
      return;
    }
    setBusy(true); setError(""); setSuccess("");
    try {
      await cancelInventoryStocktake(activeId, cancelReason);
      setDrafts({});
      setCancelOpen(false); setCancelReason("");
      await refresh();
      setSuccess("Ginti radd ho gayi. Stock aur Galla mein koi entry nahi bani.");
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const addFoundLine = async () => {
    if (!activeId || !foundItemId || !foundBatch.trim() || busy) return;
    setFoundError("");
    if (foundExpiry && foundExpiry < (selected?.count_date ?? today)) {
      setFoundError("Miyaad ki tareekh ginti ki tareekh se pehle nahi ho sakti.");
      return;
    }
    setBusy(true); setError("");
    try {
      const item = visibleItems.find((row) => row.id === foundItemId);
      await addFoundInventoryCountLine({
        countId: activeId, itemId: foundItemId, batchCode: foundBatch.trim(), expiryDate: foundExpiry || null,
        unit: item?.base_unit ?? "piece", note: foundNote,
      });
      setFoundOpen(false); setFoundItemId(""); setFoundSearch(""); setFoundBatch(""); setFoundExpiry(""); setFoundNote("");
      await refresh();
      setSuccess("Naya mila hua batch ginti mein add ho gaya. Ab is ki asal miqdar likhein.");
    } catch (issue) { setFoundError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const recountLine = async (line: InventoryStocktakeLine) => {
    const reason = window.prompt("Dobara ginti ki wajah (kam az kam 3 harf):");
    if (!reason) return;
    setBusy(true); setError("");
    try {
      await recountInventoryCountLine(line.line_id, reason);
      setDrafts((current) => { const next = { ...current }; delete next[line.line_id]; return next; });
      setFilter("all"); setPage(0);
      await refresh();
      setSuccess(`${line.item_name}: line taza stock ke sath dobara khul gayi.`);
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };

  const loadAllLines = async () => {
    if (!activeId) return [];
    return getInventoryStocktakePrintLines(activeId, 10_000);
  };
  const downloadPdf = async (countId: string) => {
    setBusy(true); setError("");
    try {
      const [rows, reportSummary, farmSettings] = await Promise.all([
        getInventoryStocktakePrintLines(countId, 10_000),
        getInventoryStocktakeSummary(countId),
        getSettings().catch(() => null),
      ]);
      const reportCount = history.data?.find((count) => count.id === countId);
      const [{ jsPDF }, { autoTable }, developerLogo] = await Promise.all([
        import("jspdf"), import("jspdf-autotable"), loadPdfDeveloperLogo(),
      ]);
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      await installPdfFonts(pdf);
      const trackingUrl = pdfTrackingUrl("stock-count");
      const [developerQr, logo] = await Promise.all([loadPdfDeveloperQr(trackingUrl), loadPdfLogo()]);
      const margin = 13;
      const reportNo = countNo(Number(reportSummary?.count_no ?? reportCount?.count_no ?? 0));
      const reportDate = toDateLabel(reportSummary?.count_date ?? reportCount?.count_date ?? today);
      const hideSystem = Boolean(reportSummary?.blind && !isOwner);
      const reportOwner = farmSettings?.owner_name?.trim() || "Malik";
      const reportFarm = farmSettings?.farm_name?.trim() || "Farm";
      const reportPhone = farmSettings?.contact_phone?.trim();
      const header = () => {
        pdf.addImage(logo, getPdfLogoFormat(), margin, 10, 11, 11);
        pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(13); pdf.setTextColor(23, 41, 28);
        pdf.text(reportFarm, margin + 15, 14.5);
        pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(83, 95, 86);
        pdf.text(`${reportOwner}${reportPhone ? ` · ${reportPhone}` : ""}`, margin + 15, 19);
        pdf.setFont("BricolageGrotesque", "bold"); pdf.setFontSize(11.5); pdf.setTextColor(23, 41, 28);
        pdf.text("Stock ginti report / Physical stock count", margin, 29);
        pdf.setFont("NotoSans", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(29, 70, 38);
        pdf.text(`${reportNo} · ${reportDate}`, pdf.internal.pageSize.getWidth() - margin, 14.5, { align: "right" });
        pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(83, 95, 86);
        pdf.text(statusLabel[reportSummary?.status ?? reportCount?.status ?? "posted"], pdf.internal.pageSize.getWidth() - margin, 19, { align: "right" });
        pdf.setFont("NotoSans", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(29, 70, 38);
        pdf.text("Ginti ka farq sirf stock movement banata hai; paison ke hisaab par asar nahi hota.", margin, 34);
      };
      header();
      const counters = Array.isArray(reportSummary?.counters)
        ? reportSummary.counters.map((entry) => entry && typeof entry === "object" && "name" in entry
          ? `${String(entry.name)}${"worker_no" in entry && entry.worker_no ? ` (${String(entry.worker_no)})` : ""}` : "").filter(Boolean).join(", ")
        : "Malik";
      const scopeText = scopeLabel(reportSummary?.scope ?? reportCount?.scope ?? "all",
        activeCategories.find((category) => category.id === reportSummary?.scope_category_id)?.name);
      const method = reportSummary?.blind ? "Andhi ginti" : "Khuli ginti";
      const postedAt = reportSummary?.posted_at ? new Date(reportSummary.posted_at).toLocaleString("en-PK") : "—";
      const meta = `Tareeqa: ${method} · ${scopeText} · Ginne wale: ${counters || "Malik"} · Post: ${postedAt} · Shuru: ${reportSummary?.started_at ? new Date(reportSummary.started_at).toLocaleString("en-PK") : "—"}`;
      pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(83, 95, 86);
      pdf.text(pdf.splitTextToSize(meta, pdf.internal.pageSize.getWidth() - margin * 2).slice(0, 2), margin, 39);
      if (reportSummary?.note) pdf.text(pdf.splitTextToSize(`Note: ${reportSummary.note}`, pdf.internal.pageSize.getWidth() - margin * 2).slice(0, 1), margin, 46);
      const metrics = [
        ["Kul lines", amount(reportSummary?.line_count ?? rows.length)],
        ["Gini gayi", amount(reportSummary?.counted_count ?? rows.filter((line) => line.counted_qty !== null).length)],
        ["Farq", hideSystem ? "—" : amount(reportSummary?.variance_count)],
        ["Stale", amount(reportSummary?.stale_count)],
        ["Stock movements", amount(reportSummary?.adjustment_count)],
        ["Zaya", amount(reportSummary?.wastage_count)],
      ];
      const metricY = reportSummary?.note ? 52 : 47;
      const metricGap = 3;
      const metricWidth = (pdf.internal.pageSize.getWidth() - margin * 2 - metricGap * (metrics.length - 1)) / metrics.length;
      metrics.forEach(([label, value], index) => {
        const x = margin + index * (metricWidth + metricGap);
        pdf.setFillColor(244, 247, 242); pdf.setDrawColor(218, 226, 216); pdf.roundedRect(x, metricY, metricWidth, 13, 1.5, 1.5, "FD");
        pdf.setFont("NotoSans", "normal"); pdf.setFontSize(6.5); pdf.setTextColor(94, 108, 97); pdf.text(label, x + 2, metricY + 4.5);
        pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(29, 70, 38); pdf.text(value, x + 2, metricY + 10.5);
      });
      if (reportSummary?.post_reason) {
        pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.setTextColor(83, 95, 86);
        pdf.text(pdf.splitTextToSize(`Malik ki wajah: ${reportSummary.post_reason}`, pdf.internal.pageSize.getWidth() - margin * 2).slice(0, 1), margin, metricY + 17);
      }
      const tableStart = Math.max(metricY + (reportSummary?.post_reason ? 23 : 16), 64);
      const reportTable = buildInventoryStocktakePdfTable(rows, hideSystem);
      autoTable(pdf, {
        startY: tableStart, margin: { top: 56, left: margin, right: margin, bottom: 36 },
        head: [reportTable.head], body: reportTable.body,
        styles: { font: "NotoSans", fontSize: 7.4, cellPadding: 1.5, overflow: "linebreak", lineColor: [226, 229, 223], lineWidth: .15 },
        headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [250, 251, 248] },
        willDrawPage: () => header(),
      });
      const finalY = (pdf as typeof pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableStart;
      let signatureY = finalY + 15;
      if (signatureY + 12 > pdf.internal.pageSize.getHeight() - 38) { pdf.addPage(); header(); signatureY = 44; }
      const signatureGap = 20;
      const signatureWidth = (pdf.internal.pageSize.getWidth() - margin * 2 - signatureGap) / 2;
      pdf.setDrawColor(143, 157, 146); pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.setTextColor(83, 95, 86);
      pdf.line(margin, signatureY, margin + signatureWidth, signatureY);
      pdf.text(`Ginti karne wale: ${counters || "Malik"}`, margin, signatureY + 5);
      const ownerX = margin + signatureWidth + signatureGap;
      pdf.line(ownerX, signatureY, ownerX + signatureWidth, signatureY);
      pdf.text(`${reportOwner} · Malik / Approved by`, ownerX, signatureY + 5);
      const pages = pdf.getNumberOfPages();
      const printedAt = formatPdfPrintTimestamp();
      for (let pageNumber = 1; pageNumber <= pages; pageNumber++) {
        pdf.setPage(pageNumber);
        addPdfDocumentFooter(pdf, {
          leftLabel: "Inventory", page: pageNumber, pageCount: pages, margin, developerLogo, developerQr,
          trackingUrl, printedAt,
        });
      }
      pdf.save(`stock-count-${reportNo}.pdf`);
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const downloadCsv = async () => {
    setBusy(true); setError("");
    try {
      const rows = await loadAllLines();
      const csv = buildInventoryStocktakeCsv(rows);
      const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = `stock-count-${countNo(Number(selected?.count_no ?? 0))}.csv`; link.click();
      URL.revokeObjectURL(url);
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };
  const printBlankSheet = async () => {
    setBusy(true); setError("");
    try {
      setPrintRows(await getInventoryStocktakePrintLines(activeId, 10_000));
      setPrintBlank(true);
      window.addEventListener("afterprint", () => { setPrintRows(null); setPrintBlank(false); }, { once: true });
      window.setTimeout(() => window.print(), 300);
    } catch (issue) { setError(errorText(issue)); }
    finally { setBusy(false); }
  };

  if (history.isPending) return <section className={styles.card}><p role="status">Stock ginti load ho rahi hai…</p></section>;
  if (history.error) return <section className={styles.card}><p role="alert" className={styles.error}>{errorText(history.error)}</p><button className={styles.outline} type="button" onClick={() => void history.refetch()}>Dobara koshish karein</button></section>;

  return <section className={styles.stocktake} aria-labelledby="stocktake-title">
    <div className={styles.stats}>
      <article><span>Aakhri mukammal ginti</span><strong>{lastPosted ? toDateLabel(lastPosted.count_date) : "Abhi nahi"}</strong></article>
      <article><span>Jaari ginti</span><strong>{openCount ? `${countNo(Number(openCount.count_no))} · ${openProgress}%` : "Koi nahi"}</strong></article>
      <article><span>Pichli ginti ka farq</span><strong>{lastPosted ? (lastPosted.variance_count === null ? "Andhi ginti" : `${lastPosted.variance_count} items`) : "—"}</strong></article>
      <article><span>Agli ginti</span><strong>{toDateLabel(suggestedNext)}</strong></article>
    </div>
    <p className={styles.notice}>Ginti post hone par har farq audited “Stock durust” movement banata hai. Galla, Kharcha ya purchase amount nahi badalta. Radd ginti stock nahi badalti.</p>
    <div className={styles.card}>
      <header className={styles.cardHead}>
        <div><h2 id="stocktake-title">Stock ginti (physical count) <span className={styles.newTag}>NEW</span></h2>
          <p>Batch aur purane stock ki alag alag asal ginti likhein. Ginti live stock ko tab tak nahi badalti jab tak malik post na kare.</p></div>
        {!openCount && canCount && <button className={styles.primary} type="button" onClick={() => { setError(""); setCreateOpen(true); }}>＋ Nayi ginti shuru karein</button>}
      </header>
      {error && !createOpen && !postOpen && !cancelOpen && <p role="alert" className={styles.error}>{error}</p>}
      {success && <p role="status" className={styles.success}>{success}</p>}
      {!history.data?.length && !selected && <div className={styles.empty}><strong>Abhi koi stock ginti nahi.</strong><span>Ginti shuru karne par har active item aur batch ka expected stock snapshot hoga.</span></div>}
      {history.data?.length ? <div className={styles.tableWrap}>
        <table><thead><tr><th>No.</th><th>Ginti ki tareekh</th><th>Daira</th><th>Haalat</th><th>Progress</th><th>Farq</th><th>Kis ne</th><th>Action</th></tr></thead>
          <tbody>{history.data.map((count) => {
            const counters = Array.isArray(count.counters) ? count.counters as { staff_id: string; name: string; worker_no?: string }[] : [];
            const progress = Math.round(Number(count.counted_count) * 100 / Math.max(Number(count.line_count), 1));
            const isOpen = count.status === "counting" || count.status === "review";
            const rowSelected = count.id === activeId;
            return <tr key={count.id} className={rowSelected ? styles.selectedRow : ""} onClick={() => { if (hasPageEdits || busy) return; setSelectedId(count.id); setPage(0); setSearch(""); setFilter(count.status === "review" && isOwner ? "review" : "all"); setError(""); }}>
              <th scope="row">{countNo(Number(count.count_no))}</th><td>{toDateLabel(count.count_date)}</td>
              <td>{scopeLabel(count.scope, activeCategories.find((category) => category.id === count.scope_category_id)?.name)}</td>
              <td><span className={styles.status}>{statusLabel[count.status] ?? count.status}</span></td>
              <td><strong>{count.counted_count} / {count.line_count}</strong><span className={styles.progress}><i style={{ width: `${progress}%` }} /></span></td>
              <td>{count.variance_count === null ? "—" : Number(count.variance_count) ? `${count.variance_count} farq` : "Koi farq nahi"}</td>
              <td>{counters.map((counter) => `${counter.name}${counter.worker_no ? ` (${counter.worker_no})` : ""}`).join(" + ") || "Malik"}</td>
              <td>{isOpen && canCount ? <button className={styles.outline} type="button" disabled={busy || hasPageEdits} onClick={(event) => { event.stopPropagation(); setSelectedId(count.id); setPage(0); setSearch(""); setFilter(count.status === "review" && isOwner ? "review" : "all"); }}>Jaari rakhein</button>
                : count.status === "posted" ? <button className={styles.outline} type="button" disabled={busy || hasPageEdits} onClick={(event) => { event.stopPropagation(); setSelectedId(count.id); void downloadPdf(count.id); }}>PDF</button>
                : <span>—</span>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div> : null}
      {Number(history.data?.[0]?.matched_count ?? 0) > HISTORY_PAGE_SIZE && <div className={styles.pagination}>
        <button type="button" disabled={historyPage === 0 || history.isFetching || hasPageEdits || busy} onClick={() => setHistoryPage((value) => Math.max(0, value - 1))}>Pichli</button>
        <span>{historyPage * HISTORY_PAGE_SIZE + 1}–{Math.min((historyPage + 1) * HISTORY_PAGE_SIZE, Number(history.data?.[0]?.matched_count ?? 0))}</span>
        <button type="button" disabled={(historyPage + 1) * HISTORY_PAGE_SIZE >= Number(history.data?.[0]?.matched_count ?? 0) || history.isFetching || hasPageEdits || busy} onClick={() => setHistoryPage((value) => value + 1)}>Agli</button>
      </div>}
    </div>

    {selected && <div className={styles.card}>
      <div className={styles.detailHeading}>
        <div><small>{countNo(Number(selected.count_no))} · {toDateLabel(selected.count_date)} · {scopeLabel(selected.scope, activeCategories.find((category) => category.id === selected.scope_category_id)?.name)} · {isBlindForCounter ? "Andhi ginti (chhupayein)" : "System miqdar dikh rahi"}</small>
          <h2>{selected.status === "review" ? "Jaanch aur post" : selected.status === "posted" ? "Stock ginti report" : selected.status === "cancelled" ? "Radd shuda ginti" : "Ginti sheet"}</h2></div>
        <ol aria-label="Ginti ke marahil" className={styles.steps}><li className={selected.status === "counting" ? styles.stepActive : ""}>1 Shuru</li><li className={selected.status === "counting" ? styles.stepActive : selected.status !== "cancelled" ? styles.stepDone : ""}>2 Ginti</li><li className={selected.status === "review" ? styles.stepActive : selected.status === "posted" ? styles.stepDone : ""}>3 Jaach</li><li className={selected.status === "posted" ? styles.stepActive : ""}>4 Post</li></ol>
      </div>
      {summary.isPending ? <p role="status">Khulasa load ho raha hai…</p> : null}
      {summary.error ? <p role="alert" className={styles.error}>{errorText(summary.error)}</p> : null}
      <div className={styles.progressPanel}>
        <div className={styles.progressTop}><strong>{countedCount} / {totalLines} lines gini gayi</strong><span>{staleCount ? `${staleCount} dobara ginein · ` : ""}{totalLines - countedCount} baqi</span></div>
        {selected.status === "review" && isOwner && staleCount > 0 && <p className={styles.error}>Ginti bhejne ke baad stock badla hai. Post karne se pehle stale lines dobara ginein. <button className={styles.inlineButton} type="button" onClick={() => { setFilter("stale"); setPage(0); }}>Stale lines dekhein</button></p>}
        <span className={styles.progress}><i style={{ width: `${Math.round(countedCount * 100 / Math.max(totalLines, 1))}%` }} /></span>
        {hasPageEdits && <div className={styles.pendingEdits} role="status">
          <span>Is safhe par unsaved tabdeeliyan hain. Aage jaane se pehle save karein.</span>
          {canEditCount && <button className={styles.outline} type="button" disabled={busy} onClick={() => void savePage()}>Tabdeeliyan save karein</button>}
          <button className={styles.outline} type="button" disabled={busy} onClick={discardPageEdits}>Tabdeeliyan hataein</button>
        </div>}
        <div className={styles.controls}>
          <input aria-label="Item ya batch dhoondein" type="search" disabled={busy || hasPageEdits} value={search} maxLength={100} placeholder="Item ya batch" onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
          <select aria-label="Ginti filter" disabled={busy || hasPageEdits} value={sheetFilter} onChange={(event) => { setFilter(event.target.value as Filter); setPage(0); }}>
            <option value="all">Sab {totalLines}</option><option value="uncounted">Baqi {Math.max(totalLines-countedCount,0)}</option>
            {!isBlindForCounter && <option value="variance">Farq wale</option>}{selected.status === "review" && isOwner && <option value="review">Malik ki jaach</option>}<option value="stale">Dobara ginein {staleCount}</option>
          </select>
          {canEditCount && <button className={styles.outline} type="button" disabled={busy || hasPageEdits} onClick={() => setFoundOpen((value) => !value)}>＋ Mila hua batch</button>}
          {selected.status === "posted" && <><button className={styles.outline} type="button" disabled={busy} onClick={() => void downloadPdf(activeId)}>PDF download</button><button className={styles.outline} type="button" disabled={busy} onClick={() => void downloadCsv()}>CSV</button></>}
          {canEditCount && <button className={styles.outline} type="button" disabled={busy || !totalLines} onClick={() => void printBlankSheet()}>Khaali sheet print</button>}
        </div>
      </div>
      {foundOpen && canEditCount && <div className={styles.foundForm}>
        <strong>Ginti mein mila hua batch</strong>
        <label>Item dhoondein<input type="search" value={foundSearch} onChange={(event) => setFoundSearch(event.target.value)} placeholder="Item ka naam" /></label>
        <label>Item<select value={foundItemId} disabled={items.isPending || Boolean(items.error)} onChange={(event) => setFoundItemId(event.target.value)}><option value="">Item chunein</option>{foundOptions.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.base_unit})</option>)}</select></label>
        {items.error && <p role="alert" className={styles.error}>{errorText(items.error)} <button className={styles.inlineButton} type="button" onClick={() => void items.refetch()}>Dobara</button></p>}
        {foundMatches.length > 100 && <small>Mazeed items ke liye naam dhoondein.</small>}
        <label>Batch code<input value={foundBatch} maxLength={100} onChange={(event) => setFoundBatch(event.target.value)} /></label>
        <label>Expiry (optional)<input type="date" value={foundExpiry} min={selected.count_date} onChange={(event) => setFoundExpiry(event.target.value)} /></label>
        <label>Note (optional)<input value={foundNote} maxLength={500} onChange={(event) => setFoundNote(event.target.value)} /></label>
        {foundError && <p role="alert" className={styles.error}>{foundError}</p>}
        <button className={styles.primary} type="button" disabled={busy || !foundItemId || !foundBatch.trim()} onClick={() => void addFoundLine()}>Batch add karein</button>
      </div>}
      {lines.isPending ? <p role="status" className={styles.message}>Items load ho rahe hain…</p> : null}
      {lines.error ? <p role="alert" className={styles.error}>{errorText(lines.error)} <button type="button" onClick={() => void lines.refetch()}>Dobara</button></p> : null}
      {!lines.isPending && !lines.error && !countLines.length ? <p className={styles.empty}>{search ? "Is naam ka item nahi mila." : filter === "uncounted" ? "Tamam lines gin li gayi hain." : "Is filter mein koi line nahi."}</p> : null}
      {countLines.length > 0 && <div className={styles.lineTableWrap}>
        <table className={styles.lineTable}><thead><tr><th>Item</th><th>Batch</th><th>Miyaad</th>{!isBlindForCounter && <th>System miqdar</th>}<th>Gini hui</th>{!isBlindForCounter && <th>Farq</th>}<th>Note / kaam</th><th></th></tr></thead>
          <tbody>{countLines.map((line) => {
            const draft = draftFor(line);
            const quantityError = drafts[line.line_id] ? quantityIssue(line, draft) : null;
            const variance = draft.quantity.trim() === "" || quantityError || line.expected_qty === null ? null
              : toBaseUnit(Number(draft.quantity), draft.unit, line.base_unit as InventoryUnit) - Number(line.expected_qty);
            const expired = isExpired(line, selected.count_date);
            const varianceLine = variance !== null && Math.abs(variance) > .0000005;
            return <tr key={line.line_id} className={line.is_stale ? styles.staleRow : varianceLine ? styles.varianceRow : ""}>
              <th scope="row">{line.item_name}<small>{line.base_unit}{line.is_found ? " · Mila hua batch" : line.is_legacy ? " · Purana stock" : ""}</small></th>
              <td data-label="Batch">{line.is_legacy ? <span className={styles.pill}>Purana stock</span> : line.batch_code ?? line.found_batch_code ?? "—"}</td>
              <td data-label="Miyaad">{line.expiry_date ?? line.found_expiry_date ? shortDate((line.expiry_date ?? line.found_expiry_date)!) : "Miyaad nahi"}{expired && <span className={styles.expired}>Guzar gayi</span>}</td>
              {!isBlindForCounter && <td data-label="System miqdar">{amount(line.expected_qty)} {line.base_unit}</td>}
              <td data-label="Gini hui"><div className={styles.countEntry}>
                <div className={styles.quantityControl}>
                  <button type="button" aria-label={`${line.item_name} ginti kam karein`} disabled={!canEditCount || busy || line.is_stale}
                    onClick={() => updateDraft(line.line_id, { quantity: String(Math.max(0, Number(draft.quantity || 0) - 1)) })}>−</button>
                  <input aria-label={`${line.item_name} ${line.batch_code ?? line.found_batch_code ?? ""} ki asal ginti`} type="number" min="0" max="99999999.999999" step="0.000001" inputMode="decimal"
                    aria-invalid={Boolean(quantityError)} aria-describedby={quantityError ? `quantity-${line.line_id}-error` : undefined}
                    disabled={!canEditCount || busy || line.is_stale} value={draft.quantity} placeholder="ginein"
                    onChange={(event) => updateDraft(line.line_id, { quantity: event.target.value })} />
                  <button type="button" aria-label={`${line.item_name} ginti barhayein`} disabled={!canEditCount || busy || line.is_stale}
                    onClick={() => updateDraft(line.line_id, { quantity: String(Number(draft.quantity || 0) + 1) })}>＋</button>
                </div>
                <select aria-label={`${line.item_name} ginti ki unit`} value={draft.unit} disabled={!canEditCount || busy || line.is_stale}
                  onChange={(event) => updateDraft(line.line_id, { unit: event.target.value as InventoryUnit })}>
                  {compatibleUnits(line.base_unit).map((unit) => <option key={unit} value={unit}>{INVENTORY_UNIT_LABEL[unit]}</option>)}
                </select>
              </div>{quantityError && <small id={`quantity-${line.line_id}-error`} className={styles.fieldError}>{quantityError}</small>}</td>
              {!isBlindForCounter && <td data-label="Farq" className={varianceLine ? styles.variance : styles.noVariance}>{variance === null ? "—" : `${variance > 0 ? "+" : ""}${amount(variance)} ${line.base_unit}`}</td>}
              <td data-label="Note / kaam" className={styles.noteCell}>
                {selected.status === "review" && isOwner && <div className={styles.reviewActions}>
                  {varianceLine && <span className={styles.reviewAction}>{variance! < 0 ? "Stock kam karein" : "Stock barhayein"}</span>}
                  {line.mark_wastage && <span className={styles.wastageAction}>Zaya</span>}
                </div>}
                <input aria-label={`${line.item_name} ka note ya wajah`} value={draft.note} maxLength={500} placeholder={selected.status === "review" && varianceLine ? "Wajah (warna malik ki tasdeeq)" : "Note / wajah"}
                  disabled={(!canEditCount && !(selected.status === "review" && isOwner && varianceLine)) || busy}
                  onChange={(event) => updateDraft(line.line_id, { note: event.target.value })} />
                {expired && canEditCount && <label className={styles.waste}><input type="checkbox" checked={draft.markWastage} disabled={busy} onChange={(event) => updateDraft(line.line_id, { markWastage: event.target.checked })} /> Zaya mein daalein</label>}
              </td>
              <td data-label="Action">{line.is_stale && canRecountLine ? <button className={styles.outline} type="button" disabled={busy} onClick={() => void recountLine(line)}>Dobara ginein</button>
                : selected.status === "review" && isOwner && varianceLine ? <button className={styles.outline} type="button" disabled={busy || draft.note.trim().length < 3 || draft.note.trim() === (line.note ?? "")}
                  onClick={async () => { setBusy(true); setError(""); try { await saveInventoryCountReviewNote(line.line_id, line.version, draft.note); setDrafts((current) => { const next = { ...current }; delete next[line.line_id]; return next; }); await refresh(); } catch (issue) { setError(errorText(issue)); } finally { setBusy(false); } }}>Wajah save</button>
                : null}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {matchCount > PAGE_SIZE && <div className={styles.pagination}>
        <button type="button" disabled={page === 0 || lines.isFetching || hasPageEdits || busy} onClick={() => setPage((value) => Math.max(0, value - 1))}>Pichli</button>
        <span>{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, matchCount)} / {matchCount}</span>
        <button type="button" disabled={(page + 1) * PAGE_SIZE >= matchCount || lines.isFetching || hasPageEdits || busy} onClick={() => setPage((value) => value + 1)}>Agli</button>
      </div>}
      <div className={styles.actionBar}>
        <p>{lastSaved ? `Aakhri save ${lastSaved}. ` : ""}Har ginti line alag stock ledger se milti hai. Ginti radd karne se stock nahi badalta.</p>
        {canEditCount && <><button className={styles.outline} type="button" disabled={busy || !countLines.some(draftIsDirty)} onClick={() => void savePage()}>{busy ? "Save ho raha hai…" : "Is safhe ko save karein"}</button>
          <button className={styles.primary} type="button" disabled={busy || countedCount < totalLines || staleCount > 0} onClick={() => void submitForReview()}>Jaanch ke liye bhejein →</button>
          {isOwner && <button className={styles.danger} type="button" disabled={busy || hasPageEdits} onClick={() => { setError(""); setCancelOpen(true); }}>Ginti radd karein</button>}</>}
        {selected.status === "review" && isOwner && <><button className={styles.outline} type="button" disabled={busy || hasPageEdits} onClick={() => { setError(""); setCancelOpen(true); }}>Ginti wapas / radd karein</button>
          <button className={styles.primary} type="button" disabled={busy || staleCount > 0} onClick={() => { setError(""); setPostOpen(true); }}>Post karein ({Number(selected.variance_count ?? 0) + Number(selected.wastage_count ?? 0)} movements)</button></>}
        {selected.status === "posted" && <><button className={styles.outline} type="button" disabled={busy} onClick={() => void downloadPdf(activeId)}>PDF download</button><button className={styles.outline} type="button" disabled={busy} onClick={() => void downloadCsv()}>CSV</button></>}
      </div>
    </div>}

    {createOpen && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) setCreateOpen(false); }}>
      <section ref={dialogRef} tabIndex={-1} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="create-title">
        <header><div><small>Nayi ginti · {today}</small><h2 id="create-title">Stock ginti shuru karein</h2></div><button className={styles.close} type="button" disabled={busy} aria-label="Band karein" onClick={() => setCreateOpen(false)}>×</button></header>
        <div className={styles.drawerBody}>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          {(setup.error || items.error) && <p role="alert" className={styles.error}>{errorText(setup.error ?? items.error)} <button className={styles.inlineButton} type="button" onClick={() => { void setup.refetch(); void items.refetch(); }}>Dobara koshish karein</button></p>}
          <label>Ginti ki tareekh<input type="date" value={today} disabled max={today} /><small>Ginti ek hi farm-day mein mukammal aur post karein.</small></label>
          <fieldset><legend>Kya ginna hai?</legend><div className={styles.segment}>
            <button type="button" aria-pressed={scope === "all"} onClick={() => setScope("all")}>Tamam items</button>
            <button type="button" aria-pressed={scope === "category"} onClick={() => setScope("category")}>Aik qism</button>
            <button type="button" aria-pressed={scope === "items"} onClick={() => setScope("items")}>Chune hue items</button>
          </div></fieldset>
          {scope === "category" && <label>Category<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Qism chunein</option>{activeCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>}
          {scope === "items" && <div className={styles.itemPicker}><label>Item dhoondein<input type="search" value={itemSearch} onChange={(event) => setItemSearch(event.target.value)} placeholder="Naam likhein" /></label>
            <div>{pickerMatches.slice(0, 100).map((item) => <label key={item.id}><input type="checkbox" checked={itemIds.includes(item.id)} onChange={(event) => setItemIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />{item.name} · {item.base_unit}</label>)}</div><small>{itemIds.length} items chune gaye{pickerMatches.length > 100 ? " · Mazeed ke liye naam dhoondein." : ""}</small></div>}
          <label className={styles.checkRow}><input type="checkbox" checked={blind} onChange={(event) => setBlind(event.target.checked)} />Andhi ginti (chhupayein)<small>Counter ko system miqdar aur farq nahi dikhega; malik review mein dekh sakta hai.</small></label>
          <fieldset><legend>Ginne wale</legend><div className={styles.counterList}>{activeStaff.map((staff) => <label key={staff.id}><input type="checkbox" checked={counterIds.includes(staff.id)} onChange={(event) => setCounterIds((current) => event.target.checked ? [...current, staff.id] : current.filter((id) => id !== staff.id))} />{staff.name} ({staff.worker_no})</label>)}</div><small>Super worker ko count tabhi dikhega jab us ka naam yahan assigned ho.</small></fieldset>
          <label>Note (ikhtiyari)<textarea maxLength={500} value={countNote} onChange={(event) => setCountNote(event.target.value)} placeholder="Misal: December ka monthly stock count" /></label>
          <p className={styles.info}>
            {stockBalances.isPending ? "Stock ka andaza load ho raha hai…" : stockBalances.error
              ? <>Stock ka andaza load nahi hua. <button type="button" className={styles.inlineButton} onClick={() => void stockBalances.refetch()}>Dobara koshish karein</button></>
              : scopeItems.length === 0 ? "Ginti ke liye kam az kam ek active item chunein."
              : balancePreviewLimited ? "Batch preview ki had poori ho gayi. Asal lines ginti shuru hone par system banayega."
              : `Is daire mein taqriban ${previewLineCount} alag batch/stock lines, ${scopeItems.length} items ke liye hain.`}
            <br />Ginti shuru hote hi har batch, purana stock aur zero-stock item ka system snapshot mehfooz hota hai. Ginti khud stock ya paison ko nahi badalti.
          </p>
        </div>
        <footer><button className={styles.outline} type="button" disabled={busy} onClick={() => setCreateOpen(false)}>Wapas</button><button className={styles.primary} type="button" disabled={busy || setup.isPending || items.isPending || stockBalances.isPending || Boolean(stockBalances.error) || !scopeItems.length} onClick={() => void startCount()}>{busy ? "Ginti shuru ho rahi hai…" : "Ginti shuru karein"}</button></footer>
      </section>
    </div>}

    {postOpen && <div className={styles.backdrop}><section ref={dialogRef} tabIndex={-1} className={styles.confirmDialog} role="dialog" aria-modal="true" aria-labelledby="post-title">
      <h2 id="post-title">Ginti post karein?</h2><p>Farq stock history mein movements banayega. Galla, Kharcha ya purchase amount nahi badlega. Post ke baad ginti edit nahi ho sakti.</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <label>Malik ki tasdeeq — wajah (kam az kam 3 harf)<textarea maxLength={500} value={postReason} onChange={(event) => setPostReason(event.target.value)} placeholder="December ginti check karke tasdeeq ki" /></label>
      <div><button className={styles.outline} type="button" disabled={busy} onClick={() => setPostOpen(false)}>Wapas</button><button className={styles.primary} type="button" disabled={busy || postReason.trim().length < 3} onClick={() => void postCount()}>{busy ? "Post ho raha hai…" : "Post karein"}</button></div>
    </section></div>}
    {cancelOpen && <div className={styles.backdrop}><section ref={dialogRef} tabIndex={-1} className={styles.confirmDialog} role="dialog" aria-modal="true" aria-labelledby="cancel-title">
      <h2 id="cancel-title">Ginti radd karein?</h2><p>Radd karne se koi stock movement ya financial entry nahi banegi.</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <label>Radd karne ki wajah (kam az kam 3 harf)<textarea maxLength={500} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} /></label>
      <div><button className={styles.outline} type="button" disabled={busy} onClick={() => setCancelOpen(false)}>Wapas</button><button className={styles.danger} type="button" disabled={busy || cancelReason.trim().length < 3} onClick={() => void cancelCount()}>{busy ? "Radd ho rahi hai…" : "Ginti radd karein"}</button></div>
    </section></div>}
    {printRows && <div className={`${styles.printReport} stocktakePrint`} aria-hidden="true">
      <h1>Stock ginti sheet · {countNo(Number(selected?.count_no ?? 0))}</h1>
      <p>Tareekh: {selected ? toDateLabel(selected.count_date) : ""} · {selected?.blind ? "Andhi ginti" : "System miqdar dikh rahi"}</p>
      <table><thead><tr><th>Item</th><th>Batch</th><th>Miyaad</th>{!selected?.blind && <th>System</th>}<th>Gini hui</th>{!printBlank && !selected?.blind && <th>Farq</th>}<th>Note / wajah</th></tr></thead>
        <tbody>{printRows.map((line) => <tr key={line.line_id}><td>{line.item_name}</td><td>{line.batch_code ?? line.found_batch_code ?? (line.is_legacy ? "Purana stock" : "—")}</td><td>{expiryLabel(line)}</td>{!selected?.blind && <td>{amount(line.expected_qty)}</td>}<td>{printBlank ? "" : amount(line.counted_qty)}</td>{!printBlank && !selected?.blind && <td>{amount(line.variance)}</td>}<td>{printBlank ? "" : line.note ?? ""}</td></tr>)}</tbody>
      </table>
      <footer className={styles.printFooter}><a href="https://codingmoves.com">CodingMoves.com</a> · Developed by Coding Moves · contact@codingmoves.com · +92 371 0178815</footer>
    </div>}
  </section>;
}
