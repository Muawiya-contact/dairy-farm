# PR #156 Breeding & AI verification

Date: 13 Dec 2026 (Asia/Karachi)

Branch: `feat/breeding-dashboard-137`

PR: [#156](https://github.com/Muawiya-contact/dairy-farm/pull/156)

## Result

The breeding module and its migrations are implemented. The full CI suite passes, and Browser Use verified the dashboard at desktop and phone widths, including slow search and clear. The preview is deployed, but its configured Supabase database does not contain the new breeding schema: requests to `breeding_species_settings` return HTTP 404 (`PGRST205`). This blocks live data checks for several screens. No writes or migrations were applied to shared staging or production; automated database tests use local PGlite/dev seed data. The PR is not ready for merge until the preview uses a synchronized development/seed database and the remaining browser checks pass.

The preview error originally collapsed this setup failure into a generic message. `src/lib/errors.ts` now explains that the database setup is incomplete and advises contacting the farm admin; a retry control remains available. The two PGRST schema-cache codes have unit coverage.

## Guide checklist

| Guide section | Result | Evidence |
|---|---|---|
| 1. Purpose and working rules | PASS | Existing animal/auth/layout tables are reused. Routes exist for the dashboard, new entry, calendar, history and settings. Phase scope is tracked in `breeding-progress.md`. |
| 2. Module capabilities | FAIL in live preview | The implementation includes all listed modules. The dashboard rendered from preview data; entry, calendar, history and settings data requests fail because the preview database is missing the breeding schema. |
| 3. Lifecycle and glossary | PASS locally | PGlite transition tests cover service, ultrasound/checkup, pregnancy, dry-off, calving, fresh/open states and retries (`tests/db/breeding-actions.test.ts`, `breeding-entry-workflow.test.ts`, `breeding-dashboard.test.ts`). |
| 4. Cow/buffalo defaults | PASS locally | Defaults, date previews, bounds and inconsistent dry-off/gestation validation are covered in `tests/breeding-settings.test.ts` and `tests/db/breeding-species-settings.test.ts`. Settings are stored by species; changing them does not rewrite old schedules. |
| 5. Status model and events | PASS locally | Transactional RPC and PGlite tests cover eligible animals, female-only rules, status changes, event ordering, calving offspring and idempotency. |
| 6. Navigation and screen map | PASS | App sidebar links open the dashboard and four module pages; `npm run build` generated `/breeding/`, `/breeding/new/`, `/breeding/calendar/`, `/breeding/history/` and `/breeding/settings/`. |
| 7. Design system | FAIL for full visual acceptance | Dashboard checked at 1280×900 and 390×844. The mobile dashboard has no page-level horizontal overflow; its filters and table scroll inside their own containers. Slow search retains focus and filters correctly. The other data-backed pages could not render their normal populated state in preview. |
| 8. Screen guide and fields | FAIL in live preview | Dashboard and the calving drawer were inspected. Set Existing showed a safe load error; New Entry, Calendar, History, Add Past Record and Breeding Settings were blocked by backend errors. Full History could not be reached without a history result. See screen-by-screen results below. |
| 9. Calculations and business rules | PASS locally | PGlite tests cover schedule snapshots, due dates, phase/day counters, alert ordering, edits and historical-date rules (`tests/db/breeding-dashboard.test.ts`, `breeding-due-dates.test.ts`, `breeding-calendar.test.ts`, `breeding-history.test.ts`). |
| 10. Data model | PASS locally; FAIL in preview | Migrations reuse existing animals, inseminations, calvings and offspring tables, add species rules and past history, and apply RLS/grants. Migration tests pass in PGlite. Preview evidence: `breeding_species_settings` returned 404. |
| 11. Service/API layer | PASS locally; FAIL against preview | RPC behavior is covered by PGlite tests. Preview RPC/data paths depending on the new schema cannot be exercised until its migration set is applied. |
| 12. Phases and acceptance | FAIL overall | Phases A–6 are implemented and CI passes. Full live acceptance cannot pass while the preview lacks the schema. |
| 13. Quality requirements | PASS automated and dashboard subset; FAIL for full live QA | Full unit/database suite passed 173 files / 702 tests; TypeScript, production static build, lint and seeded E2E passed. Mobile dashboard viewport and search checks passed. Live multi-screen and interaction checks remain blocked. |
| 14. Mistakes to avoid | PASS | Loading/error states avoid presenting backend errors as empty counts. Missing-table/function codes show setup guidance and retry; Browser Use confirmed that state on the preview. |
| 15. Veterinary assumptions | PASS | Defaults and dry-off consistency warning are editable; the guide’s vet-confirmation caveats remain recorded in progress notes. No unsupported medical advice or extra workflow was added. |

## Screen-by-screen preview QA

| Screen/reference | Result | Observed details and evidence |
|---|---|---|
| Dashboard — `1-Breeding-Dashboard.png` | PASS for visible layout and search | Browser Use at 1280×900 rendered the sidebar group, heading, actions, four count cards, status chips, filters and six-column animal table. Seeded preview showed 15 animals, 6 breeding, 5 late and 8 due this week. Slow-typed `103` retained focus and all characters, set `?q=103`, and returned one matching animal; Clear restored the eight-row page. No page-level horizontal overflow. |
| Dashboard — phone width | PASS for viewport fit | Browser Use at 390×844: `innerWidth = documentElement.scrollWidth = body.scrollWidth = 390`. Header, actions, stacked count cards and fixed bottom navigation were visible. Status chips and animal rows are contained in horizontal scrollers. |
| Set Existing Status — `1b-Set-Existing-Status.png` | FAIL in preview | Drawer opened with guide title, explanation, Cancel and Save Status. Its animal/rules request returned an error because `breeding_species_settings` was missing; the form was not submitted. |
| Action drawers — `1c-Action-Drawers.png` | PARTIAL | Calving drawer opened with date, calf count (1/2), calf tag, gender (`Female (Bachri/Katri)`, `Male (Bachra/Katra)`), calf status, remarks and Cancel/Save Calving. No write was submitted. Other action drawers were not fully exercised against preview data. |
| New Breeding Entry — `2-New-Breeding-Entry.png` | FAIL in preview | Route is statically generated and opens, but its data request ends in the setup error. Form validation and save cannot be tested on the preview DB. |
| Calendar & Alerts — `3-Calendar-Alerts.png` | FAIL in preview | Header renders; calendar query fails with a retry state. Overdue/7-day alerts, reschedule and custom reminders could not be exercised. |
| Past History — `4-Past-History.png` | FAIL in preview | Search, year/species/sort controls and exact table headings render. Year options and history query return retry errors; no history rows are available to compare. |
| Add Past Record — `4b-Add-Past-Record.png` | FAIL in preview | Drawer title and no-alert explanation render, but animal/date data fails and form fields are not available. Local migration tests cover validations; visual field-by-field comparison needs a seeded preview schema. |
| Full History — `4c-Full-History.png` | FAIL in preview | Could not open because the history list has no rows while the schema is unavailable. Summary, cycle cards, PDF and WhatsApp actions were not live-verified. |
| Breeding Settings — `5-Breeding-Settings.png` | FAIL in preview | Route renders its loading state then the setup-specific error. Cow/buffalo values, inputs, preview dates and save are covered by local tests but not by live UI. |

## UI differences found and fixed

- The Add Past Record screenshot shows an ordinal cycle value such as `3rd`; the drawer now formats and parses ordinals. The screenshot wording `Lactation / Cycle No.` is followed where the guide table uses `Cycle / lactation number`.
- Calf gender options now use the screenshot’s exact wording: `Female (Bachri/Katri)` and `Male (Bachra/Katra)`.
- Add Past Record drawer uses a responsive desktop width capped at 920px (36vw between its minimum and maximum), matching the reference proportions.
- The static-export build initially failed on the New Entry route’s query parameters; the route now uses a Suspense boundary and client-side query handling. The production static build lists all five module routes.
- Browser QA found that each search query temporarily unmounted the filter area while loading, dropping focus after the first character. `keepPreviousData` now keeps the prior results and filter controls mounted during refetches. Browser Use typed `103` with 400 ms between characters: focus and the full value remained, the URL became `?q=103`, one matching animal appeared, and Clear restored the unfiltered eight-row page. `e2e/breeding-dashboard.spec.ts` repeats the slow-typing case with 350 ms between characters.
- Old Settings layout E2E checks expected breeding controls and a Gantt on the generic Settings page. That page now has a link to the dedicated module screen per the guide; the tests were updated to cover that shortcut and the actual responsive Cow/Buffalo settings page.
- Preview exposed a vague message for a missing PostgREST table/function. PGRST202/PGRST205 now give setup-specific guidance with retry instead of “Kuch ghalat ho gaya.”

## Data model, calculations and API evidence

- Schema changes are under `supabase/migrations/20261213000000_breeding_species_settings.sql` through `20261213140000_breeding_history.sql` (including entry, existing-status, actions, calendar, legacy calf-status compatibility and history migrations).
- Dev seed data includes cow/buffalo statuses and synthetic history only (`supabase/seed/dev-demo.sql`).
- PGlite tests cover settings, eligibility, date ordering, transition rules, attempt/lactation counts, idempotent saves, offspring, reminders, history snapshots, historical-record validation, filters and no side effects from manual history/status initialization.
- No staging or production database was changed during this verification. Preview database evidence is limited to read-only requests; the missing schema has not been applied there.

## Test results

| Check | Result |
|---|---|
| `npm test` | PASS — 173 test files, 702 tests on commit `f8a2eae7`. |
| `npx vitest run tests/unit/errors.test.ts` | PASS — 6 tests, including PGRST202/PGRST205. |
| `npx tsc --noEmit` | PASS. |
| `npm run lint` | PASS — zero errors; two existing warnings in `src/app/layout.tsx` and `src/app/settings/page.tsx`. Changed E2E file lint also passes. |
| Production static build | PASS — 38 routes generated, including all five breeding routes. |
| Playwright spec discovery | PASS — settings-layout and dashboard-search specs discovered for mobile and desktop projects. |
| GitHub CI on commit `f8a2eae7` | PASS — unit suite 173 files / 702 tests; E2E 62 passed / 15 skipped, including slow-typing dashboard search on mobile and desktop; lint, TypeScript and production build passed. The earlier 57-pass / 3-fail run was caused by stale generic Settings assertions; those were updated. |
| Browser Use preview | PARTIAL — desktop/mobile dashboard layout, slow search, URL sync and clear passed; other data-backed screens remain blocked by missing preview schema. No writes performed. |

## Remaining before merge

1. Point the deploy preview at a development/seed database with this PR’s breeding migrations applied, not production; the current preview still returns `PGRST205` for `breeding_species_settings`.
2. Repeat Browser Use on the updated preview for every blocked screen, including fields, filters, date validators, drawer close/focus, PDF and WhatsApp actions; do not create persistent records except synthetic QA records on an approved dev/seed DB.
3. Replace the FAIL/PARTIAL entries above with PASS only after collecting that evidence. The PR remains a draft until then.
