# Breeding module progress

Codex updates this file after each phase. The supplied guide controls behavior; the supplied screen references control visual order and styling. Existing sample values are represented by database records, not hard-coded into the product.

| Phase | Scope | Status | Notes / known issues |
|---|---|---|---|
| A | Dashboard-first foundation | Complete | Audited the existing dashboard against the guide and `1-Breeding-Dashboard.png`. The branch already has database-backed status counts, search/species/method filters, sorting, pagination, loading/error/empty states, and responsive animal rows. Its action buttons still open placeholders; these are intentionally replaced in Phase 3. The supplied docs archive was merged into the repository root without replacing existing files. |
| 1 | Foundation and Settings | Complete | Added per-species cow/buffalo settings, owner/demo RLS, the settings screen and navigation, validation, default previews, and a date trigger for new cycles. Existing schedules remain unchanged when settings are edited. The generic Settings page now links to the module instead of exposing a second set of global breeding controls. Pure and PGlite tests pass; ESLint and TypeScript checks pass. |
| 2 | New Breeding Entry | Complete | Added AI and natural service, eligible animal/species filtering, service date/time, technician, cost, attempt, remarks, editable schedule cards, animal checks, transactional save, audit, and optional tracked semen-stock use. Focused PGlite migration suite: 14 tests pass. Full suite and preview UI check remain for final verification. |
| 3 | Dashboard actions + Set Existing Status | In progress | Replace dashboard placeholders with the onboarding drawer and route links; connect schedule actions through transactional services. |
| 4 | Action drawers (Ultrasound, Calving) | Not started | |
| 5 | Calendar & Alerts | Not started | |
| 6 | Past History | Not started | |

## Decisions and assumptions

- The guide and supplied screenshot show the checkup due date as AI/service date +75 days. The older application calculation used ultrasound date +75 days. New cycles will follow the supplied guide (service date + configured checkup offset); existing cycles keep their stored due dates and overrides so historical schedules do not move.
- The guide's general rules say an incomplete fresh period should warn and allow a vet override, while the concrete New Breeding Entry rule limits the selector to Open animals whose fresh period is finished. The specific screen rule wins for this form; the database blocks the same ineligible save. This conflict is recorded for final verification.
- Editable expected dates are stored separately from calculated schedule snapshots. The dashboard/calendar/reminders use the expected date; clearing a manual override restores the frozen calculated date. An old reminder regression test exposed that the first implementation overwrote the calculated date; the migration now preserves it and tests both editing and clearing.
- AI semen choices are seeded from historical semen names and filtered by the female animal's species. There is no semen-catalog screen in the supplied references, so this work does not invent one. Existing inventory is decremented only when a matching consumable item is configured; a tracked empty stock rejects the save atomically.
- This deployment has one farm per database and already enforces owner/demo access through its established RLS policies. Breeding tables will follow that model rather than adding an unused `farm_id` column.
- Breeding records will continue to use the existing `animals`, `inseminations`, `calvings`, and `calving_offspring` tables and the existing transactional calving RPC. The implementation will extend these records only where the guide requires data that the schema does not yet preserve.
- Work is limited to this repository, the existing PR #156 branch, and synthetic/local seed data. Production data and settings are out of scope.
