"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { BackIcon, BookIcon, ChartIcon, PeopleIcon, BoxesIcon, CanIcon, CoinsIcon, CowIcon, HeartIcon, HomeIcon, ReportIcon, SettingsIcon, SignOutIcon, WalletIcon } from "./icons";
import { useQuery } from "@tanstack/react-query";
import { getSettings } from "@/lib/settings";
import { getSupabase } from "@/lib/supabase";
import { formatDay, todayPK } from "@/lib/dates";
import { CalendarIcon } from "./InventoryIcons";
import LogoMark from "./LogoMark";
import SubscriptionNotice from "./SubscriptionNotice";
import PdfPreviewHost from "./PdfPreviewHost";
import InventoryAlertBar from "./InventoryAlertBar";
import { can, useFarmAccess } from "@/lib/farm-access";
import { changeAssistantPin, validateNewPin, validatePin } from "@/lib/assistant-auth";
import { useLanguage } from "./LanguageProvider";
import { MastitisRepeatTopWarning } from "./MastitisRepeatTopWarning";

const NAV = [
  { href: "/", key: "nav.home", Icon: HomeIcon, permission: "dashboard.view" },
  { href: "/janwar/", key: "nav.animals", Icon: CowIcon, permission: "animals.view" },
  { href: "/doodh/", key: "nav.milk", Icon: CanIcon, permission: "milk.view" },
  { href: "/khata/", key: "nav.khata", Icon: BookIcon, permission: "customers.view" },
  { href: "/galla/", key: "nav.galla", Icon: CoinsIcon, permission: "galla.view" },
  { href: "/kharcha/", key: "nav.expenses", Icon: WalletIcon, permission: "expenses.view" },
  { href: "/inventory/", key: "nav.inventory", Icon: BoxesIcon, permission: "inventory.view" },
  { href: "/breeding/", key: "nav.breeding", Icon: HeartIcon, permission: "animals.view" },
  { href: "/workers/", key: "nav.workers", Icon: PeopleIcon, permission: "workers.view" },
  { href: "/reports/", key: "nav.reports", Icon: ReportIcon, permission: "reports.view" },
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href.replace(/\/$/, "")));

const SIDEBAR_WIDTH_KEY = "dairy-sidebar-width";
const SIDEBAR_DEFAULT_WIDTH = 288;
const SIDEBAR_MIN_WIDTH = 224;
const SIDEBAR_MAX_WIDTH = 420;
const clampSidebarWidth = (value: number) => Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(value)));

const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

function assistantRoutePermission(path: string) {
  const clean = path.replace(/\/$/, "") || "/";
  if (clean === "/") return "dashboard.view";
  if (clean.startsWith("/janwar")) return "animals.view";
  if (clean.startsWith("/breeding")) return "animals.view";
  if (clean.startsWith("/doodh")) return "milk.view";
  if (clean.startsWith("/inventory")) return "inventory.view";
  if (clean.startsWith("/workers")) return "workers.view";
  if (clean.startsWith("/khata")) return "customers.view";
  if (clean.startsWith("/galla")) return "galla.view";
  if (clean.startsWith("/kharcha")) return "expenses.view";
  if (clean.startsWith("/reports")) return "reports.view";
  if (clean.startsWith("/settings") || clean.startsWith("/history")) return "settings.view";
  return "dashboard.view";
}

function AssistantPinButton() {
  const [open, setOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    const issue = validatePin(currentPin) ?? validateNewPin(newPin);
    if (issue) { setError(issue); return; }
    if (newPin !== confirmPin) { setError("Naya PIN dono jagah aik jaisa likhein."); return; }
    setBusy(true); setError("");
    try { await changeAssistantPin(currentPin, newPin); setOpen(false); setCurrentPin(""); setNewPin(""); setConfirmPin(""); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : "PIN save nahi hua."); }
    finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-xl px-2 text-left text-sm font-semibold text-berseem hover:bg-berseem-soft">PIN badlein</button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="PIN badlein" className="fixed inset-0 z-[70] grid place-items-center bg-ink/40 p-4">
          <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="w-full max-w-sm rounded-2xl bg-paper p-5 shadow-xl">
            <h2 className="font-display text-xl font-bold">Apna PIN badlein</h2>
            <p className="mt-1 text-sm text-muted">4 digit ka naya PIN sirf aap ko maloom ho.</p>
            <div className="mt-4 grid gap-3">
              <label className="font-semibold">Maujooda PIN<input autoFocus required inputMode="numeric" maxLength={4} type="password" value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 4))} className="mt-1 min-h-11 w-full rounded-xl border border-line px-3" /></label>
              <label className="font-semibold">Naya PIN<input required inputMode="numeric" maxLength={4} type="password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} className="mt-1 min-h-11 w-full rounded-xl border border-line px-3" /></label>
              <label className="font-semibold">Naya PIN dobara<input required inputMode="numeric" maxLength={4} type="password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} className="mt-1 min-h-11 w-full rounded-xl border border-line px-3" /></label>
              {error && <p role="alert" className="text-sm text-udhaar">{error}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => setOpen(false)} disabled={busy} className="min-h-11 flex-1 rounded-xl border border-line font-semibold">Cancel</button>
                <button disabled={busy} className="min-h-11 flex-1 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">{busy ? "Save ho raha hai…" : "PIN save karein"}</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { translate, locale } = useLanguage();
  const access = useFarmAccess();
  const path = usePathname() || "/";
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  const isSettingsPage = path === "/settings" || path.startsWith("/settings/");
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => isSettingsPage);
  const sidebarBeforeSettings = useRef<boolean | null>(null);
  useEffect(() => {
    if (isSettingsPage) {
      if (sidebarBeforeSettings.current === null) {
        sidebarBeforeSettings.current = sidebarCollapsed;
        setSidebarCollapsed(true);
      }
    } else if (sidebarBeforeSettings.current !== null) {
      setSidebarCollapsed(sidebarBeforeSettings.current);
      sidebarBeforeSettings.current = null;
    }
    // Capture the user's current app-menu preference only when entering/leaving Settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Sidebar state is intentionally sampled at route transition.
  }, [isSettingsPage]);
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    if (isSettingsPage) sidebarBeforeSettings.current = next;
  };
  // Start with the server-safe width, then restore the user's saved preference
  // after hydration. Reading storage during initial render makes Next retain the
  // server default on a full reload.
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
  const [breedingOpen, setBreedingOpen] = useState(() => path.startsWith("/breeding"));
  const toggleSidebar = () => setSidebarCollapsed((value) => {
    const next = !value;
    // While Settings temporarily manages the sidebar, a deliberate user toggle
    // becomes the state that should be restored on the next route.
    if (isSettingsPage) sidebarBeforeSettings.current = next;
    return next;
  });
  useEffect(() => {
    const restore = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
        const saved = stored === null ? Number.NaN : Number(stored);
        if (Number.isFinite(saved)) setSidebarWidth(clampSidebarWidth(saved));
      } catch { /* The default width remains available when storage is unavailable. */ }
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);
  const [isNavigating, setIsNavigating] = useState(true);
  const [stagingNoticeVisible, setStagingNoticeVisible] = useState(true);
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
    navigationTimer.current = setTimeout(() => {
      setIsNavigating(false);
      navigationTimer.current = null;
    }, 250);

    return () => {
      if (navigationTimer.current) clearTimeout(navigationTimer.current);
      navigationTimer.current = null;
    };
  }, [path]);

  const updateSidebarWidth = (value: number) => {
    const next = clampSidebarWidth(value);
    setSidebarWidth(next);
    try { window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(next)); }
    catch { /* Resizing still works for this visit when storage is unavailable. */ }
  };

  const beginSidebarResize = (startEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (startEvent.button !== 0) return;
    startEvent.preventDefault();
    const onMove = (event: PointerEvent) => updateSidebarWidth(event.clientX);
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd, { once: true });
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 16;
    if (event.key === "ArrowLeft") { event.preventDefault(); updateSidebarWidth(sidebarWidth - step); }
    if (event.key === "ArrowRight") { event.preventDefault(); updateSidebarWidth(sidebarWidth + step); }
    if (event.key === "Home") { event.preventDefault(); updateSidebarWidth(SIDEBAR_MIN_WIDTH); }
    if (event.key === "End") { event.preventDefault(); updateSidebarWidth(SIDEBAR_MAX_WIDTH); }
  };

  const showNavigation = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.currentTarget.target === "_blank") return;
    const destination = new URL(href, window.location.href);
    const currentPath = path.replace(/\/$/, "") || "/";
    const destinationPath = destination.pathname.replace(/\/$/, "") || "/";
    if (destination.origin !== window.location.origin || (destinationPath === currentPath && destination.search === window.location.search && destination.hash === window.location.hash)) return;
    if (currentPath === "/settings" && destinationPath !== "/settings" && document.documentElement.dataset.settingsDirty === "true" && !window.confirm("Tabdeeli save nahi hui. Kya aap usay chhor kar aagay jana chahte hain?")) {
      event.preventDefault();
      return;
    }

    setIsNavigating(true);
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
    navigationTimer.current = setTimeout(() => {
      setIsNavigating(false);
      navigationTimer.current = null;
    }, 10_000);
  };

  const inventory = path.replace(/\/$/, "") === "/inventory";
  const collapsed = sidebarCollapsed;
  const localizedNav = NAV.map((item) => ({ ...item, label: translate(item.key) }));
  const visibleNav = localizedNav.filter((item) => can(access, item.permission));
  const mobileNav = visibleNav.filter(({ href }) => href !== "/breeding/");
  const routeAllowed = can(access, assistantRoutePermission(path));
  const desktopNav = inventory ? [
    ...visibleNav.filter(({ href }) => href !== "/galla/" && href !== "/kharcha/").map((item) =>
      item.href === "/" ? { ...item, label: translate("nav.home") } :
      item.href === "/khata/" ? { ...item, Icon: WalletIcon } :
      item.href === "/reports/" ? { ...item, Icon: ChartIcon } : item),
    ...(can(access, "settings.view") ? [{ href: "/settings/", label: "Settings", Icon: SettingsIcon, permission: "settings.view" }] : []),
  ] : visibleNav;
  const contentWidth = inventory || sidebarCollapsed ? "max-w-none" : "max-w-[1536px]";

  return (
    <div className="min-h-dvh lg:flex">
      {/* Laptop: side menu */}
  <aside style={{ width: sidebarCollapsed ? 64 : sidebarWidth }} className={`hidden transition-[width] duration-300 ease-out motion-reduce:transition-none lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:flex-col lg:border-r lg:py-6 lg:border-line lg:bg-paper lg:flex ${sidebarCollapsed ? "lg:px-2" : "lg:px-4"}`}>
        <div className={`flex items-start pb-6 ${inventory && !sidebarCollapsed ? "justify-start gap-2 border-b border-line px-2" : sidebarCollapsed ? "justify-center" : "justify-between gap-2 px-3"}`}>
          {!collapsed && <div className="flex min-w-0 items-center gap-2">
            <LogoMark size={36} />
            <div className="min-w-0 max-w-full">
              <div className="truncate font-display text-base font-bold leading-tight" title={settings.data?.farm_name || "Dairy Farm"}>{settings.data?.farm_name || "Dairy Farm"}</div>
              <div className="text-xs text-muted">{translate("shell.bookkeeping")}</div>
            </div>
          </div>}
          <button
            type="button"
            aria-label={sidebarCollapsed ? "Menu dikhayein" : "Menu chhupayein"}
            aria-expanded={!sidebarCollapsed}
            aria-controls="desktop-main-nav"
            title={sidebarCollapsed ? "Menu dikhayein" : "Menu chhupayein"}
            onClick={toggleSidebar}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-line text-berseem hover:bg-berseem-soft"
          >
            <BackIcon width={18} height={18} className={sidebarCollapsed ? "rotate-180" : undefined} />
          </button>
        </div>
        <nav id="desktop-main-nav" aria-label="Main" className={collapsed ? "hidden" : `flex flex-col gap-1 ${inventory ? "mt-3" : ""}`}>
          {desktopNav.map(({ href, label, Icon }) => {
            const on = isActive(path, href);
            if (href === "/breeding/") {
              const dashboardActive = path.replace(/\/$/, "") === "/breeding";
              return <div key={href} className="rounded-xl">
              <div className={`flex min-h-11 items-center rounded-xl ${dashboardActive ? "bg-berseem text-white" : "text-muted hover:bg-ground hover:text-ink"}`}>
                <Link href={href} onClick={(event) => { setBreedingOpen(true); showNavigation(event, href); }} aria-current={dashboardActive ? "page" : undefined} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-[15px] font-semibold"><Icon className="nav-icon" />{label}</Link>
                <button type="button" aria-label="Breeding & AI submenu" aria-expanded={breedingOpen || on} onClick={() => setBreedingOpen((open) => !open)} className="grid min-h-11 min-w-11 place-items-center rounded-xl hover:bg-paper"><BackIcon width={16} className={breedingOpen || on ? "-rotate-90" : "rotate-180"} /></button>
              </div>
              {(breedingOpen || on) && <div className="ml-5 mt-1 grid border-l border-line pl-3 text-sm">
                {[
                  ["/breeding/new/", locale === "roman-urdu" ? "Nayi Breeding Entry" : "New Breeding Entry"], ["/breeding/calendar/", locale === "roman-urdu" ? "Calendar aur Alerts" : "Calendar & Alerts"], ["/breeding/history/", locale === "roman-urdu" ? "Purani History" : "Past History"], ["/breeding/settings/", "Breeding Settings"],
                ].map(([subHref, subLabel]) => <Link key={subHref} href={subHref} onClick={(event) => showNavigation(event, subHref)} aria-current={isActive(path, subHref) ? "page" : undefined} className={`min-h-10 whitespace-nowrap rounded-lg px-3 py-2 font-medium ${isActive(path, subHref) ? "bg-berseem-soft text-berseem-deep" : "text-muted hover:text-ink"}`}>{subLabel}</Link>)}
              </div>}
            </div>;
            }
            return (
              <Link
                key={href}
                href={href}
                onClick={(event) => showNavigation(event, href)}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${on ? "bg-berseem-soft text-berseem-deep" : "text-muted hover:bg-ground hover:text-ink"}`}
              >
                <Icon className="nav-icon" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className={`mt-auto flex flex-col gap-2 ${sidebarCollapsed ? "items-center" : "px-3"}`}>
          {access.role === "assistant" && !sidebarCollapsed && <><p className="truncate px-2 text-sm font-semibold text-berseem-deep" title={access.name ?? "Super worker"}>⭐ {access.name ?? "Super worker"}</p><AssistantPinButton /></>}
          {!inventory && can(access, "settings.view") && <Link href="/settings/" onClick={(event) => showNavigation(event, "/settings/")} aria-label={translate("nav.settings")} aria-current={isActive(path, "/settings/") ? "page" : undefined} title={sidebarCollapsed ? "Settings · Farm ki tarteeb" : undefined} className={`flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 font-semibold ${isActive(path, "/settings/") ? "bg-berseem-soft text-berseem-deep" : "text-berseem hover:bg-berseem-soft"}`}>
            <SettingsIcon width={21} height={21} className="shrink-0" />
            {!sidebarCollapsed && <span className="min-w-0"><span className="block leading-5">Settings</span><span className="block text-xs font-normal text-muted">Farm ki tarteeb</span></span>}
          </Link>}
          {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && <button type="button" onClick={() => void getSupabase().auth.signOut()} aria-label={translate("nav.signOut")} title={sidebarCollapsed ? translate("nav.signOut") : undefined} className={`flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-berseem hover:bg-berseem-soft ${sidebarCollapsed ? "w-10 justify-center" : "px-2"}`}><SignOutIcon width={19} height={19} />{!sidebarCollapsed && translate("nav.signOut")}</button>}
          {!sidebarCollapsed && <p className="text-xs text-muted">{inventory ? translate("shell.bookkeeping") : translate("nav.farmAccounts")}</p>}
        </div>
        {!sidebarCollapsed && <div role="separator" aria-label="Sidebar ki chaudai badlein" aria-orientation="vertical" aria-valuemin={SIDEBAR_MIN_WIDTH} aria-valuemax={SIDEBAR_MAX_WIDTH} aria-valuenow={sidebarWidth} tabIndex={0} onPointerDown={beginSidebarResize} onKeyDown={resizeWithKeyboard} className="absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent hover:after:bg-berseem focus-visible:after:bg-berseem lg:block" />}
      </aside>

      <main className={`min-w-0 flex-1 pb-28 ${inventory ? "bg-ground lg:pb-0" : "lg:pb-12"}`}>
        {inventory && <header className="hidden h-[54px] items-center justify-end border-b border-line bg-paper px-[1.6vw] text-sm text-ink lg:flex">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2"><CalendarIcon width={19} height={19} />{hydrated && formatDay(todayPK())}</span>
            <details className="relative border-l border-[#d4dce1] pl-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold"><span className="grid size-8 place-items-center rounded-full bg-berseem text-white"><PeopleIcon width={18} height={18} /></span> {translate("nav.farmAccounts")} <BackIcon width={14} height={14} className="-rotate-90" /></summary>
              <div className="absolute right-0 z-10 grid min-w-40 rounded-lg border border-line bg-paper p-1 shadow-lg">
                <Link href="/galla/" className="p-3" onClick={(event) => showNavigation(event, "/galla/")}>{translate("nav.galla")}</Link>
                <Link href="/kharcha/" className="p-3" onClick={(event) => showNavigation(event, "/kharcha/")}>{translate("nav.expenses")}</Link>
                {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && <button type="button" onClick={() => void getSupabase().auth.signOut()} className="min-h-11 p-3 text-left">{translate("nav.signOut")}</button>}
              </div>
            </details>
          </div>
        </header>}
        {process.env.NEXT_PUBLIC_APP_ENV === "staging" && stagingNoticeVisible && <div role="status" className="flex items-center justify-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-semibold text-amber-950"><span>{translate("shell.demoWarning")}</span><button type="button" aria-label={translate("shell.closeDemoWarning")} onClick={() => setStagingNoticeVisible(false)} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-lg leading-none hover:bg-amber-100">×</button></div>}
        <div className="sticky top-0 z-40 flex flex-col">
          <MastitisRepeatTopWarning enabled={access.role === "admin" && can(access, "animals.view")} onNavigate={showNavigation} />
          {can(access, "inventory.view") && <InventoryAlertBar />}
        </div>
        {!isActive(path, "/settings/") && <div data-testid="mobile-farm-header" className="flex items-center gap-3 px-4 pt-2 lg:hidden"><div className="flex min-w-0 flex-1 items-center gap-2"><LogoMark size={32} /><span className="truncate font-display text-sm font-bold">{settings.data?.farm_name || "Dairy Farm"}</span></div>{can(access, "settings.view") && <Link data-testid="mobile-settings-shortcut" href="/settings/" onClick={(event) => showNavigation(event, "/settings/")} aria-label={translate("settings.open")} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line bg-paper px-3 text-berseem"><SettingsIcon width={20} height={20} /><span className="text-left"><span className="block text-sm font-bold leading-4">Settings</span><span className="block text-[10px] leading-3 text-muted">Farm ki tarteeb</span></span></Link>}</div>}
        <div className={`mx-auto w-full ${path.startsWith("/doodh") ? "max-w-none" : contentWidth} transition-[max-width] duration-300 motion-reduce:transition-none`}><SubscriptionNotice>{routeAllowed ? children : <section className="mx-auto max-w-lg p-8"><h1 className="font-display text-2xl font-bold">Is hissa ka access nahi hai</h1><p className="mt-2 text-muted">Farm admin se permission mangain. Aap ke Standard role mein yeh section shamil nahi hai.</p><Link href="/" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">Home par jayein</Link></section>}</SubscriptionNotice></div>
      </main>

      {/* Phone: bottom menu */}
      <nav
        aria-label="Main"
        style={{ gridTemplateColumns: `repeat(${mobileNav.length}, minmax(0, 1fr))` }}
        className="fixed inset-x-0 bottom-0 z-20 grid border-t border-line bg-paper/95 px-0.5 pt-1 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
      >
        {mobileNav.map(({ href, label, Icon }) => {
          const on = isActive(path, href);
          return (
            <Link
              key={href}
              href={href}
              onClick={(event) => showNavigation(event, href)}
              aria-label={label}
              title={label}
              aria-current={on ? "page" : undefined}
              className={`flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${on ? "text-berseem" : "text-muted"}`}
            >
              <span className={`flex h-7 w-9 items-center justify-center rounded-full ${on ? "bg-berseem-soft" : ""}`}>
                <Icon className="nav-icon" width={21} height={21} />
              </span>
              <span className="min-w-0 max-w-full truncate tracking-tight">{label}</span>
            </Link>
          );
        })}
      </nav>

      {isNavigating && <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-50 flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-2 text-xs font-semibold text-ink shadow-lg lg:bottom-4 lg:right-4">
        <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-berseem/25 border-t-berseem motion-reduce:animate-none" />
        <span>{translate("nav.loading")}</span>
      </div>}
      <PdfPreviewHost />
    </div>
  );
}
