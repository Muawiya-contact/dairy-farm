# #136 QA checklist: Mastitis quarter history and repeat alert

**Where:** run browser checks on localhost against **staging** (`npm run dev`, and `npm run build` + `npx serve out`). Never use production. This checklist distinguishes automated assertions from hosted browser checks; an automated test does not complete a manual browser step.

**Use:** a milking cow (e.g. 104) and a buffalo. The repeat window is 30 days unless a step says otherwise.

Tick a box only when the stated evidence exists. For a failed or blocked browser step, write the step number and attach a screenshot when available.

## Latest verification — 2026-12-13 (PR head `3902f73b`)

The main branch commit `2125457a` is an ancestor of this PR head. The current PR checks are green, but the manual register, correction/void, alert, report/PDF and phone journeys are not verified because the staging migration is not applied and the local browser stack cannot start.

- GitHub checks on head `3902f73b`: `check`, `e2e`, architecture rules and Deploy Preview status pass. The PR is still a draft.
- Local targeted tests: 5 files / 44 tests pass (`mastitis-cases`, `mastitis-register`, repeat warning, health history and animal report suites). The scale test passes with 5,000 animals, 50,000 health events and 10,000 cases: alerts 919 ms, quarter summary 8 ms, report page 777 ms; `EXPLAIN ANALYZE` reports alerts 339 ms, report 680 ms, indexed quarter history 0.185 ms.
- Local lint: 0 errors and 4 warnings (app layout font, settings logo image, and two unused reporting-test parameters). TypeScript, test-mode production build, and `git diff --check` pass. A separate full `npm run check` attempt was terminated before producing a result; the current GitHub `check` is green.
- `browser-use --doctor` passes (1.0.9). Local Supabase is unavailable: `supabase status` fails while setting up the rootless container namespace (`newuidmap: Operation not permitted`). No localhost Playwright/browser journeys ran in this pass. The existing Deploy Preview previously showed the DEMO banner and no page-shell overflow at 360px/390px, but the Mastitis route stayed in loading/error state because its RPC was unavailable; that is not a successful feature-flow check.
- Fresh staging migration inventory via Supabase CLI: 135 local versions and 140 remote versions. Local-only versions are `20261213000001`–`20261213000004` and this PR's `20261213150000`; remote-only versions are `20261212000005`, `20261212000006`, `20261213000000`, `20261213000005`, `20261213100000`, `20261213110000`, `20261213120000`, `20261213130000`, `20261213135000`, and `20261213140000`.
- A read-only staging schema check confirms `20261213150000` is not recorded, the new Mastitis tables/columns are absent, and its referenced baseline tables/functions are present. `db push --dry-run` then failed to connect to the staging Postgres pooler (`DbConnectError: Connection timed out`). The CLI confirmed access to the `dairy-staging` project but did not expose the signed-in Supabase account identity. No migration was applied.
- Production was not changed.

Keep PR #164 in draft until staging migration application and parity are safely verified and the blocked hosted flows can run. Do not mark the manual cases complete based on unit, database-fixture, or CI coverage alone.

---

## Level 0: Database

- [ ] 0.1 The new migration's timestamp is after the latest one on `main`. `migration list` shows it applied on staging, and the dry run shows nothing pending.
- [ ] 0.2 The tables `mastitis_cases` and `mastitis_case_quarters` and the revisions table exist, with RLS on.
- [ ] 0.3 Old health events and milk holds are unchanged after the migration.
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
- [ ] 11.3 The staging migration audit block is complete.
- [ ] 11.4 `Closes #136` · `Part of #128`, plus the decisions, the size note and screenshots.
- [x] 11.5 "Production unchanged" is stated. **Not merged.**
