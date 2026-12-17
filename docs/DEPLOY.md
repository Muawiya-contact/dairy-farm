# Staging and production deployment

The Next.js static export is built into `out`. Public Supabase values are frozen into the browser bundle during `npm run build`. This repository contains no site credentials in `netlify.toml`.

| Environment | Netlify site | Git branch | Supabase project | Access |
|---|---|---|---|---|
| Staging demo | `demo-dairy-app.netlify.app` | `main` and PR previews | `dlirssfoazlxzyamsltv` | Fictional shared demo data |
| Production | `dairy-app-prod.netlify.app` | `production` for the live site | `ylipnghdygpyqlptqazx` | Owner and two invited editors; real data |

In **Project configuration → Environment variables**, keep these as site-level **Builds** values for all deploy contexts on the staging site:

```text
NEXT_PUBLIC_SUPABASE_URL=https://dlirssfoazlxzyamsltv.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<staging publishable key>
NEXT_PUBLIC_REQUIRE_AUTH=false
NEXT_PUBLIC_APP_ENV=staging
```

The publishable key is safe for the browser; service-role keys, access tokens and database passwords are not. A build fails if a required value is missing, if its Supabase project does not match `NEXT_PUBLIC_APP_ENV`, or if production does not require sign-in. Staging displays a demo banner on every screen.

### Upcoming Sehat sections

`NEXT_PUBLIC_SHOW_UPCOMING_SEHAT` is read at build time. On the staging demo
site, set it to `true` in the `production` context (the staging site's `main`
deploy) and the `deploy-preview` context so reviewers can test the Vaccination
and Mastitis placeholder sections. On the production site, set it to `false`
in both `production` and `deploy-preview`; production-connected previews must
not show unfinished screens. If the value is missing or anything other than
`true`, only the complete Ilaj aur milk hold section is shown. Updating the
value requires a new build/deploy.

The separate production Netlify site is connected to the `production` branch. Keep its site-level **Builds** variables set to:

```text
NEXT_PUBLIC_SUPABASE_URL=https://ylipnghdygpyqlptqazx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<production publishable key>
NEXT_PUBLIC_REQUIRE_AUTH=true
NEXT_PUBLIC_APP_ENV=production
```

The production site currently also builds PR Deploy Previews. Those previews use the production project and require sign-in; treat them as production-connected, and do not enter farm credentials or records into an unreviewed preview. Give the client only the stable `dairy-app-prod.netlify.app` address. Keep unrelated branch deploys disabled.

In the **production** Supabase project (`ylipnghdygpyqlptqazx`), keep **Authentication → URL Configuration → Site URL** at the stable site address `https://dairy-app-prod.netlify.app/` and include that same exact URL in **Redirect URLs**. Use the normal site address, not a deploy-specific Netlify URL such as `https://<deploy-id>--dairy-app-prod.netlify.app/`. Dashboard invitations do not specify a redirect in this app, so Supabase uses the Site URL; leaving its default `http://localhost:3000` sends invited users to their own device's localhost. The app's password-reset request explicitly redirects to the current site's root, which must be on the allowed list. Verify both values before sending an invitation. Keep production access limited to the named farm users. As of the PR #35 release review, both projects' migration histories matched repository migrations through `20261016000005`; check parity again after future schema changes. Never apply `supabase/seed/dev-demo.sql`, `supabase/seed/test-*.sql`, or real client records to the staging demo.

## Three production users

The owner account is the first user. In the **production** SQL Editor, check `select user_id from private.app_owner;`. If it returns no rows, insert the intended owner's **production Auth User UID** before testing their login:

```sql
insert into private.app_owner (singleton, user_id)
values (true, '<owner-user-uid>'::uuid);
```

After migration `20261015000043_farm_editors.sql` is applied to **production**, invite two more people in that project's **Authentication → Users → Add user → Send invitation**. Each person uses their own email and password; they do not need access to the Supabase dashboard. Never send passwords or secret keys to the development team. The invitation should open `https://dairy-app-prod.netlify.app/` and show **Naya password banayein**; the recipient saves a password there, then uses the regular sign-in form next time. If an earlier invitation went to localhost, changing Site URL does not repair that already-issued link. Send a fresh invitation if the user is still unconfirmed; if they are already confirmed, use **Password bhool gaye?** on the production site to create a password. A user who already has a password can just sign in.

The production sign-in page also has **Password bhool gaye?**. It asks Supabase Auth to email a reset link and redirects back to the same production site's root, where the password form uses `updateUser`. Add that exact root URL to production Auth's allowed redirect URLs, and verify the reset email with one authorized farm account after release. Supabase's default email sender only delivers to addresses belonging to the Supabase organization team and is limited to two emails per hour; configure a custom SMTP provider before expecting invitations or resets to reach other farm users. The form gives the same success response whether an email belongs to a farm account or not.

## Assistant phone/PIN access

Assistant accounts are created by the farm owner in **Settings → Team & Assistants**. They use a phone number and a four-digit PIN; the PIN is bcrypt-hashed, and Supabase Auth receives only a server-derived password. The database limits each owner to five active assistants. The Standard preset is intentionally conservative: dashboard, animal records, new milk entries, stock visibility, and care tasks are available; financial sections, exports, settings, staff/payroll, deletion, and historical corrections remain restricted.

### Forgotten Super-worker PIN

An owner cannot view, edit, reset, or reassign a Super worker’s PIN after creation. This is intentional: the temporary PIN is shown once and the Super worker must change it at first sign-in. If it is forgotten, the worker should contact the farm owner, who must verify the worker’s identity and contact the approved Coding Moves support/developer channel. The support process verifies the owner and worker identity, records the request in the access audit, and issues a replacement credential through the controlled support procedure; it must never expose the previous PIN or its hash. Do not add a browser-side admin PIN-reset screen.

This feature also needs these Supabase Edge Functions in each environment:

```sh
npx supabase functions deploy assistant-login --project-ref <project-ref>
npx supabase functions deploy assistant-change-pin --project-ref <project-ref>
npx supabase functions deploy assistant-admin --project-ref <project-ref>
```

Before deploying, set a distinct random `ASSISTANT_AUTH_PEPPER` secret in that same project. For production, also set `ALLOWED_ORIGIN=https://dairy-app-prod.netlify.app` (or the approved production domain) so browser calls are origin-restricted. Do not commit, share, or copy either secret between environments. The staging demo can retain its isolated preview origin policy. The `assistant-login` function intentionally does not require an existing JWT; its own phone/PIN rate limiter applies five failed attempts per phone or IP within fifteen minutes. The other two functions require a valid admin/assistant JWT.

For the staging demo only, deploy `assistant-demo-admin` with `STAGING_DEMO_TEAM_ACCESS=true` and an internal `STAGING_DEMO_ADMIN_ID` for the dedicated demo owner. Keep its legacy service credential in the staging-only `DAIRY_SERVICE_ROLE_KEY` secret when the hosted runtime cannot query Auth users through its built-in service key. Never add either secret to Netlify, the repository, or production.

## Free-plan activity safeguard

`.github/workflows/keep-alive.yml` calls the narrow `keep_alive` RPC three times a day using only the production URL and publishable-key GitHub secrets. It writes a timestamp to `private.heartbeat`; it does not read or change farm, customer, or financial data. The workflow retries short network/DNS failures and fails visibly if Supabase cannot be reached. Check **GitHub → Actions → Keep production Supabase active** after a deployment and keep GitHub Actions failure notifications enabled.

This is a best-effort safeguard, not a guarantee. Supabase Free projects can still pause after a week of **low** activity; Supabase says a few genuine database requests each day usually help, but only the Pro plan removes inactivity pausing. If the project is paused, resume it in Supabase Dashboard first, then use **Run workflow** on the keep-alive workflow to verify a new timestamp in `private.heartbeat`.

Copy the two new **User UIDs** from the production Auth user list. In the **production** SQL Editor, add exactly those IDs to the private allowlist:

```sql
insert into private.app_editors (user_id)
values ('<first-user-uid>'::uuid), ('<second-user-uid>'::uuid)
on conflict (user_id) do nothing;

select (select count(*) from private.app_owner) as owners,
       (select count(*) from private.app_editors) as editors;
```

The expected counts are `owners = 1` and `editors = 2`. Use the production site's normal URL for sign-in. All three users can read and edit the same production records; this is not a per-user workspace. A production Auth user who is not on the allowlist cannot access farm rows. To remove an editor's farm access, delete their UID from `private.app_editors`; deleting their Auth account also removes its allowlist row. Keep production self-signup disabled after invitations are set up so access stays invitation based. The staging demo has no editor entries and remains separate.

Release sequence: test a PR preview on staging; merge to `main` after owner review; update `production` from `main` only when the owner chooses to release; verify production build, owner login, read/write flow, reports and logs. No Git merge or production cutover happens automatically through this document. The owner handles periodic backups separately.

For a client payment and annual access renewal, follow the admin-only [subscription renewal procedure](steps/step-9-final-hardening.md#renew-access-after-the-client-pays). It identifies the production project, verifies the existing date, saves the owner-approved paid-through date, and checks the result.

## Animal workspace photo processing

The Animal workspace uploads the original photo into the private
`animal-photo-input` storage bucket. The Netlify `animal-photo-process`
function reads it using the current user's Supabase session and existing
storage permissions, then saves a normalized JPEG and a thumbnail in
`animal-photos`. The function receives identifiers only, so Netlify's
request-body limit does not apply to original files. Keep the Supabase
project Storage file size limit at or above the application limit in
`src/lib/animal-photo-policy.mjs`.

Enable Functions scope as well as Builds scope for
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and
`NEXT_PUBLIC_APP_ENV` on each site's deploy contexts. No new private key is
required. Deploy the animal workspace migration before publishing the
frontend or function that uses it. On staging, verify both JPEG paths,
temporary-object removal and replacement with synthetic photos.

## Local Animal workspace demo data

Use a disposable local Supabase stack with demo access enabled and all
migrations applied. Set `ANIMAL_DEMO_DB_URL` to that stack's localhost
database URL and run `node scripts/animals-demo.mjs seed`. The command
inserts 68 flagged animals with built-in cow and buffalo placeholders and
4 to 6 measurements for most animals. Running it again fills missing demo
animals without duplicating existing ones.

Run `node scripts/animals-demo.mjs delete` to remove that batch and its
weights. For demo animals that have uploaded photos, also set
`ANIMAL_DEMO_API_URL` and `ANIMAL_DEMO_SERVICE_KEY` for the same local
stack. The command rejects non-local endpoints. Demo data is never
inserted by the workspace migration.
