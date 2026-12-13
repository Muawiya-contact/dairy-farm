# PR #140: existing Inventory behavior vs new requirements

## Pre-implementation audit

This is the baseline audit required before changing the Inventory module. The extension will preserve the existing screen and ledger contracts and add the requested batch, expiry, and alert behavior.

| Area | Existing in `main` | Missing for #140 |
|---|---|---|
| Inventory screen | Overview, Items, Kharidari, and Stock History tabs; four existing KPI cards; search/category/date filters; four overview rows per page; current row actions; item/category dialogs; loading/error/empty states. | Batch & Miyaad tab, lot drawer, usable/expired balances and nearest expiry. Preserve current layout/actions and append only the new controls. |
| Stock ledger | Immutable `inventory_movements`; purchase writes one expense and one positive movement; opening/adjustment/usage/wastage flows have validation, idempotency, month locks, subscription guard and owner/demo access. Existing purchase has optional batch/expiry text. | First-class per-receipt lots, allocations, FEFO split usage, lot-aware adjustments/wastage, historical no-negative checks and audited legacy-stock relabeling. |
| Animal feed | Feed records consume inventory through the existing usage RPC; correction restores the prior quantity with an adjustment and records replacement usage. | Persist and restore the exact source-lot allocations when correcting feed; reject replacements that would consume expired or unavailable lots. |
| Stock state | `inventory_stock_on` reports aggregate stock, item minimum, low/out status, and last movement. | Usable vs expired stock, expiry warning window, soonest lot date, and low-stock decisions based on usable stock. |
| Notifications | Bell currently contains animal reminders and stores read IDs locally. Home has milk and herd warnings plus an inventory summary. | Server-backed, cross-device, episode-based inventory alert acknowledgment; shared alert data for bell/banner/home pill; risk remains until stock/expiry is corrected. |
| Inventory report | Date/category/item/staff filters, summary, usage and movement sections, paging, CSV/Excel/PDF/print exports. | Batch and expiry filters plus a new lot section that agrees with on-screen rows and totals in each export. |
| Access and settings | Existing owner/demo inventory RPC checks and assistant permissions; normal subscription and month-close protections. | Owner-only 1–180 day expiry-warning setting and explicit permission gates for batch/alert reads and writes. |

## Design decisions

- Keep the movement ledger authoritative and immutable; derive lot balances from immutable receipts, allocations and audited reclassification records rather than storing a mutable stock total.
- Allocate one usage across multiple lots in FEFO order: earliest unexpired date, then undated lots, then oldest receipt; legacy stock is last. Explicit lot selection is supported only when the selected lots cover the amount and are eligible on the movement date.
- Treat expiry dates as usable through the end of the entered date in Asia/Karachi. After that date, a lot is unavailable for use and can leave stock only through a reasoned wastage action.
- Convert existing receipts into traceable lots during migration; any quantity without reliable batch metadata stays visibly marked as Purana until an owner assigns batch details through an audited, once-only operation. No stock or financial total changes during relabeling.
- Keep purchase expense creation exactly once. Usage, lot allocation, adjustment, waste, feed correction and relabeling do not create money entries.
- Include only the requested batch/expiry/alert additions; issue #141 physical stock count is out of scope.

## Staging and production boundary

The staging migration history is currently ahead of and divergent from the checked-out repository migration files. Per the repository's migration safety rules, this PR will not push or repair migration history until the remote-only versions are reconciled. No production project or data will be touched. This is an environment blocker for staging end-to-end migration QA, not a reason to silently apply other migrations.
