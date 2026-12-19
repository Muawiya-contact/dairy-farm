import type { Metadata } from "next";
import BreedingSettings from "@/components/BreedingSettings";

export const metadata: Metadata = { title: "Breeding Settings" };

export default function BreedingSettingsPage() {
  return <BreedingSettings />;
}
