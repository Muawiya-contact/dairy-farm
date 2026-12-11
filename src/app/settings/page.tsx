"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Body, PageHeader } from "@/components/ui";
import { AccountsPanel } from "@/components/settings/AccountsPanel";
import { NumberStepper, SettingsSwitch as Switch } from "@/components/settings/controls";
import { BackIcon, BarnIcon, BellIcon, BookIcon, BuildingIcon, CanIcon, ChartIcon, CloudIcon, CoinsIcon, HeartIcon, LockIcon, MoonIcon, PeopleIcon, PhoneIcon, ReportIcon, SearchIcon, SettingsIcon, SignOutIcon, SunIcon, WalletIcon } from "@/components/icons";
import { CodingMovesCredit } from "@/components/CodingMovesCredit";
import { ConnectionCheckSection } from "@/components/ConnectionCheckSection";
import { DateFormatHint } from "@/components/DateFormatHint";
import { ExportPanel } from "@/components/ExportPanel";
import { HistoricalImportSection } from "@/components/HistoricalImportSection";
import { ImportPreviewSection } from "@/components/ImportPreviewSection";
import { MonthCloseSection } from "@/components/MonthCloseSection";
import { breedingFields, getSettings, updateSettings, validateSettings, type FarmSettings, type LoadedFarmSettings } from "@/lib/settings";
import { estimatedHijriDate, nextGyarhwinDate } from "@/lib/gyarhwin";
import { parseAmount } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { daysBetween, formatDay, todayPK } from "@/lib/dates";
import { getAccountsPage } from "@/lib/accounts";
import { getMonthLocks, recentClosedMonths } from "@/lib/month-close";
import { getSupabase } from "@/lib/supabase";
import { useLanguage } from "@/components/LanguageProvider";
import type { Locale } from "@/lib/i18n";

type SectionId = "farm" | "milk" | "breeding" | "reminders" | "accounts" | "month" | "data" | "language";
type SettingsDraft = {
  farm_name: string; owner_name: string; contact_phone: string; default_milk_rate: string; whatsapp_footer: string;
  ultrasound_days: string; checkup_days: string; dry_off_days: string; calving_days: string; fresh_days: string;
  reminder_days: string; calving_reminder_days: string; milk_drop_threshold_percent: string;
  gyarhwin_reminder_enabled: boolean; hijri_date_adjustment: string; eid_fitr_start_date: string; eid_adha_start_date: string;
};
type SettingsIcon = ComponentType<React.SVGProps<SVGSVGElement>>;
type SectionConfig = { id: SectionId; title: string; description: string; group: string; keywords: string[]; color: string; soft: string; Icon: SettingsIcon };

const SECTIONS: SectionConfig[] = [
  { id: "farm", title: "Farm ki pehchaan", description: "Farm ka naam, rabta aur doodh ka rate", group: "Farm aur log", keywords: ["farm", "naam", "owner", "maalik", "contact", "phone", "number", "rate", "doodh", "whatsapp", "bill", "paigham"], color: "text-settings-farm", soft: "bg-settings-farm-soft", Icon: BarnIcon },
  { id: "language", title: "Zabaan", description: "App English ya Roman Urdu mein dekhein", group: "Farm aur log", keywords: ["language", "zabaan", "english", "roman urdu", "translate"], color: "text-settings-farm", soft: "bg-settings-farm-soft", Icon: BookIcon },
  { id: "reminders", title: "Yaad-dihani", description: "Gyarhwin aur Pakistan ki Eid tareekhein", group: "Farm aur log", keywords: ["reminder", "gyarhwin", "hijri", "eid", "fitr", "adha", "tareekh"], color: "text-settings-reminders", soft: "bg-settings-reminders-soft", Icon: BellIcon },
  { id: "milk", title: "Doodh ke auqaat", description: "Teen shifts aur doodh kam honay ka alert", group: "Rozana kaam", keywords: ["milk", "doodh", "shift", "subah", "dopehr", "shaam", "noon", "alert", "kami", "threshold", "percent"], color: "text-settings-milk", soft: "bg-settings-milk-soft", Icon: CanIcon },
  { id: "breeding", title: "Nasl ke din", description: "Tekka se bachhay tak ke din aur alerts", group: "Rozana kaam", keywords: ["nasl", "breeding", "tekka", "ultrasound", "checkup", "khushk", "bachha", "fresh", "janwar", "calving"], color: "text-settings-breeding", soft: "bg-settings-breeding-soft", Icon: HeartIcon },
  { id: "accounts", title: "Accounts", description: "Cash, bank aur person accounts", group: "Hisaab aur data", keywords: ["account", "cash", "bank", "person", "galla", "opening", "balance", "maalik"], color: "text-settings-accounts", soft: "bg-settings-accounts-soft", Icon: WalletIcon },
  { id: "month", title: "Maheena band", description: "Pichhlay maheenay ka hisaab band ya dobara kholein", group: "Hisaab aur data", keywords: ["month", "maheena", "lock", "band", "khula", "close", "reopen", "history"], color: "text-settings-month", soft: "bg-settings-month-soft", Icon: LockIcon },
  { id: "data", title: "Data · Backup · Import", description: "Backup, reports, templates aur purana record", group: "Hisaab aur data", keywords: ["data", "backup", "export", "csv", "excel", "pdf", "import", "template", "purana", "history", "rabta", "connection"], color: "text-settings-data", soft: "bg-settings-data-soft", Icon: CloudIcon },
];

const GROUPS = ["Farm aur log", "Rozana kaam", "Hisaab aur data"];
const EDITABLE_SECTIONS = new Set<SectionId>(["farm", "milk", "breeding", "reminders"]);
const inputClass = "mt-1 min-h-12 w-full min-w-0 rounded-xl border border-line bg-paper px-3 outline-none focus:border-settings-farm";
const sectionIds = new Set(SECTIONS.map((item) => item.id));

function makeDraft(settings: LoadedFarmSettings): SettingsDraft {
  return {
    farm_name: settings.farm_name, owner_name: settings.owner_name, contact_phone: settings.contact_phone,
    default_milk_rate: String(settings.default_milk_rate), whatsapp_footer: settings.whatsapp_footer,
    ultrasound_days: String(settings.ultrasound_days), checkup_days: String(settings.checkup_days), dry_off_days: String(settings.dry_off_days),
    calving_days: String(settings.calving_days), fresh_days: String(settings.fresh_days), reminder_days: String(settings.reminder_days),
    calving_reminder_days: String(settings.calving_reminder_days), milk_drop_threshold_percent: String(settings.milk_drop_threshold_percent),
    gyarhwin_reminder_enabled: settings.gyarhwin_reminder_enabled, hijri_date_adjustment: String(settings.hijri_date_adjustment),
    eid_fitr_start_date: settings.eid_fitr_start_date ?? "", eid_adha_start_date: settings.eid_adha_start_date ?? "",
  };
}

function toSettings(draft: SettingsDraft): Omit<FarmSettings, "id"> {
  return {
    farm_name: draft.farm_name.trim(), owner_name: draft.owner_name.trim(), contact_phone: draft.contact_phone.trim(),
    default_milk_rate: parseAmount(draft.default_milk_rate), whatsapp_footer: draft.whatsapp_footer.trim(),
    ultrasound_days: Number(draft.ultrasound_days), checkup_days: Number(draft.checkup_days), dry_off_days: Number(draft.dry_off_days),
    calving_days: Number(draft.calving_days), fresh_days: Number(draft.fresh_days), reminder_days: Number(draft.reminder_days),
    calving_reminder_days: Number(draft.calving_reminder_days), milk_drop_threshold_percent: Number(draft.milk_drop_threshold_percent),
    gyarhwin_reminder_enabled: draft.gyarhwin_reminder_enabled, hijri_date_adjustment: Number(draft.hijri_date_adjustment),
    eid_fitr_start_date: draft.eid_fitr_start_date || null, eid_adha_start_date: draft.eid_adha_start_date || null,
  };
}

function backupAge(lastBackup: string | null | undefined): number | null {
  if (!lastBackup) return null;
  const date = new Date(lastBackup);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const backupDay = `${p.year}-${p.month}-${p.day}`;
  try { return Math.max(0, daysBetween(backupDay, todayPK())); } catch { return null; }
}

function backupText(lastBackup: string | null | undefined) {
  const age = backupAge(lastBackup);
  if (age === null) return "Abhi tak backup nahi liya";
  if (age === 0) return "Aaj backup liya";
  return `Aakhri backup ${age} din pehle`;
}

function SettingsSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="relative block w-full">
    <span className="sr-only">Setting dhoondein</span>
    <SearchIcon width={18} height={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
    <input type="search" value={value} onChange={(event) => onChange(event.target.value)} maxLength={80}
      placeholder="Setting dhoondein… (rate, Eid, backup)" className="min-h-12 w-full rounded-xl border border-line bg-paper pl-10 pr-3 outline-none focus:border-berseem" />
  </label>;
}

function SectionTile({ section, summary, onClick }: { section: SectionConfig; summary: string; onClick: () => void }) {
  const Icon = section.Icon;
  return <button type="button" onClick={onClick} className="group flex min-h-36 min-w-0 flex-col items-start rounded-2xl border border-line bg-paper p-3 text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:border-berseem/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi motion-reduce:transition-none sm:min-h-40 sm:p-4">
    <span className={`grid size-11 shrink-0 place-items-center rounded-2xl ${section.soft} ${section.color}`}><Icon width={24} height={24} /></span>
    <span className="mt-2 line-clamp-2 font-display text-sm font-bold leading-5 text-ink sm:text-base">{section.title}</span>
    <span className="mt-auto max-w-full truncate rounded-full bg-ground px-2.5 py-1 text-[11px] font-semibold text-muted sm:mt-2 sm:text-xs">{summary || section.description}</span>
  </button>;
}

function SettingField({ icon: Icon, children }: { icon: SettingsIcon; children: React.ReactNode }) {
  return <span className="flex items-center gap-2"><Icon width={17} height={17} className="shrink-0 text-settings-farm" />{children}</span>;
}

function LanguageSection() {
  const { locale, setLocale, isReady, isSaving, saveError, loadError, translate } = useLanguage();
  const [saved, setSaved] = useState(false);
  const choose = async (next: Locale) => {
    if (next === locale) return;
    setSaved(false); await setLocale(next); setSaved(true);
  };
  return <section className="grid gap-4" aria-labelledby="language-heading">
    <div><h3 id="language-heading" className="font-display text-lg font-bold">{translate("language.title")}</h3><p className="mt-1 text-sm text-muted">{translate("language.description")}</p></div>
    <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">App ki zabaan</legend>
      {(["english", "roman-urdu"] as const).map((option) => <label key={option} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-4 font-semibold ${locale === option ? "border-berseem bg-berseem-soft text-berseem-deep" : "border-line bg-paper"}`}>
        <input type="radio" name="user-locale" value={option} checked={locale === option} disabled={!isReady || isSaving} onChange={() => void choose(option)} />
        <span>{translate(option === "english" ? "language.english" : "language.romanUrdu")}</span>
      </label>)}
    </fieldset>
    {!isReady && <p role="status" className="text-sm text-muted">{translate("language.loading")}</p>}
    {isSaving && <p role="status" className="text-sm text-muted">{translate("language.saving")}</p>}
    {saved && !isSaving && !saveError && <p role="status" className="text-sm text-berseem-deep">{translate("language.saved")}</p>}
    {loadError && <p role="alert" className="text-sm text-udhaar">{translate("language.loadError")}</p>}
    {saveError && <p role="alert" className="text-sm text-udhaar">{translate("language.error")}</p>}
  </section>;
}

function DataSection({ lastBackupAt }: { lastBackupAt: string | null }) {
  const age = backupAge(lastBackupAt);
  const stale = age === null || age > 7;
  return <div className="grid min-w-0 gap-4">
    <div className={`rounded-2xl border p-4 ${stale ? "border-haldi bg-settings-reminders-soft" : "border-settings-accounts-soft bg-settings-accounts-soft"}`}>
      <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper text-settings-reminders"><CloudIcon width={22} height={22} /></span>
        <div><p className={`font-bold ${stale ? "text-settings-reminders" : "text-settings-accounts"}`}>{backupText(lastBackupAt)}</p>
          <p className="mt-1 text-sm text-ink">Mukammal JSON backup kabhi kabhar download karke mehfooz jagah rakhein. Yeh file aap ka data wapas lane ke liye nahi hai.</p>
        </div>
      </div>
    </div>
    <details className="group rounded-2xl border border-line bg-paper p-4" open>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-display text-lg font-bold"><span className="grid size-10 place-items-center rounded-xl bg-settings-data-soft text-settings-data"><CloudIcon /></span><span className="min-w-0 flex-1">Mukammal backup</span><span className="text-sm font-semibold text-muted">JSON</span></summary>
      <div className="mt-3 border-t border-line pt-3"><ExportPanel initialMode="backup" /></div>
    </details>
    <details className="group rounded-2xl border border-line bg-paper p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-display text-lg font-bold"><span className="grid size-10 place-items-center rounded-xl bg-settings-milk-soft text-settings-milk"><ChartIcon /></span><span className="min-w-0 flex-1">Reports aur tables export</span><span className="text-sm font-semibold text-muted">CSV · Excel · PDF</span></summary>
      <div className="mt-3 border-t border-line pt-3"><ExportPanel initialMode="reports" /></div>
    </details>
    <details className="group rounded-2xl border border-line bg-paper p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-display text-lg font-bold"><span className="grid size-10 place-items-center rounded-xl bg-settings-accounts-soft text-settings-accounts"><ReportIcon /></span><span className="min-w-0 flex-1">Naya data import</span><span className="text-sm font-semibold text-muted">Template</span></summary>
      <div className="mt-3 grid gap-4 border-t border-line pt-3"><ImportPreviewSection /></div>
    </details>
    <details className="group rounded-2xl border border-line bg-paper p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-display text-lg font-bold"><span className="grid size-10 place-items-center rounded-xl bg-settings-breeding-soft text-settings-breeding"><BookIcon /></span><span className="min-w-0 flex-1">Purana khata / janwar record</span><span className="text-sm font-semibold text-muted">Archive</span></summary>
      <div className="mt-3 grid gap-4 border-t border-line pt-3"><HistoricalImportSection /></div>
    </details>
    <div className="grid gap-3 sm:grid-cols-2">
      <Link href="/history/" className="flex min-h-14 items-center gap-3 rounded-2xl border border-settings-data-soft bg-paper p-3 font-semibold text-settings-data hover:bg-settings-data-soft"><BookIcon />Purana record dekhein <span className="ml-auto" aria-hidden="true">→</span></Link>
      <div className="rounded-2xl border border-line bg-paper p-3"><ConnectionCheckSection /></div>
    </div>
  </div>;
}

function FarmFields({ draft, setDraft, pending }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean }) {
  return <div className="grid gap-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="font-semibold"><SettingField icon={BuildingIcon}>Farm ka naam</SettingField><input required maxLength={120} disabled={pending} placeholder="Farm ka naam" value={draft.farm_name} onChange={(event) => setDraft("farm_name", event.target.value)} className={inputClass} /></label>
      <label className="font-semibold"><SettingField icon={PeopleIcon}>Maalik ka naam</SettingField><input maxLength={120} disabled={pending} placeholder="Maalik ka naam" value={draft.owner_name} onChange={(event) => setDraft("owner_name", event.target.value)} className={inputClass} /></label>
      <label className="font-semibold"><SettingField icon={PhoneIcon}>Contact number</SettingField><input type="tel" inputMode="tel" disabled={pending} placeholder="03xxxxxxxxx (optional)" value={draft.contact_phone} onChange={(event) => setDraft("contact_phone", event.target.value)} className={inputClass} /><span className="mt-1 block text-xs font-normal text-muted">Bill aur receipt PDF par nazar aayega.</span></label>
      <NumberStepper id="settings-rate" label="Doodh ka default rate" icon={CoinsIcon} value={draft.default_milk_rate} min={0.01} max={99_999_999.99} step={0.01} suffix="Rs/L" disabled={pending} onChange={(value) => setDraft("default_milk_rate", value)} />
      <label className="font-semibold sm:col-span-2"><SettingField icon={BookIcon}>WhatsApp bill ka paigham</SettingField><input maxLength={300} disabled={pending} placeholder="Bill ke neeche paigham" value={draft.whatsapp_footer} onChange={(event) => setDraft("whatsapp_footer", event.target.value)} className={inputClass} /></label>
    </div>
    <div className="rounded-2xl border border-settings-farm-soft bg-settings-farm-soft/50 p-4" aria-live="polite">
      <p className="text-sm font-semibold text-settings-farm">Customer ko aisa dikhega</p>
      <div className="mt-2 max-w-xl rounded-2xl rounded-tl-sm border border-line bg-paper p-4 shadow-sm"><p className="font-display text-lg font-bold">{draft.farm_name.trim() || "Aap ki farm"}</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted">{draft.whatsapp_footer.trim() || "Aap ke bharosay ka shukriya."}</p></div>
    </div>
  </div>;
}

function MilkFields({ draft, setDraft, pending, noonEnabled, noonLoading, noonError, noonSaving, onNoonChange }: {
  draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean;
  noonEnabled: boolean; noonLoading: boolean; noonError: string; noonSaving: boolean; onNoonChange: (value: boolean) => void;
}) {
  const rows = [
    { name: "Subah", icon: SunIcon, description: "Hamesha chalu shift", checked: true, disabled: true },
    { name: "Dopehr", icon: SunIcon, description: "Din mein teen martaba doodh", checked: noonEnabled, disabled: noonLoading || !!noonError || noonSaving },
    { name: "Shaam", icon: MoonIcon, description: "Hamesha chalu shift", checked: true, disabled: true },
  ];
  return <div className="grid gap-4">
    <div className="grid gap-3 sm:grid-cols-3">{rows.map(({ name, icon: Icon, description, checked, disabled }) => <article key={name} className="flex min-h-24 items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-4">
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-settings-milk-soft text-settings-milk"><Icon /></span><div><p className="font-bold">{name}</p><p className="text-xs text-muted">{description}</p></div></div>
      <div className="flex shrink-0 items-center gap-2"><Switch label={`${name} shift`} checked={checked} disabled={disabled} onChange={name === "Dopehr" ? onNoonChange : () => {}} /><span className="sr-only">{checked ? "Chalu" : "Band"}</span></div>
    </article>)}</div>
    {noonLoading && <p role="status" className="text-sm text-muted">Dopehr ka rule load ho raha hai…</p>}
    {noonSaving && <p role="status" className="text-sm text-muted">Dopehr ka rule save ho raha hai…</p>}
    {noonError && <p role="alert" className="text-sm text-udhaar">Dopehr ka rule nahi badla: {noonError}</p>}
    <p className="rounded-xl bg-settings-milk-soft p-3 text-sm text-settings-milk">Dopehr band karne se purana data delete nahi hoga. Naya rule aaj se lagega.</p>
    <div className="max-w-lg rounded-2xl border border-line bg-paper p-4">
      <NumberStepper id="milk-drop-threshold" label="Doodh kam honay ka alert" value={draft.milk_drop_threshold_percent} min={5} max={80} suffix="%" disabled={pending} onChange={(value) => setDraft("milk_drop_threshold_percent", value)} />
      <p className="mt-2 text-sm text-muted">Har shift ka pichhlay 7 darj din se muqabla hota hai; khali din zero nahi gine jate. Misal: 20% kami par alert.</p>
    </div>
  </div>;
}

function BreedingFields({ draft, setDraft, pending }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean }) {
  return <div className="grid gap-5">
    <p className="rounded-xl bg-settings-breeding-soft p-3 text-sm font-semibold text-settings-breeding">Yeh din sirf nayi entries par lagenge.</p>
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="flex items-center gap-3 rounded-2xl border border-settings-breeding-soft bg-settings-breeding-soft/60 p-4"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper text-settings-breeding"><HeartIcon /></span><div><p className="font-bold">Tekka</p><p className="text-xs text-muted">Nasl kashi ki tareekh</p></div><span className="ml-auto rounded-full bg-paper px-3 py-1 text-sm font-bold text-settings-breeding">Din 0</span></div>
      {breedingFields.map((field, index) => <div key={field.key} className="relative flex min-w-0 gap-3 rounded-2xl border border-line bg-paper p-4">
        <div className="relative flex w-10 shrink-0 justify-center"><span className="z-10 grid size-10 place-items-center rounded-full bg-settings-breeding-soft font-display font-bold text-settings-breeding">{index + 2}</span>{index < breedingFields.length - 1 && <span aria-hidden="true" className="absolute top-10 h-[calc(100%+1rem)] w-px bg-settings-breeding-soft lg:hidden" />}</div>
        <div className="min-w-0 flex-1"><p className="mb-2 font-bold">{field.label}</p><NumberStepper id={`breeding-${field.key}`} label={`${field.label} ke din`} value={draft[field.key]} min={field.min} max={field.max} suffix="din" disabled={pending} onChange={(value) => setDraft(field.key, value)} /></div>
      </div>)}
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <NumberStepper id="breeding-reminder-days" label="Ultrasound, checkup, khushk aur sehat ki yaad-dihani" value={draft.reminder_days} min={1} max={30} suffix="din pehle" disabled={pending} onChange={(value) => setDraft("reminder_days", value)} />
      <NumberStepper id="calving-reminder-days" label="Paidaish ki yaad-dihani" value={draft.calving_reminder_days} min={1} max={60} suffix="din pehle" disabled={pending} onChange={(value) => setDraft("calving_reminder_days", value)} />
    </div>
  </div>;
}

function ReminderFields({ draft, setDraft, pending }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean }) {
  const adjustment = Number(draft.hijri_date_adjustment);
  const hijriToday = estimatedHijriDate(todayPK(), adjustment);
  const nextGyarhwin = nextGyarhwinDate(todayPK(), adjustment);
  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-settings-reminders-soft bg-settings-reminders-soft/60 p-4">
      <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-paper text-settings-reminders"><BellIcon /></span><div><p className="font-bold">Gyarhwin doodh reminder</p><p className="text-sm text-muted">Hijri maheene ki 9, 10 aur 11 tareekh</p></div></div>
      <Switch label="Gyarhwin ki yaad-dihani" checked={draft.gyarhwin_reminder_enabled} disabled={pending} onChange={(value) => setDraft("gyarhwin_reminder_enabled", value)} />
    </div>
    <section className="rounded-2xl border border-line bg-paper p-4" aria-labelledby="hijri-adjustment-heading">
      <h3 id="hijri-adjustment-heading" className="font-semibold">Hijri tareekh adjust karein</h3>
      <div role="group" aria-label="Hijri tareekh adjustment" className="mt-3 grid grid-cols-5 gap-2">{[-2, -1, 0, 1, 2].map((days) => <button type="button" key={days} disabled={pending} aria-pressed={adjustment === days} onClick={() => setDraft("hijri_date_adjustment", String(days))} className={`min-h-12 rounded-xl border px-2 font-bold ${adjustment === days ? "border-settings-reminders bg-settings-reminders text-white" : "border-line bg-paper text-ink hover:bg-settings-reminders-soft"}`}>{days > 0 ? `+${days}` : days} din</button>)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><p className="rounded-xl bg-ground p-3 text-sm"><span className="block text-xs text-muted">Aaj ki andazi Hijri tareekh</span><strong>{hijriToday ? `${hijriToday.day}/${hijriToday.month}/${hijriToday.year}` : "Is browser mein dikhai nahi ja sakti"}</strong></p><p className="rounded-xl bg-ground p-3 text-sm"><span className="block text-xs text-muted">Agli Gyarhwin</span><strong>{nextGyarhwin ? formatDay(nextGyarhwin) : "Maaloom nahi"}</strong></p></div>
      <p className="mt-3 text-xs text-muted">Maqami Ruet-e-Hilal elaan se milayein; adjustment sirf andazay ko badalta hai.</p>
    </section>
    <section className="rounded-2xl border border-line bg-paper p-4">
      <h3 className="font-display text-lg font-bold">Pakistan ki Eid tareekhein</h3>
      <p className="mt-1 text-sm text-muted">Sirf Pakistan Central Ruet-e-Hilal ke elaan ke baad pehla din likhein. Har saal tasdeeq karein. <a href="https://mora.gov.pk/LatestNews" target="_blank" rel="noopener noreferrer" className="font-semibold text-settings-reminders underline">Rasmi elaan dekhein</a>.</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2"><label className="font-semibold">Eid ul Fitr ka pehla din<input type="date" disabled={pending} value={draft.eid_fitr_start_date} onChange={(event) => setDraft("eid_fitr_start_date", event.target.value)} className={inputClass} /><DateFormatHint kind="date" optional /></label><label className="font-semibold">Eid ul Adha ka pehla din<input type="date" disabled={pending} value={draft.eid_adha_start_date} onChange={(event) => setDraft("eid_adha_start_date", event.target.value)} className={inputClass} /><DateFormatHint kind="date" optional /></label></div>
      <p className="mt-3 text-xs text-muted">Save ki hui pehli tareekh se teen din tak Eid card dikhega. Khali tareekh par Eid card nahi ayega.</p>
    </section>
  </div>;
}

export default function SettingsPage() {
  const { translate } = useLanguage();
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  return <>
    <PageHeader title={translate("settings.title")} sub={translate("settings.subtitle")} />
    <Body className="grid min-w-0 gap-4 pb-5 lg:gap-5">
      {settings.isPending && <p role="status" className="rounded-xl bg-paper p-4 text-muted">Settings load ho rahi hain…</p>}
      {settings.isError && <p role="alert" className="rounded-xl border border-udhaar bg-paper p-4 text-udhaar">Settings load nahi huin: {friendlyError(settings.error)} <button type="button" onClick={() => void settings.refetch()} className="font-semibold underline">Dobara koshish</button></p>}
      {settings.data && <SettingsWorkspace initialSettings={settings.data} />}
      <footer className="border-t border-line pt-4 text-center text-sm text-muted"><CodingMovesCredit /></footer>
    </Body>
  </>;
}

function SettingsWorkspace({ initialSettings }: { initialSettings: LoadedFarmSettings }) {
  const { translate } = useLanguage();
  const client = useQueryClient();
  const settings = { data: initialSettings, isPending: false };
  const accountPreview = useQuery({ queryKey: ["settings-accounts", 0, ""], queryFn: () => getAccountsPage(0, 20, "") });
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: getMonthLocks });
  const [draft, setDraft] = useState<SettingsDraft>(() => makeDraft(initialSettings));
  const [baseline, setBaseline] = useState<SettingsDraft>(() => makeDraft(initialSettings));
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [search, setSearch] = useState("");
  const [validation, setValidation] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [noonDraft, setNoonDraft] = useState<boolean | null>(null);
  const noonQuery = useQuery({ queryKey: ["noon-enabled"], queryFn: async () => {
    const { data, error } = await getSupabase().rpc("noon_enabled_on", { p_date: todayPK() });
    if (error) throw error;
    return data;
  } });
  const noonMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { data, error } = await getSupabase().rpc("set_noon_milk", { p_enabled: enabled });
      if (error) throw error;
      return data;
    },
    onSuccess: (enabled) => { client.setQueryData(["noon-enabled"], enabled); setNoonDraft(null); void client.invalidateQueries({ queryKey: ["farm-data"] }); void client.invalidateQueries({ queryKey: ["settings"] }); },
    onError: () => setNoonDraft(null),
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const dirtyRef = useRef(dirty);
  const sectionRef = useRef<SectionId | null>(activeSection);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  useEffect(() => { sectionRef.current = activeSection; }, [activeSection]);
  useEffect(() => {
    document.documentElement.dataset.settingsDirty = String(dirty);
    return () => { delete document.documentElement.dataset.settingsDirty; };
  }, [dirty]);

  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 1024px)");
    if (!media) return;
    const update = () => setIsDesktop(media.matches);
    update(); media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  const sectionFromUrl = () => {
    const value = new URL(window.location.href).searchParams.get("section");
    return value && sectionIds.has(value as SectionId) ? value as SectionId : null;
  };
  const writeUrl = (section: SectionId | null, replace = false) => {
    const url = new URL(window.location.href);
    if (section) url.searchParams.set("section", section);
    else url.searchParams.delete("section");
    window.history[replace ? "replaceState" : "pushState"]({}, "", `${url.pathname}${url.search}${url.hash}`);
  };
  useEffect(() => {
    const fromUrl = sectionFromUrl();
    if (fromUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Static-export route state must hydrate from the browser URL.
      setActiveSection(fromUrl); return;
    }
    try {
      const remembered = window.localStorage.getItem("farm-settings-section");
      if (remembered && sectionIds.has(remembered as SectionId)) {
        const id = remembered as SectionId;
        setActiveSection(id); writeUrl(id, true);
      }
    } catch { /* Opening Settings still works when browser storage is unavailable. */ }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = sectionFromUrl();
      if (dirtyRef.current && !window.confirm("Tabdeeli save nahi hui. Isay chhor kar doosri setting kholni hai?")) {
        writeUrl(sectionRef.current, true); return;
      }
      if (dirtyRef.current && baseline) setDraft(baseline);
      setActiveSection(next);
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault(); event.returnValue = "";
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => { window.removeEventListener("popstate", onPopState); window.removeEventListener("beforeunload", onBeforeUnload); };
  }, [baseline]);

  const activeId = activeSection ?? (isDesktop ? "farm" : null);
  const active = SECTIONS.find((item) => item.id === activeId) ?? null;
  const mutation = useMutation({
    mutationFn: updateSettings,
    onSuccess: (saved) => {
      const next = makeDraft(saved); setDraft(next); setBaseline(next); setValidation("");
      client.setQueryData(["settings"], saved);
      void client.invalidateQueries({ queryKey: ["farm-data"] }); void client.invalidateQueries({ queryKey: ["herd-alerts"] });
    },
  });
  const setField = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => {
    setValidation(""); mutation.reset();
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };
  const chooseSection = (next: SectionId | null) => {
    if (activeId === next && (new URL(window.location.href).searchParams.get("section") ?? null) === next) return;
    if (dirty && !window.confirm("Tabdeeli save nahi hui. Kya aap usay chhor kar aagay jana chahte hain?")) return;
    if (dirty && baseline) setDraft(baseline);
    setValidation(""); mutation.reset(); setActiveSection(next);
    if (next) {
      try { window.localStorage.setItem("farm-settings-section", next); } catch { /* Deep links still work without storage. */ }
    }
    writeUrl(next);
  };
  const save = () => {
    if (!draft) return;
    setValidation("");
    let values: Omit<FarmSettings, "id">;
    try { values = toSettings(draft); }
    catch { setValidation("Doodh ka sahi rate likhein."); return; }
    const issue = validateSettings(values);
    if (issue) { setValidation(issue); return; }
    mutation.mutate(values);
  };
  const logout = () => {
    if (!window.confirm("Kya aap app se bahar nikalna chahte hain?")) return;
    setLogoutError("");
    void getSupabase().auth.signOut().then(({ error }) => { if (error) setLogoutError(friendlyError(error)); });
  };
  const matching = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return SECTIONS.filter((section) => !term || `${section.title} ${section.description} ${section.keywords.join(" ")}`.toLocaleLowerCase().includes(term));
  }, [search]);
  const backup = settings.data?.last_backup_at ?? null;
  const accountCount = accountPreview.data?.count;
  const statusMonths = [todayPK().slice(0, 7), ...recentClosedMonths(todayPK()).slice(0, 11)];
  const closedCount = locks.data?.filter((item) => statusMonths.includes(item.month.slice(0, 7))).length;
  const summaryFor = (id: SectionId) => {
    if (!settings.data) return "Data load ho raha hai";
    if (id === "farm") return `${settings.data.farm_name || "Farm ka naam"} · Rs ${settings.data.default_milk_rate}/L`;
    if (id === "language") return translate("language.romanUrdu");
    if (id === "milk") return `3 shifts · Alert ${settings.data.milk_drop_threshold_percent}%`;
    if (id === "breeding") return `${settings.data.ultrasound_days} din · ${breedingFields.length + 1} marahil`;
    if (id === "reminders") return `${settings.data.gyarhwin_reminder_enabled ? "Gyarhwin chalu" : "Gyarhwin band"} · Eid`;
    if (id === "accounts") return accountCount === undefined ? "Accounts" : `${accountCount} account`;
    if (id === "month") return closedCount === undefined ? "12 maheenay" : `${closedCount} band · 12 maheenay`;
    return backupText(backup);
  };
  const groups = GROUPS.map((group) => ({ name: group, sections: matching.filter((section) => section.group === group) })).filter((group) => group.sections.length > 0);
  const content = activeId ? <>
    {activeId === "farm" && <FarmFields draft={draft} setDraft={setField} pending={mutation.isPending} />}
    {activeId === "language" && <LanguageSection />}
    {activeId === "milk" && <MilkFields draft={draft} setDraft={setField} pending={mutation.isPending} noonEnabled={noonDraft ?? noonQuery.data ?? false} noonLoading={noonQuery.isPending || noonQuery.isError} noonError={noonQuery.isError ? friendlyError(noonQuery.error) : ""} noonSaving={noonMutation.isPending} onNoonChange={(value) => { setNoonDraft(value); noonMutation.mutate(value); }} />}
    {activeId === "breeding" && <BreedingFields draft={draft} setDraft={setField} pending={mutation.isPending} />}
    {activeId === "reminders" && <ReminderFields draft={draft} setDraft={setField} pending={mutation.isPending} />}
    {activeId === "accounts" && <AccountsPanel />}
    {activeId === "month" && <MonthCloseSection />}
    {activeId === "data" && <DataSection lastBackupAt={backup} />}
  </> : null;

  return <>
        <div className="mb-1 flex items-center gap-2 text-sm text-muted"><SettingsIcon width={18} height={18} className="text-settings-farm" /><span>Farm ki tarteeb</span></div>
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)] lg:items-start lg:gap-5">
          <aside className={`${activeId && !isDesktop ? "hidden" : "grid"} min-w-0 gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:rounded-2xl lg:border lg:border-line lg:bg-paper lg:p-4`} aria-label="Settings sections">
            <div className="grid gap-2"><div><h2 className="font-display text-xl font-bold">Settings</h2><p className="text-sm text-muted">Farm ke kaam ek jagah</p></div><SettingsSearch value={search} onChange={setSearch} /></div>
            {isDesktop && <nav className="grid gap-4" aria-label="Settings menu">{groups.map((group) => <div key={group.name}><h3 className="mb-1 px-2 text-xs font-bold uppercase tracking-wide text-muted">{group.name}</h3><ul className="grid gap-1">{group.sections.map((section) => { const Icon = section.Icon; const current = activeId === section.id; return <li key={section.id}><button type="button" onClick={() => chooseSection(section.id)} aria-current={current ? "page" : undefined} className={`flex min-h-[3.5rem] w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${current ? `${section.soft} ${section.color}` : "text-ink hover:bg-ground"}`}><Icon className="shrink-0" width={21} height={21} /><span className="min-w-0 flex-1"><span className="block truncate font-bold">{section.title}</span><span className="block truncate text-xs text-muted">{summaryFor(section.id)}</span></span><span aria-hidden="true" className="text-muted">›</span></button></li>; })}</ul></div>)}{!matching.length && <p role="status" className="rounded-xl bg-ground p-4 text-sm text-muted">Koi setting nahi mili.</p>}</nav>}
            {!isDesktop && <div>{groups.map((group) => <section key={group.name} className="mt-4"><h2 className="mb-2 font-display text-base font-bold">{group.name}</h2><div className="grid grid-cols-2 gap-3">{group.sections.map((section) => <SectionTile key={section.id} section={section} summary={summaryFor(section.id)} onClick={() => chooseSection(section.id)} />)}</div></section>)}{process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && !activeSection && <button type="button" onClick={logout} className="mt-4 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-settings-month-soft bg-paper px-4 font-bold text-settings-month"><SignOutIcon />Bahar niklein</button>}{!matching.length && <p role="status" className="mt-4 rounded-xl bg-paper p-5 text-center text-muted">Koi setting nahi mili.</p>}</div>}
            {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && isDesktop && <button type="button" onClick={logout} className="flex min-h-12 items-center gap-3 rounded-xl border border-settings-month-soft px-3 font-semibold text-settings-month hover:bg-settings-month-soft"><SignOutIcon />Bahar niklein</button>}
            {logoutError && <p role="alert" className="text-sm text-udhaar">Bahar nahi niklay: {logoutError}</p>}
          </aside>

          {active && <section className={`${!activeId || (!isDesktop && !activeSection) ? "hidden" : "grid"} min-w-0 overflow-hidden rounded-2xl border border-line bg-paper shadow-sm`} aria-labelledby="active-settings-title">
            {!isDesktop && <div className="flex min-h-14 items-center gap-2 border-b border-line px-3"><button type="button" onClick={() => chooseSection(null)} aria-label="Settings tiles par wapas" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line"><BackIcon /></button><span className={`grid size-9 place-items-center rounded-xl ${active.soft} ${active.color}`}><active.Icon width={21} height={21} /></span><h2 id="active-settings-title" className="min-w-0 flex-1 truncate font-display text-lg font-bold">{active.title}</h2></div>}
            <header className={`border-b border-line p-4 sm:p-5 ${isDesktop ? "" : "hidden"}`}><div className="flex items-center gap-3"><span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${active.soft} ${active.color}`}><active.Icon width={29} height={29} /></span><div className="min-w-0"><h2 id="active-settings-title" className="font-display text-2xl font-bold">{active.title}</h2><p className="text-sm text-muted">{active.description}</p></div></div></header>
            <div className="min-w-0 p-4 sm:p-5">{content}</div>
            {activeId && EDITABLE_SECTIONS.has(activeId) && <form onSubmit={(event) => { event.preventDefault(); save(); }} className="sticky bottom-[calc(4.3rem+env(safe-area-inset-bottom))] z-10 grid gap-2 border-t border-line bg-paper/95 p-3 shadow-[0_-8px_20px_-16px_rgba(0,0,0,.5)] backdrop-blur lg:bottom-0 lg:grid-cols-[1fr_auto_auto] lg:items-center lg:px-5">
              <div className="min-w-0 text-sm"><p role="status" aria-live="polite" className={`truncate font-semibold ${dirty ? "text-settings-reminders" : "text-settings-accounts"}`}>{dirty ? "Tabdeeli save nahi hui" : mutation.isSuccess ? "Settings save ho gayi" : "Sab tabdeeliyan save hain"}</p>{validation && <p role="alert" className="text-udhaar">{validation}</p>}{mutation.isError && <p role="alert" className="text-udhaar">Save nahi hua: {friendlyError(mutation.error)}</p>}</div>
              <button type="button" disabled={!dirty || mutation.isPending} onClick={() => { if (baseline) setDraft(baseline); setValidation(""); mutation.reset(); }} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-45">Wapas</button>
              <button disabled={!dirty || mutation.isPending || settings.isPending} className="min-h-11 rounded-xl bg-settings-farm px-5 font-bold text-white disabled:opacity-50">{mutation.isPending ? "Save ho raha hai…" : "Save karein"}</button>
            </form>}
          </section>}
        </div>
  </>;
}
