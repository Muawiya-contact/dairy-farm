"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { BackIcon, BookIcon, ChartIcon, PeopleIcon, BoxesIcon, CanIcon, CoinsIcon, CowIcon, HomeIcon, ReportIcon, SettingsIcon, SignOutIcon, WalletIcon } from "./icons";
import { useQuery } from "@tanstack/react-query";
import { getSettings } from "@/lib/settings";
import { getSupabase } from "@/lib/supabase";
import { formatDay, todayPK } from "@/lib/dates";
import { CalendarIcon, MenuIcon } from "./InventoryIcons";
import LogoMark from "./LogoMark";
import SubscriptionNotice from "./SubscriptionNotice";
import PdfPreviewHost from "./PdfPreviewHost";

const NAV = [
  { href: "/", label: "Home", Icon: HomeIcon },
  { href: "/janwar/", label: "Janwar", Icon: CowIcon },
  { href: "/doodh/", label: "Doodh", Icon: CanIcon },
  { href: "/khata/", label: "Khata", Icon: BookIcon },
  { href: "/galla/", label: "Galla", Icon: CoinsIcon },
  { href: "/kharcha/", label: "Kharcha", Icon: WalletIcon },
  { href: "/inventory/", label: "Inventory", Icon: BoxesIcon },
  { href: "/reports/", label: "Reports", Icon: ReportIcon },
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

export default function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname() || "/";
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inventorySidebarCollapsed, setInventorySidebarCollapsed] = useState(false);
  // Start with the server-safe width, then restore the user's saved preference
  // after hydration. Reading storage during initial render makes Next retain the
  // server default on a full reload.
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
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

    setIsNavigating(true);
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
    navigationTimer.current = setTimeout(() => {
      setIsNavigating(false);
      navigationTimer.current = null;
    }, 10_000);
  };

  const inventory = path.replace(/\/$/, "") === "/inventory";
  const collapsed = inventory ? inventorySidebarCollapsed : sidebarCollapsed;
  const desktopNav = inventory ? [
    ...NAV.filter(({ href }) => href !== "/galla/" && href !== "/kharcha/").map((item) =>
      item.href === "/" ? { ...item, label: "Dashboard" } :
      item.href === "/khata/" ? { ...item, Icon: WalletIcon } :
      item.href === "/reports/" ? { ...item, Icon: ChartIcon } : item),
    { href: "/settings/", label: "Settings", Icon: SettingsIcon },
  ] : NAV;
  const contentWidth = inventory ? "max-w-none" : sidebarCollapsed ? "max-w-screen-2xl" : "max-w-5xl";

  return (
    <div className="min-h-dvh lg:flex">
      {/* Laptop: side menu */}
      <aside style={inventory ? undefined : { width: sidebarCollapsed ? 64 : sidebarWidth }} className={`hidden lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:flex-col lg:border-r lg:py-6 ${inventory ? "lg:border-[#0f513d] lg:bg-[linear-gradient(155deg,#135941,#0d4a37_68%,#206c4b)] lg:text-white lg:w-[clamp(172px,12.65vw,240px)] lg:px-2.5" : "lg:border-line lg:bg-paper"} ${inventory && collapsed ? "lg:hidden" : "lg:flex"} ${!inventory && (sidebarCollapsed ? "lg:px-2" : "lg:px-4")}`}>
        <div className={`flex items-start pb-6 ${inventory ? "justify-center border-b border-white/25 px-2" : sidebarCollapsed ? "justify-center" : "justify-between gap-2 px-3"}`}>
          {!collapsed && <div className={`flex min-w-0 items-center gap-2 ${inventory ? "w-full flex-col text-center" : ""}`}>
            <LogoMark size={inventory ? 65 : 36} />
            <div className="min-w-0 max-w-full">
              <div className={`truncate font-display font-bold leading-tight ${inventory ? "text-[clamp(14px,1.15vw,22px)] uppercase" : "text-base"}`} title={settings.data?.farm_name || "Dairy Farm"}>{settings.data?.farm_name || "Dairy Farm"}</div>
              <div className={`text-xs ${inventory ? "text-white/70" : "text-muted"}`}>Hisaab kitaab</div>
            </div>
          </div>}
          {!inventory && <button
            type="button"
            aria-label={sidebarCollapsed ? "Menu dikhayein" : "Menu chhupayein"}
            aria-expanded={!sidebarCollapsed}
            aria-controls="desktop-main-nav"
            title={sidebarCollapsed ? "Menu dikhayein" : "Menu chhupayein"}
            onClick={() => setSidebarCollapsed((value) => !value)}
            className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border border-line text-berseem hover:bg-berseem-soft"
          >
            <BackIcon width={18} height={18} className={sidebarCollapsed ? "rotate-180" : undefined} />
          </button>}
        </div>
        <nav id="desktop-main-nav" aria-label="Main" className={collapsed ? "hidden" : `flex flex-col gap-1 ${inventory ? "mt-3" : ""}`}>
          {desktopNav.map(({ href, label, Icon }) => {
            const on = isActive(path, href);
            return (
              <Link
                key={href}
                href={href}
                onClick={(event) => showNavigation(event, href)}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${inventory ? (on ? "bg-[#45966a] text-white" : "text-white/90 hover:bg-white/10") : on ? "bg-berseem-soft text-berseem-deep" : "text-muted hover:bg-ground hover:text-ink"}`}
              >
                <Icon className="nav-icon" />
                {label}
              </Link>
            );
          })}
        </nav>
        {!inventory && <div className={`mt-auto flex flex-col gap-2 ${sidebarCollapsed ? "items-center" : "px-3"}`}>
          <Link href="/settings/" onClick={(event) => showNavigation(event, "/settings/")} aria-label="Settings" aria-current={isActive(path, "/settings/") ? "page" : undefined} title="Settings" className="flex min-h-10 w-10 items-center justify-center rounded-xl text-berseem hover:bg-berseem-soft">
            <SettingsIcon width={19} height={19} />
          </Link>
          {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && <button type="button" onClick={() => void getSupabase().auth.signOut()} aria-label="Bahar niklein" title={sidebarCollapsed ? "Bahar niklein" : undefined} className={`flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-berseem hover:bg-berseem-soft ${sidebarCollapsed ? "w-10 justify-center" : "px-2"}`}><SignOutIcon width={19} height={19} />{!sidebarCollapsed && "Bahar niklein"}</button>}
          {!sidebarCollapsed && <p className="text-xs text-muted">Farm ka hisaab</p>}
        </div>}
        {!inventory && !sidebarCollapsed && <div role="separator" aria-label="Sidebar ki chaudai badlein" aria-orientation="vertical" aria-valuemin={SIDEBAR_MIN_WIDTH} aria-valuemax={SIDEBAR_MAX_WIDTH} aria-valuenow={sidebarWidth} tabIndex={0} onPointerDown={beginSidebarResize} onKeyDown={resizeWithKeyboard} className="absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent hover:after:bg-berseem focus-visible:after:bg-berseem lg:block" />}
        {inventory && <div className="mt-auto border-t border-white/20 px-2 pt-4 text-center text-sm text-white/75">Farm ka hisaab kitaab</div>}
      </aside>

      <main className={`min-w-0 flex-1 pb-28 ${inventory ? "bg-[#f7f9f8] lg:pb-0" : "lg:pb-12"}`}>
        {inventory && <header className="hidden h-[54px] items-center justify-between border-b border-[#e1e7e9] bg-[#edf1f3] px-[1.6vw] text-sm text-[#10241c] lg:flex">
          <button type="button" aria-label={collapsed ? "Menu dikhayein" : "Menu chhupayein"} aria-controls="desktop-main-nav" aria-expanded={!collapsed} onClick={() => setInventorySidebarCollapsed((value) => !value)} className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-lg text-[#10563b] hover:bg-white"><MenuIcon /></button>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2"><CalendarIcon width={19} height={19} />{hydrated && formatDay(todayPK())}</span>
            <details className="relative border-l border-[#d4dce1] pl-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold"><span className="grid size-8 place-items-center rounded-full bg-[#11613f] text-white"><PeopleIcon width={18} height={18} /></span> Farm khata <BackIcon width={14} height={14} className="-rotate-90" /></summary>
              <div className="absolute right-0 z-10 grid min-w-40 rounded-lg border border-line bg-paper p-1 shadow-lg">
                <Link href="/galla/" className="p-3" onClick={(event) => showNavigation(event, "/galla/")}>Galla</Link>
                <Link href="/kharcha/" className="p-3" onClick={(event) => showNavigation(event, "/kharcha/")}>Kharcha</Link>
                {process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true" && <button type="button" onClick={() => void getSupabase().auth.signOut()} className="min-h-11 p-3 text-left">Bahar niklein</button>}
              </div>
            </details>
          </div>
        </header>}
        {process.env.NEXT_PUBLIC_APP_ENV === "staging" && stagingNoticeVisible && <div role="status" className="flex items-center justify-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-semibold text-amber-950"><span>DEMO: yeh asli data nahi. Asli maloomat yahan na likhein.</span><button type="button" aria-label="Demo warning band karein" onClick={() => setStagingNoticeVisible(false)} className="flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full text-lg leading-none hover:bg-amber-100">×</button></div>}
        <div className="flex items-center gap-3 px-4 pt-2 lg:hidden"><div className="flex min-w-0 flex-1 items-center gap-2"><LogoMark size={32} /><span className="truncate font-display text-sm font-bold">{settings.data?.farm_name || "Dairy Farm"}</span></div><Link href="/settings/" onClick={(event) => showNavigation(event, "/settings/")} aria-label="Settings kholein" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-line bg-paper text-berseem"><SettingsIcon width={21} height={21} /></Link></div>
        <div className={`mx-auto w-full ${path.startsWith("/doodh") ? "max-w-none" : contentWidth} transition-[max-width] duration-300 motion-reduce:transition-none`}><SubscriptionNotice>{children}</SubscriptionNotice></div>
      </main>

      {/* Phone: bottom menu */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-8 border-t border-line bg-paper/95 px-0.5 pt-1 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
      >
        {NAV.map(({ href, label, Icon }) => {
          const on = isActive(path, href);
          return (
            <Link
              key={href}
              href={href}
              onClick={(event) => showNavigation(event, href)}
              aria-label={label === "Inventory" ? "Farm Inventory" : label}
              title={label === "Inventory" ? "Farm Inventory" : undefined}
              aria-current={on ? "page" : undefined}
              className={`flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${on ? "text-berseem" : "text-muted"}`}
            >
              <span className={`flex h-7 w-9 items-center justify-center rounded-full ${on ? "bg-berseem-soft" : ""}`}>
                <Icon className="nav-icon" width={21} height={21} />
              </span>
              <span className="truncate">{label === "Inventory" ? "Stock" : label}</span>
            </Link>
          );
        })}
      </nav>

      {isNavigating && <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-50 flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-2 text-xs font-semibold text-ink shadow-lg lg:bottom-4 lg:right-4">
        <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-berseem/25 border-t-berseem motion-reduce:animate-none" />
        <span>Page khul raha hai…</span>
      </div>}
      <PdfPreviewHost />
    </div>
  );
}
