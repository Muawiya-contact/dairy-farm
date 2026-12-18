import type { Metadata } from "next";
import Link from "next/link";
import { AnimalImportSection } from "@/components/AnimalImportSection";

export const metadata: Metadata = { title: "Janwar import" };

export default function AnimalImportPage() {
  return <div className="mx-auto min-w-0 max-w-[100rem] p-4 sm:p-6 lg:p-8">
    <nav aria-label="Rasta" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-muted">
      <Link href="/settings/">Settings</Link><span aria-hidden="true">›</span>
      <Link href="/settings/?section=data">Data aur backup</Link><span aria-hidden="true">›</span>
      <span aria-current="page" className="text-ink">Janwar import</span>
    </nav>
    <div className="mt-3"><AnimalImportSection workspace /></div>
  </div>;
}
