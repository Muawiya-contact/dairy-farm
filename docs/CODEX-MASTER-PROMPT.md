# Master prompt for Codex (paste this into Codex once)

Replace [stack] with your project's stack (for example Laravel + Blade, or whatever you use).

---

# TASK: Build the complete "Breeding & AI" module, PHASE BY PHASE

Stack: [stack]

## Read first
1. Read docs/Breeding-Module-Guide.pdf completely (all sections). It is the single
   source of truth for features, rules, data model and phases. Pay special
   attention to section 5 (status model), section 9 (calculations), section 12
   (phases) and section 14 (mistakes to avoid).
2. Look at the reference screens in docs/breeding-screens/. They define layout,
   colors and flow. All names, numbers and dates in them are SAMPLE data; never
   hard-code them.

## Build order (section 12 of the guide)
Phase A  Dashboard-first foundation        screens: 1-Breeding-Dashboard
Phase 1  Foundation and Settings           screens: 5-Breeding-Settings
Phase 2  New Breeding Entry                screens: 2-New-Breeding-Entry
Phase 3  Dashboard actions + Set Existing  screens: 1-Breeding-Dashboard, 1b-Set-Existing-Status
Phase 4  Action drawers                    screens: 1c-Action-Drawers
Phase 5  Calendar & Alerts                 screens: 3-Calendar-Alerts
Phase 6  Past History                      screens: 4-Past-History, 4b-Add-Past-Record, 4c-Full-History

## How to work (very important)
- Build ONE phase at a time, in the order above. Start with Phase A.
- Never build anything from a later phase. Do not rewrite finished phases unless I
  ask or a bug requires it (then tell me).
- Reuse the existing animals, auth, layout and components; do not duplicate tables.
- Follow the guide's rules exactly: the dashboard opens when "Breeding & AI" is
  clicked; sub-items are New Breeding Entry, Calendar & Alerts, Past History,
  Breeding Settings; status changes only through the status service in one
  transaction; Set Existing Status and Add Past Record never create alerts.
- Match the reference screens for that phase (layout, spacing, colors, pills).
- Every phase includes: loading, empty and error states (with the real reason and
  Retry), validation, audit log, farm isolation, and tests.

## At the end of EVERY phase
1. Run all tests (new and old) and show me the results.
2. Check the acceptance criteria of that phase in the guide, one by one, and tell me
   which pass.
3. Update docs/breeding-progress.md: phases finished, what was built, known issues,
   what is next.
4. Make one git commit: "Breeding Phase <N>: <short description>".
5. Then STOP. Write a short summary (what was built, root causes of any bugs fixed,
   what I should check in the browser) and WAIT. Do not start the next phase until
   I write "continue".

## If something is unclear
Do not guess silently. Choose the simplest option that follows the guide, and list
the assumption in your end-of-phase summary.

Start now with Phase A only.

---

# Short messages to send later

After you checked a phase in the browser and it is fine:

    continue

If something is wrong:

    Fix before continuing: <describe the problem or attach a screenshot and the browser Console error>. Do not start the next phase yet.
