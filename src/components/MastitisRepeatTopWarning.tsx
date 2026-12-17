"use client";

import { useCallback, useEffect, type MouseEvent } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { friendlyError } from "@/lib/errors";
import { loadMastitisTopAlerts, markMastitisRepeatAlertSeen, mastitisClientId } from "@/lib/mastitis";
import { canManageVeterinaryDetails } from "@/lib/farm-data";
import { todayPK } from "@/lib/dates";

export function MastitisRepeatTopWarning({ enabled, onNavigate }: {
  enabled: boolean;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const client = useQueryClient();
  const today = todayPK();
  const permission = useQuery({
    queryKey: ["veterinary-details-access"],
    queryFn: canManageVeterinaryDetails,
    enabled,
    retry: false,
  });
  const canViewPrivateCases = enabled && permission.data === true && !permission.isFetching;
  const query = useQuery({
    queryKey: ["mastitis-repeat-top-alerts", today],
    queryFn: () => loadMastitisTopAlerts(today, mastitisClientId()),
    enabled: canViewPrivateCases,
    retry: false,
  });
  const alert = query.data?.[0];
  const alertId = alert?.alert_id;
  const refetch = query.refetch;

  const dismiss = useCallback(async () => {
    if (!alertId) return;
    try {
      await markMastitisRepeatAlertSeen(alertId, mastitisClientId());
      await client.invalidateQueries({ queryKey: ["mastitis-repeat-top-alerts"] });
    } catch {
      await refetch();
    }
  }, [alertId, client, refetch]);

  useEffect(() => {
    if (!alertId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") void dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [alertId, dismiss]);

  if (!canViewPrivateCases || (!alert && !query.isError)) return null;
  if (query.isError) return <div role="alert" className="border-b border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-950">
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">Mastitis alert load nahi hua: {friendlyError(query.error)} <button type="button" onClick={() => void query.refetch()} className="min-h-11 shrink-0 rounded-lg px-3 font-semibold underline">Dobara koshish</button></div>
  </div>;
  if (!alert) return null;

  const href = `/janwar/?id=${encodeURIComponent(alert.animal_id)}&sehat=mastitis`;
  return <div role="status" className="border-b border-rose-300 bg-rose-100 px-3 py-2 text-rose-950 shadow-sm sm:px-4">
    <div className="mx-auto flex max-w-6xl items-center gap-3">
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-rose-700 font-bold text-white">!</span>
      <p className="min-w-0 flex-1 text-sm font-semibold">
        {alert.tag} · Mastitis dobara · Pichlay case se {alert.days_between} din baad · {alert.same_quarter && alert.repeated_quarters.length ? `${alert.repeated_quarters.join(", ")} dono baar · ` : ""}Vet se mashwara karein.
        <Link href={href} onClick={(event) => onNavigate?.(event, href)} className="ml-2 whitespace-nowrap underline underline-offset-2">Mastitis tab kholein</Link>
      </p>
      <button type="button" aria-label="Mastitis alert band karein" onClick={() => void dismiss()} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full hover:bg-rose-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-700"><X size={18} /></button>
    </div>
  </div>;
}
