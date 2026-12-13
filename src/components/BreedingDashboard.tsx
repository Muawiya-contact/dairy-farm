"use client";

import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BabyIcon,
  ChevronDownIcon,
  CowIcon,
  HeartIcon,
  HistoryIcon,
  InfoIcon,
  MoreVerticalIcon,
  PlusIcon,
  SearchIcon,
} from "./icons";
import { Body, PageHeader, Panel } from "./ui";
import { useLanguage } from "./LanguageProvider";
import { formatDay } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { signedAnimalPhotoUrl } from "@/lib/animal-photos";
import { t } from "@/lib/i18n";
import SetExistingBreedingStatusDrawer from "./SetExistingBreedingStatusDrawer";
import BreedingActionDrawer from "./BreedingActionDrawer";
import {
  BREEDING_PHASES,
  breedingDaysLabel,
  breedingDueLabel,
  breedingDueTone,
  loadBreedingDashboard,
  type BreedingDashboardRow,
  type BreedingMethod,
  type BreedingPhase,
  type BreedingSort,
  type BreedingSpecies,
} from "@/lib/breeding-dashboard";

const PAGE_SIZE = 8;
const TABLE_GRID =
  "grid grid-cols-[minmax(10rem,1.25fr)_minmax(7.5rem,.8fr)_minmax(8rem,.82fr)_minmax(9.5rem,1fr)_minmax(7.5rem,.7fr)_minmax(8.75rem,auto)] items-center gap-3";
const phaseStyle: Record<Exclude<BreedingPhase, "all">, string> = {
  open: "bg-amber-100 text-amber-900",
  ai_done: "bg-blue-100 text-blue-900",
  pregnant: "bg-emerald-100 text-emerald-900",
  dry: "bg-orange-100 text-orange-900",
  fresh: "bg-violet-100 text-violet-900",
};
const avatarStyle: Record<Exclude<BreedingPhase, "all">, string> = {
  open: "bg-amber-100 text-amber-700",
  ai_done: "bg-blue-100 text-blue-700",
  pregnant: "bg-rose-100 text-rose-700",
  dry: "bg-orange-100 text-orange-800",
  fresh: "bg-violet-100 text-violet-700",
};
const dueStyle = {
  late: "bg-red-100 text-red-800",
  soon: "bg-amber-100 text-amber-900",
  later: "bg-emerald-100 text-emerald-900",
};
const dotStyle: Record<BreedingPhase, string> = {
  all: "bg-ink",
  open: "bg-amber-500",
  ai_done: "bg-blue-600",
  pregnant: "bg-emerald-700",
  dry: "bg-orange-700",
  fresh: "bg-violet-600",
};

function copy(locale: "english" | "roman-urdu") {
  const key = (name: string) => t(locale, `breeding.${name}`);
  return {
    title: key("title"),
    subtitle: key("subtitle"),
    setStatus: key("setStatus"),
    add: key("add"),
    statusTip: key("statusTip"),
    all: key("all"),
    open: key("open"),
    ai_done: key("aiDone"),
    pregnant: key("pregnant"),
    dry: key("dry"),
    fresh: key("fresh"),
    search: key("search"),
    animal: key("animal"),
    method: key("method"),
    sort: key("sort"),
    count: key("count"),
    clear: key("clear"),
    allAnimals: key("allAnimals"),
    cow: key("cow"),
    buffalo: key("buffalo"),
    allMethods: key("allMethods"),
    ai: key("ai"),
    natural: key("natural"),
    urgent: key("urgent"),
    nextSoon: key("nextSoon"),
    byTag: key("byTag"),
    tableAnimal: key("tableAnimal"),
    phase: key("phase"),
    last: key("last"),
    next: key("next"),
    days: key("days"),
    totalHerd: key("totalHerd"),
    active: key("active"),
    late: key("late"),
    due: key("due"),
    calvingOverdue: key("calvingOverdue"),
    recordCalving: key("recordCalving"),
    ultrasound: key("ultrasound"),
    newBreeding: key("newEntry"),
    empty: key("empty"),
    emptyAction: key("clear"),
    retry: key("retry"),
    showing: key("showing"),
    filters: key("filters"),
    menu: key("menu"),
  };
}

function dashboardErrorReason(
  error: unknown,
  locale: "english" | "roman-urdu",
) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/breeding_dashboard|PGRST202|function.*does not exist/i.test(raw))
    return locale === "roman-urdu"
      ? "Server par Breeding Dashboard abhi tayyar nahi hai."
      : "The Breeding Dashboard is not ready on the server.";
  if (/fetch|network|failed to fetch|timed? out/i.test(raw))
    return locale === "roman-urdu"
      ? "Server se jawab nahi aaya."
      : "The server did not respond.";
  return friendlyError(error);
}

function localizedEvent(
  event: string,
  locale: "english" | "roman-urdu",
  text: ReturnType<typeof copy>,
) {
  if (locale === "english") return event;
  return (
    (
      {
        "Calving overdue": text.calvingOverdue,
        "Ultrasound / PD check": "Ultrasound",
        Checkup: "Checkup",
        "Dry-off check": "Khushk ka check",
        "Expected calving": "Bachha due tha",
        "AI ready": "AI ka waqt",
      } as Record<string, string>
    )[event] ?? event
  );
}

function localizedDetail(detail: string, locale: "english" | "roman-urdu") {
  if (locale === "english") return detail;
  if (detail === "Calved") return "Bachha diya";
  if (detail === "No breeding record") return "Breeding record nahi";
  return detail.replace("Previous AI", "Pichli AI");
}

function AnimalAvatar({
  row,
  label,
}: {
  row: BreedingDashboardRow;
  label: string;
}) {
  const photo = useQuery({
    queryKey: ["breeding-animal-photo", row.animal_id, row.photo_path],
    queryFn: () => signedAnimalPhotoUrl(row.photo_path!),
    enabled: Boolean(row.photo_path),
    staleTime: 50 * 60 * 1000,
    retry: false,
  });
  if (photo.data)
    return (
      <span className="relative size-11 shrink-0 overflow-hidden rounded-xl">
        <Image
          src={photo.data}
          alt={`${row.tag} ${label}`}
          fill
          unoptimized
          sizes="44px"
          className="object-cover"
        />
      </span>
    );
  return (
    <span
      aria-label={label}
      className={`grid size-11 shrink-0 place-items-center rounded-xl ${avatarStyle[row.phase]}`}
    >
      <CowIcon width={23} />
    </span>
  );
}

function StatusTab({
  phase,
  count,
  active,
  onClick,
  label,
}: {
  phase: BreedingPhase;
  count: number | null;
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem ${active ? "bg-paper text-ink shadow-sm" : "text-muted hover:bg-paper/70"}`}
    >
      <span
        aria-hidden="true"
        className={`size-2.5 rounded-full ${dotStyle[phase]}`}
      />
      {label}
      <span className="tabular-nums text-muted">{count ?? "—"}</span>
    </button>
  );
}

function CompactMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  active,
  clear,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  active: boolean;
  clear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const current =
    options.find((option) => option.value === value) ?? options[0];
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((shown) => !shown)}
        className={`inline-flex min-h-11 items-center gap-2 rounded-xl border bg-paper px-3 text-sm font-bold ${active ? "border-berseem text-berseem" : "border-line text-ink"}`}
      >
        <span className="max-w-40 truncate">
          {active ? `${label}: ${current.label}` : label}
        </span>
        {active ? (
          <span
            onClick={(event) => {
              event.stopPropagation();
              clear();
            }}
            aria-label={`${label} clear`}
            className="grid size-5 place-items-center rounded-full text-lg leading-none hover:bg-berseem-soft"
          >
            ×
          </span>
        ) : (
          <ChevronDownIcon width={16} />
        )}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute left-0 z-30 mt-2 min-w-56 overflow-hidden rounded-2xl border border-line bg-paper p-2 shadow-xl"
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={value === option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className={`flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-left font-semibold ${value === option.value ? "bg-berseem-soft text-berseem" : "hover:bg-ground"}`}
            >
              <span>{option.label}</span>
              {option.count !== undefined && (
                <span className="tabular-nums text-muted">{option.count}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  tone = "neutral",
  onClick,
}: {
  label: string;
  value: number | null;
  tone?: "neutral" | "late" | "due" | "active";
  onClick?: () => void;
}) {
  const styles = {
    neutral: "border-line",
    active: "border-line",
    late: "border-red-200 bg-red-50/50 text-red-800",
    due: "border-amber-200 bg-amber-50/50 text-amber-800",
  };
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className={`min-h-[102px] rounded-2xl border bg-paper p-4 text-left shadow-sm disabled:cursor-default ${styles[tone]}`}
    >
      <p className="text-sm font-semibold text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold tabular-nums">
        {value ?? "—"}
      </p>
      {onClick && <span className="mt-1 block text-sm font-bold">→</span>}
    </button>
  );
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-[102px] rounded-2xl bg-line/50" />
        ))}
      </div>
      <div className="h-12 rounded-2xl bg-line/50" />
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="h-16 rounded-xl bg-paper" />
      ))}
    </div>
  );
}

export default function BreedingDashboard() {
  const { locale } = useLanguage();
  const text = copy(locale);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const read = (key: string) => searchParams.get(key) ?? "";
  const [search, setSearch] = useState(() => read("q"));
  const [phase, setPhase] = useState<BreedingPhase>(() =>
    BREEDING_PHASES.includes(read("status") as BreedingPhase)
      ? (read("status") as BreedingPhase)
      : "all",
  );
  const [species, setSpecies] = useState<BreedingSpecies>(() =>
    read("type") === "cow" || read("type") === "buffalo"
      ? (read("type") as BreedingSpecies)
      : "",
  );
  const [method, setMethod] = useState<BreedingMethod>(() =>
    read("method") === "ai" || read("method") === "natural"
      ? (read("method") as BreedingMethod)
      : "",
  );
  const [sort, setSort] = useState<BreedingSort>(() =>
    read("sort") === "next" || read("sort") === "tag"
      ? (read("sort") as BreedingSort)
      : "urgent",
  );
  const [page, setPage] = useState(() =>
    Math.max(1, Number(read("page")) || 1),
  );
  const searchSyncedToUrl = useRef(search);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [existingStatusOpen, setExistingStatusOpen] = useState(false);
  const [actionDrawer, setActionDrawer] = useState<{ row: BreedingDashboardRow; action: "ultrasound" | "checkup" | "dry_off" | "calving" } | null>(null);
  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);
  const setUrl = (
    next: Partial<{
      q: string;
      status: BreedingPhase;
      type: BreedingSpecies;
      method: BreedingMethod;
      sort: BreedingSort;
      page: number;
    }>,
    replace = false,
  ) => {
    const values = {
      q: search,
      status: phase,
      type: species,
      method,
      sort,
      page,
      ...next,
    };
    if (next.q !== undefined) setSearch(next.q);
    if (next.status !== undefined) setPhase(next.status);
    if (next.type !== undefined) setSpecies(next.type);
    if (next.method !== undefined) setMethod(next.method);
    if (next.sort !== undefined) setSort(next.sort);
    if (next.page !== undefined) setPage(next.page);
    const params = new URLSearchParams();
    if (values.q.trim()) params.set("q", values.q.trim());
    if (values.status !== "all") params.set("status", values.status);
    if (values.type) params.set("type", values.type);
    if (values.method) params.set("method", values.method);
    if (values.sort !== "urgent") params.set("sort", values.sort);
    if (values.page > 1) params.set("page", String(values.page));
    const href = `${pathname}${params.size ? `?${params}` : ""}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };
  useEffect(() => {
    if (searchSyncedToUrl.current === search) return;
    searchSyncedToUrl.current = search;
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const value = search.trim();
      const current = params.get("q") ?? "";
      if (current === value && !params.has("page")) return;
      if (value) params.set("q", value);
      else params.delete("q");
      params.delete("page");
      const href = `${pathname}${params.size ? `?${params.toString()}` : ""}`;
      router.replace(href, { scroll: false });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [pathname, router, search]);
  const query = useQuery({
    queryKey: [
      "breeding-dashboard",
      search,
      phase,
      species,
      method,
      sort,
      page,
    ],
    queryFn: () =>
      loadBreedingDashboard({
        search,
        phase,
        species,
        method,
        sort,
        page,
        pageSize: PAGE_SIZE,
      }),
    staleTime: 15_000,
  });
  const data = query.data;
  const rows = data?.rows ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const labels: Record<BreedingPhase, string> = {
    all: text.all,
    open: text.open,
    ai_done: text.ai_done,
    pregnant: text.pregnant,
    dry: text.dry,
    fresh: text.fresh,
  };
  const speciesOptions = [
    {
      value: "" as BreedingSpecies,
      label: text.allAnimals,
      count: data?.total_herd,
    },
    { value: "cow" as BreedingSpecies, label: text.cow },
    { value: "buffalo" as BreedingSpecies, label: text.buffalo },
  ];
  const methodOptions = [
    { value: "" as BreedingMethod, label: text.allMethods },
    { value: "ai" as BreedingMethod, label: text.ai },
    { value: "natural" as BreedingMethod, label: text.natural },
  ];
  const sortOptions = [
    { value: "urgent" as BreedingSort, label: text.urgent },
    { value: "next" as BreedingSort, label: text.nextSoon },
    { value: "tag" as BreedingSort, label: text.byTag },
  ];
  const filtersActive =
    phase !== "all" ||
    Boolean(species || method || search || sort !== "urgent");
  const clear = () =>
    setUrl({
      q: "",
      status: "all",
      type: "",
      method: "",
      sort: "urgent",
      page: 1,
    });
  const rowOpen = (row: BreedingDashboardRow) =>
    router.push(`/janwar/?id=${row.animal_id}`);

  return (
    <>
      <Body className="pt-5 lg:pt-7">
        <nav
          aria-label="Breadcrumb"
          className="text-sm font-semibold text-muted"
        >
          Home <span aria-hidden="true">›</span> Breeding{" "}
          <span aria-hidden="true">›</span>{" "}
          <strong className="text-ink">Dashboard</strong>
        </nav>
      </Body>
      <PageHeader
        title={text.title}
        sub={text.subtitle}
        action={
          <div className="flex w-full flex-wrap gap-2 xl:w-auto xl:justify-end">
            <button
              type="button"
              title={text.statusTip}
              onClick={() => setExistingStatusOpen(true)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-berseem bg-paper px-4 text-sm font-bold text-berseem"
            >
              <HistoryIcon width={18} />
              {text.setStatus}
              <InfoIcon width={17} />
            </button>
            <button
              type="button"
              onClick={() => router.push("/breeding/new/")}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 text-sm font-bold text-white"
            >
              <PlusIcon width={18} />
              {text.add}
            </button>
          </div>
        }
      />
      <Body className="space-y-4 pb-8">
        {query.isLoading ? (
          <DashboardSkeleton />
        ) : (
          <>
            <section
              aria-label="Breeding summary"
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
            >
              <Kpi label={text.totalHerd} value={data?.total_herd ?? null} />
              <Kpi
                label={text.active}
                value={data?.breeding_active ?? null}
                tone="active"
              />
              <Kpi
                label={text.late}
                value={data?.late_count ?? null}
                tone="late"
                onClick={() => setUrl({ sort: "urgent", page: 1 })}
              />
              <Kpi
                label={text.due}
                value={data?.due_this_week ?? null}
                tone="due"
              />
            </section>
            <section
              aria-label="Breeding status filters"
              className="flex max-w-full gap-1 overflow-x-auto rounded-2xl bg-ground p-1.5 [scrollbar-width:thin]"
            >
              {BREEDING_PHASES.map((value) => (
                <StatusTab
                  key={value}
                  phase={value}
                  count={data?.counts[value] ?? 0}
                  active={phase === value}
                  onClick={() => setUrl({ status: value, page: 1 })}
                  label={labels[value]}
                />
              ))}
            </section>
          </>
        )}
        {query.isError && (
          <Panel>
            <p role="alert" className="text-udhaar">
              {dashboardErrorReason(query.error, locale)}
            </p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="mt-3 min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem"
            >
              {text.retry}
            </button>
          </Panel>
        )}
        {!query.isLoading && !query.isError && (
          <section
            className="overflow-hidden rounded-2xl border border-line bg-paper shadow-sm"
            aria-label={text.title}
          >
            <div className="border-b border-line p-4">
              <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
                <label className="relative block min-w-0 flex-1 xl:max-w-[300px]">
                  <span className="sr-only">{text.search}</span>
                  <SearchIcon
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                    width={19}
                  />
                  <input
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                    placeholder={text.search}
                    maxLength={80}
                    className="min-h-11 w-full rounded-xl border border-line bg-paper py-2 pl-10 pr-12 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setUrl({ q: "", page: 1 });
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-lg text-muted"
                      aria-label="Clear search"
                    >
                      ×
                    </button>
                  )}
                </label>
                <div className="hidden items-center gap-2 md:flex">
                  <CompactMenu
                    label={text.animal}
                    value={species}
                    options={speciesOptions}
                    active={Boolean(species)}
                    clear={() => setUrl({ type: "", page: 1 })}
                    onChange={(value) => setUrl({ type: value, page: 1 })}
                  />
                  <CompactMenu
                    label={text.method}
                    value={method}
                    options={methodOptions}
                    active={Boolean(method)}
                    clear={() => setUrl({ method: "", page: 1 })}
                    onChange={(value) => setUrl({ method: value, page: 1 })}
                  />
                  <CompactMenu
                    label={text.sort}
                    value={sort}
                    options={sortOptions}
                    active={sort !== "urgent"}
                    clear={() => setUrl({ sort: "urgent", page: 1 })}
                    onChange={(value) => setUrl({ sort: value, page: 1 })}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 font-bold md:hidden"
                >
                  <ChevronDownIcon width={17} />
                  {text.filters}
                  {filtersActive ? " (1)" : ""}
                </button>
                <div className="ml-auto flex items-center gap-3 whitespace-nowrap text-sm">
                  <strong className="tabular-nums text-ink">
                    {data?.total ?? 0}
                  </strong>
                  <span className="text-muted">{text.count}</span>
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={clear}
                      className="font-bold text-udhaar"
                    >
                      × {text.clear}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto [scrollbar-width:thin]">
              <div className="min-w-[56rem]">
                <div
                  className={`${TABLE_GRID} border-b border-line bg-ground px-5 py-3 text-xs font-bold uppercase tracking-wide text-muted`}
                >
                  <span>{text.tableAnimal}</span>
                  <span>{text.phase}</span>
                  <span>{text.last}</span>
                  <span>{text.next}</span>
                  <span>{text.days}</span>
                  <span className="sr-only">{text.menu}</span>
                </div>
                {rows.map((row) => {
                  const tone = breedingDueTone(row.days_left);
                  const action = row.calving_overdue
                    ? "calving"
                    : row.phase === "ai_done"
                      ? "ultrasound"
                      : row.phase === "open"
                        ? "new"
                        : null;
                  const menuActions: { action: "ultrasound" | "checkup" | "dry_off" | "calving"; label: string }[] = [];
                  if (row.phase === "ai_done" && action !== "ultrasound") menuActions.push({ action: "ultrasound", label: "Record Ultrasound" });
                  if (row.phase === "pregnant" && row.next_event === "Checkup") menuActions.push({ action: "checkup", label: "Record Checkup" });
                  if (row.phase === "pregnant" && row.next_event === "Dry-off check") menuActions.push({ action: "dry_off", label: "Mark Dry-off" });
                  if ((row.phase === "pregnant" || row.phase === "dry") && action !== "calving") menuActions.push({ action: "calving", label: text.recordCalving });
                  return (
                    <article
                      key={row.animal_id}
                      role="link"
                      tabIndex={0}
                      onClick={() => rowOpen(row)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          rowOpen(row);
                        }
                      }}
                      className={`${TABLE_GRID} cursor-pointer border-b border-line px-5 py-3 transition hover:bg-berseem-soft/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-berseem last:border-0`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <AnimalAvatar
                          row={row}
                          label={
                            row.species === "cow" ? text.cow : text.buffalo
                          }
                        />
                        <div className="min-w-0">
                          <p className="truncate font-display text-lg font-bold text-ink">
                            {row.tag}
                            {row.name ? ` · ${row.name}` : ""}
                          </p>
                          <p className="truncate text-sm text-muted">
                            {row.species === "cow" ? text.cow : text.buffalo} ·{" "}
                            {row.breed || "—"}
                          </p>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span
                          className={`inline-flex max-w-full truncate rounded-full px-2.5 py-1 text-xs font-bold ${row.calving_overdue ? "bg-red-700 text-white" : phaseStyle[row.phase]}`}
                        >
                          {row.calving_overdue
                            ? text.calvingOverdue
                            : labels[row.phase]}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold tabular-nums">
                          {row.last_event_date
                            ? formatDay(row.last_event_date)
                            : "—"}
                        </p>
                        <p className="truncate text-sm text-muted">
                          {localizedDetail(row.last_detail, locale)}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">
                          {row.calving_overdue
                            ? text.calvingOverdue
                            : localizedEvent(row.next_event, locale, text)}
                        </p>
                        <p className="flex flex-wrap items-center gap-1 text-sm text-muted">
                          <span className="tabular-nums">
                            {formatDay(row.next_date)}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${dueStyle[tone]}`}
                          >
                            {breedingDueLabel(row.days_left, locale)}
                          </span>
                        </p>
                      </div>
                      <p className="min-w-0 text-sm font-medium tabular-nums">
                        {breedingDaysLabel(row, locale)}
                      </p>
                      <div className="relative flex min-h-11 items-center justify-end gap-2">
                        {action ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              if (action === "new") router.push(`/breeding/new/?animal=${encodeURIComponent(row.animal_id)}`);
                              else setActionDrawer({ row, action });
                            }}
                            className={`inline-flex min-h-10 whitespace-nowrap items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold text-white ${row.calving_overdue ? "bg-udhaar" : "bg-berseem"}`}
                          >
                            {action === "calving" ? (
                              <BabyIcon width={17} />
                            ) : (
                              <HeartIcon width={17} />
                            )}
                            {action === "calving" ? text.recordCalving : action === "new" ? text.newBreeding : text.ultrasound}
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenRowMenu((current) => current === row.animal_id ? null : row.animal_id);
                          }}
                          aria-label={`${row.tag} ${text.menu}`}
                          className="grid min-h-11 min-w-11 place-items-center rounded-xl text-muted hover:bg-ground"
                        >
                          <MoreVerticalIcon width={19} />
                        </button>
                        {openRowMenu === row.animal_id && menuActions.length > 0 && <div className="absolute right-2 top-12 z-20 min-w-48 rounded-xl border border-line bg-paper p-1.5 shadow-xl" role="menu" aria-label={`${row.tag} actions`} onClick={(event) => event.stopPropagation()}>
                          {menuActions.map((item) => <button key={item.action} type="button" role="menuitem" onClick={() => { setOpenRowMenu(null); setActionDrawer({ row, action: item.action }); }} className="min-h-10 w-full rounded-lg px-3 text-left text-sm font-semibold hover:bg-ground">{item.label}</button>)}
                        </div>}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
            {rows.length === 0 && (
              <div className="grid min-h-52 place-items-center p-8 text-center">
                <div>
                  <CowIcon className="mx-auto text-muted" />
                  <p className="mt-3 font-semibold">{text.empty}</p>
                  <button
                    type="button"
                    onClick={clear}
                    className="mt-3 min-h-11 rounded-xl bg-berseem px-4 font-bold text-white"
                  >
                    {text.emptyAction}
                  </button>
                </div>
              </div>
            )}
            {(data?.total ?? 0) > 0 && (
              <footer className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-muted">
                <span>
                  {(page - 1) * PAGE_SIZE + 1}–
                  {Math.min(page * PAGE_SIZE, data?.total ?? 0)} {text.showing}{" "}
                  {data?.total ?? 0}
                </span>
                <nav aria-label="Pages" className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setUrl({ page: page - 1 })}
                    className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-line font-bold disabled:opacity-50"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setUrl({ page: page + 1 })}
                    className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-line font-bold disabled:opacity-50"
                  >
                    ›
                  </button>
                </nav>
              </footer>
            )}
          </section>
        )}
      </Body>
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={text.filters}
          className="fixed inset-0 z-50 flex items-end bg-ink/30 p-3 md:hidden"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="w-full rounded-2xl bg-paper p-4 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">{text.filters}</h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="min-h-11 min-w-11 text-xl"
              >
                ×
              </button>
            </div>
            <div className="grid gap-2">
              <CompactMenu
                label={text.animal}
                value={species}
                options={speciesOptions}
                active={Boolean(species)}
                clear={() => setUrl({ type: "", page: 1 })}
                onChange={(value) => setUrl({ type: value, page: 1 })}
              />
              <CompactMenu
                label={text.method}
                value={method}
                options={methodOptions}
                active={Boolean(method)}
                clear={() => setUrl({ method: "", page: 1 })}
                onChange={(value) => setUrl({ method: value, page: 1 })}
              />
              <CompactMenu
                label={text.sort}
                value={sort}
                options={sortOptions}
                active={sort !== "urgent"}
                clear={() => setUrl({ sort: "urgent", page: 1 })}
                onChange={(value) => setUrl({ sort: value, page: 1 })}
              />
            </div>
          </div>
        </div>
      )}
      {existingStatusOpen && <SetExistingBreedingStatusDrawer open onClose={() => setExistingStatusOpen(false)} />}
      {actionDrawer && <BreedingActionDrawer row={actionDrawer.row} action={actionDrawer.action} onClose={() => setActionDrawer(null)} />}
    </>
  );
}
