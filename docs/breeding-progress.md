# Breeding module progress

Branch: `feat/breeding-dashboard-137`
PR: [#156](https://github.com/Muawiya-contact/dairy-farm/pull/156)
Last updated: 13 Dec 2026 (Asia/Karachi)

The supplied guide controls behavior and the nine `breeding-screens/` images control visual order and styling. The archive was merged into the repository root `docs/` without replacing existing files. Work stays on PR #156; production was not changed.

| Phase | Scope | Status | Implemented and checked |
|---|---|---|---|
| A | Dashboard foundation | Complete | Database-backed status summary, search, species/method/status filters, sorting, pagination (10 per page), loading/error/empty states, animal rows and guide navigation. Desktop and 390px preview layouts checked; search retains focus, synchronizes the URL, filters and clears. |
| 1 | Foundation and Settings | Complete | Cow and buffalo settings, defaults, bounded inputs, schedule preview, validation and save service. Settings are per species; changing them affects new cycles and does not rewrite saved cycle snapshots. Dedicated settings route and navigation match Screen 5. |
| 2 | New Breeding Entry | Complete | AI and natural service, eligible female/species filtering, semen/bull selection, service date/time, technician, cost, attempt, notes, schedule cards and editable expected dates. Save is transactional and audit logged; tracked semen stock is decremented only when configured. Live form, options, date limits, empty bull choice and mobile layout were inspected; database validation/rollback is covered by PGlite tests. |
| 3 | Dashboard actions and Set Existing Status | Complete | Existing status onboarding, eligible-animal and fresh-period checks, required dates, editable expected dates, audit snapshots, and status filters. The live drawer was checked with seeded animals across Pregnant, Fresh and Dry states; no save was submitted. |
| 4 | Action drawers | Complete | Ultrasound, checkup, dry-off and calving transitions; doubtful results require a follow-up date; ordering and date rules are server validated; calving is idempotent and only on-farm calves create animal records. Ultrasound, dry-off and calving drawers were inspected live; one/two calf fields, gender and calf disposition options were checked. PGlite covers the full transitions, retries, twins/mixed outcomes, onboarding calving and lactation updates. A live checkup-due animal was not available in the seeded preview. |
| 5 | Calendar and Alerts | Complete | Monday-first month calendar, event filters/counts, overdue and next-window alerts, custom reminder create/edit/complete and date rescheduling. Live month navigation and reminder/reschedule drawers were inspected without saving; underlying date validation and audited transitions are covered by PGlite. |
| 6 | Past History | Complete | History list and full record, search/year/species/sort/pagination, manually entered history, stable lactation snapshots, PDF preview/download and WhatsApp share link. Live history, filters, add-record fields and blank validation, full-history summary and PDF preview were checked. PDF export column headings were made explicit (`Cycle`, `AI / Breeding`, `Dry-off`, `Calving`, `Calves`) with a regression test. No manual history record was saved. |

## Schema and data

The original nine breeding migrations below were confirmed in staging on 13 Dec, before this follow-up. The current fix adds `20261215181311_breeding_inventory_lock_permissions.sql`; that migration has **not** been applied.

1. `20261212000005_breeding_dashboard.sql`
2. `20261212000006_breeding_dashboard_compact_ui.sql`
3. `20261213000000_breeding_species_settings.sql`
4. `20261213100000_breeding_entry_workflow.sql`
5. `20261213110000_breeding_existing_status.sql`
6. `20261213120000_breeding_actions.sql`
7. `20261213130000_breeding_calendar.sql`
8. `20261213135000_breeding_legacy_calf_status.sql`
9. `20261213140000_breeding_history.sql`

On 15 Dec, after merging the latest `main`, read-only `supabase migration list --project-ref dlirssfoazlxzyamsltv` showed staging history drift: main has four unapplied worker migrations (`20261213000001`–`20261213000004`), while staging has two versions absent from main (`20261213000005` from PR #167 and `20261213150000` from PR #164). The required `supabase db push --dry-run --skip-vault --project-ref dlirssfoazlxzyamsltv` stopped with `DbPushMissingLocalError` because those remote versions are missing locally. No migration was applied; the staging branch lineage must be reconciled before the new fix can be deployed there. The CLI did not expose the Supabase account identity during the read-only check. Production schema/data were not touched.

The reported save error was traced to `insert_breeding_record` using `SELECT ... FOR UPDATE` on `inventory_items` under the demo `anon` role. PostgreSQL requires table UPDATE privileges for that lock, and the inventory design intentionally denies direct demo-role updates. The follow-up removes the redundant outer lock; `record_inventory_usage` keeps the authoritative lock and stock validation inside its guarded security-definer RPC. It does not grant direct inventory table writes. A PGlite regression case exercises the save as `anon` and confirms direct UPDATE stays denied.

## Decisions and assumptions

- The guide says the checkup date is the breeding/service date plus the configured checkup offset; an older application calculation used the ultrasound date. New cycles follow the guide and existing stored dates remain unchanged.
- The guide’s general rule allows a vet override for an incomplete fresh period, but its concrete new-entry selector only allows Open animals whose fresh period is over. The concrete selector rule is applied in the UI and database.
- Expected dates are stored separately from calculated schedule snapshots. Editing an expected date does not rewrite the original calculation; clearing the override restores the snapshot.
- Semen choices come from existing animal/insemination records and are filtered by species. No catalog UI is invented because the references do not specify one. A configured tracked stock item is checked and decremented atomically; absent tracking does not fabricate inventory.
- This repository’s database is one farm per database and uses its established owner/demo RLS rules; breeding follows that convention rather than adding an unused `farm_id`.
- Set Existing Status is an audited status snapshot, not a synthetic AI/calving or full-history import. Real events stay in their existing event tables.
- “Cycle / lactation number” in the guide’s field table and “Lactation / Cycle No.” in Screen 4b mean the same required number; the screenshot wording and ordinal display are used.
- This is veterinary recordkeeping. The interface preserves the guide’s vet-confirmation caveats and does not infer a diagnosis.

## Latest code and review notes

- `2fc13b18` aligns the dashboard with Screen 1.
- `3963a80c` aligns New Breeding Entry with Screen 2.
- `699a2e4e` matches responsive action-drawer sizing.
- `201d6c87` keeps mobile dashboard search full width.
- `4e78212d` gives breeding-history PDF columns readable labels.
- `20261215181311` fixes tracked-semen saves for the demo role without widening inventory table grants; permission failures now show a safe Roman Urdu message instead of the development error overlay.

The latest visual pass also confirmed 390px page width without horizontal page overflow; the history table itself remains horizontally scrollable in its own container. Full automated check results and per-screen evidence are in `breeding-verification.md`.

The last full GitHub checks before this follow-up passed on the earlier PR head: 173 test files / 703 tests, E2E 62 passed / 15 skipped, lint, TypeScript, static build, architecture checks and Netlify preview deployment. This follow-up passes `npm run check`: 176 test files / 748 tests, lint (0 errors; four existing warnings), TypeScript, and static build. Browser Use confirmed `/breeding/new/` renders and native required-field validation prevents an empty submission. No record was submitted from the browser. The current preview cannot verify a successful tracked-semen save until staging migration history is reconciled and this migration is applied there.
