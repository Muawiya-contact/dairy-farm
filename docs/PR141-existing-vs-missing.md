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

Read-only `supabase migration list` and `db push --dry-run --skip-vault` were run against staging project `dairy-staging` (`dlirssfoazlxzyamsltv`). The histories are diverged: remote-only versions are `20261212000005`, `20261212000006`, `20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, `20261213140000`, and `20261213150000`; local-only versions include `20261213000001`–`20261213000004` and this PR’s `20261217120000`. The dry run stopped with `DbPushMissingLocalError` before applying anything.

No migration was applied and no migration history was repaired. The remote-only migrations must be reconciled with their owning PRs before the new stock-count migration can be safely applied. Production was not queried or changed by this work. Staging end-to-end validation remains blocked until migration parity is restored.

| Migration audit field | Value |
|---|---|
| Requested target | Staging only (`dlirssfoazlxzyamsltv`) |
| Authorized by | Muawiya-contact requested staging migration application for this task |
| Applied by / applied at (UTC) | Not applied / N/A |
| Read-only history checked by | Codex; Supabase CLI linked to `dairy-staging` |
| Verification result | **Blocked**: dry run refused diverged migration history; database unchanged |
| Production changed | No |
