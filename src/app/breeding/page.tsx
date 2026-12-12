import type { Metadata } from "next";
import BreedingDashboard from "@/components/BreedingDashboard";

export const metadata: Metadata = { title: "Breeding & AI" };
export default function BreedingPage() { return <BreedingDashboard />; }
