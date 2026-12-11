# QA standard: required for every PR

Copy this checklist into the PR description and fill in every line. Mark each case as **Auto** (with the test file), **Manual** (with the steps the owner should follow) or **N/A** (with the reason).

## Level 1: Basic flow
- The main happy path works end to end on the Deploy Preview.
- Loading, empty, success and error states are all shown in Roman Urdu.
- Phone 360px / 390px and desktop: no overflow, touch targets at least 44px, numeric keypad for numbers.

## Level 2: Input validation
- Empty input, whitespace only, too long, negative, zero, decimals, very large numbers, wrong formats (phone, CNIC, dates), Urdu/Roman text, and pasted text.
- The same rules apply in the browser **and** in SQL. A direct API call can't bypass them.

## Level 3: Business rules and money
- Totals, balances, rounding (paise/litres) and carry-over are correct.
- Date boundaries: the first and last day of the month and year, `farm_today()` in Asia/Karachi, future and past dates.
- Locks: month locks and the subscription lock block writes with a clear message.
- The same numbers appear on screen, in PDF/CSV exports, in reports and in Galla.

## Level 4: Permissions and security
- Owner, editor, assistant (each permission on and off), anonymous, and staging demo mode.
- Direct REST/RPC/storage calls are denied when the UI hides an action.
- No secrets, PIN or password hashes, CNIC or private data in responses, logs or the bundle.

## Level 5: Failure and timing
- Double-click/double-submit creates one record. A retry after a network failure doesn't duplicate or half-save.
- Two tabs or two users edit the same record. A record is deleted or locked while a form is open.
- Partial failure inside multi-step writes leaves no broken data (transaction or compensation).

## Level 6: Scale
- Generated large data in the local test DB (see AGENTS.md: hundreds of thousands of rows where relevant).
- Query time and `EXPLAIN` show indexes are used. Lists paginate. Exports/imports work or show a limit message.
- Note the measured timings in the PR.

## Level 7: Regression
- `npm run check` and `npm run e2e` are green.
- Existing pages touched by the change still work for the owner and editors.
- The migration applies cleanly on a fresh DB and on the current staging schema. Generated types are updated.
