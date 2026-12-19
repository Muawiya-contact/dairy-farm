"use client";

import { useState, useSyncExternalStore, type MouseEvent } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellIcon } from "./icons";
import { todayPK } from "@/lib/dates";
import { loadHerdAlerts, longDate, type HerdAlert } from "@/lib/farm-data";
import { alertId, readDismissed, sortedAlerts, writeDismissed } from "@/lib/reminders";
import { can, useFarmAccess } from "@/lib/farm-access";
import { STAFF_TASK_QUERY_KEYS, loadStaffChecklistSummary } from "@/lib/staff-checklists";
import { getInventoryAlerts, INVENTORY_ALERTS_QUERY_KEY, markInventoryAlertsSeen, readLocalInventoryAlertIds, writeLocalInventoryAlertIds } from "@/lib/farm-inventory";

const severityLabel: Record<HerdAlert["severity"], string> = { overdue: "Late", today: "Aaj", soon: "Jald", upcoming: "Aane wala" };
const severityClass: Record<HerdAlert["severity"], string> = {
  overdue: "border-rose-200 bg-rose-50 text-rose-800",
  today: "border-amber-200 bg-amber-50 text-amber-900",
  soon: "border-emerald-200 bg-emerald-50 text-emerald-800",
  upcoming: "border-emerald-200 bg-emerald-50 text-emerald-800",
};
const alertTitle = (kind: string) => {
  if (kind === "calving") return "Bachay ki paidaish";
  if (kind === "ultrasound") return "Ultrasound check";
  if (kind === "checkup") return "Pregnancy check-up";
  if (kind === "dry_off") return "Khushk karne ka reminder";
  if (kind === "mastitis_repeat") return "Mastitis dobara";
  if (kind.startsWith("care_task_")) return "Janwar ka follow-up";
  if (kind.startsWith("milk_drop")) return "Doodh mein kami";
  return "Farm reminder";
};
const subscribeHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function HerdReminders({ onNavigate }: { onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void }) {
  const date = todayPK();
  const [open, setOpen] = useState(false);
  const ready = useSyncExternalStore(subscribeHydration, clientSnapshot, serverSnapshot);
  const [localRead, setLocalRead] = useState<{ date: string; ids: string[] } | null>(null);
  const query = useQuery({ queryKey: ["herd-alerts", date], queryFn: () => loadHerdAlerts(date), staleTime: 15_000 });
  const inventoryQuery = useQuery({ queryKey: INVENTORY_ALERTS_QUERY_KEY, queryFn: () => getInventoryAlerts(), staleTime: 15_000 });
  const queryClient = useQueryClient();
  // #146: late daily tasks appear as ONE grouped entry, never one per task.
  const access = useFarmAccess();
  const tasksAllowed = can(access, "tasks.view");
  const taskMine = !can(access, "workers.view");
  const taskSummary = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.summary(date, taskMine), queryFn: () => loadStaffChecklistSummary(date, taskMine), enabled: tasksAllowed, staleTime: 30_000, refetchInterval: 60_000 });
  const lateTasks = taskSummary.data?.late ?? 0;
  const lateTaskId = lateTasks > 0 ? `tasks-late:${date}:${lateTasks}` : null;
  const [localInventoryRead, setLocalInventoryRead] = useState<string[]>([]);
  let savedIds: string[] = [];
  if (ready) {
    try { savedIds = readDismissed(date, window.localStorage); }
    catch { /* Storage can be blocked before its methods are available. */ }
  }
  const readIds = localRead?.date === date ? localRead.ids : savedIds;
  const alerts = sortedAlerts(query.data ?? []);
  const inventoryReadIds = localInventoryRead.length ? localInventoryRead : ready ? readLocalInventoryAlertIds() : [];
  const inventoryAlerts = inventoryQuery.data ?? [];
  const unreadInventory = inventoryAlerts.filter((alert) => !alert.is_read && !inventoryReadIds.includes(alert.alert_id));
  const lateTaskUnread = !!lateTaskId && !readIds.includes(lateTaskId);
  const unreadCount = ready ? alerts.filter((alert) => !readIds.includes(alertId(alert))).length + unreadInventory.length + (lateTaskUnread ? 1 : 0) : 0;
  const setReadIds = (ids: string[]) => {
    const uniqueIds = [...new Set(ids)];
    setLocalRead({ date, ids: uniqueIds });
    try { writeDismissed(date, uniqueIds, window.localStorage); }
    catch { /* The current visit can still update the unread count. */ }
  };
  const markRead = (id: string) => {
    if (id.startsWith("stock:")) {
      const next = [...new Set([...inventoryReadIds, id])];
      setLocalInventoryRead(next); writeLocalInventoryAlertIds(next);
      void markInventoryAlertsSeen([id]).then(() => queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY })).catch(() => {});
      return;
    }
    setReadIds([...readIds, id]);
  };
  const markAllRead = () => {
    setReadIds([...readIds, ...alerts.map(alertId), ...(lateTaskId ? [lateTaskId] : [])]);
    const ids = unreadInventory.map((alert) => alert.alert_id);
    if (ids.length) {
      const next = [...new Set([...inventoryReadIds, ...ids])];
      setLocalInventoryRead(next); writeLocalInventoryAlertIds(next);
      void markInventoryAlertsSeen(ids).then(() => queryClient.invalidateQueries({ queryKey: INVENTORY_ALERTS_QUERY_KEY })).catch(() => {});
    }
  };

  return <div className="relative shrink-0">
    <button type="button" aria-label={unreadCount ? `${unreadCount} unread notifications` : "Notifications"} aria-expanded={open} aria-controls="herd-reminder-list"
      onClick={() => setOpen((current) => !current)} className="relative flex min-h-11 min-w-11 items-center justify-center rounded-full border border-line bg-white text-berseem shadow-sm hover:bg-berseem-soft">
      <BellIcon width={20} height={20} />
      {unreadCount > 0 && <span aria-label={`${unreadCount} unread`} className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-udhaar px-1 text-[11px] font-bold text-white">{unreadCount}</span>}
    </button>
    {open && <section id="herd-reminder-list" className="absolute left-0 right-auto top-full z-40 mt-2 max-h-[min(28rem,70dvh)] w-[min(23rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-line bg-white p-3 shadow-xl sm:left-auto sm:right-0 sm:p-4" aria-label="Farm notifications">
      <header className="flex items-start justify-between gap-2 border-b border-line pb-3">
        <div><h2 className="font-semibold">Farm notifications</h2><p className="text-xs text-muted">{unreadCount ? `${unreadCount} unread` : "Sab notifications parh li gayi hain"}</p></div>
        {unreadCount > 0 && <button type="button" onClick={markAllRead} className="min-h-11 shrink-0 rounded-lg px-2 text-xs font-semibold text-berseem underline">Sab parh liya</button>}
      </header>
      {(query.isPending || inventoryQuery.isPending) && <p role="status" className="py-4 text-sm text-muted">Notifications load ho rahi hain…</p>}
      {(query.isError || inventoryQuery.isError) && <p role="alert" className="py-3 text-sm text-udhaar">Kuch notifications nahi khulein. <button onClick={() => { void query.refetch(); void inventoryQuery.refetch(); }} className="underline">Dobara koshish</button></p>}
      {!query.isPending && !inventoryQuery.isPending && !query.isError && !inventoryQuery.isError && alerts.length === 0 && inventoryAlerts.length === 0 && !lateTaskId && <p className="py-4 text-sm text-muted">Abhi koi farm notification nahi.</p>}
      {lateTaskId && <div className="flex items-start gap-2 border-b border-line py-3">
        <span aria-hidden="true" className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-xs font-bold text-rose-800">!</span>
        <div className="min-w-0 flex-1">
          <Link href="/workers/checklist/" onClick={(event) => { if (lateTaskUnread) markRead(lateTaskId); onNavigate?.(event, "/workers/checklist/"); setOpen(false); }} className="block rounded-md text-sm hover:text-berseem">
            <strong className="block">Rozana kaam late · {lateTasks}</strong>
            <span className="mt-0.5 block text-xs text-muted">{taskSummary.data?.late_carried ? `${taskSummary.data.late_carried} purane din ke bhi · ` : ""}Checklist kholein</span>
          </Link>
          <div className="mt-1 flex items-center gap-2">
            <span className={`text-[11px] font-semibold ${lateTaskUnread ? "text-berseem" : "text-muted"}`}>{lateTaskUnread ? "Naya" : "Parh liya"}</span>
            {lateTaskUnread && <button type="button" onClick={() => markRead(lateTaskId)} className="min-h-11 rounded px-2 text-xs font-semibold text-berseem underline">Parh liya</button>}
          </div>
        </div>
      </div>}
      <ul className="divide-y divide-line">{alerts.map((alert) => {
        const id = alertId(alert);
        const isRead = readIds.includes(id);
        const href = `/janwar/?id=${alert.animal_id}${alert.alert_kind === "mastitis_repeat" ? "&sehat=mastitis" : ""}`;
        return <li key={id} className="flex items-start gap-2 py-3">
          <span aria-hidden="true" className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${severityClass[alert.severity]}`}>{alert.severity === "overdue" ? "!" : alert.severity === "today" ? "•" : "i"}</span>
          <div className="min-w-0 flex-1">
            <Link href={href} onClick={(event) => { if (!isRead) markRead(id); onNavigate?.(event, href); setOpen(false); }} className="block rounded-md text-sm hover:text-berseem">
              <strong className="block">{alertTitle(alert.alert_kind)} · {alert.tag}</strong>
              <span className="mt-0.5 block text-xs text-muted">{alert.message}</span>
              <time dateTime={alert.due_date} className="mt-1 block text-[11px] text-muted">{longDate(alert.due_date)} · {severityLabel[alert.severity]}</time>
            </Link>
            <div className="mt-1 flex items-center gap-2">
              <span className={`text-[11px] font-semibold ${isRead ? "text-muted" : "text-berseem"}`}>{isRead ? "Parh liya" : "Naya"}</span>
              {!isRead && <button type="button" onClick={() => markRead(id)} className="min-h-11 rounded px-2 text-xs font-semibold text-berseem underline">Parh liya</button>}
            </div>
          </div>
        </li>;
      })}</ul>
      {inventoryAlerts.length > 0 && <ul className="divide-y divide-line border-t border-line">{inventoryAlerts.map((alert) => {
        const id = alert.alert_id;
        const isRead = alert.is_read || inventoryReadIds.includes(id);
        const href = `/inventory/?tab=batches&item=${encodeURIComponent(alert.item_id)}`;
        const detail = alert.alert_kind === "expired_stock"
          ? `${Number(alert.expired_stock).toLocaleString()} ${alert.base_unit} miyaad guzri`
          : alert.alert_kind === "expiry_soon"
            ? `${Number(alert.expiring_quantity).toLocaleString()} ${alert.base_unit} · Miyaad ${alert.nearest_expiry ?? "qareeb"}`
            : `${Number(alert.usable_stock).toLocaleString()} / ${Number(alert.total_stock).toLocaleString()} ${alert.base_unit} · Had ${Number(alert.minimum_stock).toLocaleString()}`;
        return <li key={id} className="flex items-start gap-2 py-3">
          <span aria-hidden="true" className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${alert.severity === "urgent" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{alert.severity === "urgent" ? "!" : "i"}</span>
          <div className="min-w-0 flex-1"><Link href={href} onClick={(event) => { if (!isRead) markRead(id); onNavigate?.(event, href); setOpen(false); }} className="block rounded-md text-sm hover:text-berseem">
            <strong className="block">{alert.alert_kind === "expired_stock" ? "Miyaad guzri" : alert.alert_kind === "expiry_soon" ? "Batch ki miyaad qareeb" : "Stock kam"} · {alert.item_name}</strong>
            <span className="mt-0.5 block text-xs text-muted">{detail}</span><span className="mt-1 block text-[11px] font-semibold text-berseem underline">Batch dekhein →</span>
          </Link><div className="mt-1 flex items-center gap-2"><span className={`text-[11px] font-semibold ${isRead ? "text-muted" : "text-berseem"}`}>{isRead ? "Parh liya" : "Naya"}</span>{!isRead && <button type="button" onClick={() => markRead(id)} className="min-h-11 rounded px-2 text-xs font-semibold text-berseem underline">Parh liya</button>}</div></div>
        </li>;
      })}</ul>}
    </section>}
  </div>;
}
