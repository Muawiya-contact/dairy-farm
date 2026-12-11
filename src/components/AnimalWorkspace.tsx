"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { animalStatuses, createHerdAnimal, emptyHerdFilters, loadHerdPage, pageSize, sexes, species, type HerdAnimal, type HerdFilters } from "@/lib/animal-workspace";
import { formatDay, todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { ANIMAL_PHOTO_ACCEPT, MAX_PHOTO_BYTES, MAX_PHOTO_SIZE_MB } from "@/lib/animal-photo-policy.mjs";
import { preflightAnimalPhoto, uploadProcessedAnimalPhoto } from "@/lib/animal-photo-upload";
import { refreshFarmViews } from "@/lib/query-refresh";

import { words, type Word, type Translate } from "@/lib/animal-workspace-copy";

const placeholderColors = ["#c7b599", "#cdbda0", "#cbb6a4", "#b6c3a7", "#a7b8b2"];
const field = "min-h-11 w-full min-w-0 rounded-lg border border-[#dfe5da] bg-[#f1f3ed] px-3 py-2";
const panel = "min-w-0 rounded-2xl border border-[#dfe5da] bg-white p-3.5";
const button = "min-h-11 min-w-11 rounded-xl bg-[#1e583b] px-4 font-semibold text-white disabled:opacity-50";
const outline = "min-h-11 min-w-11 rounded-xl border border-[#1e583b] px-4 font-semibold text-[#1e583b] disabled:opacity-50";
const percent = (count: number, total: number) => total ? (count / total * 100).toFixed(1) : "0.0";
const signed = (value: number) => (value > 0 ? "+" : "") + value.toLocaleString("en", { maximumFractionDigits: 2 });

function AnimalIllustration({ type, className = "" }: { type: "cow" | "buffalo"; className?: string }) {
  const buffalo = type === "buffalo";
  return <span aria-hidden="true" className={"relative block aspect-[5/4] w-full " + className}
    style={{ color: buffalo ? "#282828" : "#f7edd9" }}>
    <span className="absolute start-[9%] top-[42%] h-[36%] w-[69%] rounded-[40%] bg-current" />
    <span className="absolute start-[64%] top-[28%] h-[41%] w-[17%] rotate-12 rounded-full bg-current" />
    <span className="absolute start-[70%] top-[26%] h-[30%] w-[27%] rounded-[45%] bg-current" />
    <span className="absolute start-[90%] top-[38%] h-[13%] w-[11%] rounded-full" style={{ backgroundColor: buffalo ? "#4f4540" : "#d5aa91" }} />
    <span className={"absolute start-[68%] h-[16%] w-[25%] rounded-[50%] border-t-[3px] " + (buffalo ? "top-[18%] -rotate-12" : "top-[20%] rotate-12")} />
    <span className="absolute start-[84%] top-[34%] h-[4%] w-[4%] rounded-full" style={{ backgroundColor: buffalo ? "#fff" : "#5d4b3f" }} />
    {[15, 30, 54, 67].map((start) => <span key={start} className="absolute top-[68%] h-[23%] w-[7%] rounded-b-full bg-current" style={{ insetInlineStart: start + "%" }} />)}
    {!buffalo && <span className="absolute start-[24%] top-[49%] h-[15%] w-[23%] rotate-12 rounded-full bg-[#907b63]" />}
  </span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold">{label}{children}</label>;
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); close(); }} aria-labelledby="animal-dialog-title"
    className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(560px,calc(100%-2rem))] overflow-y-auto rounded-2xl bg-white p-5 text-[#1b2b22] backdrop:bg-black/50">
    <h2 id="animal-dialog-title" className="mb-4 text-2xl font-bold">{title}</h2>
    {children}
  </dialog>;
}

function Filters({ value, apply, close, t }: { value: HerdFilters; apply: (value: HerdFilters) => void; close: () => void; t: Translate }) {
  const [draft, setDraft] = useState(value);
  const change = (name: "min" | "max" | "status" | "species", next: string) => setDraft({ ...draft, [name]: next });
  return <Modal title={t("options")} close={close}>
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); apply(draft); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("min")}><input className={field} type="number" min="0" max={draft.max || 600} value={draft.min} onChange={(e) => change("min", e.target.value)} /></Field>
        <Field label={t("max")}><input className={field} type="number" min={draft.min || 0} max="600" value={draft.max} onChange={(e) => change("max", e.target.value)} /></Field>
        <Field label={t("status")}><select className={field} value={draft.status} onChange={(e) => change("status", e.target.value)}><option value="">{t("all")}</option>{animalStatuses.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></Field>
        <Field label={t("type")}><select className={field} value={draft.species} onChange={(e) => change("species", e.target.value)}><option value="">{t("all")}</option>{species.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></Field>
      </div>
      <div className="flex gap-4">{sexes.map((sex) => <label className="flex min-h-11 items-center gap-2" key={sex}><input type="checkbox" checked={draft.sexes.includes(sex)} onChange={(e) => setDraft({ ...draft, sexes: e.target.checked ? [...draft.sexes, sex] : draft.sexes.filter((item) => item !== sex) })} />{t(sex)}</label>)}</div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="min-h-11 rounded-xl bg-red-600 px-4 font-semibold text-white" onClick={close}>{t("close")}</button>
        <button type="button" className={outline} onClick={() => setDraft(emptyHerdFilters)}>{t("reset")}</button>
        <button className={button}>{t("apply")}</button>
      </div>
    </form>
  </Modal>;
}

function AddAnimal({ close, saved, t }: { close: () => void; saved: (tag: string) => void; t: Translate }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [tagError, setTagError] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [photoError, setPhotoError] = useState("");
  const created = useRef<{ id: string; tag: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    const timer = window.setTimeout(() => setPreview(url), 0);
    return () => { window.clearTimeout(timer); URL.revokeObjectURL(url); };
  }, [photo]);
  const dismiss = () => {
    if (pending.current) return;
    if (created.current) saved(created.current.tag);
    else close();
  };
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const data = new FormData(event.currentTarget);
    const tag = String(data.get("tag") ?? "").trim();
    if (!created.current && !tag) { setTagError(t("missing")); return; }
    if (photoError) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setTagError("");
    try {
      if (photo) {
        const issue = await preflightAnimalPhoto(photo);
        if (issue) { setPhotoError(t(issue === "SIZE" ? "photoTooLarge" : "photoUnsupported")); return; }
      }
      if (!created.current) created.current = { id: await createHerdAnimal(data), tag };
      if (photo) {
        const { cleanupWarning } = await uploadProcessedAnimalPhoto(created.current.id, photo);
        if (cleanupWarning) console.warn("Previous animal photo could not be removed.");
      }
      saved(created.current.tag);
    } catch (failure) {
      if ((failure as { code?: string }).code === "23505") setTagError(t("duplicate"));
      else if (failure instanceof Error && (failure.message === "SIZE" || failure.message === "FORMAT")) {
        setPhotoError(t(failure.message === "SIZE" ? "photoTooLarge" : "photoUnsupported"));
        if (created.current) setError(t("photoFailed"));
      } else setError(created.current ? t("photoFailed") : friendlyError(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <Modal title={t("add")} close={dismiss}>
    <form className="grid gap-4" onSubmit={submit}>
      <div className="flex flex-wrap items-start gap-3">
        <div aria-hidden="true" className="grid h-20 w-28 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#c7b599]">
          {photo && preview && !/\.hei[cf]$/i.test(photo.name) ? <div className="size-full bg-cover bg-center" style={{ backgroundImage: "url(" + JSON.stringify(preview) + ")" }} /> : <AnimalIllustration type="cow" className="max-w-[80px]" />}
        </div>
        <div className="min-w-0 flex-1">
          <Field label={t("photo")}><input ref={picker} className="min-h-11 w-full min-w-0 text-sm" disabled={busy} type="file" accept={ANIMAL_PHOTO_ACCEPT} onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            setPreview("");
            setPhoto(null);
            setPhotoError("");
            if (!file) return;
            if (file.size > MAX_PHOTO_BYTES) { setPhotoError(t("photoTooLarge")); return; }
            if (!file.size || !ANIMAL_PHOTO_ACCEPT.split(",").some((extension) => file.name.toLowerCase().endsWith(extension))) { setPhotoError(t("photoUnsupported")); return; }
            setPhoto(file);
          }} /></Field>
          <p className="text-xs text-[#63756a]">{t("photoTypes")} · {MAX_PHOTO_SIZE_MB} MB</p>
          {(photo || photoError) && <button type="button" disabled={busy} className="min-h-11 text-sm font-semibold underline" onClick={() => {
            if (picker.current) picker.current.value = "";
            setPhoto(null); setPreview(""); setPhotoError("");
          }}>{t("removePhoto")}</button>}
          {photoError && <p role="alert" className="text-sm text-red-700">{photoError}</p>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("tag") + " *"}><input className={field} name="tag" maxLength={60} aria-required="true" aria-invalid={Boolean(tagError)} aria-describedby={tagError ? "herd-tag-error" : undefined} onChange={() => setTagError("")} />{tagError && <span id="herd-tag-error" role="alert" className="text-red-700">{tagError}</span>}</Field>
        <Field label={t("gender") + " *"}><select className={field} name="sex" required defaultValue=""><option value="">{t("select")}</option>{sexes.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></Field>
        <Field label={t("type")}><select className={field} name="species">{species.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></Field>
        <Field label={t("status")}><select className={field} name="status">{animalStatuses.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></Field>
        <Field label={t("optionalWeight")}><input className={field} name="weight" type="number" min="20" max="1500" step="0.01" /></Field>
        <Field label={t("birth")}><input className={field} name="birth" type="date" max={todayPK()} /></Field>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} className="min-h-11 rounded-xl bg-red-600 px-4 font-semibold text-white" onClick={dismiss}>{t("close")}</button><button className={button} disabled={busy || Boolean(photoError)}>{t(busy ? (photo ? "uploading" : "saving") : "save")}</button></div>
    </form>
  </Modal>;
}

function Trend({ animal, title, large = false }: { animal: HerdAnimal; title: string; large?: boolean }) {
  const weights = (animal.history ?? []).toReversed().map((row) => row.weight_kg);
  if (weights.length < 2) return <span>—</span>;
  const min = Math.min(...weights);
  const range = Math.max(...weights) - min;
  const points = weights.map((weight, i) => [2 + i * 96 / (weights.length - 1), range ? 32 - (weight - min) / range * 30 : 17].join(",")).join(" ");
  return <svg role="img" aria-label={title} viewBox="0 0 100 34" className={large ? "mx-auto h-40 max-w-full text-[#1e583b]" : "h-7 w-20 max-w-full text-[#1e583b]"}><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" /></svg>;
}

function WeightEntry({ t, saved }: { t: Translate; saved: () => void }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [weight, setWeight] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const normalizedSearch = search.trim();
  const query = useQuery({ queryKey: ["animal-workspace", "picker", normalizedSearch], queryFn: async () => {
    const result = await loadHerdPage(normalizedSearch, "tag", "", emptyHerdFilters, 1, false);
    if (!normalizedSearch || result.rows.some((item) => item.tag.toLowerCase().includes(normalizedSearch.toLowerCase()))) return result;
    const pages = Math.ceil(result.herdSize / pageSize);
    for (let page = 1; page <= pages; page += 1) {
      const fallback = await loadHerdPage("", "tag", "", emptyHerdFilters, page, false);
      const rows = fallback.rows.filter((item) => item.tag.toLowerCase().includes(normalizedSearch.toLowerCase()));
      if (rows.length) return { ...fallback, rows, total: rows.length };
    }
    return { ...result, rows: [], total: 0 };
  } });
  const options = query.data?.rows ?? [];
  const animal = options.find((entry) => entry.id === selected) ?? options[0];
  const last = animal?.history?.[0];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!animal || pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const { error } = await getSupabase().from("animal_weight_records").insert({
        animal_id: animal.id, weight_date: String(data.get("date")), weight_kg: Number(weight),
        notes: String(data.get("note") ?? "").trim() || null,
      });
      if (error) throw error;
      setWeight("");
      form.reset();
      saved();
    } catch (failure) { setError(friendlyError(failure)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <form className={panel + " grid max-w-[560px] gap-4 p-5"} onSubmit={submit}>
    <Field label={t("search")}><input type="search" className={field} value={search} onChange={(event) => { setSearch(event.target.value); setSelected(""); }} /></Field>
    <Field label={t("animal")}><select className={field} value={animal?.id ?? ""} onChange={(e) => setSelected(e.target.value)} required>
      {!animal && <option value="">{t(query.isPending ? "loading" : "empty")}</option>}
      {options.map((item) => <option key={item.id} value={item.id}>{item.tag}{item.name ? " – " + item.name : ""}</option>)}
    </select></Field>
    <Field label={t("date")}><input className={field} name="date" type="date" max={todayPK()} defaultValue={todayPK()} required /></Field>
    <Field label={t("weight") + " (kg)"}><input className={field} type="number" min="0.01" max="9999.99" step="0.01" value={weight} onChange={(e) => setWeight(e.target.value)} required /></Field>
    {last && <p className="text-sm text-[#63756a]">{t("last")}: <strong>{last.weight_kg} kg</strong> ({formatDay(last.weight_date)}){weight && Number(weight) > 0 && <> · {t("change")}: <strong>{signed(Number(weight) - last.weight_kg)} kg</strong></>}</p>}
    <Field label={t("note")}><textarea className={field} name="note" rows={2} maxLength={500} /></Field>
    {(error || query.error) && <p role="alert" className="text-red-700">{error || friendlyError(query.error)}</p>}
    <button className={button + " justify-self-start"} disabled={busy || !animal}>{t(busy ? "saving" : "saveWeight")}</button>
  </form>;
}

export default function AnimalWorkspace({ view = "list" }: { view?: "list" | "dashboard" | "addWeight" }) {
  const qc = useQueryClient();
  const [urdu, setUrdu] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("tag");
  const [tab, setTab] = useState("");
  const [filters, setFilters] = useState(emptyHerdFilters);
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<"filter" | "add" | null>(null);
  const [history, setHistory] = useState<HerdAnimal | null>(null);
  const [toast, setToast] = useState<Word | null>(null);
  const t: Translate = (key) => words[key][urdu ? 1 : 0];
  useEffect(() => {
    const timer = window.setTimeout(() => setUrdu(localStorage.getItem("animal-language") === "ur"), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const query = useQuery({
    queryKey: ["animal-workspace", view, search, sort, tab, filters, page],
    queryFn: () => loadHerdPage(search, sort, tab, filters, page, view === "dashboard"),
    placeholderData: keepPreviousData,
    enabled: view !== "addWeight",
  });
  const saved = (message: Word) => {
    setToast(message);
    setModal(null);
    void Promise.allSettled([
      qc.invalidateQueries({ queryKey: ["animal-workspace"] }),
      refreshFarmViews(qc, "animal"),
    ]);
  };
  const data = query.data;
  const pages = Math.ceil((data?.total ?? 0) / pageSize);
  const activeFilters = [filters.min, filters.max, filters.status, filters.species, ...filters.sexes].filter(Boolean).length;
  const pageLinks = [...new Set([1, page - 1, page, page + 1, pages])].filter((item) => item >= 1 && item <= pages).sort((a, b) => a - b);
  const pagination = pages > 1 && <nav aria-label={t("pages")} className="flex flex-wrap gap-2">
    <button className={outline} disabled={page <= 1 || query.isPlaceholderData} onClick={() => setPage(page - 1)}>{t("previous")}</button>
    {pageLinks.map((item) => <button key={item} className={item === page ? button : outline} aria-current={item === page ? "page" : undefined} disabled={query.isPlaceholderData} onClick={() => setPage(item)}>{item}</button>)}
    <button className={outline} disabled={page >= pages || query.isPlaceholderData} onClick={() => setPage(page + 1)}>{t("next")}</button>
  </nav>;
  return <section lang={urdu ? "ur" : "en"} dir={urdu ? "rtl" : "ltr"} className="min-h-[calc(100dvh-5rem)] min-w-0 bg-[#f1f3ed] px-4 py-4 text-[#1b2b22] sm:px-7">
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-3xl font-extrabold">{t(view)}</h1>
      <div className="flex overflow-hidden rounded-full border border-[#dfe5da] bg-white">
        {[false, true].map((value) => <button key={String(value)} type="button" aria-pressed={urdu === value} className={"min-h-11 px-4 text-sm font-semibold " + (urdu === value ? "bg-[#1e583b] text-white" : "")} onClick={() => { setUrdu(value); localStorage.setItem("animal-language", value ? "ur" : "en"); window.dispatchEvent(new Event("animal-language")); }}>{value ? "اردو" : "English"}</button>)}
      </div>
    </header>
    {view === "addWeight" && <WeightEntry t={t} saved={() => saved("weightSaved")} />}
    {view !== "addWeight" && query.error && <div className={panel} role="alert">{friendlyError(query.error)} <button className={outline} onClick={() => void query.refetch()}>{t("retry")}</button></div>}
    {view !== "addWeight" && query.isPending && <p role="status">{t("loading")}</p>}
    {view === "list" && <div className="grid min-w-0 items-start gap-4 min-[1000px]:grid-cols-[minmax(0,2.55fr)_minmax(190px,1fr)]">
      <div className="grid min-w-0 gap-2.5">
        <div className={panel + " grid grid-cols-2 items-center gap-2.5 min-[1250px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto_auto]"}>
          <input className={field + " col-span-2 sm:col-span-1"} type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          <select className={field + " col-span-2 sm:col-span-1"} aria-label={t("sort")} value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>{(["tag", "age", "weight"] as const).map((key) => <option value={key} key={key}>{t("sort")}: {t(key === "tag" ? "shortTag" : key)}</option>)}</select>
          <button className={outline} onClick={() => setModal("filter")}>{t("filter")}{activeFilters ? " (" + activeFilters + ")" : ""}</button>
          <button className={button} onClick={() => setModal("add")}>{t("add")}</button>
        </div>
        {data && <>
          <div className={panel + " flex flex-wrap gap-2"}>{(["", ...animalStatuses] as const).map((item) => <button key={item} aria-pressed={tab === item} className={"min-h-11 rounded-full border border-[#dfe5da] px-3 text-sm font-semibold " + (tab === item ? "bg-[#1b2b22] text-white" : "")} onClick={() => { setTab(item); setPage(1); }}>{t(item || "all")} <strong>{item ? data.statuses[item] ?? 0 : data.herdSize}</strong></button>)}</div>
          <div className="grid gap-2.5 min-[1000px]:grid-cols-2" aria-busy={query.isFetching}>
            {data.rows.map((animal, index) => {
              const path = animal.photo_thumb_path ?? animal.photo_path;
              const url = path ? data.photoUrls.get(path) : undefined;
              return <article key={animal.id} className="flex min-h-[122px] min-w-0 overflow-hidden rounded-2xl border border-[#dfe5da] bg-white">
                <div className="grid w-[29%] max-w-28 shrink-0 place-items-center overflow-hidden" style={{ backgroundColor: placeholderColors[index % placeholderColors.length] }}>
                  {url ? <div aria-hidden="true" className="size-full bg-cover bg-center" style={{ backgroundImage: "url(" + JSON.stringify(url) + ")" }} /> : <AnimalIllustration type={animal.species} />}
                </div>
                <div className="min-w-0 p-2.5 text-sm">
                  <strong dir="auto" className="inline-block max-w-full break-all rounded-lg border-2 border-[#1e583b] px-2 text-base">{animal.tag}</strong>
                  <p>{t("weight")}: {animal.weight?.toFixed(2) ?? "--"} kg</p>
                  <p>{t("age")}: {animal.age_months === null ? "—" : <bdi>{urdu ? `${Math.floor(animal.age_months / 12)} سال ${animal.age_months % 12} ماہ` : `${Math.floor(animal.age_months / 12)}Y ${animal.age_months % 12}M`}</bdi>}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs"><span className="rounded-full bg-[#e9ece5] px-2 py-1">{t(animal.sex)}</span><span className="rounded-full bg-[#dce8d7] px-2 py-1 text-[#1e583b]">{t(animal.status)}</span></div>
                </div>
              </article>;
            })}
          </div>
          {!data.rows.length && <p className={panel}>{t("empty")}</p>}
          {pagination}
        </>}
      </div>
      {data && <aside className="grid gap-2.5 min-[1000px]:sticky min-[1000px]:top-3">
        <section className={panel}><h2 className="mb-2 text-lg font-bold">{t("byType")}</h2>{[...species].reverse().map((item) => {
          const count = data.types[item] ?? 0;
          return <div className="mb-2 last:mb-0" key={item}><div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold"><span className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-full bg-[#dce8d7]"><AnimalIllustration type={item} className="max-w-6" /></span>{t(item)}</span><bdi>{count} ({percent(count, data.herdSize)}%)</bdi></div><div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[#dfe5da]"><div className="h-full rounded-full bg-[#1e583b]" style={{ width: percent(count, data.herdSize) + "%" }} /></div></div>;
        })}</section>
        <section className={panel}><h2 className="mb-2 text-lg font-bold">{t("byStatus")}</h2><div className="grid grid-cols-2 gap-2">{animalStatuses.map((item) => {
          const count = data.statuses[item] ?? 0;
          return <div key={item} className="rounded-xl bg-[#f1f3ed] px-2 py-1.5 text-center text-sm"><p className="font-semibold">{t(item)}</p><strong className="block text-xl text-[#1e583b]">{count}</strong><span className="text-xs text-[#63756a]">{percent(count, data.herdSize)}%</span></div>;
        })}</div></section>
      </aside>}
    </div>}
    {view === "dashboard" && data && <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{([
        ["animals", data.total, ""], ["average", data.average === null ? "—" : Math.round(data.average), "kg"],
        ["gained", signed(data.gained), "kg"], ["lost", data.lost, ""],
      ] as const).map(([label, value, unit]) => <div key={label} className={panel + (label === "lost" ? " border-s-4 border-s-orange-700" : "")}><p className="text-sm text-[#63756a]">{t(label)}</p><strong className="text-2xl">{value}</strong> {unit}</div>)}</div>
      <section className={panel}><h2 className="mb-3 text-lg font-bold">{t("allAnimals")}</h2>
        {!data.rows.length && <p>{t("empty")}</p>}
        {data.rows.length > 0 && <div role="table">
          <div role="row" className="hidden grid-cols-[repeat(7,minmax(0,1fr))] gap-2 border-b border-[#dfe5da] p-2 text-sm font-bold lg:grid">{(["tag", "animal", "type", "date", "weight", "change", "trend"] as const).map((item) => <span key={item} role="columnheader">{t(item)}</span>)}</div>
          {data.rows.map((animal) => <div key={animal.id} role="row" className="grid grid-cols-2 items-center gap-2 border-b border-[#dfe5da] p-2 text-sm last:border-0 lg:grid-cols-[repeat(7,minmax(0,1fr))]">
            <span role="cell"><button className="min-h-11 break-all font-bold text-[#1e583b] underline" onClick={() => setHistory(animal)}>{animal.tag}</button></span>
            <span role="cell" className="break-words">{animal.name || "—"}</span><span role="cell">{t(animal.species)}</span><span role="cell">{animal.history?.[0] ? formatDay(animal.history[0].weight_date) : "—"}</span>
            <span role="cell">{animal.weight} kg</span><span role="cell" className={animal.change != null && animal.change < 0 ? "font-semibold text-orange-800" : "font-semibold text-[#1e583b]"}>{animal.change === null ? "—" : signed(animal.change) + " kg"}</span><span role="cell"><Trend animal={animal} title={t("trend")} /></span>
          </div>)}
        </div>}
      </section>{pagination}
    </div>}
    {modal === "filter" && <Filters value={filters} apply={(next) => { setFilters(next); setPage(1); setModal(null); }} close={() => setModal(null)} t={t} />}
    {modal === "add" && <AddAnimal close={() => setModal(null)} saved={(tag) => { setSearch(tag); setTab(""); setFilters(emptyHerdFilters); setPage(1); saved("saved"); }} t={t} />}
    {history && <Modal title={t("history") + " · " + history.tag} close={() => setHistory(null)}><Trend animal={history} title={t("trend")} large /><ul className="my-3 divide-y divide-[#dfe5da]">{history.history?.map((row) => <li key={row.id} className="flex justify-between p-2"><time dateTime={row.weight_date}>{formatDay(row.weight_date)}</time><strong>{row.weight_kg} kg</strong></li>)}</ul><button className={outline} onClick={() => setHistory(null)}>{t("close")}</button></Modal>}
    {toast && <p role="status" className="fixed bottom-20 end-4 z-40 rounded-xl bg-[#1e583b] px-4 py-3 font-semibold text-white lg:bottom-4">{t(toast)}</p>}
  </section>;
}
