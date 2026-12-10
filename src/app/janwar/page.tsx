import type { Metadata } from "next";
import { Suspense } from "react";
import JanwarPageContent from "@/components/JanwarPageContent";
export const metadata: Metadata = { title: "Janwar" };
export default function JanwarPage() { return <Suspense fallback={<p className="p-4" role="status">Janwaron ka record khul raha hai?</p>}><JanwarPageContent /></Suspense>; }
