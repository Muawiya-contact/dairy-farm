# Animal import QA

Use fictional animal records on localhost. Staging verification remains pending until its migration history matches this branch. Do not enter real data or run a bulk import on staging.

## Local browser walkthrough

1. Open Settings → Data aur backup. Check the animal card, Excel and CSV templates, instructions, limits and previous import history. Customers and Accounts should still be preview only.
2. Download both templates. Open the Excel Janwar and Hidayat sheets; check dropdowns and text tags. Upload an untouched template: expect a clear no-data message.
3. Prepare 10 fictional rows: eight valid rows, one duplicate tag, and two rows with invalid values (one of the invalid rows can also be the duplicate). Include a Roman Urdu header and an extra ignored column. Upload the file and check file size, sheet selection and row count.
4. On Columns, verify automatic and manual mapping, interpreted values, Ignore and the source/species fallback. Remove a required mapping or map a field twice: progression must be blocked with a useful message.
5. On Jaanch, check all four counts and filters. Search by tag, inspect row numbers and reasons, correct one invalid row inline and skip the remaining bad/duplicate rows. Download the error CSV and verify UTF-8 names and escaped spreadsheet formula prefixes. Restore a skipped row and confirm counts change.
6. Select the exact-count confirmation button. Verify the count, one transaction, no milk or money changes, and undo window. The final button must be disabled until the checkbox is checked. Cancel or navigate away before saving and confirm the herd is unchanged.
7. Confirm once. Verify the import number, counts, report download and Herd link. Check the new animals and highlighted tag. Retry a failed response with the same data: no duplicate animals should appear.
8. Return to Settings → Pichle imports. Enter a reason and undo within 24 hours. Check the history remains marked undone and the herd returns to its starting count. On a separate local fixture, add a linked record before undo and verify undo is blocked with a useful explanation.
9. Repeat at 360px, 390px and 1440px. Check no page overflow, usable touch controls, keyboard navigation, focus on each step, status announcements, loading and error states.

## Additional cases

- Try reordered aliases, Urdu names, leading-zero tags, duplicate active tags, and reuse of a sold animal's tag.
- Try Excel formulas with and without cached values, rich text, hidden rows, merged cells and multiple sheets. Check only the chosen sheet is imported.
- Try day-first dates, Excel dates, leap day, invalid and future dates, birth after arrival, both age fields, and a purchase date for a non-purchased animal.
- Try empty, oversized, malformed and 5,001-row files; check the message and confirm no write occurs. Run the 5,000-row benchmark locally only.
- Check owner, demo, permitted Super worker and unpermitted worker behavior. Test simultaneous imports and a changed retry in the local database fixture.
- Confirm no milk, Khata, Galla, expense, health or breeding entries are created. Purchase price belongs to the animal profile.
- After migration parity is resolved, repeat the small synthetic happy path against staging, then undo the test import. Record the staging results and migration audit in the PR.

## Evidence

Desktop screenshots: [Settings](desktop-01-settings.png), [file](desktop-02-file-selected.png), [columns](desktop-03-columns.png), [review](desktop-04-review.png), [confirmation](desktop-05-confirm.png), [result](desktop-06-done.png), [herd](desktop-07-herd.png).

Phone screenshots: [file](phone-01-file.png), [columns](phone-02-columns.png), [review](phone-03-review.png), [confirmation](phone-04-confirm.png), [result](phone-05-done.png).

Screenshots are from local Chromium using synthetic records and a local database fixture. They do not establish staging verification.
