import { Suspense } from "react";
import BreedingPastHistory from "@/components/BreedingPastHistory";
export default function BreedingHistoryPage() { return <Suspense fallback={<main className="p-6 text-muted">Loading breeding history…</main>}><BreedingPastHistory /></Suspense>; }
