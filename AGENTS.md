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
