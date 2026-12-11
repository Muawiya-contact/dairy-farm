## What and why
<!-- Short summary. Link the issue. -->

## Branch sync
- [ ] Branched from the latest `main`
- [ ] Merged latest `origin/main` as the **last step** before ready (commit: <sha>)
- [ ] PR targets `main` (not stacked) and the Netlify Deploy Preview exists: <link>

## Checks
- [ ] `npm run check` green locally
- [ ] GitHub CI check + e2e green
- [ ] Tested on the Deploy Preview: desktop, 360px, 390px

## Database / Edge Functions
- Migrations added: <list or None>
- Edge Functions deployed to staging: <list or None> · Secret names added: <list or None>

### Staging migration audit
- Migration versions applied: <version(s), or None>
- Staging project: dairy-staging (`dlirssfoazlxzyamsltv`)
- Authorized by: <owner name and GitHub identity, or N/A>
- Executed by: <human or named agent, or N/A>
- Supabase account used: <verified account, or N/A>
- Parity checked by: <human or named agent>
- Applied at (UTC): <timestamp, or N/A>
- Verification: <local/remote migration counts, parity, dry-run result>
- Production changed: No

## Deep QA report (docs/QA-STANDARD.md)
| Level | Case | Auto test / Manual steps | Result |
|---|---|---|---|
| 1 | Basic flow | | |
| 2 | Input validation | | |
| 3 | Business rules and money | | |
| 4 | Permissions and security | | |
| 5 | Failure and timing | | |
| 6 | Scale | | |
| 7 | Regression | | |

## Scale results
<!-- Dataset sizes used and measured timings. -->

## Manual QA for the owner
1.

## Screenshots
