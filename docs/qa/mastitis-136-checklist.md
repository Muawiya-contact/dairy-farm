# Issue #136 QA: Mastitis quarter history and repeat alerts

**PR:** [#164](https://github.com/Muawiya-contact/dairy-farm/pull/164)
**Preview:** <https://deploy-preview-164--demo-dairy-app.netlify.app/>
**Data rule:** staging DEMO records only; use `QA-MASTITIS-*` tags and no real farm, customer, or financial information.

## Verification summary

- [x] The preview showed the DEMO banner. The synthetic animal `QA-MASTITIS-20261217-CODEX164` was used for the browser checks. Its saved, corrected, and voided history is retained for audit; the QA entries used zero cost and no milk hold.
- [x] The #164 migration `20261213150000_mastitis_quarter_history.sql` is present locally and recorded in the staging migration ledger. This review did not apply, repair, or change any other migration and did not access production.
- [x] Local `npm run check` passed: 770 tests, scale test, lint (0 errors; 4 existing warnings), TypeScript, and production build. Scale timings from this pass: alerts 314 ms, quarter summary 3 ms, report page 333 ms.
- [x] Commit `d3c80bff` is deployed to the PR preview. On reload, the profile and top alert both explain the 28-day case gap separately from the one case in the current rolling 30-day view.
- [x] At 360px, document width remained 360px, the close target measured 44×44px, and the DEMO, Mastitis, and inventory notices stacked without overlap. Closing the synthetic Mastitis alert hid it after reload while the profile repeat alert and case history remained visible.
- [x] CI `check` and full Playwright `e2e` passed on head `640fee88`; architecture rules and the Deploy Preview also passed. Earlier CI exposed a mobile Settings selector test issue and two timing-sensitive DOM assertions; the mobile test now taps its custom option, and the UI tests wait for locale/focus effects before asserting.
- [x] A later CI run exposed a desktop Settings menu restore failure. Commit `c665c94f` updates the saved preference when the user deliberately toggles the menu inside Settings. The existing E2E regression flow now passes on branch head `07917977`.
- [x] The preview had overlapping sticky alerts; the Mastitis warning and inventory alerts now share one sticky stack. The owner E2E flow checks that the Mastitis close button remains usable while both banners exist.
- [x] `browser-use --doctor` passed. A production build served on localhost was checked in Browser Use: Settings collapsed the menu; after manually expanding it in Settings, returning Home kept it expanded. Local database-backed E2E could not run because Docker is unavailable; full Playwright E2E passed in CI. This browser check used no saved records and changed no shared staging data.

## Issue acceptance criteria

| Acceptance criterion | Verification |
| --- | --- |
| Save the affected quarter(s), CMT/condition, severity, and treatment details | **Auto:** `tests/db/mastitis-cases.test.ts` validates all four quarters, per-quarter and whole/unknown scopes, private details, and generic shared health events. **Preview:** synthetic register entry and retained history. |
| Show chronological quarter history on the animal profile | **Auto:** DB history and report tests; UI pagination/sort/void-filter tests in `tests/ui/mastitis-register.test.tsx`. **Preview:** history, quarter map, and void history inspected. |
| One readable repeat alert for active cases inside the configured window | **Auto:** inclusive/31-day boundaries, same/different quarters, three cases producing one animal alert, voided/inactive history, and 7–120 day settings in `tests/db/mastitis-cases.test.ts`. **Preview:** alert survived reload for the valid 28-day pair; the UI now explains both the pair gap and rolling count. |
| Filtered animal report and PDF match the screen | **Auto:** `tests/db/mastitis-cases.test.ts`, `tests/ui/animal-report.test.tsx`, and `tests/export-data.test.ts` cover filters, totals, paging, print/PDF parity, and large-report limits. **Preview:** AB-filtered report totals and both PDF pages were visually inspected; screenshots are linked below. |

## Level 1 — Basic flow

- [x] Empty register, loading/error affordances, successful save, correction, void, and saved history are covered by `tests/ui/mastitis-register.test.tsx` and the DB cases suite.
- [x] Desktop and 360px phone E2E flow covers animal creation, all-quarter save, repeat, correction, void, and history retention: `e2e/mastitis.spec.ts` (mobile and desktop projects).
- [x] Preview DEMO state, synthetic record, repeat behavior, and report were checked in Browser Use. At 360px the final preview has no horizontal overflow and its stacked warning remains dismissible; prior 390px inspection measured 44×44px CMT controls.
- [x] Case form labels, errors, and success messages use Roman Urdu. Zero-cost saves do not claim an expense was recorded; the UI test checks this.

## Level 2 — Validation and edge cases

- [x] Empty scope, missing quarter, missing/future/too-old dates, exited animals, invalid scope, duplicate quarter, invalid CMT/condition, `NaN` cost, invalid withdrawal dates, and locked-month writes are rejected: `tests/ui/mastitis-register.test.tsx` and `tests/db/mastitis-cases.test.ts`.
- [x] Whole udder and unknown scope save without quarter rows; null CMT displays “Darj nahi”; all four quarter codes and buffalo records are covered by DB/UI tests.
- [x] Too-short correction/void reasons and paise-format/negative amounts produce Roman Urdu errors; typed form values remain available for correction.
- [x] Browser validation and direct RPC validation are both exercised; invalid direct writes cannot bypass database rules.

## Level 3 — Business rules, milk hold, and money

- [x] A positive treatment cost creates one linked expense; case, expense, and whole-animal milk hold are atomic. Failure leaves no partial case/expense/hold: `tests/db/mastitis-cases.test.ts`.
- [x] Zero-cost cases create no expense. Retrying the same request and concurrent duplicate requests create one case, one expense, and one hold at most.
- [x] Correcting a case does not change its linked expense. Voiding preserves expense history and only cancels a linked milk hold when explicitly selected; default unchecked behavior is tested.
- [x] The preview QA records used cost 0 and no hold, so no staging Galla/expense/hold balance was altered. Positive-money and hold reconciliation is covered in the isolated DB tests.

## Level 4 — Permissions and privacy

- [x] Owner and staging-demo access, normal worker/super-worker denial, anonymous access rules, direct RPC access, and RLS are covered by `tests/db/mastitis-cases.test.ts`.
- [x] Shared health events contain only the generic health title and owner-only-detail notice; private diagnosis and notes stay in the protected Mastitis tables.
- [x] Live preview role switching with separate owner/worker accounts was not performed; no worker credentials were available in the isolated browser. The database permission tests are the evidence for role enforcement.
- [x] No secrets or real customer/animal data were added to the repository or the preview QA records.

## Level 5 — Failure, timing, and lifecycle

- [x] UI double-submit is guarded and concurrent identical requests are idempotent; both UI and database paths are tested.
- [x] Stale concurrent correction is rejected without overwriting newer data; correction and void operations are blocked for locked months.
- [x] Sold and dead animals leave the current alert list while their Mastitis history remains available; `tests/db/mastitis-cases.test.ts` covers both lifecycle states.
- [x] Voided cases are excluded from repeat calculations but remain visible when void history is enabled.

## Level 6 — Scale and export

- [x] Local PGlite generated 5,000 animals, 50,000 health events, and 10,000 Mastitis cases. Latest measured query times: alerts 314 ms, quarter summary 3 ms, report page 333 ms; all below the 1.5-second budget.
- [x] `EXPLAIN ANALYZE` used `mastitis_case_animal_date_idx` for quarter history. The full report/export paths are paginated; PDF tests verify all matching pages and the phone-safe size limit.
- [x] Two-page report PDF was visually checked for filters, repeated row identity, totals, and all health fields. Evidence: [page 1](evidence/mastitis-report-pdf-page-1.png), [page 2](evidence/mastitis-report-pdf-page-2.png).
- [x] Large exports return a clear limit path before attempting to render an oversized phone PDF; covered by `tests/ui/animal-report.test.tsx`.

## Level 7 — Regression, migration, and release checks

- [x] Latest `origin/main` (`e3007dba`) is an ancestor of branch head `07917977`. Final `git fetch origin main:refs/remotes/origin/main` and `git merge origin/main` returned `Already up to date`.
- [x] `src/lib/database.types.ts`, `docs/DEPLOY.md`, and `docs/steps/step-2-animal-lifecycle.md` include the migration/schema and deploy information.
- [x] The branch contains one PR migration: `20261213150000_mastitis_quarter_history.sql`. `npx supabase migration list --project-ref dlirssfoazlxzyamsltv` reports that exact version locally and remotely.
- [x] Staging has additional versions from other open PRs, and the staging-wide dry run cannot be used as a clean whole-branch parity check. Per the owner’s explicit scope direction, those unrelated migrations were not modified, repaired, or applied; only the #164 version is in this audit.
- [x] Production was not accessed or changed.
- [x] GitHub `check` (5m13s) and full Playwright `e2e` (6m49s) passed in run `50052069011` at head `07917977`; architecture rules and the Deploy Preview passed. The PR body records the scope, current test evidence, and staging migration audit.
- [x] The signed-in staging Supabase account was verified in the live Dashboard; the owner confirmed it is the same account used for the earlier migration apply. The email is redacted from this public audit.
- [x] Final main sync and checks were complete on head `07917977`; this checklist update records the settings regression fix and current evidence.

## Manual QA flow for the current preview

Use only a new synthetic `QA-MASTITIS-<unique>` animal. Record its current history before beginning. Do not enter a real farm name, diagnosis, customer, or financial amount.

1. Open the animal’s **Sehat → Mastitis** tab. Verify the DEMO banner, empty state, loading state, Roman Urdu errors, and quarter map.
2. Save one case selecting AB, AD, PB, and PD with distinct CMT values and conditions. Reload; verify all four quarter labels and values in chronological history.
3. Save individual-quarter cases, then whole-udder and unknown-scope cases. Confirm the latter two have no quarter rows and a null CMT reads “Darj nahi.”
4. Save two dated cases 12–30 days apart, first on AB and then AB again. Confirm one repeat alert, the repeated-quarter text, the actual inter-case gap, and the current rolling-window count. Repeat with another quarter; confirm it remains a repeat without same-quarter wording. Dismiss the top alert; reload and confirm it stays dismissed while the tab alert remains.
5. Try exactly 30 days apart and 31 days apart. Confirm the inclusive boundary repeats and the 31-day case does not. Change the owner repeat setting to 15 days and back to 30; confirm the expected alert transition.
6. Correct a case with a reason; verify its version/history, actor/time, and that expense/milk-hold values did not change. Void another case first with the hold-cancel box unchecked, then in a separate synthetic case with it checked. Confirm retained history and repeat recalculation.
7. Save one positive-cost case using a synthetic account/category. Verify exactly one expense and one whole-animal hold; retry Save and confirm no duplicate. Compare Galla/expense totals before and after correction/void.
8. Mark a synthetic animal sold, then dead in separate test records. Confirm each leaves active alerts but keeps the Mastitis history and report rows. Attempt a new case after exit and confirm the Roman Urdu date error.
9. Filter the Sehat report by Mastitis, AB, and voided status. Compare row values and totals with the screen; open/download the PDF and inspect every page. At 360px and 390px, check overflow, the 2×2 quarter map, target size, dialog, top-alert stack, and tab navigation.

This manual flow supplements the automated checks. Native OS share sheets, a physical printer, and a separate worker login require a corresponding device/account; they are not represented as completed browser checks.

### Staging migration audit

- Migration versions applied: `20261213150000` (`mastitis_quarter_history`); no other versions applied in this PR pass
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: Muawiya Amir (`@Muawiya-contact`)
- Executed by: Codex agent through the signed-in Supabase Dashboard SQL Editor (earlier authorized apply; no apply was performed in this QA pass)
- Supabase account used: the live staging Dashboard showed the signed-in account, and the owner confirmed it was the same account used for the earlier authorized apply. The identifying email is redacted from this public QA record.
- Parity checked by: Codex agent with `npx supabase migration list --project-ref dlirssfoazlxzyamsltv`; exact #164 version matches local and remote. Whole-branch parity is affected by unrelated versions described above.
- Applied at (UTC): 2026-12-15, before 03:32:06 UTC; SQL Editor did not expose the exact execution timestamp
- Verification: four new tables, defaults, indexes, triggers, RLS, grants, and nine security-definer RPCs were verified after apply; the target version remains recorded remotely. The DB-wide dry run is blocked by versions from other PRs; no history repair was attempted.
- Production changed: No
