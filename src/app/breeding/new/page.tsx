import type { Metadata } from "next";
import BreedingEntry from "@/components/BreedingEntry";

export const metadata: Metadata = { title: "New Breeding Entry" };

export default async function NewBreedingPage({ searchParams }: { searchParams: Promise<{ animal?: string | string[] }> }) {
  const params = await searchParams;
  const animalId = Array.isArray(params.animal) ? params.animal[0] ?? "" : params.animal ?? "";
  return <BreedingEntry initialAnimalId={animalId} />;
}
