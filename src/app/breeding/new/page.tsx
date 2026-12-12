import type { Metadata } from "next";
import BreedingEntry from "@/components/BreedingEntry";

export const metadata: Metadata = { title: "New Breeding Entry" };

export default function NewBreedingPage() {
  return <BreedingEntry />;
}
