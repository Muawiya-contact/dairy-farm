<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dairy Farm App: rules for coding agents

- Read `docs/ROADMAP.md` and the relevant `docs/steps/` page before changing a workflow. Preserve the approved design and `docs/BRAND.md`.
- Never edit an applied migration. Add a timestamped migration, with RLS, least-privilege grants and database tests for new tables and functions. Staging demo grants must be explicit; production remains owner-only.
- Keep persisted money, balances and profit calculations in PostgreSQL. TypeScript may calculate form previews and format database results. Use one database transaction or RPC for writes that must succeed together.
- Use `todayPK()` in the browser and `farm_today()` in SQL for business dates. Do not derive the farm day with `toISOString().slice(0, 10)`. Pages that need an ID use query parameters because this app is statically exported.
- Show Roman Urdu to users, including friendly errors through `friendlyError()`. Every screen needs loading, empty and error states. Confirm permanent actions and guard against duplicate submissions.
- Use cent-based litre helpers for arithmetic and `litres()` for display. Test 360px layouts and keep important touch controls at least 44px tall.
- Keep credentials and real data out of Git. Site build values belong in each Netlify site's environment settings; see `docs/DEPLOY.md`. Never run demo/test seeds on production.
- Keep commits small. Run `npm run check` and relevant database and hosted-preview checks before opening a PR; report any device checks that remain unverified.

## Premium product standard (applies to every PR)

This app is becoming a paid, multi-customer (SaaS) product. Every feature must work like premium software for real farms with years of data, not like a demo. "It works with 3 test rows" is not done.

### Branch and PR workflow
1. **Start every new branch from the latest `main`:** `git fetch origin && git checkout main && git pull origin main`, then branch. Never start new work from an old local `main` or from another feature branch.
2. **One PR targets `main`.** Do not open stacked PRs (a PR whose base is another feature branch). Netlify creates Deploy Previews only for PRs that target `main`, so a stacked PR has no preview and cannot be QA'd on staging. If work truly depends on an unmerged PR, say so in the PR and wait for that PR to merge, or ask the owner first.
3. **Sync with `main` before you start, while you work, and before "ready".** Run `git fetch origin && git merge origin/main` (merge, do not rebase shared branches) at the start of the work, again whenever `main` moves during review, and **always as the last step before marking the PR ready**. After each merge, re-run the checks below. If `main` added migrations, redo the staging migration parity steps.
4. **"Ready to merge" means all of the following are true:**
   - the branch contains the latest `main`;
   - there are no conflicts;
   - GitHub CI (check + e2e) is green;
   - the Netlify Deploy Preview exists and was tested;
   - staging migrations and Edge Functions match the branch;
   - the deep QA report is complete in the PR description.

   If any of these is missing, keep the PR in draft and say which one.
5. Never merge a PR yourself, never push to `main` or `production` directly, and never change production (database, Edge Functions, secrets, Netlify production settings). The owner releases.

### Scale: build and test for large data
Assume a farm can have **hundreds of thousands of records**: for example 200,000+ milk entries, 10,000+ customers, 50,000+ khata/galla/expense rows, 5,000+ animals with full history, and years of salary records.
- **Database:**
  - add indexes for every new filter, sort, join and foreign key;
  - check slow queries with `EXPLAIN (ANALYZE, BUFFERS)` on generated data;
  - no unbounded `select *` from the browser;
  - totals and balances are calculated in SQL, not by loading all rows into the browser.
- **API and UI:**
  - lists are paginated or virtualized, and search and filters run on the server;
  - no N+1 request loops;
  - React Query keys are scoped so one save doesn't refetch the whole app.
- **Exports, PDF, CSV and imports:** they must work with large inputs, or set a clear limit with a Roman Urdu message. They must not freeze or crash the phone browser.
- **Performance budgets:** on generated large data, a main page shows useful content in about 2 seconds on a mid-range phone, and a list page or report query returns in under about 1 second. If you can't meet a budget, explain why in the PR.
- **Write a scale test for every feature that lists, sums, filters, exports or imports data.** Generate the large dataset inside the local test database (`tests/db/` PGlite or local Supabase). **Never** load bulk test data into shared staging or production.

### Deep QA for every PR
- Every PR includes a QA report that follows `docs/QA-STANDARD.md`, covering levels 1 to 7 (simple cases up to security, scale and regression). Automate every case you can (DB tests, unit tests, Playwright). List the rest as manual steps for the owner.
- Test on the Netlify Deploy Preview (staging): desktop, and phone at 360px and 390px, covering the loading, empty, success and error states.
- Money, litres, dates and balances must give the same results everywhere they appear (screen, PDF, reports, Galla). Add a test that compares them.
- Fix every bug you find in the same PR, unless it is clearly outside the PR's scope. In that case, open a GitHub issue and link it.

### Supabase Edge Functions
- Edge Functions follow the same rule as migrations: deploy changed functions and their secrets to **staging only** before "ready", and record which functions and secret *names* (never values) were deployed in the PR.
- Secrets (service-role key, peppers, tokens) live only in Supabase/Netlify settings. They must never appear in the browser bundle, logs, responses or git.
- Every new secret or deploy step is added to `docs/DEPLOY.md` with the production release order.

### One codebase, one database per client
Each client farm gets its **own** Supabase project (its own database, Auth, storage and Edge Function secrets) and its own Netlify production site. All clients run the **same code** from this repo.
- **No client-specific code.** Never hard-code a farm name, owner name, phone, logo, prices, project ID or URL in the code. These come from the client's settings table or from that site's Netlify environment variables.
- **The same schema everywhere.** Every migration must apply cleanly to every client database, including a brand-new empty one and one with years of data. Never write a migration that only works for one client's data, and never put client data in a migration.
- **New client setup must be repeatable.** Keep `docs/DEPLOY.md` up to date with the steps for a new client: create a Supabase project, apply all migrations, deploy the Edge Functions, set the secrets, create a Netlify site with its env values, add the owner, and fill in the farm settings. If a PR adds a setup step, add it there.
- **Releases go to every client.** A production release means applying the same migrations, Edge Functions and frontend to each client's project. Changes must be backward-compatible (expand, then contract) so clients can be updated one at a time.
- **Keep data separate.** Never copy, query or test with one client's data in another client's project, on staging or in git.
- **Access is enforced in the database** (RLS and RPC checks). Hiding something in the UI is only a convenience.
- **Premium/subscription:**
  - every paid feature checks the subscription state on the server;
  - it shows a clear Roman Urdu message when locked;
  - read-only access to existing data keeps working when a subscription ends.

## Required staging database workflow for every PR

These steps apply to every agent and every PR, including UI-only and documentation-only PRs. Staging must match the complete migration history of the PR branch before the PR is opened or marked ready for review. A PR with no schema changes still requires a migration parity check; it does not require an empty or artificial migration.

1. Read `docs/DEPLOY.md` and confirm the staging project reference before using the CLI. The current staging project is `dlirssfoazlxzyamsltv`; production is `ylipnghdygpyqlptqazx`. Use the explicit staging reference in every command. Do not rely on the CLI's linked project, environment variables, or a remembered project selection. Never push a PR migration to production.
2. Inspect the branch's complete `supabase/migrations/` sequence and compare it with staging before changing the database:

   ```sh
   npx supabase migration list --project-ref dlirssfoazlxzyamsltv
   npx supabase db push --dry-run --skip-vault --project-ref dlirssfoazlxzyamsltv
   ```

   Review the exact pending SQL and its dependencies first. For each new schema or data migration, check PostgreSQL types, nullability, defaults, constraints, indexes, foreign keys, RLS policies, function security/grants, backfill behavior, and compatibility with the currently deployed app. Prefer safe, forward-only, expand-and-contract changes. Never edit a migration already applied to any shared database; add a new timestamped migration instead.
3. Apply reviewed pending migrations to staging, and only staging, before opening the PR or marking it ready:

   ```sh
   npx supabase db push --skip-vault --project-ref dlirssfoazlxzyamsltv
   ```

   Then rerun `migration list` and the dry run. Confirm every repository migration is recorded as applied remotely and the dry run reports no pending migrations. Keep the shared staging database on one migration lineage: if another in-flight PR has already advanced staging, include/rebase its migration dependency or coordinate the order before applying anything. Do not roll staging back or apply a divergent branch just to make one PR appear synchronized.
4. If a command fails or reports schema drift, stop before retrying or repairing history. Inspect the live staging schema and the exact migration effects, then reconcile with a reviewed forward migration. Use `migration repair` only after independently proving that the exact migration effects already exist in staging; it changes the migration ledger, not the schema. Never mark a migration applied just to silence a mismatch. If authorized staging access is unavailable, report the blocker and leave the PR not ready.
5. Validate database behavior locally and on staging. `npm test` includes the `tests/db/` suites, which replay migrations in an isolated PostgreSQL-compatible fixture; add or update relevant regression tests for every schema behavior change. Cover realistic boundary and failure cases: valid and invalid PostgreSQL types, null/empty values, limits and rounding, duplicate/retry behavior, concurrent writes where relevant, date boundaries, foreign keys, RLS/anonymous versus owner access, and rollback/transaction behavior. After staging migration parity is confirmed, run end-to-end checks against the staging-backed preview using synthetic demo records only. Do not run destructive tests against shared staging or enter real farm/customer/financial data.
6. If a migration changes a table, function, or RPC response, regenerate `src/lib/database.types.ts` with `npm run db:types` after staging has the intended schema, inspect the generated diff, and test the consuming UI/API. For UI changes, start the installed QA tool with `browser-use --doctor`, use its isolated Chromium on the staging preview, and check the relevant desktop/mobile and empty, loading, success, and error paths. Run `npm run check` and the relevant E2E suite; state any unverified device-specific behavior.
7. Repeat the migration review, staging apply/parity check, affected database tests, and staging E2E checks whenever a migration or its behavior changes during PR review. Put each correction in a new migration if the earlier one has been applied. Update the PR's migration checklist and evidence after each repeat; do not rely on the earlier run.

Every PR description must state whether it adds migrations, the staging project used, whether staging migration history matches the PR branch, what database/E2E and browser checks ran, and that production was not changed. Keep a PR in draft/not-ready status whenever migration parity, access, tests, or staging verification is blocked. A green unit-test or CI badge alone is not proof that shared staging is synchronized.

### Required migration operator and authorization record

Whenever any agent or contributor applies a migration to staging, record the operation in the PR description. Include the migration version(s), the staging project, the UTC time, and the migration-history/dry-run verification. Identify people and accounts accurately: record the owner who authorized the operation separately from the person or agent who executed it and the verified Supabase account used. For owner-authorized work, name the owner as **Muawiya Amir (`@Muawiya-contact`)**; do not imply that he personally ran the CLI when an agent did. Never include access tokens, passwords, or connection strings.

Use this block in each PR description and update it after every later staging migration:

```text
### Staging migration audit
- Migration versions applied: <version(s), or None>
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: <owner name and GitHub identity, or N/A>
- Executed by: <human or named agent, or N/A>
- Supabase account used: <verified account, or N/A>
- Parity checked by: <human or named agent; account identity if exposed by the tool>
- Applied at (UTC): <timestamp, or N/A>
- Verification: <local/remote migration counts, parity, and dry-run result>
- Production changed: No
```

For a PR that needs no database write, explicitly say that no migration was applied, record who checked parity and the account identity if the tool exposes it (otherwise write that it was not exposed), and include the parity result; do not leave the audit fields blank. Missing or unverified attribution is a blocker for marking a migration-bearing PR ready. If the operator or Supabase identity for a migration apply cannot be verified, stop and report that fact instead of guessing.
