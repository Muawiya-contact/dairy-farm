# Breeding & AI dashboard — Phase 1 QA

## Level 1: basic flow

- **Auto:** `tests/db/breeding-dashboard.test.ts` verifies chip totals, filtered rows, overdue-first ordering, and phase/date values on a fresh migrated database.
- **Auto:** `tests/breeding-dashboard.test.ts` verifies visible phase-duration and due-date labels.
- **Manual (local):** `/breeding/` showed the labelled loading/error state when no local Supabase endpoint was configured. `/breeding/new/` showed its title and the intended Coming soon state.
- **Manual (Deploy Preview pending):** open `/breeding/` at desktop, 360px and 390px; verify dashboard success, empty, error, all filters, pagination, and all four placeholder links.

## Level 2: input validation

- **N/A:** Phase 1 is read-only. Search and dropdown filters do not mutate any farm data.

## Level 3: business rules

- **Auto:** fixtures cover Open, AI Done, Pregnant, Dry, and Fresh phase classification; an overdue AI task is first; service and due dates use the database farm day.
- **Manual:** verify a farm's frozen breeding due dates agree with its existing animal profile.

## Level 4: permissions and security

- **Auto:** anonymous execution of `breeding_dashboard` is denied when demo access is off. The function is `security invoker`, so production RLS scopes reads to the current farm owner.
- **Manual (staging):** demo preview must show only its synthetic farm records; an authenticated owner should see only its own client database.

## Level 5: failure and timing

- **Manual (local):** dashboard's retryable Roman Urdu error state appears when its data endpoint is unavailable.
- **N/A:** there are no writes, drawers, or duplicate-submit paths in Phase 1.

## Level 6: scale

- **Auto design:** server-side filtering, overdue-first sorting, and pagination are performed in one RPC; page size is bounded at 100. Supporting active-herd, open-cycle and latest-calving indexes are added.
- **Manual / pending:** run `EXPLAIN (ANALYZE, BUFFERS)` and a generated large-herd fixture after staging migration parity is approved.

## Level 7: regression

- **Auto:** targeted breeding tests, TypeScript, lint (two existing warnings only), and static production build pass locally.
- **Blocked locally:** `npm run e2e` could not start because this environment denies the local Supabase container namespace (`newuidmap ... write to uid_map failed: Operation not permitted`). No Playwright test ran and this is not represented as an application pass/fail.
- **Pending:** full `npm run check`, CI Playwright suite, deploy-preview browser QA, and staging migration parity must be repeated after the PR is pushed and a preview exists.

## Staging migration audit

- Migration versions applied: None
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: N/A — no shared database operation requested in this Phase 1 implementation pass
- Executed by: N/A
- Supabase account used: N/A
- Parity checked by: Pending before PR readiness
- Applied at (UTC): N/A
- Verification: local fresh-migration database test passed; shared staging was not changed
- Production changed: No
