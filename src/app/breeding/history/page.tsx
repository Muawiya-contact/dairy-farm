import { Suspense } from "react";
import BreedingHistory from "@/components/BreedingHistory";
export default function BreedingHistoryPage() { return <Suspense fallback={<main className="p-6 text-muted">Loading breeding history…</main>}><BreedingHistory /></Suspense>; }
