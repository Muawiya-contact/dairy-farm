"use client";

import { useState } from "react";
import Link from "next/link";
import { BREEDING_COLUMNS, DATASETS, REPORTS, downloadFile, exportRows, fetchBreedingRegister, fetchDataset, fetchReport, type ExportFormat } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { todayPK } from "@/lib/dates";
import { buildFarmBackup } from "@/lib/backup";
import { DateFormatHint } from "./DateFormatHint";
import { useQueryClient } from "@tanstack/react-query";
import { markBackupDownloaded } from "@/lib/settings";

const buttonClass = "min-h-11 rounded-xl border border-line px-3 text-left text-sm font-semibold hover:border-berseem disabled:opacity-50";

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
  const exportTable = (dataset: (typeof DATASETS)[number]) => void run(dataset.label, async () => {
    const rows = await fetchDataset(dataset);
    await exportRows(`dairy-${dataset.table}`, dataset.label, dataset.columns, rows, format);
  }, format === "pdf" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);
  const exportReport = (report: (typeof REPORTS)[number]) => void run(report.label, async () => {
    const rows = await fetchReport(report.name, month);
    await exportRows(`dairy-${report.name}-${month}`, report.label, [...report.columns], rows, format);
  }, format === "pdf" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);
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
  const exportBreeding = () => void run("Nasl kashi register", async () => {
    const rows = await fetchBreedingRegister();
    await exportRows("dairy-nasl-kashi-register", "Nasl kashi register", BREEDING_COLUMNS, rows, format);
  }, format === "pdf" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : undefined);

  return <section className="w-full rounded-2xl border border-line bg-paper p-5">
    <h2 className="font-display text-xl font-bold">Data ki copy aur export</h2>
    {(initialMode === "all" || initialMode === "backup") && <section aria-labelledby="farm-backup-title" className="mt-5 rounded-xl border border-line p-4">
      <h3 id="farm-backup-title" className="font-semibold">Mukammal farm backup (JSON)</h3>
      <p className="mt-1 text-sm text-muted">Tamam farm tables ki aik JSON copy. Neeche wali file ki qism is backup ko nahi badalti.</p>
      <p className="mt-2 text-xs text-muted">Is copy ko apni mehfooz jagah rakhein. Is mein login accounts, app ki banawat aur alag se rakhi files shamil nahi. Wapas dalne ka button abhi nahi hai.</p>
      <button type="button" disabled={!!busy} onClick={exportBackup} className="mt-3 min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">{busy === "Mukammal JSON" ? "Copy ban rahi hai…" : "Mukammal backup · JSON download"}</button>
    </section>}
    {(initialMode === "all" || initialMode === "reports") && <section aria-labelledby="farm-export-title" className="mt-5 border-t border-line pt-5">
      <h3 id="farm-export-title" className="font-semibold">Reports aur tables export karein</h3>
      <p className="mt-1 text-sm text-muted">CSV, Excel ya PDF chunein, phir neeche apni report ya table ka button dabayein. Har button usi file ki qism mein download karega.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold">Report ka maheena<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-1 block min-h-11 rounded-xl border border-line bg-paper px-3" /><DateFormatHint kind="month" /></label>
        <label className="text-sm font-semibold">Report aur table ki file qism<select value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)} className="mt-1 block min-h-11 rounded-xl border border-line bg-paper px-3"><option value="csv">CSV</option><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF</option></select></label>
      </div>
      <h4 className="mt-5 font-semibold">Maheene ki reports</h4>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">{REPORTS.map((report) => <div key={report.name} className="flex flex-wrap gap-2"><button type="button" disabled={!!busy || !month} onClick={() => exportReport(report)} className={buttonClass}>{report.label} · {format.toUpperCase()}</button>{format === "pdf" && <button type="button" disabled={!!busy || !month} onClick={() => exportReport(report)} className={buttonClass}>View report</button>}</div>)}</div>
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={exportBreeding} className={buttonClass}>Nasl kashi register · {format.toUpperCase()}</button>{format === "pdf" && <button type="button" disabled={!!busy} onClick={exportBreeding} className={buttonClass}>View report</button>}<Link href="/reports/final/" className={`${buttonClass} inline-flex items-center`}>Maheene ki report dekhein / PDF save karein</Link></div>
      <h4 className="mt-5 font-semibold">Har table ka export</h4>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{DATASETS.map((dataset) => <div key={dataset.table} className="flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => exportTable(dataset)} className={buttonClass}>{dataset.label} · {format.toUpperCase()}</button>{format === "pdf" && <button type="button" disabled={!!busy} onClick={() => exportTable(dataset)} className={buttonClass}>View report</button>}</div>)}</div>
    </section>}
    {busy && <p role="status" className="mt-3 text-sm text-muted">{busy} tayyar ho raha hai…</p>}
    {message && <p role="status" className="mt-3 text-sm text-berseem-deep">{message}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-udhaar">{error}</p>}
  </section>;
}
