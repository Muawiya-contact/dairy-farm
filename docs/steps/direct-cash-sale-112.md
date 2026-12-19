# Direct milk cash sales

Issue #112 calls for individual sales without customer records. The draft UI
uses the existing Milk Entry workspace and a separate report. It retains the
manual amount until reset and reuses a request ID when retrying the same sale.

## Database dependency

The UI expects record_milk_cash_sale, void_milk_cash_sale,
milk_cash_sales_page and milk_cash_sale_summary. Their migration and report,
stock and account integration have not been supplied in this draft. The UI
cannot save or load direct sales until that work is complete. Existing
customer-linked records remain unchanged.

Before marking ready, implement and review the database contract, verify
shift-level stock and account totals, and apply the reviewed migration to
staging only. Run the full database, UI and browser QA plan from the supplied
specification. Production has not been changed.
