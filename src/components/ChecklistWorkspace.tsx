"use client";

import { useState } from "react";
import Link from "next/link";
import { todayPK } from "@/lib/dates";
import { Body, PageHeader } from "./ui";
import { WorkerTabs } from "./WorkerTabs";

type Section = "checklist" | "templates" | "history";
const titles = { checklist: "Rozana Checklist", templates: "Task Templates", history: "Task History" };
const filters = ["Sab", "Baqi", "Late", "Mukammal", "Skip"] as const;
const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-ink";

// The view is intentionally unconnected while the database work is pending.
export function ChecklistWorkspace({ section }: { section: Section }) {
  const [day, setDay] = useState(todayPK);
  const [filter, setFilter] = useState<typeof filters[number]>("Sab");
  const [from, setFrom] = useState(todayPK);
  const [to, setTo] = useState(todayPK);
  const validRange = !!from && !!to && from <= to;

  return <>
    <PageHeader title="Mazdoor" sub="Mulazmeen aur rozana kaam" />
    <Body className="space-y-4 pb-6">
      <WorkerTabs active={section} />
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <h2 className="font-display text-xl font-bold">{titles[section]}</h2>
        <p className="mt-1 text-sm text-muted">UI preview · Data connection abhi baqi hai.</p>
        {section === "checklist" && <div className="mt-4 space-y-4">
          <label className="block max-w-sm text-sm font-semibold">Farm ki tareekh
            <input type="date" value={day} onChange={(event) => setDay(event.target.value)} className={field + " mt-1"} />
          </label>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {["Aaj ke kaam", "Mukammal", "Baqi", "Late"].map((label) => <div key={label} className="rounded-xl border border-line bg-ground p-3">
              <p className="text-sm text-muted">{label}</p><strong className="text-xl">—</strong>
            </div>)}
          </div>
          <div aria-label="Task status" className="flex flex-wrap gap-2">
            {filters.map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}
              className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (filter === item ? "border-berseem bg-berseem text-white" : "border-line")}>{item}</button>)}
          </div>
          {["Late — pehle yeh", "Subah", "Dopehr", "Shaam"].map((group) => <section key={group} className="rounded-xl border border-line p-3">
            <h3 className="font-bold">{group}</h3><p className="mt-1 text-sm text-muted">Is group mein abhi data load nahi hua.</p>
          </section>)}
          <Link href="/workers/templates/" className="inline-flex min-h-11 items-center font-semibold text-berseem underline">Task Templates dekhein →</Link>
        </div>}
        {section === "templates" && <div className="mt-4 rounded-xl border border-dashed border-line p-4">
          <h3 className="font-bold">Task templates</h3>
          <p className="mt-1 text-sm text-muted">Templates database connection ke baad yahan nazar aayenge.</p>
        </div>}
        {section === "history" && <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Shuru<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={field + " mt-1"} /></label>
            <label className="text-sm font-semibold">Aakhir<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={field + " mt-1"} /></label>
          </div>
          {!validRange && <p role="alert" className="text-sm text-rose-700">Sahi tareekh ka range chunein.</p>}
          <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">History database connection ke baad yahan nazar aayegi.</p>
        </div>}
      </section>
    </Body>
  </>;
}
