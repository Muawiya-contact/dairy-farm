"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { todayPK } from "@/lib/dates";
import { downloadFile } from "@/lib/export-data";
import { IMPORT_TEMPLATES, parseCsv, previewImport, type ImportKind, type ImportPreview } from "@/lib/import-preview";
import { friendlyError } from "@/lib/errors";
import { SettingsSelect } from "@/components/settings/SettingsSelect";
import { CloudIcon, DownloadIcon } from "@/components/icons";

const labels: Record<ImportKind, string> = { animals: "Janwar", customers: "Customers", accounts: "Accounts" };

async function readFile(file: File): Promise<string[][]> {
  if (!file.size) throw new RangeError("File khali hai. Data wali CSV ya Excel file chunein.");
  if (file.size > 2_000_000) throw new RangeError("File 2 MB se chhoti rakhein.");
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new RangeError("CSV ya Excel .xlsx file chunein.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  // ExcelJS accepts binary browser data at runtime; its type definition only names Node Buffer.
  await workbook.xlsx.load((await file.arrayBuffer()) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new RangeError("Excel file mein koi sheet nahi.");
  if (sheet.rowCount > 5001) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, line) => {
    matrix[line - 1] = Array.from({ length: row.cellCount }, (_, index) => {
      const value = row.getCell(index + 1).value;
      if (value == null) return "";
      if (value instanceof Date) return value.toISOString().slice(0, 10);
      if (typeof value === "object") throw new RangeError(`Excel row ${line}: formula ya rich text ko plain value banayein.`);
      return String(value);
    });
  });
  return matrix;
}

export function ImportPreviewSection() {
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ImportKind>("animals");
  const [result, setResult] = useState<ImportPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const columns = [...IMPORT_TEMPLATES[kind]];
  const downloadTemplate = () => downloadFile(`dairy-${kind}-template.csv`, `${columns.join(",")}\r\n`, "text/csv;charset=utf-8");
  const processFile = async (file?: File) => {
    setResult(null); setError("");
    if (!file) return;
    if (busy) return;
    setBusy(true);
    try { setResult(previewImport(await readFile(file), kind, todayPK())); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const choose = (event: ChangeEvent<HTMLInputElement>) => { void processFile(event.target.files?.[0]); };
  return <section className="w-full min-w-0 rounded-2xl border border-line bg-paper p-4 sm:p-5">
    <header className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-settings-accounts-soft text-settings-accounts"><CloudIcon /></span><div className="min-w-0 flex-1"><h2 className="font-display text-xl font-bold">Naya data import</h2><p className="mt-1 text-sm text-muted">Janwar, customers, accounts · pehle file ka preview dekhein</p></div><button type="button" onClick={downloadTemplate} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 font-semibold text-settings-accounts hover:bg-settings-accounts-soft"><DownloadIcon width={17} height={17} />Template</button></header>
    <p className="mt-2 text-sm text-muted">File is browser mein validate hoti hai. Yeh preview flow records ko save nahi karta.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="min-w-0"><span className="mb-1 block font-semibold">Data ki qism</span><SettingsSelect label="Data ki qism" value={kind} options={[{ value: "animals", label: "Janwar" }, { value: "customers", label: "Customers" }, { value: "accounts", label: "Accounts" }]} onChange={(value) => { setKind(value as ImportKind); setResult(null); setError(""); }} /></div>
      <div className="min-w-0"><span className="mb-1 block font-semibold">CSV ya Excel file</span><input ref={input} id="settings-import-file" aria-label="CSV ya Excel file" type="file" accept=".csv,.xlsx" disabled={busy} onChange={choose} className="sr-only" /><button type="button" data-testid="settings-import-dropzone" disabled={busy} onClick={() => input.current?.click()} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); void processFile(event.dataTransfer.files[0]); }} className={`flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 text-center transition-colors duration-150 disabled:cursor-wait disabled:opacity-60 ${dragging ? "border-settings-accounts bg-settings-accounts-soft text-settings-accounts" : "border-[#cbd9d4] bg-[#f7faf9] hover:bg-settings-accounts-soft/50"}`}><CloudIcon width={25} height={25} className={dragging ? "animate-bounce motion-reduce:animate-none" : "text-settings-accounts"} /><span className="font-semibold">File yahan chhorein ya <span className="text-settings-accounts">chunein</span></span><span className="text-xs text-muted">CSV / XLSX · zyada se zyada 2 MB</span></button></div>
    </div>
    <p className="mt-2 text-xs text-muted">{labels[kind]} ke liye template download karein. Tareekhein YYYY-MM-DD; file 2 MB aur 5000 rows tak. Excel ki pehli sheet mein plain values rakhein.</p>
    {busy && <div className="mt-3 grid gap-2"><p role="status" className="text-sm text-muted">File check ho rahi hai…</p><div role="progressbar" aria-label="File check progress" aria-valuetext="File check ho rahi hai" className="settings-file-progress h-2 overflow-hidden rounded-full bg-settings-accounts-soft"><span className="block h-full w-2/5 rounded-full bg-settings-accounts" /></div></div>}
    {error && <p role="alert" className="mt-3 text-udhaar">File nahi khuli: {error}</p>}
    {result && <div className="mt-4 border-t border-line pt-4">
      <p role="status" className="font-semibold">{result.count} entries dekhin · {result.issues.length} maslay · farm ke data mein kuch save nahi hua</p>
      {result.issues.length > 0 && <ul className="mt-2 max-h-56 list-disc overflow-y-auto pl-5 text-sm text-udhaar">{result.issues.slice(0, 50).map((issue, index) => <li key={`${issue.row}-${index}`}>Row {issue.row}: {issue.message}</li>)}{result.issues.length > 50 && <li>Aur {result.issues.length - 50} maslay. File chhoti batches mein check karein.</li>}</ul>}
      {result.issues.length === 0 && <p className="mt-2 text-sm text-berseem-deep">Format aur basic values theek hain. Farm ke maujooda records ke sath dohray naam aur juri hui entries alag se jaanchni hongi.</p>}
      {result.rows.length > 0 && <div className="mt-3 max-h-64 overflow-auto rounded-xl border border-line"><table className="min-w-full text-left text-xs"><thead className="bg-ground"><tr>{columns.map((column) => <th key={column} className="whitespace-nowrap p-2">{column}</th>)}</tr></thead><tbody>{result.rows.map((row, index) => <tr key={index} className="border-t border-line">{columns.map((column) => <td key={column} className="max-w-40 truncate p-2" title={row[column]}>{row[column] || "—"}</td>)}</tr>)}</tbody></table></div>}
    </div>}
  </section>;
}
