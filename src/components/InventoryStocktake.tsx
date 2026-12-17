"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { farmToday, shortDate } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import {
  cancelInventoryStocktake, createInventoryStocktake, finalizeInventoryStocktake,
  getInventoryStocktakeLines, getInventoryStocktakePrintLines, getInventoryStocktakes,
  saveInventoryStocktakeCounts, type InventoryStocktakeLine,
} from "@/lib/farm-inventory";
import { can, useFarmAccess } from "@/lib/farm-access";
import styles from "./FarmInventory.module.css";

const PAGE_SIZE = 50;
const SESSION_PAGE_SIZE = 20;
const PRINT_LIMIT = 10_000;
const EMPTY_DRAFTS: Record<string, DraftEntry> = {};
type CountDraft = { quantity: string; reason: string };
type CountSave = { line_id: string; counted_quantity: number | null; reason: string };
type DraftEntry = {
  original: CountDraft;
  value: CountDraft;
  expectedQuantity: number;
  itemName: string;
};
type SessionDrafts = Record<string, Record<string, DraftEntry>>;
const EMPTY_LINES: InventoryStocktakeLine[] = [];
const countText = (value: number | string | null) => value === null ? "—" : Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 });
const safeError = (error: unknown) => friendlyError(error);

function varianceFor(line: InventoryStocktakeLine, draft?: CountDraft) {
  if (!draft || draft.quantity.trim() === "") return null;
  const count = Number(draft.quantity);
  if (!Number.isFinite(count)) return null;
  return count - Number(line.expected_quantity);
}

export default function InventoryStocktake() {
  const access = useFarmAccess();
  const canEdit = can(access, "inventory.edit");
  const queryClient = useQueryClient();
  const today = farmToday();
  const [selectedId, setSelectedId] = useState("");
  const [sessionPage, setSessionPage] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [editsBySession, setEditsBySession] = useState<SessionDrafts>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [printRows, setPrintRows] = useState<InventoryStocktakeLine[] | null>(null);
  const createRequest = useRef("");
  const finalizeRequest = useRef("");

  const sessions = useQuery({
    queryKey: ["inventory", "stocktakes", sessionPage],
    queryFn: () => getInventoryStocktakes(SESSION_PAGE_SIZE, sessionPage * SESSION_PAGE_SIZE),
    staleTime: 0,
  });
  const selected = (sessions.data ?? []).find((item) => item.id === selectedId)
    ?? (sessions.data ?? [])[0];
  const activeSelectedId = selected?.id ?? "";
  const lines = useQuery({
    queryKey: ["inventory", "stocktake-lines", activeSelectedId, search, page],
    queryFn: () => getInventoryStocktakeLines(activeSelectedId, search, PAGE_SIZE, page * PAGE_SIZE),
    enabled: Boolean(activeSelectedId),
    staleTime: 0,
  });
  const lineRows = lines.data ?? EMPTY_LINES;
  const total = Number(lineRows[0]?.matched_count ?? 0);
  const rowCount = Number(lineRows[0]?.total_count ?? selected?.item_count ?? 0);
  const countedCount = Number(lineRows[0]?.counted_count ?? selected?.counted_count ?? 0);
  const sessionTotal = Number(sessions.data?.[0]?.matched_count ?? 0);
  const isDraft = selected?.status === "draft";
  const currentEdits = useMemo(() => editsBySession[activeSelectedId] ?? EMPTY_DRAFTS, [activeSelectedId, editsBySession]);
  const savedDraftFor = (line: InventoryStocktakeLine): CountDraft => ({
    quantity: line.counted_quantity === null ? "" : String(line.counted_quantity),
    reason: line.reason ?? "",
  });
  const draftFor = (line: InventoryStocktakeLine): CountDraft =>
    currentEdits[line.line_id]?.value ?? savedDraftFor(line);
  const hasPageChanges = useMemo(() => lineRows.some((line) => {
    const entry = currentEdits[line.line_id];
    return entry && (entry.value.quantity !== entry.original.quantity || entry.value.reason !== entry.original.reason);
  }), [currentEdits, lineRows]);
  const unsavedCountDelta = useMemo(() => Object.values(currentEdits).reduce((delta, entry) =>
    delta + Number(entry.value.quantity.trim() !== "") - Number(entry.original.quantity.trim() !== ""), 0), [currentEdits]);
  const visibleCountedCount = countedCount + unsavedCountDelta;

  useEffect(() => {
    if (!printRows) return;
    document.body.classList.add("printing-stocktake");
    const timer = window.setTimeout(() => {
      window.print();
      document.body.classList.remove("printing-stocktake");
    }, 100);
    return () => {
      window.clearTimeout(timer);
      document.body.classList.remove("printing-stocktake");
    };
  }, [printRows]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["inventory", "stocktakes"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory", "stocktake-lines"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-alerts"] }),
    ]);
  };

  const startCount = async () => {
    if (!canEdit || busy) return;
    setBusy(true); setError(""); setSuccess("");
    if (!createRequest.current) createRequest.current = crypto.randomUUID();
    try {
      const id = await createInventoryStocktake(createRequest.current, today);
      createRequest.current = "";
      setSelectedId(id); setSessionPage(0); setPage(0); setSearch(""); setPrintRows(null);
      await refresh();
      setSuccess("Aaj ke stock ki ginti shuru ho gayi. Har item ki asal miqdar likhein.");
    } catch (issue) {
      setError(safeError(issue));
      await queryClient.invalidateQueries({ queryKey: ["inventory", "stocktakes"] });
    } finally { setBusy(false); }
  };

  const currentPageCounts = () => lineRows.map((line) => {
    const draft = draftFor(line);
    const value = draft.quantity.trim() === "" ? null : Number(draft.quantity);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 99_999_999.999999
      || Math.round(value * 1_000_000) !== value * 1_000_000)) {
      throw new Error("Ginti zero ya us se zyada, 6 decimal places tak likhein.");
    }
    if (value !== null && Math.abs(value - Number(line.expected_quantity)) > 0.0000005 && draft.reason.trim().length < 3) {
      throw new Error(`${line.item_name}: farq ki wajah kam az kam 3 haroof mein likhein.`);
    }
    return { line_id: line.line_id, counted_quantity: value, reason: value === null ? "" : draft.reason.trim() };
  });

  const changedCounts = (): CountSave[] => Object.entries(currentEdits).flatMap(([lineId, entry]) => {
    const draft = entry.value;
    if (draft.quantity === entry.original.quantity && draft.reason === entry.original.reason) return [];
    const quantity = draft.quantity.trim() === "" ? null : Number(draft.quantity);
    if (quantity !== null && (!Number.isFinite(quantity) || quantity < 0 || quantity > 99_999_999.999999
      || Math.round(quantity * 1_000_000) !== quantity * 1_000_000)) {
      throw new Error("Ginti zero ya us se zyada, 6 decimal places tak likhein.");
    }
    if (quantity !== null && Math.abs(quantity - entry.expectedQuantity) > 0.0000005
      && draft.reason.trim().length < 3) {
      throw new Error(`${entry.itemName}: farq ki wajah kam az kam 3 haroof mein likhein.`);
    }
    return [{ line_id: lineId, counted_quantity: quantity, reason: quantity === null ? "" : draft.reason.trim() }];
  });

  const persistCounts = async (stocktakeId: string, counts: CountSave[]) => {
    for (let offset = 0; offset < counts.length; offset += PAGE_SIZE) {
      const chunk = counts.slice(offset, offset + PAGE_SIZE);
      await saveInventoryStocktakeCounts(stocktakeId, chunk);
      const savedIds = new Set(chunk.map((count) => count.line_id));
      setEditsBySession((current) => {
        const sessionEdits = current[stocktakeId];
        if (!sessionEdits) return current;
        const remaining = Object.fromEntries(Object.entries(sessionEdits).filter(([id]) => !savedIds.has(id)));
        const next = { ...current };
        if (Object.keys(remaining).length) next[stocktakeId] = remaining;
        else delete next[stocktakeId];
        return next;
      });
    }
  };

  const savePage = async () => {
    if (!activeSelectedId || !canEdit || busy || !lineRows.length) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await persistCounts(activeSelectedId, currentPageCounts());
      await refresh();
      setSuccess("Is safhe ki ginti save ho gayi.");
    } catch (issue) { setError(safeError(issue)); }
    finally { setBusy(false); }
  };

  const finalize = async () => {
    if (!selected || !isDraft || !canEdit || busy) return;
    if (!window.confirm("Stock ki yeh ginti finalize karein? Farq ke mutabiq audited stock adjustment lagegi. Galla ya Kharcha ki entry nahi banegi.")) return;
    setBusy(true); setError(""); setSuccess("");
    if (!finalizeRequest.current) finalizeRequest.current = crypto.randomUUID();
    try {
      const pendingCounts = changedCounts();
      if (pendingCounts.length) await persistCounts(activeSelectedId, pendingCounts);
      await finalizeInventoryStocktake(activeSelectedId, finalizeRequest.current);
      finalizeRequest.current = "";
      await refresh();
      setSuccess("Stock ginti finalize ho gayi. Har farq ka audited adjustment stock history mein darj hai.");
    } catch (issue) { setError(safeError(issue)); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!selected || !isDraft || !canEdit || busy) return;
    if (!window.confirm("Yeh ginti radd karein? Koi stock ya paison ki entry nahi banegi.")) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await cancelInventoryStocktake(activeSelectedId);
      setEditsBySession((current) => {
        const next = { ...current };
        delete next[activeSelectedId];
        return next;
      });
      await refresh();
      setSuccess("Ginti radd ho gayi. Stock mein koi tabdeeli nahi hui.");
    } catch (issue) { setError(safeError(issue)); }
    finally { setBusy(false); }
  };

  const print = async () => {
    if (!selected || selected.status !== "finalized" || busy) return;
    setBusy(true); setError("");
    try { setPrintRows(await getInventoryStocktakePrintLines(selected.id, PRINT_LIMIT)); }
    catch (issue) { setError(safeError(issue)); }
    finally { setBusy(false); }
  };

  if (sessions.isPending) return <section className={styles.panel}><p role="status" className={styles.message}>Stock ginti load ho rahi hai…</p></section>;
  if (sessions.error) return <section className={styles.panel}><p role="alert" className={styles.message}>{safeError(sessions.error)}</p><button type="button" className={styles.outline} onClick={() => void sessions.refetch()}>Dobara koshish karein</button></section>;

  return <section className={`${styles.panel} ${styles.stocktake}`} aria-labelledby="stocktake-title">
    <header className={styles.stocktakeHeader}>
      <div><h2 id="stocktake-title">Stock ki ginti (Stock-take)</h2>
        <p>Ledger ke stock ko asal ginti se milayein. Har farq ka audit rahega; Galla aur Kharcha nahi badlenge.</p></div>
      {!sessions.data?.some((item) => item.status === "draft") && canEdit &&
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void startCount()}>
          {busy ? "Ginti shuru ho rahi hai…" : "+ Aaj ki ginti shuru karein"}
        </button>}
    </header>

    {error && <p role="alert" className={styles.stocktakeError}>{error}</p>}
    {success && <p role="status" className={styles.success}>{success}</p>}
    {!canEdit && <p className={styles.stocktakeNote}>Aap yahan saved stock ginti dekh sakte hain. Ginti shuru karne ya finalize karne ke liye owner ki ijazat chahiye.</p>}

    {!sessions.data?.length && <div className={styles.stocktakeEmpty}>
      <strong>Abhi koi stock ginti nahi.</strong><span>Aaj ki ginti shuru karne par har active item ka expected stock snapshot hoga.</span>
    </div>}

    {sessions.data && sessions.data.length > 0 && <>
      <div className={styles.stocktakeHistory} aria-label="Pichli stock gintiyan">
        {sessions.data.map((session) => <button key={session.id} type="button"
          className={`${styles.stocktakeSession} ${session.id === activeSelectedId ? styles.stocktakeSessionSelected : ""}`}
          aria-pressed={session.id === activeSelectedId}
          onClick={() => { setSelectedId(session.id); setPage(0); setSearch(""); setError(""); setPrintRows(null); }}>
          <span><strong>{shortDate(session.snapshot_date)}</strong><small>{session.status === "draft" ? "Jari" : session.status === "finalized" ? "Finalize" : "Radd"}</small></span>
          <span>{Number(session.counted_count)}/{Number(session.item_count)} ginay</span>
          <span>{Number(session.variance_count)} farq · {Number(session.adjustment_count)} adjustments</span>
        </button>)}
      </div>

      {sessionTotal > SESSION_PAGE_SIZE && <div className={styles.pagination}>
        <button type="button" disabled={sessionPage === 0 || sessions.isFetching} onClick={() => setSessionPage((value) => Math.max(0, value - 1))}>Pichli gintiyan</button>
        <span>{sessionPage * SESSION_PAGE_SIZE + 1}–{Math.min((sessionPage + 1) * SESSION_PAGE_SIZE, sessionTotal)} / {sessionTotal}</span>
        <button type="button" disabled={(sessionPage + 1) * SESSION_PAGE_SIZE >= sessionTotal || sessions.isFetching} onClick={() => setSessionPage((value) => value + 1)}>Agli gintiyan</button>
      </div>}

      {selected && <>
        <div className={styles.stocktakeSummary}>
          <div><span>Ginti ki tareekh</span><strong>{shortDate(selected.snapshot_date)}</strong></div>
          <div><span>Ginay huay items</span><strong>{visibleCountedCount} / {rowCount}</strong></div>
          <div><span>Ledger se farq</span><strong>{Number(selected.variance_count)} items</strong></div>
          <div><span>Stock adjustments</span><strong>{Number(selected.adjustment_count)}</strong></div>
        </div>
        {selected.status === "draft" && <p className={styles.stocktakeNote}>
          Ginti ke dauran stock movement hua to finalize nahi hoga. Pehle sari ginti save karein; farq hone par har item ki wajah lazmi hai.
        </p>}
        {selected.status === "finalized" && <p className={styles.stocktakeNote}>
          Yeh report quantity reconciliation hai. Adjustment se Galla, Kharcha, payment ya purchase amount nahi badla.
        </p>}

        <label className={styles.stocktakeSearch}>Item dhoondein
          <input type="search" value={search} maxLength={100} placeholder="Item ka naam..."
            onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
        </label>
        {lines.isPending ? <p role="status" className={styles.message}>Items load ho rahe hain…</p>
          : lines.error ? <p role="alert" className={styles.stocktakeError}>{safeError(lines.error)} <button type="button" onClick={() => void lines.refetch()}>Dobara</button></p>
            : lineRows.length === 0 ? <p className={styles.message}>{search ? "Is naam ka item nahi mila." : "Is ginti mein item nahi."}</p>
              : <div className={styles.stocktakeRows}>
                <div className={`${styles.stocktakeRow} ${styles.stocktakeRowHead}`} aria-hidden="true">
                  <span>Item</span><span>Expected</span><span>Asal ginti</span><span>Farq</span><span>Wajah</span>
                </div>
                {lineRows.map((line) => {
                  const draft = draftFor(line);
                  const updateDraft = (nextDraft: CountDraft) => setEditsBySession((current) => {
                    const sessionEdits = current[activeSelectedId] ?? {};
                    const existing = sessionEdits[line.line_id];
                    return {
                      ...current,
                      [activeSelectedId]: {
                        ...sessionEdits,
                        [line.line_id]: {
                          original: existing?.original ?? savedDraftFor(line),
                          value: nextDraft,
                          expectedQuantity: existing?.expectedQuantity ?? Number(line.expected_quantity),
                          itemName: existing?.itemName ?? line.item_name,
                        },
                      },
                    };
                  });
                  const variance = isDraft ? varianceFor(line, draft) : line.variance;
                  return <article key={line.line_id} className={styles.stocktakeRow}>
                    <strong className={styles.stocktakeItem}>{line.item_name}<small>{line.base_unit}</small></strong>
                    <span data-label="Expected">{countText(line.expected_quantity)} {line.base_unit}</span>
                    <label data-label="Asal ginti">
                      <input aria-label={`${line.item_name} ki asal ginti`} type="number" min="0" max="99999999.999999" step="0.000001" inputMode="decimal"
                        disabled={!isDraft || !canEdit || busy} value={draft.quantity}
                        onChange={(event) => updateDraft({ ...draft, quantity: event.target.value })} />
                    </label>
                    <span data-label="Farq" className={variance !== null && Math.abs(variance) > 0.0000005 ? styles.stocktakeVariance : ""}>
                      {variance === null ? "—" : `${variance > 0 ? "+" : ""}${countText(variance)} ${line.base_unit}`}
                    </span>
                    <label className={styles.stocktakeReason} data-label="Farq ki wajah">
                      <input aria-label={`${line.item_name} ke farq ki wajah`} type="text" maxLength={500} placeholder="Sirf farq ho to likhein"
                        disabled={!isDraft || !canEdit || busy} value={draft.reason}
                        onChange={(event) => updateDraft({ ...draft, reason: event.target.value })} />
                    </label>
                  </article>;
                })}
              </div>}
        {total > PAGE_SIZE && <div className={styles.pagination}>
          <button type="button" disabled={page === 0 || lines.isFetching} onClick={() => setPage((value) => Math.max(0, value - 1))}>Pichla</button>
          <span>{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} / {total}</span>
          <button type="button" disabled={(page + 1) * PAGE_SIZE >= total || lines.isFetching} onClick={() => setPage((value) => value + 1)}>Agla</button>
        </div>}
        <div className={styles.stocktakeActions}>
          {isDraft && canEdit && <>
            <button type="button" className={styles.outline} disabled={busy || !lineRows.length || !hasPageChanges} onClick={() => void savePage()}>
              {busy ? "Save ho raha hai…" : "Is safhe ki ginti save karein"}
            </button>
            <button type="button" className={styles.primary} disabled={busy || visibleCountedCount < rowCount} onClick={() => void finalize()}>
              Ginti finalize karein
            </button>
            <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => void cancel()}>Ginti radd karein</button>
          </>}
          {selected.status === "finalized" && <button type="button" className={styles.outline} disabled={busy} onClick={() => void print()}>
            {busy ? "PDF tayyar ho rahi hai…" : "Print / PDF"}
          </button>}
        </div>
      </>}
    </>}

    {printRows && selected?.status === "finalized" && <div className={styles.stocktakePrint}>
      <h1>Stock ginti ka record</h1>
      <p>Tareekh: {shortDate(selected.snapshot_date)} · Status: Finalized · Items: {printRows.length}</p>
      <p>Yeh sirf stock quantity ki durustgi hai. Galla, Kharcha, payment ya purchase amount mein koi tabdeeli nahi.</p>
      <table><thead><tr><th>Item</th><th>Expected</th><th>Asal ginti</th><th>Farq</th><th>Wajah</th><th>Movement ID</th></tr></thead>
        <tbody>{printRows.map((line) => <tr key={line.line_id}><td>{line.item_name} ({line.base_unit})</td>
          <td>{countText(line.expected_quantity)}</td><td>{countText(line.counted_quantity)}</td>
          <td>{line.variance === null ? "—" : `${line.variance > 0 ? "+" : ""}${countText(line.variance)}`}</td>
          <td>{line.reason || "—"}</td><td>{line.movement_id ?? "—"}</td></tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
