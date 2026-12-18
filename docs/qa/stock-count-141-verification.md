# Issue #141 stock-count verification

## Issue acceptance criteria

| Acceptance criterion | Implementation | Evidence/status |
|---|---|---|
| Create a snapshot with expected, counted, and variance quantities. | `inventory_counts`, per-lot `inventory_count_lines`, `inventory_count_sheet`, and the count summary. | **Auto:** `tests/db/inventory-stocktakes.test.ts` snapshot/post test; `tests/ui/inventory-stocktake.test.tsx` save/variance flow. |
| A non-zero variance requires a reason. | The owner must give a posting reason; a line note takes precedence when provided. | **Auto:** `tests/db/inventory-stocktakes.test.ts` owner-reason fallback and invalid-reason cases; `tests/ui/inventory-stocktake.test.tsx` owner reason and post case. |
| Finalizing creates one audited adjustment and cannot be finalized twice. | Owner-only atomic `post_inventory_count`, deterministic movement request IDs, `SC-####` audit reason/reference, and posted status guard. | **Auto:** `tests/db/inventory-stocktakes.test.ts` idempotent post, different-request rejection, one movement in summary, and audit reason/reference. |
| PDF and account implications are clear. | Posted PDF includes per-lot results and “money/Galla/Kharcha did not change”; CSV carries matching line values. | **Auto:** `tests/inventory-stocktake-report.test.ts` PDF row parity and blind redaction; DB tests assert no expense change. **Live:** the staged QA count was cancelled before posting; staging confirmed it produced zero stock movements. A posted PDF/account comparison was not performed live. |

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
| Basic flow, loading/error states, phone and desktop layout | **Automated + live partial pass** | Component tests cover start, save, review, permissions, errors, and empty states; CI E2E passed on a clean local Supabase database. Live PR preview passed start → save six lines → submit for review → cancel at 1026px. At 390px, document/body width stayed 390px with no horizontal overflow. |
| Input validation | **Automated + live partial pass** | Negative and excessive precision are covered in DB and UI; unit mismatch is covered at SQL. On the live preview, `-1` showed a clear validation error and stayed unsaved; an empty count could not be submitted because progress was 0/6. Paste, extreme size, and keyboard/touch behavior remain unverified live. |
| Business rules and account invariants | **Automated pass; live draft flow pass** | Variance, decimal conversion, expired wastage, locked month, and no-expense effects have DB tests. The live count was submitted then cancelled, and a read-only staging query found six count lines and zero movement rows for it. Live posting, posted PDF/CSV, and before/after financial totals were not tested to avoid changing shared staging stock. |
| Permissions and security | **Automated partial** | Blind RPC redaction, revoked direct table access, view-only counter, and owner post behavior have DB/UI tests. Anonymous/demo and real Super-worker role behavior still need staging QA. |
| Failure and timing | **Automated partial** | Retry idempotency, stale version, concurrent-ledger staleness, and double-post protection are tested. Real two-device/network-interruption testing is not run. |
| Scale | **Automated partial** | PGlite scale test snapshots and pages 1,000 items without omissions. The prompt’s 5,000-item/15,000-lot timing target and production PostgreSQL `EXPLAIN` are not verified. |
| Regression | **Current targeted checks pass; refreshed PR CI pending** | Previous PR head passed 811 tests in 186 files, scale, lint, TypeScript, build, and 62 E2E / 15 skipped. The current changes pass the focused stocktake DB/UI/report suites **26/26**, targeted ESLint, and `tsc --noEmit`; GitHub will rerun the complete checks after push. ESLint had 4 warnings and no errors on the previous full run. |
| Migration on fresh DB and staging | **Automated and staging migration verified** | PGlite applies checked-in migrations in DB tests. Migrations `20261217120000_inventory_stocktakes` and `20261218120000_inventory_stocktake_owner_reason` plus `20261218120001_inventory_stocktake_reason_length` were applied to `dairy-staging` only and their versions recorded; verification confirmed the count tables, RPCs, movement link, lock trigger, snapshot RPC, sequence, worker numbers, and history function. Unrelated migration-history differences remain untouched. See [existing vs missing](../PR141-existing-vs-missing.md). |

## Browser and E2E result

- `browser-use --doctor` passed and found its isolated Chromium available.
- The latest GitHub Actions E2E run passed **62 tests with 15 skipped**, using its clean local Supabase database. A previous local attempt could not start Supabase because `newuidmap` failed with `Operation not permitted`.
- `browser-use --doctor` passed. On PR preview `https://deploy-preview-173--demo-dairy-app.netlify.app/inventory/?tab=stocktake`, Inventory loaded against staging after the target migration.
- Live flow: started `SC-0001` with six lines, saved quantities 55, 90, 10, 150, 1, and 31 in the listed item order, reached 6/6, submitted for owner review, then cancelled with a QA reason. No posting was performed. A read-only query confirmed status `cancelled`, six lines, and zero `inventory_movements` linked to the count. This left shared stock unchanged.
- Live validation: entering `-1` produced the expected non-negative quantity error; an empty count remained at 0/6 and could not be submitted. At 390px, page and body widths matched the viewport with no horizontal overflow.
- Repeated review found the “Agli ginti” month-end suggestion was one month late when there was no posted count. The calculation and regression test were fixed. A second review corrected the owner-reason fallback in the submit/post functions and bounded movement references to the ledger limit; the updated preview must show the corrected month-end after the branch update.
- Live posting, a posted PDF/CSV comparison, blind-worker login, offline retry, and a real concurrent movement were not performed on staging. Automated DB/UI/report tests cover those paths; the PR CI E2E run passed **62 tests / 15 skipped**.
- The successful build used `NEXT_PUBLIC_APP_ENV=test`, a localhost Supabase URL, and a placeholder publishable key; no real key or database was used.

## Remaining manual QA

Use only a disposable staging item and do not write production data.

1. Open **Inventory → Stock ginti** at 1440px. Confirm history, latest count, active count progress, and next suggested count date.
2. Start a count for all items, then one category and a selected-item scope. Confirm the preview line total includes each batch, each Purana line, and zero-stock items. Confirm a second active count is blocked.
3. Assign a Super worker and enable blind mode. As that worker verify the screen, network response, count PDF/blank print, and 360px/390px view never reveal expected quantity or variance. Confirm the worker can save counts but cannot post or cancel.
4. Count one normal lot, one Purana balance, and one zero-stock item. Enter a fractional quantity, change unit where compatible, and save. Confirm row totals and filters (`Sab`, `Baqi`, `Farq wale`, `Dobara ginein`) update; search by item and batch.
5. Submit a non-zero variance without a line note, review the “Kya hoga” chip, and confirm posting requires an owner reason. A line note can also be saved for a specific variance.
6. In another tab, use or receive stock after starting a count. Confirm the line becomes stale and post is blocked until **Dobara ginein** and a new count are saved.
7. Add an unrecorded batch and count it. Confirm posting creates a new lot with the entered batch/expiry. Mark an expired lot for Zaya; confirm wastage removes it and its expired-stock alert clears.
8. Retry start and post after a simulated network interruption; confirm the same logical request does not create a second count or movement. Try posting a second time.
9. Cancel a separate open count; verify no movement. Close a month, then confirm a matching dated count cannot start or post.
10. Compare screen, posted PDF, blank print sheet, CSV, Stock History, item history, low-stock banner/bell, and Galla/Kharcha/Khata. Expected stock and variance must match; no financial total should change.

## Remaining limitations

- The current application did not post a live count, so posted-report rendering and financial invariants were validated through automated tests, not by a live stock change.
- Remote migration history contains unrelated versions missing from this checkout, and this checkout also has local-only versions. They were not repaired or applied as part of PR #173. Only the three feature migrations were applied and recorded on staging.
- Direct local Supabase startup remains blocked by `newuidmap`; GitHub Actions supplied the clean test database. Production was not touched.
