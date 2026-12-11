"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import FarmAnimals from "@/components/FarmAnimals";

export default function AnimalEntry({ list }: { list: ReactNode }) {
  const params = useSearchParams();
  return params.has("id") || params.has("filter") || params.has("records") ? <FarmAnimals /> : list;
}
