import Link from "next/link";

const tabs = [
  { key: "workers", label: "Mazdoor", href: "/workers/" },
  { key: "checklist", label: "Rozana Checklist", href: "/workers/checklist/" },
  { key: "templates", label: "Task Templates", href: "/workers/templates/" },
  { key: "history", label: "Task History", href: "/workers/history/" },
] as const;

export type WorkerTab = typeof tabs[number]["key"];

export function WorkerTabs({ active }: { active: WorkerTab }) {
  return <nav aria-label="Mazdoor sections" className="flex flex-wrap gap-2">
    {tabs.map((tab) => <Link key={tab.key} href={tab.href} aria-current={active === tab.key ? "page" : undefined}
      className={"inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold " + (active === tab.key ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-ink hover:bg-ground")}>{tab.label}</Link>)}
  </nav>;
}
