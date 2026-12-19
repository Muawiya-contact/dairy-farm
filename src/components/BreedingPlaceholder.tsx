import Link from "next/link";
import { Body, PageHeader, Panel } from "./ui";

export function BreedingPlaceholder({ title, subtitle }: { title: string; subtitle: string }) {
  return <><PageHeader title={title} sub={subtitle} /><Body className="pb-8"><Panel><div className="py-10 text-center"><h2 className="font-display text-xl font-bold">Coming soon</h2><p className="mx-auto mt-2 max-w-md text-muted">Yeh hissa aglay breeding phase mein banega. Abhi dashboard se maujooda records dekhein.</p><Link href="/breeding/" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">Breeding Dashboard</Link></div></Panel></Body></>;
}
