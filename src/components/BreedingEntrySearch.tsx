"use client";

import { useSearchParams } from "next/navigation";
import BreedingEntry from "@/components/BreedingEntry";

export default function BreedingEntrySearch() {
  const searchParams = useSearchParams();
  return <BreedingEntry initialAnimalId={searchParams.get("animal") ?? ""} />;
}
