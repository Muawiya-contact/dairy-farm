import type { MastitisDetails } from "@/lib/mastitis";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";

/** The same owner-only clinical inputs are shared by Ilaj and Mastitis. */
export function OwnerHealthDetailsFields({ disabled, defaults }: { disabled: boolean; defaults?: MastitisDetails }) {
  return <fieldset className="grid gap-2 rounded-lg border border-line p-3 sm:col-span-2 lg:col-span-3 sm:grid-cols-2 lg:grid-cols-3">
    <legend className="px-1 text-sm font-semibold">Malik ki private vet tafseel</legend>
    <label className="text-sm font-semibold">Symptoms / nishaniyan<textarea name="symptoms" maxLength={1000} defaultValue={defaults?.symptoms ?? ""} className={field} rows={2} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Vet ki likhi tashkhees<input name="diagnosis" maxLength={300} defaultValue={defaults?.diagnosis ?? ""} className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Shiddat (optional)<select name="severity" defaultValue={defaults?.severity ?? ""} className={field} disabled={disabled}><option value="">Darj nahi</option><option value="mild">Halki</option><option value="moderate">Darmiyani</option><option value="severe">Zyada</option></select></label>
    <label className="text-sm font-semibold">Maujooda haalat<input name="current_condition" maxLength={300} defaultValue={defaults?.current_condition ?? ""} placeholder="Vet/owner ke notes" className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Medicine ki qisam<input name="medicine_type" maxLength={120} defaultValue={defaults?.medicine_type ?? ""} placeholder="Vet ke mutabiq" className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Dose<input name="dosage" maxLength={120} defaultValue={defaults?.dosage ?? ""} placeholder="Vet ke likhay mutabiq" className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Dene ka tareeqa<input name="route" maxLength={120} defaultValue={defaults?.route ?? ""} placeholder="Agar maloom ho" className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Treatment start<input name="treatment_start_date" type="date" defaultValue={defaults?.treatment_start_date ?? ""} className={field} disabled={disabled} /></label>
    <label className="text-sm font-semibold">Treatment end<input name="treatment_end_date" type="date" defaultValue={defaults?.treatment_end_date ?? ""} className={field} disabled={disabled} /></label>
  </fieldset>;
}
