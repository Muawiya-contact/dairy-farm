"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getInventoryAlerts, INVENTORY_ALERTS_QUERY_KEY, markInventoryAlertsSeen, readLocalInventoryAlertIds, writeLocalInventoryAlertIds, type InventoryAlert } from "@/lib/farm-inventory";

const quantity = (value: number | string | null | undefined) => (Number(value) || 0).toLocaleString("en-PK", { maximumFractionDigits: 3 });

const readySubscribe = () => () => {};
const readyClient = () => true;
const readyServer = () => false;
const emptyAlerts: InventoryAlert[] = [];
const alertHref = (itemId?: string) => `/inventory/?tab=batches${itemId ? `&item=${encodeURIComponent(itemId)}` : ""}`;

function alertDetail(alert: InventoryAlert) {
  if (alert.alert_kind === "out_of_stock") return `0 ${alert.base_unit} · Khatam`;
  if (alert.alert_kind === "expired_stock") return `${quantity(alert.expired_stock)} ${alert.base_unit} miyaad guzri`;
  if (alert.alert_kind === "expiry_soon") return `${quantity(alert.expiring_quantity)} ${alert.base_unit} · Miyaad ${alert.nearest_expiry ?? "qareeb"}`;
  return `${quantity(alert.usable_stock)} / ${quantity(alert.minimum_stock)} ${alert.base_unit}`;
}

export function InventoryStockPill() {
  const query = useQuery({ queryKey: INVENTORY_ALERTS_QUERY_KEY, queryFn: () => getInventoryAlerts(), staleTime: 15_000 });
  const alerts = query.data ?? emptyAlerts;
  const lowItems = new Set(alerts.filter((alert) => alert.alert_kind === "low_stock").map((alert) => alert.item_id)).size;
  const emptyItems = new Set(alerts.filter((alert) => alert.alert_kind === "out_of_stock").map((alert) => alert.item_id)).size;
  const lotsByItem = new Map<string, { expired: number; expiring: number }>();
  for (const alert of alerts) {
    const counts = lotsByItem.get(alert.item_id) ?? { expired: 0, expiring: 0 };
    counts.expired = Math.max(counts.expired, alert.expired_lots);
    counts.expiring = Math.max(counts.expiring, alert.expiring_lots);
    lotsByItem.set(alert.item_id, counts);
  }
  const expiredBatches = [...lotsByItem.values()].reduce((sum, count) => sum + count.expired, 0);
  const expiringBatches = [...lotsByItem.values()].reduce((sum, count) => sum + count.expiring, 0);
  if (query.isPending || query.isError || !alerts.length) return null;
  const urgent = alerts.some((alert) => alert.alert_kind === "expired_stock" || Number(alert.usable_stock) <= 0);
  const parts = [lowItems ? `${lowItems} items kam stock` : "", emptyItems ? `${emptyItems} items stock khatam` : "", expiredBatches ? `${expiredBatches} batch miyaad guzri` : "", expiringBatches ? `${expiringBatches} batch ki miyaad qareeb` : ""].filter(Boolean);
  return <Link href={alertHref()} className={`mt-1 inline-flex min-h-7 max-w-full items-center gap-1 rounded-xl border px-2 py-1 text-xs font-semibold ${urgent ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-950"}`}>
    <span>{parts.join(" · ")} · Dekhein →</span>
  </Link>;
}

export default function InventoryAlertBar() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: INVENTORY_ALERTS_QUERY_KEY, queryFn: () => getInventoryAlerts(), staleTime: 15_000 });
  const hydrated = useSyncExternalStore(readySubscribe, readyClient, readyServer);
  const [localSeen, setLocalSeen] = useState<string[]>([]);
  const [paused, setPaused] = useState(false);
  const [online, setOnline] = useState(false);
  const alerts = query.data ?? emptyAlerts;
  const localIds = useMemo(() => {
    if (localSeen.length) return localSeen;
    return hydrated ? readLocalInventoryAlertIds() : [];
  }, [hydrated, localSeen]);
  const unread = useMemo(() => alerts.filter((alert) => !alert.is_read && !localIds.includes(alert.alert_id)), [alerts, localIds]);
  const displayed = useMemo(() => hydrated && !query.isPending && !query.isError ? unread : [],
    [hydrated, query.isPending, query.isError, unread]);
  const visible = displayed.length > 0;
  const urgent = displayed.some((alert) => alert.severity === "urgent" || alert.alert_kind === "expired_stock" || Number(alert.usable_stock) <= 0);
  const displayedLowAlerts = displayed.filter((alert) => alert.alert_kind === "low_stock");
  const displayedLowItems = new Set(displayedLowAlerts.map((alert) => alert.item_id)).size;
  const itemIds = [...new Set(displayed.map((alert) => alert.item_id))];
  const title = displayedLowItems > 1 ? `${displayedLowItems} items kam stock par aa gaye`
    : displayedLowItems === 1 ? `${displayedLowAlerts[0].item_name} kam stock par aa gaya` : urgent ? "Stock ko foran dekhein" : "Stock alert";

  const dismiss = useCallback(async () => {
    const ids = displayed.map((alert) => alert.alert_id);
    const next = [...new Set([...localIds, ...ids])];
    setLocalSeen(next);
    writeLocalInventoryAlertIds(next);
    try { await markInventoryAlertsSeen(ids); }
    catch { /* Demo users, offline sessions, and expired sessions retain the local read state. */ }
    await queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY });
  }, [displayed, localIds, queryClient]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !online || query.isPending || query.isError || !localIds.length) return;
    const pendingIds = localIds.filter((id) => alerts.some((alert) => alert.alert_id === id && !alert.is_read));
    if (!pendingIds.length) return;
    let active = true;
    void markInventoryAlertsSeen(pendingIds).then(() => {
      if (active) return queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY });
      return undefined;
    }).catch(() => { /* Anonymous demos and expired sessions keep the local seen state. */ });
    return () => { active = false; };
  }, [hydrated, online, query.isPending, query.isError, alerts, localIds, queryClient]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ itemIds?: string[] }>).detail;
      if (detail?.itemIds?.length) void queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY });
    };
    window.addEventListener("dairy:inventory-stock-changed", handler);
    return () => window.removeEventListener("dairy:inventory-stock-changed", handler);
  }, [queryClient]);

  useEffect(() => {
    if (!visible || paused) return;
    if (urgent) return;
    const timer = window.setTimeout(() => { void dismiss(); }, 10_000);
    return () => window.clearTimeout(timer);
  }, [visible, paused, urgent, dismiss]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") void dismiss(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, dismiss]);

  return <div className="sticky top-0 z-40 min-h-[58px]" aria-live="polite">
    {visible && displayed.length > 0 && <section onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}
      onTouchStart={() => setPaused(true)} onTouchEnd={() => setPaused(false)}
      className={`relative mx-auto flex min-h-[58px] w-[min(100%-1.5rem,1120px)] flex-col items-stretch justify-between gap-2 rounded-xl border px-3 py-2 pr-12 shadow-md motion-safe:animate-[inventory-slide-down_180ms_ease-out] motion-reduce:animate-none sm:flex-row sm:items-center sm:gap-3 sm:pr-3 ${urgent ? "border-rose-400 bg-rose-50 text-rose-950" : "border-amber-400 bg-amber-50 text-amber-950"}`}>
      <div className="min-w-0"><div><strong>{title}</strong><span className="ml-2 inline-flex rounded-md bg-sky-700 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase text-white">New</span><span className="ml-2 text-sm">{displayed.slice(0, 3).map((alert) => `${alert.item_name} ${alertDetail(alert)}`).join(" · ")}{displayed.length > 3 ? ` · +${displayed.length - 3} alerts` : ""}</span></div>
        <p className="mt-0.5 text-xs text-muted">Yeh warning sirf aik baar dikhegi · bell aur Inventory mein khatra rehta hai</p></div>
      <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto"><Link href={alertHref(itemIds[0])} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-2 font-semibold underline sm:flex-none">Sab dekhein</Link><Link href={`/inventory/?tab=overview&entry=purchase${itemIds[0] ? `&item=${encodeURIComponent(itemIds[0])}` : ""}`} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-berseem px-3 text-sm font-semibold text-white sm:flex-none">Kharidi darj karein</Link><button type="button" aria-label="Stock alert band karein" onClick={() => void dismiss()} className="absolute right-1 top-1 flex min-h-10 min-w-10 items-center justify-center rounded-full text-xl font-semibold sm:static">×</button></div>
    </section>}
  </div>;
}
