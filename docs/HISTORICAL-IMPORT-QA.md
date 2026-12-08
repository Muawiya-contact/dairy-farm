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
- [ ] Confirm blank trailing lines are ignored, but a row with extra populated
      cells is reported and blocks the full import.
- [ ] Change data type, search term, or selected profile after preview. Old
      file, issues, typed confirmation, and checkbox must reset.

## 4. Field validation matrix

### Identity and stable IDs

- [ ] Exact selected customer name / animal tag succeeds; another profile's
      name or tag, leading/trailing spaces, or similar spelling fails.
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
Test data used only in the preview UI: `qa-archive-20261209-001` for customer
Ahmed and `qa-animal-20261209-001` for animal tag 101. Neither file was
submitted to the database.

### Passed

- `browser-use --doctor` passed (Browser Use 1.0.9, isolated Chromium).
- Preview served PR head `7da8f36c` and the historical-import Settings section
  rendered with the mobile layout fix.
- Customer and animal searches, explicit profile selection, valid CSV preview,
  selected-profile mismatch rejection, strict header order rejection, row
  validation, duplicate IDs, invalid/future dates, negative or over-precision
  amounts, and extra-cell rejection were exercised in the previous preview QA
  pass.
- Single-sheet plain-value XLSX preview passed. Formula/rich-text cells and
  multiple sheets were rejected. A file above 2 MB and 5,001 rows were
  rejected; 5,000 valid rows were accepted for preview.
- Current preview recheck selected the existing Ahmed fixture and previewed
  one fictional customer row (`1 row · 0 issues`); the page reported that
  nothing had been saved. Wrong confirmation kept Save disabled; exact name
  plus checkbox enabled it. Save was not clicked.
- Animal selection for tag 101, valid animal-history CSV preview, and a
  mismatched tag rejection were exercised in the previous preview QA pass.
- With the valid preview and confirmation panel open, browser viewport widths
  320, 360, 390, 768, and 1026 px had no document-level horizontal overflow.
  At 320 px, the preview table scrolls inside its own container, the file input
  fits its card, and the Save action remains within the card and viewport after
  scrolling to it.
- `npm test`: 541 tests passed across 135 files.
- Production build passed using test-only Supabase environment values.
- Targeted ESLint passed for the changed Settings and historical-import UI
  files; `git diff --check` passed.

### Blocked: staging migration and database writes

The staging migration-history query returned:

- `20261209000003` (`historical_template_import`) is local but not applied.
- `20261209000001` (`khata_milk_payments`) and `20261209000002`
  (`khata_receipt_subscription_guards`) are applied remotely but absent from
  `main` and this PR branch; both are defined on open PR #122.

`npx supabase db push --dry-run --skip-vault --project-ref dlirssfoazlxzyamsltv`
stopped with `DbPushMissingLocalError` because the remote-only PR #122 versions
are not in this branch. No migration was applied and no test import was
submitted. Do not repair or rewrite migration history to bypass this check.
The archive database write, idempotent re-import, conflict rollback, row
ownership/RLS checks, and before/after Khata/Galla/stock/report comparisons
remain blocked until staging migration history and this branch's baseline are
reconciled. Production was not accessed or changed.

The import migration is timestamped `20261209000003` so it follows the two
already-applied PR #122 migrations when they are present in the local baseline.

After the staging baseline is reconciled, rerun sections 1, 2, and 5 against
staging using disposable fixtures, then record the applying owner and time,
migration history, result counts, and before/after values here and in the PR.
