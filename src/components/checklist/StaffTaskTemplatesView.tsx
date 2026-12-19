"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PauseIcon, PencilIcon, PlusIcon } from "../icons";
import { todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { useFarmAccess } from "@/lib/farm-access";
import {
  ALL_DAYS, STAFF_TASK_CATEGORIES, STAFF_TASK_QUERY_KEYS, WEEK_DAYS, categoryLabel, daysSummary, formatTime12,
  loadActiveWorkers, loadStaffTaskTemplates, saveStaffTaskTemplate, setStaffTaskTemplateActive, templatePreview, validateTemplate,
  type ActiveWorker, type StaffTaskTemplate, type StaffTaskTemplateInput,
} from "@/lib/staff-checklists";
import { TaskSheet, field, primaryButton, secondaryButton } from "./TaskSheet";

const blank = (today: string): StaffTaskTemplateInput => ({
  id: null, version: null, title: "", category: "doodh", staffId: "", dueTime: "06:00", daysOfWeek: ALL_DAYS,
  startDate: today, endDate: null, instructions: "", applyToToday: true,
});
const fromTemplate = (template: StaffTaskTemplate): StaffTaskTemplateInput => ({
  id: template.id, version: template.version, title: template.title, category: template.category, staffId: template.assigned_staff_id ?? "",
  dueTime: template.due_time.slice(0, 5), daysOfWeek: template.days_of_week, startDate: template.start_date, endDate: template.end_date,
  instructions: template.instructions ?? "", applyToToday: false,
});

export function StaffTaskTemplatesView() {
  const access = useFarmAccess();
  const isOwner = access.role === "admin";
  const today = todayPK();
  const params = useSearchParams();
  const client = useQueryClient();
  const [editing, setEditing] = useState<StaffTaskTemplateInput | null>(() => params.get("new") === "1" && isOwner ? blank(today) : null);
  const [problem, setProblem] = useState("");
  const [showPaused, setShowPaused] = useState(false);
  const templates = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.templates, queryFn: loadStaffTaskTemplates });
  const workers = useQuery({ queryKey: ["staff-tasks", "workers"], queryFn: loadActiveWorkers, staleTime: 60_000 });
  const toggle = useMutation({
    mutationFn: (input: { template: StaffTaskTemplate; active: boolean }) => setStaffTaskTemplateActive(input.template, input.active),
    onMutate: () => setProblem(""),
    onSuccess: () => client.invalidateQueries({ queryKey: STAFF_TASK_QUERY_KEYS.all }),
    onError: (error) => { setProblem(friendlyError(error)); void client.invalidateQueries({ queryKey: STAFF_TASK_QUERY_KEYS.templates }); },
  });
  const names = new Map((workers.data ?? []).map((worker) => [worker.id, worker.name]));
  const all = templates.data ?? [];
  const active = all.filter((template) => template.active);
  const paused = all.filter((template) => !template.active);

  return <div className="mt-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">Template = roz ka kaam. Har din apne din aur waqt par khud checklist mein aata hai.</p>
      {isOwner && <button type="button" onClick={() => setEditing(blank(today))} className={primaryButton}><PlusIcon width={18} height={18} />Naya template</button>}
    </div>
    {!isOwner && <p className="rounded-xl border border-line bg-ground p-3 text-sm">Templates sirf farm owner bana ya badal sakta hai.</p>}
    {problem && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{problem}</p>}
    {templates.isPending ? <p role="status" className="text-sm text-muted">Templates load ho rahe hain…</p>
      : templates.isError ? <p role="alert" className="text-sm text-udhaar">Templates nahi khule: {friendlyError(templates.error)} <button type="button" onClick={() => void templates.refetch()} className="underline">Dobara</button></p>
      : active.length === 0 && paused.length === 0 ? <div className="rounded-xl border border-dashed border-line p-5 text-center">
          <p className="font-semibold">Abhi koi template nahi.</p><p className="mt-1 text-sm text-muted">Misaal: &quot;Subah ka doodh nikalna&quot; · 5:00 AM · Roz · Ismail.</p></div>
      : <>
        <ul className="grid gap-2 lg:grid-cols-2">{active.map((template) => <TemplateCard key={template.id} template={template} worker={names.get(template.assigned_staff_id ?? "")} isOwner={isOwner}
          busy={toggle.isPending} onEdit={() => setEditing(fromTemplate(template))} onToggle={() => toggle.mutate({ template, active: false })} />)}</ul>
        {paused.length > 0 && <section>
          <button type="button" aria-expanded={showPaused} onClick={() => setShowPaused((value) => !value)} className="min-h-11 text-sm font-semibold text-berseem underline">Band templates ({paused.length})</button>
          {showPaused && <ul className="mt-2 grid gap-2 lg:grid-cols-2">{paused.map((template) => <TemplateCard key={template.id} template={template} worker={names.get(template.assigned_staff_id ?? "")} isOwner={isOwner}
            busy={toggle.isPending} onEdit={() => setEditing(fromTemplate(template))} onToggle={() => {
              if (!template.assigned_staff_id || !names.has(template.assigned_staff_id)) { setEditing({ ...fromTemplate(template), staffId: "" }); setProblem("Pehle active worker chunein, phir template chalu hoga."); return; }
              toggle.mutate({ template, active: true });
            }} />)}</ul>}
        </section>}
      </>}
    {editing && <TemplateForm initial={editing} today={today} workers={workers.data ?? []} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); void client.invalidateQueries({ queryKey: STAFF_TASK_QUERY_KEYS.all }); }} />}
  </div>;
}

function TemplateCard({ template, worker, isOwner, busy, onEdit, onToggle }: {
  template: StaffTaskTemplate; worker?: string; isOwner: boolean; busy: boolean; onEdit: () => void; onToggle: () => void;
}) {
  return <li className={`rounded-xl border border-line p-3 ${template.active ? "bg-white" : "bg-ground"}`}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="font-semibold">{template.title}</p>
        <p className="mt-0.5 text-sm text-muted">{formatTime12(template.due_time)} · {daysSummary(template.days_of_week)} · {categoryLabel(template.category)}</p>
        <p className="mt-0.5 text-sm">{worker ?? <span className="font-semibold text-udhaar">Worker nahi (band)</span>}</p>
        {template.end_date && <p className="mt-0.5 text-xs text-muted">{template.end_date} tak</p>}
      </div>
      {isOwner && <div className="flex shrink-0 gap-1">
        <button type="button" onClick={onEdit} aria-label={`${template.title} badlein`} className="flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-ground"><PencilIcon width={17} height={17} /></button>
        <button type="button" onClick={onToggle} disabled={busy} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm font-semibold hover:bg-ground disabled:opacity-60">
          {template.active ? <><PauseIcon width={15} height={15} className="mr-1 inline" />Band</> : "Chalu karein"}</button>
      </div>}
    </div>
  </li>;
}

function TemplateForm({ initial, today, workers, onClose, onSaved }: {
  initial: StaffTaskTemplateInput; today: string; workers: ActiveWorker[]; onClose: () => void; onSaved: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const errors = validateTemplate(value, today);
  const save = useMutation({ mutationFn: () => saveStaffTaskTemplate(value), onSuccess: onSaved });
  const set = <K extends keyof StaffTaskTemplateInput>(key: K, next: StaffTaskTemplateInput[K]) => setValue((current) => ({ ...current, [key]: next }));
  const toggleDay = (bit: number) => set("daysOfWeek", value.daysOfWeek ^ bit);
  const show = (key: keyof typeof errors) => touched && errors[key] ? <p id={`tpl-${key}-error`} className="mt-1 text-sm text-udhaar">{errors[key]}</p> : null;
  const describe = (key: keyof typeof errors) => touched && errors[key] ? { "aria-invalid": true, "aria-describedby": `tpl-${key}-error` } : {};
  const worker = workers.find((item) => item.id === value.staffId);
  const submit = () => { setTouched(true); if (Object.keys(errors).length === 0) save.mutate(); };

  return <TaskSheet wide title={value.id ? "Template badlein" : "Naya template"} sub={value.id ? "Tabdeeli aane wale dinon par lagegi; purana record nahi badlega." : undefined}
    busy={save.isPending} onClose={onClose}
    footer={<><button type="button" onClick={onClose} disabled={save.isPending} className={secondaryButton}>Wapas</button>
      <button type="button" onClick={submit} disabled={save.isPending} className={primaryButton}>{save.isPending ? "Save ho raha hai…" : "Save karein"}</button></>}>
    {save.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{friendlyError(save.error)}</p>}
    <div><label className="block text-sm font-semibold">Kaam ka naam
      <input value={value.title} maxLength={120} onChange={(event) => set("title", event.target.value)} placeholder="Misaal: Subah ka doodh nikalna" className={field + " mt-1"} {...describe("title")} /></label>{show("title")}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">Category
        <select value={value.category} onChange={(event) => set("category", event.target.value as StaffTaskTemplateInput["category"])} className={field + " mt-1"}>
          {STAFF_TASK_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <div><label className="block text-sm font-semibold">Waqt
        <input type="time" value={value.dueTime} onChange={(event) => set("dueTime", event.target.value)} className={field + " mt-1"} /></label>{show("dueTime")}</div>
    </div>
    <div><label className="block text-sm font-semibold">Worker
      <select value={value.staffId} onChange={(event) => set("staffId", event.target.value)} className={field + " mt-1"} {...describe("staffId")}>
        <option value="">Worker chunein</option>
        {workers.map((item) => <option key={item.id} value={item.id}>{item.name}{item.worker_no ? ` · ${item.worker_no}` : ""}</option>)}</select></label>{show("staffId")}</div>
    <fieldset>
      <legend className="text-sm font-semibold">Kin dinon</legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={value.daysOfWeek === ALL_DAYS} onClick={() => set("daysOfWeek", value.daysOfWeek === ALL_DAYS ? 0 : ALL_DAYS)}
          className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (value.daysOfWeek === ALL_DAYS ? "border-berseem bg-berseem text-white" : "border-line bg-white")}>Roz</button>
        {WEEK_DAYS.map((day) => { const on = (value.daysOfWeek & day.bit) !== 0;
          return <button key={day.bit} type="button" aria-pressed={on} aria-label={day.long} onClick={() => toggleDay(day.bit)}
            className={"min-h-11 min-w-11 rounded-xl border px-2 text-sm font-semibold " + (on ? "border-berseem bg-berseem-soft text-berseem-deep" : "border-line bg-white text-muted")}>{day.short}</button>; })}
      </div>{show("daysOfWeek")}
    </fieldset>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label className="block text-sm font-semibold">Shuru
        <input type="date" value={value.startDate} min={value.id ? undefined : today} onChange={(event) => set("startDate", event.target.value)} className={field + " mt-1"} /></label>{show("startDate")}</div>
      <div><label className="block text-sm font-semibold">Aakhir (ikhtiyari)
        <input type="date" value={value.endDate ?? ""} min={value.startDate} onChange={(event) => set("endDate", event.target.value || null)} className={field + " mt-1"} /></label>{show("endDate")}</div>
    </div>
    <div><label className="block text-sm font-semibold">Hidayat (ikhtiyari)
      <textarea value={value.instructions} rows={3} maxLength={500} onChange={(event) => set("instructions", event.target.value)} placeholder="Misaal: Thun dhone ke baad doodh nikalein" className={field + " mt-1 py-2"} />
      <span className="mt-1 block text-right text-xs text-muted">{value.instructions.length}/500</span></label>{show("instructions")}</div>
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={value.applyToToday} onChange={(event) => set("applyToToday", event.target.checked)} className="h-5 w-5 accent-[var(--color-berseem)]" />
      {value.id ? "Aaj ke baqi kaam par bhi lagayein" : "Aaj ki checklist mein bhi daalein"}</label>
    {value.title.trim() && worker && value.daysOfWeek > 0 && <p className="rounded-xl bg-berseem-soft p-3 text-sm text-berseem-deep">{templatePreview({ title: value.title, workerName: worker.name, dueTime: value.dueTime, daysOfWeek: value.daysOfWeek, startDate: value.startDate }, today)}</p>}
  </TaskSheet>;
}
