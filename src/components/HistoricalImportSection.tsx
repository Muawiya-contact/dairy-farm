"use client";

import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { todayPK } from "@/lib/dates";
import { downloadFile } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { buildHistoricalTemplateRows, HISTORICAL_IMPORT_TEMPLATES, previewHistoricalTemplate, sha256Hex, type HistoricalTemplateKind, type HistoricalTemplatePreview, type HistoricalTemplateTarget } from "@/lib/historical-template-import";
import { saveHistoricalTemplateRows, searchHistoricalImportTargets } from "@/lib/historical-records";

type TargetOption = HistoricalTemplateTarget & { detail: string };
type ParsedFile = { matrix: string[][]; sheetName: string; fileSha256: string };

const titles: Record<HistoricalTemplateKind, string> = {
  customer_khata: "Customer ka purana Khata",
  animal_history: "Janwar ka purana record",
};
function safeFileCell(value: unknown, row: number): string {
  if (value == null) return "";
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  if (typeof value === "object") throw new RangeError(`Excel row ${row}: formula ya rich text ko plain value banayein.`);
  return String(value);
}

async function parseHistoricalFile(file: File): Promise<ParsedFile> {
  if (!file.size || file.size > 2_000_000) throw new RangeError("File khali na ho aur 2 MB se bari na ho.");
  if (file.name.length > 200) throw new RangeError("File ka naam 200 characters se zyada na ho.");
  const bytes = await file.arrayBuffer();
  const fileSha256 = await sha256Hex(bytes);
  if (/\.csv$/i.test(file.name)) {
    const { decodeHistoricalCsv } = await import("@/lib/historical-template-file");
    return { matrix: decodeHistoricalCsv(bytes), sheetName: "CSV", fileSha256 };
  }
  if (!/\.xlsx$/i.test(file.name)) throw new RangeError("CSV ya Excel .xlsx template file chunein.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new RangeError("Excel .xlsx file nahi khuli. Saaf .xlsx template dobara save karke upload karein.");
  }
  const sheets = workbook.worksheets.filter((sheet) => sheet.rowCount > 0);
  if (sheets.length !== 1) throw new RangeError("Excel file mein sirf aik data sheet rakhein.");
  const sheet = sheets[0];
  if (sheet.rowCount > 5001) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, line) => {
    matrix[line - 1] = Array.from({ length: row.cellCount }, (_, index) => safeFileCell(row.getCell(index + 1).value, line));
  });
  return { matrix, sheetName: sheet.name, fileSha256 };
}

export function HistoricalImportSection() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<HistoricalTemplateKind>("customer_khata");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<TargetOption | null>(null);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [preview, setPreview] = useState<HistoricalTemplatePreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [success, setSuccess] = useState<{ imported: number; already_present: number; historyUrl: string } | null>(null);
  const [reading, setReading] = useState(false);
  const columns = HISTORICAL_IMPORT_TEMPLATES[kind];
  const targetQuery = useQuery({
    queryKey: ["historical-import-targets", kind, search.trim()],
    queryFn: () => searchHistoricalImportTargets(kind, search),
    enabled: search.trim().length >= 2,
  });
  const importMutation = useMutation({
    mutationFn: async () => {
      if (!file || !preview || !target || preview.issues.length || !confirmed || confirmation !== target.label) {
        throw new RangeError("Chuna gaya record, durust file aur tasdeeq dobara check karein.");
      }
      const rows = await buildHistoricalTemplateRows({
        preview, kind, targetId: target.id, targetLabel: target.label,
        filename: fileName, sheetName: file.sheetName, fileSha256: file.fileSha256,
      });
      return saveHistoricalTemplateRows(rows);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["historical-records"] });
      setSuccess({
        imported: result.imported,
        already_present: result.already_present,
        historyUrl: kind === "customer_khata" ? `/history/?customer=${target?.id}` : `/history/?animal=${target?.id}`,
      });
      setError("");
      setConfirmation("");
      setConfirmed(false);
    },
    onError: (cause) => setError(friendlyError(cause)),
  });

  const clearImportedFile = () => {
    setFile(null); setPreview(null); setFileName(""); setConfirmation(""); setConfirmed(false); setSuccess(null);
  };
  const chooseKind = (next: HistoricalTemplateKind) => {
    setKind(next); setTarget(null); setSearch(""); setError(""); clearImportedFile();
  };
  const chooseTarget = (next: TargetOption) => {
    setTarget(next); setError(""); clearImportedFile();
  };
  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    clearImportedFile(); setError("");
    if (!chosen) return;
    if (!target) { setError("File se pehle maujooda customer ya janwar chunein."); return; }
    setReading(true);
    try {
      const parsedFile = await parseHistoricalFile(chosen);
      const nextPreview = previewHistoricalTemplate(parsedFile.matrix, kind, target, todayPK());
      setFile(parsedFile); setPreview(nextPreview); setFileName(chosen.name);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setReading(false); }
  };
  const downloadTemplate = () => downloadFile(
    kind === "customer_khata" ? "dairy-customer-khata-history-template.csv" : "dairy-animal-history-template.csv",
    `${columns.join(",")}\r\n`, "text/csv;charset=utf-8",
  );
  const matches = targetQuery.data ?? [];
  const canImport = Boolean(file && preview && preview.count && !preview.issues.length && target && confirmed && confirmation === target.label && !importMutation.isPending);

  return <section className="w-full min-w-0 max-w-3xl rounded-2xl border border-line bg-paper p-4 sm:p-5">
    <h2 className="font-display text-xl font-bold">Purana Khata ya janwar record import karein</h2>
    <p className="mt-1 text-sm text-muted">Pehle record ki qism chunein, template download karein aur maujooda profile select karein. Har row ka naam ya tag us profile se bilkul match hona chahiye. Data sirf purane record ke archive mein save hoga; live Khata, Galla, milk stock ya animal events nahi badlenge.</p>

    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">Purane data ki qism
        <select value={kind} disabled={reading || importMutation.isPending} onChange={(event) => chooseKind(event.target.value as HistoricalTemplateKind)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 disabled:opacity-60">
          <option value="customer_khata">Customer Khata</option>
          <option value="animal_history">Janwar ka record</option>
        </select>
      </label>
      <div>
        <label htmlFor="historical-target-search" className="text-sm font-semibold">Maujooda {kind === "customer_khata" ? "customer" : "janwar"} dhoondein</label>
        <input id="historical-target-search" type="search" minLength={2} maxLength={80} value={search} disabled={reading || importMutation.isPending} onChange={(event) => { setSearch(event.target.value); setTarget(null); setError(""); clearImportedFile(); }} placeholder={kind === "customer_khata" ? "Customer ka naam likhein" : "Janwar ka tag likhein"} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 disabled:opacity-60" />
      </div>
    </div>

    {targetQuery.isFetching && <p role="status" className="mt-2 text-sm text-muted">Profiles dhoond rahe hain…</p>}
    {targetQuery.isError && <p role="alert" className="mt-2 text-sm text-udhaar">Profile list nahi khuli: {friendlyError(targetQuery.error)} <button type="button" onClick={() => void targetQuery.refetch()} className="font-semibold underline">Dobara koshish</button></p>}
    {search.trim().length > 0 && search.trim().length < 2 && <p className="mt-2 text-sm text-muted">Kam az kam 2 harf likhein.</p>}
    {matches.length > 0 && <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-line" aria-label="Matching profiles">
      {matches.map((option) => {
        return <button key={option.id} type="button" disabled={reading || importMutation.isPending} aria-pressed={target?.id === option.id} onClick={() => chooseTarget(option)} className={`flex min-h-12 w-full items-center justify-between gap-3 border-b border-line px-3 py-2 text-left last:border-b-0 disabled:opacity-60 ${target?.id === option.id ? "bg-berseem-soft" : "hover:bg-ground"}`}>
          <span className="min-w-0"><strong className="block truncate">{option.label}</strong><span className="block truncate text-xs text-muted">{option.detail}</span></span>
          {target?.id === option.id && <span className="shrink-0 text-sm font-bold text-berseem-deep">Chuna gaya</span>}
        </button>;
      })}
    </div>}
    {search.trim().length >= 2 && !targetQuery.isFetching && !targetQuery.isError && !matches.length && <p className="mt-2 text-sm text-muted">Koi matching profile nahi mila. Pehle farm mein customer ya janwar ka profile banayein.</p>}
    {target && <p className="mt-2 rounded-xl bg-ground p-3 text-sm">Selected profile: <strong>{target.label}</strong> · {target.detail}</p>}

    <button type="button" onClick={downloadTemplate} className="mt-4 min-h-11 max-w-full rounded-xl border border-berseem px-4 py-2 text-left font-semibold text-berseem">{titles[kind]} template download karein</button>
    <p className="mt-2 text-xs text-muted">Template ke headings aur order na badlein. record_id har purane row ki stable ID hai—import ke baad us row ko edit karna ho to usi ID se dobara file bhejne par conflict warning milegi. Dates YYYY-MM-DD, amounts plain numbers aur file CSV ya aik-sheet .xlsx ho; maximum 2 MB / 5000 rows.</p>

    <label className="mt-4 block text-sm font-semibold">Filled template upload karein
      <input type="file" accept=".csv,.xlsx" disabled={!target || reading || importMutation.isPending} onChange={(event) => void chooseFile(event)} className="mt-1 block min-w-0 w-full max-w-full text-sm file:mr-2 file:min-h-11 file:max-w-full file:rounded-xl file:border file:border-line file:bg-paper file:px-2 sm:file:mr-3 sm:file:px-3 disabled:opacity-50" />
    </label>
    {reading && <p role="status" className="mt-3 text-sm text-muted">File check ho rahi hai…</p>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-udhaar">Import nahi hua: {error}</p>}

    {preview && target && <div className="mt-4 border-t border-line pt-4">
      <p role="status" className="font-semibold">{fileName}: {preview.count} rows · {preview.issues.length} maslay · abhi kuch save nahi hua</p>
      {preview.issues.length > 0 && <ul className="mt-2 max-h-56 list-disc overflow-y-auto pl-5 text-sm text-udhaar">{preview.issues.slice(0, 50).map((issue, index) => <li key={`${issue.row}-${index}`}>Row {issue.row}: {issue.message}</li>)}{preview.issues.length > 50 && <li>Aur {preview.issues.length - 50} maslay. Pehle in sab ko durust karein.</li>}</ul>}
      {preview.rows.length > 0 && <div className="mt-3 min-w-0 max-h-64 overflow-auto rounded-xl border border-line"><table className="min-w-full text-left text-xs"><thead className="bg-ground"><tr>{columns.map((column) => <th key={column} className="whitespace-nowrap p-2">{column}</th>)}</tr></thead><tbody>{preview.rows.slice(0, 10).map((row, index) => <tr key={`${row.record_id}-${index}`} className="border-t border-line">{columns.map((column) => <td key={column} className="max-w-40 truncate p-2" title={row[column]}>{row[column] || "—"}</td>)}</tr>)}</tbody></table>{preview.count > 10 && <p className="border-t border-line p-2 text-xs text-muted">Pehli 10 rows dikhayi gayi hain; validation tamam {preview.count} rows par hui.</p>}</div>}
      {preview.issues.length === 0 && <div className="mt-4 rounded-xl border border-haldi bg-haldi-soft p-3 text-sm">
        <p className="font-semibold">Import se pehle tasdeeq</p>
        <p className="mt-1">{preview.count} purane records <strong>{target.label}</strong> ke archive se juren ge. Yeh live hisaab ya animal activity ko nahi badlenge. Wohi file dobara dene se duplicate rows nahi banengi; usi record_id ke badle hue data ko system rok dega.</p>
        <label className="mt-3 flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>Main ne selected profile aur tamam preview rows check kar li hain.</span></label>
        <label className="mt-2 block font-semibold">Tasdeeq ke liye {kind === "customer_khata" ? "customer name" : "animal tag"} dobara likhein
          <input type="text" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 font-normal" />
        </label>
        <button type="button" disabled={!canImport} onClick={() => importMutation.mutate()} className="mt-3 min-h-11 w-full rounded-xl bg-berseem px-4 font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {importMutation.isPending ? "Purane records save ho rahe hain…" : "Tasdeeq karke archive mein save karein"}
        </button>
      </div>}
    </div>}

    {success && <div role="status" className="mt-4 rounded-xl border border-berseem bg-berseem-soft p-3 text-sm">
      <p className="font-semibold">Import mukammal: {success.imported} naye records save hue; {success.already_present} pehle se maujood thay.</p>
      <a href={success.historyUrl} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem-deep underline">Purana record dekhein</a>
      <p className="text-xs text-muted">Live Khata, Galla, milk stock aur janwar ki operational activity nahi badli.</p>
    </div>}
  </section>;
}
