import { Suspense } from "react";
import type { Metadata } from "next";
import BreedingEntrySearch from "@/components/BreedingEntrySearch";

export const metadata: Metadata = { title: "New Breeding Entry" };

export default function NewBreedingPage() {
  return <Suspense fallback={<main className="p-6 text-muted">Loading breeding entry…</main>}><BreedingEntrySearch /></Suspense>;
}
