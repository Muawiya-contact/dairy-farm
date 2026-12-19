import type { Metadata } from "next";
import BreedingCalendar from "@/components/BreedingCalendar";

export const metadata: Metadata = { title: "Breeding Calendar & Alerts" };

export default function BreedingCalendarPage() { return <BreedingCalendar />; }
