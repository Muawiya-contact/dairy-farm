# PR #152 — Milk withdrawal QA

## Checklist source and scope

The owner supplied the final PR #152 QA checklist covering treatment, vaccine, and deworming milk holds. This matrix records the checklist's cases and separates automated test evidence from live-preview checks. Worker, Super worker, Assistant/PIN login, and Settings Team remain PR #150's scope.

Results distinguish automated local database/UI tests from live PR-preview checks. The preview uses demo data; no real farm records were entered. Production was not accessed or changed.

## Results

| ID | Case | Test or exact manual steps | Result |
|---|---|---|---|
| 0.1 | Open the PR preview and confirm the app renders | Browser Use: open `/reports/milk/`; confirm the title and report content load | Pass — the rebased PR #152 Deploy Preview served head `ea69179` on 12 Dec 2026. Earlier report-pagination evidence below is retained with the commit that was tested. |
| 0.2 | Open an animal with health history | `tests/ui/animal-health-history.test.tsx` — history and treatment form cases | Automated pass |
| 0.3 | Treatment form labels and keyboard-readable controls | `tests/ui/animal-health-history.test.tsx` — labeled fields; manual: tab through each field and action | Automated pass; a full manual keyboard-only pass was not run |
| 0.4 | Phone layout at 390px, no clipped actions or horizontal page scroll | Browser Use at 390px and 360px on Janwar, Doodh, Khata, and Milk Report | Pass — document/body widths matched the viewport; report actions stayed in view. At 360px the embedded PDF frame was blank, but its “open in new tab” fallback opened and rendered the PDF. |
| 0.5 | Preview has no browser console errors during navigation and actions | Instrumented preview navigation and form/report interactions; inspected console and unhandled rejections | Pass — no console errors or unhandled rejections observed |
| 0.6 | Verify the QA uses staging/demo only | PR preview environment and local test DB; no production URL or production database used | Pass — production unchanged |
| 1.1 | Save a treatment without a milk hold | `tests/ui/animal-health-history.test.tsx` — normal health event save | Automated pass |
| 1.2 | Save a treatment with a withdrawal period | `tests/ui/animal-health-history.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` — treatment event and hold | Automated pass |
| 1.3 | Vaccine can create a milk hold when the owner has a vet/label date | `tests/ui/animal-health-history.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` | Automated pass |
| 1.4 | Deworming can create a hold; Checkup/Other cannot | `tests/ui/animal-health-history.test.tsx`; database rejects unsupported kinds | Automated pass |
| 1.5 | Hold starts no earlier than the health-event date | UI start-date validation; DB rejects earlier starts | Automated pass |
| 1.6 | Add and open a private prescription/report attachment | Manual: choose a PDF or JPEG under 10 MB; upload, reopen, refresh its private link; verify non-authorized users cannot view | Manual pending |
| 1.7 | Treatment cost is recorded once in Kharcha/Galla | `tests/db/owner-rls.test.ts`, `tests/db/health-event.test.ts`, and `tests/ui/animal-health-history.test.tsx` — linked health expense | Automated pass |
| 1.8 | Private clinical details remain owner-only | `tests/ui/animal-health-history.test.tsx` — editor sees shared event but not private details; attachment access tests | Automated pass |
| 2.1 | Required health-event title validation | `tests/ui/animal-health-history.test.tsx` — treatment form validation | Automated pass |
| 2.2 | Hold option appears for Treatment, Vaccine, Deworming only | UI kind-switch tests; database rejects Checkup/Other holds | Automated pass |
| 2.3 | Hold end date is required | `tests/ui/animal-health-history.test.tsx` — required end and invalid range | Automated pass |
| 2.4 | Start date before treatment is rejected | `tests/ui/animal-health-history.test.tsx` and DB date constraints | Automated pass |
| 2.5 | Future start date is rejected; start is not beyond today | UI date max and DB date validation | Automated pass |
| 2.6 | End before start and hold longer than the ten-year limit are rejected | `tests/ui/animal-health-history.test.tsx`; DB maximum and date-order checks | Automated pass |
| 2.7 | Hold end date is inclusive; sale resumes the following day | `tests/db/milk-treatment-withdrawal.test.ts` — overlap, final hold day, and next-day sale | Automated pass |
| 2.8 | Missing held-animal milk row is rejected; explicit zero is valid | `tests/db/milk-treatment-withdrawal.test.ts` — missing attribution and zero-or-more row | Automated pass |
| 2.9 | A dry animal under treatment does not require a milk row | `tests/db/milk-treatment-withdrawal.test.ts` — dry animal case | Automated pass |
| 2.10 | Rapid duplicate save creates only one event and hold | `tests/ui/workflows.test.tsx` — double submit; DB flow checks unique hold allocation | Automated pass |
| 2.11 | Success, failure, disabled/loading state, retry, and entered-value retention | `tests/ui/workflows.test.tsx` and `tests/ui/animal-health-history.test.tsx` — success and failed save | Automated pass |
| 3.1 | Per Animal mode withholds only milk from the treated animal | `tests/db/milk-treatment-withdrawal.test.ts` — per-animal allocation | Automated pass |
| 3.2 | Milk from an unaffected animal remains saleable | `tests/db/milk-treatment-withdrawal.test.ts` — healthy animal sale | Automated pass |
| 3.3 | Withheld litres are included once in allocated stock and not treated as a sale | DB daily and shift distribution assertions | Automated pass |
| 3.4 | Total mode conservatively holds the whole shift and explains that impact | DB total-only case; `tests/ui/workflows.test.tsx` — warning and one-tap Per Animal switch | Automated pass |
| 3.5 | Sell up to the available saleable amount | `tests/db/milk-treatment-withdrawal.test.ts` — exact unaffected-animal allocation | Automated pass |
| 3.6 | Selling above remaining stock fails with no partial write | DB over-allocation rejection and backdated-conflict atomicity case | Automated pass |
| 3.7 | Held litres create no Khata debt, Galla cash, payment, expense, or income | DB per-animal report/payment/expense assertions | Automated pass |
| 3.8 | Two-animal case attributes hold to the matching animal only | DB per-animal and Dopehr cases | Automated pass |
| 3.9 | Overlapping periods on one animal do not double count; later expiry wins | `tests/db/milk-treatment-withdrawal.test.ts` — overlapping holds | Automated pass |
| 3.10 | Dopehr hold affects the correct shift and stock once | `tests/db/milk-treatment-withdrawal.test.ts` — Dopehr shift test | Automated pass |
| 3.11 | Chiller opening/closing balance reflects the held stock | `tests/db/milk-treatment-withdrawal.test.ts` — shift opening plus production minus allocation | Automated pass |
| 3.12 | Held animal can be recorded at zero litres without creating a hold quantity | `tests/db/milk-treatment-withdrawal.test.ts` — zero-row attribution | Automated pass |
| 3.13 | Past shifts inside a hold require an explicit animal litres value too | `tests/db/milk-treatment-withdrawal.test.ts` — retroactive attribution requirement | Automated pass |
| 4.1 | Backdated hold with no conflicting sales can be saved | `tests/db/milk-treatment-withdrawal.test.ts` — historical hold/correction | Automated pass |
| 4.2 | Backdated hold conflicting with existing allocations saves nothing | `tests/db/milk-treatment-withdrawal.test.ts` — transaction rollback for event, hold, audit, and disposition | Automated pass |
| 4.3 | Correct or lengthen a hold with a reason | DB correction/version/audit test; UI correction test | Automated pass |
| 4.4 | Shorten a hold with a reason and recalculate milk allocations | DB correction test; historical milk correction test | Automated pass |
| 4.5 | Cancel a hold with a reason | DB correction and audit test | Automated pass |
| 4.6 | Reopen a cancelled hold with corrected dates and a reason | DB correction and UI re-open test | Automated pass |
| 4.7 | Blank/too-short correction reason is rejected; maximum length is bounded | DB correction validation and UI reason validation | Automated pass |
| 4.8 | Two-tab stale edit is rejected without overwriting newer dates | DB optimistic version check — `MILK_WITHDRAWAL_STALE` | Automated pass |
| 4.9 | Correct an old milk entry within a hold; stock and audit snapshot update together | `tests/db/milk-treatment-withdrawal.test.ts` — historical correction | Automated pass |
| 5.1 | New hold in a locked month is rejected | `tests/db/milk-treatment-withdrawal.test.ts` — month lock create | Automated pass |
| 5.2 | Locked hold cannot be edited or cancelled | `tests/db/milk-treatment-withdrawal.test.ts` — locked correction | Automated pass |
| 5.3 | Expired subscription blocks withdrawal correction without changing the row | `tests/db/milk-treatment-withdrawal.test.ts` — subscription lock | Automated pass |
| 5.4 | Non-owner direct API call is denied | `tests/db/milk-treatment-withdrawal.test.ts` — owner permissions | Automated pass |
| 5.5 | Demo mode supports preview flow without granting anonymous production writes | `tests/db/milk-treatment-withdrawal.test.ts` — demo flow; migration policy audit | Automated pass |
| 5.6 | Direct table update/delete of a hold is denied | `tests/db/milk-treatment-withdrawal.test.ts` — direct-table permissions | Automated pass |
| 5.7 | Health-event deletion cannot orphan a milk hold | `tests/db/milk-treatment-withdrawal.test.ts` — foreign-key protection | Automated pass |
| 5.8 | Create/correct/shorten/cancel/reopen actions each produce an attributable audit row | `tests/db/milk-treatment-withdrawal.test.ts` — before/after values, actor, reason, and count | Automated pass |
| 6.1 | Report summary totals reconcile with daily rows | `tests/ui/milk-report.test.tsx`; DB distribution summary assertions | Automated pass |
| 6.2 | Report lists held animal, shift, held litres, and hold-through date | `tests/ui/milk-report.test.tsx` — held-animal PDF and visible row | Automated pass |
| 6.3 | CSV includes summary, daily, shift, hold, and customer values shown in the report | `tests/ui/milk-report.test.tsx` — CSV content, date range, values, and success message | Automated pass |
| 6.4 | PDF includes the matching report sections and held litres | `tests/ui/milk-report.test.tsx` — PDF sections/row values and filename | Automated pass |
| 6.5 | Cancelled holds are absent from sale-hold results and reports | `tests/db/milk-treatment-withdrawal.test.ts` — cancellation reconciliation removes the withheld disposition, report row, and restores only unsold milk | Automated pass |
| 6.6 | Daily closing = opening + produced − sold − free − farm use − waste − hold | `tests/db/milk-treatment-withdrawal.test.ts` — exact daily reconciliation | Automated pass |
| 6.7 | Next day's opening equals prior day's closing | DB mid-range opening/closing assertions | Automated pass |
| 6.8 | Report closing balance matches Doodh shift/day balance | DB compares report and Doodh distribution summary | Automated pass |
| 6.9 | A report beginning mid-hold carries the previous closing balance | `tests/db/milk-treatment-withdrawal.test.ts` — second-day report range | Automated pass |
| 6.10 | Days without holds preserve the previous milk-report closing behavior | DB range test checks a no-hold date; existing reporting-period regressions | Automated pass |
| 6.11 | Free milk, farm use, and wastage remain separate from treatment holds | DB reconciliation and report detail tests | Automated pass |
| 6.12 | Shift rows reconcile, including noon/Dopehr and held-animal details | DB Dopehr + shift report; UI report shift export test | Automated pass |
| 6.13 | Customer litres, billed amount, paid amount, and balance agree in report/PDF/CSV | `tests/ui/milk-report.test.tsx` — customer row and exports | Automated pass |
| 6.14 | Invalid, future, reversed, or overlong report date range is blocked | `tests/ui/milk-report.test.tsx` and reporting period range validation | Automated pass |
| 7.1 | Month, year, and two-year reports load quickly and preserve correct totals | `tests/db/milk-withdrawal-scale.test.ts` — generated local PGlite dataset; Browser Use live report timing | Pass — on current branch deploy `53b11fd`, year selection settled in 0.72 s (346 daily rows, 59 shifts) and the 2024-12-12–2026-12-12 range in 0.68 s (731 daily rows, 59 shifts). The same paginated code's month preset took 1.05 s on `2e93def` (12 daily rows). Each long table shows at most 50 rows per page; totals and page count boundaries were correct. |
| 7.2 | Ten or more held animals at once keep the milk-entry list usable and show the latest expiry | `tests/ui/workflows.test.tsx` — 12 active holds; live data was not changed | Automated pass — Per Animal mode lists all 12 inputs, and the banner and each animal row show the latest applicable end date. |
| 7.3 | Phone 360/390px treatment form, hold banner, hold allocation, and correction form fit without sideways scroll | Browser Use responsive checks; UI tests for hold and correction forms | Partial — page width and report actions were checked at 360/390px; form workflows pass automated UI tests. The full hold/correction flow was not manually walked on a phone-sized preview. |
| 7.4 | Slow/no network during save gives a clear error, leaves no partial data, and allows retry | `tests/ui/workflows.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` transaction rollback cases | Partial — duplicate-submit protection, failed-save feedback/retry, and database atomicity are covered by automated checks; an offline or throttled live-browser save was not simulated. |
| 8.1 | Normal milk entry without a hold remains unchanged | `tests/ui/workflows.test.tsx`; DB no-hold daily report case | Automated pass |
| 8.2 | Existing milk correction/audit still works | `tests/ui/workflows.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` — corrected historical milk | Automated pass |
| 8.3 | Health entries without a hold still link medical cost once to expenses | `tests/ui/animal-health-history.test.tsx`; health-event DB regression tests | Automated pass |
| 8.4 | Khata bills, dashboard, and finance remain unchanged on days without holds | General reporting/Khata regression suites plus no-hold DB rows; manual: compare preview summaries before/after no-hold test | Automated pass; no before/after manual comparison was made because preview records were kept read-only |
| 9.1 | Janwar list marks only currently held animals | `tests/ui/animal-list-order.test.tsx`; `milk_withdrawal_overview` database tests | Automated pass |
| 9.2 | Animal profile badge links to its health entry | `tests/ui/animal-profile.test.tsx` | Automated pass |
| 9.3 | Home shows the held-animal card and links to Doodh | `tests/ui/dashboard-missing-milk.test.tsx` | Automated pass |
| 9.4 | Last hold day says sale resumes tomorrow | `tests/ui/dashboard-missing-milk.test.tsx` | Automated pass |
| 9.5 | Hold expires the day after its inclusive end date | `tests/db/milk-treatment-withdrawal.test.ts` — overview is empty on the next day | Automated pass |
| 9.6 | Cancellation removes the animal from active hold overview and reports | `tests/db/milk-treatment-withdrawal.test.ts` — cancellation reconciles stock, overview, and report | Automated pass |
| 9.7 | Doodh shows held litres beside saleable stock | `tests/milk-entry.test.ts`; `tests/ui/workflows.test.tsx` | Automated pass |
| 9.8 | Screen/CSV/PDF include event type for vaccine and deworming holds | `tests/ui/milk-report.test.tsx`; database report payload assertions | Automated pass |
| 9.9 | Home still renders when the hold overview fails to load | `tests/ui/dashboard-missing-milk.test.tsx` — failed request does not block dashboard | Automated pass |
| 9.10 | Attachment upload/open/private access | UI and database RLS tests; no upload was performed in shared preview | Automated access checks pass; live upload/reopen pending |
| 9.11 | Year/two-year report timing target | Browser Use against the `53b11fd` branch deploy; page-boundary checks also on `2e93def` | Pass — year and 2-year range settled in 0.72 s and 0.68 s on `53b11fd`; the 2-year range displayed 731 daily rows (15 pages at 50/page). Page 2 and the final 31-row page, including disabled Next, were confirmed on `2e93def`; `53b11fd` changes only how the page resets when refreshed data shrinks. |

## Manual preview QA performed

The original treatment/hold pass used the PR Deploy Preview at `https://deploy-preview-152--demo-dairy-app.netlify.app/reports/milk/`, built from `e099055`. The report-pagination follow-up was verified on the Netlify branch deploy at `https://pr152-pagination-qa--demo-dairy-app.netlify.app/reports/milk/`, built from `53b11fd`; commit-specific results below remain historical evidence. On 12 Dec 2026, the rebased PR Deploy Preview served `ea69179`. Animal 104's synthetic QA health records were left untouched; no shared demo rows were added or edited.

- In the new health form, the milk-hold checkbox was present for Vaccine and remained present after switching to Deworming. Switching to Checkup removed the checkbox; switching back to Vaccine restored it unchecked.
- Checking the box showed start/end date fields and all six shortcuts (+3/+5/+7/+14/+21/+28). With the farm date 12 Dec 2026, +7 set the final day to 19 Dec 2026.
- Entered a temporary title, cleared the required final date, and clicked Save. Native validation focused the final-date field and displayed “Please fill out this field.” No health event was saved. The form was discarded, and the browser was returned to its original preview tab.
- These steps only exercised the form. The live pass did not create a hold, milk entry, payment, expense, or attachment. Save/correction/cancellation, stock reconciliation, money separation, report exports, and date/role/lock rules are covered by the automated UI/database tests listed above; shared preview lifecycle data was not modified.
- Pagination on the `53b11fd` branch deploy: selecting `Saal` returned 346 daily rows and 59 shifts in 0.72 seconds; the custom range 2024-12-12 to 2026-12-12 returned 731 daily rows and 59 shifts in 0.68 seconds. The live page showed 50 rows and a 15-page daily range. Page 2 (rows 51–100), page 15 (rows 701–731), disabled Next, shift pagination (50 then 9 rows), and reset after changing the range were checked on `2e93def`; the pagination logic is unchanged in `53b11fd` apart from resetting to page one when refreshed data shrinks.
- At 360px and 390px, `documentElement.scrollWidth` and `body.scrollWidth` matched the viewport; CSV, PDF, preview, share, print, and pagination buttons stayed within the viewport. Wide report tables scroll inside their card, without horizontal page overflow. The month preset timing of 1.05 seconds and its 12 daily rows were measured on `2e93def`.
- On the rebased preview, the Sehat tabs updated the URL and followed browser Back/Forward/reload. At 390 × 844, the page and body stayed 390 px wide; the tab strip had its own horizontal scroll area. On desktop, entering Settings collapsed the sidebar, and returning Home after expanding it restored the expanded sidebar. The browser console showed no errors.
- With the 2-year range active on the current `53b11fd` branch deploy, the live CSV blob contained all 731 daily rows, the final date (2026-12-12), and the final customer row. The PDF generation flow produced a 6,658,453-byte `application/pdf` blob and announced the preview state. The browser QA intercepted downloads to avoid creating test files. The UI regression test additionally asserts full row counts reach the PDF builder for all four sections even when table pages are active.
- Before pagination, the attached browser measured the year report at about 3.8 seconds; the 50-row cap brought the measured 1-year/two-year runs below the checklist's 2-second target.

Earlier live passes are recorded separately by tested preview commit: `c92ecd5` for report totals/CSV/PDF and held-stock reconciliation, and `f790cb8` for 360px/390px layout and report actions. On those runs the Milk Report showed 903.48 L opening + 23 L production = 926.48 L available; 8 L sold + 5 L held = 13 L allocated; 913.48 L closing. CSV/PDF matched the visible rows. The PDF rendered in a new tab when the inline frame was blank at 360px. Janwar, Doodh, Khata, and Milk Report had no page-level horizontal overflow, and console checks reported no errors. Physical phone PDF readers, private-attachment upload/access, and non-owner live-login paths were not manually verified.

Screenshots from the PR preview and draft deploy:

- [Milk entry at 390px](screenshots/pr152-milk-entry-390.png)
- [Milk report at 390px](screenshots/pr152-milk-report-390.png)
- [Treatment form at 390px](screenshots/pr152-treatment-form-390.png)
- [PDF preview fallback at 360px](screenshots/pr152-pdf-preview-360.png)
- [Rendered PDF tab at 360px](screenshots/pr152-pdf-tab-360.png)
- [Milk Report pagination at 360px](screenshots/pr152-report-pagination-360.png)

Cases requiring new or modified records (such as overlapping holds, sale conflicts, or correction/cancellation lifecycle) were validated by automated database/UI tests rather than writing new business records into the shared demo. The old synthetic hold is expired on the current farm date and was left untouched.

## Decisions for the PR

1. **Total mode:** keep conservative whole-shift hold; show a clear warning and a one-tap switch to Per Animal mode.
2. **Historical attribution:** require an explicit zero-or-more milk value for every held milking animal on any date in the hold, including backdated dates. Dry/non-milking animals are excluded. Old milk corrections remain available and audited.
3. **Future hold start:** disallow it. Treatment is entered when it happens; the end date may be set ahead within the configured ten-year bound.
4. **Branch order:** PR #150 has merged. PR #152 is open, targets `main`, is not a draft, and is rebased onto `ff3c8ff`. On app head `ea69179`, unit/check, E2E (60 passed, 15 skipped), architecture, and Deploy Preview checks passed. The first E2E attempt had one Settings/sidebar assertion failure; the retry and live-preview navigation both passed.

## Staging migration audit

Earlier work applied the PR #152 treatment-withdrawal schema to staging only. After PR #150 merged, both its staging helper and the withdrawal migration used version `20261211000008`. The withdrawal migration was moved to the unused standard version `20261211000005`, which sorts before its dependent migrations. A read-only staging catalog check confirmed the withdrawal tables and columns, constraints, indexes, policies, RLS, triggers, and RPC functions are present. On 12 Dec 2026, Codex, authorized by Muawiya Amir, registered `20261211000005` as applied in the staging migration history; its SQL was not rerun. The migration list now matches every migration in this checkout. Three unrelated remote-only versions (`20261210235959`, `20261212120000`, and `20261212120100`) remain outside this PR and were not modified, so whole-repository/staging parity is not claimed. The Sehat section tabs add no schema changes. Production was not accessed or changed.
