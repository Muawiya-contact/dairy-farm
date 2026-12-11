import type { QueryClient } from "@tanstack/react-query";

const affectedKeys = {
  milk: ["farm-data", "galla", "customer-report", "customer-period-ledger", "customer-period-ledger-summary", "khata-balance", "khata-collections", "khata-milk-receipts", "dashboard-transactions", "herd-alerts", "milk-withdrawal-overview"],
  animal: ["farm-data", "galla", "customer-report", "herd-alerts", "milk-withdrawal-overview"],
  salary: ["salary", "farm-data", "galla", "customer-report"],
  workers: ["workers", "salary", "farm-data", "galla", "customer-report"],
} as const;

/** Mark related screens stale immediately after a confirmed database write. */
export async function refreshFarmViews(client: QueryClient, change: keyof typeof affectedKeys): Promise<void> {
  await Promise.all(affectedKeys[change].map((key) => client.invalidateQueries({ queryKey: [key] }, { throwOnError: true })));
}
