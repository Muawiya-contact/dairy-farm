import type { Metadata } from "next";
import FarmWorkers from "@/components/FarmWorkers";
import { WorkerTabs } from "@/components/WorkerTabs";
import { Body } from "@/components/ui";

export const metadata: Metadata = { title: "Workers" };
export default function WorkersPage() {
  return <><Body className="pt-4"><WorkerTabs active="workers" /></Body><FarmWorkers /></>;
}
