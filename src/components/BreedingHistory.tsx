"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Body, PageHeader, Panel } from "./ui";
import {
  BabyIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, DownloadIcon,
  PlusIcon, SearchIcon, WhatsappIcon,
} from "./icons";
import { getSupabase } from "@/lib/supabase";
import { getSettings } from "@/lib/settings";
import { buildPdf } from "@/lib/export-data";
import { formatDay } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";

type Summary = {
  animal_id: string; tag: string; name: string | null; species: string; breed: string | null;
  current_lactation: number; total_cycles: number; total_calves: number; female_calves: number;
  male_calves: number; last_calving: string | null; last_lactation: number | null; current_service_date: string | null;
  last_semen: string | null; last_method: string | null; current_status: string;
};
type ListResult = { rows: Summary[]; total: number; page: number; page_size: number };
type Calf = { sex: string; tag: string | null; status: string };
type Cycle = {
  animal_id: string; record_id: string; cycle_no: number; source: "past" | "recorded";
  service_date: string | null; dry_off_date: string | null; semen_detail: string | null;
  method: string | null; calving_date: string; calf_count: number; female_count: number; male_count: number;
  calves: Calf[]; notes: string | null;
};
type FullHistory = { animal: Summary; cycles: Cycle[] };
type AnimalChoice = { id: string; tag: string; name: string | null; species: string; breed: string | null; category: string; lactation_no: number; birth_date: string | null; arrival_date: string | null };

const PAGE_SIZE = 4;
const inputClass = "min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-[15px] outline-none focus:border-berseem focus:ring-2 focus:ring-berseem/15";
const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-paper px-4 font-bold text-berseem hover:bg-ground disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 font-bold text-white hover:bg-berseem-deep disabled:cursor-not-allowed disabled:opacity-50";

function ordinal(value: number | null | undefined) {
  if (!value || value < 1) return "—";
  const mod100 = value % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[value % 10] ?? "th";
  return `${value}${suffix}`;
}
function parseOrdinal(value: string) {
  const match = value.trim().match(/^(\d+)(?:st|nd|rd|th)?$/i);
  return match ? Number(match[1]) : Number.NaN;
}
function dateText(value: string | null | undefined) { return value ? formatDay(value) : "—"; }
function speciesText(value: string) { return value === "buffalo" ? "Buffalo" : "Cow"; }
function statusText(value: string) {
  return ({ open: "Open / Khali", ai_done: "AI Done / Intezar", pregnant: "Pregnant / Gabhan", dry: "Dry / Khushk", fresh: "Fresh / Doodh Wale" } as Record<string, string>)[value] ?? value;
}
function calfStatus(value: string) { return ({ on_farm: "Farm par", sold: "Sold", dead: "Dead" } as Record<string, string>)[value] ?? value; }
function userError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (raw.includes("BREEDING_PAST_CYCLE_CONFLICT")) return "This cycle number is already in the history. Choose a different number.";
  if (raw.includes("BREEDING_PAST_RECORD_OUTSIDE_FARM_DATES")) return "Calving date cannot be before the animal's birth or arrival date.";
  if (raw.includes("BREEDING_PAST_ANIMAL_INVALID")) return "Choose a female animal that is not a calf.";
  if (raw.includes("BREEDING_PAST_RECORD_INVALID")) return "Check the required fields and dates, then try again.";
  return friendlyError(error);
}
async function fetchList(filters: { search: string; year: number | null; species: string; sort: string; page: number }) {
  const { data, error } = await getSupabase().rpc("breeding_history_list", {
    p_search: filters.search, p_year: filters.year, p_species: filters.species,
    p_sort: filters.sort, p_page: filters.page, p_page_size: PAGE_SIZE,
  });
  if (error) throw error;
  return data as unknown as ListResult;
}
async function fetchAnimalChoices() {
  const { data, error } = await getSupabase().from("animals")
    .select("id,tag,name,species,breed,category,lactation_no,birth_date,arrival_date")
    .eq("sex", "female").neq("category", "calf").order("tag");
  if (error) throw error;
  return data as AnimalChoice[];
}
async function fetchFullHistory(animalId: string) {
  const { data, error } = await getSupabase().rpc("breeding_full_history", { p_animal_id: animalId });
  if (error) throw error;
  return data as unknown as FullHistory | null;
}

function AnimalAvatar({ animal }: { animal: Summary }) {
  const letter = animal.species === "buffalo" ? "B" : "C";
  return <span aria-hidden="true" className={`grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold text-white ${letter === "C" ? "bg-berseem" : "bg-[#393939]"}`}>{letter}</span>;
}

function AddPastRecordDrawer({ animals, animalsLoading, animalsError, onRetryAnimals, onClose, onSaved }: {
  animals: AnimalChoice[]; animalsLoading: boolean; animalsError: string | null;
  onRetryAnimals: () => void; onClose: () => void; onSaved: () => void;
}) {
  const [animalId, setAnimalId] = useState("");
  const [cycle, setCycle] = useState("");
  const [serviceDate, setServiceDate] = useState("");
  const [dryOffDate, setDryOffDate] = useState("");
  const [semen, setSemen] = useState("");
  const [calvingDate, setCalvingDate] = useState("");
  const [sex, setSex] = useState<"female" | "male">("female");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("on_farm");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLElement>(null);
  const mutationPendingRef = useRef(false);
  const todayQuery = useQuery({ queryKey: ["farm-day"], queryFn: async () => {
    const { data, error: todayError } = await getSupabase().rpc("farm_today");
    if (todayError) throw todayError;
    if (!data) throw new Error("Farm date is unavailable.");
    return data;
  } });
  const selectedAnimal = animals.find((animal) => animal.id === animalId);
  const mutation = useMutation({ mutationFn: async () => {
    if (!animalId || !cycle || !calvingDate) throw new Error("BREEDING_PAST_RECORD_INVALID");
    const cycleNo = parseOrdinal(cycle);
    if (!Number.isInteger(cycleNo) || cycleNo < 1 || cycleNo > 1000) throw new Error("BREEDING_PAST_RECORD_INVALID");
    if (!todayQuery.data) throw new Error("Farm date could not be loaded. Retry before saving.");
    if (calvingDate > todayQuery.data) throw new Error("Calving date cannot be in the future.");
    if (serviceDate && serviceDate > calvingDate) throw new Error("AI / breeding date must be on or before calving date.");
    if (dryOffDate && dryOffDate > calvingDate) throw new Error("Dry-off date must be on or before calving date.");
    if (serviceDate && dryOffDate && serviceDate > dryOffDate) throw new Error("Dry-off date must be on or after the AI / breeding date.");
    if (selectedAnimal?.arrival_date && calvingDate < selectedAnimal.arrival_date) throw new Error("Calving date cannot be before the animal arrived at the farm.");
    const { error: saveError } = await getSupabase().rpc("add_breeding_past_record", {
      p_animal_id: animalId, p_lactation_no: cycleNo, p_service_date: serviceDate || null,
      p_dry_off_date: dryOffDate || null, p_semen_detail: semen.trim() || null,
      p_calving_date: calvingDate, p_calf_sex: sex, p_calf_tag: tag.trim() || null,
      p_calf_status: status, p_notes: notes.trim() || null,
    });
    if (saveError) throw saveError;
  }, onMutate: () => { mutationPendingRef.current = true; }, onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: ["breeding-history"] });
    onSaved();
  }, onSettled: () => { mutationPendingRef.current = false; } });
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLElement>("button, input, select, textarea")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !mutationPendingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    mutation.mutate(undefined, { onError: (reason) => setError(userError(reason)) });
  };
  return <div className="fixed inset-0 z-[80] flex justify-end bg-ink/45" onMouseDown={(event) => { if (event.target === event.currentTarget && !mutation.isPending) onClose(); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="past-record-heading" className="flex h-full w-full flex-col bg-paper shadow-2xl sm:w-[clamp(420px,36vw,920px)]">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-5 sm:px-8"><div><h2 id="past-record-heading" className="font-display text-2xl font-bold sm:text-3xl">Add Past Record / Purana Record</h2><p className="mt-2 text-muted">Sirf record save hoga. Koi alert ya reminder nahi banega.</p></div><button type="button" aria-label="Close" disabled={mutation.isPending} onClick={onClose} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line disabled:opacity-50"><CloseIcon /></button></header>
      {animalsLoading && animals.length === 0 ? <div role="status" className="grid flex-1 place-items-center p-8 text-center text-muted">Loading eligible female animals…</div> : animalsError && animals.length === 0 ? <div className="grid flex-1 place-items-center p-8 text-center"><div><p role="alert" className="text-red-800">{animalsError}</p><button type="button" onClick={onRetryAnimals} className={`${secondaryButton} mt-3`}>Retry</button></div></div> : animals.length === 0 ? <div className="grid flex-1 place-items-center p-8 text-center text-muted">No eligible female animals are available.</div> : <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="grid flex-1 content-start grid-cols-1 gap-5 overflow-y-auto px-5 py-6 sm:grid-cols-2 sm:px-8">
          {animalsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 sm:col-span-2">{animalsError} <button type="button" onClick={onRetryAnimals} className="font-bold underline">Retry</button></p>}
          {todayQuery.error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 sm:col-span-2">Farm date could not be loaded. Retry before saving a past record. <button type="button" onClick={() => void todayQuery.refetch()} className="font-bold underline">Retry</button></p>}
          <label className="block text-[15px] font-semibold">Animal *<select required value={animalId} onChange={(event) => { const id = event.target.value; setAnimalId(id); const choice = animals.find((animal) => animal.id === id); setCycle(ordinal(choice?.lactation_no || 1)); }} className={`${inputClass} mt-2`}><option value="">Animal chunein</option>{animals.map((animal) => <option key={animal.id} value={animal.id}>Tag #{animal.tag}{animal.name ? ` · ${animal.name}` : ""} · {speciesText(animal.species)}{animal.breed ? ` - ${animal.breed}` : ""}</option>)}</select></label>
          <label className="block text-[15px] font-semibold">Lactation / Cycle No.<input required type="text" inputMode="text" autoComplete="off" maxLength={6} value={cycle} onChange={(event) => setCycle(event.target.value)} placeholder="1st" className={`${inputClass} mt-2`} /></label>
          <label className="block text-[15px] font-semibold">AI / Breeding Date (optional)<input type="date" max={todayQuery.data ?? undefined} value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} className={`${inputClass} mt-2`} /></label>
          <label className="block text-[15px] font-semibold">Dry-Off Date (optional)<input type="date" max={todayQuery.data ?? undefined} value={dryOffDate} onChange={(event) => setDryOffDate(event.target.value)} className={`${inputClass} mt-2`} /></label>
          <label className="block text-[15px] font-semibold sm:col-span-2">Bull / Semen Detail<input maxLength={160} value={semen} onChange={(event) => setSemen(event.target.value)} placeholder="Bull ya semen ki tafseel" className={`${inputClass} mt-2`} /></label>
          <label className="block text-[15px] font-semibold sm:col-span-2">Calving / Paidaish Date *<input required type="date" max={todayQuery.data ?? undefined} value={calvingDate} onChange={(event) => setCalvingDate(event.target.value)} className={`${inputClass} mt-2`} /></label>
          <fieldset className="sm:col-span-2"><legend className="mb-2 text-[15px] font-semibold">Calf Gender</legend><div className="flex flex-wrap gap-2"><button type="button" aria-pressed={sex === "female"} onClick={() => setSex("female")} className={`min-h-11 rounded-full border px-4 font-semibold ${sex === "female" ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}>Female (Bachri/Katri)</button><button type="button" aria-pressed={sex === "male"} onClick={() => setSex("male")} className={`min-h-11 rounded-full border px-4 font-semibold ${sex === "male" ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}>Male (Bachra/Katra)</button></div></fieldset>
          <label className="block text-[15px] font-semibold">Calf Tag No.<input maxLength={60} value={tag} onChange={(event) => setTag(event.target.value)} placeholder="#231" className={`${inputClass} mt-2`} /></label>
          <label className="block text-[15px] font-semibold">Calf Status<select required value={status} onChange={(event) => setStatus(event.target.value)} className={`${inputClass} mt-2`}><option value="on_farm">Farm par</option><option value="sold">Sold</option><option value="dead">Dead</option></select></label>
          <label className="block text-[15px] font-semibold sm:col-span-2">Notes / Remarks<textarea maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Misal: Normal delivery, 3,200 L total doodh" rows={3} className={`${inputClass} mt-2 h-auto py-3`} /></label>
          {error && <p role="alert" className="sm:col-span-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
        </div>
        <footer className="flex flex-wrap justify-end gap-3 border-t border-line px-5 py-4 sm:px-8"><button type="button" disabled={mutation.isPending} onClick={onClose} className={secondaryButton}>Cancel</button><button type="submit" disabled={mutation.isPending || todayQuery.isPending || !todayQuery.data || Boolean(todayQuery.error)} className={primaryButton}><BabyIcon width={19} />{mutation.isPending ? "Saving…" : "Save Past Record"}</button></footer>
      </form>}
    </section>
  </div>;
}

function ShareMenu({ onWhatsApp, onPdf }: { onWhatsApp: () => void; onPdf: () => void }) {
  const [open, setOpen] = useState(false);
  return <div className="relative"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={primaryButton}>WhatsApp / PDF</button>{open && <div className="absolute right-0 z-20 mt-2 grid min-w-52 gap-1 rounded-xl border border-line bg-paper p-2 shadow-xl"><button type="button" onClick={() => { setOpen(false); onWhatsApp(); }} className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-left font-semibold hover:bg-ground"><WhatsappIcon width={18} height={18} />WhatsApp</button><button type="button" onClick={() => { setOpen(false); onPdf(); }} className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-left font-semibold hover:bg-ground"><DownloadIcon width={18} />PDF</button></div>}</div>;
}

export default function BreedingHistory() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const animalId = searchParams.get("animal");
  const [search, setSearch] = useState("");
  const [year, setYear] = useState("");
  const [species, setSpecies] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState("");
  const queryClient = useQueryClient();
  const filters = { search, year: year ? Number(year) : null, species, sort, page };
  const listQuery = useQuery({ queryKey: ["breeding-history", filters], queryFn: () => fetchList(filters), enabled: !animalId, staleTime: 30_000 });
  const animalsQuery = useQuery({ queryKey: ["breeding-history-animal-options"], queryFn: fetchAnimalChoices, enabled: drawer, staleTime: 60_000 });
  const fullQuery = useQuery({ queryKey: ["breeding-full-history", animalId], queryFn: () => fetchFullHistory(animalId!), enabled: Boolean(animalId), staleTime: 30_000 });
  const yearsQuery = useQuery({ queryKey: ["breeding-history-years"], queryFn: async () => {
    const { data, error } = await getSupabase().rpc("breeding_history_years");
    if (error) throw error;
    return data;
  }, enabled: !animalId, staleTime: 60_000 });
  const years = yearsQuery.data ?? [];
  const rows = listQuery.data?.rows ?? [];
  const total = listQuery.data?.total ?? 0;
  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selected = fullQuery.data;
  const backToList = () => router.push("/breeding/history/");
  const shareWhatsApp = (animal: Summary, cycles: Cycle[]) => {
    const text = `${animal.tag ? `Tag #${animal.tag}` : "Animal"} · ${speciesText(animal.species)}${animal.breed ? ` - ${animal.breed}` : ""}\n${statusText(animal.current_status)} · ${animal.total_cycles} pregnancies · ${animal.total_calves} calves (${animal.female_calves} female, ${animal.male_calves} male)\n${cycles.length ? `Last calving: ${dateText(cycles[0].calving_date)}` : `Last calving: ${dateText(animal.last_calving)}`}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };
  const downloadHistory = async (animal: Summary, cycles: Cycle[]) => {
    try {
      const settings = await getSettings().catch(() => null);
      const rows = cycles.map((cycle) => ({
        cycle: ordinal(cycle.cycle_no),
        breeding: [dateText(cycle.service_date), cycle.semen_detail].filter((part) => part && part !== "—").join(" · ") || "—",
        dry_off: dateText(cycle.dry_off_date),
        calving: dateText(cycle.calving_date),
        calves: cycle.calves.map((calf) => `${calf.sex === "female" ? "Female" : calf.sex === "male" ? "Male" : calf.sex}${calf.tag ? ` #${calf.tag}` : ""} (${calfStatus(calf.status)})`).join("; ") || "—",
        notes: cycle.notes || "—",
      }));
      const bytes = await buildPdf(`Breeding History - Tag ${animal.tag}`, ["cycle", "breeding", "dry_off", "calving", "calves", "notes"], rows, settings?.farm_name || "Dairy Farm");
      const blob = new Blob([bytes], { type: "application/pdf" });
      const { downloadBlob } = await import("@/lib/export-data");
      downloadBlob(`breeding-history-${animal.tag.replace(/[^a-z0-9_-]/gi, "-")}.pdf`, blob);
      setToast("PDF ready."); window.setTimeout(() => setToast(""), 3500);
    } catch (error) { setToast(userError(error)); window.setTimeout(() => setToast(""), 5000); }
  };
  const setFilters = (update: () => void) => { update(); setPage(1); };
  const heading = animalId ? "Full Breeding History" : "Past Breeding History / Purana Record";
  const subtitle = animalId ? `${selected?.animal.tag ? `Tag #${selected.animal.tag}` : "Animal"} ki mukammal pregnancy aur calving history` : "Farm ke tamam janwaron ke pichle pregnancy aur calving cycles";
  const currentStatus = selected?.animal.current_status ?? "";
  const currentStatusShort = currentStatus.startsWith("Pregnant") ? "Pregnant" : currentStatus.startsWith("AI Done") ? "AI Done" : currentStatus.startsWith("Dry") ? "Dry" : currentStatus.startsWith("Fresh") ? "Fresh" : "Open";
  const currentStatusSummary = selected?.animal.current_service_date && ["Pregnant", "AI Done", "Dry"].includes(currentStatusShort)
    ? `${currentStatusShort} (AI ${dateText(selected.animal.current_service_date)})`
    : currentStatusShort;

  if (animalId) return <>
    <PageHeader title={heading} sub={subtitle} action={<button type="button" onClick={backToList} className={secondaryButton}>‹ Back</button>} />
    <Body className="pb-8">
      {fullQuery.isPending ? <Panel><div className="grid min-h-52 place-items-center text-muted">Loading full history…</div></Panel> : fullQuery.error ? <Panel><div className="grid min-h-52 place-items-center text-center"><p role="alert" className="text-red-800">{userError(fullQuery.error)}</p><button type="button" onClick={() => void fullQuery.refetch()} className={`${secondaryButton} mt-3`}>Retry</button></div></Panel> : !selected ? <Panel><div className="grid min-h-52 place-items-center text-muted">No breeding history was found for this animal.</div></Panel> : <>
        <Panel className="mb-4 flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6"><div className="flex min-w-0 items-center gap-4"><AnimalAvatar animal={selected.animal} /><div className="min-w-0"><h2 className="truncate font-display text-2xl font-bold">Tag #{selected.animal.tag} · {speciesText(selected.animal.species)}{selected.animal.breed ? ` ${selected.animal.breed}` : ""}</h2><p className="mt-1 text-muted">Abhi: {currentStatusSummary} · {selected.animal.total_cycles} Pregnancies · {selected.animal.female_calves} Female, {selected.animal.male_calves} Male</p></div></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void downloadHistory(selected.animal, selected.cycles)} className={secondaryButton}><DownloadIcon width={18} />Download PDF</button><button type="button" onClick={() => shareWhatsApp(selected.animal, selected.cycles)} className={primaryButton}><WhatsappIcon width={18} height={18} />Share on WhatsApp</button></div></Panel>
        {selected.cycles.length === 0 ? <Panel><div className="grid min-h-48 place-items-center text-muted">No completed cycle records.</div></Panel> : <div className="space-y-4">{[...selected.cycles].sort((a,b) => b.calving_date.localeCompare(a.calving_date) || b.cycle_no-a.cycle_no).map((cycle) => <Panel key={`${cycle.source}-${cycle.record_id}`}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-bold">Lactation {cycle.cycle_no}</h2><span className="rounded-full bg-berseem-soft px-3 py-1 text-sm font-bold text-berseem-deep">Poora</span></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"><div><p className="text-muted">AI / Breeding</p><strong className="block">{dateText(cycle.service_date)}</strong>{cycle.semen_detail && <span className="text-muted">{cycle.semen_detail}</span>}</div><div><p className="text-muted">Dry-Off</p><strong>{dateText(cycle.dry_off_date)}</strong></div><div><p className="text-muted">Calving</p><strong>{dateText(cycle.calving_date)}</strong></div><div><p className="text-muted">Calf</p>{cycle.calves.length ? cycle.calves.map((calf, index) => <strong className="block" key={`${calf.tag}-${index}`}>{calf.sex === "female" ? "Female" : calf.sex === "male" ? "Male" : calf.sex}{calf.tag ? ` #${calf.tag}` : ""} ({calfStatus(calf.status)})</strong>) : <strong>—</strong>}</div><div><p className="text-muted">Notes</p><strong className="break-words">{cycle.notes || "—"}</strong></div></div></Panel>)}</div>}
      </>}
    </Body>{toast && <div role="status" className="fixed bottom-5 right-5 z-[90] rounded-xl bg-ink px-4 py-3 text-white shadow-xl">{toast}</div>}
  </>;

  return <>
    <PageHeader title={heading} sub={"Farm ke tamam janwaron ke pichle pregnancy aur calving cycles"} action={<button type="button" onClick={() => setDrawer(true)} className={primaryButton}><PlusIcon width={18} />Add Past Record</button>} />
    <Body className="pb-8">
      <Panel className="overflow-hidden p-0">
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-[1.35fr_.75fr_1.05fr_1.1fr] sm:p-5">
          <label className="relative block"><span className="sr-only">Search tag or breed</span><SearchIcon width={19} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={search} onChange={(event) => setFilters(() => setSearch(event.target.value))} placeholder="Search Tag # or Breed..." className={`${inputClass} pl-10`} /></label>
          <label><span className="sr-only">Year</span><select value={year} onChange={(event) => setFilters(() => setYear(event.target.value))} className={inputClass}><option value="">Year: All Years</option>{years.map((item) => <option key={item} value={item}>Year: {item}</option>)}</select></label>
          <label><span className="sr-only">Species</span><select value={species} onChange={(event) => setFilters(() => setSpecies(event.target.value))} className={inputClass}><option value="">Species: All (Cow / Buffalo)</option><option value="cow">Species: Cow</option><option value="buffalo">Species: Buffalo</option></select></label>
          <label><span className="sr-only">Sort</span><select value={sort} onChange={(event) => setFilters(() => setSort(event.target.value))} className={inputClass}><option value="recent">Sort: Last Calving (Newest)</option><option value="oldest">Sort: Last Calving (Oldest)</option><option value="tag">Sort: Tag</option></select></label>
        </div>
        {yearsQuery.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-sm text-red-800 sm:px-5">Year filter options could not be loaded. <button type="button" onClick={() => void yearsQuery.refetch()} className="font-bold underline">Retry</button></div>}
        <div className="hidden overflow-x-auto xl:block">
          <div className="grid min-w-[1120px] grid-cols-[1.1fr_1.05fr_.9fr_1fr_1.4fr] gap-4 bg-ground/70 px-5 py-3 text-sm font-bold uppercase text-muted"><span>Animal / Janwar</span><span>Total Cycles / Bachay</span><span>Last Calving</span><span>Last Bull / Semen</span><span>Actions</span></div>
          {listQuery.isPending ? <div className="grid min-h-48 place-items-center text-muted">Loading breeding history…</div> : listQuery.error ? <div className="grid min-h-48 place-items-center p-4"><div className="text-center"><p role="alert" className="text-red-800">{userError(listQuery.error)}</p><button type="button" onClick={() => void listQuery.refetch()} className={`${secondaryButton} mt-3`}>Retry</button></div></div> : rows.length === 0 ? <div className="grid min-h-52 place-items-center p-6 text-center"><div><p className="font-display text-lg font-bold">No past breeding history yet.</p><p className="mt-1 text-muted">Completed calvings and saved past records will appear here.</p></div></div> : rows.map((animal) => <div key={animal.animal_id} className="grid min-w-[1120px] grid-cols-[1.1fr_1.05fr_.9fr_1fr_1.4fr] items-center gap-4 border-t border-line px-5 py-4">
            <div className="flex min-w-0 items-center gap-3"><AnimalAvatar animal={animal} /><div className="min-w-0"><strong className="block truncate text-lg">Tag #{animal.tag}{animal.name ? ` · ${animal.name}` : ""}</strong><span className="block text-muted">{speciesText(animal.species)}{animal.breed ? ` - ${animal.breed}` : ""}</span></div></div>
            <div><strong className="block text-lg">{animal.total_cycles} {animal.total_cycles === 1 ? "Pregnancy" : "Pregnancies"}</strong><span className="text-muted">{animal.female_calves} Female, {animal.male_calves} Male</span></div>
            <div><strong className="block text-lg">{dateText(animal.last_calving)}</strong><span className="text-muted">Lactation: {ordinal(animal.last_lactation)}</span></div>
            <div className="min-w-0"><strong className="block truncate text-lg">{animal.last_semen || "—"}</strong><span className="text-muted">{animal.last_method === "natural" ? "Natural Service" : animal.last_method === "ai" ? "AI" : ""}</span></div>
            <div className="flex items-center gap-2"><button type="button" onClick={() => router.push(`/breeding/history/?animal=${encodeURIComponent(animal.animal_id)}`)} className={`${secondaryButton} whitespace-nowrap`}>View Full History</button><ShareMenu onWhatsApp={() => shareWhatsApp(animal, [])} onPdf={() => void fetchFullHistory(animal.animal_id).then((history) => history && downloadHistory(history.animal, history.cycles)).catch((reason) => setToast(userError(reason)))} /></div>
          </div>)}
        </div>
        <div className="divide-y divide-line xl:hidden">
          {listQuery.isPending ? <div className="grid min-h-48 place-items-center text-muted">Loading breeding history…</div> : listQuery.error ? <div className="p-5 text-center"><p role="alert" className="text-red-800">{userError(listQuery.error)}</p><button type="button" onClick={() => void listQuery.refetch()} className={`${secondaryButton} mt-3`}>Retry</button></div> : rows.length === 0 ? <div className="p-8 text-center text-muted">No past breeding history yet.</div> : rows.map((animal) => <article key={animal.animal_id} className="space-y-4 p-4 sm:p-5">
            <div className="flex min-w-0 items-center gap-3"><AnimalAvatar animal={animal} /><div className="min-w-0"><strong className="block truncate text-lg">Tag #{animal.tag}{animal.name ? ` · ${animal.name}` : ""}</strong><span className="text-muted">{speciesText(animal.species)}{animal.breed ? ` - ${animal.breed}` : ""}</span></div></div>
            <div className="grid grid-cols-2 gap-3"><div><p className="text-xs font-bold uppercase text-muted">Total Cycles / Bachay</p><strong>{animal.total_cycles} {animal.total_cycles === 1 ? "Pregnancy" : "Pregnancies"}</strong><p className="text-muted">{animal.female_calves} Female, {animal.male_calves} Male</p></div><div><p className="text-xs font-bold uppercase text-muted">Last Calving</p><strong>{dateText(animal.last_calving)}</strong><p className="text-muted">Lactation: {ordinal(animal.last_lactation)}</p></div><div className="col-span-2"><p className="text-xs font-bold uppercase text-muted">Last Bull / Semen</p><strong>{animal.last_semen || "—"}</strong>{animal.last_method && <span className="ml-2 text-muted">{animal.last_method === "natural" ? "Natural Service" : "AI"}</span>}</div></div>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => router.push(`/breeding/history/?animal=${encodeURIComponent(animal.animal_id)}`)} className={`${secondaryButton} flex-1`}>View Full History</button><ShareMenu onWhatsApp={() => shareWhatsApp(animal, [])} onPdf={() => void fetchFullHistory(animal.animal_id).then((history) => history && downloadHistory(history.animal, history.cycles)).catch((reason) => setToast(userError(reason)))} /></div>
          </article>)}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-5"><p className="text-muted">Showing {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total} animals</p><div className="flex gap-2"><button type="button" disabled={page <= 1 || listQuery.isFetching} onClick={() => setPage((value) => Math.max(value - 1, 1))} className={secondaryButton}><ChevronLeftIcon width={17} />Previous</button><button type="button" disabled={page >= maxPage || listQuery.isFetching} onClick={() => setPage((value) => Math.min(value + 1, maxPage))} className={secondaryButton}>Next<ChevronRightIcon width={17} /></button></div></footer>
      </Panel>
    </Body>
    {drawer && <AddPastRecordDrawer animals={animalsQuery.data ?? []} animalsLoading={animalsQuery.isPending} animalsError={animalsQuery.error ? userError(animalsQuery.error) : null} onRetryAnimals={() => void animalsQuery.refetch()} onClose={() => setDrawer(false)} onSaved={() => { setDrawer(false); setPage(1); void queryClient.invalidateQueries({ queryKey: ["breeding-history"] }); }} />}
    {toast && <div role="status" className="fixed bottom-5 right-5 z-[90] rounded-xl bg-ink px-4 py-3 text-white shadow-xl">{toast}</div>}
  </>;
}
