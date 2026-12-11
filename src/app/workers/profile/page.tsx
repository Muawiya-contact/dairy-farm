import { Suspense } from "react";
import { WorkerProfileFromSearch } from "@/components/WorkerProfile";

export default function WorkerProfilePage() {
  return <Suspense fallback={<p className="p-6 text-muted">Profile load ho raha hai…</p>}><WorkerProfileFromSearch /></Suspense>;
}
