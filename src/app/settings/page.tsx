"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import Image from "next/image";
import { Body, PageHeader } from "@/components/ui";
import { FileTypeBadge } from "@/components/icons/FileTypeBadge";
import LogoMark from "@/components/LogoMark";
import { AccountsPanel } from "@/components/settings/AccountsPanel";
import { DateInput, NumberStepper, SettingsSwitch as Switch } from "@/components/settings/controls";
import { InfoTip } from "@/components/settings/InfoTip";
import { SettingsSectionBoundary } from "@/components/settings/SettingsSectionBoundary";
import { ArrowRightIcon, BabyIcon, BackIcon, BarnIcon, BellIcon, BookIcon, CalendarIcon, CanIcon, ChartIcon, CheckIcon, ChevronRightIcon, ClockIcon, CloudIcon, HeartIcon, ImageUpIcon, LanguagesIcon, LockIcon, MoonIcon, PauseIcon, PeopleIcon, PhoneIcon, SaveIcon, SearchIcon, SendIcon, SettingsIcon, SignOutIcon, StarIcon, StethoscopeIcon, SunriseIcon, SunIcon, SyringeIcon, TagIcon, TrashIcon, WalletIcon, WarningIcon, WhatsappIcon } from "@/components/icons";
import { CodingMovesCredit } from "@/components/CodingMovesCredit";
import { ConnectionCheckSection } from "@/components/ConnectionCheckSection";
import { DateFormatHint } from "@/components/DateFormatHint";
import { BackupActionButton, ExportPanel } from "@/components/ExportPanel";
import { HistoricalImportSection } from "@/components/HistoricalImportSection";
import { ImportPreviewSection } from "@/components/ImportPreviewSection";
import { AnimalImportSection } from "@/components/AnimalImportSection";
import { MonthCloseSection } from "@/components/MonthCloseSection";
import { breedingFields, getSettingsWithLogoWithSignal, updateSettings, validateSettings, type FarmSettings, type LoadedFarmSettings } from "@/lib/settings";
import { estimatedHijriDate, formatHijriDate, nextGyarhwinDate } from "@/lib/gyarhwin";
import { parseAmount } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { daysBetween, formatDay, formatMonth, todayPK } from "@/lib/dates";
import { compressFarmLogo } from "@/lib/farm-logo";
import { setFarmPdfLogo } from "@/lib/pdf-brand";
import { getAccountsPage } from "@/lib/accounts";
import { getMonthLocksWithSignal, recentClosedMonths } from "@/lib/month-close";
import { getSupabase } from "@/lib/supabase";
import { requestWithTimeout } from "@/lib/request";
import { TeamAssistantsSection } from "@/components/TeamAssistantsSection";
import { useFarmAccess } from "@/lib/farm-access";
import { removeProfilePhoto, signedProfilePhotoUrl, uploadProfilePhoto, uploadStagingOwnerPhoto } from "@/lib/profile-photos";
import { useLanguage } from "@/components/LanguageProvider";
import type { Locale } from "@/lib/i18n";

type SectionId = "farm" | "milk" | "breeding" | "reminders" | "accounts" | "month" | "team" | "data" | "language";
type SettingsDraft = {
  farm_name: string; owner_name: string; contact_phone: string; default_milk_rate: string; whatsapp_footer: string; farm_logo_data?: string | null;
  ultrasound_days: string; checkup_days: string; dry_off_days: string; calving_days: string; fresh_days: string;
  reminder_days: string; calving_reminder_days: string; milk_drop_threshold_percent: string;
  mastitis_repeat_window_days: string; inventory_expiry_warning_days: string;
  gyarhwin_reminder_enabled: boolean; hijri_date_adjustment: string; eid_fitr_start_date: string; eid_adha_start_date: string;
};
type SettingsIcon = ComponentType<React.SVGProps<SVGSVGElement>>;
type SectionConfig = { id: SectionId; title: string; description: string; group: string; keywords: string[]; color: string; soft: string; Icon: SettingsIcon };

const SECTIONS: SectionConfig[] = [
  { id: "farm", title: "Farm ki pehchaan", description: "Naam, rabta, doodh ka rate", group: "Farm aur log", keywords: ["farm", "naam", "owner", "maalik", "contact", "phone", "number", "rate", "doodh", "whatsapp", "bill", "paigham"], color: "text-settings-farm", soft: "bg-settings-farm-soft", Icon: BarnIcon },
  { id: "language", title: "Zabaan", description: "App ki zabaan chunein", group: "Farm aur log", keywords: ["language", "zabaan", "english", "roman urdu", "translate"], color: "text-settings-language", soft: "bg-settings-language-soft", Icon: LanguagesIcon },
  { id: "reminders", title: "Yaad-dihani", description: "Gyarhwin, Eid aur inventory miyaad", group: "Farm aur log", keywords: ["reminder", "gyarhwin", "hijri", "eid", "fitr", "adha", "tareekh", "inventory", "expiry", "miyaad", "stock"], color: "text-settings-reminders", soft: "bg-settings-reminders-soft", Icon: BellIcon },
  { id: "milk", title: "Doodh ke auqaat", description: "Teen shifts aur alert ki had", group: "Rozana kaam", keywords: ["milk", "doodh", "shift", "subah", "dopehr", "shaam", "noon", "alert", "kami", "threshold", "percent"], color: "text-settings-milk", soft: "bg-settings-milk-soft", Icon: CanIcon },
  { id: "breeding", title: "Nasl ke din", description: "Tekka se bachhay tak ke din", group: "Rozana kaam", keywords: ["nasl", "breeding", "tekka", "ultrasound", "checkup", "khushk", "bachha", "fresh", "janwar", "calving", "mastitis", "sehat"], color: "text-settings-breeding", soft: "bg-settings-breeding-soft", Icon: HeartIcon },
  { id: "accounts", title: "Accounts", description: "Cash, bank aur person khatay", group: "Hisaab aur data", keywords: ["account", "cash", "bank", "person", "galla", "opening", "balance", "maalik"], color: "text-settings-accounts", soft: "bg-settings-accounts-soft", Icon: WalletIcon },
  { id: "month", title: "Maheena band", description: "Purane maheenay lock ya kholein", group: "Hisaab aur data", keywords: ["month", "maheena", "lock", "band", "khula", "close", "reopen", "history"], color: "text-settings-month", soft: "bg-settings-month-soft", Icon: LockIcon },
  { id: "team", title: "Team · Super workers", description: "Team aur ijazat sambhalein", group: "Hisaab aur data", keywords: ["team", "assistant", "super worker", "permission", "pin", "staff"], color: "text-settings-accounts", soft: "bg-settings-accounts-soft", Icon: PeopleIcon },
  { id: "data", title: "Data · Backup · Import", description: "Backup, export aur purana record", group: "Hisaab aur data", keywords: ["data", "backup", "export", "csv", "excel", "pdf", "import", "template", "purana", "history", "rabta", "connection"], color: "text-settings-data", soft: "bg-settings-data-soft", Icon: CloudIcon },
];

const GROUPS = ["Farm aur log", "Rozana kaam", "Hisaab aur data"];
const EDITABLE_SECTIONS = new Set<SectionId>(["farm", "milk", "breeding", "reminders"]);
const inputClass = "mt-1 min-h-12 w-full min-w-0 rounded-xl border border-line bg-paper px-3 outline-none focus:border-settings-farm";
const sectionIds = new Set(SECTIONS.map((item) => item.id));

function ownerInitials(ownerName?: string | null) {
  return ownerName?.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "DF";
}

function AdminProfilePhoto() {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const photo = useQuery({ queryKey: ["owner-profile-photo"], queryFn: async () => {
    const { data, error: queryError } = await getSupabase().from("settings").select("owner_photo_path").eq("id", 1).single();
    if (queryError) throw queryError;
    return data?.owner_photo_path ?? null;
  } });
  const signedPhoto = useQuery({ queryKey: ["owner-profile-photo-url", photo.data], queryFn: () => signedProfilePhotoUrl(photo.data ?? ""), enabled: Boolean(photo.data), retry: false });
  const save = async (file: File) => {
    setBusy(true); setError(""); setNotice("");
    let newPath: string | null = null;
    try {
      const stagingDemo = process.env.NEXT_PUBLIC_APP_ENV === "staging" && process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false";
      if (stagingDemo) newPath = await uploadStagingOwnerPhoto(file);
      else {
        const { data: userData, error: userError } = await getSupabase().auth.getUser();
        if (userError || !userData.user) throw userError ?? new Error("Dakhla zaroori hai.");
        newPath = await uploadProfilePhoto(`owners/${userData.user.id}`, file);
        const { error: saveError } = await getSupabase().from("settings").update({ owner_photo_path: newPath }).eq("id", 1);
        if (saveError) throw saveError;
        if (photo.data && photo.data !== newPath) await removeProfilePhoto(photo.data).catch(() => undefined);
      }
      await client.invalidateQueries({ queryKey: ["owner-profile-photo"] });
      setNotice("Profile photo save ho gayi.");
    } catch (saveError) {
      if (newPath) await removeProfilePhoto(newPath).catch(() => undefined);
      setError(friendlyError(saveError));
    } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  return <section className="settings-card flex min-w-0 flex-wrap items-center gap-4 p-4 sm:p-5" aria-labelledby="owner-photo-title">
    {signedPhoto.data ? <img src={signedPhoto.data} alt="Maalik profile" className="size-16 shrink-0 rounded-full border border-line object-cover" /> : <span aria-hidden="true" className="grid size-16 shrink-0 place-items-center rounded-full bg-berseem-soft font-display text-2xl font-bold text-berseem-deep">M</span>}
    <div className="min-w-0 flex-1"><h3 id="owner-photo-title" className="font-display text-lg font-bold">Maalik ki profile photo</h3><p className="text-sm text-muted">JPEG, PNG ya WebP · zyada se zyada 2 MB.</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void save(file); }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="mt-2 min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold disabled:opacity-50">{busy ? "Upload ho raha hai…" : "Photo badlein"}</button>
    </div>
    {photo.isError && <p role="alert" className="w-full text-sm text-udhaar">Profile photo load nahi hui: {friendlyError(photo.error)}</p>}
    {notice && <p role="status" className="w-full text-sm text-berseem-deep">{notice}</p>}
    {error && <p role="alert" className="w-full text-sm text-udhaar">{error}</p>}
  </section>;
}

function makeDraft(settings: LoadedFarmSettings): SettingsDraft {
  return {
    farm_name: settings.farm_name, owner_name: settings.owner_name, contact_phone: settings.contact_phone,
    default_milk_rate: String(settings.default_milk_rate), whatsapp_footer: settings.whatsapp_footer,
    ultrasound_days: String(settings.ultrasound_days), checkup_days: String(settings.checkup_days), dry_off_days: String(settings.dry_off_days),
    calving_days: String(settings.calving_days), fresh_days: String(settings.fresh_days), reminder_days: String(settings.reminder_days),
    calving_reminder_days: String(settings.calving_reminder_days), milk_drop_threshold_percent: String(settings.milk_drop_threshold_percent),
    mastitis_repeat_window_days: String(settings.mastitis_repeat_window_days),
    inventory_expiry_warning_days: String(settings.inventory_expiry_warning_days),
    gyarhwin_reminder_enabled: settings.gyarhwin_reminder_enabled, hijri_date_adjustment: String(settings.hijri_date_adjustment),
    eid_fitr_start_date: settings.eid_fitr_start_date ?? "", eid_adha_start_date: settings.eid_adha_start_date ?? "",
    farm_logo_data: settings.farm_logo_supported === false ? undefined : settings.farm_logo_data ?? null,
  };
}

function toSettings(draft: SettingsDraft): Omit<FarmSettings, "id"> {
  return {
    farm_name: draft.farm_name.trim(), owner_name: draft.owner_name.trim(), contact_phone: draft.contact_phone.trim(),
    default_milk_rate: parseAmount(draft.default_milk_rate), whatsapp_footer: draft.whatsapp_footer.trim(),
    ultrasound_days: Number(draft.ultrasound_days), checkup_days: Number(draft.checkup_days), dry_off_days: Number(draft.dry_off_days),
    calving_days: Number(draft.calving_days), fresh_days: Number(draft.fresh_days), reminder_days: Number(draft.reminder_days),
    calving_reminder_days: Number(draft.calving_reminder_days), milk_drop_threshold_percent: Number(draft.milk_drop_threshold_percent),
    mastitis_repeat_window_days: Number(draft.mastitis_repeat_window_days),
    inventory_expiry_warning_days: Number(draft.inventory_expiry_warning_days),
    gyarhwin_reminder_enabled: draft.gyarhwin_reminder_enabled, hijri_date_adjustment: Number(draft.hijri_date_adjustment),
    eid_fitr_start_date: draft.eid_fitr_start_date || null, eid_adha_start_date: draft.eid_adha_start_date || null,
    farm_logo_data: draft.farm_logo_data,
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

function SettingsSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [focused, setFocused] = useState(false);
  const examples = ["rate", "Eid", "backup", "PIN"];
  return <div className="w-full">
    <label className="relative block">
      <span className="sr-only">Setting dhoondein</span>
      <SearchIcon width={18} height={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input type="search" value={value} onFocus={() => setFocused(true)} onBlur={() => window.setTimeout(() => setFocused(false), 120)} onChange={(event) => onChange(event.target.value)} maxLength={80}
        placeholder="Dhoondein…" className="min-h-12 w-full rounded-xl border border-line bg-paper pl-10 pr-3 outline-none focus:border-berseem" />
    </label>
    {focused && !value && <div className="mt-2 flex flex-wrap gap-2" aria-label="Misali alfaaz">{examples.map((example) => <button key={example} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange(example)} className="min-h-11 rounded-full border border-line bg-paper px-3 text-xs font-semibold text-muted hover:bg-ground">{example}</button>)}</div>}
  </div>;
}

type SummaryChip = { text: string; Icon: SettingsIcon; tone?: string };

function SectionSummary({ items }: { items: SummaryChip[] }) {
  return <span className="flex min-w-0 flex-wrap gap-1.5">{items.map(({ text, Icon, tone = "text-muted" }, index) => <span key={`${text}-${index}`} className={`inline-flex max-w-full items-center gap-1 rounded-full bg-ground px-2 py-1 text-[11px] font-semibold ${tone}`}><Icon width={14} height={14} /><span className="truncate">{text}</span></span>)}</span>;
}

function SectionTile({ section, summary, onClick }: { section: SectionConfig; summary: SummaryChip[]; onClick: () => void }) {
  const Icon = section.Icon;
  return <button type="button" onClick={onClick} className="group flex min-h-36 min-w-0 flex-col items-start rounded-2xl border border-line bg-paper p-3 text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:border-berseem/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi motion-reduce:transition-none sm:min-h-40 sm:p-4">
    <span className={`grid size-11 shrink-0 place-items-center rounded-2xl ${section.soft} ${section.color}`}><Icon width={24} height={24} /></span>
    <span className="mt-2 line-clamp-2 font-display text-sm font-bold leading-5 text-ink sm:text-base">{section.title}</span>
    <span className="mt-auto max-w-full pt-2"><SectionSummary items={summary} /></span>
  </button>;
}

function SettingField({ icon: Icon, children }: { icon: SettingsIcon; children: React.ReactNode }) {
  return <span className="flex items-center gap-2"><Icon width={17} height={17} className="shrink-0 text-settings-farm" />{children}</span>;
}

function BetaBadge() {
  return <span className="inline-flex shrink-0 items-center rounded-full border border-line bg-ground px-2 py-0.5 text-[10px] font-bold uppercase leading-4 tracking-wide text-muted">Beta</span>;
}

function LanguageSection() {
  const { locale, setLocale, retryLoad, isReady, isSaving, saveError, loadError, translate } = useLanguage();
  const [saved, setSaved] = useState(false);
  const choose = async (next: Locale) => {
    if (next === locale) return;
    setSaved(false); await setLocale(next); setSaved(true);
  };
  return <section className="grid gap-4" aria-labelledby="language-heading">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 id="language-heading" className="font-display text-lg font-bold">{translate("language.title")}</h3><BetaBadge /><InfoTip label="Zabaan ki maloomat">{translate("language.description")}</InfoTip></div>
    <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">App ki zabaan</legend>
      {(["roman-urdu", "english"] as const).map((option) => <label key={option} className={`relative flex min-h-32 cursor-pointer items-center gap-4 rounded-2xl border-2 p-4 font-semibold transition-colors duration-150 focus-within:ring-2 focus-within:ring-haldi ${locale === option ? "border-settings-farm bg-settings-farm-soft text-settings-farm" : "border-line bg-paper hover:bg-ground"}`}>
        <input type="radio" name="user-locale" value={option} checked={locale === option} disabled={!isReady || isSaving} onChange={() => void choose(option)} className="size-5 accent-settings-farm" />
        <span aria-hidden="true" className="grid size-16 shrink-0 place-items-center rounded-2xl bg-paper font-display text-2xl font-bold">{option === "english" ? "EN" : "Aa"}</span>
        <span className="min-w-0 flex-1"><span className="block font-display text-lg">{option === "english" ? "English" : "Roman Urdu"}</span><span className="text-sm font-normal text-muted">{option === "english" ? "App in English" : "Roman Urdu app"}</span></span>
        {locale === option && <CheckIcon className="shrink-0" aria-label="Chuni hui zabaan" />}
      </label>)}
    </fieldset>
    {!isReady && <div role="status" className="grid gap-2" aria-label={translate("language.loading")}><div className="h-8 w-36 animate-pulse rounded-lg bg-ground motion-reduce:animate-none" /><div className="h-20 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" /></div>}
    {isSaving && <p role="status" className="text-sm text-muted">{translate("language.saving")}</p>}
    {saved && !isSaving && !saveError && <p role="status" className="text-sm text-berseem-deep">{translate("language.saved")}</p>}
    {loadError && <div role="alert" className="flex items-start gap-2 rounded-xl border border-udhaar bg-udhaar-soft p-3 text-sm text-udhaar"><WarningIcon className="shrink-0" /><span className="flex-1">{translate("language.loadError")}</span><button type="button" onClick={retryLoad} className="min-h-11 rounded-lg border border-udhaar px-3 font-semibold">Dobara koshish</button></div>}
    {saveError && <p role="alert" className="text-sm text-udhaar">{translate("language.error")}</p>}
  </section>;
}

function BackupStatus({ lastBackupAt, reminderSupported }: { lastBackupAt: string | null | undefined; reminderSupported: boolean }) {
  const age = backupAge(lastBackupAt);
  const color = !reminderSupported ? "text-settings-reminders border-settings-reminders/30 bg-settings-reminders-soft/55" : age === null ? "text-udhaar border-udhaar/30 bg-udhaar-soft/50" : age <= 7 ? "text-settings-accounts border-settings-accounts/30 bg-settings-accounts-soft/45" : "text-settings-reminders border-settings-reminders/30 bg-settings-reminders-soft/55";
  let backupDay = "";
  if (lastBackupAt && Number.isFinite(new Date(lastBackupAt).getTime())) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(lastBackupAt));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    backupDay = `${values.year}-${values.month}-${values.day}`;
  }
  const label = !reminderSupported ? "Reminder abhi band hai" : age === null ? "Backup nahi liya" : age === 0 ? "Aaj backup liya" : `${age} din pehle`;
  const hue = !reminderSupported ? "#b87800" : age === null ? "#a3302a" : age <= 7 ? "#1f7a6c" : "#b87800";
  const arc = !reminderSupported ? 68 : age === null ? 82 : age <= 7 ? 100 : 68;
  return <section className={`settings-backup-card settings-card flex min-w-0 flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 ${color}`} aria-labelledby="backup-health-title">
    <span role="img" aria-label={`Backup health: ${label}`} className="settings-backup-ring grid size-24 shrink-0 place-items-center rounded-full p-2" style={{ "--settings-backup-color": hue, "--settings-backup-target": `${arc}%` } as React.CSSProperties}><span className="grid size-full place-items-center rounded-full bg-white"><CloudIcon width={34} height={34} /></span></span>
    <span className="min-w-0 flex-1"><span className="inline-flex items-center gap-2 rounded-full bg-current/10 px-3 py-1 text-xs font-bold"><WarningIcon width={16} height={16} />{label}</span><strong id="backup-health-title" className="mt-2 block font-display text-xl font-bold">Apne farm ki mukammal copy rakhein</strong><span className="mt-1 block text-sm text-muted">{reminderSupported ? `Har hafte aik dafa · aakhri backup: ${backupDay ? formatDay(backupDay) : "kabhi nahi"}` : "Backup ki tareekh yaad rakhne ka feature abhi dastiyab nahi."}</span><span className="block text-xs text-muted">Yeh download reminder hai; restore ka button filhal mojood nahi.</span></span>
    <FileTypeBadge ext="JSON" className="hidden size-12 shrink-0 sm:block" />
    <BackupActionButton />
    <InfoTip label="Backup ki maloomat">Mukammal JSON copy ko mehfooz jagah rakhein. Yeh browser handoff ka waqt record karta hai; file rakhne ya restore hone ki tasdeeq nahi karta.</InfoTip>
  </section>;
}

function DataSection({ lastBackupAt, backupReminderSupported }: { lastBackupAt: string | null | undefined; backupReminderSupported: boolean }) {
  return <div className="grid min-w-0 gap-4">
    <BackupStatus lastBackupAt={lastBackupAt} reminderSupported={backupReminderSupported} />
    <AnimalImportSection landing />
    <div className="settings-data-columns grid min-w-0 gap-4 xl:grid-cols-2">
      <div className="settings-card min-w-0 overflow-hidden p-4 sm:p-5"><ExportPanel initialMode="reports" /></div>
      <ImportPreviewSection />
    </div>
    <details className="settings-card min-w-0 p-4 sm:p-5">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-settings-reminders-soft text-settings-reminders"><BookIcon /></span><span className="min-w-0 flex-1"><strong className="block">Purana Khata / janwar record</strong><span className="block text-sm text-muted">Pichlay saalon ka history archive</span></span><span className="rounded-xl border border-line px-3 py-2 text-sm font-semibold">Kholein</span></summary>
      <div className="mt-4 border-t border-line pt-4"><HistoricalImportSection /></div>
    </details>
    <div className="settings-data-links grid gap-3 sm:grid-cols-2">
      <Link href="/history/" className="flex min-h-20 items-center gap-3 rounded-2xl border border-settings-data-soft bg-paper p-4 font-semibold text-settings-data hover:bg-settings-data-soft"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-settings-data-soft"><BookIcon /></span><span className="min-w-0 flex-1"><span className="block">Purana record</span><span className="block text-xs font-normal text-muted">Import ki hui history</span></span><span className="ml-auto inline-flex items-center gap-1 rounded-full bg-ground px-2 py-1 text-xs" aria-hidden="true">Dekhein <ArrowRightIcon width={14} height={14} /></span></Link>
      <div className="rounded-2xl border border-line bg-paper p-3"><ConnectionCheckSection /></div>
    </div>
  </div>;
}

function FarmFields({ draft, setDraft, pending, logoSupported, showOwnerPhoto }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean; logoSupported: boolean; showOwnerPhoto: boolean }) {
  const logoInput = useRef<HTMLInputElement>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const rate = Number(draft.default_milk_rate) || 0;
  const total = Math.round(rate * 90 * 100) / 100;
  const sampleFooter = draft.whatsapp_footer.trim();
  const changeLogo = async (file: File | undefined) => {
    if (!file || !logoSupported || logoBusy) return;
    setLogoError(""); setLogoBusy(true);
    try { setDraft("farm_logo_data", await compressFarmLogo(file)); }
    catch (error) { setLogoError(friendlyError(error)); }
    finally { setLogoBusy(false); }
  };
  return <div className="settings-farm-layout grid min-w-0 gap-5">
    <div className="grid min-w-0 content-start gap-5">
      <article className="settings-farm-logo-card settings-card flex min-w-0 flex-wrap items-center gap-4 p-4 sm:p-5">
        <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-line bg-ground p-2">{draft.farm_logo_data ? <Image src={draft.farm_logo_data} alt="Farm ka logo" width={64} height={64} unoptimized loading="eager" className="size-16 object-contain" /> : <LogoMark size={64} title="Farm ka logo" />}</span>
        <div className="settings-farm-logo-copy min-w-0 flex-1"><h3 className="font-display text-lg font-bold">Farm ka logo</h3><p className="text-sm text-muted">Bill, receipt aur PDF ke upar</p><p className="mt-1 text-xs text-muted">{logoSupported ? "PNG, JPG ya WebP · 5 MB tak" : "Farm logo save karne ki sahulat abhi dastiyab nahi."}</p></div>
        <input ref={logoInput} data-testid="farm-logo-file" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={!logoSupported || pending || logoBusy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void changeLogo(file); }} />
        <button type="button" disabled={!logoSupported || pending || logoBusy} onClick={() => logoInput.current?.click()} className="settings-farm-logo-action inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-paper px-4 font-semibold transition-colors hover:bg-ground disabled:cursor-not-allowed disabled:opacity-50"><ImageUpIcon width={18} height={18} />{logoBusy ? "Logo tayyar ho raha hai…" : "Badlein"}</button>
        <button type="button" aria-label="Farm logo hata dein" title="Logo hata dein" disabled={!logoSupported || pending || logoBusy || !draft.farm_logo_data} onClick={() => { if (window.confirm("Farm ka logo hatakar app ka default logo rakh dein?")) setDraft("farm_logo_data", null); }} className="settings-farm-logo-action grid min-h-11 min-w-11 place-items-center rounded-xl border border-line text-muted transition-colors hover:bg-udhaar-soft hover:text-udhaar disabled:cursor-not-allowed disabled:opacity-40"><TrashIcon width={18} height={18} /></button>
        {logoError && <p role="alert" className="w-full text-sm text-udhaar">Logo tabdeel nahi hua: {logoError}</p>}
      </article>
      {showOwnerPhoto && <AdminProfilePhoto />}
      <div className="settings-farm-fields-grid grid min-w-0 gap-4">
        <label className="min-w-0 font-semibold"><SettingField icon={BarnIcon}>Farm ka naam</SettingField><input required maxLength={120} disabled={pending} placeholder="Farm ka naam" value={draft.farm_name} onChange={(event) => setDraft("farm_name", event.target.value)} className={inputClass} /></label>
        <label className="min-w-0 font-semibold"><SettingField icon={PeopleIcon}>Maalik ka naam</SettingField><input maxLength={120} disabled={pending} placeholder="Maalik ka naam" value={draft.owner_name} onChange={(event) => setDraft("owner_name", event.target.value)} className={inputClass} /></label>
        <label className="min-w-0 font-semibold"><SettingField icon={PhoneIcon}>Contact number</SettingField><input type="tel" inputMode="tel" disabled={pending} placeholder="03xxxxxxxxx (optional)" value={draft.contact_phone} onChange={(event) => setDraft("contact_phone", event.target.value)} className={inputClass} /><span className="mt-1 block text-xs font-normal text-muted">Bill aur receipt par nazar aayega.</span></label>
        <NumberStepper id="settings-rate" label="Doodh ka rate" icon={TagIcon} value={draft.default_milk_rate} min={0.01} max={99_999_999.99} step={0.01} suffix="Rs/L" disabled={pending} onChange={(value) => setDraft("default_milk_rate", value)} />
        <label className="settings-farm-whatsapp min-w-0 font-semibold"><SettingField icon={WhatsappIcon}>WhatsApp bill paigham</SettingField><input maxLength={300} disabled={pending} placeholder="Bill ke neeche paigham" value={draft.whatsapp_footer} onChange={(event) => setDraft("whatsapp_footer", event.target.value)} className={inputClass} /><span className="mt-1 block text-xs font-normal text-muted">Bill aur receipt ke akhir mein yahi paigham aayega.</span></label>
      </div>
    </div>
    <aside className="min-w-0 pb-20 lg:pb-0" aria-label="Live WhatsApp bill preview" aria-live="polite">
      <div className="mb-3 flex justify-center"><span className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[#e7f5ed] px-3 text-sm font-bold text-[#12804b]"><WhatsappIcon width={18} height={18} />Customer ko aisa dikhega</span></div>
      <div data-testid="settings-phone-preview" className="settings-phone mx-auto flex w-full max-w-[18rem] flex-col rounded-[2.65rem] border-[9px] border-[#18181b] bg-[#18181b] p-[3px] shadow-[0_22px_46px_rgba(16,24,40,.24)]">
        <div data-testid="settings-phone-screen" className="flex min-h-[34rem] flex-col overflow-hidden rounded-[2.15rem] bg-[#f6f1e8]">
          <div className="relative flex min-h-8 items-center justify-between bg-[#075E54] px-5 pt-1 text-[10px] font-bold text-white"><span>9:41</span><span aria-hidden="true" className="absolute left-1/2 top-1/2 h-3.5 w-[4.4rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#071b19]" /><span aria-hidden="true" className="flex items-center gap-1.5"><span>▮▮▮</span><span>◕</span><span className="rounded-sm border border-white/80 px-1">100</span></span></div>
          <div className="flex min-h-[4.2rem] items-center gap-3 bg-[#075E54] px-4 text-white"><BackIcon width={20} height={20} /><span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-berseem-deep">{draft.farm_logo_data ? <Image src={draft.farm_logo_data} alt="" width={28} height={28} unoptimized loading="eager" className="size-7 object-contain" /> : <LogoMark size={28} />}</span><span className="min-w-0 flex-1"><strong className="block truncate leading-5">{draft.farm_name.trim() || "Aap ki farm"}</strong><span className="text-xs text-white/75">Business account</span></span><PhoneIcon width={19} height={19} /></div>
          <div className="flex flex-1 flex-col justify-end gap-4 bg-[radial-gradient(#e3d9ca_1px,transparent_1px)] bg-[length:14px_14px] p-3">
            <span className="mx-auto rounded-full bg-white/80 px-3 py-1 text-xs text-muted">{formatMonth(todayPK())}</span>
            <article className="ml-auto w-[92%] rounded-2xl rounded-tr-md bg-[#D9FDD3] p-3 shadow-sm">
              <div className="flex items-center gap-3 rounded-xl bg-[#c8efc2] p-2.5"><FileTypeBadge ext="PDF" className="size-10 shrink-0" /><span className="min-w-0"><strong className="block truncate text-sm">{draft.farm_name.trim() || "Farm"} bill.pdf</strong><span className="text-xs text-muted">Misali bill · PDF</span></span></div>
              <p className="mt-2 font-display font-bold">{draft.farm_name.trim() || "Aap ki farm"} — {formatMonth(todayPK())}</p>
              <p className="text-sm">Doodh: 90 L × Rs {rate.toLocaleString("en-PK")}</p>
              <p className="text-sm"><strong>Kul: Rs {total.toLocaleString("en-PK")}</strong></p>
              {sampleFooter && <p className="mt-1 whitespace-pre-wrap text-sm">{sampleFooter}</p>}
              <span className="mt-2 flex justify-end gap-1 text-[11px] text-[#536058]">9:41 <CheckIcon width={15} height={15} className="text-[#53BDEB]" /></span>
            </article>
          </div>
          <div className="flex min-h-14 items-center gap-2 bg-[#f0f2f4] px-3"><span aria-hidden="true" className="h-9 flex-1 rounded-full bg-white" /><span data-testid="settings-phone-send" aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-[#00a884] text-white shadow-sm"><SendIcon width={19} height={19} /></span></div>
        </div>
      </div>
    </aside>
  </div>;
}

function MilkFields({ draft, setDraft, pending, noonEnabled, noonLoading, noonError, noonSaving, onNoonChange, onNoonRetry }: {
  draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean;
  noonEnabled: boolean; noonLoading: boolean; noonError: string; noonSaving: boolean; onNoonChange: (value: boolean) => void; onNoonRetry: () => void;
}) {
  const threshold = Number(draft.milk_drop_threshold_percent) || 5;
  const rows = [
    { name: "Subah", icon: SunriseIcon },
    { name: "Dopehr", icon: SunIcon },
    { name: "Shaam", icon: MoonIcon },
  ];
  return <div className="grid gap-4">
    <div className="grid gap-3 sm:grid-cols-3">{rows.map(({ name, icon: Icon }) => <article key={name} className="flex min-h-24 items-center justify-between gap-3 rounded-2xl border border-settings-milk-soft bg-paper p-4">
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-settings-milk-soft text-settings-milk"><Icon /></span><div><p className="font-bold">{name}</p><p className="text-xs text-muted">{name === "Dopehr" ? "Din mein 3 dafaa" : "Hamesha chalu"}</p></div></div>
      {name === "Dopehr" ? <Switch label="Dopehr shift" checked={noonEnabled} disabled={noonLoading || !!noonError || noonSaving} onChange={onNoonChange} /> : <span className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-settings-accounts-soft px-2.5 text-xs font-bold text-settings-accounts"><CheckIcon width={15} height={15} /><LockIcon width={14} height={14} />Hamesha</span>}
    </article>)}</div>
    {noonLoading && !noonError && <div role="status" aria-label="Dopehr rule load ho raha hai" className="h-12 animate-pulse rounded-xl bg-ground motion-reduce:animate-none" />}
    {noonSaving && <p role="status" className="flex items-center gap-2 text-sm text-settings-milk"><ClockIcon width={17} height={17} />Dopehr rule save ho raha hai</p>}
    {noonError && <div role="alert" className="flex items-start gap-2 rounded-xl border border-udhaar bg-udhaar-soft p-3 text-sm text-udhaar"><WarningIcon className="shrink-0" /><span className="flex-1">Dopehr rule nahi mila: {noonError}</span><button type="button" onClick={onNoonRetry} className="min-h-11 rounded-lg border border-udhaar px-3 font-semibold">Dobara koshish</button></div>}
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-settings-milk-soft bg-settings-milk-soft/40 p-4">
      <div role="img" aria-label={`Din ke 3 doodh shifts; dopehr ${noonEnabled ? "chalu" : "band"}`} className="grid size-20 shrink-0 place-items-center rounded-full p-2" style={{ background: `conic-gradient(from -90deg, #2f5577 0deg 118deg, #e0e9f1 118deg 122deg, ${noonEnabled ? "#2d6a39" : "#aab4ad"} 122deg 238deg, #e0e9f1 238deg 242deg, #2f5577 242deg 360deg)` }}><span className="grid size-full place-items-center rounded-full bg-paper text-settings-milk"><ClockIcon width={28} height={28} /></span></div>
      <div className="min-w-0 flex-1"><p className="font-bold">Din ke auqaat</p><div className="mt-1 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-settings-milk-soft px-2 py-1 text-settings-milk">Subah</span><span className={`rounded-full px-2 py-1 ${noonEnabled ? "bg-settings-accounts-soft text-settings-accounts" : "bg-ground text-muted"}`}>Dopehr {noonEnabled ? "chalu" : "band"}</span><span className="rounded-full bg-settings-milk-soft px-2 py-1 text-settings-milk">Shaam</span></div></div>
    </div>
    <div className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><NumberStepper id="milk-drop-threshold" label="Doodh kami alert" value={draft.milk_drop_threshold_percent} min={5} max={80} suffix="%" disabled={pending} onChange={(value) => setDraft("milk_drop_threshold_percent", value)} /><InfoTip label="Alert kaise chalta hai">Har shift ka doodh pichhlay 7 darj din se milta hai. Khali din ginti mein nahi aate. Purana record nahi badalta; naya rule aaj se lagta hai.</InfoTip></div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-ground" role="progressbar" aria-label="Alert ki had" aria-valuemin={5} aria-valuemax={80} aria-valuenow={threshold}><span className="block h-full rounded-full bg-settings-reminders transition-[width] duration-150 motion-reduce:transition-none" style={{ width: `${Math.min(100, Math.max(6.25, threshold / 80 * 100))}%` }} /></div>
      <div className="mt-4 flex h-20 items-end gap-2 rounded-xl bg-ground px-3 pb-3 pt-2" role="img" aria-label={`Saat din ki misaal; aaj ka doodh threshold ${threshold} feesad kam hai`}>
        {[72, 82, 68, 88, 76, 80, Math.max(12, 80 - threshold)].map((height, index) => <span key={index} className={`flex-1 rounded-t-md ${index === 6 ? "bg-udhaar" : "bg-settings-milk"}`} style={{ height: `${height}%` }} />)}
      </div>
      <p className="mt-1 flex justify-between text-xs text-muted"><span>6 darj din</span><span className="font-semibold text-udhaar">Aaj</span></p>
    </div>
  </div>;
}

function BreedingFields({ draft, setDraft, pending, canManageMastitis }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean; canManageMastitis: boolean }) {
  const icons: SettingsIcon[] = [StethoscopeIcon, StethoscopeIcon, PauseIcon, BabyIcon, StarIcon];
  const captions = ["din baad", "ultrasound ke baad", "din baad", "din baad", "bachhay ke baad"];
  const shortLabels: Record<string, string> = { ultrasound_days: "Ultrasound", checkup_days: "Checkup", dry_off_days: "Khushk", calving_days: "Bachha", fresh_days: "Fresh" };
  const ultrasound = Number(draft.ultrasound_days) || 0;
  const checkupEnd = ultrasound + (Number(draft.checkup_days) || 0);
  const dryOff = Number(draft.dry_off_days) || 0;
  const calving = Number(draft.calving_days) || 0;
  const fresh = Number(draft.fresh_days) || 0;
  const cycleEnd = Math.max(1, calving + fresh);
  const boundaries = [0, ultrasound, checkupEnd, dryOff, calving, cycleEnd];
  const phases = ["Tekka", "Checkup tak", "Gaabhan", "Khushk", "Fresh"];
  const phaseTones = ["#e8c1d2", "#f1d6e2", "#f4e4c3", "#f0d39f", "#cde1c9"];
  const phaseWidths = boundaries.slice(1).map((point, index) => Math.max(0, point - boundaries[index]));
  const chronologyIssue = checkupEnd > dryOff || dryOff > calving;
  return <div className="grid gap-5">
    <div className="flex items-center gap-2 text-sm font-semibold text-settings-breeding"><InfoTip label="Purani entries"><p>Yeh tabdeeliyan sirf nayi nasl kashi entries par lagengi. Purani tareekhein nahi badlengin.</p></InfoTip><span>Nayi entries par asar</span></div>
    <section className="settings-card min-w-0 p-4 sm:p-5" aria-labelledby="breeding-timeline-title">
      <header className="mb-4 flex flex-wrap items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-settings-breeding-soft text-settings-breeding"><HeartIcon /></span><div className="min-w-0 flex-1"><h3 id="breeding-timeline-title" className="font-display text-lg font-bold">Tekke se fresh tak</h3><p className="text-sm text-muted">Har marhala ke din — sirf nayi entries par lagu</p></div><span className="rounded-full bg-settings-breeding-soft px-3 py-2 text-xs font-bold text-settings-breeding">Purani tareekhein nahi badlengi</span></header>
      <div className="settings-breeding-timeline-container min-w-0">
      <div data-testid="settings-breeding-timeline" className="settings-breeding-timeline relative grid min-w-0 gap-y-3">
        <div aria-hidden="true" className="settings-breeding-timeline__line pointer-events-none absolute bg-gradient-to-r from-[#6d806e] via-[#b03a6a] via-45% to-[#2f5577]" />
        <article data-breeding-step className="settings-breeding-step relative grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
          <span className="settings-breeding-step__icon z-10 row-span-2 grid size-10 place-items-center rounded-full border-2 border-muted bg-paper text-muted"><SyringeIcon /></span>
          <p className="min-w-0 self-center font-display font-bold">Tekka</p><p className="text-xs text-muted">Din 0 · Shuru</p>
        </article>
        {breedingFields.map((field, index) => {
          const Icon = icons[index];
          const tone = index < 2 ? "text-settings-breeding border-settings-breeding" : index === 2 ? "text-settings-reminders border-settings-reminders" : index === 3 ? "text-settings-farm border-settings-farm" : "text-settings-milk border-settings-milk";
          return <article key={field.key} data-breeding-step className="settings-breeding-step relative grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
            <span className={`settings-breeding-step__icon z-10 row-span-2 grid size-10 place-items-center rounded-full border-2 bg-paper ${tone}`}><Icon /></span>
            <p className="min-w-0 self-center font-display font-bold">{shortLabels[field.key]}</p>
            <div data-breeding-step-control className="min-w-0"><NumberStepper compact id={`breeding-${field.key}`} label={`${shortLabels[field.key]} ke din`} value={draft[field.key]} min={field.min} max={field.max} disabled={pending} onChange={(value) => setDraft(field.key, value)} /></div>
            <p className="settings-breeding-step__caption text-xs text-muted">{captions[index]}</p>
          </article>;
        })}
      </div>
      </div>
    </section>
    <section className="settings-card min-w-0 p-4 sm:p-5" aria-labelledby="breeding-cycle-title">
      <header className="mb-4 flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-berseem-soft text-berseem"><ChartIcon /></span><div><h3 id="breeding-cycle-title" className="font-display text-lg font-bold">Aik cycle ka naqsha</h3><p className="text-sm text-muted">Din 0 se {cycleEnd} tak — tabdeeli yahan nazar aayegi</p></div></header>
      <div data-testid="settings-breeding-gantt" role="img" aria-label={`Cycle phases: ${phases.map((phase, index) => `${phase} ${phaseWidths[index]} din`).join(", ")}`} className="min-w-0">
        <div className="flex min-h-12 overflow-hidden rounded-xl" aria-hidden="true">{phases.map((phase, index) => <div key={phase} className="flex min-w-0 items-center justify-center border-r-2 border-white px-1 text-center text-xs font-bold text-[#4d493f] transition-[flex-basis] duration-300 motion-reduce:transition-none" style={{ flexBasis: `${Math.max(0, phaseWidths[index] / cycleEnd * 100)}%`, backgroundColor: phaseTones[index] }}>{phase}</div>)}</div>
        <div className="relative mt-1 flex justify-between text-xs tabular-nums text-muted"><span>0</span>{boundaries.slice(1, -1).map((day, index) => <span key={`${day}-${index}`} className="absolute -translate-x-1/2" style={{ left: `${day / cycleEnd * 100}%` }}>{day}</span>)}<span>{cycleEnd}</span></div>
      </div>
      {chronologyIssue && <p role="alert" className="mt-3 rounded-xl bg-haldi-soft p-3 text-sm font-semibold text-haldi-ink">Cycle ke din tartib mein rakhein: Ultrasound + checkup, khushk honay se pehle; aur khushk din, bachhay se pehle.</p>}
    </section>
    <div className="grid gap-4 sm:grid-cols-2">
      <NumberStepper id="breeding-reminder-days" label="Nasl kashi reminder" icon={BellIcon} value={draft.reminder_days} min={1} max={30} suffix="din pehle" disabled={pending} onChange={(value) => setDraft("reminder_days", value)} />
      <NumberStepper id="calving-reminder-days" label="Bachhay ka reminder" icon={BabyIcon} value={draft.calving_reminder_days} min={1} max={60} suffix="din pehle" disabled={pending} onChange={(value) => setDraft("calving_reminder_days", value)} />
    </div>
    {canManageMastitis && <section className="settings-card grid min-w-0 gap-2 p-4 sm:max-w-xl sm:p-5" aria-labelledby="mastitis-window-heading">
      <h3 id="mastitis-window-heading" className="font-display font-bold">Sehat · Mastitis repeat alert</h3>
      <NumberStepper id="mastitis-repeat-window-days" label="Mastitis dobara window" icon={StethoscopeIcon} value={draft.mastitis_repeat_window_days} min={7} max={120} suffix="din" disabled={pending} onChange={(value) => setDraft("mastitis_repeat_window_days", value)} />
      <p className="text-sm text-muted">Is muddat mein do non-void case hon to repeat alert dikhayega. Nasl kashi reminder is se alag hai.</p>
    </section>}
  </div>;
}

function ReminderFields({ draft, setDraft, pending, isOwner }: { draft: SettingsDraft; setDraft: (key: keyof SettingsDraft, value: SettingsDraft[keyof SettingsDraft]) => void; pending: boolean; isOwner: boolean }) {
  const adjustment = Number(draft.hijri_date_adjustment);
  const hijriToday = estimatedHijriDate(todayPK(), adjustment);
  const nextGyarhwin = nextGyarhwinDate(todayPK(), adjustment);
  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-settings-reminders-soft bg-settings-reminders-soft/60 p-4">
      <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-paper text-settings-reminders"><MoonIcon /></span><div><p className="font-bold">Gyarhwin reminder</p><p className="text-sm text-muted">Hijri 9, 10, 11</p></div></div>
      <Switch label="Gyarhwin ki yaad-dihani" checked={draft.gyarhwin_reminder_enabled} disabled={pending} onChange={(value) => setDraft("gyarhwin_reminder_enabled", value)} />
    </div>
    <section className="rounded-2xl border border-line bg-paper p-4" aria-labelledby="hijri-adjustment-heading">
      <h3 id="hijri-adjustment-heading" className="flex items-center gap-2 font-semibold"><CalendarIcon className="text-settings-reminders" />Hijri din</h3>
      <div role="group" aria-label="Hijri tareekh adjustment" className="mt-3 grid grid-cols-5 gap-2">{[-2, -1, 0, 1, 2].map((days) => <button type="button" key={days} disabled={pending} aria-pressed={adjustment === days} onClick={() => setDraft("hijri_date_adjustment", String(days))} className={`min-h-12 rounded-xl border px-2 font-bold ${adjustment === days ? "border-settings-reminders bg-settings-reminders text-white" : "border-line bg-paper text-ink hover:bg-settings-reminders-soft"}`}>{days > 0 ? `+${days}` : days} din</button>)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><p className="flex min-h-20 items-center gap-3 rounded-xl bg-settings-reminders-soft p-3 text-sm"><MoonIcon className="shrink-0 text-settings-reminders" /><span><span className="block text-xs text-muted">Aaj ka Hijri andaza</span><strong>{formatHijriDate(hijriToday)}</strong></span></p><p className="flex min-h-20 items-center gap-3 rounded-xl bg-settings-reminders-soft p-3 text-sm"><CalendarIcon className="shrink-0 text-settings-reminders" /><span><span className="block text-xs text-muted">Agli Gyarhwin</span><strong>Agli Gyarhwin: {nextGyarhwin ? formatDay(nextGyarhwin) : "—"}</strong></span></p></div>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted"><InfoTip label="Hijri andaza">Yeh tabular Hijri andaza hai. Pakistan ka Ruet-e-Hilal elaan aik din ka farq rakh sakta hai. Adjustment sirf is andazay ko badalta hai.</InfoTip><span>Andaza · Ruet-e-Hilal se milayein</span></p>
    </section>
    <section className="rounded-2xl border border-line bg-paper p-4">
      <h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold"><MoonIcon className="shrink-0 text-settings-reminders" />Eid ki tareekhein<BetaBadge /></h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2"><div className="font-semibold"><div className="flex min-h-11 items-center justify-between gap-2"><label htmlFor="eid-fitr-date"><SettingField icon={StarIcon}>Eid ul Fitr</SettingField></label><DateFormatHint kind="date" optional /></div><DateInput id="eid-fitr-date" label="Eid ul Fitr ka pehla din" required={false} disabled={pending} value={draft.eid_fitr_start_date} onChange={(value) => setDraft("eid_fitr_start_date", value)} /></div><div className="font-semibold"><div className="flex min-h-11 items-center justify-between gap-2"><label htmlFor="eid-adha-date"><SettingField icon={MoonIcon}>Eid ul Adha</SettingField></label><DateFormatHint kind="date" optional /></div><DateInput id="eid-adha-date" label="Eid ul Adha ka pehla din" required={false} disabled={pending} value={draft.eid_adha_start_date} onChange={(value) => setDraft("eid_adha_start_date", value)} /></div></div>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted"><InfoTip label="Eid date">Sirf pehla din save karein. Us se teen din tak Eid reminder card nazar aata hai.</InfoTip><span>Eid card · 3 din</span><a href="https://mora.gov.pk/LatestNews" target="_blank" rel="noopener noreferrer" className="font-semibold text-settings-reminders underline">Ruet-e-Hilal</a></p>
    </section>
    <section className="rounded-2xl border border-line bg-paper p-4" aria-labelledby="inventory-expiry-warning-heading">
      <h3 id="inventory-expiry-warning-heading" className="flex items-center gap-2 font-semibold"><WarningIcon className="text-settings-reminders" />Inventory miyaad ka alert</h3>
      <p className="mt-1 text-sm text-muted">Batch ki miyaad se kitne din pehle alert aaye. Had 1 se 180 din tak hai.</p>
      <label className="mt-3 block max-w-sm text-sm font-semibold">Pehle se alert (din)
        <input aria-label="Inventory expiry alert days" type="number" min={1} max={180} step={1} required disabled={pending || !isOwner}
          value={draft.inventory_expiry_warning_days} onChange={(event) => setDraft("inventory_expiry_warning_days", event.target.value)}
          className={inputClass} />
      </label>
      {!isOwner && <p className="mt-2 text-xs text-muted">Yeh setting sirf farm owner badal sakta hai.</p>}
    </section>
  </div>;
}

export default function SettingsPage() {
  const { translate } = useLanguage();
  const settings = useQuery({ queryKey: ["settings"], queryFn: ({ signal }) => getSettingsWithLogoWithSignal(signal), retry: 1, retryDelay: 750 });
  return <>
    <PageHeader title={<span className="inline-flex items-center gap-2"><SettingsIcon className="text-settings-farm" />{translate("settings.title")}</span>} action={<span data-testid="settings-owner-avatar" aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-berseem-deep font-display font-bold text-white sm:hidden">{ownerInitials(settings.data?.owner_name)}</span>} />
    <Body className="settings-workspace grid min-w-0 gap-4 pb-5">
      {settings.isPending && <div role="status" aria-label="Settings load ho rahi hain" className="grid gap-3 rounded-2xl border border-line bg-paper p-4"><div className="h-8 w-40 animate-pulse rounded-lg bg-ground motion-reduce:animate-none" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><div className="h-28 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" /><div className="h-28 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" /><div className="h-28 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" /><div className="h-28 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" /></div></div>}
      {settings.isError && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-udhaar bg-udhaar-soft p-4 text-udhaar"><WarningIcon className="mt-0.5 shrink-0" /><div className="min-w-0 flex-1"><p className="font-bold">Settings nahi khulin</p><p className="text-sm">{friendlyError(settings.error)}</p><button type="button" onClick={() => void settings.refetch()} className="mt-2 min-h-11 rounded-xl border border-udhaar px-3 font-semibold">Dobara koshish</button></div></div>}
      {settings.data && <SettingsWorkspace initialSettings={settings.data} />}
      <footer className="border-t border-line pt-4 text-center text-sm text-muted"><CodingMovesCredit /></footer>
    </Body>
  </>;
}

function SettingsWorkspace({ initialSettings }: { initialSettings: LoadedFarmSettings }) {
  const { translate } = useLanguage();
  const access = useFarmAccess();
  const accessibleSections = useMemo(() => SECTIONS.filter((section) => section.id !== "team" || access.role === "admin"), [access.role]);
  const client = useQueryClient();
  const settings = { data: initialSettings, isPending: false };
  const accountPreview = useQuery({ queryKey: ["settings-accounts", 0, ""], queryFn: ({ signal }) => getAccountsPage(0, 20, "", signal), retry: 1, retryDelay: 750 });
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: ({ signal }) => getMonthLocksWithSignal(signal), retry: false });
  const [draft, setDraft] = useState<SettingsDraft>(() => makeDraft(initialSettings));
  const [baseline, setBaseline] = useState<SettingsDraft>(() => makeDraft(initialSettings));
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const [navIndicator, setNavIndicator] = useState<{ top: number; height: number } | null>(null);
  const [search, setSearch] = useState("");
  const [validation, setValidation] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [logoutPending, setLogoutPending] = useState(false);
  const [noonDraft, setNoonDraft] = useState<boolean | null>(null);
  const noonQuery = useQuery({ queryKey: ["noon-enabled"], queryFn: ({ signal }) => requestWithTimeout(async (requestSignal) => {
    const { data, error } = await getSupabase().rpc("noon_enabled_on", { p_date: todayPK() }).abortSignal(requestSignal);
    if (error) throw error;
    return data;
  }, signal), retry: 1, retryDelay: 750 });
  const noonMutation = useMutation({
    mutationFn: (enabled: boolean) => requestWithTimeout(async (signal) => {
      const { data, error } = await getSupabase().rpc("set_noon_milk", { p_enabled: enabled }).abortSignal(signal);
      if (error) throw error;
      return data;
    }),
    onSuccess: (enabled) => { client.setQueryData(["noon-enabled"], enabled); setNoonDraft(null); void client.invalidateQueries({ queryKey: ["farm-data"] }); void client.invalidateQueries({ queryKey: ["settings"] }); },
    onError: () => { setNoonDraft(null); void client.invalidateQueries({ queryKey: ["noon-enabled"] }); },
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

  const sectionFromUrl = useCallback(() => {
    const value = new URL(window.location.href).searchParams.get("section");
    return value && sectionIds.has(value as SectionId) && (value !== "team" || access.role === "admin") ? value as SectionId : null;
  }, [access.role]);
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
      const desktop = window.matchMedia?.("(min-width: 1024px)").matches ?? false;
      if (desktop && remembered && accessibleSections.some((section) => section.id === remembered)) {
        const id = remembered as SectionId;
        setActiveSection(id); writeUrl(id, true);
      }
    } catch { /* Opening Settings still works when browser storage is unavailable. */ }
  }, [access.role, accessibleSections, sectionFromUrl]);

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
  }, [access.role, baseline, sectionFromUrl]);

  const requestedActiveId = activeSection ?? (isDesktop ? "farm" : null);
  const activeId = requestedActiveId && accessibleSections.some((section) => section.id === requestedActiveId) ? requestedActiveId : (isDesktop ? "farm" : null);
  const active = accessibleSections.find((item) => item.id === activeId) ?? null;
  const mutation = useMutation({
    mutationFn: (values: Omit<FarmSettings, "id">) => updateSettings(values, initialSettings.backup_reminder_supported !== false),
    onSuccess: (saved) => {
      const next = makeDraft(saved); setDraft(next); setBaseline(next); setValidation("");
      client.setQueryData(["settings"], saved);
      if (saved.farm_logo_supported !== false) setFarmPdfLogo(saved.farm_logo_data ?? null);
      void client.invalidateQueries({ queryKey: ["farm-data"] }); void client.invalidateQueries({ queryKey: ["herd-alerts"] });
      void client.invalidateQueries({ queryKey: ["mastitis-repeat-alerts"] }); void client.invalidateQueries({ queryKey: ["mastitis-repeat-top-alerts"] });
      void client.invalidateQueries({ queryKey: ["mastitis-quarter-summary"] });
    },
    onError: () => { void client.invalidateQueries({ queryKey: ["settings"] }); },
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
  const logout = async () => {
    if (logoutPending || !window.confirm("Kya aap app se bahar nikalna chahte hain?")) return;
    setLogoutError("");
    setLogoutPending(true);
    try {
      const supabase = getSupabase();
      const auth = supabase.auth;
      const { data, error: sessionError } = await auth.getSession();
      if (sessionError) throw sessionError;
      if (!data.session) return;
      const response = await requestWithTimeout((signal) => fetch(
        `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "")}/auth/v1/logout?scope=others`,
        {
          method: "POST",
          headers: {
            apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
            Authorization: `Bearer ${data.session.access_token}`,
          },
          signal,
        },
      ), undefined, undefined, "AUTH_SIGNOUT_TIMEOUT");
      if (!response.ok) throw new Error("AUTH_SIGNOUT_FAILED");
      const { error: localError } = await requestWithTimeout(() => auth.signOut({ scope: "local" }), undefined, undefined, "AUTH_SIGNOUT_TIMEOUT");
      if (localError) throw localError;
    } catch (error) {
      // A failed remote revoke leaves the current session available for retry.
      // A failed local sign-out clears this browser's session by design.
      try {
        const { data } = await getSupabase().auth.getSession();
        if (data.session) setLogoutError(friendlyError(error));
      } catch {
        setLogoutError(friendlyError(error));
      }
    } finally {
      setLogoutPending(false);
    }
  };
  const matching = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return accessibleSections.filter((section) => !term || `${section.title} ${section.description} ${section.keywords.join(" ")}`.toLocaleLowerCase().includes(term));
  }, [accessibleSections, search]);
  useEffect(() => {
    const nav = desktopNavRef.current;
    if (!nav || !isDesktop || !activeId) { setNavIndicator(null); return; }
    const update = () => {
      const button = nav.querySelector<HTMLElement>(`[data-settings-section="${activeId}"]`);
      if (!button) { setNavIndicator(null); return; }
      const navBounds = nav.getBoundingClientRect();
      const buttonBounds = button.getBoundingClientRect();
      setNavIndicator({ top: buttonBounds.top - navBounds.top + nav.scrollTop, height: buttonBounds.height });
    };
    const frame = requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    window.addEventListener("resize", update);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", update); };
  }, [activeId, isDesktop, matching.length]);
  const backup = settings.data?.last_backup_at ?? null;
  const accountCount = accountPreview.data?.count;
  const statusMonths = [todayPK().slice(0, 7), ...recentClosedMonths(todayPK()).slice(0, 11)];
  const closedCount = locks.data?.filter((item) => statusMonths.includes(item.month.slice(0, 7))).length;
  const summaryFor = (id: SectionId): SummaryChip[] => {
    if (!settings.data) return [{ text: "Load ho raha hai", Icon: ClockIcon }];
    if (id === "farm") return [
      { text: settings.data.farm_name || "Farm ka naam", Icon: BarnIcon, tone: "text-settings-farm" },
      { text: `Rs ${settings.data.default_milk_rate}/L`, Icon: TagIcon, tone: "text-settings-farm" },
    ];
    if (id === "language") return [{ text: translate("language.romanUrdu"), Icon: LanguagesIcon, tone: "text-settings-language" }];
    if (id === "milk") return [
      { text: "3 shifts", Icon: CanIcon, tone: "text-settings-milk" },
      { text: `Alert ${settings.data.milk_drop_threshold_percent}%`, Icon: WarningIcon, tone: "text-settings-reminders" },
    ];
    if (id === "breeding") return [
      { text: `Ultrasound ${settings.data.ultrasound_days}`, Icon: StethoscopeIcon, tone: "text-settings-breeding" },
      { text: `Bachha ${settings.data.calving_days}`, Icon: BabyIcon, tone: "text-settings-breeding" },
    ];
    if (id === "reminders") return [
      { text: settings.data.gyarhwin_reminder_enabled ? "Gyarhwin chalu" : "Gyarhwin band", Icon: MoonIcon, tone: settings.data.gyarhwin_reminder_enabled ? "text-settings-accounts" : "text-muted" },
      { text: `Agli ${formatDay(nextGyarhwinDate(todayPK(), settings.data.hijri_date_adjustment) ?? todayPK())}`, Icon: CalendarIcon, tone: "text-settings-reminders" },
    ];
    if (id === "accounts") return [{ text: accountCount === undefined ? "Accounts" : `${accountCount} ${accountCount === 1 ? "account" : "accounts"}`, Icon: WalletIcon, tone: "text-settings-accounts" }];
    if (id === "month") return [
      { text: closedCount === undefined ? "12 maheenay" : `${closedCount} band`, Icon: LockIcon, tone: "text-settings-month" },
      { text: formatMonth(`${todayPK().slice(0, 7)}-01`), Icon: CalendarIcon, tone: "text-settings-accounts" },
    ];
    if (id === "team") return [{ text: "Team aur ijazat", Icon: PeopleIcon, tone: "text-settings-accounts" }];
    if (initialSettings.backup_reminder_supported === false) return [{ text: "Migration darkar", Icon: CloudIcon, tone: "text-settings-reminders" }];
    const age = backupAge(backup);
    return [{ text: age === null ? "Kabhi nahi" : age > 7 ? `${age} din pehle` : age === 0 ? "Aaj backup" : `${age} din pehle`, Icon: CloudIcon, tone: age === null ? "text-udhaar" : age > 7 ? "text-settings-reminders" : "text-settings-accounts" }];
  };
  const groups = GROUPS.map((group) => ({ name: group, sections: matching.filter((section) => section.group === group) })).filter((group) => group.sections.length > 0);
  const content = activeId ? <>
    {activeId === "farm" && <FarmFields draft={draft} setDraft={setField} pending={mutation.isPending} logoSupported={initialSettings.farm_logo_supported !== false} showOwnerPhoto={access.role === "admin"} />}
    {activeId === "language" && <LanguageSection />}
    {activeId === "milk" && <MilkFields draft={draft} setDraft={setField} pending={mutation.isPending} noonEnabled={noonDraft ?? noonQuery.data ?? false} noonLoading={noonQuery.isPending || noonQuery.isError} noonError={noonQuery.isError ? friendlyError(noonQuery.error) : noonMutation.isError ? friendlyError(noonMutation.error) : ""} noonSaving={noonMutation.isPending} onNoonChange={(value) => { if (!noonMutation.isPending) { setNoonDraft(value); noonMutation.reset(); noonMutation.mutate(value); } }} onNoonRetry={() => { noonMutation.reset(); void noonQuery.refetch(); }} />}
    {activeId === "breeding" && <BreedingFields draft={draft} setDraft={setField} pending={mutation.isPending} canManageMastitis={access.role === "admin"} />}
    {activeId === "reminders" && <ReminderFields draft={draft} setDraft={setField} pending={mutation.isPending} isOwner={access.role === "admin"} />}
    {activeId === "accounts" && <AccountsPanel />}
    {activeId === "month" && <MonthCloseSection />}
    {activeId === "team" && access.role === "admin" && <TeamAssistantsSection />}
    {activeId === "data" && <DataSection lastBackupAt={backup} backupReminderSupported={initialSettings.backup_reminder_supported !== false} />}
  </> : null;

  return <>
        <div className="settings-workspace-grid grid min-w-0 gap-4">
          <aside className={`${activeId && !isDesktop ? "hidden" : "grid"} settings-workspace-aside min-w-0 gap-4`} aria-label="Settings sections">
            <SettingsSearch value={search} onChange={setSearch} />
            {isDesktop && <nav ref={desktopNavRef} className="settings-section-nav relative grid gap-4" aria-label="Settings menu">
              {navIndicator && activeId && <span aria-hidden="true" data-testid="settings-nav-indicator" className="settings-nav-indicator absolute left-0 top-0 z-10 w-1 rounded-full" style={{ top: navIndicator.top, height: navIndicator.height, backgroundColor: `var(--color-settings-${activeId})` }} />}
              {groups.map((group) => <div key={group.name}><h3 className="mb-1 px-2 text-xs font-bold uppercase tracking-wide text-muted">{group.name}</h3><ul className="grid gap-1">{group.sections.map((section) => { const Icon = section.Icon; const current = activeId === section.id; return <li key={section.id}><button type="button" data-settings-section={section.id} onClick={() => chooseSection(section.id)} aria-current={current ? "page" : undefined} className={`relative flex min-h-[4rem] w-full items-center gap-3 rounded-xl border-l-4 border-transparent px-3 py-2 text-left transition-colors duration-150 ${current ? `${section.soft} ${section.color}` : "text-ink hover:bg-ground"}`}><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${section.soft} ${section.color}`}><Icon width={21} height={21} /></span><span className="min-w-0 flex-1"><span className="block truncate font-bold">{section.title}</span><span className="mt-1 block"><SectionSummary items={summaryFor(section.id)} /></span></span><ChevronRightIcon aria-hidden="true" width={18} height={18} className="text-muted" /></button></li>; })}</ul></div>)}{!matching.length && <p role="status" className="rounded-xl bg-ground p-4 text-sm text-muted">Koi setting nahi mili.</p>}</nav>}
            {!isDesktop && <div>{groups.map((group) => <section key={group.name} className="mt-4"><h2 className="mb-2 font-display text-base font-bold">{group.name}</h2><div className="grid grid-cols-2 gap-3">{group.sections.map((section) => <SectionTile key={section.id} section={section} summary={summaryFor(section.id)} onClick={() => chooseSection(section.id)} />)}</div></section>)}{process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && !activeSection && <button type="button" onClick={logout} disabled={logoutPending} aria-busy={logoutPending} className="mt-4 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-settings-month-soft bg-paper px-4 font-bold text-settings-month disabled:opacity-60">{logoutPending ? <ClockIcon /> : <SignOutIcon />}{logoutPending ? "Bahar nikal rahe hain…" : "Bahar niklein"}</button>}{!matching.length && <p role="status" className="mt-4 rounded-xl bg-paper p-5 text-center text-muted">Koi setting nahi mili.</p>}</div>}
            {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && isDesktop && <button type="button" onClick={logout} disabled={logoutPending} aria-busy={logoutPending} className="flex min-h-12 items-center gap-3 rounded-xl border border-settings-month-soft px-3 font-semibold text-settings-month hover:bg-settings-month-soft disabled:opacity-60">{logoutPending ? <ClockIcon /> : <SignOutIcon />}{logoutPending ? "Bahar nikal rahe hain…" : "Bahar niklein"}</button>}
            {logoutError && <p role="alert" className="text-sm text-udhaar">Bahar nahi niklay: {logoutError}</p>}
          </aside>

          {active && <section className={`${!activeId || (!isDesktop && !activeSection) ? "hidden" : "grid"} min-w-0 overflow-hidden rounded-2xl border border-line bg-paper shadow-sm`} aria-labelledby="active-settings-title">
            {!isDesktop && <div className="flex min-h-14 items-center gap-2 border-b border-line px-3"><button type="button" onClick={() => chooseSection(null)} aria-label="Settings tiles par wapas" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line"><BackIcon /></button><span className={`grid size-9 place-items-center rounded-xl ${active.soft} ${active.color}`}><active.Icon width={21} height={21} /></span><h2 id="active-settings-title" className="min-w-0 flex-1 truncate font-display text-lg font-bold">{active.title}</h2></div>}
            <header className={`border-b border-line p-4 sm:p-5 ${isDesktop ? "" : "hidden"}`}><div className="flex items-center gap-3"><span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${active.soft} ${active.color}`}><active.Icon width={29} height={29} /></span><div className="min-w-0"><h2 id="active-settings-title" className="font-display text-2xl font-bold">{active.title}</h2><p className="text-sm text-muted">{active.description}</p></div></div></header>
            <div key={activeId} data-testid="settings-active-content" className="settings-active-content min-w-0 p-4 sm:p-5"><SettingsSectionBoundary key={activeId} section={active.title}>{content}</SettingsSectionBoundary></div>
            {activeId && EDITABLE_SECTIONS.has(activeId) && <form data-testid="settings-save-bar" onSubmit={(event) => { event.preventDefault(); save(); }} className="sticky bottom-[calc(4.3rem+env(safe-area-inset-bottom))] z-10 grid gap-2 border-t border-line bg-paper/95 p-3 shadow-[0_-8px_20px_-16px_rgba(0,0,0,.5)] backdrop-blur lg:bottom-0 lg:grid-cols-[1fr_auto_auto] lg:items-center lg:px-5">
              <div className="min-w-0 text-sm"><p role="status" aria-live="polite" className={`flex items-center gap-2 truncate font-semibold ${dirty ? "text-settings-reminders" : "text-settings-accounts"}`}>{dirty ? <WarningIcon width={17} height={17} /> : <CheckIcon width={17} height={17} />}{dirty ? "Tabdeeli save nahi hui" : mutation.isSuccess ? "Settings save ho gayi" : "Sab tabdeeliyan save hain"}</p>{validation && <p role="alert" className="text-udhaar">{validation}</p>}{mutation.isError && <p role="alert" className="text-udhaar">Save nahi hua: {friendlyError(mutation.error)}</p>}</div>
              <button type="button" disabled={!dirty || mutation.isPending} onClick={() => { if (baseline) setDraft(baseline); setValidation(""); mutation.reset(); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 font-semibold disabled:opacity-45"><BackIcon width={18} height={18} />Wapas</button>
              <button disabled={!dirty || mutation.isPending || settings.isPending} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-settings-farm px-5 font-bold text-white disabled:opacity-50">{mutation.isPending ? <ClockIcon width={18} height={18} /> : <SaveIcon width={18} height={18} />}{mutation.isPending ? "Save ho raha hai…" : "Save karein"}</button>
            </form>}
          </section>}
        </div>
  </>;
}
