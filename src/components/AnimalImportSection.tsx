"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { CheckIcon, CloudIcon, DownloadIcon } from "@/components/icons";
import { downloadBlob, downloadFile } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { todayPK } from "@/lib/dates";
import { refreshFarmViews } from "@/lib/query-refresh";
import { can, useFarmAccess } from "@/lib/farm-access";
import {
  ANIMAL_IMPORT_COLUMNS, ANIMAL_IMPORT_MAX_BYTES, ANIMAL_IMPORT_MAX_ROWS, ANIMAL_IMPORT_PAGE_SIZE,
  animalImportPayloadHash, animalImportReportCsv, animalTagKey, animalImportMappingIssues, animalImportValuePreview,
  dateInPakistan, guessAnimalImportMapping, parseAnimalCsv, reviewAnimalImportRows,
  type AnimalImportColumn, type AnimalImportReviewRow, type ExistingAnimalIdentity, type ImportMapping,
} from "@/lib/animal-import";

export type ImportedSheet = {
  name: string;
  rows: { sourceRow: number; cells: string[]; warnings: string[] }[];
  headers: string[];
  warnings: string[];
  hiddenRows: number;
  mergedRanges: number;
};
type ImportRun = {
  id: string; import_no: number; file_name: string; actor_name: string; row_count: number; imported_count: number;
  skipped_count: number; actor_id: string | null; created_at: string; undone_at: string | null; undoHoursRemaining: number;
};
type ImportResult = {
  run_id: string; import_no: number; row_count: number; imported_count: number; skipped_count: number; already_imported?: boolean;
};
const fieldLabels: Record<AnimalImportColumn, string> = {
  tag: "Tag", species: "Janwar ki qism", sex: "Jins", category: "Group", source: "Aane ka zariya",
  arrival_date: "Aane ki tareekh", name: "Naam", breed: "Nasl", milking_status: "Doodh ki halat",
  birth_date: "Paidaish", estimated_age_months_at_arrival: "Taqreebi umar (maheene)", purchase_date: "Kharid ki tareekh",
  purchase_price: "Kharid qeemat", seller_name: "Bechne wala", purchase_location: "Kharid ki jagah",
  mother_tag: "Maa ka tag", sire: "Baap / sire", notes: "Notes",
};
const stepLabels = ["File", "Columns", "Jaanch", "Tasdeeq", "Mukammal"];
const blankFallback = { species: "", source: "" };
const pendingRequestStorageKey = "dairy.animal-import.pending.v1";

function readPendingRequest(): { id: string; hash: string } | null {
  const saved = window.sessionStorage.getItem(pendingRequestStorageKey);
  if (!saved) return null;
  const value: unknown = JSON.parse(saved);
  if (typeof value !== "object" || value === null || !("id" in value) || !("hash" in value)) return null;
  const { id, hash } = value as { id: unknown; hash: unknown };
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) && typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash)
    ? { id, hash } : null;
}

function storePendingRequest(value: { id: string; hash: string }): boolean {
  try { window.sessionStorage.setItem(pendingRequestStorageKey, JSON.stringify(value)); return true; }
  catch { return false; }
}

function clearPendingRequest(): void {
  try { window.sessionStorage.removeItem(pendingRequestStorageKey); } catch { /* Import already succeeded; server idempotency remains the final guard. */ }
}

function escapeTemplateCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function createAnimalExcelTemplateBlob(): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const animals = workbook.addWorksheet("Janwar");
  const instructions = workbook.addWorksheet("Hidayat");
  animals.addRow([...ANIMAL_IMPORT_COLUMNS]);
  animals.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  animals.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24633A" } };
  animals.views = [{ state: "frozen", ySplit: 1 }];
  animals.autoFilter = { from: "A1", to: `${String.fromCharCode(64 + ANIMAL_IMPORT_COLUMNS.length)}1` };
  animals.columns = ANIMAL_IMPORT_COLUMNS.map((column) => ({ header: column, key: column, width: Math.max(18, column.length + 4) }));
  const validationLists: Partial<Record<AnimalImportColumn, string>> = {
    species: '"cow,buffalo"', sex: '"female,male"', category: '"cow,heifer,calf,bull"',
    source: '"born,purchased,gift,transfer,other"', milking_status: '"milking,dry,none"',
  };
  for (const [columnIndex, column] of ANIMAL_IMPORT_COLUMNS.entries()) {
    const list = validationLists[column];
    if (list) for (let row = 2; row <= 5001; row++) {
      animals.getCell(row, columnIndex + 1).dataValidation = { type: "list", allowBlank: true, formulae: [list], showErrorMessage: true, errorTitle: "Value sahi chunein", error: "Dropdown se qism chunein." };
    }
    if (column === "tag") animals.getColumn(columnIndex + 1).numFmt = "@";
  }
  instructions.addRows([
    ["Janwar import template v2"],
    ["Sirf Janwar sheet mein data rows bharein. Pehli row ke headers na badlein."],
    ["Tag ko Text format mein rakhein taa-ke shuru ke zero na mitain."],
    ["Tareekh YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY ya DD-Mon-YYYY mein; numeric tareekh day-first samjhi jayegi."],
    ["Cow/buffalo, female/male, category aur source dropdown values ya Roman Urdu aliases use karein."],
    ["Har tag unique ho. Farm mein maujood janwar ka tag dobara istemal nahi ho sakta."],
    ["File sirf is browser mein check hoti hai; import se pehle har row dobara dikhaya jayega."],
    ["Max file 2 MB aur 5,000 total data rows. Import milk, Khata, Galla ya expense entry nahi banata."],
    ["birth_date ya estimated_age_months_at_arrival mein se aik dein. Farm par paida janwar ke liye arrival_date = birth_date."],
  ]);
  instructions.getColumn(1).width = 115;
  instructions.getColumn(1).alignment = { wrapText: true, vertical: "top" };
  instructions.getRow(1).font = { bold: true, size: 16 };
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

function excelSerialToDate(value: number): string {
  if (!Number.isFinite(value) || value < 1 || value > 2_958_465) throw new RangeError("Excel date cell ki value samajh nahi aayi.");
  const adjusted = value >= 60 ? value - 1 : value;
  const date = new Date(Date.UTC(1899, 11, 31) + Math.floor(adjusted) * 86_400_000);
  return dateInPakistan(date);
}

export async function readAnimalFile(file: File): Promise<ImportedSheet[]> {
  if (!file.size) throw new RangeError("File khali hai. CSV ya Excel file chunein.");
  if (file.size > ANIMAL_IMPORT_MAX_BYTES) throw new RangeError("File 2 MB se chhoti rakhein.");
  if (/\.csv$/i.test(file.name)) {
    const matrix = parseAnimalCsv(await file.text());
    return [matrixToSheet("CSV", matrix)];
  }
  if (!/\.xlsx$/i.test(file.name)) throw new RangeError("CSV ya Excel .xlsx file chunein.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await file.arrayBuffer()) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  if (!workbook.worksheets.length) throw new RangeError("Excel file mein koi sheet nahi.");
  return workbook.worksheets.map((sheet) => {
    const matrix: string[][] = [];
    const rowWarnings = new Map<number, string[]>();
    let nonEmptyRows = 0;
    let hiddenRows = 0;
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      nonEmptyRows++;
      if (rowNumber > ANIMAL_IMPORT_MAX_ROWS + 1 || nonEmptyRows > ANIMAL_IMPORT_MAX_ROWS + 1) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
      if (row.hidden) { hiddenRows++; rowWarnings.set(rowNumber, ["Yeh Excel row hidden hai; import se pehle isay check karein."]); }
      const cells = Array.from({ length: row.cellCount }, (_, index) => {
        const cell = row.getCell(index + 1);
        let value: unknown = cell.value;
        if (value && typeof value === "object" && "formula" in value) {
          const formula = value as { result?: unknown };
          if (formula.result === null || formula.result === undefined) {
            rowWarnings.set(rowNumber, [...(rowWarnings.get(rowNumber) ?? []), `Column ${index + 1}: formula ka cached result nahi; cell ko value bana dein.`]);
            return "";
          }
          value = formula.result;
        }
        if (value instanceof Date) return dateInPakistan(value);
        if (value && typeof value === "object" && "richText" in value) {
          return ((value as { richText: { text: string }[] }).richText ?? []).map((item) => item.text).join("");
        }
        if (value && typeof value === "object" && "text" in value) return String((value as { text: string }).text);
        if (typeof value === "number" && /[dmy]/i.test(cell.numFmt ?? "")) {
          try { return excelSerialToDate(value); } catch { return String(value); }
        }
        return value == null ? "" : String(value);
      });
      matrix[rowNumber - 1] = cells;
    });
    const headers = matrix[0] ?? [];
    const tagColumn = guessAnimalImportMapping(headers).indexOf("tag");
    const rows = matrix.slice(1).flatMap((cells, index) => {
      const sourceRow = index + 2;
      if (!cells?.some((cell) => cell.trim())) return [];
      const warnings = rowWarnings.get(sourceRow) ?? [];
      const tagCell = tagColumn >= 0 ? sheet.getRow(sourceRow).getCell(tagColumn + 1).value : null;
      if (typeof tagCell === "number") warnings.push("Tag Excel ne number bana diya — leading zero check karein.");
      return [{ sourceRow, cells, warnings }];
    });
    if (rows.length > ANIMAL_IMPORT_MAX_ROWS) throw new RangeError("Aik file mein 5000 se zyada data rows na rakhein.");
    const merges = (sheet.model.merges ?? []).length;
    return { name: sheet.name, rows, headers, warnings: [], hiddenRows, mergedRanges: merges };
  });
}

function matrixToSheet(name: string, matrix: string[][]): ImportedSheet {
  const headers = matrix[0] ?? [];
  const rows = matrix.slice(1).flatMap((cells, index) => cells.some((cell) => cell.trim()) ? [{ sourceRow: index + 2, cells, warnings: [] }] : []);
  if (rows.length > ANIMAL_IMPORT_MAX_ROWS) throw new RangeError("Aik file mein 5000 se zyada data rows na rakhein.");
  return { name, rows, headers, warnings: [], hiddenRows: 0, mergedRanges: 0 };
}

function dateLabel(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
}

function importNo(value: number): string { return `IMP-${String(value).padStart(4, "0")}`; }

function displayTime(value: string): string {
  return new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function importErrorMessage(cause: unknown, rows: AnimalImportReviewRow[]): string {
  const detail = typeof cause === "object" && cause !== null && "details" in cause
    ? String((cause as { details?: unknown }).details ?? "") : "";
  const message = typeof cause === "object" && cause !== null && "message" in cause
    ? String((cause as { message?: unknown }).message ?? "") : String(cause);
  const match = /"row"\s*:\s*(\d+)/.exec(detail);
  const sourceRow = match ? rows[Number(match[1]) - 1]?.sourceRow : undefined;
  if (sourceRow && /ANIMAL_IMPORT_TAG_EXISTS/i.test(message)) {
    const rawTag = /"tag"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(detail)?.[1];
    let tag = rawTag;
    if (rawTag) { try { tag = JSON.parse(`"${rawTag}"`) as string; } catch { tag = undefined; } }
    return `File ki row ${sourceRow}${tag ? ` · tag ${tag}` : ""}: yeh tag active herd mein aa gaya. Preview dobara khol kar tag durust karein.`;
  }
  if (sourceRow && /ANIMAL_IMPORT_ROW_INVALID|ANIMAL_IMPORT_VALIDATION_FAILED/i.test(message)) {
    return `File ki row ${sourceRow} database ki dobara jaanch mein ruk gayi. Us row ko durust karke naya preview banayein.`;
  }
  return friendlyError(cause);
}

function undoErrorMessage(cause: unknown): string {
  const friendly = friendlyError(cause);
  const message = typeof cause === "object" && cause !== null && "message" in cause
    ? String((cause as { message?: unknown }).message ?? "") : String(cause);
  const detail = typeof cause === "object" && cause !== null && "details" in cause
    ? String((cause as { details?: unknown }).details ?? "") : "";
  return /ANIMAL_IMPORT_UNDO_BLOCKED/i.test(message) && detail ? `${friendly} ${detail}` : friendly;
}

function withUndoWindow(rows: Omit<ImportRun, "undoHoursRemaining">[]): ImportRun[] {
  return rows.map((run) => ({ ...run, undoHoursRemaining: Math.max(0, 24 - Math.floor((Date.now() - new Date(run.created_at).getTime()) / 3_600_000)) }));
}

export function AnimalImportSection({ landing = false, workspace = false }: { landing?: boolean; workspace?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const queryClient = useQueryClient();
  const access = useFarmAccess();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<ImportedSheet[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [rawRows, setRawRows] = useState<ImportedSheet["rows"]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ImportMapping>([]);
  const [autoMapping, setAutoMapping] = useState<ImportMapping>([]);
  const [fallback, setFallback] = useState(blankFallback);
  const [existing, setExisting] = useState<ExistingAnimalIdentity[]>([]);
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set());
  const [filter, setFilter] = useState<"all" | "ready" | "issues" | "duplicate">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pendingRequest, setPendingRequest] = useState<{ id: string; hash: string } | null>(null);
  const [pendingRequestReady, setPendingRequestReady] = useState(false);
  const [retryProtectionAvailable, setRetryProtectionAvailable] = useState(true);
  const [runs, setRuns] = useState<ImportRun[]>([]);
  const [historyAvailable, setHistoryAvailable] = useState(true);
  const [undoTarget, setUndoTarget] = useState<ImportRun | null>(null);
  const [undoReason, setUndoReason] = useState("");
  const [excelWarnings, setExcelWarnings] = useState({ hiddenRows: 0, mergedRanges: 0 });
  const [downloadError, setDownloadError] = useState("");

  const selectedSheet = sheets.find((item) => item.name === sheetName) ?? sheets[0];
  const mappingProblems = animalImportMappingIssues(headers, mapping, fallback);
  const activeRows = useMemo(() => rawRows.filter((row) => !skipped.has(row.sourceRow)), [rawRows, skipped]);
  const shouldReview = step >= 2;
  const reviewInput = useMemo<Parameters<typeof reviewAnimalImportRows>>(
    () => [activeRows, mapping, fallback, todayPK(), existing], [activeRows, mapping, fallback, existing]);
  const backgroundReview = shouldReview && activeRows.length >= 250;
  const [workerReview, setWorkerReview] = useState<{
    input: Parameters<typeof reviewAnimalImportRows>; rows: AnimalImportReviewRow[];
  } | null>(null);
  const validationPending = backgroundReview && workerReview?.input !== reviewInput;
  const smallReview = useMemo(() => shouldReview && !backgroundReview ? reviewAnimalImportRows(...reviewInput) : [],
    [shouldReview, backgroundReview, reviewInput]);
  const reviewedActive = backgroundReview ? workerReview?.rows ?? [] : smallReview;
  useEffect(() => {
    if (!backgroundReview) return;
    let cancelled = false;
    let worker: Worker | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const fallbackReview = () => {
      worker?.terminate();
      fallbackTimer = setTimeout(() => {
        if (!cancelled) setWorkerReview({ input: reviewInput, rows: reviewAnimalImportRows(...reviewInput) });
      }, 0);
    };
    try {
      worker = new Worker(new URL("../lib/animal-import.worker.ts", import.meta.url));
      worker.onmessage = (event: MessageEvent<AnimalImportReviewRow[]>) => {
        if (!cancelled) setWorkerReview({ input: reviewInput, rows: event.data });
        worker?.terminate();
      };
      worker.onerror = fallbackReview;
      worker.postMessage(reviewInput);
    } catch { fallbackReview(); }
    return () => { cancelled = true; worker?.terminate(); if (fallbackTimer) clearTimeout(fallbackTimer); };
  }, [backgroundReview, reviewInput]);
  const activeByRow = new Map(reviewedActive.map((row) => [row.sourceRow, row]));
  const reviewedRows: AnimalImportReviewRow[] = !shouldReview || (backgroundReview && !workerReview) ? [] : rawRows.map((row) => skipped.has(row.sourceRow)
    ? { sourceRow: row.sourceRow, cells: row.cells, mapped: {}, issues: [], duplicate: false, skipped: true, warnings: row.warnings }
    : { ...(activeByRow.get(row.sourceRow) ?? { sourceRow: row.sourceRow, cells: row.cells, mapped: {}, issues: [], duplicate: false, skipped: false, warnings: row.warnings }),
      cells: row.cells, warnings: row.warnings,
      mapped: validationPending ? { ...activeByRow.get(row.sourceRow)?.mapped,
        ...Object.fromEntries(mapping.flatMap((field, index) => field === "ignore" ? [] : [[field, row.cells[index] ?? ""]])) }
        : activeByRow.get(row.sourceRow)?.mapped ?? {} });
  const readyRows = reviewedRows.filter((row) => !row.skipped && row.animal && row.issues.length === 0);
  const issueCount = reviewedRows.filter((row) => !row.skipped && row.issues.length > 0).length;
  const duplicateCount = reviewedRows.filter((row) => !row.skipped && row.duplicate).length;
  const visibleRows = reviewedRows.filter((row) => {
    const matches = filter === "all"
      || (filter === "ready" && !row.skipped && Boolean(row.animal) && row.issues.length === 0)
      || (filter === "issues" && !row.skipped && row.issues.length > 0)
      || (filter === "duplicate" && !row.skipped && row.duplicate);
    return matches && (!search || `${row.animal?.tag ?? row.mapped.tag ?? ""} ${row.animal?.name ?? row.mapped.name ?? ""} ${row.cells.join(" ")}`.toLocaleLowerCase("en-US").includes(search.toLocaleLowerCase("en-US")));
  });
  const pageCount = Math.max(1, Math.ceil(visibleRows.length / ANIMAL_IMPORT_PAGE_SIZE));
  const pageRows = visibleRows.slice((Math.min(page, pageCount) - 1) * ANIMAL_IMPORT_PAGE_SIZE, Math.min(page, pageCount) * ANIMAL_IMPORT_PAGE_SIZE);
  const hasDraft = Boolean(file && step < 4);

  useEffect(() => { headingRef.current?.focus(); }, [step]);
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      try { setPendingRequest(readPendingRequest()); }
      catch { setRetryProtectionAvailable(false); }
      finally { setPendingRequestReady(true); }
    });
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (access.role !== "admin") return;
    const client = getSupabase();
    let mounted = true;
    void client.from("animal_import_runs").select("id,import_no,file_name,actor_name,row_count,imported_count,skipped_count,actor_id,created_at,undone_at")
      .order("created_at", { ascending: false }).limit(10).then(({ data, error: queryError }) => {
        if (!mounted) return;
        if (queryError) { setHistoryAvailable(false); return; }
        setRuns(withUndoWindow((data ?? []) as Omit<ImportRun, "undoHoursRemaining">[]));
      });
    return () => { mounted = false; };
  }, [access.role]);
  useEffect(() => {
    if (!hasDraft) return;
    const saving = busy && step === 3;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const guardClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest("[data-animal-import-root]")) return;
      const link = target.closest("a[href]");
      const sectionButton = target.closest("[data-settings-section]");
      if (link || sectionButton) {
        if (saving) {
          event.preventDefault(); event.stopPropagation();
          setError("Import save ho raha hai. Is safhe par rahein jab tak natija na aa jaye.");
        } else if (!window.confirm("Import adhoora hai — chhor dein? Abhi tak koi janwar save nahi hua.")) {
          event.preventDefault(); event.stopPropagation();
        }
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guardClick, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", guardClick, true); };
  }, [hasDraft, busy, step]);

  const refreshHistory = async () => {
    const { data, error: queryError } = await getSupabase().from("animal_import_runs")
      .select("id,import_no,file_name,actor_name,row_count,imported_count,skipped_count,actor_id,created_at,undone_at")
      .order("created_at", { ascending: false }).limit(10);
    if (queryError) throw queryError;
    setRuns(withUndoWindow((data ?? []) as Omit<ImportRun, "undoHoursRemaining">[]));
  };

  const applySelectedSheet = (sheet: ImportedSheet) => {
    setSheetName(sheet.name);
    setHeaders(sheet.headers);
    setRawRows(sheet.rows);
    const guessed = guessAnimalImportMapping(sheet.headers);
    setMapping(guessed);
    setAutoMapping(guessed);
    setExcelWarnings({ hiddenRows: sheet.hiddenRows, mergedRanges: sheet.mergedRanges });
    setSkipped(new Set()); setPage(1); setSearch(""); setFilter("all"); setFallback(blankFallback);
  };

  const readFile = async (nextFile?: File) => {
    setError(""); setDownloadError(""); setResult(null);
    if (!nextFile || busyRef.current) return;
    setFile(null); setSheets([]); setSheetName(""); setRawRows([]); setHeaders([]); setMapping([]); setAutoMapping([]);
    setExisting([]); setSkipped(new Set()); setFallback(blankFallback); setWorkerReview(null); setStep(0);
    if (nextFile.size > ANIMAL_IMPORT_MAX_BYTES) {
      setError("File 2 MB se chhoti rakhein.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    busyRef.current = true; setBusy(true);
    try {
      const parsed = await readAnimalFile(nextFile);
      setFile(nextFile); setSheets(parsed);
      const chosen = parsed.find((item) => item.name.toLowerCase() === "janwar") ?? parsed[0];
      if (chosen) applySelectedSheet(chosen);
      setStep(0);
      if (!chosen?.rows.length) setError("Is sheet mein koi data row nahi. Headers ke neeche janwar ki rows add karein.");
    } catch (cause) { setFile(null); setSheets([]); setRawRows([]); setError(friendlyError(cause)); }
    finally { busyRef.current = false; setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  };

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => { void readFile(event.currentTarget.files?.[0]); };
  const dropFile = (event: DragEvent<HTMLButtonElement>) => { event.preventDefault(); setDragging(false); void readFile(event.dataTransfer.files[0]); };

  const downloadCsvTemplate = () => {
    const lines = [ANIMAL_IMPORT_COLUMNS.map((field) => escapeTemplateCell(field)).join(",")];
    downloadFile("dairy-janwar-template-v2.csv", `\uFEFF${lines.join("\r\n")}\r\n`, "text/csv;charset=utf-8");
  };
  const downloadExcelTemplate = async () => {
    setDownloadError("");
    try { downloadBlob("dairy-janwar-template-v2.xlsx", await createAnimalExcelTemplateBlob()); }
    catch (cause) { setDownloadError(friendlyError(cause)); }
  };

  const goToReview = async () => {
    setError("");
    if (mappingProblems.length) { setError(mappingProblems.join(" ")); return; }
    if (!rawRows.length) { setError("Template mein abhi koi data row nahi."); return; }
    setBusy(true);
    try {
      const all: ExistingAnimalIdentity[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: queryError } = await getSupabase().from("animals")
          .select("id,tag,sex,birth_date,life_status,created_at").order("id").range(from, from + 999);
        if (queryError) throw queryError;
        const pageData = (data ?? []) as ExistingAnimalIdentity[];
        all.push(...pageData);
        if (pageData.length < 1000 || all.length >= 100_000) break;
      }
      setExisting(all); setWorkerReview(null); setFilter("all"); setPage(1); setStep(2);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); }
  };

  const editMappedCell = (sourceRow: number, field: AnimalImportColumn, value: string) => {
    const columnIndex = mapping.indexOf(field);
    if (columnIndex < 0) return;
    setRawRows((current) => current.map((row) => row.sourceRow === sourceRow
      ? { ...row, cells: row.cells.map((cell, index) => index === columnIndex ? value : cell) }
      : row));
  };

  const skipRow = (sourceRow: number) => setSkipped((current) => new Set(current).add(sourceRow));
  const restoreRow = (sourceRow: number) => setSkipped((current) => { const next = new Set(current); next.delete(sourceRow); return next; });

  const recheckTags = async () => {
    const all: ExistingAnimalIdentity[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: queryError } = await getSupabase().from("animals")
        .select("id,tag,sex,birth_date,life_status,created_at").order("id").range(from, from + 999);
      if (queryError) throw queryError;
      const pageData = (data ?? []) as ExistingAnimalIdentity[];
      all.push(...pageData);
      if (pageData.length < 1000 || all.length >= 100_000) break;
    }
    setExisting(all);
    const keys = new Set(all.filter((animal) => animal.life_status === "active").map((animal) => animalTagKey(animal.tag)));
    return readyRows.filter((row) => row.animal && keys.has(animalTagKey(row.animal.tag)));
  };

  const goToConfirm = async () => {
    setError("");
    if (!readyRows.length) { setError("Pehle kam az kam aik tayyar row durust karein."); return; }
    setBusy(true);
    try {
      const newConflicts = await recheckTags();
      if (newConflicts.length) { setError("Kisi aur ne yeh tag active herd mein save kiya. Row dobara jaanch kar durust karein."); return; }
      setAgreed(false); setStep(3);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); }
  };

  const commitImport = async () => {
    if (busyRef.current || validationPending || !agreed || !file || !readyRows.length) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const rows = readyRows.map((row) => row.animal).filter((animal): animal is NonNullable<typeof animal> => Boolean(animal));
      const payloadHash = await animalImportPayloadHash(rows, rawRows.length - rows.length);
      const requestId = pendingRequest?.hash === payloadHash ? pendingRequest.id : crypto.randomUUID();
      const request = { id: requestId, hash: payloadHash };
      if (!storePendingRequest(request)) {
        setRetryProtectionAvailable(false);
        throw new Error("Browser tab storage band hai. Import ko safe retry karne ke liye storage ki ijazat dein.");
      }
      setPendingRequest(request);
      const safeFileName = file.name.replace(/[\u0000-\u001f\u007f]/gu, " ").trim().slice(0, 200) || "animal-import.xlsx";
      const { data, error: rpcError } = await getSupabase().rpc("import_animals", {
        p_request_id: requestId, p_payload_hash: payloadHash, p_file_name: safeFileName,
        p_rows: rows as never, p_skipped_count: rawRows.length - rows.length,
      });
      if (rpcError) throw rpcError;
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Database ne import ka tasdeeq shuda result nahi diya.");
      const saved = data as unknown as ImportResult;
      if (!saved.run_id || !Number.isInteger(saved.import_no) || saved.imported_count !== rows.length || saved.row_count !== rawRows.length) {
        throw new Error("Import count verify nahi hua. Dobara import se pehle herd refresh karein.");
      }
      setResult(saved); setPendingRequest(null); clearPendingRequest(); setStep(4);
      await refreshFarmViews(queryClient, "animal");
      await refreshHistory().catch(() => { setHistoryAvailable(false); });
    } catch (cause) { setError(importErrorMessage(cause, readyRows)); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const undoImport = async () => {
    if (!undoTarget || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const { error: rpcError } = await getSupabase().rpc("undo_animal_import", { p_run_id: undoTarget.id, p_reason: undoReason.trim() });
      if (rpcError) throw rpcError;
      setUndoTarget(null); setUndoReason("");
      await refreshHistory();
      await refreshFarmViews(queryClient, "animal");
    } catch (cause) { setError(undoErrorMessage(cause)); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const resetImport = () => {
    if (hasDraft && !window.confirm("Import adhoora hai — chhor dein? Abhi tak koi janwar save nahi hua.")) return;
    setStep(0); setFile(null); setSheets([]); setSheetName(""); setRawRows([]); setHeaders([]); setMapping([]); setAutoMapping([]);
    setFallback(blankFallback); setSkipped(new Set()); setResult(null); setPendingRequest(null); setError(""); setAgreed(false); setExisting([]);
  };

  const exportReport = (problemsOnly = false) => {
    const reportRows = problemsOnly ? reviewedRows.filter((row) => row.skipped || row.issues.length > 0) : reviewedRows;
    if (!reportRows.length) return;
    downloadFile("janwar-import-report.csv", animalImportReportCsv(reportRows), "text/csv;charset=utf-8");
  };

  const stepHeading = ["File upload karein", "Columns milayein", "Har row ki jaanch", "Import ki tasdeeq", "Import mukammal"][step];
  if (!can(access, "animals.create")) return workspace ? <p role="alert" className="rounded-xl bg-udhaar-soft p-4 text-udhaar">Janwar import ki ijazat nahi hai. Farm admin se rabta karein.</p> : null;
  return <section data-animal-import-root className={workspace ? "min-w-0" : "settings-card min-w-0 p-4 sm:p-5"} aria-labelledby={workspace ? "animal-import-workspace-title" : "animal-import-title"}>
    {landing ? <>
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-settings-data-soft text-settings-data"><CloudIcon /></span>
        <div className="min-w-0"><h2 id="animal-import-title" className="font-display text-xl font-bold">Janwar import karein</h2><p className="mt-1 text-sm text-muted">Excel ya CSV se herd shamil karein. Tasdeeq se pehle koi record save nahi hota.</p></div>
      </header>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/settings/animal-import/" className="inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-bold text-white">File chunein</Link>
        <button type="button" onClick={downloadExcelTemplate} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 font-semibold"><DownloadIcon width={16} height={16} />Template Excel</button>
        <button type="button" onClick={downloadCsvTemplate} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 font-semibold"><DownloadIcon width={16} height={16} />Template CSV</button>
      </div>
      <details className="mt-3 rounded-xl bg-ground px-3 py-2"><summary className="min-h-11 cursor-pointer py-2 font-semibold">Kaise bharein?</summary><ul className="list-disc space-y-1 pb-2 pl-5 text-sm text-muted"><li>Tag ko Excel mein Text rakhein taa-ke shuru ke zero na mitain.</li><li>Tareekh YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY ya DD-Mon-YYYY; numeric tareekh din pehle samjhi jayegi.</li><li>English aur Roman Urdu values dono chalti hain. File browser mein check hoti hai.</li><li>Sirf janwar profiles import hoti hain; doodh aur paisay ki entry nahi banti.</li></ul></details>
      <p className="mt-3 text-sm text-muted">CSV ya XLSX · 2 MB tak · 5,000 rows tak</p>
    </> : <>
    {workspace && <h1 id="animal-import-workspace-title" className="mb-4 font-display text-2xl font-bold sm:text-3xl">File se janwar shamil karein</h1>}
    {!workspace && <>
    <header className="grid min-w-0 gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-settings-data-soft text-settings-data"><CloudIcon /></span>
        <div className="min-w-0 flex-1"><h2 id="animal-import-title" className="font-display text-xl font-bold">Janwar import karein</h2><p className="mt-1 text-sm text-muted">Excel ya CSV se pehle preview, phir aik mehfooz save.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={downloadExcelTemplate} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-settings-data px-3 font-semibold text-settings-data hover:bg-settings-data-soft"><DownloadIcon width={16} height={16} />Template Excel</button>
        <button type="button" onClick={downloadCsvTemplate} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 font-semibold hover:bg-ground"><DownloadIcon width={16} height={16} />Template CSV</button>
      </div>
    </header>
    {downloadError && <p role="alert" className="mt-2 text-sm text-udhaar">Template download nahi hui: {downloadError}</p>}
    <details className="mt-3 rounded-xl bg-ground px-3 py-2"><summary className="min-h-11 cursor-pointer py-2 font-semibold">Kaise bharein?</summary><ul className="list-disc space-y-1 pb-2 pl-5 text-sm text-muted"><li>Tag ko Excel mein Text rakhein, warna aage ke zero mit sakte hain.</li><li>Tareekh YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY ya DD-Mon-YYYY; numeric din/maheena Pakistan format mein samjha jayega.</li><li>Gaye, bhains, madah, nar, bachhi aur khareeda jaise Roman Urdu values samjhi jati hain.</li><li>File isi browser mein check hoti hai. Confirm se pehle koi record save nahi hota.</li><li>Import sirf animal profile banata hai; doodh, Khata, Galla, expense, health aur breeding entry nahi.</li></ul></details>
    <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-ground px-3 py-1.5">Max 2 MB</span><span className="rounded-full bg-ground px-3 py-1.5">Max 5,000 rows</span><span className="rounded-full bg-ground px-3 py-1.5">CSV / XLSX</span><span className="rounded-full bg-ground px-3 py-1.5">Pehle preview</span></div>
    </>}

    <nav className="mt-5 grid grid-cols-5 gap-1 lg:flex lg:items-center lg:justify-end lg:gap-5" aria-label="Animal import steps">{stepLabels.map((label, index) => <div key={label} className="min-w-0 text-center lg:flex lg:items-center lg:gap-2"><span aria-current={step === index ? "step" : undefined} aria-label={`${index + 1}. ${label}${index === step ? ", current" : index < step ? ", complete" : ""}`} className={`mx-auto grid size-8 place-items-center rounded-full border text-sm font-bold ${index === step ? "border-settings-data bg-settings-data text-white" : index < step ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-muted"}`}>{index < step ? <CheckIcon width={16} height={16} /> : index + 1}</span><span className={`mt-1 block truncate text-[11px] font-semibold sm:text-xs ${step === index ? "text-settings-data" : "text-muted"}`}>{label}</span></div>)}</nav>
    <div className={workspace ? "mt-4 rounded-2xl border border-line bg-paper p-4 shadow-sm sm:p-6" : "mt-4 border-t border-line pt-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 ref={headingRef} tabIndex={-1} className="font-display text-lg font-bold focus:outline-none">{stepHeading}</h3>{hasDraft && <button type="button" disabled={busy} onClick={resetImport} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-udhaar hover:bg-udhaar-soft disabled:cursor-wait disabled:opacity-50">{step === 3 && busy ? "Save ho raha hai…" : "Import cancel karein"}</button>}</div>
      {step === 0 && <div className="mt-3 grid gap-3">
        <input ref={inputRef} data-testid="animal-import-file" aria-label="Janwar CSV ya Excel file" type="file" accept=".csv,.xlsx" className="sr-only" disabled={busy} onChange={chooseFile} />
        <button type="button" data-testid="animal-import-dropzone" disabled={busy} onClick={() => inputRef.current?.click()} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }} onDrop={dropFile} className={`grid min-h-32 place-items-center rounded-2xl border-2 border-dashed px-4 py-5 text-center disabled:opacity-50 ${dragging ? "border-settings-data bg-settings-data-soft" : "border-line bg-ground hover:bg-settings-data-soft/50"}`}><span className="grid justify-items-center gap-2"><CloudIcon width={25} height={25} className="text-settings-data" /><span className="font-semibold">File yahan chhorein ya chunein</span><span className="text-xs text-muted">CSV ya Excel .xlsx · 2 MB tak</span></span></button>
        {busy && <p role="status" className="text-sm text-settings-data">File check ho rahi hai…</p>}
        {file && sheets.length > 0 && <div className="grid gap-3 rounded-xl border border-line bg-ground p-3 sm:grid-cols-2"><p className="min-w-0 text-sm"><strong className="block truncate">{file.name}</strong><span className="text-muted">{(file.size / 1024).toFixed(1)} KB · {selectedSheet?.rows.length ?? 0} data rows · {headers.length} columns</span></p>{sheets.length > 1 && <label className="grid gap-1 text-sm font-semibold">Excel sheet<select aria-label="Excel sheet" value={sheetName} onChange={(event) => { const selected = sheets.find((item) => item.name === event.target.value); if (selected) applySelectedSheet(selected); }} className="min-h-11 rounded-xl border border-line bg-paper px-3">{sheets.map((sheet) => <option key={sheet.name} value={sheet.name}>{sheet.name}</option>)}</select></label>}<p className="text-sm text-muted sm:col-span-2">Sheet: <strong>{sheetName || "CSV"}</strong>{excelWarnings.hiddenRows > 0 && ` · ${excelWarnings.hiddenRows} hidden rows`}{excelWarnings.mergedRanges > 0 && ` · ${excelWarnings.mergedRanges} merged cells`}</p>{rawRows.some((row) => row.warnings.length) && <ul className="list-disc pl-5 text-sm text-haldi-ink sm:col-span-2">{rawRows.flatMap((row) => row.warnings.map((warning) => `Row ${row.sourceRow}: ${warning}`)).slice(0, 5).map((warning) => <li key={warning}>{warning}</li>)}</ul>}{rawRows.length === 0 && <p role="alert" className="text-sm text-udhaar sm:col-span-2">Is sheet mein koi data row nahi. Headers ke neeche janwar add karein.</p>}</div>}
        {sheets.length > 0 && sheets.length <= 1 && rawRows.length > 0 && <p className="text-sm text-muted">{rawRows.length} data rows · {headers.length} columns · selected sheet {sheetName}</p>}
        {file && <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !rawRows.length} onClick={() => { setError(""); setStep(1); }} className="min-h-11 rounded-xl bg-settings-data px-4 font-bold text-white disabled:opacity-50">Columns milayein</button><button type="button" disabled={busy} onClick={resetImport} className="min-h-11 rounded-xl border border-line px-4 font-semibold">File hata dein</button></div>}
      </div>}

      {step === 1 && <div className="mt-3 grid gap-3">
        {busy && <p role="status" className="text-sm text-settings-data">Farm ke tags check ho rahe hain…</p>}
        <p className="text-sm text-muted">Har file column ko aik app field dein. Unknown columns Ignore kar sakte hain; order ka farq nahi padta.</p>
        {mappingProblems.length > 0 && <div role="alert" className="rounded-xl border border-haldi bg-haldi-soft p-3 text-sm text-haldi-ink"><strong>Mapping mukammal karein</strong><ul className="mt-1 list-disc pl-5">{mappingProblems.map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}
        {headers.length > 0 && <div className={workspace ? "divide-y divide-line rounded-xl border border-line" : "grid gap-2"}>
          {workspace && <div className="hidden bg-berseem-soft px-3 py-3 text-sm font-bold lg:grid lg:grid-cols-[1fr_1.2fr_1.5fr_1.4fr] lg:gap-3"><span>File ka column</span><span>Pehli values</span><span>App ka khana</span><span>Value ki tabdeeli</span></div>}
          {headers.map((header, index) => {
            const value = mapping[index] ?? "ignore";
            const samples = rawRows.slice(0, 3).map((row) => row.cells[index] ?? "").filter(Boolean);
            const status = value === autoMapping[index] ? (value === "ignore" ? "Ignore" : "Auto") : "Aap ne chuna";
            return <div key={header + "-" + index} className={workspace ? "grid min-w-0 gap-2 p-3 lg:grid-cols-[1fr_1.2fr_1.5fr_1.4fr] lg:items-center lg:gap-3" : "grid min-w-0 gap-2 rounded-xl border border-line p-3 sm:grid-cols-[minmax(7rem,1fr)_minmax(12rem,1.2fr)]"}>
              <div className="min-w-0"><strong className="block break-words">{header || "Column " + (index + 1)}</strong><span className="mt-1 inline-block rounded-full bg-ground px-2 py-1 text-[11px] font-semibold lg:hidden">{status}</span></div>
              <span className="min-w-0 break-words text-xs text-muted">{samples.join(" · ") || "—"}</span>
              <select aria-label={(header || "Column " + (index + 1)) + " ko field se milayein"} value={value} onChange={(event) => setMapping((current) => current.map((field, itemIndex) => itemIndex === index ? event.target.value as ImportMapping[number] : field))} className="min-h-11 min-w-0 rounded-xl border border-line bg-paper px-3">
                {ANIMAL_IMPORT_COLUMNS.map((field) => <option key={field} value={field}>{fieldLabels[field]}</option>)}<option value="ignore">Ignore karein</option>
              </select>
              <div className="min-w-0 text-xs text-muted"><span className="mr-2 inline-block rounded-full bg-berseem-soft px-2 py-1 font-semibold text-berseem-deep">{status}</span>{animalImportValuePreview(value, samples)}</div>
            </div>;
          })}
        </div>}
        {!mapping.includes("species") && <label className="grid gap-1 text-sm font-semibold">Sab rows ke liye species chunein<select aria-label="Sab rows ke liye species" value={fallback.species} onChange={(event) => setFallback((current) => ({ ...current, species: event.target.value }))} className="min-h-11 rounded-xl border border-line bg-paper px-3"><option value="">Chunein…</option><option value="cow">Gaye</option><option value="buffalo">Bhains</option></select></label>}
        {!mapping.includes("source") && <label className="grid gap-1 text-sm font-semibold">Sab rows ke liye aane ka zariya chunein<select aria-label="Sab rows ke liye source" value={fallback.source} onChange={(event) => setFallback((current) => ({ ...current, source: event.target.value }))} className="min-h-11 rounded-xl border border-line bg-paper px-3"><option value="">Chunein…</option><option value="born">Farm par paida</option><option value="purchased">Kharida</option><option value="gift">Tohfa</option><option value="transfer">Transfer</option><option value="other">Doosra</option></select></label>}
        <div className="rounded-xl bg-ground p-3 text-sm"><strong>Value mapping ki misal:</strong><p className="mt-1 text-muted">Gaye → cow · Madah → female · Bachhi → heifer · DD/MM/YYYY ko din/maheena/year samjha jayega.</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setMapping(autoMapping)} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Auto mapping dobara lagayein</button><button type="button" onClick={() => setStep(0)} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button><button type="button" onClick={() => void goToReview()} disabled={mappingProblems.length > 0 || !rawRows.length || busy} className="min-h-11 rounded-xl bg-settings-data px-4 font-bold text-white disabled:opacity-50">Jaanch par jaayein</button></div>
      </div>}

      {validationPending && <p role="status" className="mt-3 text-sm text-settings-data">Bari file ki rows check ho rahi hain…</p>}
      {step === 2 && <div className="mt-3 grid gap-3">
        {busy && <p role="status" className="text-sm text-settings-data">Farm ke tags dobara check ho rahe hain…</p>}
        <div aria-live="polite" aria-atomic="true" className="grid grid-cols-2 gap-2 sm:grid-cols-4"><CountTile label="Kul rows" count={rawRows.length} /><CountTile label="Tayyar" count={readyRows.length} /><CountTile label="Durusti" count={issueCount} tone="warning" /><CountTile label="Dohra tag" count={duplicateCount} tone="danger" /></div>
        <div className="grid gap-2 sm:grid-cols-[minmax(10rem,1fr)_minmax(11rem,15rem)]"><input aria-label="Tag ya naam se dhoondein" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tag ya naam dhoondein" className="min-h-11 min-w-0 rounded-xl border border-line bg-paper px-3" /><select aria-label="Rows filter" value={filter} onChange={(event) => { setFilter(event.target.value as typeof filter); setPage(1); }} className="min-h-11 rounded-xl border border-line bg-paper px-3"><option value="all">Sab rows</option><option value="ready">Tayyar</option><option value="issues">Masle wali</option><option value="duplicate">Dohra tag</option></select></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted">Bad rows ki wajah ke sath CSV download karein.</p><button type="button" disabled={!reviewedRows.some((row) => row.skipped || row.issues.length > 0)} onClick={() => exportReport(true)} className="min-h-11 rounded-xl border border-line px-3 font-semibold disabled:opacity-50">Ghalat rows CSV (wajah ke saath)</button></div>
        {workspace && rawRows.length > 0 && <AnimalImportReviewTable rows={pageRows} mapping={mapping} onEdit={editMappedCell} onSkip={skipRow} onRestore={restoreRow} />}
        {rawRows.length > 0 && <div role="list" aria-label="Import ki rows" className={workspace ? "grid gap-2 lg:hidden" : "grid gap-2"}>{pageRows.map((row) => <article role="listitem" aria-label={`Row ${row.sourceRow}: ${row.skipped ? "Chhori hui" : row.issues.length ? "Durusti darkar" : "Tayyar"}`} key={row.sourceRow} className={`min-w-0 rounded-xl border p-3 ${row.issues.length ? "border-udhaar/40 bg-udhaar-soft/30" : row.skipped ? "border-line bg-ground" : "border-berseem/30 bg-berseem-soft/20"}`}>
          <div className="flex min-w-0 flex-wrap items-start gap-2"><span className="rounded-lg bg-paper px-2 py-1 text-xs font-bold">Row {row.sourceRow}</span><span className={`rounded-full px-2 py-1 text-xs font-bold ${row.skipped ? "bg-ground text-muted" : row.issues.length ? "bg-udhaar-soft text-udhaar" : "bg-berseem-soft text-berseem-deep"}`}>{row.skipped ? "Chhori hui" : row.issues.length ? "Durusti darkar" : "Tayyar"}</span>{row.duplicate && <span className="rounded-full bg-haldi-soft px-2 py-1 text-xs font-bold text-haldi-ink">Dohra tag</span>}</div>
          {row.skipped ? <p className="mt-2 text-sm text-muted">Yeh row import mein shamil nahi hogi.</p> : <>
            <div className="mt-2 grid min-w-0 gap-x-3 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3"><p className="min-w-0 truncate"><strong>Tag:</strong> {row.animal?.tag ?? row.mapped.tag ?? "—"}</p><p className="min-w-0 truncate"><strong>Naam:</strong> {row.animal?.name ?? row.mapped.name ?? "—"}</p><p><strong>Qism:</strong> {row.animal?.species ?? row.mapped.species ?? "—"}</p><p><strong>Jins / group:</strong> {row.animal ? `${row.animal.sex} / ${row.animal.category}` : `${row.mapped.sex ?? "—"} / ${row.mapped.category ?? "—"}`}</p><p><strong>Aamad:</strong> {row.animal ? dateLabel(row.animal.arrival_date) : row.mapped.arrival_date || "—"}</p><p><strong>Source row:</strong> {row.sourceRow}</p></div>
            <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Baaki profile values dekhein</summary><dl className="grid min-w-0 gap-x-3 gap-y-2 pt-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0"><dt className="text-xs text-muted">Nasl</dt><dd className="break-words">{row.animal?.breed ?? row.mapped.breed ?? "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Aane ka zariya</dt><dd className="break-words">{row.animal?.source ?? row.mapped.source ?? "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Doodh ki halat</dt><dd className="break-words">{row.animal?.milking_status ?? row.mapped.milking_status ?? "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Paidaish</dt><dd className="break-words">{row.animal?.birth_date ? dateLabel(row.animal.birth_date) : row.mapped.birth_date || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Taqreebi umar</dt><dd className="break-words">{row.animal?.estimated_age_months_at_arrival ?? row.mapped.estimated_age_months_at_arrival ?? "—"} {row.animal?.estimated_age_months_at_arrival != null || row.mapped.estimated_age_months_at_arrival ? "maheene" : ""}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Kharid ki tareekh / qeemat</dt><dd className="break-words">{row.animal?.purchase_date ? dateLabel(row.animal.purchase_date) : row.mapped.purchase_date || "—"} · Rs {row.animal?.purchase_price ?? row.mapped.purchase_price ?? "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Bechne wala / jagah</dt><dd className="break-words">{row.animal?.seller_name ?? row.mapped.seller_name ?? "—"} · {row.animal?.purchase_location ?? row.mapped.purchase_location ?? "—"}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted">Maa / baap ka tag</dt><dd className="break-words">{row.animal?.mother_tag ?? row.mapped.mother_tag ?? "—"} · {row.animal?.sire ?? row.mapped.sire ?? "—"}</dd></div>
              <div className="min-w-0 sm:col-span-2 lg:col-span-3"><dt className="text-xs text-muted">Notes</dt><dd className="break-words">{row.animal?.notes ?? row.mapped.notes ?? "—"}</dd></div>
            </dl></details>
            {row.issues.length > 0 && <ul role="alert" className="mt-2 list-disc pl-5 text-sm text-udhaar">{row.issues.map((issue, index) => <li key={`${issue.field}-${index}`}><strong>{issue.field === "formula" ? "Formula" : fieldLabels[issue.field as AnimalImportColumn] ?? issue.field}:</strong> {issue.message}</li>)}</ul>}
            {row.warnings.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-haldi-ink">{row.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Row ko inline durust karein</summary><div className="grid gap-2 pt-2 sm:grid-cols-2">{Object.entries(row.mapped).filter(([field]) => mapping.includes(field as AnimalImportColumn)).map(([field, value]) => <label key={field} className="grid gap-1 text-xs font-semibold">{fieldLabels[field as AnimalImportColumn]}<input aria-label={`Row ${row.sourceRow} ${fieldLabels[field as AnimalImportColumn]} durust karein`} aria-invalid={row.issues.some((issue) => issue.field === field)} value={value ?? ""} onChange={(event) => editMappedCell(row.sourceRow, field as AnimalImportColumn, event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3 text-sm" /></label>)}</div></details>
            <div className="mt-2"><button type="button" onClick={() => skipRow(row.sourceRow)} className="min-h-11 rounded-lg border border-line bg-paper px-3 text-sm font-semibold">Is row ko chhorein</button></div>
          </>}
          {row.skipped && <button type="button" onClick={() => restoreRow(row.sourceRow)} className="mt-2 min-h-11 rounded-lg border border-line bg-paper px-3 text-sm font-semibold">Row wapas laayein</button>}
        </article>)}</div>}
        {visibleRows.length === 0 && !validationPending && <p className="rounded-xl bg-ground p-4 text-sm text-muted">Is filter mein koi row nahi.</p>}
        {pageCount > 1 && <div className="flex items-center justify-between gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="min-h-11 rounded-xl border border-line px-3 disabled:opacity-40">Pichlay 50</button><span aria-live="polite" className="text-sm text-muted">Page {Math.min(page, pageCount)} / {pageCount}</span><button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} className="min-h-11 rounded-xl border border-line px-3 disabled:opacity-40">Agli 50</button></div>}
        <div className="sticky bottom-[calc(4.3rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper/95 p-3 backdrop-blur sm:-mx-5 sm:px-5 lg:bottom-0"><p className="text-sm font-semibold">{readyRows.length} janwar ready · {rawRows.length - readyRows.length} skip / masla</p><div className="flex gap-2"><button type="button" onClick={() => setStep(1)} className="min-h-11 rounded-xl border border-line px-3 font-semibold">Columns wapas</button><button type="button" disabled={!readyRows.length || busy || validationPending} onClick={() => void goToConfirm()} className="min-h-11 rounded-xl bg-settings-data px-4 font-bold text-white disabled:opacity-50">Aagay: {readyRows.length} janwar ki tasdeeq</button></div></div>
      </div>}

      {step === 3 && !validationPending && <div className="mt-3 grid gap-3">
        {!pendingRequestReady && <p role="status" className="text-sm text-muted">Safe retry ke liye tab tayyar ho raha hai…</p>}
        {!retryProtectionAvailable && <p role="alert" className="rounded-xl bg-udhaar-soft p-3 text-sm text-udhaar">Browser tab storage band hai. Import se pehle site storage ki ijazat dein taa-ke uncertain network retry duplicate na ho.</p>}
        <div className="rounded-2xl border border-haldi/50 bg-haldi-soft p-4"><p className="font-display text-xl font-bold">{readyRows.length} janwar shamil karein?</p><p className="mt-1 text-sm">{rawRows.length} rows mein se {readyRows.length} tayyar aur {rawRows.length - readyRows.length} chhori jayengi.</p><p className="mt-3 text-sm">Saari tayyar rows aik database transaction mein save hongi. Koi row save fail hui to is import ke janwar save nahi honge.</p><p className="mt-2 text-sm font-semibold">Yeh import doodh, Khata, Galla, expense, health ya breeding record nahi banata. Purchase price sirf janwar ke profile mein rahegi.</p><p className="mt-2 text-sm">Tasdeeq ke baad 24 ghante tak undo kar sakte hain, agar janwar par koi naya linked record ya profile edit na ho.</p></div>
        <label className="flex min-h-14 items-start gap-3 rounded-xl border border-line p-3"><input type="checkbox" checked={agreed} disabled={busy} onChange={(event) => setAgreed(event.target.checked)} className="mt-1 size-5 accent-[#24633a]" /><span className="text-sm font-semibold">Main samajhta/samajhti hoon ke {readyRows.length} animal profiles save hongi; koi transaction ya milk record nahi banega.</span></label>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => setStep(2)} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">Jaanch par wapas</button><button type="button" disabled={!agreed || busy || !readyRows.length || !pendingRequestReady || !retryProtectionAvailable} onClick={() => void commitImport()} className="min-h-11 rounded-xl bg-settings-data px-4 font-bold text-white disabled:opacity-50">{busy ? "Import ho raha hai…" : `${readyRows.length} janwar import karein`}</button></div>
      </div>}

      {step === 4 && result && <div className="mt-3 grid gap-3 rounded-2xl border border-berseem/30 bg-berseem-soft/30 p-4"><p role="status" className="flex items-center gap-2 font-display text-xl font-bold text-berseem-deep"><CheckIcon />Import mukammal · {importNo(result.import_no)}</p><p className="text-sm">{result.imported_count} janwar save huay · {result.skipped_count} rows chhori gayin.</p><div className="flex flex-wrap gap-2"><Link href={`/janwar/?recentlyCreatedTag=${encodeURIComponent(readyRows[0]?.animal?.tag ?? "")}`} className="inline-flex min-h-11 items-center rounded-xl bg-settings-data px-4 font-bold text-white">Herd dekhein</Link><button type="button" onClick={() => exportReport()} className="min-h-11 rounded-xl border border-line bg-paper px-4 font-semibold">Import report CSV</button><button type="button" onClick={resetImport} className="min-h-11 rounded-xl border border-line bg-paper px-4 font-semibold">Naya import</button></div><p className="text-sm text-muted">Aap Settings ke “Pichle imports” se 24 ghante ke andar undo kar sakte hain.</p></div>}
    </div>
    </>}
    {error && <p role="alert" className="mt-3 rounded-xl border border-udhaar/40 bg-udhaar-soft p-3 text-sm text-udhaar">{error}</p>}
    {!workspace && access.role === "admin" && historyAvailable && <section className="mt-5 border-t border-line pt-4" aria-labelledby="animal-import-history-title"><h3 id="animal-import-history-title" className="font-display font-bold">Pichle imports</h3>{runs.length === 0 ? <p className="mt-2 text-sm text-muted">Abhi koi animal import nahi hua.</p> : <ul className="mt-2 grid gap-2">{runs.map((run) => {
      const remaining = run.undoHoursRemaining;
      const canUndo = !run.undone_at && remaining > 0;
      return <li key={run.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line p-3"><span className="min-w-0 flex-1"><strong className="block truncate">{importNo(run.import_no)} · {run.file_name}</strong><span className="block text-xs text-muted">{displayTime(run.created_at)} · {run.imported_count} save · {run.skipped_count} skip · {run.actor_name}</span></span>{run.undone_at ? <span className="rounded-full bg-ground px-3 py-2 text-xs font-bold text-muted">Undo ho chuka</span> : canUndo ? <button type="button" onClick={() => { setUndoTarget(run); setUndoReason(""); }} className="min-h-11 rounded-xl border border-udhaar px-3 text-sm font-semibold text-udhaar">Wapas lein · {remaining} ghante</button> : <span className="rounded-full bg-ground px-3 py-2 text-xs font-bold text-muted">Undo ka waqt guzar gaya</span>}</li>;
    })}</ul>}{undoTarget && <div role="dialog" aria-modal="true" aria-labelledby="undo-import-title" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><form onSubmit={(event) => { event.preventDefault(); void undoImport(); }} className="grid w-full max-w-md gap-3 rounded-2xl bg-paper p-5 shadow-xl"><h4 id="undo-import-title" className="font-display text-lg font-bold">{importNo(undoTarget.import_no)} wapas lein?</h4><p className="text-sm text-muted">Sirf tabhi ho sakta hai jab imported janwar par koi linked record ya profile tabdeeli na ho. Yeh action delete karega.</p><label className="grid gap-1 text-sm font-semibold">Undo ki wajah<textarea required minLength={3} maxLength={300} value={undoReason} onChange={(event) => setUndoReason(event.target.value)} disabled={busy} className="min-h-24 rounded-xl border border-line bg-paper p-3" /></label><div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setUndoTarget(null)} className="min-h-11 rounded-xl border border-line px-3 font-semibold disabled:opacity-50">Cancel</button><button type="submit" disabled={busy || undoReason.trim().length < 3} className="min-h-11 rounded-xl bg-udhaar px-3 font-bold text-white disabled:opacity-50">{busy ? "Check ho raha hai…" : "Undo karein"}</button></div></form></div>}</section>}
    {!workspace && access.role !== "admin" && <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Import history sirf farm owner ko nazar aati hai.</p>}
    {!workspace && access.role === "admin" && !historyAvailable && <p role="status" className="mt-4 border-t border-line pt-3 text-xs text-muted">Pichle imports history abhi load nahi ho saki. Settings dobara khol kar check karein.</p>}
  </section>;
}

function CountTile({ label, count, tone = "normal" }: { label: string; count: number; tone?: "normal" | "warning" | "danger" }) {
  return <div className={`min-w-0 rounded-xl p-3 ${tone === "danger" ? "bg-udhaar-soft text-udhaar" : tone === "warning" ? "bg-haldi-soft text-haldi-ink" : "bg-ground text-ink"}`}><span className="block truncate text-xs font-semibold">{label}</span><strong className="mt-1 block font-display text-xl">{count}</strong></div>;
}

function AnimalImportReviewTable({ rows, mapping, onEdit, onSkip, onRestore }: {
  rows: AnimalImportReviewRow[]; mapping: ImportMapping;
  onEdit: (row: number, field: AnimalImportColumn, value: string) => void;
  onSkip: (row: number) => void; onRestore: (row: number) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const columns: { field: AnimalImportColumn; label: string }[] = [
    { field: "tag", label: "Tag" }, { field: "name", label: "Naam" },
    { field: "species", label: "Qism" }, { field: "breed", label: "Nasl" },
    { field: "sex", label: "Jins" }, { field: "category", label: "Group" },
    { field: "arrival_date", label: "Aamad" }, { field: "birth_date", label: "Paidaish" },
  ];
  const value = (row: AnimalImportReviewRow, field: AnimalImportColumn) => {
    const normalized = row.animal?.[field];
    if (typeof normalized === "string" && normalized && ["arrival_date", "birth_date", "purchase_date"].includes(field))
      return dateLabel(normalized);
    return String(normalized ?? row.mapped[field] ?? "—") || "—";
  };
  return <div className="hidden overflow-x-auto rounded-xl border border-line lg:block">
    <table className="w-full min-w-[65rem] border-collapse text-left text-sm">
      <caption className="sr-only">Janwar import ki rows aur unki jaanch</caption>
      <thead className="bg-berseem-soft text-ink"><tr>
        <th scope="col" className="p-3">Row</th>
        {columns.map((column) => <th key={column.field} scope="col" className="p-3">{column.label}</th>)}
        <th scope="col" className="p-3">Haalat</th><th scope="col" className="p-3">Wajah / kaam</th>
      </tr></thead>
      <tbody>{rows.map((row) => <Fragment key={row.sourceRow}>
        <tr className={`border-t border-line align-top ${row.skipped ? "bg-ground" : row.duplicate ? "bg-haldi-soft/40" : row.issues.length ? "bg-udhaar-soft/30" : ""}`}>
          <th scope="row" className="p-3 font-semibold">#{row.sourceRow}</th>
          {columns.map(({ field }) => <td key={field} className="p-3">
            <span className={row.issues.some((issue) => issue.field === field) ? "rounded-md bg-udhaar-soft px-1.5 py-1 font-bold text-udhaar" : ""}>{row.skipped ? "—" : value(row, field)}</span>
          </td>)}
          <td className="p-3"><span className={`inline-block rounded-full px-2 py-1 text-xs font-bold ${row.skipped ? "bg-ground text-muted" : row.duplicate ? "bg-haldi-soft text-haldi-ink" : row.issues.length ? "bg-udhaar-soft text-udhaar" : "bg-berseem-soft text-berseem-deep"}`}>{row.skipped ? "Chhori hui" : row.duplicate ? "Dohra tag" : row.issues.length ? "Durusti" : "Tayyar"}</span></td>
          <td className="min-w-48 p-3">
            {row.issues.map((issue, index) => <p key={index} className="mb-2 text-udhaar">{issue.message}</p>)}
            <div className="flex flex-wrap gap-2">
              {row.skipped ? <button type="button" onClick={() => onRestore(row.sourceRow)} className="min-h-11 rounded-lg border border-line px-2 font-semibold">Row wapas laayein</button> : <>
                <button type="button" aria-expanded={editing === row.sourceRow} onClick={() => setEditing(editing === row.sourceRow ? null : row.sourceRow)} className="min-h-11 rounded-lg border border-line px-2 font-semibold">Durust karein</button>
                <button type="button" onClick={() => { setEditing(null); onSkip(row.sourceRow); }} className="min-h-11 rounded-lg border border-line px-2 font-semibold">Chhorein</button>
              </>}
            </div>
          </td>
        </tr>
        {editing === row.sourceRow && !row.skipped && <tr className="border-t border-line bg-ground"><td colSpan={columns.length + 3} className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(row.mapped).filter(([field]) => mapping.includes(field as AnimalImportColumn)).map(([field, current]) => <label key={field} className="grid gap-1 text-xs font-semibold">
            {fieldLabels[field as AnimalImportColumn]}<input aria-label={`Row ${row.sourceRow} ${fieldLabels[field as AnimalImportColumn]} durust karein`} aria-invalid={row.issues.some((issue) => issue.field === field)}
              value={current ?? ""} onChange={(event) => onEdit(row.sourceRow, field as AnimalImportColumn, event.target.value)}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3 text-sm" />
          </label>)}</div>
        </td></tr>}
      </Fragment>)}</tbody>
    </table>
  </div>;
}
