# Historical import QA checklist

Run this checklist against a PR preview connected to **staging**. Use only
fictional records with a unique prefix such as `qa-20261209`; never upload real
customer, money, or animal data to the public demo or production.

## 0. Before testing

- [ ] Confirm the preview commit matches the PR head and the app shows the demo
      warning when using the public demo.
- [ ] Run `npx supabase migration list --project-ref dlirssfoazlxzyamsltv` and
      confirm staging has migration `20261209000003` after it is applied.
- [ ] Run `npx supabase db push --dry-run --project-ref dlirssfoazlxzyamsltv`;
      it must show no pending migrations after application.
- [ ] Record archive-row count, customer balance, Galla balance, milk stock,
      relevant report totals, and the animal's current events before the test.
- [ ] Stop before import if the migration is absent, the project is production,
      the profile is not a staging fixture, or the preview has real data.

## 1. Daily customer Khata workflow

- [ ] In Settings, open Import / Backup / Export and choose Customer Khata.
- [ ] Search for a staging customer with at least two characters. Confirm the
      result shows enough profile details to distinguish similar names.
- [ ] Try a one-character search, a no-match search, and two similar customer
      names. A profile must be explicitly selected; typing a name is not enough.
- [ ] Download the template. Confirm its exact ordered headings are:
      `customer_name, record_id, record_date, entry_type, litres, charged_rs,
      paid_rs, remaining_rs, description`.
- [ ] Fill two fictional rows for the selected exact customer: one delivery
      (`qa-delivery-001`, 1.25 L, Rs 250) and one payment
      (`qa-payment-001`, Rs 100). Use a date no later than staging's farm date.
- [ ] Upload and confirm preview says 2 rows, 0 issues, and nothing has yet
      been saved. Check the two displayed rows and selected profile.
- [ ] Confirm the checkbox is required and the exact selected customer name is
      required. Try blank, wrong case, a trailing space, and a similar name;
      the save button must stay disabled. Enter the exact name and check the
      box; the button may enable, but do not submit until the migration is ready.
- [ ] After an authorized staging import, verify the success counts and open
      the archive link. Both rows must appear under the selected customer.
- [ ] Refresh and open the same customer archive again. Rows remain once each.
- [ ] Re-upload the unchanged file: it must report existing rows, add none, and
      not change any live balance.
- [ ] Change the amount but keep the same `record_id`: the database must report
      a conflict and preserve the original row. Use a new ID only for a truly
      new source record.

## 2. Daily animal-history workflow

- [ ] Choose Animal history. Search by tag, select an existing staging animal,
      and confirm the selected tag and animal details are visible.
- [ ] Download the animal template. Confirm exact ordered headings are:
      `animal_tag, record_id, record_date, event_type, description`.
- [ ] Preview a fictional event (for example vaccination) with a unique
      `qa-event-001` ID and a valid past date. Confirm it is linked to the
      selected animal's archive.
- [ ] Change the row tag by one character. The entire batch must be blocked.
- [ ] Confirm there are no litres, money fields, customer IDs, or operational
      animal-event writes created by an archive import.
- [ ] After staging import, follow the animal's Purana record link, confirm
      the URL filters to that animal, and verify the event detail and tag.

## 3. Template and file boundaries

- [ ] Accept the downloaded CSV and a single-sheet `.xlsx` containing plain
      values. Confirm UTF-8 BOM and correctly quoted commas/newlines work.
- [ ] Reject missing, renamed, duplicated, reordered, or extra headers.
- [ ] Reject malformed CSV quotes, a non-CSV/non-XLSX file, empty file, empty
      template, and an XLSX with multiple non-empty sheets.
- [ ] Reject Excel formulas and rich-text cells; ask the user to replace them
      with plain values before import.
- [ ] Reject a file larger than 2,000,000 bytes and a file with 5,001 populated
      rows. Accept the documented limit of 5,000 rows if each row is valid.
- [ ] Confirm blank trailing lines, blank trailing cells, and formatting-only
      Excel rows or sheets are ignored, but a row with extra populated cells is
      reported and blocks the full import.
- [ ] In an `.xlsx`, a real Excel date cell keeps the same day even when the
      browser time zone is outside Pakistan.
- [ ] Change data type, search term, or selected profile after preview. Old
      file, issues, typed confirmation, and checkbox must reset.

## 4. Field validation matrix

### Identity and stable IDs

- [ ] Exact selected customer name / animal tag succeeds; another profile's
      name or tag, or similar spelling fails. Leading/trailing spaces in file
      cells are trimmed, so `"Ahmed "` matches `Ahmed` (the typed confirmation
      name must still match exactly).
- [ ] Blank ID, ID over 80 characters, whitespace, slash, and unsupported
      characters fail. Letters, digits, dot, colon, dash, and underscore work.
- [ ] Duplicate IDs in one file fail, including case-only duplicates.
- [ ] Reusing an ID with unchanged canonical data is idempotent. Reusing it
      with changed date, type, description, or amount is a conflict.
- [ ] A different profile has a separate identity scope; confirm no row is
      silently reassigned to a different profile.

### Dates and record types

- [ ] Accept valid ISO dates, including a valid leap day, past dates, and the
      current farm date. Reject blanks, non-ISO values, invalid leap days,
      impossible dates, and dates after the farm date.
- [ ] Customer entry type accepts only delivery, payment, discount, refund,
      opening_balance, adjustment, or other. Reject misspellings and casing
      changes.
- [ ] Animal event type is required and 1–80 characters. Reject empty or
      overlong event types.

### Amounts and descriptions

- [ ] Customer litres, charged, and paid amounts accept non-negative values
      with at most two decimal places; remaining balance accepts signed values.
- [ ] Accept zero, `0.5`, `1.25`, negative remaining, and the exact database
      maximum (`9999999999.99` litres; `999999999999.99` money).
- [ ] Reject negative litres/charges/payments; one-cent-over-scale values;
      values above database precision; `1e3`, commas, currency symbols, `NaN`,
      and non-numeric text.
- [ ] Require at least one customer amount field and a non-empty description.
      Reject descriptions over 500 characters. Check spaces-only descriptions.
- [ ] Animal history requires a 1–500 character description and forbids money
      or litre values.

## 5. Atomicity, permissions, and archive separation

- [ ] Upload a batch with one valid row and one invalid row. No row from the
      batch may be stored.
- [ ] As the staging demo role, confirm the database marks inserted rows with
      `details.demo = true`; anonymous users can only use the import RPC when
      demo access is enabled.
- [ ] With demo access disabled, an anonymous import is denied. In production,
      only the configured owner can import. Never use production for QA.
- [ ] Compare the before/after values from section 0. Khata balance and
      statement, Galla, milk stock, milk/customer/financial reports, animal
      activity, reminders, and current operations must be unchanged.
- [ ] Confirm archive records are visible only through the intended owner/demo
      archive access and cannot be edited or deleted by an anonymous visitor.
- [ ] Download a staging backup after an authorized import; confirm the
      archive rows are included and the export remains staging-only.

## 6. Archive filters, accessibility, and responsive layout

- [ ] Customer link opens `/history/?customer=<id>`; animal link opens
      `/history/?animal=<id>` and Back returns to that profile.
- [ ] Search, kind, month, pagination, empty result, and refresh work while the
      profile filter stays applied. Customer and animal filters cannot combine.
- [ ] Confirm imported Khata and animal rows show their entry/event type,
      description, selected profile, date, and source workbook/sheet/row.
- [ ] Use keyboard only: reach profile search/results, file input, checkbox,
      exact-name input, and disabled/enabled save button. Focus remains visible.
- [ ] Test widths 320, 360, 390, 768, and desktop. No horizontal page overflow,
      clipped labels, hidden errors, or unreachable upload/confirmation actions.
- [ ] Check loading, no-match, file-error, row-error, pending-save, success,
      retry, and network-error states. Repeated clicks must not duplicate rows.

## 7. Migration and release sync

- [ ] Confirm the PR's migration is the only pending staging migration before
      application; record who applied it and when in the PR.
- [ ] Apply only to staging, then verify migration history and generated types.
- [ ] Re-run migration dry-run, local database tests, UI tests, CI, and preview
      QA against the post-migration schema.
- [ ] Leave production untouched. Production migration is a separate release
      operation after review and explicit owner authorization.
- [ ] Mark each case Pass / Fail / Blocked with browser, viewport, fixture ID,
      steps, expected result, actual result, and screenshot for every failure.

## Execution record for PR #123

Run date: 2026-12-09. Preview: [deploy-preview-123](https://deploy-preview-123--demo-dairy-app.netlify.app/settings/).

### Staging migration

- Staging project ref: `dlirssfoazlxzyamsltv` (`dairy-staging`). Production was not accessed or changed.
- Applied migration `20261209000003_historical_template_import` to staging with the Supabase CLI. Applied by: `Muawiya-contact`. The CLI output did not record a wall-clock application time; migration state was verified at `2026-12-09 07:22 PKT`.
- Remote migration history contains `20261209000001_khata_milk_payments`, `20261209000002_khata_receipt_subscription_guards`, and `20261209000003_historical_template_import` in order.
- `npx supabase db push --dry-run --skip-vault --project-ref dlirssfoazlxzyamsltv` returned `Remote database is up to date` with no pending migrations.

### Passed live preview checks

- `browser-use --doctor` passed (Browser Use 1.0.9, isolated Chromium). The preview used staging host `dlirssfoazlxzyamsltv.supabase.co` and displayed its demo-data warning.
- Customer lookup and explicit selection worked. A fictional valid customer row (`qa-archive-20261209-123-customer-1`) saved once; re-upload returned `0` new / `1` already present.
- Changing the amount while keeping that `record_id` was rejected by PostgreSQL. A direct staging read confirmed the original Rs 250 row remained unchanged and only one row existed.
- Animal tag `101` was selected and a fictional event (`qa-archive-20261209-123-animal-1`) saved to that animal's history. A row naming tag `102` was blocked at preview with an exact selected-profile mismatch and no Save action.
- Staging aggregate counts before / after the two archive inserts: historical records `1200 → 1202`; customers `25 → 25`; animals `22 → 22`; milk shifts `56 → 56`; milk deliveries `333 → 333`; payments `86 → 86`; customer balance rows `25 → 25`. Both inserted rows had `details.demo=true`; no operational Khata, Galla, milk, or animal-event table changed. After QA, both exact `qa-archive-20261209-123-` rows were removed and the historical-record count returned to `1200`.
- Earlier preview QA also exercised customer and animal search, exact profile confirmation, CSV and plain-value single-sheet XLSX, strict ordered headers, duplicate IDs, dates, amount precision/ranges, extra cells, formulas/rich-text, multiple sheets, file/row limits, and responsive widths 320, 360, 390, 768, and 1026 px. At 320 px, the table scrolls inside its card and Save remains contained.

### Current verification and follow-up

- `npm test`: 546 tests passed across 137 files. The suite prints a known Happy DOM warning when its PDF preview test attempts to load a blob iframe; all tests pass.
- Production build, `npx tsc --noEmit`, targeted ESLint, and `git diff --check` passed.
- The Netlify CLI is authenticated as `Muawiya-contact` on the Coding Moves team and linked to `demo-dairy-app`. A draft deploy was uploaded from the checkout after confirming both local `HEAD` and PR #123 pointed to `693353e8756f55dbcd552e1017023384ded98acc`: deploy `6b19452c656aa10f23e1a6b9`, titled `PR #123 preview verification at 693353e`, context `branch-deploy` and alias `deploy-preview-123`. The app displayed the demo warning and connected to staging (`dlirssfoazlxzyamsltv.supabase.co`); production was not deployed or accessed.
- On that deploy, reusing the same customer `record_id` with the amount changed from Rs 250 to Rs 251 showed the specific conflict warning. Re-uploading the original Rs 250 row returned `0` new / `1` already present. The same-row conflict and unchanged-row retry therefore passed against the current PR code.
- The unique staging fixture `qa-live-123-c3ab1660d1` was removed after QA. A staging query confirmed `0` fixture rows and the historical archive returned to `1200` rows. Staging migration history contains `20261209000001`, `20261209000002`, and `20261209000003_historical_template_import` in order.
- PR #123's current head `693353e8756f55dbcd552e1017023384ded98acc` has passing `check`, `e2e`, and architecture checks. It remains stacked on `feat/khata-milk-payments` (PR #122), which is still an open draft. As requested, PR #122 was not changed. PR #123 can merge to `main` after #122 is completed and #123 is rebased or retargeted, followed by fresh checks.
