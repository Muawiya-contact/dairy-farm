import type { Metadata } from "next";
import FarmWorkers from "@/components/FarmWorkers";

export const metadata: Metadata = { title: "Workers" };
export default function WorkersPage() { return <FarmWorkers />; }
