# Dairy Farm roadmap

This adapts the supplied `ROADMAP.md` to the current repository. The app
now reads and saves farm records through Supabase. Staging has invented demo records;
production has schema and generic defaults and requires the owner login.
The table below remains a plan for fuller workflows and launch readiness.

| Step | Work | Depends on |
|---|---|---|
| 1. Foundation | Staging database, typed data access, login decision, settings | Schema PR |
| 2. Janwar | Animal records, arrival/age, health, sale/death/other departure, import | 1 |
| 3. Nasl kashi | [Breeding register, due dates, individual calves](steps/step-3-breeding.md) | 2 |
| 4. Customers | [Rates, customer types, opening balances, and opening-date guards](steps/step-4-customers.md) | 1 |
| 5. Doodh | [Daily production and deliveries](steps/step-5-milk.md) | 2, 4 |
| 6. Wusooli / galla | Payments, bills, account transfers | 5 |
| 7. Kharcha | Expenses, salary, other income | 6 |
| 8. Reports / launch | [Dashboard, month close, import preparation, and Final Farm Performance Report](steps/step-8-final-report.md) | Earlier steps |
| 9. Release hardening | [Corrections, scoped reads, manual copy, and annual access](steps/step-9-final-hardening.md) | 1–8 |

The supplied files only describe Step 1 in detail; later step documents,
client sheets, and the claimed larger test suite were not included. See
[Step 1](steps/step-1-foundation.md) and the [build guide](BUILD-GUIDE.md).
For the current status and acceptance criteria of all eight steps, including
the detailed Step 6 plan, see [implementation documentation](DOCUMENTATION.md).

## Environments

Use **two Supabase projects** for this farm: a staging project with invented
records and a separate project reserved for real client data. Keep schema
changes in versioned migrations and apply the same migrations to both projects
at their appropriate release stages. During the demo phase, both the Netlify
main site and Deploy Previews use staging for every screen. The separate
real-data project stays owner restricted until a planned live-data release.

[Step 8 launch work](steps/step-8-launch.md) documents month closing,
CSV/Excel import preparation, checks, and the remaining real-data cutover.
The [Final Farm Performance Report](steps/step-8-final-report.md) documents
the consolidated report sources and their database calculations.
The separate [historical workbook archive](HISTORICAL-IMPORT.md) keeps older
source records view-only without changing live balances.
Settings offers a manual farm-data download and records when the browser
successfully hands off a complete JSON download, so the owner can see when the
last copy was requested. A reminder appears when no copy is recorded or the
last handoff was more than seven days ago. This does not add a backup service
or restore workflow; see [Step 8 launch work](steps/step-8-launch.md) and
[Step 9](steps/step-9-final-hardening.md) for the limitations and release
procedure.

Staging is disposable; production is not. Do not copy real customer, animal,
or financial records into staging. Never put a secret/service-role key in the
browser or repository.
