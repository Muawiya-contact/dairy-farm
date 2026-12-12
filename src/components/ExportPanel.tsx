"use client";

import { useState } from "react";
import Link from "next/link";
import { BREEDING_COLUMNS, DATASETS, REPORTS, downloadFile, exportRows, fetchBreedingRegister, fetchDataset, fetchReport, previewPdfRows, type ExportFormat } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { todayPK } from "@/lib/dates";
import { buildFarmBackup } from "@/lib/backup";
import { DateFormatHint } from "./DateFormatHint";
import { useQueryClient } from "@tanstack/react-query";
import { markBackupDownloaded } from "@/lib/settings";
import { FileTypeBadge, type FileType } from "@/components/icons/FileTypeBadge";
import { DownloadIcon, CloudIcon, FileChartIcon } from "@/components/icons";

const buttonClass = "min-h-11 rounded-xl border border-line px-3 text-left text-sm font-semibold hover:border-berseem disabled:opacity-50";

export function BackupActionButton() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const recordReminder = async () => {
    const lastBackupAt = await markBackupDownloaded();
    client.setQueryData(["settings"], (current: { last_backup_at?: string | null } | undefined) => current ? { ...current, last_backup_at: lastBackupAt } : current);
    void client.invalidateQueries({ queryKey: ["settings"] });
  };
  const backup = async () => {
    if (busy) return;
    setBusy(true); setError(""); setSaved(false);
    try {
      const file = await buildFarmBackup();
      downloadFile(`dairy-backup-${todayPK()}.json`, JSON.stringify(file, null, 2), "application/json;charset=utf-8");
      setSaved(true);
      try { await recordReminder(); }
      catch (cause) { setError(`Backup download shuru ho gaya, lekin yaad-dihani ki tareekh save nahi hui: ${friendlyError(cause)}`); }
    } catch (cause) {
      setError(`Backup nahi bana: ${friendlyError(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const retryReminder = async () => {
    if (busy) return;
    setBusy(true);
    try { await recordReminder(); setError(""); }
    catch (cause) { setError(`Yaad-dihani ki tareekh save nahi hui: ${friendlyError(cause)}`); }
    finally { setBusy(false); }
  };
  return <div className="grid justify-items-start gap-2">
    <button type="button" disabled={busy} onClick={() => void backup()} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-berseem-deep px-5 font-bold text-white shadow-sm transition-transform hover:bg-berseem active:translate-y-px disabled:opacity-60 motion-reduce:transition-none">
      {busy ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none" aria-hidden="true" /> : <CloudIcon width={18} height={18} />}{busy ? "Backup ban raha hai…" : "Backup lein"}
    </button>
    {saved && <p role="status" className="text-sm font-semibold text-settings-accounts">Backup download shuru ho gaya.</p>}
    {error && <p role="alert" className="text-sm text-udhaar">{error}<button type="button" onClick={() => void (saved ? retryReminder() : backup())} className="ml-2 min-h-11 rounded-lg border border-udhaar bg-paper px-2 font-semibold">{saved ? "Reminder dobara save karein" : "Dobara koshish"}</button></p>}
  </div>;
}

export function ExportPanel({ initialMode = "all" }: { initialMode?: "all" | "backup" | "reports" }) {
  const client = useQueryClient();
  const [month, setMonth] = useState(() => todayPK().slice(0, 7));
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const run = async (label: string, task: () => Promise<void>, doneMessage = `${label} export ho gaya.`) => {
    setBusy(label); setError(""); setMessage("");
    try { await task(); setMessage(doneMessage); }
    catch (cause) {
      const backupReminderFailure = cause instanceof Error && cause.name === "BackupReminderError";
      setError(backupReminderFailure ? friendlyError(cause) : `Export nahi hua: ${friendlyError(cause)}`);
    }
    finally { setBusy(""); }
  };
  const exportTable = (dataset: (typeof DATASETS)[number], output: "download" | "preview" = "download") => void run(`${dataset.label} ${output === "preview" ? "PDF preview" : "export"}`, async () => {
    const rows = await fetchDataset(dataset);
    if (format === "pdf" && output === "preview") await previewPdfRows(dataset.label, dataset.columns, rows);
    else await exportRows(`dairy-${dataset.table}`, dataset.label, dataset.columns, rows, format);
  }, output === "preview" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);
  const exportReport = (report: (typeof REPORTS)[number], output: "download" | "preview" = "download") => void run(`${report.label} ${output === "preview" ? "PDF preview" : "export"}`, async () => {
    const rows = await fetchReport(report.name, month);
    if (format === "pdf" && output === "preview") await previewPdfRows(report.label, [...report.columns], rows);
    else await exportRows(`dairy-${report.name}-${month}`, report.label, [...report.columns], rows, format);
  }, output === "preview" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);
  const exportBackup = () => void run("Mukammal JSON", async () => {
    const backup = await buildFarmBackup();
    downloadFile(`dairy-backup-${todayPK()}.json`, JSON.stringify(backup, null, 2), "application/json;charset=utf-8");
    let lastBackupAt: string;
    try { lastBackupAt = await markBackupDownloaded(); }
    catch (cause) {
      throw Object.assign(new Error(`Backup download shuru ho gaya, lekin yaad-dihani ki tareekh save nahi hui: ${friendlyError(cause)}`), { name: "BackupReminderError" });
    }
    client.setQueryData(["settings"], (current: { last_backup_at?: string | null } | undefined) => current ? { ...current, last_backup_at: lastBackupAt } : current);
    void client.invalidateQueries({ queryKey: ["settings"] });
  });
  const exportBreeding = (output: "download" | "preview" = "download") => void run(`Nasl kashi register ${output === "preview" ? "PDF preview" : "export"}`, async () => {
    const rows = await fetchBreedingRegister();
    if (format === "pdf" && output === "preview") await previewPdfRows("Nasl kashi register", BREEDING_COLUMNS, rows);
    else await exportRows("dairy-nasl-kashi-register", "Nasl kashi register", BREEDING_COLUMNS, rows, format);
  }, output === "preview" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);

  return <section className={initialMode === "reports" ? "w-full min-w-0" : "w-full rounded-2xl border border-line bg-paper p-5"}>
    {initialMode === "all" && <h2 className="font-display text-xl font-bold">Data ki copy aur export</h2>}
    {(initialMode === "all" || initialMode === "backup") && <section aria-labelledby="farm-backup-title" className="mt-5 rounded-xl border border-line p-4">
      <h3 id="farm-backup-title" className="font-semibold">Mukammal farm backup (JSON)</h3>
      <p className="mt-1 text-sm text-muted">Tamam farm tables ki aik JSON copy. Neeche wali file ki qism is backup ko nahi badalti.</p>
      <p className="mt-2 text-xs text-muted">Is copy ko apni mehfooz jagah rakhein. Is mein login accounts, app ki banawat aur alag se rakhi files shamil nahi. Wapas dalne ka button abhi nahi hai.</p>
      <button type="button" disabled={!!busy} onClick={exportBackup} className="mt-3 min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">{busy === "Mukammal JSON" ? "Copy ban rahi hai…" : "Mukammal backup · JSON download"}</button>
    </section>}
    {(initialMode === "all" || initialMode === "reports") && <section aria-labelledby="farm-export-title" className={initialMode === "reports" ? "min-w-0" : "mt-5 border-t border-line pt-5"}>
      <header className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-settings-milk-soft text-settings-milk"><FileChartIcon /></span><span className="min-w-0"><h2 id="farm-export-title" className="font-display text-xl font-bold">Reports export</h2><p className="text-sm text-muted">File ki qism aur maheena chunein</p></span></header>
      <p className="mt-1 text-sm text-muted">CSV, Excel ya PDF file mein maheene ka Khata report download karein.</p>
      <fieldset className="mt-4 grid grid-cols-3 gap-2" aria-label="Export file format"><legend className="mb-2 text-sm font-semibold">File ki qism</legend>{([
        ["csv", "CSV", "CSV"], ["xlsx", "Excel", "XLSX"], ["pdf", "PDF", "PDF"],
      ] as const).map(([value, label, ext]) => <button key={value} type="button" aria-label={label} aria-pressed={format === value} onClick={() => setFormat(value)} className={`flex min-h-[4.5rem] min-w-0 items-center gap-2 rounded-xl border p-2 text-left transition-colors hover:bg-ground focus-visible:ring-2 focus-visible:ring-haldi ${format === value ? "border-2 border-berseem bg-berseem-soft/30" : "border-line bg-paper"}`}><FileTypeBadge ext={ext as FileType} className="size-9 shrink-0" /><span className="min-w-0"><strong className="block truncate text-sm">{label}</strong><span className="text-xs text-muted">.{ext.toLowerCase()}</span></span></button>)}</fieldset>
      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="min-w-0 text-sm font-semibold">Maheene ka Khata report<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-paper px-3" /><DateFormatHint kind="month" /></label>
        <button type="button" disabled={!!busy || !month} onClick={() => exportReport(REPORTS[0])} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-berseem-deep px-5 font-bold text-white shadow-sm transition-transform hover:bg-berseem active:translate-y-px disabled:opacity-50 sm:w-auto"><DownloadIcon width={18} height={18} />{busy === `${REPORTS[0].label} export` ? "Download tayyar ho raha hai…" : "Download"}</button>
      </div>
      <details className="mt-4 rounded-xl border border-line bg-ground/40 p-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi"><span>Mazeed reports aur table exports</span><span className="text-sm font-normal text-muted">{REPORTS.length - 1} reports · {DATASETS.length} tables</span></summary>
        <div className="mt-3 grid gap-4 border-t border-line pt-3">
          <div>
            <h4 className="font-semibold">Maheene ki reports</h4>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {REPORTS.slice(1).map((report) => (
                <div key={report.name} className="flex flex-wrap gap-2">
                  <button type="button" disabled={!!busy || !month} onClick={() => exportReport(report)} className={buttonClass}>{report.label} · Download {format.toUpperCase()}</button>
                  {format === "pdf" ? <button type="button" disabled={!!busy || !month} onClick={() => exportReport(report, "preview")} className={buttonClass}>PDF preview</button> : null}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => exportBreeding()} className={buttonClass}>Nasl kashi register · Download {format.toUpperCase()}</button>{format === "pdf" && <button type="button" disabled={!!busy} onClick={() => exportBreeding("preview")} className={buttonClass}>PDF preview</button>}<Link href="/reports/final/" className={`${buttonClass} inline-flex items-center`}>Mukammal maheena report dekhein</Link></div>
          <div><h4 className="font-semibold">Har table ka export</h4><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{DATASETS.map((dataset) => <div key={dataset.table} className="flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => exportTable(dataset)} className={buttonClass}>{dataset.label} · Download {format.toUpperCase()}</button>{format === "pdf" && <button type="button" disabled={!!busy} onClick={() => exportTable(dataset, "preview")} className={buttonClass}>PDF preview</button>}</div>)}</div></div>
        </div>
      </details>
    </section>}
    {busy && <p role="status" className="mt-3 text-sm text-muted">{busy} tayyar ho raha hai…</p>}
    {message && <p role="status" className="mt-3 text-sm text-berseem-deep">{message}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-udhaar">{error}</p>}
  </section>;
}
