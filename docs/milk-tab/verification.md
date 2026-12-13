# Milk tab verification

Local automated checks are complete. Browser screenshot comparison and live-data flows are marked **FAIL** because this checkout has no configured Supabase project: `.env.example` contains placeholders, the local Supabase stack cannot start in this environment (`newuidmap` permission failure), and using production data is out of scope. `browser-use --doctor` passed; the local page loaded at 1026×732 but remained at “Data khul raha hai…” and never reached an animal profile. No unusable screenshot is included.

| # | Acceptance check | Result | Evidence |
|---|---|---|---|
| 1 | Milk tab Add Milk button, From/To and Date / Session / Litres / Actions | PASS | `tests/ui/animal-milk-tab.test.tsx` renders the controls and empty state. |
| 2 | Newest-first date grouping and daily totals | PASS | `profileMilkGroups` plus same-day total UI assertion in `tests/unit/animal-profile-milk.test.ts` and `tests/ui/animal-milk-tab.test.tsx`. |
| 3 | Edit and Delete; deletion confirmation | PASS | UI test covers cancelled and confirmed delete; edit opens the prefilled form. |
| 4 | Backdated-entry tag | PASS | `isLateAnimalMilkEntry` unit coverage; based on farm-local created date. |
| 5 | Single-entry drawer fields, shift chips and buttons | PASS | `tests/ui/animal-milk-tab.test.tsx` checks focus, date cap, save and add-another behavior. Exact visual comparison is unverified. |
| 6 | Past-date accepted and future date blocked in client/server | PASS | Client date max and server validation; DB test rejects a future date. Past-date seeded browser flow could not run. |
| 7 | Save and Save & add another | PASS | UI test verifies saved payload, cleared litres, retained date and next shift. |
| 8 | Duplicate confirmation updates one record | PASS | UI and DB tests cover the confirmation response and update path. |
| 9 | Multi-day grid, totals and highlighted existing cells | PASS | UI test covers filled cells, yellow existing value, skipped blanks, and requested payload. Visual screenshot comparison is unverified. |
| 10 | One-transaction save, counts, skipped blanks and 31-day limit | PASS | DB test exercises bulk success counts, duplicate confirmation, and rollback on invalid batch; range validation is unit-tested. |
| 11 | Litres validation and dry/inactive/high-volume warnings | PASS | Unit, UI and DB tests cover decimal validation, >50 confirmation, >100 rejection, and 61–100 L database support. Dry/inactive warning is implemented but needs a seeded browser flow. |
| 12 | Shared Doodh, Today’s milk, graph and Events data | FAIL | All surfaces read the existing `animal_milk`/`milk_shifts` records and the same animal query is invalidated after writes, but the required cross-screen data flow could not be exercised in a seeded browser. |
| 13 | Audit, farm isolation, language/RTL and full suite | FAIL | Audit, unauthorized writes, and shared Super-worker create/edit/delete permissions are database-tested. The complete suite passes (177 files / 755 tests); farm-isolation and Urdu/RTL visual behavior still need a configured seeded local browser session. |

## Notes

- The feature reuses `animal_milk` and `milk_shifts`; the migration adds entry metadata and a private audit table, with atomic single/bulk/delete RPCs.
- Shifts already stored as whole-shift totals are not silently converted to per-animal records. The save call returns a clear message asking the user to switch that shift to per-animal mode first.
- Do not apply this migration directly to staging or production from this task. It belongs in the PR and must be applied through the project’s normal release process.
