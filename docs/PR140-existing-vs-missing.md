# PR #140: existing Inventory behavior vs new requirements

## Pre-implementation audit

This is the baseline audit required before changing the Inventory module. The extension will preserve the existing screen and ledger contracts and add the requested batch, expiry, and alert behavior.

| Area | Existing in `main` | Missing for #140 |
|---|---|---|
| Inventory screen | Overview, Items, Kharidari, and Stock History tabs; four existing KPI cards; search/category/date filters; four overview rows per page; current row actions; item/category dialogs; loading/error/empty states. | Add Batch & Miyaad after Stock History, two expiry KPI cards, batch-code search, usable/total quantities, nearest expiry and the batch drawer. Match the references responsively: six KPI cards on desktop and the four-card 2×2 arrangement shown in I6 on phones, while preserving the existing actions and Reports link. |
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

The local PGlite fixture contains 5,000 items, 300,000 movements and 60,000 lots. A fresh isolated run measured stock at 745 ms, one item's lot balances at 43 ms, alerts at 819 ms, and the 50-row batch report at 1,191 ms. The report's function scan used 1,826 temporary blocks for reads and writes. Earlier runs on this same fixture ranged from 2.4–4.3 seconds for stock, 2.2–4.2 seconds for alerts, and 3.1–6.8 seconds for the report, so the PGlite target of about one second is not consistently met. PGlite is also not proof of production PostgreSQL latency. The machine has no local PostgreSQL service or Docker, and staging cannot be safely migrated until its history and CLI database authentication are reconciled; production-like latency remains unverified.

Captured plan for the batch report query (`EXPLAIN ANALYZE`):

```text
Function Scan on inventory_report_lots
  (cost=0.25..10.25 rows=1000 width=481)
  (actual time=1200.576..1201.284 rows=50.00 loops=1)
Buffers: shared hit=2527, temp read=1826 written=1826
Planning Time: 0.197 ms
Execution Time: 1201.638 ms
```

## QA checklist result

| Checklist area | Result | Evidence / limitation |
|---|---|---|
| 0. Database parity and migration | **BLOCKED** | Staging has remote-only migration history and CLI database password authentication failed; no migration or history repair was applied. |
| 0B. Existing Inventory/report regression | **PARTIAL** | Full local automated suite passes; reference layout, tabs, responsive widths and row menu were manually checked. The full old-flow checklist was not manually repeated end-to-end. |
| 1–5. Purchase, FEFO, expiry, Purana stock and animal-feed correction | **AUTOMATED PASS / LIVE BLOCKED** | Local database/unit tests pass. Live staging validation cannot reach the new RPCs. |
| 6–7. Dashboard, alerts, warning bar, Home pill, report and exports | **AUTOMATED PASS / LIVE BLOCKED** | Component/unit tests pass. Preview returns the expected missing-RPC error, so data-backed totals and cross-surface parity were not verified against staging. |
| 8. Retry, concurrency, permissions and month/subscription locks | **AUTOMATED PASS / LIVE BLOCKED** | Covered by local database tests; staging permission/lock behavior remains unverified. |
| 9. Reference UI and responsive behavior | **PARTIAL PASS** | Desktop 1440px and phone 390px preview QA, localhost 360px/390px layout checks, and row-menu interactions are recorded below; every dialog/form state was not manually exercised. |
| 10. Scale target (~1 second) | **NOT CONSISTENTLY MET** | Fresh PGlite run: 745/43/819/1,191 ms (stock/lot balances/alerts/report). Prior runs were slower; report is slightly over target in this run. |
| Production unchanged | **PASS** | Production was not contacted or modified. |

## Browser and local check results

- `npm test`: 172 files and 728 tests passed on the branch after merging the latest `main`.
- `npm run lint`: no errors; four existing warnings remain in the app layout, settings page and reporting test.
- `npx tsc --noEmit`: passed.
- `npm run check` completed its 728 unit tests, lint and typecheck, then its build guard stopped because this checkout has no app environment configured. A separate production build with the staging project URL, staging auth setting and a nonfunctional publishable-key placeholder passed; all 32 static routes generated. No database connection was made by that build.
- Browser Use inspected the localhost build at 1440px, 390px and 360px. The document stayed within the viewport at both phone widths; the laptop table uses a single-column workspace and a horizontally scrollable table instead of splitting column labels. No shared data was written.
- The local Supabase reset applied this PR migration successfully to the disposable database. Playwright E2E then failed before tests because the local Kong proxy reset Auth API requests; its logs show permission denied opening `/usr/local/kong/logs/error.log`. No E2E assertions ran.
- GitHub CI for `a264c12f` passed `check` but E2E found that test selectors still searched inside the table row after the menu moved to a body portal, and Playwright's auto-scroll could dismiss the menu. Both were fixed in `a736c872`; its `check` and full `e2e` jobs pass.
- Browser Use inspected the [PR 161 Netlify preview](https://deploy-preview-161--demo-dairy-app.netlify.app/inventory/) at 1440px and 390px. Desktop shows all six cards; mobile shows the four reference cards in a 2×2 grid. Tab order is Overview, Items, Kharidari, Stock History, Batch & Miyaad. Document width is 1425px inside a 1440px viewport and exactly 390px at phone width. The Batch dekhein icon is aligned. Screenshots: [desktop](qa/screenshots/pr140-preview-desktop-1440.png), [phone](qa/screenshots/pr140-preview-mobile-390.png).
- At both widths the updated row-action menu renders under `document.body` with fixed positioning, all six standard actions stay within the viewport and outside the table scroll wrapper, and the menu does not widen the page. On mobile its menu bounds were 184–364px horizontally and 378–644px vertically; the viewport/document width stayed 390px. Escape and an outside tap closed it. Screenshots: [desktop menu](qa/screenshots/pr140-preview-row-menu-desktop-1440.png), [mobile menu](qa/screenshots/pr140-preview-row-menu-mobile-390.png).
- Opening Batch & Miyaad on the live preview displayed the loading state, then a clear error from the missing staging RPC; it did not show the empty-state message at the same time. The per-item drawer reports the same backend limitation. Evidence: [preview error state](qa/screenshots/pr140-preview-batch-error-390.png). Staging is missing this PR's migration, so batch, alert and data-backed workflows still cannot be verified live.
- Browser Use did not write shared data. No staging migration or production change was made. Production was not contacted.
