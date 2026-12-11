# Assistant access QA

Run these cases on a deploy preview or the local test database only. Never use a real farm or production account.

| ID | Case | Steps | Expected | Coverage |
| --- | --- | --- | --- | --- |
| A-01 | Valid assistant | Enter a 2-80 character name, `03xxxxxxxxx`, and four-digit PIN; save. | One active assistant appears and the count increases once. | Manual staging smoke test |
| A-02 | Phone validation | Try letters, fewer than 11 digits, more than 11 digits, or a number not beginning `03`. | Only digits are accepted; button remains disabled until exactly 11 valid digits. | Manual/UI |
| A-03 | Name/PIN validation | Try blank/one-character/81-character names and a PIN shorter than four digits. | Button remains disabled; server rejects bypassed requests. | Manual/UI + Edge validation |
| A-04 | Five-seat limit | Add five active assistants; attempt a sixth; deactivate one and try again. | Sixth is blocked; deactivation frees one active seat. | Database assistant-RBAC test + manual |
| A-05 | Duplicate phone | Add an existing phone again. | No second assistant or orphan Auth user is created. | Manual staging smoke test |
| A-06 | Assistant login | Log in with phone/PIN. | Session is issued and first login forces PIN change. | Live staging smoke test |
| A-07 | Bad credentials | Use a wrong PIN and unknown phone. | Same generic failure message; PIN field clears. | Manual |
| A-08 | Access toggle | Turn Access band on for a listed assistant, then Access chalu. | Listing updates; blocked account cannot perform farm actions. | Manual |
| A-09 | PIN reset | Reset PIN, log in with temporary PIN, change it. | Old PIN fails; new PIN works; PIN change is required once. | Manual |
| A-10 | Owner photo | Upload JPEG/PNG/WebP smaller than 2 MB; replace it. | Preview stores and shows the new photo; old preview object is removed. | Manual staging smoke test |
| A-11 | Photo validation | Try non-image and a file above 2 MB. | Clear validation error; upload does not start. | Client unit/manual |
| A-12 | Restricted pages | As a standard assistant, open Galla, Khata, Reports, Workers, and Settings URLs. | Friendly permission denial; no financial or team data appears. | Manual/E2E follow-up |
| A-13 | Daily allowed work | As a standard assistant, add/edit an animal, add milk, and update a task. | Permitted daily actions work; delete and finance actions remain blocked. | Database assistant-RBAC test + manual |
| A-14 | Refresh/persistence | Refresh after add/deactivate/photo replacement. | Data refreshes once without duplicate assistants or photo objects. | Manual |

## Current staging smoke result

- A-01: passed on 11 Dec 2026 with one demo assistant.
- A-06: passed; the assistant-login endpoint issued a session and required a PIN change.
- A-02 and A-03: client validation added; focused database assistant-RBAC regression test passed.

## Worker QA

Workers and assistants are deliberately different records: a worker is an employment and salary profile in `staff`; an assistant is an optional login account in `team_members`. Creating one must not silently create the other, because that could grant access or create payroll records without the owner choosing it. A future “link worker to assistant login” flow needs an explicit product decision.

| ID | Case | Expected | Result on 11 Dec 2026 |
| --- | --- | --- | --- |
| W-01 | Required worker fields | Missing name, phone, role, or salary blocks save with a clear correction dialog. | Passed in preview. |
| W-02 | Worker creation and refresh | A valid worker appears once in the Workers list and remains after reload. | Passed with staging-only `PR150 Worker QA`. |
| W-03 | Phone, salary, and date types | Pakistan mobile format, whole non-negative salary, and non-future joining date are required. | Unit and preview validation passed. |
| W-04 | PNG worker portrait | A valid PNG uploads, persists, and renders after refresh. | Passed in preview. |
| W-05 | JPEG worker portrait | A valid JPEG replaces the existing portrait and stores as a JPEG path. | Passed in preview. |
| W-06 | Unsupported worker image | GIF/other unsupported types block save before any staff or storage write. | Passed in preview after the validation fix. |
| W-07 | Owner profile photo | A valid staging PNG saves through the safe staging helper and can be read again by a signed URL. | Passed; visible success confirmation added. |
| W-08 | Mobile layout | At 390 px wide, Workers has no horizontal overflow and the add button remains reachable. | Passed. |

The staging-only worker photo constraint migration `20261211000009` has been applied. Production was not changed.
