# Progress: Phase 1a foundation

## Checklist

- [x] 1. Scaffold: Next.js 16 (App Router, TypeScript strict, Tailwind 4, ESLint), npm, folder structure
- [x] 2. Env handling: `.env.example`, `src/lib/env.ts` (Zod, validated at server start), `.gitignore`
- [x] 3. Neon and Drizzle: project `zmmc-app` (`floral-cake-58827842`), AWS Frankfurt, branch `main`. Migration applied, seed run: both trial farms, network settings, Harry and Maciej (`zmmc_admin`), Jack (`zmmc_ops`), farm owners info@berkshirebroilers.co.uk (Berkshire Broilers) and info+surrey@berkshirebroilers.co.uk (Hampton Estate, temporary)
- [x] 4. Health route `/api/health`: `{"ok":true,"db":"ok","storage":"ok"}` against Neon
- [x] Neon object storage: private bucket `uploads` on branch `main`, credentials from `neon deploy`. Tested: upload, download, presigned link (200), anonymous read refused (403)
- [x] 5. Resend and React Email: send wrapper, `MagicLink`, `TicketCreated`, `TicketReply`, `TestEmail`. `zmmc.co.uk` verified in Resend (eu-west-1). Real test email sent to Harry through the app wrapper: Resend status `delivered`. `npm run email:test -- <address>` repeats it
- [x] 6. Auth: magic link, invite only (unknown emails see the same screen, no email sent), role and `farmId` in the session, route protection by group. Needs a real database and Resend key for an end to end check
- [x] 7. Data access layer with farm scoping and audit logging. Vitest proves a farm user cannot read another farm's data (runs against an in-memory Postgres with the real migration)
- [x] 8. App shell: branded header, mobile bottom navigation, sign out, dashboard and admin pages showing user, role and farm
- [~] 9. Deploy: `docs/deploy.md` and `docs/cloudflare.md` written. Neon `staging` and `dev` branches created from `main` (no expiry). **Staging live and verified (06/12/2026)**: `https://staging.zmmc.co.uk/api/health` returns `{"ok":true,"env":"staging","db":"ok","storage":"ok"}` through Cloudflare (Proxied, Full (strict), Always Use HTTPS), and Harry signed in by magic link and landed in admin. Hostinger deploys the `staging` branch on push, using the Neon `staging` branch and its own Resend key ("zmmc-staging v2 (Hostinger)"). **Production live (16/12/2026)**: `https://app.zmmc.co.uk` on Hostinger (server 141.136.34.211), deploys `main` on push, Neon `main`, Resend key "zmmc-production v3 (Hostinger)". The booking site `book.thezeromilesmeatcompany.co.uk` is a parked domain on the same app. A Hostinger cron job calls `/api/cron/discovery` every 15 minutes. Harry signed in on production. **Still open**: farm user sign-in check on production
- [x] 10. README

Tests: 61 Vitest tests (every section 6 rule, scoping, constraints, env), 6 Playwright checks (login page, signed out redirects, validation, on mobile and desktop).

## Waiting on Harry

1. **Chrome "Dangerous site" warning on app.zmmc.co.uk** (16/12/2026): reported to Google Safe Browsing as a false positive, and zmmc.co.uk verified in Google Search Console (keep the `google-site-verification` TXT record in Cloudflare). Check Search Console > Security issues if the warning is still there after a few days.
2. **Hampton Estate's own email**: it uses info+surrey@berkshirebroilers.co.uk for now. Change it when Hampton has an address.

## Decisions needed from Harry

- Standard costs per bird for the P&L budget: enter them in admin > Settings (none are set yet, so budgets show £0).
- ZMMC's details for statements: enter them in admin > Settings > ZMMC details (company name, address, company number, VAT number, bank details) on staging and, later, production.
- Maciej still to confirm the unfit reasons list (see Slaughter day).
- Library files: upload the operations manual, HACCP documents and rearing policy in admin > Library (placeholders until then).
- Discovery Days (see the Discovery Days entry below):
  - Read the new email copy not in the handoff (`discovery-day-emails.pdf` from the PR conversation shows every email): the 14, 7 and 1 day reminders, "you've left the waiting list" and "the waiting list has closed".
  - Still from the handoff: parking and arrival notes for Hampton Estate (enter them in admin > Discovery Days > Dates) and a final read of the page copy.
- Farm supplies (see "Planned: farm supplies" below). Needed before building:
  - Who supplies and fulfils each item (feed, chicks, hemp bedding, each consumable): does ZMMC take the order and pass it on, or does the order go straight to the supplier? Who is emailed?
  - Prices and payment: does the farm see prices in the app? Does ZMMC invoice the farm, or does the supplier?
  - Feed bags: are they 20 kg (50 bags = 1,000 kg a pallet)? One feed type, or several (starter, grower, finisher)?
  - Feed re-order point: re-order when days left reaches the 14 day lead time plus how many days of buffer?
  - Order units and pack sizes for hemp bedding (bales?) and each consumable (labels and stickers per roll, boxes per bundle, bags per box).
  - Can farm staff place orders, or only the owner? Should ZMMC approve an order before it goes to the supplier?
  - Extra chicks: added to an existing delivery, or a delivery of their own on a chosen date? Any minimum or maximum?

## Decided

- **Security** (16/12/2026, after a review of database access): production runs as the restricted `zmmc_app` database login (see `docs/deploy.md` section 6), and sign in links (3 per address, 10 per visitor, per 15 minutes), bookings (5 per address, 20 per visitor, per hour) and manage page actions (30 per visitor per 15 minutes) are rate limited. Turnstile is on for the booking site (widget "ZMMC Discovery Days" on book.thezeromilesmeatcompany.co.uk, managed mode, keys in Hostinger) and `app.zmmc.co.uk` is Proxied through Cloudflare (both 16/12/2026). Also done (16/12/2026): manage links are signed with `AUTH_SECRET` rather than stored, so the database holds nothing that opens a booking; `/api/health` no longer shows the version; every Discovery Day admin function checks the user is ZMMC staff itself. Nothing is left open from the review.

- **Releases** (16/12/2026): changes go straight to production. Pull requests go into `main`; `staging` is for larger changes Harry wants to try first.

- **Sign in links** (16/12/2026): the email links to `/login/confirm`, a page with a Sign in button, not straight to the Auth.js callback. The token is used only when the button is pressed (`/api/sign-in`, which checks the request came from our own page), so email scanners cannot use it up, and the emailed address shows no token or email address.

- **Branding**: the brand README (1 September 2026) is the reference: deep teal #0F1818, gold #C9A961, cream #F5ECD5, Cormorant Garamond and Inter. The app already uses these. Logo files are in `main` under `public/brand/brand_assets (logos - colours)/`. The app uses web-sized copies in `public/brand/`: the lockup on the sign-in page, the roundel in the header and emails (registered ® versions), and the roundel without ® for the tab and home-screen icons (too small to read the ®). The word mark text carries ®.

- **Neon region**: Frankfurt (`aws-eu-central-1`). London has no object storage.

- **Fees**: 6% Management Service Fee (MSF) and 1% Marketing Levy. Both trial farms are on the `msf` model. Rates are stored per farm in basis points (`msf_rate_bps` 600, `marketing_levy_bps` 100), defaulting to these, editable by `zmmc_admin` only.
- **ZMMC altering farm data**: `zmmc_ops` and `zmmc_admin` can enter and correct any farm's records and manage its seasons. Closed seasons stay read-only for everyone. Each ZMMC access is written to `audit_log`.
- **Decisions of 07/12/2026 (Harry)**:
  - Fee base: the 6% MSF and 1% Marketing Levy apply to total revenue, which the app takes as every invoice dated in the month. Chicken is zero-rated, so there is no VAT in it.
  - Farm status values: onboarding, active, paused, archived ("left" renamed to "archived", migration `0007`).
  - `zmmc_ops` see money (prices, invoices, fees, the sales pipeline) like `zmmc_admin`. Fee settings, farm status and network settings stay `zmmc_admin` only.
  - Farm owners can invite another owner for their own farm (as built).
  - The mortality alert threshold stays `zmmc_admin` only.
  - Advice requests are support tickets: nothing separate to build.
  - A set fee farm pays by agreement instead of both the MSF and the Marketing Levy. Its statement shows revenue and "By agreement"; the amount is not held in the app.
- **Mortality alert threshold**: 7%, one value for the whole network, stored in `network_settings.mortality_alert_bps` (700). Created by the seed.

- **File uploads**: Neon object storage, one private bucket, `uploads`. Client in `src/lib/storage.ts`; no upload screens yet. Keys start with `farms/<farmId>/`. Files stay private and are served through the app with permission checks, never by public link.

## Notes

- Hostinger needs the four `AWS_*` storage variables from `neon env pull` for each branch. If a machine already has `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` set for something else, those win over `.env.local`: unset them before `npm run dev`.

- Database driver: node-postgres with a pool by default (Neon's recommendation for a long-running Node server such as Hostinger). `DATABASE_DRIVER=http` switches to Neon's HTTPS driver, used to test from the cloud sandbox, which blocks Postgres TCP. The node-postgres path is unit tested but first runs against Neon on Hostinger: confirm with `/api/health` after deploying.

- Next.js 16 renames middleware to `proxy` (`src/proxy.ts`). It only checks for a session cookie; layouts and the data layer do the real checks against the database.
- The database client is created on first use, so `npm run build` works without credentials.
- Mortality corrections: a new row with `supersedes_id`, the old row marked `is_current = false`. A database check requires `corrected_by`, `corrected_at` and `correction_reason` on every correction.
- Two factor for admins and owners: TODO markers in `src/db/schema/auth.ts` and `src/types/next-auth.d.ts` (Phase 1b).

## Phase 1a features

- [x] **Seasons and batches** (Vitest: 103 tests in total; browser walkthrough on the Neon `dev` branch: 19 of 19 checks)
  - Season: one per year per farm, one current at a time. The owner (or ZMMC) creates, makes current and closes. Closed is read-only for good.
  - Brood: one chick delivery. Defaults: 660 chicks unless the farmer changes it, every two weeks, 14 days brooding. Codes `2027-01`, `2027-02` ...
  - Split: after brooding, the brood becomes batches. The form offers an even share of the birds still alive, and refuses more than that. Done once.
  - Batch numbers: `0127`, `0227`, `0327` ...: the slaughter number in the season, then the two-digit year. Numbered at the split, youngest slaughter age first.
  - Grow-out: the first batch of a brood is slaughtered at 9 weeks and the second at 10 by default; either can be set to 9, 10, 11 or 12 weeks, at the split or later on the batch page. The target slaughter week is arrival plus those weeks.
  - Batch: stage (on pasture, processed, closed), slaughter age, notes. The slaughter date is the farm's slaughter day in the target week.
  - Slaughter day: a farm setting (Tuesday by default), changed by the owner or ZMMC.
  - Mortality: stored against the brood while brooding and against a batch after the split.
  - Staff can record deliveries, split and update batches in the current season. They cannot create seasons or change settings.
  - ZMMC screens for farm data come with the admin farm directory.
- [x] **Daily mortality entry** (Vitest: 120 tests in total; browser walkthrough: 30 of 30 checks)
  - Record deaths on the brood page while brooding, then on each batch's page once it is on pasture: date (today by default), number, cause (unknown, predator, heat, culled, other), optional notes.
  - Refused: future dates, dates outside brooding (or before the split for a batch), and more birds than are alive.
  - Brooding deaths are shared evenly across the brood's batches (an odd one goes to the first batch). A batch's mortality is its share plus its own deaths, against its birds at the split plus that share.
  - Warning on the brood, batch and dashboard cards at the network alert level (7%).
  - Corrections: a new version with a reason. The original stays in the record, marked as replaced. Allowed while the season is open, also after a split for brooding entries.
- [x] **Season planner** (`/seasons/<id>/plan`; Vitest: 133 tests in total; browser walkthrough: 37 of 37 checks)
  - Set the birds aimed for at slaughter (default 10,000), mortality aim (7%), chicks per delivery (660), first delivery date, slaughter ages (9 and 10 weeks) and, optionally, the week slaughter must finish by.
  - Works out, as you type: deliveries needed, slaughter weeks (one batch a week), birds per week, expected birds, chicks to order, first and last slaughter week, last delivery, and the full delivery and slaughter schedule.
  - With a finish week: whether it fits and, if not, the chicks per delivery or the mortality needed to reach the target in time.
  - Comparison at 3, 5, 7, 10 and 15% mortality.
  - So far: deliveries recorded, chicks delivered, actual mortality against the aim, and birds the season is on course for.
  - The owner or ZMMC saves the plan; staff can try numbers. Migration `0003_season_plan` (applied to Neon `dev` and `staging`).
  - Example (2027, first delivery 25/01): at 7%, 17 deliveries, last slaughter w/c 15/11. Finishing by early November allows 16, which needs 673 chicks per delivery or mortality of 5.3% or less.
- [x] **Support tickets** (Vitest: 152 tests in total; browser walkthrough: 20 of 20 ticket checks)
  - Farm > Support: raise a ticket (what it is about, how urgent, title, description), follow the replies, reply, and mark it resolved. Replying to a closed ticket reopens it.
  - Admin > Tickets: the queue across all farms, urgent first, then most recent activity. Filter by status, farm and assignee. The farm directory shows each farm's open tickets.
  - On a ticket, ZMMC sets the status (open, in progress, waiting on farm, closed) and who has it. Replying to an open ticket marks it in progress and, if nobody has it, assigns it to whoever replied. A farm reply to a ticket waiting on the farm moves it back to ZMMC.
  - Emails: a new ticket goes to ZMMC ops (admins as well when urgent, or admins only if there is no ops user). A ZMMC reply emails whoever raised it; a farm reply emails the assignee, or ops if nobody has it. Nobody is emailed about their own message.
  - A farm only ever sees its own tickets (another farm's ticket is a 404). ZMMC opening a ticket is written to `audit_log`.
- [x] **Admin farm directory** (Vitest: 142 tests in total; browser walkthrough: 22 of 22 admin checks, and the 37 farm checks still pass)
  - Admin > Farms: every farm with its owner, status and whether its details are complete. Each farm's page shows details, people and status.
  - **View as farmer portal**: ZMMC staff (admin and ops) open a farm's portal and see what the farmer sees. A gold banner names the farm and has "Back to admin". Changes are saved under the ZMMC person's name, and each view is written to `audit_log` (`farm.view_as`, plus every read and write as usual).
  - **Add a farm** (zmmc_admin): farm name, owner's email (required), owner's name and territory (optional), and an optional invitation email. The farm starts as Onboarding and the owner's email becomes its contact email.
  - **Add a person** to a farm (zmmc_admin): owner or staff, with an optional invitation email.
  - **Status** (zmmc_admin): onboarding, active, paused, left.
  - **First sign in**: everyone gives their name. The owner must also fill in the farm's contact name, phone, contact email, address, town and postcode (UK postcode checked) before using the portal. Owners can edit these later in Settings; ZMMC can edit them from the farm page.
- [x] **Packaging day** (Vitest: 168 tests in total; browser walkthrough: 24 of 24 checks). Migration `0004_packaging_day`.
  - **Price list** (owner): whole chicken packed and loose, plus extras (necks, feet...), each in £/kg. **Customers** (owner) with their Xero contact name, address and, if different, their own prices.
  - **Invoice settings** (owner): number prefix and next number, Xero sales account code, payment terms.
  - **Orders** are taken ahead for a packaging day: birds packed, birds loose, and ticked extras (optional rough kg). Staff can add orders; they never see prices.
  - **Weighing**: on each order, pick packed, loose or an extra and type each weight; running count, total and average against what was ordered. Weights are kept on the phone until the server confirms them, so no signal loses nothing (sent to `/api/packaging/weights`, ids made on the phone so a resend is stored once). A slipped decimal (outside 0.5 to 8 kg a bird) is refused.
  - Weights are food safety records: a wrong one is removed with a reason and kept in the record, never deleted.
  - **Day figures**: birds, total kg, average, range, per product.
  - **Invoices** (owner): one button invoices every packed order: kg times £/kg (customer price first, then the farm's), one line per product, zero-rated. A draft can be undone until it is exported.
  - **Xero**: one CSV per day in Xero's sales invoice import format (`docs/xero-csv.md`). **Delivery note** per order, printable, no prices.
- [x] **Slaughter day and cold chain** (Vitest: 180 tests in total; browser walkthrough: 21 of 21 checks). Migration `0005_slaughter_day`.
  - **Birds**: a big Bird button, one tap per bird, timed. **Unfit bird** asks for a reason from a set list (bruising, skin damage, abscess or infection, ascites, broken bone, overscald, dead before slaughter, other) plus a note (required for Other). Running count, fit and unfit by reason, first and last bird times and how long it took.
  - A bird tapped in error is removed with a reason; a bird can be changed between fit and unfit. Both keep the original in the record.
  - **Into the fridge**: birds logged as they go in, by time, against the fit birds.
  - **Fridge temperatures**: a reading every 60 minutes until it is at 4 °C or below (the screen shows when the next is due, red once overdue), then monitored. A reading above 4 °C after that is flagged red and emails the farm owner and ZMMC ops (admins if there is no ops user).
  - Works with no signal, like weighing: kept on the phone until the server confirms (`/api/slaughter/records`).
  - **Finish slaughter** stops new birds (can be reopened) and can mark the batch processed. Fridge readings carry on.
  - **Packaging day** links to its slaughter day (taking its batch) and shows slaughtered, unfit and fit birds against birds weighed.
  - To confirm with Maciej: the list of unfit reasons.
- [x] **Set customer orders** (Vitest: 188 tests in total; browser walkthrough: 15 of 15 checks). Migration `0006_standing_orders`.
  - Per customer, set ahead of the slaughter day: **every week**, **every two weeks** (fortnightly, from the first week) or **one-off**. Birds packed, birds loose, extras, reference and notes, a first week and an optional last week.
  - A plan is due in a week (Monday to Sunday). When a packaging day is added, the plans due that week become orders on it, once a week however many packaging days there are. A plan set after the day was added can be pulled in with one button.
  - **Birds on order, coming weeks** (Customer orders page, and the next two weeks on the Slaughter page): packed and loose per week, from orders already on packaging days plus plans still to come. Only the season's slaughter weeks are shown: from the saved season plan, plus any batch, slaughter day or packaging day already set up. With no saved plan, it asks for one.
  - Changing a plan affects weeks not yet made. To skip one week, cancel that week's order; that week stays cancelled. **Stop** ends a plan (it can be started again).
  - Staff can set orders (no prices). The customer page shows each customer's set orders.
- [x] **Admin dashboard** (Vitest: 193 tests in total; browser walkthrough: 11 of 11 checks). No migration.
  - Admin now opens on **Network** (`/admin`); the farm list has moved to Admin > Farms (`/admin/farms`). ZMMC admin and ops only.
  - Figures: farms, chicks delivered and alive now, season mortality against the alert level, open tickets.
  - **Planned slaughters**, the next 8 slaughter weeks across all farms (each farm's current season). For each farm: slaughter day, birds expected, birds ordered (packed, loose, customers) and **birds still to sell**, red with "over" when more is ordered than expected. Expected birds come from batches on pasture (chicks placed less deaths) where there are any, then broods not yet split (alive, split across the grow-out weeks), then the season plan. Week totals show birds to sell and birds over separately, so one farm's over-order does not hide another farm's unsold birds.
  - **Mortality by farm**, season to date: chicks, deaths, mortality (red at the alert level), deaths in the last 7 days, birds alive, broods brooding and batches on pasture.
  - Every farm read for the dashboard is written to `audit_log`.
- [x] **Franchise fee statements** (Vitest: 204 tests in total; browser walkthrough: 22 of 22 checks, with the sales pipeline). Migration `0007_fees_pipeline`.
  - Farm: **Fees** (`/fees`, from Packing and the dashboard), owner and ZMMC only. The year's revenue, MSF, levy and fees in total; each month's revenue and fees (from the first month with an invoice), each month opening its invoices. Packed orders not yet invoiced are flagged: they count once invoiced. Earlier years can be chosen.
  - Fees on each month's revenue, each rounded to the penny on the month total.
  - Admin: **Franchise fees** on the Network dashboard: per farm, this month so far, last month and the year to date, with network totals. Each farm opens its statement (`/admin/fees/<farm>`), also linked from the farm's admin page. Reads audited per farm.
- [x] **Fee rates can be changed** (Vitest: 209 tests in total; browser walkthrough: 11 checks, 10 passed plus 1 confirmed by screenshot). Migration `0008_fee_rates`.
  - Admin > a farm's franchise fees > **Fee rates**: the starting rates and each dated change, with who set it and a note. `zmmc_admin` changes them (Management Service Fee %, Marketing Levy %, or a set fee by agreement) from the start of a chosen month; ops see them.
  - Each month uses the rates in force that month, so past months keep theirs. A second change for the same month replaces the first. The farm's own rates stay as the starting rates.
  - MSF and levy are kept as separate amounts throughout. A month's page shows the **ZMMC invoice for the month**: an MSF line and a levy line, each with its rate and the revenue, then one total.
- [x] **Monthly fee statements** (Vitest: 226 tests in total; browser walkthrough: 33 of 33 checks). Migrations `0009_fee_statements`, `0010_statement_vat_email_zmmc_details`.
  - When a calendar month ends, a statement is made for each farm on Management Service Fee: revenue (every invoice dated in the month), the MSF and the Marketing Levy as separate lines at that month's rates, and the total owed. Numbered FS00001 onwards. Set fee months and months with no invoices get none.
  - Dated the 1st of the next month, due 30 days later. The app has no background jobs, so a statement is made the first time anyone opens fees, the dashboard or the admin after the month ends. If that is more than a week into the month, it is dated that day, so the farm still gets 30 days.
  - Figures are frozen when made: later rate changes or invoices do not alter it. An invoice dated in the month after the statement was made is flagged ("invoices changed since"). A `zmmc_admin` can reissue an unpaid statement with a reason: a new number at the month's figures now, dated today, due in 30 days. The old one is kept, marked replaced.
  - VAT (Harry, 07/12/2026): charged at 20% on the MSF and levy together, rounded to the penny, shown as its own line; the total owed includes it. Each statement keeps the VAT rate it was made at (the rate is `FEE_VAT_BPS` in `src/lib/fees.ts`). The monthly fee views show fees before VAT, and VAT on the month's ZMMC invoice.
  - ZMMC details (Harry, 07/12/2026): admin > Fees > **ZMMC details**: company name, address, company number, VAT number, email, phone, bank account name, sort code and account number, shown on every statement and email. `zmmc_admin` edits; ops see them. Until the VAT number is set the statement is not labelled a VAT invoice, and the admin Fees page says what is missing.
  - Emailed (Harry, 07/12/2026): each new statement is emailed to the farm's active owners (or the farm's contact email if it has no owner) with the lines, total, due date, bank details and a link to the printable copy. Sent after the next page load in the portal or admin, each statement once; a failed send is tried again on a later page load. Admin Fees shows when each was emailed. A reissued statement is emailed as a new one.
  - Status: Due, Overdue (past the due date, in red) or Paid. ZMMC (admin and ops) record the payment date, or clear one recorded by mistake.
  - Farm: Sales > Fees lists the statements with what is owed and overdue; each opens a printable statement (`/fee-statement/<id>`, print or save as PDF) with the farm's address, the two lines, the terms and the month's invoices. The dashboard fees card shows what is owed. Owner and ZMMC only.
  - Admin: **Fees** in the admin menu (`/admin/fees`): unpaid statements across the network (or all), with mark paid and reissue. The network dashboard has an "Owed on statements" column; each farm's fees page lists its statements.
- [x] **Farm P&L** (Harry, 07/12/2026; Vitest: 233 tests in total; browser walkthrough: 17 of 17 checks). Migration `0011_farm_pnl`.
  - Sales > **P&L** (`/pnl`), owner and ZMMC only, by season (the active one by default; earlier seasons can be chosen) and by month.
  - Revenue: the season's invoices. Costs: entered by the farm, excluding VAT, under chicks, feed, bedding, vet and medicine, packaging, processing, labour and delivery, with date, supplier and a note. Costs can be changed or removed (kept on record, marked removed) until the season is closed. ZMMC fees: MSF and levy before VAT (VAT is reclaimed).
  - Budget: ZMMC's standard cost per bird for each category, times chicks placed (chicks, feed, bedding, vet; from brood arrivals) or birds slaughtered (packaging, processing, labour, delivery; current slaughter records). Shown as actual against budget, by category and month, with profit at actual and at budget costs.
  - Per bird: revenue, cost and profit over birds slaughtered.
  - Admin: each farm's P&L at `/admin/pnl/<farm>`, linked from the farm page (read only; costs are entered in the farm's portal).
- [x] **Admin settings** (`/admin/settings`, in the admin menu): the mortality alert threshold, the standard costs per bird, and ZMMC's details for statements (moved from Fees). `zmmc_admin` edits; ops see them.
- [x] **Navigation** (Harry, 07/12/2026): the farm menu is Dashboard, Seasons, **Processing** (tabs: Slaughter, Packing), **Sales** (tabs: Customer orders, Customers, Prices and invoicing, Pipeline, Fees), Support, Settings. Staff see Sales with customer orders only. Addresses are unchanged.
- [x] **Sales pipeline** (`/sales/pipeline`, from Packing, Customers and the dashboard; owner and ZMMC only).
  - A prospective customer: name or business, contact name, phone, email, address, where they came from, stage (new lead, contacted, interested, won, lost) and a next step with a date.
  - Notes: dated, with who wrote them, newest first. Kept, not edited.
  - The list puts next steps due today or earlier first (red when overdue), then each open stage; won and lost folded away. The farm dashboard shows open contacts and steps due.
  - **Move to customers** makes a customer with the name, contact details and address, marks the contact won and links the two. The pipeline record and notes are kept. A name already used by a customer is refused.
- [x] **Library** (Harry, 07/12/2026: build it now, with placeholders for the files; Vitest: 8 tests; browser walkthrough: 27 of 27 checks)
  - Farms: Support > Library (`/library`), for owners and staff. Documents grouped by category (Operations manual, HACCP, Rearing policy, Other), each with an optional description and a file to open or download. A document without a file shows "File to follow".
  - ZMMC (admin and ops): admin > Library (`/admin/library`). Add a document (title, category, description, optional file), edit it, upload or replace its file, remove it (hidden from farms, kept, can be put back). Every change is in `audit_log`.
  - Files: PDF, Word, Excel, PowerPoint, JPEG or PNG, up to 20 MB, stored in the private `uploads` bucket under `library/<document id>/`. Served only through `/api/library/<id>/file` to signed-in users. A replaced file stays in storage, its key kept in the audit log.
  - Placeholders: migration `0012_library_files` adds the file columns and one placeholder per category (Operations manual, HACCP, Rearing policy), created under the first ZMMC admin. Upload the real files in admin > Library.
- [x] **Discovery Days** (from the handoff in `handoff/discovery-days/`; Vitest: 290 tests in total; browser walkthroughs: public 17 of 17, admin 21 of 21). Migration `0013_discovery_days` (tables and the five 2027 Saturdays).
  - Public booking page on its own host, `book.thezeromilesmeatcompany.co.uk` (staging: `/book`), as in the prototype: dates with places left, a three step form, the checklist, consent. One place per farmer (email) at a time. Full dates take a waiting list place for up to two dates.
  - Rules (Harry): bookings for each Saturday close at the end of the Wednesday before (16/12/2026); anyone still waiting for that date then comes off its list and is emailed, staying on the list for any later date they chose (16/12/2026). A freed place is offered to the first farmer on that date's waiting list for 48 hours, or 12 hours within 7 days of the date; unanswered offers pass to the next farmer. Reminders 14, 7 and 1 days before.
  - Private manage link for farmers: change date, cancel, accept or decline an offer, leave the waiting list.
  - Emails from `discoverydays@thezeromilesmeatcompany.co.uk`, replies to `info@`: confirmation with a calendar invite, waiting list, offer, prospectus (links to the same download as the website's Resend template), move, cancel, reminders.
  - Timer: `/api/cron/discovery` with `CRON_SECRET`, every 15 minutes from cron-job.org. The booking, manage and admin pages also run it, so nothing is missed while the timer is down.
  - Privacy notice (Harry, 16/12/2026): the website's `privacy.html`, linked under the consent tick, in the page footer and in every email footer.
  - NDA discloser (Harry, 16/12/2026): Harry Hatfield, harry@thezeromilesmeatcompany.co.uk, on every row of the NDA CSV.
  - Spam: signed form token with a minimum fill time, a hidden field, and Cloudflare Turnstile once keys are set.
  - Admin > **Discovery Days** (`zmmc_admin` and `zmmc_ops`, Harry 16/12/2026): places per date, bookings with search and filters, CSV download (spec section 11 columns), each booking's details and history, cancel for the farmer. NDA queue with the e-signing CSV (four columns) and "mark as sent". Email the waiting list with a preview. Dates: places, open or closed, venue, what3words, arrival notes, times; add a date. Raising places or reopening offers free places straight away.

## Slaughter Assist (on staging, not yet on the live app)

- [x] **Stage 1: slaughter-man** (Harry, 23/12/2026; Vitest: 334 tests in total; two-iPad walkthrough in Chrome). Migration `0016_slaughter_assist`.
  - Owner sets up iPads and names at `/slaughter/assist`. Staff tap a name, no sign in. Farm CPH in Settings.
  - Stunner check, FCI with mortality and DOA, five cone timers (90 seconds), rejects with class 2 or 3, undo, finish.
  - Works without a signal, and several iPads share one count.
- [x] **Birds that are not a batch** (Harry, 24/12/2026; Vitest: 343 tests in total; browser walkthrough). Migration `0017_other_birds`.
  - "New slaughter" on the batch page: whose birds, the birds, medicines and health, typed from the FCI.
  - Another farm's birds only at an FSA approved site. A ZMMC admin enters the approval number at Admin > Farms > the farm.
- [x] **Stage 2: evisceration and clean room** (Harry, 24/12/2026; Vitest: 357 tests in total; four-iPad walkthrough in Chrome). Migration `0018_evisceration_and_racks`.
  - Evisceration, an iPad each: birds, part and whole rejects, knife change every 5 birds and after any reject.
  - Clean room: birds onto racks (alert at 150), pre-chill room every 30 minutes (15 until 31/12/2026), rack into the chiller, chiller readings, a bird probe if it goes back above 4 °C, close the day.
  - Includes the 4 °C fridge alert from pull request 33.
- [x] **Inspector's report** (Harry, 24/12/2026; Vitest: 365 tests in total; checked on a practice day of 250 birds). No migration.
  - Every bird accounted for, checks, temperatures, problems and corrections, and the full log. Exports as a PDF, with or without the full log.
- [x] **Method statement corrections** (Harry, 31/12/2026; Vitest: 379 tests in total; browser walkthrough). Migration `0020_scald_and_slaughter_knife`.
  - Pre-chill room read every 30 minutes. Scald tank probed at the start and every 30 minutes, 52 to 54 °C.
  - Slaughter-man changes knife every 50 birds or after a contaminated bird. Evisceration stays at 5 and after any reject.
  - Stunner check uses the light and dials, and the back-up is neck dislocation. The FCI asks for Campylobacter and water results; salmonella is asked for another farm's birds only.
- [ ] **Packing records:** pages drawn, waiting for Harry to look at them. Then trace a pack on the report.
- [x] **Van delivery** (Harry, 24/12/2026; Vitest: 374 tests in total; phone walkthrough in Chrome, part of it with no signal). Migration `0019_van_delivery`.
  - Load, stops with directions, hand over with the van's temperature and the customer's name, receipt. Warm birds are held; undelivered orders go back to the farm.
  - Shown on the packing day and the inspector's report. Loads whole orders until packing records give boxes and crates.

## Planned: farm supplies

Not started. Open questions are under "Decisions needed from Harry". One shared ordering model (an order with lines, a status of requested, confirmed, delivered or cancelled, and an earliest delivery date from each item's lead time) covers all four, with a ZMMC queue in Admin > Supply orders and an email to whoever fulfils each item.

- [ ] **Feed ordering and stock** (lead time 2 weeks)
  - Order feed by the pallet (50 bags) or bag. The earliest delivery date offered is 14 days from today.
  - Stock count: the farm enters what is on hand as full pallets plus loose bags (50 bags a pallet, 20 kg a bag to confirm). A delivery marked received adds to stock.
  - Daily use: worked out from the change between stock counts, allowing for deliveries in between. Shown once there are at least 3 days of counts.
  - Days left: stock on hand divided by average daily use over the recent counts. Shown on the feed page and the dashboard.
  - Re-order advice: "Order feed by DD/MM/YYYY", the date days left reaches the lead time plus the buffer. Amber when within a week of it, red once passed, with a button to order.
  - Records: every stock count is kept; a wrong count is corrected with a reason (as for mortality).
- [ ] **Request extra chicks** (lead time 3 months)
  - Request a number of extra chicks for a date at least 3 months ahead, with a note.
  - ZMMC confirms or declines. Once confirmed, it shows on the season plan and the delivery schedule.
- [ ] **Order hemp bedding**
  - Order by the agreed unit, with a delivery date. Lead time to confirm.
- [ ] **Order consumables**
  - Items: swing tag labels, box stickers, meat boxes, blue food grade poly bags. Quantity in each item's pack size.
  - ZMMC can edit the item list, pack sizes and lead times in Admin > Settings, so new items need no code change.
- [ ] **Supply orders, ZMMC side**
  - Admin > Supply orders: every farm's orders, newest first, filter by status, farm and item. Mark confirmed, delivered or cancelled, with a note to the farm.
  - Emails: a new order to whoever fulfils it; a status change to the farm owner. Every change written to `audit_log`.
