# #136 QA checklist: Mastitis quarter history and repeat alert

**Where:** localhost against **staging** (`npm run dev`, and `npm run build` + `npx serve out`). Never use production.

**Use:** a milking cow (e.g. 104) and a buffalo. The repeat window is 30 days unless a step says otherwise.

Tick each box. If something fails, write the step number and attach a screenshot.

## Latest verification — 2026-12-13 (feature code `59d12485`; QA rerun after that commit)

This evidence is limited to the current branch and the existing PR preview. The manual checklist below stays open wherever a working staging schema or saved case is required; automated test coverage is not counted as hosted-flow QA.

- GitHub CI for feature code commit `59d12485`: `check`, `e2e`, architecture rules, and Netlify Deploy Preview status are green. `check` includes the regular suite, serial scale test, lint, TypeScript, and build. The E2E rerun covers the Ilaj tab locator regression. Later changes in this checklist only record the fresh QA run and staging blocker.
- Final local regular Vitest run: 170 files / 737 tests passed. The serial scale test and the full CI `check` also pass. The four affected UI suites passed separately (35 tests).
- TypeScript passed in the test-mode production build. Lint passes with no errors and four pre-existing warnings: the app layout font, the settings logo image, and two unused mock parameters in the reporting test. `git diff --check` passes.
- Scale coverage is in `tests/db/mastitis-scale.test.ts`: 5,000 animals, 50,000 health events and 10,000 Mastitis cases. Fresh serial run: repeat alerts 702 ms, quarter summary 11 ms, report page 786 ms. `EXPLAIN ANALYZE`: repeat-alert function 342 ms / 5,000 rows; report function 572 ms; quarter history uses `mastitis_case_animal_date_idx` plus the quarter primary-key index (0.117 ms). All three measured query paths were below the roughly one-second budget. The benchmark runs serially to avoid PGlite contention.
- `browser-use --doctor` passes (1.0.9). On the current PR preview, the synthetic DEMO banner is visible. At 360px and 390px the page shell has no horizontal overflow. The preview reports `Mastitis alert load nahi hua` and the Janwar route remains at `Data khul raha hai…`; the Mastitis form, reports, and PDF therefore could not be reached or verified at either phone width.
- Staging-backed manual flows are blocked. The signed-in SQL Editor's existing read-only comparison shows migration divergence. The last successful migration inventory showed nine staging-only versions (`20261212000005`, `20261212000006`, `20261213000000`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, `20261213140000`) and four versions on `main` missing from staging (`20261213000001`–`20261213000004`). This branch adds a fifth local-only version, `20261213150000`. The latest CLI migration-list and dry-run attempts timed out with `DbConnectError`; no migration was applied.
- No production migration or production data change was made.

### Local recheck — 2026-12-13

- `browser-use --doctor` passed. A local-only Supabase reset completed all branch migrations, including `20261213150000_mastitis_quarter_history.sql`; only synthetic seed data was used.
- The local Playwright harness then stopped before building/serving the app: Kong repeatedly failed to open `/usr/local/kong/logs/error.log` (`Permission denied`), so localhost API requests reset and the harness could not create its synthetic Auth user. No browser E2E journeys ran.
- Post-merge local validation: 170 Vitest files / 738 tests passed. The isolated scale test passed with repeat alerts 612 ms, quarter summary 8 ms, report page 788 ms; `EXPLAIN ANALYZE` measured alerts at 323 ms, report at 887 ms, and indexed quarter history at 0.135 ms. Lint had 0 errors and 4 warnings; TypeScript passed. `npm run check` first stopped at build-env validation because this shell had no `NEXT_PUBLIC_APP_ENV`; the test-mode production build passed after setting localhost test URL, publishable key, and required auth.
- Earlier, the scale test failed its timing gate while another Vitest worker in the main checkout was consuming more than one CPU core (alerts 2,252 ms; report 2,662 ms). The later isolated rerun and the full post-merge check both passed.
- No product-code defect was confirmed from this local attempt, and no product-code change was made. The manual form, correction/void, repeat-alert, report/PDF, privacy, and phone flows remain unverified in a browser.
- Staging migration parity is still unresolved. Keep PR #164 in draft; local migration success does not satisfy the staging requirement.

Do not reconcile the divergent history by guessing, and keep the PR in draft until staging migration parity is verified and the blocked hosted flows can run.

---

## Level 0: Database

- [ ] 0.1 The new migration's timestamp is after the latest one on `main`. `migration list` shows it applied on staging, and the dry run shows nothing pending.
- [ ] 0.2 The tables `mastitis_cases` and `mastitis_case_quarters` and the revisions table exist, with RLS on.
- [ ] 0.3 Old health events and milk holds are unchanged after the migration.
- [ ] 0.4 Production is unchanged.

## Level 0B: Existing Sehat features still work (nothing lost)

- [ ] 0B.1 The PR has an **"Existing vs Missing" table**.
- [ ] 0B.2 **Ilaj aur milk hold** tab: every old form field saves (including the private vet fields), and the expense is created once.
- [ ] 0B.3 The milk sale hold + quick-day buttons work. Hold correction and void still work.
- [ ] 0B.4 Attachments: upload, open and download a PDF/JPG.
- [ ] 0B.5 The history filters Tamam / Vaccines / Deworming work.
- [ ] 0B.6 **Vaccination** tab: still hidden when `NEXT_PUBLIC_SHOW_UPCOMING_SEHAT` is off, and shows as "upcoming" when it's on.
- [ ] 0B.7 The last-used tab is remembered after a reload. Arrow keys move between tabs.
- [ ] 0B.8 Milk entry still blocks held milk from sale (PR #152), and the badges and Home card still show.
- [ ] 0B.9 The other Animal report types and their PDFs give the same results as before.

## Level 1: New case (happy path)

- [ ] 1.1 The Mastitis tab **is visible even with the flag off**. It shows the real register, not "jald aa raha hai".
- [ ] 1.2 Empty animal → "Abhi koi mastitis case nahi" and a "Naya case" button.
- [ ] 1.3 New case: Khaas quarter, **AB** CMT 3 Clinical. It saves, and AB on the map shows "1 case".
- [ ] 1.4 New case with **all 4 quarters**, each with a different CMT → 4 quarter chips, saved correctly.
- [ ] 1.5 Each quarter on its own (AB, AD, PB, PD) saves, and the map counts the right quarter.
- [ ] 1.6 **Poora thun** → saved with no quarter rows, and shown as "Poora thun".
- [ ] 1.7 **Maloom nahi** → saved with no quarter rows, and shown as "Quarter maloom nahi".
- [ ] 1.8 CMT "—" → shows "Darj nahi", **not** negative.
- [ ] 1.9 A buffalo case works the same way.
- [ ] 1.10 Reload → everything is still there. The list is in date order, and the sort toggle works.

## Level 2: Validation and errors

- [ ] 2.1 Khaas quarter with no quarter selected → a clear error, nothing saved.
- [ ] 2.2 "Kaunsa hissa?" not chosen → the error says it's required.
- [ ] 2.3 A future date → blocked.
- [ ] 2.4 A date before the animal arrived, or after it left → blocked.
- [ ] 2.5 Through the API: the same quarter twice, a bad CMT (e.g. `4`), a bad condition, or Poora thun with a quarter row → rejected.
- [ ] 2.6 After an error, the typed values stay in the form.
- [ ] 2.7 All error messages are in Roman Urdu.

## Level 3: Milk hold and money (together)

- [ ] 3.1 A case with a milk hold through 16 Dec → milk entry holds the **whole animal's** milk, and the UI says it's the whole animal.
- [ ] 3.2 A case with Rs 2,400 cost → **one** Kharcha from the chosen account.
- [ ] 3.3 Force a failure (e.g. a locked month or a bad account) → **nothing** is saved: no case, no expense, no hold.
- [ ] 3.4 Double-tap Save, or retry after a network drop → **one** case only.

## Level 4: Correction and void

- [ ] 4.1 "Durust karein": change AB's CMT from 1 to 2 with a reason → a "v2" badge, and the change + reason + who + when are shown.
- [ ] 4.2 A reason under 3 characters → blocked.
- [ ] 4.3 Two tabs correct the same case → the second gets a "record badal chuka" error, with no overwrite.
- [ ] 4.4 A correction can't change the money, and the note says to fix it from Kharcha.
- [ ] 4.5 "Void karein" with a reason → the case is greyed and struck through, and hidden by default ("Void chhupayein").
- [ ] 4.6 After a void: the quarter map count and the repeat alert ignore it. **The expense stays**, marked "case void, kharcha baqi".
- [ ] 4.7 Void with "milk hold bhi cancel karein" **ticked** → the hold is cancelled. **Unticked** (the default) → the hold stays.
- [ ] 4.8 Correcting or voiding in a locked month → blocked.

## Level 5: Repeat alert

Window = 30 days.

- [ ] 5.1 Case on 22 Nov, then 9 Dec (17 days) → **repeat**. The banner on the tab says "30 din mein 2 case".
- [ ] 5.2 The second case is on the **same quarter** (AB) → the banner and alert say "AB dono baar".
- [ ] 5.3 The second case is on a **different quarter** → still a repeat, without "dono baar".
- [ ] 5.4 Exactly **30** days apart → a repeat. **31** days apart → no repeat.
- [ ] 5.5 3 cases inside the window → still **one** alert in the bell, not 3.
- [ ] 5.6 Another animal's case doesn't make a repeat for this animal.
- [ ] 5.7 A voided case doesn't count toward a repeat.
- [ ] 5.8 **Top bar:** right after saving the repeat case, a red bar at the top: "104 ko mastitis dobara hua". It shows **once**, and doesn't come back after a reload or on another page.
- [ ] 5.9 **Bell:** the "Mastitis dobara" entry opens the animal's Mastitis tab. "Parh liya" lowers the count, but the tab banner stays.
- [ ] 5.10 Change the window to 15 days in Settings → the 17-day repeat disappears. Change it back to 30 → it comes back. Values 6 and 121 are rejected.
- [ ] 5.11 After the window passes (no new case), the banner and alert stop.

## Level 6: Lifecycle

- [ ] 6.1 Sell or mark dead an animal with a repeat → it **disappears from current alerts**.
- [ ] 6.2 Its Mastitis history is still visible on its profile and in the report.
- [ ] 6.3 New cases can't be added for an inactive animal, or only with the same rule as the other health entries (check and write down which).

## Level 7: Privacy and permissions

- [ ] 7.1 **Owner:** can see, add, correct and void.
- [ ] 7.2 **Super worker:** no Mastitis tab and no access. A direct RPC/API call is **denied**.
- [ ] 7.3 **Normal worker** and **anon without demo**: denied.
- [ ] 7.4 The shared health event that others can see shows **no diagnosis**, only a generic title + "Detail: Mastitis tab (sirf malik)".
- [ ] 7.5 The demo site works with synthetic data only.

## Level 8: Report and PDF

- [ ] 8.1 The Sehat report has new filters: **Sirf mastitis**, **Quarter** and **Void bhi dikhayein**. The old filters still work.
- [ ] 8.2 Quarter = AB → only AB rows.
- [ ] 8.3 One row per quarter. Whole-udder / unknown → one row.
- [ ] 8.4 Totals: cases, quarter rows, animals with a repeat. They match the screen.
- [ ] 8.5 **PDF:** the same filters printed at the top, the same rows **in the same order**, and the same totals as the screen.
- [ ] 8.6 A filter with more than one page → the PDF has **all** matching rows, not just page 1.
- [ ] 8.7 Empty result → an empty-state message on the screen and in the PDF.

## Level 9: Phone and UI

- [ ] 9.1 At 360px and 390px: the tabs scroll, the quarter map is 2×2, the drawer fits, and there's no horizontal page scroll.
- [ ] 9.2 The quarter toggles and the CMT buttons are 44px+ and can be used by keyboard (Tab, Space, Enter).
- [ ] 9.3 Every button has a loading state and there are no double submits.
- [ ] 9.4 The loading, empty and error states exist for the tab, the drawer and the report.

## Level 10: Speed and scale (local PGlite only)

- [ ] 10.1 5,000 animals, 50,000 health events and 10,000 mastitis cases were generated locally.
- [ ] 10.2 The alerts, quarter summary and report page each take less than about 1 second.
- [ ] 10.3 The PDF with a large filter doesn't freeze the phone, or shows a clear limit message.

## Level 11: PR ready

- [ ] 11.1 `origin/main` merged last, with no conflicts. Check, unit, DB and e2e are all green.
- [ ] 11.2 `database.types.ts` is regenerated. `docs/DEPLOY.md` and `docs/steps` are updated.
- [ ] 11.3 The staging migration audit block is complete.
- [ ] 11.4 `Closes #136` · `Part of #128`, plus the decisions, the size note and screenshots.
- [ ] 11.5 "Production unchanged" is stated. **Not merged.**
