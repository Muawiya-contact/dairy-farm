"use client";

import { useState } from "react";

export type CompanyRateBandRow = {
  metric: "fat_percent" | "snf_percent" | "lr";
  min_value: string;
  max_value: string;
  adjustment_per_litre: string;
};

export function CompanyRateBandFields({ initialBands, hasExisting }: {
  initialBands: CompanyRateBandRow[];
  hasExisting: boolean;
}) {
  const [rows, setRows] = useState<CompanyRateBandRow[]>(initialBands);
  const bands = rows.filter((row) => row.min_value || row.max_value || row.adjustment_per_litre);
  const control = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-2 text-sm";
  return <section className="grid gap-2 rounded-xl bg-ground p-3">
    <input type="hidden" name="bands" value={JSON.stringify(bands)} />
    <div><h3 className="font-semibold">Quality ke hisaab se rate (ikhtiyari)</h3><p className="text-xs text-muted">Fat, SNF aur LR ki milti hui bands base rate mein jama hoti hain. Range mein kam wali value shamil hoti hai; zyada wali nahi, siwaye aakhri limit (FAT 15, SNF 20, LR 50) ke.</p>{hasExisting && <p role="status" className="mt-1 text-xs font-semibold text-udhaar">Is tareekh ka rate pehle se hai — badalne se purani bands bhi badlengi.</p>}</div>
    {rows.map((row, index) => <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-paper p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
      <label className="col-span-2 text-xs font-semibold sm:col-span-1">Quality<select aria-label={`Quality metric ${index + 1}`} className={control} value={row.metric} onChange={(event) => setRows((current) => current.map((item, at) => at === index ? { ...item, metric: event.target.value as typeof item.metric } : item))}>
        <option value="fat_percent">Fat %</option><option value="snf_percent">SNF %</option><option value="lr">LR</option>
      </select></label>
      <label className="text-xs font-semibold">Kam se kam<input aria-label={`Band minimum ${index + 1}`} type="number" min="0" step="0.01" className={control} value={row.min_value} onChange={(event) => setRows((current) => current.map((item, at) => at === index ? { ...item, min_value: event.target.value } : item))} /></label>
      <label className="text-xs font-semibold">Zyada se zyada<input aria-label={`Band maximum ${index + 1}`} type="number" min="0.01" step="0.01" className={control} value={row.max_value} onChange={(event) => setRows((current) => current.map((item, at) => at === index ? { ...item, max_value: event.target.value } : item))} /></label>
      <label className="text-xs font-semibold">Farq (Rs/L)<input aria-label={`Rate adjustment ${index + 1}`} type="number" step="0.01" className={control} value={row.adjustment_per_litre} onChange={(event) => setRows((current) => current.map((item, at) => at === index ? { ...item, adjustment_per_litre: event.target.value } : item))} /></label>
      <button type="button" aria-label={`Remove quality band ${index + 1}`} className="min-h-11 rounded-lg border border-line px-3" onClick={() => setRows((current) => current.filter((_, at) => at !== index))}>×</button>
    </div>)}
    <button type="button" aria-label="Add quality band" disabled={rows.length >= 20} onClick={() => setRows((current) => [...current, { metric: "fat_percent", min_value: "", max_value: "", adjustment_per_litre: "" }])} className="min-h-11 justify-self-start rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-50">+ Quality band</button>
  </section>;
}
