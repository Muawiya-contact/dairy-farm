# Mulazim and Super worker QA

Run only on a deploy preview or local/staging database. Never use production
records, real customer data, or a real worker PIN. Each Super worker is the
same `staff` record as a Mulazim; no second person record is allowed.

| ID | Level | Case and steps | Expected result | Automated coverage |
| --- | --- | --- | --- | --- |
| SW-01 | 1 | Create a worker with a valid `03xxxxxxxxx` phone, choose them in **Settings → Team · Super workers**, add a temporary 4-digit PIN, and save once. | One ⭐ Super worker appears; the worker card/profile gain the badge; no duplicate staff row exists. | `super-workers.test.ts` + staging smoke |
| SW-02 | 2 | Try a worker with no phone, 10 digits, letters, landline, or a second worker sharing an existing Super worker phone. | Ineligible workers are absent from the picker; the helper tells the owner to save a valid phone; direct calls are rejected clearly. | `workers.test.ts`, DB trigger |
| SW-03 | 2 | Enter blank, alphabetic, 3-digit, 5-digit, and weak PIN values. | Save is disabled or rejected; no Auth account or team row is left behind. | Edge validation + manual |
| SW-04 | 3 | Make one worker a Super worker; verify salary, loans, transactions and photo before/after. | The existing worker identity/history is unchanged. | `super-workers.test.ts` |
| SW-05 | 3 | Make two workers share a phone, then enable access for both. | Only the first can be Super worker; the second gets a phone-in-use explanation. | DB unique rule + manual |
| SW-06 | 3 | Create five active Super workers; attempt a sixth; turn one access off and retry. | Sixth is blocked; disabling one frees one seat exactly once. | `assistant-rbac.test.ts` |
| SW-07 | 4 | Log in with phone/PIN, then change PIN. Try old PIN, wrong PIN, and unknown phone. | First login requires PIN change; bad credentials reveal no account details. | Assistant auth tests + manual |
| SW-08 | 4 | As standard Super worker, open Galla, Khata, Reports, Workers, and Settings by URL and call a restricted endpoint directly. | UI and backend deny restricted access; salary/CNIC/team data never appears. | `assistant-rbac.test.ts` + manual |
| SW-09 | 4 | Enable only a custom permission, refresh, and test the matching page/action. | The permission persists and only that action is available. | Manual |
| SW-10 | 5 | Double-click **Super worker banayein**, retry after simulated failure, and use two tabs on the same worker. | One login/one team row only; no duplicate Auth account or half-created record. | DB unique constraints + manual |
| SW-11 | 5 | Retire a Super worker, then attempt another app action; un-retire them. | Retirement disables access and ends sessions; un-retire does not re-enable it automatically; salary history remains. | `super-workers.test.ts` |
| SW-12 | 5 | Change a Super worker phone in Workers, then test old and new login phones. | Login phone follows the worker phone after uniqueness validation; old phone fails. | DB trigger + manual |
| SW-13 | 6 | Load 1,000+ workers and use **All / Super workers / Mulazim** filters. | Counts are correct; no duplicate cards; normal list pagination/limits remain usable. | Manual scale check |
| SW-14 | 7 | At 390px and desktop, open picker, validation text, worker card, profile, and permission controls. | No horizontal overflow; controls are reachable and at least 44px high. | Playwright/mobile suite + manual |
| SW-15 | 7 | Upload valid PNG/JPEG worker/owner photos; try unsupported or oversize files. | Valid photos persist; invalid images stop before write with a clear message. | Worker-photo tests + staging smoke |

## Fixed staging regression — 11 Dec 2026

The staging screenshot selected **Ismail**, whose worker record had no phone.
The previous picker exposed that ineligible record and then showed a generic
error after the backend correctly rejected the login. The fix removes workers
without a valid Pakistan 11-digit mobile from the picker, explains why, and
rechecks the phone in both admin edge functions before creating an Auth user.

## Required release checks

- `browser-use --doctor`
- `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`
- `npm run e2e` on a fresh local database
- Deploy Preview smoke test for SW-01, SW-02, SW-11, SW-14 and SW-15
- Apply any new migration to staging first; production only after the PR is merged and explicitly approved.
