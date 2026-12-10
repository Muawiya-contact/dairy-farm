"use client";

import { useSearchParams } from "next/navigation";
import FarmAnimals from "./FarmAnimals";
import JanwarDashboard from "./JanwarDashboard";

export default function JanwarPageContent() {
  const params = useSearchParams();
  const view = params.get("view") ?? "";
  if (params.has("id") || params.has("filter") || ["all", "add", "health", "feed", "weight", "calves", "trade"].includes(view)) {
    return <FarmAnimals key={params.toString()} />;
  }
  return <JanwarDashboard showAlerts={view === "alerts"} />;
}
