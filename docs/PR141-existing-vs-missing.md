# PR #141: Existing behavior and stock-count additions

The stock-count flow builds on the inventory ledger and lot model from PR #140. It does not create a second stock or money ledger.

| Area | Already present and reused | Added for issue #141 |
|---|---|---|
| Stock truth | Immutable `inventory_movements`, per-lot allocation history, `inventory_lot_balances`, Purana/legacy balances, and the `inventory_stock_on` projection. | A dated snapshot per count line, including one row per positive lot, legacy stock, and zero-stock item; a latest-posted-count date on inventory overview. |
| Quantity rules | `inventory_convert_quantity`, inventory base units, lot IDs, expiry state, and FEFO allocation. | Count values are converted to each item’s base unit; found batches are captured as separate lines and become lots on posting. |
| Adjustments | `record_inventory_adjustment_core`, existing movement audit fields, month-close checks, and subscription guards. | One owner-posted transaction creates only the needed adjustments and expired-lot wastage. Request IDs make posting retry-safe; count numbers appear in movement reasons and references. |
| Permissions | Owner/demo access and the shared Super-worker permission helpers (`inventory.view` / `inventory.edit`). | Server-side blind counts hide expected quantity and variance from assigned counters; direct table access remains revoked. Counting permissions do not grant review, post, or cancel authority. |
| Errors and alerts | `friendlyError()`, `private.sync_inventory_alerts`, the inventory alert episode/read logic, and existing low-stock UI. | Count-specific Roman Urdu errors, stale-snapshot/recount handling, and alert resynchronization after posting. |
| PDF and app shell | Shared PDF branding/footer helpers, inventory tab shell, current Stock History and reports. | Stock ginti history and workflow, blank paper sheet, posted per-lot PDF and CSV, with explicit “no money changed” context. |

## Deliberately not added

Issue #141 asks for stock reconciliation and its PDF/account implications. It does not ask for recurring count reminders, so `inventory_count_frequency` and a new reminder episode were not introduced. Existing low-stock and expiry reminders continue to use the #140 alert system.

## Staging migration audit

This PR's initial migration, `20261217120000_inventory_stocktakes.sql`, was applied
to staging project `dairy-staging` (`dlirssfoazlxzyamsltv`). The SQL was run in
the Supabase SQL Editor on 17 Dec 2026 after a prerequisite-schema preflight.
The CLI's direct `migration repair` connection timed out, so the exact target
version was recorded using the linked database query API after the SQL ran.
The follow-up `20261218120000_inventory_stocktake_owner_reason.sql` was then applied and recorded on 18 Dec 2026 through the linked staging query API. It updates the submit and post functions to accept the owner's posting reason for variances without a line note. The final follow-up `20261218120001_inventory_stocktake_reason_length.sql` was applied and recorded on staging on 18 Dec 2026. It bounds movement references to 500 characters while retaining the complete owner reason on the count. No unrelated migration was applied or marked as applied.

Read-only verification on 18 Dec 2026 confirmed the target row is present in
`supabase_migrations.schema_migrations` and that the migration's count tables,
RPCs, movement foreign key, month-lock trigger, stock snapshot RPC, count
sequence, staff worker-number column, and stock-history function exist. All
existing staff rows had a worker number. A live PR-preview count was started,
saved, submitted, and cancelled; the database showed six lines and zero linked
inventory movements for that test count.

Other migration-history differences remain untouched. The earlier dry-run
reported remote-only versions `20261212000005`, `20261212000006`,
`20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`,
`20261213120000`, `20261213130000`, `20261213135000`, and `20261213140000`.
This checkout also has local-only versions `20261213000001` through
`20261213000004`. Those unrelated histories were not repaired as part of PR
#173. Production was not queried or changed.

| Migration audit field | Value |
|---|---|
| Requested target | Staging only (`dlirssfoazlxzyamsltv`) |
| Authorized by | Muawiya-contact |
| Applied by | Codex, acting on the owner's authorization, via SQL Editor and linked staging query API |
| Applied dates | 17 and 18 Dec 2026 (exact times not captured) |
| Migration versions recorded | `20261217120000` / `inventory_stocktakes`; `20261218120000` / `inventory_stocktake_owner_reason`; `20261218120001` / `inventory_stocktake_reason_length` |
| Verification | **Pass**: target history row and expected schema objects confirmed on staging |
| Other history differences | Left unchanged; listed above |
| Production changed | No |
