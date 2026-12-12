# PR #152 QA: Sehat sections

## Scope

This adds a feature-flagged tab shell around the existing animal health flow.
Ilaj aur milk hold retains its current treatment, vaccine, deworming, hold,
correction, attachment and history behavior. Vaccination displays existing
vaccine events read-only and a placeholder for the future planner. Mastitis is
a placeholder only. This change adds no database tables or migrations.

## Level 1: Basic flow and responsive UI

- **Auto — `tests/ui/animal-health-history.test.tsx`:** enabled flag shows all
  three tabs; active tab/panel relationships are accessible; the flag-off
  layout has no tab bar and continues to show the complete Ilaj panel.
- **Manual — Deploy Preview:** open an animal profile, select each tab, and
  verify the soft icon tile, short description and `Jald aa raha hai` status.
  At 1440px, 390px and 360px, check no page-level horizontal overflow and that
  the tab strip scrolls inside its own area when needed.
- **Manual — Deploy Preview:** use browser Back and Forward after selecting
  tabs; confirm `?id=<animal>&sehat=ilaj|vaccination|mastitis` stays aligned
  with the selected panel. Open each URL directly and reload it.

## Level 2: Input validation

- **Auto — `tests/ui/animal-health-history.test.tsx`:** switch away from an
  unfinished treatment entry and return; its title remains present. The
  existing required/date/range validation remains in the same mounted form.
- **Manual — Deploy Preview:** begin a treatment and toggle the milk hold,
  switch to each placeholder and back, then confirm the title, dates, selected
  kind and hold selection remain. Submit the existing invalid-date cases and
  verify their error/focus behavior is unchanged.

## Level 3: Business rules and records

- **Auto — `tests/ui/animal-health-history.test.tsx`:** Vaccination lists only
  `kind = vaccine`, newest first, and shows saved event date, product and next
  due date. Empty vaccine history shows only its placeholder card.
- **Manual — staging Deploy Preview:** with a synthetic animal that has vaccine
  and non-vaccine history, confirm only vaccine events appear. Follow
  `Nayi vaccine entry → Ilaj aur milk hold`, save a vaccine using the existing
  form, then revisit Vaccination and confirm the saved item appears. Confirm
  existing milk-withdrawal behavior is unchanged.
- **N/A:** no money, litres, balance, database write or export logic is added
  by the tabs.

## Level 4: Permissions and accessibility

- **Auto — `tests/ui/animal-health-history.test.tsx`:** both arrows and Home/End
  select/focus tabs; direct URLs, unknown values, remembered state,
  and flag-off fallback are covered. Placeholder panels contain no forms or
  fake action buttons; only the real vaccine-navigation link appears when
  saved vaccine events exist.
- **Manual — Deploy Preview:** use Tab/Shift+Tab and arrow keys with keyboard
  only. Verify visible focus, selected state, screen-reader tab names, and the
  link's normal click and open-in-new-tab behavior. Test with browser storage
  disabled; the tabs should still work and direct URLs should remain usable.
- **N/A:** no new API, database access, storage object or permission is added.

## Level 5: Failure and timing

- **Auto — `tests/ui/animal-health-history.test.tsx`:** `localStorage` read and
  write exceptions are simulated; tab navigation still works.
- **Manual — Deploy Preview:** reload during a slow connection; verify the
  existing profile loading/error state remains visible and tabs do not render
  stale data for a different animal. Use Back/Forward quickly and confirm the
  active panel follows the URL.
- **N/A:** tab selection makes no network write and cannot duplicate a record.

## Level 6: Scale

- **Auto/code review:** the tab view filters the already-loaded animal health
  events and issues no per-row request. The list is read-only and uses the
  existing animal-scoped health query.
- **Manual:** inspect an animal with a long history and confirm tab changes are
  immediate and do not add requests. Existing history pagination/query limits
  remain outside this tab-only change.

## Level 7: Regression and release evidence

- **Auto:** the full unit suite passed (146 files, 626 tests). After the final
  copy and branch adjustments, focused Sehat and shell tests passed (24/24).
  ESLint passed with `.netlify/**` excluded; the default lint command also
  scans this checkout's ignored Netlify static output and reports generated
  minified JavaScript errors. Next route types and `tsc --noEmit` passed after
  removing one stale ignored route type. The production build passed with a
  local staging-shaped environment and a placeholder public key; no deploy was
  made. E2E and architecture CI are still pending on the updated PR head.
- **Manual — staging Deploy Preview:** re-run the full
  [milk-withdrawal QA matrix](milk-withdrawal-qa.md), with special attention
  to treatment/vaccine/deworming holds, report totals and sale locks.
- **Database:** these tabs add no migration. A read-only migration list shows
  the withdrawal versions in this branch already recorded on staging
  (`20261211000008`, `20261211000010`, `20261211150000`,
  `20261211160000`, `20261211180000`). Staging still has remote-only history,
  including `20261210235959`, `20261211000002–00003`, `20261211000006–00007`,
  `20261211000009`, `20261211000011–00014`, and
  `20261212000001–00003` / `20261212120000–20100`. Full repository/staging
  parity is therefore not confirmed. No migration was applied or repaired in
  this review; do not include unrelated history in this PR.
- **Production:** no database, deploy or data changes were made. With the flag
  unset, upcoming tabs remain disabled; the production environment was not
  edited or independently rechecked for a configured override.

## Preview evidence

Pending the updated `main`-based Deploy Preview build and staging flag
configuration. The open Netlify settings tab is signed out, and this account's
CLI cannot write environment variables. Attach screenshots for enabled tabs,
flag-off single-section layout,
Vaccination with and without existing events, Mastitis, and a 390px phone
viewport after the preview is available.
