"use client";

import Link from "next/link";
import { can, useFarmAccess } from "@/lib/farm-access";

const tabs = [
  { key: "workers", label: "Mazdoor", href: "/workers/", permission: "workers.view" },
  { key: "checklist", label: "Rozana Checklist", href: "/workers/checklist/", permission: "tasks.view" },
  { key: "templates", label: "Task Templates", href: "/workers/templates/", permission: "workers.view" },
  { key: "history", label: "Task History", href: "/workers/history/", permission: "tasks.view" },
] as const;

export type WorkerTab = typeof tabs[number]["key"];

export function WorkerTabs({ active }: { active: WorkerTab }) {
  const access = useFarmAccess();
  const visible = tabs.filter((tab) => can(access, tab.permission));
  if (visible.length < 2) return null;
  return <nav aria-label="Mazdoor sections" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
    {visible.map((tab) => <Link key={tab.key} href={tab.href} aria-current={active === tab.key ? "page" : undefined}
      className={"inline-flex min-h-11 shrink-0 items-center rounded-xl border px-3 text-sm font-semibold " + (active === tab.key ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-ink hover:bg-ground")}>{tab.label}</Link>)}
  </nav>;
}
