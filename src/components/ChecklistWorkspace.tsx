"use client";

import { Suspense } from "react";
import { Body, PageHeader } from "./ui";
import { WorkerTabs } from "./WorkerTabs";
import { StaffChecklistView } from "./checklist/StaffChecklistView";
import { StaffTaskTemplatesView } from "./checklist/StaffTaskTemplatesView";
import { StaffTaskHistoryView } from "./checklist/StaffTaskHistoryView";
import { can, useFarmAccess } from "@/lib/farm-access";

type Section = "checklist" | "templates" | "history";
const titles = { checklist: "Rozana Checklist", templates: "Task Templates", history: "Task History" };

export function ChecklistWorkspace({ section }: { section: Section }) {
  const access = useFarmAccess();
  const mine = !can(access, "workers.view");
  return <>
    <PageHeader title={mine ? "Mere kaam" : "Mazdoor"} sub={mine ? "Aaj ke kaam aur un ki history" : "Mulazmeen aur rozana kaam"} />
    <Body className="space-y-4 pb-6">
      <WorkerTabs active={section} />
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <h2 className="font-display text-xl font-bold">{titles[section]}</h2>
        {section === "checklist" && <StaffChecklistView />}
        {section === "templates" && <Suspense fallback={<p role="status" className="mt-4 text-sm text-muted">Load ho raha hai…</p>}><StaffTaskTemplatesView /></Suspense>}
        {section === "history" && <StaffTaskHistoryView />}
      </section>
    </Body>
  </>;
}
