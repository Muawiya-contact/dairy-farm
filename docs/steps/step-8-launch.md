# Step 8: Reports and launch preparation

## Scope

The existing dashboard, monthly reports, and CSV/Excel/PDF exports continue to
read Supabase. This PR adds an owner action for closing or reopening a complete
past month with a required close reason, an import **dry run**, and a read-only
connection check in Settings. The owner can download a manual farm-data copy
from Settings. After the browser starts a complete JSON download, Settings
records the handoff time and reminds the owner when no copy is recorded or the
last handoff is more than seven days old. This is a reminder only: it does not
verify that the file was kept, and no backup scheduler, restore tool, or
Supabase plan change is included.

## Month close

In Settings, select a past month and close it after reconciling the reports.
The owner must enter a reason; a rejected close does not leave a partial lock.
The database rejects dated milk (including direct per-animal rows), delivery, payment, expense, transfer, income,
cash-count, and salary writes for a closed month. Changing an account opening
balance/date, a customer opening balance/date, or farm-versus-home expense
classification cannot silently rewrite a closed balance or profit. Reopening
requires a reason and typing the selected
month. Both actions write a dated audit event, including the signed-in actor
when one exists. Closing an already-closed month or reopening an already-open
one has no second effect. The database makes the final decision; transaction
locks serialize a close with dated writes. The decisions are also available in
the CSV/Excel/PDF table exports and JSON data export.

The shared staging demo permits anonymous actions by design. Production only
permits its configured owner. Use staging records for rehearsal; do not close
production periods until the owner has checked the real books.

## Import preparation

Settings offers CSV templates for animals, customers, and accounts. These
profile templates are read in the browser, validated, and previewed for up to
5,000 rows / 2 MB; they do not create new profiles. The dry run checks columns,
types, dates, amounts, basic business rules, and duplicate tags or
customer/account names **within the file**. It cannot detect conflicts with
existing database records.

Settings also offers exact templates for previous **Customer Khata** and
**Animal history** archive rows. The owner selects an existing profile first;
every row's customer name or animal tag must exactly match it. Invalid rows,
wrong profile names/tags, duplicate source IDs, and changed content at an
existing source ID block the whole import. A preview and explicit confirmation
are required. The database revalidates the profile and PostgreSQL field types,
then imports the batch atomically and idempotently into `historical_records`.
This preserves historical evidence without changing active balances, reports,
milk records, or animal operations. Never put real client records in the public
staging demo; use fictional rows only.

## Connection and launch checks

The Settings connection button reads settings plus exact animal and customer
counts through the currently configured Supabase project. It displays whether
the site points at staging or production. A successful read proves those three
queries worked at that moment; it does not prove writes, migration parity, or
device sharing. On failure the owner sees a retryable error.

Before production cutover:

1. Confirm the latest migrations and generated database types on both projects.
2. Confirm Netlify main and previews point to the intended project; main is
   deliberately on staging during client testing. Switching main to production
   requires changing deployment configuration in a separate reviewed release.
3. Sign in as the production owner. Check a non-owner cannot read or mutate
   production records, and confirm production contains no invented staging data.
4. Run the read check and a controlled create/edit/report workflow on the
   deployed site, then check Supabase and Netlify logs for errors. Test a phone
   browser, including receipt PDF sharing, separately from desktop.
5. Import real records only after the files, mapping, duplicate resolution,
   and owner acceptance are available.

## Validation

Focused tests cover month/date validation; database tests cover owner-only
RPC access, idempotency, audit events, and closed-month indirect edits. Import
tests cover quoted CSV, malformed files, duplicate rows, negative opening
balances, date boundaries, and business rules. `npm run check` runs all Vitest
tests, ESLint, TypeScript, and a static build. Record browser, migration, and
hosted-preview results in the PR rather than assuming a build proves them.

Optional later work: transactional import, audited corrections to closed
periods, and automated alerts on deployment or database failures.

## Manual data copy

Settings downloads a JSON file containing every exported public farm table,
row counts, export time, and a SHA-256 checksum. The app fetches each table in
ordered pages and stops without downloading a partial file if any table fails.
The CSV, Excel and PDF selector applies to the individual report and table
buttons; it does not change the full-farm JSON backup button.
After the browser download handoff succeeds, the app updates `last_backup_at`
on the farm settings row. A failed data export or browser handoff does not
update the reminder date. A database failure after the download begins is
reported separately so the owner knows the file may exist but the reminder
date was not saved. This timestamp records browser handoff, not that the user
kept the file. The checksum detects later changes to the downloaded JSON, but
the tables are read one after another, so the file is not a transactionally
consistent database snapshot if users edit data during the download. It excludes Auth
accounts, private schema, and any external file storage. There is no restore
button; preserve migrations separately and test a restore procedure before
relying on this file for disaster recovery. Store the download securely because
it contains customer and financial records.
