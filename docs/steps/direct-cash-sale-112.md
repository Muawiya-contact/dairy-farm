# Direct milk cash sales (#112)

Each cash sale is its own row in `public.milk_cash_sales` (number `CS-0043`), with no customer.
Old "Naqd" customer deliveries are untouched and still reported as "Purana".

## Database dependency

The owner supplied migration `20261219120000_direct_milk_cash_sales.sql` and reports applying it to staging. It is not included in this branch. The behavior below describes the supplied contract; staging functionality remains unverified.

- Writes only through `record_milk_cash_sale` (idempotent by `request_id`) and
  `void_milk_cash_sale` (reason 3–200). Rows are never edited or deleted; a mistake is voided and re-entered.
- The shift's production must be saved first (0 L is fine). The RPC checks the shift's sellable milk
  under the chiller advisory lock and returns `MILK_CASH_SALE_EXCEEDS_AVAILABLE` with the litres left.
- Permissions: record = `milk.create`, void = `milk.delete`, read = `milk.view` (owner always; demo only when enabled).
- Month lock, subscription guard and both chiller constraint triggers run on the new table.
- Updated to count non-voided direct sales exactly once: chiller daily/shift guards, withdrawal reconcile,
  day waste, day/shift distribution summaries, milk daily/distribution reports, report date bounds,
  period summary, financial trends and `account_entries` (so Galla closing, month summary and cash flow follow).

## Checks

- The supplied database tests still need to be added and run with the migration.
- UI: `tests/ui/milk-cash-sale.test.tsx`, updated `workflows` and `reports-menu` tests.
- Staging only. Production not touched.
