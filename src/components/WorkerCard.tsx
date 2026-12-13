"use client";
/* eslint-disable @next/next/no-img-element -- Signed private Storage URLs cannot use Next's static image loader. */

import { useEffect, useRef, useState } from "react";
import type { Worker } from "@/lib/workers";
import type { WorkerAccess } from "@/lib/workers";
import { formatWorkerPhone } from "@/lib/workers";
import { formatDay } from "@/lib/dates";
import { money } from "@/lib/farm-data";
import { WorkerDemoPortrait } from "./WorkerDemoPortrait";

const palette: Record<string, string> = {
  Gwala: "bg-berseem-soft text-berseem-deep", Chara: "bg-haldi-soft text-haldi-ink",
  Safai: "bg-neel-soft text-neel", Driver: "bg-[#eee3f3] text-[#65417d]",
  Munshi: "bg-ink text-white", Mulazim: "bg-ground text-muted",
};

export function WorkerCard({ worker, superWorker, retired, onEdit, onRetire, onDelete, onOpen }: { worker: Worker; superWorker?: WorkerAccess; retired: boolean; onEdit: () => void; onRetire: () => void; onDelete?: () => void; onOpen?: () => void }) {
  const [open, setOpen] = useState(false); const menu = useRef<HTMLDivElement>(null);
  useEffect(() => { const close = (event: MouseEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close); }, []);
  return <article onClick={onOpen} className={`overflow-visible rounded-[28px] border border-line bg-paper shadow-sm ${onOpen ? "cursor-pointer transition hover:-translate-y-0.5 hover:shadow-md" : ""}`}>
    <div className="relative aspect-[4/3] overflow-hidden rounded-t-[28px] bg-berseem-soft">
      <WorkerPortrait worker={worker} />
      {superWorker?.is_active && <span title="App mein login kar sakta hai" className="absolute left-3 top-3 grid size-9 place-items-center rounded-full bg-haldi text-lg shadow-sm">⭐</span>}
      <div ref={menu} className="absolute right-3 top-3">
        <button type="button" aria-label={`${worker.name} ka menu`} onClick={(event) => { event.stopPropagation(); setOpen(!open); }} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-paper text-2xl shadow-sm">⋮</button>
        {open && <div onClick={(event) => event.stopPropagation()} className="absolute right-0 z-10 mt-2 w-48 rounded-xl border border-line bg-paper p-1 text-sm shadow-lg"><button type="button" onClick={() => { setOpen(false); onEdit(); }} className="w-full rounded-lg px-3 py-2 text-left hover:bg-ground">Edit</button><button type="button" onClick={() => { setOpen(false); onRetire(); }} className="w-full rounded-lg px-3 py-2 text-left hover:bg-ground">{retired ? "Wapis laayein" : "Retire karein"}</button>{retired && onDelete && <button type="button" onClick={() => { setOpen(false); onDelete(); }} className="w-full rounded-lg px-3 py-2 text-left font-semibold text-udhaar hover:bg-red-50">Permanently delete</button>}</div>}
      </div>
    </div>
    <div className="p-4"><h2 title={worker.name} className="truncate font-display text-2xl font-bold">{worker.name}</h2><p className="mt-1 text-xs font-bold text-berseem-deep">Worker ID · W-{String(worker.staff_no).padStart(4, "0")}</p><div className="mt-3 flex flex-wrap gap-2"><span className={`rounded-full px-3 py-1 text-sm font-bold ${retired ? "bg-ground text-muted" : palette[worker.role ?? "Mulazim"] ?? palette.Mulazim}`}>{retired ? "Retired" : worker.role}</span>{superWorker?.is_active && <span title="App mein login kar sakta hai" className="rounded-full bg-haldi-soft px-3 py-1 text-sm font-bold text-haldi-ink">⭐ Super worker</span>}{superWorker && !superWorker.is_active && <span className="rounded-full bg-ground px-3 py-1 text-sm font-bold text-muted">Login band</span>}</div>{retired && worker.retired_on && <p className="mt-2 text-xs text-muted">Retired: {formatDay(worker.retired_on)}</p>}<a onClick={(event) => event.stopPropagation()} href={`tel:${worker.phone ?? ""}`} className="mt-4 flex min-h-11 items-center gap-2 text-lg font-semibold"><span aria-hidden>☎</span>{formatWorkerPhone(worker.phone)}</a><div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted"><span>▣ Joined {formatDay(worker.joined_on)}</span><span className="font-semibold text-ink">{money(worker.monthly_salary ?? 0)}/month</span></div></div>
  </article>;
}

export function WorkerPortrait({ worker, className = "" }: { worker: Worker; className?: string }) {
  return worker.photo_path ? <WorkerPhoto worker={worker} className={className} /> : <WorkerDemoPortrait name={worker.name} />;
}

function WorkerPhoto({ worker, className }: { worker: Worker; className: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => { let live = true; void import("@/lib/worker-photos").then(({ signedWorkerPhotoUrl }) => { if (worker.photo_path) void signedWorkerPhotoUrl(worker.photo_path).then((value) => { if (live) setUrl(value); }).catch(() => {}); }); return () => { live = false; }; }, [worker.photo_path]);
  return url ? <img src={url} alt={`${worker.name} ki tasveer`} className={`h-full w-full object-cover ${className}`} /> : <div className="flex h-full items-center justify-center text-sm text-muted">Tasveer load ho rahi hai…</div>;
}
