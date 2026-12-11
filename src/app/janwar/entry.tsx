"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import FarmAnimals from "@/components/FarmAnimals";
import AnimalProfilePhase2 from "@/components/AnimalProfilePhase2";

export default function AnimalEntry({ list }: { list: ReactNode }) {
  const params = useSearchParams();
  return params.has("id") ? <AnimalProfilePhase2 id={params.get("id") ?? ""} /> : params.has("filter") || params.has("records") ? <FarmAnimals /> : list;
}
