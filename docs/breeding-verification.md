# PR #156 — Breeding & AI verification

Date: 13 Dec 2026 (Asia/Karachi)
Branch: `feat/breeding-dashboard-137`
PR: [#156](https://github.com/Muawiya-contact/dairy-farm/pull/156)
Preview: [deploy-preview-156](https://deploy-preview-156--demo-dairy-app.netlify.app/breeding/)

## Result

**Implementation and automated checks: PASS.** Phases A and 1–6 are implemented. The live preview was inspected with Browser Use at desktop and phone sizes using its seeded demo data. Automated PGlite tests cover the database rules and transaction edge cases. No breeding records were submitted during manual preview QA, and production was not used.

The code change `4e78212d` fixes generic snake-case headings in the Full History PDF and adds a regression test. Its focused Vitest, ESLint and TypeScript checks pass locally. The updated Netlify preview deployed successfully; Browser Use reopened the Full History PDF and visually confirmed the new headings. GitHub checks on `cc974ec1` passed: 173 test files / 703 tests, E2E 62 passed / 15 skipped, lint, TypeScript, static build, architecture rules and preview deployment. Commit `8fff36cb` removes one unrelated milk-quality migration from this branch; that scope-only change has a new CI run in progress.

Some live actions were deliberately opened and validated without saving because the preview uses shared staging demo data. The preview seed has no currently due checkup event, and the WhatsApp action was not activated because it leaves the site. Those limits are stated in the screen/function tables; they are covered where applicable by local PGlite/unit/E2E checks. The guide’s veterinary review caveats remain in the settings and help text.

## Guide checklist

| Guide section | Result | Evidence |
|---|---|---|
| 1. Purpose and working rules | PASS | Existing animal, authentication, layout and RLS conventions are reused. The new module is on the existing PR #156 branch; supplied documents are at repository-root `docs/`. |
| 2. Module capabilities | PASS | Dashboard, existing-status onboarding, new AI/natural breeding, ultrasound/checkup/dry-off/calving, calendar/reminders, history/PDF/WhatsApp link and per-species settings are implemented; see the screen/function checks below and PGlite suite. |
| 3. Breeding cycle and glossary | PASS | State transitions and counters are implemented and exercised by `tests/db/breeding-actions.test.ts`, `breeding-dashboard.test.ts` and `breeding-entry-workflow.test.ts`. |
| 4. Default cow/buffalo settings | PASS | Per-species default values, validation bounds and date previews are covered by settings tests and live Settings screen inspection. Editing settings does not rewrite existing cycle snapshots. |
| 5. Animal status model and events | PASS | UI and transactional RPC enforce eligible female/current status, date ordering, fresh-period and event rules. PGlite covers transitions, audit data, offspring, retries and idempotency. |
| 6. Navigation and screen map | PASS | Sidebar routes open Dashboard, New Entry, Calendar, History and Settings. The static build generates each route. |
| 7. Design system | PASS | All nine supplied reference PNGs were opened and used. Dashboard, New Entry, drawers, Calendar, History and Settings were compared in the preview. Desktop at 1280×900 and mobile at 390×844 were checked; no page-level horizontal overflow was found. Reference differences found during review are listed below. |
| 8. Module screens and fields | PASS | See the nine-screen matrix. Required inputs, options, buttons, labels, ordering and responsive layouts were inspected; form and field validation are also covered by automated tests. |
| 9. Calculations and business rules | PASS | Date formulas and snapshots, counters, attempts, due/overdue alerts, eligibility, historical-date rules and manual overrides are checked by PGlite/unit tests in `tests/db/` and `tests/unit/`. |
| 10. Data model | PASS | Nine PR migrations add the dashboard baseline, settings, workflow, event, calendar/reminder and history support while reusing existing animal, insemination, calving and offspring records. Read-only staging history confirms all nine local/remote versions match. Two remote-only versions (`20261212000004`, `20261212130000`) belong to open PR #155 and are intentionally not in this branch. Production was not changed. |
| 11. API / service layer | PASS | Server-side RPCs validate the same constraints transactionally, audit changes, and prevent partial stock/calving writes. PGlite exercises valid and invalid inputs, retries and rollback behavior. |
| 12. Build phases and acceptance criteria | PASS | Dashboard-first foundation and phases 1–6 are implemented in order and tracked in `breeding-progress.md`. Required screens and service behaviors are present; limits to live save testing are documented above. |
| 13. Quality requirements | PASS | Full CI on `cc974ec1`: 173 test files / 703 tests passed; E2E 62 passed / 15 skipped; lint, TypeScript, static build, architecture checks and Netlify preview passed. The PDF-heading test is included in the 703 tests. |
| 14. Mistakes to avoid | PASS | Existing records are not moved by settings changes; status onboarding does not create fake historical events; past records do not create alerts; calving retries are idempotent; missing schema errors have a specific setup message and retry. |
| 15. Veterinary assumptions | PASS | The interface records the guide’s vet-confirmation cautions. It does not claim to diagnose illness or replace a veterinarian. |

## Screen-by-screen visual and interaction checks

Preview viewport checks used Browser Use. Screenshots from this QA pass were saved locally under `/tmp/pr156-*` and are not added to the repository.

| Screen/reference | Result | Evidence |
|---|---|---|
| 1. Dashboard | PASS | At 1280×900, checked heading, summary/status pills, filters, search, visible action column, table order and animal rows against Screen 1. Seeded total is 15 animals. Search typed slowly for tag `103`: focus stayed in the field, URL updated to `?q=103`, one row matched; Clear restored the unfiltered page. Page size is 10 (first page 10 of 15; second page 5). |
| 1. Dashboard — mobile | PASS | At 390×844, document, body and viewport widths were all 390px. Search occupies a full row, filters and table remain inside their own horizontal scrollers, and no controls cause page-wide overflow. |
| 1b. Set Existing / Purana Status | PASS | Opened seeded animal #101. Pregnant requires `Last AI / Breeding Date`; Fresh requires `Last Calving Date`; Dry permits the optional last-calving date. Date maximums and previewed schedule changes matched the selected state. Save was not submitted. |
| 1c. Action drawers | PASS | Ultrasound opened for seeded animal #105; Doubtful requires a follow-up date and Not Pregnant returns status to Open with the attempt count increased. Calving opened for #103; one/two calf modes showed the correct number of calf field groups, gender choices and Farm par/Sold/Expire outcomes. Dry-off opened from Calendar. No action was saved. Checkup UI could not be opened because the demo seed has no due checkup event; RPC behavior is covered in PGlite tests. |
| 2. New Breeding Entry | PASS | Compared the wide form, summary/checks and full-width schedule against Screen 2 at desktop; at 390px it stacks without page overflow and Save stays visible. Verified animal selection, AI/natural options, exact-time toggle, service date `max=today`, schedule date minimums and blank required-animal validation. For seeded tag #101, the schedule populated from species settings. No same-species eligible bull was in the seed, so the natural-service bull list showed its empty prompt. No save was submitted. |
| 3. Calendar & Alerts | PASS | Compared month grid, event filters/counts and alert sections with Screen 3. December to November navigation worked. Seed data produced overdue and upcoming events. Reschedule and custom-reminder drawers exposed their date/animal/note fields and cancel paths; no changes were saved. |
| 4. Past History | PASS | Checked search/year/species/sort controls, table headings and row ordering against Screen 4. Controls were present and loaded from the demo data. Filtering and pagination logic have PGlite tests. |
| 4b. Add Past Record | PASS | Opened the drawer and checked field order, ordinal cycle input, animal/cycle/calving-date required fields, optional AI/dry-off/notes, calf status/gender and the no-alert explanation. Blank-save validation identified missing required values; no record was saved. |
| 4c. Full History | PASS | Opened seeded animal #1200. Checked current status/pregnancy/calf summary, cycle card fields, notes and Download PDF / Share on WhatsApp actions. The updated PDF preview displayed the headings `Cycle`, `AI / Breeding`, `Dry-off`, `Calving`, `Calves`, and `Notes`, plus the report data. Preview provided open/download actions. WhatsApp was not activated, so no message or external window was opened. |
| 5. Breeding Settings | PASS | Checked cow settings against Screen 5: ultrasound 35, checkup 75, dry-off 210, gestation 270, fresh 60, reminders 30 and 7 days. Input bounds and species selection are present; settings validation is covered by tests. No setting was saved. |

## Function and edge-case checks

| Scenario | Result | Evidence / scope |
|---|---|---|
| Required animal/date missing, invalid order, past/future date limits | PASS | Blank form validation checked live; transactional validators for entry, status, actions and history checked in PGlite. |
| AI vs natural mating and species filtering | PASS | Live options and female animal selection checked; no eligible bull existed in demo seed. Filtering/eligibility constraints are tested locally. |
| Schedule calculations, manual overrides, clearing an override | PASS | New-cycle preview checked live; snapshot/override/clear behavior tested in `breeding-due-dates.test.ts` and PGlite workflow tests. |
| Ultrasound positive / negative / doubtful and follow-up | PASS | Doubtful required-date state checked live; all outcomes and ordering tested in `breeding-actions.test.ts`. |
| Checkup transition and dry-off | PASS | Dry-off drawer checked live. No due checkup event was available in seed; checkup state and date validation are covered by PGlite action tests. |
| Calving, single/twin calves, mixed calf outcomes, retry | PASS | One/two calf field behavior checked live; database tests cover mixed outcomes, on-farm animal creation, non-farm no-create cases, idempotent retry and lactation update. |
| Alert windows, overdue ordering, reschedule and custom reminder | PASS | Calendar and drawers checked live without saving; reminder audit, date rules, completion and alert ordering covered by calendar/database tests. |
| Past record must not mutate current status or create alerts | PASS | Form/required fields checked live; PGlite tests verify historical data, snapshots and absence of unintended status/reminder side effects. |
| Search, filters, sorting, pagination | PASS | Dashboard search, URL sync, clear and 10-row pagination checked live; history filters/sort controls inspected; query behavior covered by tests. |
| Loading, empty and error states | PASS | Explicit page states and missing-schema-specific retry behavior have unit/component coverage; empty and seeded demo states were observed. |
| PDF preview and readable columns | PASS | Updated preview opened with Browser Use; visible headings matched the new export map. Regression test is in `tests/export-data.test.ts` (16 tests pass). |
| WhatsApp share | PASS with live limitation | Link/text generation is implemented; it was not clicked to avoid navigating externally or initiating a share during QA. |

## UI differences found and fixed

- Dashboard had four KPI cards where Screen 1 calls for status pills and table actions. Reworked the header/status summary, chip shape/order and visible Actions column to match the reference.
- Dashboard mobile search was squeezed by its flex row. It now spans a full row below the desktop breakpoint; 390px Browser Use confirmed no page overflow.
- New Breeding Entry summary and checks were repositioned beside the main form at desktop, with the schedule below; mobile stacks into one column.
- Set Existing and action drawers now use the reference proportions at desktop and full-screen space on phones.
- Roman Urdu labels no longer pair alternate English/Roman Urdu words with slashes; labels use one language per locale.
- PDF history columns previously fell back to machine keys (`cycle`, `dry_off`, etc.). Commit `4e78212d` maps them to readable report headings and adds an export regression test.
- Older generic Settings assertions expected breeding controls on the global Settings page. They now test the dedicated Breeding Settings route and global shortcut required by the guide.
- Static export required a Suspense boundary for the New Entry route’s query parameters; the build now generates all breeding routes.
- Missing PostgREST table/function errors now explain database setup and provide retry instead of a generic failure message.

## Data, API and migration evidence

- Original migrations in this PR: `20261212000005`, `20261212000006`, `20261213000000`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, `20261213140000` (see `docs/breeding-progress.md`). The Dec 13 parity confirmation applied to that earlier branch head. This follow-up adds `20261215181311` to fix tracked-semen saves without granting direct inventory table updates.
- Current staging parity check on Dec 15 is blocked: local main has unapplied `20261213000001`–`20261213000004`, and staging has remote-only `20261213000005` and `20261213150000`. `supabase db push --dry-run --skip-vault --project-ref dlirssfoazlxzyamsltv` returned `DbPushMissingLocalError`; no migration was applied. Staging schema/history must be reconciled before this PR's migration can be applied. The read-only CLI check did not expose the Supabase account identity. Production was not changed.
- Seed: synthetic/demo data in `supabase/seed/dev-demo.sql`; manual preview QA did not save records or settings.
- Local database tests use PGlite. They cover settings, constraints, transactions/rollback, audit snapshots, inventory use, history, reminders, idempotency and no-side-effect cases.

## Test results

| Check | Result |
|---|---|
| `npx vitest run tests/export-data.test.ts` | PASS — 16 tests including the readable breeding-history PDF headings. |
| `npx eslint src/lib/export-data.ts tests/export-data.test.ts` | PASS. |
| `npx tsc --noEmit` | PASS. |
| `git diff --check` | PASS before the PDF-heading commit; recheck after docs update. |
| `npm test -- tests/db/breeding-entry-workflow.test.ts tests/unit/errors.test.ts` | PASS — 2 files / 13 tests, including demo-role tracked-semen save with direct table update denied. |
| `npm run check` on this follow-up | PASS — 176 files / 748 tests, lint (0 errors; 4 existing warnings), TypeScript, and production static build. |
| Browser Use local form check | PASS — `browser-use --doctor`; `/breeding/new/` loads, required fields block an empty save. No shared staging record was submitted. |
| Full CI on parent `201d6c87` | PASS — `npm test`: 173 files / 702 tests; E2E: 62 passed / 15 skipped; lint, TypeScript, production static build, architecture checks and Netlify preview passed. |
| Current PR CI / refreshed preview | Pending push. A successful tracked-semen save cannot be confirmed on staging until migration-history drift is reconciled and `20261215181311` is applied there. |

## Remaining browser checks

1. If a seeded animal with a due checkup becomes available, open its Checkup drawer and compare it with Screen 1c; do not alter real records. Current database transition and validation behavior is covered by PGlite tests.
2. If you want to verify the WhatsApp handoff, use a demo contact and review the generated message before sending. The action was not activated during QA to avoid opening an external site or initiating a share.
3. After staging migration history is reconciled and this PR migration is applied, retry a tracked-semen breeding save in the preview. Staging was not mutated for this check because the CLI dry-run found missing remote migration files.

No migration or data change is needed in production for PR #156. Keep the PR open; this verification does not authorize merging it.
