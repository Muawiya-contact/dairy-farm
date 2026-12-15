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

Read-only Supabase Management API queries confirmed that staging (`dairy-staging`, `dlirssfoazlxzyamsltv`) already records migrations that this PR branch does not contain: `20261212000005`, `20261212000006`, `20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, `20261213140000`, and `20261213150000`. These include changes from open PR #156, draft PR #164, and the production-only Super-worker hotfix. The last version is `mastitis_quarter_history` in staging; PR #161 originally reused the same version for inventory. The inventory migration has now been renamed to `20261215173800_inventory_batches_expiry_alerts.sql` to remove that collision. A new dry run still stops with `DbPushMissingLocalError` for all eleven remote-only versions. No staging migration was pushed and no migration history was repaired.

Production (`dairy`, `ylipnghdygpyqlptqazx`) has a different history: remote version `20261213000005` is not present in this `main`-based branch, while the branch also contains migrations `20261212000004` and `20261212130000` that production has not recorded. The new inventory migration is another pending local version. Production's dry run stops on the missing remote migration before it can show or apply pending files. This is a staging-target PR, and applying its migration on production before the staging workflow and production compatibility are verified would risk changing the live inventory RPCs without validating the release. No production migration was pushed and no migration history was repaired.

PR #153 also has an earlier unmerged migration (`20261215000001_animal_family_relations.sql`). Resolve the shared migration order before applying this newer inventory migration to staging; otherwise the family migration would arrive after a later version had already been recorded.

### Staging migration audit

- Migration versions applied: None
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: Muawiya Amir (`@Muawiya-contact`) requested staging and production application
- Executed by: N/A; no migration apply was attempted
- Supabase account used: CLI project access was confirmed for `dairy-staging` and `dairy`; the specific Supabase user identity was not exposed by the read-only CLI query
- Parity checked by: Codex via read-only Supabase Management API SQL query and CLI dry run; user identity was not exposed
- Applied at (UTC): N/A
- Verification: after renaming the inventory migration to `20261215173800`, the dry run still refused because staging has eleven remote-only versions (`20261212000005`, `20261212000006`, `20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, `20261213140000`, `20261213150000`). Staging is not synchronized with this PR.
- Production changed: No

### Production migration audit

- Migration versions applied: None
- Production project: dairy (`ylipnghdygpyqlptqazx`)
- Authorized by: Muawiya Amir (`@Muawiya-contact`) requested staging and production application
- Executed by: N/A; no migration apply was attempted
- Supabase account used: CLI project access was confirmed for `dairy`; the specific Supabase user identity was not exposed by the read-only query
- Parity checked by: Codex via read-only Supabase Management API SQL query and CLI dry run; user identity was not exposed
- Applied at (UTC): N/A
- Verification: the dry run refused because production has remote-only version `20261213000005`, absent from this branch. This branch also has unapplied versions `20261212000004`, `20261212130000`, and `20261215173800`; no production SQL was run.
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
| 0. Database parity and migration | **BLOCKED** | Staging has eleven remote-only migrations, including open PR #156 and draft PR #164 changes; production has a separate missing migration and different local-only migrations. Both dry runs refused; no migration or history repair was applied. |
| 0B. Existing Inventory/report regression | **PARTIAL** | Full local automated suite passes; reference layout, tabs, responsive widths and row menu were manually checked. The full old-flow checklist was not manually repeated end-to-end. |
| 1–5. Purchase, FEFO, expiry, Purana stock and animal-feed correction | **AUTOMATED PASS / LIVE BLOCKED** | Local database/unit tests pass. Live staging validation cannot reach the new RPCs. |
| 6–7. Dashboard, alerts, warning bar, Home pill, report and exports | **AUTOMATED PASS / LIVE BLOCKED** | Component/unit tests pass. Preview RPCs `inventory_alerts` and `inventory_report_lots` return 404 and the `settings` request returns 400 because the schema migration is absent; live totals and cross-surface parity remain unverified. |
| 8. Retry, concurrency, permissions and month/subscription locks | **AUTOMATED PASS / LIVE BLOCKED** | Covered by local database tests; staging permission/lock behavior remains unverified. |
| 9. Reference UI and responsive behavior | **PARTIAL / BLOCKED** | Browser Use verified desktop 1440px and phone 390px/360px page widths without document overflow. The Batch & Miyaad tab stayed in its loading state after the inventory RPC returned 404, so its error state and data-backed interactions did not pass live QA. |
| 10. Scale target (~1 second) | **NOT CONSISTENTLY MET** | Fresh PGlite run: 745/43/819/1,191 ms (stock/lot balances/alerts/report). Prior runs were slower; report is slightly over target in this run. |
| Production unchanged | **PASS** | Production was queried read-only for migration history; no database or production setting was modified. |

## Browser and local check results

- After renaming the migration, `npm test` passed: 172 files and 728 tests.
- The `npm run check` lint stage had no errors and four warnings (custom font placement, an existing `<img>`, and two unused test parameters). `tsc --noEmit` passed. The check stopped at its build guard because no app environment was set in the shell; rerunning the build with the staging URL, staging auth setting and the nonfunctional example publishable key passed and generated all 32 static routes.
- `npm run e2e` did not start tests: the local Supabase container could not start because the environment denied `newuidmap` namespace setup. No Playwright assertions ran.
- Browser Use inspected the [PR 161 Netlify preview](https://deploy-preview-161--demo-dairy-app.netlify.app/inventory/) at 1440px, 390px and 360px. The document stayed within each viewport. The overview and tabs render, but the batch and alert features cannot finish loading because the staging migration is absent.
- On the current preview run, `inventory_alerts` and `inventory_report_lots` returned HTTP 404 and the `settings` query returned HTTP 400. Batch & Miyaad continued showing “Batch records load ho rahe hain…” after the 404, so the current error state was not visibly confirmed. The existing screenshot captures a prior preview run, not this re-check.
- Earlier CI fixed the batch-row menu interaction and passed the full `check` and `e2e` jobs on `a736c872`. The current commit changes only the migration filename and QA records, so GitHub checks must rerun after it is pushed.
- Browser Use performed read-only checks; no shared data was written. Neither database was changed.
