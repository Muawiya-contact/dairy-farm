import type { Metadata } from "next";
import { Suspense } from "react";
import BreedingDashboard from "@/components/BreedingDashboard";

export const metadata: Metadata = { title: "Breeding & AI" };

export default function BreedingPage() {
  return (
    <Suspense fallback={<div className="min-h-64" aria-busy="true" />}>
      <BreedingDashboard />
    </Suspense>
  );
}
