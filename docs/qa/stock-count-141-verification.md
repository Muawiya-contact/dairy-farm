# Issue #141 stock-count verification

## Issue acceptance criteria

| Acceptance criterion | Implementation | Evidence/status |
|---|---|---|
| Create a snapshot with expected, counted, and variance quantities. | `inventory_counts`, per-lot `inventory_count_lines`, `inventory_count_sheet`, and the count summary. | **Auto:** `tests/db/inventory-stocktakes.test.ts` snapshot/post test; `tests/ui/inventory-stocktake.test.tsx` save/variance flow. |
| A non-zero variance requires a reason. | SQL checks line-level notes before review/post; owner review can save a reason. | **Auto:** `tests/db/inventory-stocktakes.test.ts` invalid/reason-required case; `tests/ui/inventory-stocktake.test.tsx` owner reason and post case. |
| Finalizing creates one audited adjustment and cannot be finalized twice. | Owner-only atomic `post_inventory_count`, deterministic movement request IDs, `SC-####` audit reason/reference, and posted status guard. | **Auto:** `tests/db/inventory-stocktakes.test.ts` idempotent post, different-request rejection, one movement in summary, and audit reason/reference. |
| PDF and account implications are clear. | Posted PDF includes per-lot results and “money/Galla/Kharcha did not change”; CSV carries matching line values. | **Auto:** `tests/inventory-stocktake-report.test.ts` PDF row parity and blind redaction; DB tests assert no expense change. **Manual:** open a posted PDF and compare account totals; live check blocked by staging parity. |

## Issue QA cases

| Case | Verification | Result |
|---|---|---|
| Concurrent stock movement after snapshot | Movement sequence changes make the line stale; submit/post block until recount. | **Auto:** `tests/db/inventory-stocktakes.test.ts` stale snapshot and stale-after-review tests. |
| Decimal units | Enter grams for a kilogram item and verify exact base conversion. | **Auto:** `tests/db/inventory-stocktakes.test.ts` gram-to-kilogram conversion and UI conversion case. |
| Negative count | Reject in SQL and in the form without saving. | **Auto:** DB invalid-values test; `tests/ui/inventory-stocktake.test.tsx` negative-entry test. |
| Count twice | Only one open count is allowed; same post request is idempotent; a different finalization request is rejected after posting. | **Auto:** DB one-open-count and idempotent-post tests. |
| Cancel | Cancel an open count without changing stock; posted counts cannot be cancelled. | **Auto:** DB cancellation and posted-count immutability assertions. |
| Offline / retry | Same start payload reuses its request ID after a transient failure; changed form gets a new ID. Posting retries cannot duplicate movements. | **Auto:** UI retry-ID test and DB idempotent-post test. **Manual:** actual browser offline/restore cycle not run; local app credentials are unavailable. |
| Closed period | Start and post must reject a locked month and preserve stock. | **Auto:** DB synthetic locked-month test. The app’s month-close action itself only closes past months, so the current-month lock is created directly in the isolated test database to exercise the guard. |

## QA standard results

| QA level | Result | Evidence / remaining check |
|---|---|---|
| Basic flow, loading/error states, phone and desktop layout | **Automated partial / live blocked** | Component tests cover basic start, save, review, and permissions. CI E2E passed on a clean local Supabase database. The PR preview renders the app shell, but Inventory data fails to load, so its stock-count controls and mobile layout cannot be exercised there. |
| Input validation | **Automated partial** | Negative and excessive precision are covered in DB and UI; unit mismatch is covered at SQL. Manual paste, extreme size, keyboard/touch behavior still need preview QA. |
| Business rules and account invariants | **Automated partial** | Variance, decimal conversion, expired wastage, historical count date, lock and no-expense effects have DB tests. Manual screen/PDF/CSV/account comparison still needs preview QA. |
| Permissions and security | **Automated partial** | Blind RPC redaction, revoked direct table access, view-only counter, and owner post behavior have DB/UI tests. Anonymous/demo and real Super-worker role behavior still need staging QA. |
| Failure and timing | **Automated partial** | Retry idempotency, stale version, concurrent-ledger staleness, and double-post protection are tested. Real two-device/network-interruption testing is not run. |
| Scale | **Automated partial** | PGlite scale test snapshots and pages 1,000 items without omissions. The prompt’s 5,000-item/15,000-lot timing target and production PostgreSQL `EXPLAIN` are not verified. |
| Regression | **Automated pass; preview data blocked** | After merging `origin/main`, the full suite passed **811 tests in 186 files**; the separate scale test passed. Stock-count DB/UI/export suites passed **24/24**. Latest PR CI passed: 811 unit/database tests, scale, lint, TypeScript, build, and **62 E2E passed / 15 skipped**. ESLint has 4 warnings and no errors. The bare local `npm run check` stopped at build-env validation because `NEXT_PUBLIC_APP_ENV` is absent; its build stage was rerun with test-only localhost values. |
| Migration on fresh DB and staging | **Local automated / staging blocked** | PGlite applies all checked-in migrations in the DB tests. The staging dry run stopped before applying the feature migration because remote versions are missing locally; no staging or production change was made. See [existing vs missing](../PR141-existing-vs-missing.md). |

## Browser and E2E result

- `browser-use --doctor` passed and found its isolated Chromium available.
- The latest GitHub Actions E2E run passed **62 tests with 15 skipped**, using its clean local Supabase database. A previous local attempt could not start Supabase because `newuidmap` failed with `Operation not permitted`.
- `browser-use --doctor` passed. On PR preview `https://deploy-preview-173--demo-dairy-app.netlify.app/inventory/?tab=stocktake`, the app shell rendered at 1026×732, but Inventory showed “Data nahi khula: Kuch ghalat ho gaya. Dobara koshish karein.” Stock-count controls were unavailable. Phone-width, role, PDF, and staging data-flow checks remain unverified until the preview’s database is accessible and migration history is reconciled.
- The successful build used `NEXT_PUBLIC_APP_ENV=test`, a localhost Supabase URL, and a placeholder publishable key; no real key or database was used.

## Browser QA for owner after staging parity is restored

Use only a disposable staging item and do not write production data.

1. Open **Inventory → Stock ginti** at 1440px. Confirm history, latest count, active count progress, and next suggested count date.
2. Start a count for all items, then one category and a selected-item scope. Confirm the preview line total includes each batch, each Purana line, and zero-stock items. Confirm a second active count is blocked.
3. Assign a Super worker and enable blind mode. As that worker verify the screen, network response, count PDF/blank print, and 360px/390px view never reveal expected quantity or variance. Confirm the worker can save counts but cannot post or cancel.
4. Count one normal lot, one Purana balance, and one zero-stock item. Enter a fractional quantity, change unit where compatible, and save. Confirm row totals and filters (`Sab`, `Baqi`, `Farq wale`, `Dobara ginein`) update; search by item and batch.
5. Submit with a non-zero variance and no reason; confirm it is blocked. Add a line reason, review the “Kya hoga” movement chip, and post with an owner reason.
6. In another tab, use or receive stock after starting a count. Confirm the line becomes stale and post is blocked until **Dobara ginein** and a new count are saved.
7. Add an unrecorded batch and count it. Confirm posting creates a new lot with the entered batch/expiry. Mark an expired lot for Zaya; confirm wastage removes it and its expired-stock alert clears.
8. Retry start and post after a simulated network interruption; confirm the same logical request does not create a second count or movement. Try posting a second time.
9. Cancel a separate open count; verify no movement. Close a month, then confirm a matching dated count cannot start or post.
10. Compare screen, posted PDF, blank print sheet, CSV, Stock History, item history, low-stock banner/bell, and Galla/Kharcha/Khata. Expected stock and variance must match; no financial total should change.

## Current environment blockers

- Staging migration history contains remote versions missing from this branch; `db push --dry-run` refused before any write. No migration was applied.
- The deployed PR preview is reachable, but its Inventory data-load error prevents live feature QA.
- The local machine has no configured `NEXT_PUBLIC_*` app settings; local Supabase startup is blocked by `newuidmap`. GitHub Actions supplied a clean local database and the complete E2E suite passed. Production was not touched.
