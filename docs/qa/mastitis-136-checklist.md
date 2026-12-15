# #136 QA checklist: Mastitis quarter history and repeat alert

**Where:** run browser checks on localhost against **staging** (`npm run dev`, and `npm run build` + `npx serve out`). Never use production. This checklist distinguishes automated assertions from hosted browser checks; an automated test does not complete a manual browser step.

**Use:** a milking cow (e.g. 104) and a buffalo. The repeat window is 30 days unless a step says otherwise.

Tick a box only when the stated evidence exists. For a failed or blocked browser step, write the step number and attach a screenshot when available.

## Latest verification — 2026-12-15 (PR head `351004dc`)

The current `main` commit `2125457a` is still the PR base and an ancestor of this branch. CI and the Deploy Preview build are green. Staging now has this PR's migration, and the Mastitis page renders, but the full branch migration history still differs from staging and most write/report flows remain unverified.

- GitHub checks on `351004dc`: `check`, `e2e`, architecture rules and Deploy Preview status pass. The PR remains a draft.
- Existing local validation from the implementation pass: 5 targeted test files / 44 tests pass; the scale run covered 5,000 animals, 50,000 health events and 10,000 cases. Alerts took 919 ms, quarter summary 8 ms and report page 777 ms; `EXPLAIN ANALYZE` reported alerts 339 ms, report 680 ms and indexed quarter history 0.185 ms. Lint had 0 errors and 4 warnings. TypeScript and the test-mode production build passed. A separate full `npm run check` attempt ended with exit 143; the current GitHub check is green.
- `browser-use --doctor` passes (1.0.9). Its isolated Chromium loaded animal 104's staging preview with the DEMO banner. The Mastitis tab loaded the empty state without an RPC error; the new-case form opened; submitting without a required quarter showed `Kaunsa hissa? lazmi chunein.` and left the form open. At 360px, `documentWidth` was 360 with no horizontal overflow. No records were created during this pass.
- Not manually verified yet: successful case creation, repeated-case alert, correction and void, report filters/totals/PDF, role/privacy behavior, and phone write flows. The local Supabase browser/E2E stack remains unavailable because the rootless container namespace fails with `newuidmap: Operation not permitted`.
- The migration `20261213150000_mastitis_quarter_history.sql` was applied manually in the signed-in Supabase SQL Editor to **staging only**. The editor returned “Success. No rows returned.” In the same transaction, the migration version was recorded as `mastitis_quarter_history`. Post-apply verification found all four new tables, the two new columns with defaults `30` and `false`, valid Mastitis indexes, five triggers, four RLS policies, RLS on all four tables, owner/demo grants, and all nine security-definer RPCs with an empty `search_path`. The new case and Mastitis-event counts are both zero.
- Current migration inventory: 135 local versions and 141 remote versions. The PR migration is present on both sides. Local-only versions are `20261213000001`–`20261213000004`; remote-only versions are `20261212000005`, `20261212000006`, `20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, and `20261213140000`. The post-apply `db push --dry-run` is blocked with `DbPushMissingLocalError` because those remote versions are absent from this checkout. No other migration was applied or repaired.
- Production was not changed.

Keep PR #164 in draft until branch-wide migration parity and the remaining hosted browser flows are verified. Do not mark the unchecked cases complete based on unit, database-fixture or CI coverage alone.

---

## Level 0: Database

- [ ] 0.1 The full branch migration history matches staging and the dry run shows nothing pending. The PR migration itself is recorded, but branch parity is blocked by four local-only and ten remote-only versions listed above.
- [x] 0.2 The four Mastitis tables exist and RLS is enabled on each.
- [x] 0.3 The migration adds defaults and creates new Mastitis objects; it does not execute writes against existing health events or milk-withdrawal rows. Post-apply counts for new Mastitis cases and events are both zero.
- [x] 0.4 Production is unchanged (no production access/write was used in this QA pass).

## Level 0B: Existing Sehat features still work (nothing lost)

- [x] 0B.1 The PR has an **"Existing vs Missing" table**.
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

- [x] 10.1 5,000 animals, 50,000 health events and 10,000 mastitis cases were generated locally in the scale test.
- [x] 10.2 The alerts, quarter summary and report page each take less than about 1 second in the current isolated scale run.
- [ ] 10.3 The PDF with a large filter doesn't freeze the phone, or shows a clear limit message.

## Level 11: PR ready

- [x] 11.1 Current `origin/main` is an ancestor of the branch; there are no conflicts. Current GitHub `check` and `e2e` are green; focused local DB/UI tests pass.
- [ ] 11.2 `database.types.ts` is regenerated. `docs/DEPLOY.md` and `docs/steps` are updated.
- [x] 11.3 The staging migration audit block is complete.
- [ ] 11.4 `Closes #136` · `Part of #128`, plus the decisions, the size note and screenshots.
- [x] 11.5 "Production unchanged" is stated. **Not merged.**

### Staging migration audit

- Migration versions applied: `20261213150000` (`mastitis_quarter_history`); no other versions applied
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: Muawiya Amir (`@Muawiya-contact`)
- Executed by: Codex agent through the Supabase Dashboard SQL Editor
- Supabase account used: `saimsdairyfarm@gmail.com` (verified in the signed-in dashboard)
- Parity checked by: Codex agent using the SQL Editor and Supabase CLI; CLI account identity was not exposed
- Applied at (UTC): 2026-12-15, before 03:32:06 UTC; the SQL Editor did not expose an exact execution timestamp
- Verification: target version is recorded remotely (141 total). Local has 135 versions; four local-only and ten remote-only versions remain. The post-apply dry run reports `DbPushMissingLocalError` for remote versions absent locally. Schema, RLS, grants and RPCs were verified in the SQL Editor.
- Production changed: No
