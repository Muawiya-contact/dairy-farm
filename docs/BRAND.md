# Farm logo

The milk-churn mark comes from `logo-update.zip`. The visible farm name in the app, print report, customer bills, receipts, and PDF table exports comes from **Settings → Farm ka naam**. Changing that setting does not require replacing image files.

## Where the mark appears

- `src/components/LogoMark.tsx`: sidebar, mobile header, and owner sign-in.
- `src/app/favicon.ico`, `icon.svg`, and `apple-icon.png`: browser tab and phone home-screen icons.
- `src/app/manifest.webmanifest` and `public/brand/icon-*.png`: installed app icons, including a maskable icon.
- `public/brand/icon-192.png`: customer bill, payment receipt, and data-export PDF headers.
- `src/app/reports/page.tsx`: printable monthly report header.

The ZIP's outlined wordmarks contain the fixed text “SDF Dairy Farm”. They are intentionally not used in generated documents or the app because the owner's selected farm name must stay accurate.

## Shared-document developer credit

PDF table exports, customer bills, payment receipts, and the printable monthly
report include a small **Developed by Coding Moves** credit. The credit links to
`https://codingmoves.com/`, the official Coding Moves site. Settings shows only
the small logo and one clickable **Developed by Coding Moves Services** credit,
linking to `https://codingmoves.com/services`. Shared
PDFs additionally show the official domain and `contact@codingmoves.com`, so a
recipient of a shared document has a direct way to enquire. PDFs also show the
clickable phone number `+92 371 0178815` with a phone icon. PDFs use the
official compact **Coding Moves Services** mark and the official domain.
The app uses one SVG mark and PDFs use its small PNG rendition because jsPDF
needs raster image bytes; both come from the same approved brand art. Farm name,
owner details, and record data remain primary.
PDF table exports reserve footer space so the credit cannot cover a row.

When updating the mark, replace the matching icon assets and the SVG paths in `LogoMark.tsx` together. Check a browser tab, an installed shortcut, a printed report, a customer bill, a receipt, and one PDF table export after the change.
