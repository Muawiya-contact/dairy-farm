import { Suspense } from "react";
import AnimalWorkspace from "@/components/AnimalWorkspace";
import AnimalEntry from "./entry";

export default function JanwarPage() {
  return <Suspense fallback={<p role="status">Loading…</p>}><AnimalEntry list={<AnimalWorkspace />} /></Suspense>;
}
