# PR #152 — Treatment milk withdrawal QA

## Checklist source and scope

The task attachment referenced `PR152-QA-milk-hold-only.md`, but that file was not present in the supplied attachment directory. This is a **reconstructed 75-case matrix** from the pasted task's explicit required IDs and coverage. It is not represented as a verbatim copy of the missing checklist. The feature-only task text is the source for the IDs and intent below.

Results distinguish automated local database/UI tests from live PR-preview checks. The preview uses demo data; no real farm records were entered. Production was not accessed or changed.

## Results

| ID | Case | Test or exact manual steps | Result |
|---|---|---|---|
| 0.1 | Open the PR preview and confirm the app renders | Browser Use: open `/reports/milk/`; confirm the title and report content load | Pass — current head `c92ecd5` loaded on the PR #152 preview |
| 0.2 | Open an animal with health history | `tests/ui/animal-health-history.test.tsx` — history and treatment form cases | Automated pass |
| 0.3 | Treatment form labels and keyboard-readable controls | `tests/ui/animal-health-history.test.tsx` — labeled fields; manual: tab through each field and action | Automated pass; a full manual keyboard-only pass was not run |
| 0.4 | Phone layout at 390px, no clipped actions or horizontal page scroll | Browser Use at 390px and 360px on Janwar, Doodh, Khata, and Milk Report | Pass — document/body widths matched the viewport; report actions stayed in view. At 360px the embedded PDF frame was blank, but its “open in new tab” fallback opened and rendered the PDF. |
| 0.5 | Preview has no browser console errors during navigation and actions | Instrumented preview navigation and form/report interactions; inspected console and unhandled rejections | Pass — no console errors or unhandled rejections observed |
| 0.6 | Verify the QA uses staging/demo only | PR preview environment and local test DB; no production URL or production database used | Pass — production unchanged |
| 1.1 | Save a treatment without a milk hold | `tests/ui/animal-health-history.test.tsx` — normal health event save | Automated pass |
| 1.2 | Save a treatment with a withdrawal period | `tests/ui/animal-health-history.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` — treatment event and hold | Automated pass |
| 1.3 | Vaccine cannot create a milk hold | `tests/ui/animal-health-history.test.tsx`; DB date/health-kind validation case | Automated pass |
| 1.4 | Deworming and other non-treatment types do not show treatment hold controls | `tests/ui/animal-health-history.test.tsx` — non-treatment hides hold | Automated pass |
| 1.5 | Hold starts no earlier than the health event date | UI start-date validation; DB rejects pre-treatment date | Automated pass |
| 1.6 | Add and open a private prescription/report attachment | Manual: choose a PDF or JPEG under 10 MB; upload, reopen, refresh its private link; verify non-authorized users cannot view | Manual pending |
| 1.7 | Treatment cost is recorded once in Kharcha/Galla | `tests/db/owner-rls.test.ts`, `tests/db/health-event.test.ts`, and `tests/ui/animal-health-history.test.tsx` — linked health expense | Automated pass |
| 1.8 | Private clinical details remain owner-only | `tests/ui/animal-health-history.test.tsx` — editor sees shared event but not private details; attachment access tests | Automated pass |
| 2.1 | Required health-event title validation | `tests/ui/animal-health-history.test.tsx` — treatment form validation | Automated pass |
| 2.2 | Hold option appears only for treatment | `tests/ui/animal-health-history.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` — DB rejects non-treatment hold | Automated pass |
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
| 7.1 | Two-year dataset of 300 animals, 1,460 shifts, and 50 holds returns a correct report | `tests/db/milk-withdrawal-scale.test.ts` — generated local PGlite dataset | Pass — report 3,858 ms |
| 7.2 | Milk-entry allocation remains responsive at that scale | `tests/db/milk-withdrawal-scale.test.ts` — generated local PGlite dataset | Pass — save 25 ms |
| 8.1 | Normal milk entry without a hold remains unchanged | `tests/ui/workflows.test.tsx`; DB no-hold daily report case | Automated pass |
| 8.2 | Existing milk correction/audit still works | `tests/ui/workflows.test.tsx`; `tests/db/milk-treatment-withdrawal.test.ts` — corrected historical milk | Automated pass |
| 8.3 | Health entries without a hold still link medical cost once to expenses | `tests/ui/animal-health-history.test.tsx`; health-event DB regression tests | Automated pass |
| 8.4 | Khata bills, dashboard, and finance remain unchanged on days without holds | General reporting/Khata regression suites plus no-hold DB rows; manual: compare preview summaries before/after no-hold test | Automated pass; no before/after manual comparison was made because preview records were kept read-only |

## Manual preview QA performed

Checked the current head (`c92ecd5`) at `https://deploy-preview-152--demo-dairy-app.netlify.app` using the shared demo preview in read-only mode. No shared preview records were created, corrected, cancelled, or deleted.

- Animal 104 showed the pre-existing active synthetic QA hold and a cancelled QA record. The active banner showed the hold-through date of 11 Dec 2026.
- Opened the Treatment form and checked the milk-withdrawal option. The start date was bounded by the health-event date and today; the end date was required and bounded by the start date and ten-year maximum. Saving with required fields blank was blocked by browser validation (“Please fill out this field.”); no record was saved.
- Changed the health-event type to Vaccine. The withdrawal option disappeared and reset; changing back to Treatment did not silently re-enable it.
- Doodh showed the active hold notice and the total-production whole-shift warning. The one-tap Per Animal action switched the form to animal mode. No milk entry was saved.
- Milk Report reconciled the current demo data: opening 903.48 L + 23 L production = 926.48 L available; 8 L sold + 5 L held = 13 L allocated; closing stock 913.48 L. Customer report row showed 8 L, Rs 1,440 billed, Rs 850 paid, and −Rs 30 adjustment.
- CSV download and PDF download both contained the selected date, the same milk totals, and the held animal/shift/litres/through-date row. The PDF opened and rendered in its own tab. On the 360px emulated viewport, the inline PDF frame itself was blank; the visible “Naye tab mein kholein” fallback opened the same PDF successfully. A physical Android/iOS PDF reader was not tested.
- At 390px and 360px, Janwar, Doodh, Khata, and Milk Report had no page-level horizontal overflow; at 360px the dialog actions stayed within the viewport. Browser console and unhandled-rejection checks were empty.
- After the staging migration was applied, reopened Doodh and Milk Report at 360px. The active hold still displayed for animal 104, 5 L remained withheld, the sale allocation stayed at 13 L, and chiller closing remained 913.48 L; both routes still fit the viewport.
- After syncing the latest #150 parent branch and its preview update, repeated the read-only Doodh and Milk Report check at 360px. The same hold and reconciled stock values remained visible without horizontal overflow.
- Final UI regression pass used the PR #152 preview built from `f790cb8` at `https://pr152-qa-f790cb8--demo-dairy-app.netlify.app/reports/milk/`. At 360px and 390px, all nine bottom-navigation links fit with no clipped labels or page-level horizontal overflow. At 360px the report's CSV, PDF, View report, share, and Print actions all remained within the viewport; at 390px none overflowed. The read-only milk report still showed the same held milk and reconciled totals from the earlier checks. Browser console contained no errors; no preview records were changed.

Screenshots from the Deploy Preview:

- [Milk entry at 390px](screenshots/pr152-milk-entry-390.png)
- [Milk report at 390px](screenshots/pr152-milk-report-390.png)
- [Treatment form at 390px](screenshots/pr152-treatment-form-390.png)
- [PDF preview fallback at 360px](screenshots/pr152-pdf-preview-360.png)
- [Rendered PDF tab at 360px](screenshots/pr152-pdf-tab-360.png)

The preview's seeded data has an active synthetic QA hold. It was left untouched. Cases requiring new or modified data (such as overlapping holds, a fresh sale conflict, or correction/cancellation lifecycle) were validated by automated database/UI tests instead of mutating shared preview data. Physical mobile devices and the owner-only real-farm workflow remain outside this preview pass.

## Decisions for the PR

1. **Total mode:** keep conservative whole-shift hold; show a clear warning and a one-tap switch to Per Animal mode.
2. **Historical attribution:** require an explicit zero-or-more milk value for every held milking animal on any date in the hold, including backdated dates. Dry/non-milking animals are excluded. Old milk corrections remain available and audited.
3. **Future hold start:** disallow it. Treatment is entered when it happens; the end date may be set ahead within the configured ten-year bound.
4. **Branch order:** #152 remains stacked on #150 and must stay Draft until #150 merges; then retarget/rebase onto `main`.

## Staging migration audit

Applied the feature migration to staging project `dairy-staging` (`dlirssfoazlxzyamsltv`) after a dry run listed exactly one migration: `20261211160000_milk_withdrawal_historical_attribution.sql`. The authenticated Supabase CLI applied only that migration, with Muawiya Amir's staging authorization. The latest migration list shows the relevant local and remote versions matching through `20261211160000`, and a direct follow-up dry run reports `upToDate: true` with no pending migrations.

At the time of the push, the stacked checkout lacked three source files for versions already recorded on staging. For the push plan, those exact files were temporarily restored from their source commits so the CLI could verify that only `20261211160000` would be applied. The later parent-branch sync restored `20261211000013`; this PR adds the already-applied sources for `20261211130600` and `20261211130601`. They are included as history only; staging did not reapply them. Production database was not accessed or changed.
