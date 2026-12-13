# PR #140: existing Inventory behavior vs new requirements

## Pre-implementation audit

This is the baseline audit required before changing the Inventory module. The extension will preserve the existing screen and ledger contracts and add the requested batch, expiry, and alert behavior.

| Area | Existing in `main` | Missing for #140 |
|---|---|---|
| Inventory screen | Overview, Items, Kharidari, and Stock History tabs; four existing KPI cards; search/category/date filters; four overview rows per page; current row actions; item/category dialogs; loading/error/empty states. | Batch & Miyaad tab, lot drawer, usable/expired balances and nearest expiry. Preserve current layout/actions and append only the new controls. |
| Stock ledger | Immutable `inventory_movements`; purchase writes one expense and one positive movement; opening/adjustment/usage/wastage flows have validation, idempotency, month locks, subscription guard and owner/demo access. Existing purchase has optional batch/expiry text. | First-class per-receipt lots, allocations, FEFO split usage, lot-aware adjustments/wastage, historical no-negative checks and audited legacy-stock relabeling. |
| Animal feed | Feed records consume inventory through the existing usage RPC; correction restores the prior quantity with an adjustment and records replacement usage. | Persist and restore the exact source-lot allocations when correcting feed; reject replacements that would consume expired or unavailable lots. |
| Stock state | `inventory_stock_on` reports aggregate stock, item minimum, low/out status, and last movement. | Usable vs expired stock, expiry warning window, soonest lot date, and low-stock decisions based on usable stock. |
| Notifications | Bell currently contains animal reminders and stores read IDs locally. Home has milk and herd warnings plus an inventory summary. | Server-backed, cross-device, episode-based inventory alert acknowledgment; shared alert data for bell/banner/home pill; risk remains until stock/expiry is corrected. |
| Inventory report | Date/category/item/staff filters, summary, usage and movement sections, paging, CSV/Excel/PDF/print exports. | Batch and expiry filters plus a new lot section that agrees with on-screen rows and totals in each export. |
| Access and settings | Existing owner/demo inventory RPC checks and assistant permissions; normal subscription and month-close protections. | Owner-only 1–180 day expiry-warning setting and explicit permission gates for batch/alert reads and writes. |

## Design decisions

- Keep the movement ledger authoritative and immutable. Private current-day projections are rebuildable summaries derived from movement and allocation rows, updated in the same transaction, and unavailable to direct client writes. Historical-date reads still derive from the ledger.
- Allocate one usage across multiple lots in FEFO order: earliest unexpired date, then undated lots, then oldest receipt; legacy stock is last. Explicit lot selection is supported only when the selected lots cover the amount and are eligible on the movement date.
- Treat expiry dates as usable through the end of the entered date in Asia/Karachi. After that date, a lot is unavailable for use and can leave stock only through a reasoned wastage action.
- Convert existing receipts into traceable lots during migration; any quantity without reliable batch metadata stays visibly marked as Purana until an owner assigns batch details through an audited, once-only operation. No stock or financial total changes during relabeling.
- Keep purchase expense creation exactly once. Usage, lot allocation, adjustment, waste, feed correction and relabeling do not create money entries.
- Include only the requested batch/expiry/alert additions; issue #141 physical stock count is out of scope.

## Staging and production boundary

Staging is `dairy-staging` (`dlirssfoazlxzyamsltv`). A read-only CLI dry run reported remote-only versions `20261212000005`, `20261212000006`, `20261213000000`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, and `20261213140000`. The local checkout also has local-only versions `20261213000001` through `20261213000004`, plus this PR's `20261213150000`. The dry run stopped with `DbPushMissingLocalError`; a later `migration list` attempt failed PostgreSQL password authentication. No migration was pushed and no migration history was repaired. The remote-only files must be recovered/reconciled and credentials restored before staging migration QA can proceed. Production was not contacted or changed.

### Staging migration audit

- Migration versions applied: None
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: N/A; no migration apply was attempted
- Executed by: N/A; no migration apply was attempted
- Supabase account used: N/A for apply; CLI identity was not exposed by the failed migration-list connection
- Parity checked by: Codex via read-only Supabase CLI checks
- Applied at (UTC): N/A
- Verification: the dry run refused because nine remote-only versions are missing locally; local-only versions are `20261213000001`–`20261213000004` and `20261213150000`. A separate migration-list attempt failed with PostgreSQL password authentication. Staging is not synchronized with this PR.
- Production changed: No

## Scale check status

The local PGlite fixture contains 5,000 items, 300,000 movements and 60,000 lots. The latest timings varied with test-runner load: a prior run measured 2,392 ms for stock, 138 ms for one item's lot balances, 2,168 ms for alerts and 3,084 ms for the lot report; after merging current `main`, the same queries measured 4,253 ms, 206 ms, 4,150 ms and 6,768 ms. The scale test uses a 15-second runaway-query guard and logs exact timings; PGlite runtime is not proof of the guide's approximate 1-second production target. The target is not yet demonstrated. This machine has no local PostgreSQL service or Docker, and staging cannot be safely migrated until its history and CLI database authentication are reconciled, so production-like latency remains unverified.

## Browser and local check results

- `npm test`: 172 files and 727 tests passed on the branch after merging the latest `main`.
- `npm run lint`: no errors; four existing warnings remain in the app layout, settings page and reporting test.
- `npx tsc --noEmit`: passed after the build completed.
- Production build passed with isolated test-only environment values; all 32 static routes generated.
- Browser Use inspected the localhost build at 1440px, 390px and 360px. The document stayed within the viewport at both phone widths; the laptop table uses a single-column workspace and a horizontally scrollable table instead of splitting column labels. No shared data was written.
- The local Supabase reset applied this PR migration successfully to the disposable database. Playwright E2E then failed before tests because the local Kong proxy reset Auth API requests; its logs show permission denied opening `/usr/local/kong/logs/error.log`. No E2E assertions ran.
- Batch data on the staging-backed local build could not load because staging lacks this PR's schema. The current Netlify Deploy Preview is still an older build, so it is not evidence for the current branch.
