# Xero invoice import (packaging day)

The packaging day page downloads one CSV per day in Xero's **sales invoice import** format
(`src/lib/packaging.ts`, `xeroInvoiceCsv`). In Xero: Business, Invoices, Import. Invoices arrive as drafts.

- 29 columns in Xero's order, from `*ContactName` to `BrandingTheme`. One row per invoice line.
- `*ContactName`: the customer's "Name in Xero", or their name. Xero matches contacts on this, or creates one.
- `*InvoiceNumber`: the farm's prefix plus the next number (Prices and invoicing). Set the next number one above
  the latest invoice in Xero so numbers never clash.
- `*InvoiceDate`: the packaging date. `*DueDate`: plus the farm's payment terms. Both DD/MM/YYYY.
- `*Quantity`: the weight in kg, three decimals. `*UnitAmount`: the price per kg, two decimals. Xero's line total
  (quantity times unit amount, to the penny) matches the app's.
- `*AccountCode`: the farm's Xero sales account (Xero's standard Sales account is 200).
- `*TaxType`: `Zero Rated Income` (chicken is zero-rated; all franchisees are VAT registered).
- `Currency`: GBP. Address columns come from the customer.
- Cells starting with `= + - @` are prefixed with `'` so a spreadsheet never runs them as formulas.

Downloading marks invoices exported. After that, the invoice can't be undone in the app: change it in Xero.
"Download Xero file again (all)" includes every invoice for the day, already exported or not.

Phase 2 replaces this with the Xero API (one connection per franchisee's Xero organisation).
