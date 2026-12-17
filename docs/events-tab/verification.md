# Events tab verification

Automated unit/UI checks are complete. Seeded browser comparison is marked **FAIL** because this checkout has no Supabase credentials or seeded local database (`.env.example` contains placeholders; local Supabase startup is blocked by `newuidmap` permissions). `browser-use --doctor` passed and the local app responded at 1026×732, but stopped at “Data khul raha hai…” before any profile could render. Production data was not used. Visual comparison with the reference therefore remains unverified.

| # | Acceptance check | Result | Evidence |
|---|---|---|---|
| 1 | Profile card has only Edit animal; no Add Event | PASS | `AnimalProfilePhase2` keeps Edit animal; `tests/ui/animal-events-tab.test.tsx` asserts there is no Add Event button. |
| 2 | Four profile cards and weight change line | PASS | Cards use the existing weight, milk, status, and upcoming data; timeline unit test covers chronological weight change. Visual values need seeded data. |
| 3 | Needs attention banner and overdue items | PASS | Shared `buildUpcoming` powers the banner and next-due card; unit test checks overdue ordering and completed-task filtering. |
| 4 | Manage animal row unchanged | PASS | Existing details row remains and the Add Event control was removed as required. |
| 5 | Tabs in required order with Events active | PASS | Tab order remains Events, Weights, Family, Milk, Milk Graph, Health; Events is default. |
| 6 | Upcoming card ordering, day tags/colors and actions | PASS | `buildUpcoming` sorts by due date; UI renders source, date, urgency tag and owning-module link. Unit tests cover overdue sorting and completion rules. |
| 7 | Source chips and date ranges | PASS | UI test checks source filtering; unit test checks date/source filtering. Upcoming ignores the history range by design. |
| 8 | History rows, source tags and daily milk aggregation | PASS | Timeline unit tests cover daily milk aggregation, chronology and weight delta; component renders source/action rows. |
| 9 | Existing Farm events editable; derived rows read-only | PASS | Birth/arrival items have the Edit action; all module-derived timeline items link to their owning module. UI test covers Farm Edit. |
| 10 | Load more, loading, empty and error states | PASS | Component has empty state and 20-row Load more; page loading/error states remain in the existing query wrapper. UI test covers the empty state. |
| 11 | Real module data, no events table, no duplicates | PASS | Timeline composes current animal, milk, weight, health, breeding and care-task query results; no events table was added. Health due rows dedupe to the latest matching vaccine/treatment event; farm birth/calving duplicates are removed. |
| 12 | Urdu/RTL and exact layout/colors/spacing | FAIL | Labels include Roman Urdu and source/urgency colors follow the guide. Urdu-toggle/RTL rendering and screenshot comparison could not be verified without a working seeded app. |
| 13 | Farm isolation and full test suite | FAIL | Existing farm-scoped query/RLS is retained and milk RPCs enforce owner/worker authorization. The complete suite passes (177 files / 755 tests); a multi-farm seeded browser fixture is unavailable, so isolation remains unverified here. |

## Scope and assumptions

- Upcoming breeding dates are read from the existing animal status view; absent modules/data produce no rows.
- Care tasks and health history stay in their existing sources. No event table or event-write UI was added.
- The profile’s common cards and attention banner share the computed timeline data. A test-only/local seeded visual comparison is still required before claiming reference-perfect rendering.
