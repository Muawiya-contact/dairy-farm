import { Suspense } from "react";
import FarmInventory from "@/components/FarmInventory";

export default function FarmInventoryPage() {
  return <Suspense fallback={<main className="p-4"><p role="status">Stock load ho raha hai…</p></main>}>
    <FarmInventory />
  </Suspense>;
}
