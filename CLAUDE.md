# ZMMC Franchisee Platform (app.zmmc.co.uk)

Project brief for Claude Code. Save this file as `CLAUDE.md` in the root of
`harryhatfield/zmmc_franchiseApp` so it loads at the start of every session.

The first section is standing context. The last section, **Current task**,
is the initial build. Replace it when that task is done.

---

## 1. What we are building

The Zero Miles Meat Company (ZMMC) is a UK franchisor. Independent farmers buy an
on-farm poultry processing container and run a pasture-raised chicken business
under the ZMMC brand. This app is their all-in-one dashboard, and ZMMC's admin
panel over the whole network.

- **Franchisee dashboard:** manage seasons (current plus read-only previous
  seasons), batches, daily mortality, slaughter and cold chain records,
  packaging-day weights, customer pricing, Xero invoicing, support tickets,
  advice requests, P&L and a sales pipeline.
- **Franchisor admin panel:** see and drill into any farm, see network-wide
  totals, work the ticket and advice queues, calculate franchise fees.
- **Users at launch:** Berkshire Broilers and Hampton Estate (2027 trial
  farms), plus ZMMC staff. The app is free to franchisees.
- **Hard deadline:** Phase 1a live by **22 January 2027**. The first chicks
  arrive the week of 25 January 2027.

Product owner: Harry Hatfield. Processing and HACCP records are defined by
Maciej Rudz. The ZMMC operations manager runs the ticket and advice queues.

## 2. Fixed stack

Do not swap any of these without asking.

| Layer | Choice |
| --- | --- |
| Runtime | Node.js 22 LTS |
| Framework | Next.js (App Router), TypeScript, strict mode |
| Hosting | Hostinger managed Node.js web app, deployed from GitHub |
| Database | Neon serverless Postgres |
| ORM | Drizzle ORM with drizzle-kit migrations |
| Auth | Auth.js (NextAuth v5), email magic link sent through Resend, sessions in the database |
| Email | Resend, templates built with React Email |
| DNS, SSL, protection | Cloudflare (zone: zmmc.co.uk) |
| Accounting | Xero (CSV export from Phase 1b, API from Phase 2) |
| Styling | Tailwind CSS |
| Validation | Zod on every form and server action |
| Tests | Vitest for logic, Playwright for key flows |
| Package manager | npm (Hostinger auto-detects it) |

## 3. Environments

| Environment | URL | Git branch | Neon branch |
| --- | --- | --- | --- |
| Production | https://app.zmmc.co.uk | `main` | `main` |
| Staging | https://staging.zmmc.co.uk | `staging` | `staging` |
| Local | http://localhost:3000 | any | `dev` |

Work happens on feature branches. Since 16/12/2026 (Harry) changes go straight to production: open pull requests into `main`. `staging` is kept for larger changes Harry wants to try first.
In the growing season, nothing deploys to production Monday to Wednesday:
Tuesday is slaughter day and Wednesday is delivery day.

## 4. Environment variables

Keep `.env.example` in the repo with every key and no values. Never commit
`.env`, `.env.local` or any real secret. Real values go in Hostinger's
environment variable settings for each web app.

```
# App
NEXT_PUBLIC_APP_URL=            # https://app.zmmc.co.uk, staging URL, or http://localhost:3000
APP_ENV=                        # production | staging | development

# Neon
DATABASE_URL=                   # pooled connection string (host contains -pooler), used by the app
DATABASE_URL_UNPOOLED=          # direct connection string, used only by drizzle-kit migrations

# Auth.js
AUTH_SECRET=                    # generate with: npx auth secret
AUTH_URL=                       # same as NEXT_PUBLIC_APP_URL
AUTH_TRUST_HOST=true            # required behind Hostinger and Cloudflare proxies

# Resend
RESEND_API_KEY=
EMAIL_FROM="ZMMC <notifications@zmmc.co.uk>"
EMAIL_REPLY_TO=info@thezeromilesmeatcompany.co.uk

# Seed (first admin accounts, used only by the seed script)
SEED_ADMIN_EMAILS=              # comma separated

# Xero (not used until Phase 2, keep empty)
XERO_CLIENT_ID=
XERO_CLIENT_SECRET=
XERO_REDIRECT_URI=
```

Validate all env vars at startup with Zod in `src/lib/env.ts`. Fail fast with a
clear message if one is missing.

## 5. Third-party setup

Each service has two lists: what you (Claude Code) do in the repo, and what
Harry does in that service's dashboard. When you reach a step that needs Harry,
stop and give him the exact values to enter. Do not guess keys or invent DNS
values.

### 5.1 Neon

**In code**
- `src/db/client.ts`: Drizzle over node-postgres (`pg`) by default, or the `@neondatabase/serverless` HTTPS driver with `DATABASE_DRIVER=http`, using `DATABASE_URL`.
- In production the app connects as the restricted `zmmc_app` login, not the owner. Run `npm run db:app-role` after every migration, and add any table new code deletes from to `DELETABLE` in `src/db/app-role.ts` (see `docs/deploy.md` section 6).
- `drizzle.config.ts`: points at `DATABASE_URL_UNPOOLED`, schema in `src/db/schema/`, migrations in `drizzle/`.
- npm scripts: `db:generate`, `db:migrate`, `db:studio`, `db:seed`.
- Migrations are SQL files committed to the repo. Never use `drizzle-kit push` against staging or production.

**Harry does**
1. Create a Neon project named `zmmc-app`, region **AWS Europe (London)** if offered, otherwise Frankfurt.
2. Rename the default branch `main`. Create branches `staging` and `dev` from it.
3. For each branch, copy the pooled and direct connection strings into the matching environment.
4. Turn on point-in-time restore covering at least 7 days.

### 5.2 Resend

**In code**
- `src/lib/email/send.ts`: one wrapper around the Resend SDK. All email goes through it.
- React Email templates in `src/emails/`: `MagicLink`, `TicketCreated`, `TicketReply`.
- Branded with the ZMMC palette (section 8). Plain, readable, works without images.
- In development, log emails to the console unless `RESEND_API_KEY` is set.

**Harry does**
1. In Resend, add the sending domain `zmmc.co.uk`.
2. Add the DNS records Resend shows (SPF, DKIM, MX for bounces) in Cloudflare, exactly as given, **DNS only (grey cloud)**.
3. Add a DMARC record in Cloudflare if one does not exist: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:info@thezeromilesmeatcompany.co.uk`.
4. Wait for Resend to show the domain as verified, then create an API key with sending access only and add it to each environment.

### 5.3 Auth (Auth.js with Resend magic links)

**In code**
- Auth.js v5 with the Drizzle adapter and the Resend email provider.
- No public sign-up. Only an existing user record can request a login link. Unknown emails get the same "check your inbox" screen and no email.
- Users are invited by a ZMMC admin (any farm) or a franchisee owner (their own farm only).
- Session includes `userId`, `role` and `farmId`.
- Two-factor for admins and owners is Phase 1b. Leave a clear TODO and keep the session shape ready for it.

### 5.4 Cloudflare

**In code**
- Nothing Cloudflare-specific in the app. Read the visitor IP from `CF-Connecting-IP` when present.
- Add `docs/cloudflare.md` listing every DNS record the app depends on, so it can be rebuilt.

**Harry does**
1. Confirm `zmmc.co.uk` is an active zone in Cloudflare.
2. When Hostinger gives the DNS target for each web app (5.5), add records for `app` and `staging` as Hostinger specifies.
3. Leave both records **DNS only (grey cloud)** until Hostinger shows the SSL certificate as active. Then switch to **Proxied** and set SSL/TLS mode to **Full (strict)**.
4. Turn on **Always Use HTTPS**.

### 5.5 Hostinger

Hostinger runs Next.js as a managed Node.js web app on Business and Cloud
plans, building automatically from GitHub. Idle apps can be paused and wake on
the next request, so never rely on in-process timers or cron for anything
important.

**In code**
- `package.json` scripts: `build` = `next build`, `start` = `next start -p ${PORT:-3000}`.
- `"engines": { "node": ">=22 <23" }`.
- Health check route `GET /api/health`: returns `{ ok: true, env, db: "ok", storage: "ok" }` (no version number: it is public) after a trivial database query.
- No background jobs in Phase 1a. Scheduled work (alerts, reminders) comes later through an external scheduler calling a protected route.

**Harry does**
1. In hPanel: **Websites → Add Website → Node.js web app**, connect GitHub, choose `harryhatfield/zmmc_franchiseApp`, branch `main`, framework **Next.js**, Node 22.
2. Attach the domain `app.zmmc.co.uk` and copy the DNS target into Cloudflare (5.4).
3. Add every production environment variable from section 4.
4. Repeat for staging: branch `staging`, domain `staging.zmmc.co.uk`, staging values.
5. Confirm auto-deploy on push is on for both.

### 5.6 Xero (later, do not build yet)

- Phase 1b: export packaging-day invoices as CSV in Xero's sales invoice import format, 29 columns in Xero's order. See `docs/xero-csv.md` (create it when 1b starts).
- Phase 2: Xero API, one OAuth connection per franchisee's own Xero organisation, writing invoices and receiving paid status by webhook. Keep reads from Xero to a minimum, because Xero prices API access by connections and data read.
- Chicken sales are zero-rated for VAT (0%). All franchisees are VAT registered.

## 6. Roles and data separation

| Role | Scope |
| --- | --- |
| `zmmc_admin` | Everything, every farm, user management, fee settings |
| `zmmc_ops` | All farms' data including prices, invoices, fees and pipeline (Harry, 07/12/2026), tickets, advice. No fee settings |
| `farm_owner` | Their own farm only, everything including prices and money |
| `farm_staff` | Their own farm only, current season. Can enter records. No prices, P&L, pipeline or invoices |

Rules that must hold everywhere:
- Every farm-owned table has a `farm_id` column. Every read and write for a
  farm user is scoped to their `farm_id` in the data access layer
  (`src/server/data/`), never only hidden in the UI.
- ZMMC users opening a farm's data write a row to `audit_log`.
- Food safety records (mortality, slaughter, cold chain, weights) are never hard
  deleted. Corrections create a new version with `corrected_by`,
  `corrected_at` and `correction_reason`.
- Every record stores `created_by` and `created_at`.

## 7. Data model

Build only what Phase 1a needs, but name things so later phases fit without
renaming.

**Phase 1a tables**
- `farms`: name, territory, fee_model (`msf` | `set_fee`), status, contact details.
- `users`, `accounts`, `sessions`, `verification_tokens`: Auth.js tables, with `role` and `farm_id` (nullable for ZMMC staff) on `users`.
- `seasons`: farm_id, year, name, start_date, end_date, status (`planning` | `active` | `closed`). A closed season is read-only.
- `batches`: farm_id, season_id, code, breed (`hubbard_787` | `hubbard_757`), chicks_placed, arrival_date, target_slaughter_week, stage (`brooder` | `pasture` | `processed` | `closed`), notes.
- `mortality_entries`: farm_id, batch_id, date, count, cause (`predator` | `heat` | `culled` | `unknown` | `other`), notes, plus the correction fields.
- `tickets`: farm_id, raised_by, category (`equipment` | `supply` | `systems` | `food_safety` | `other`), urgency (`low` | `normal` | `urgent`), title, description, status (`open` | `in_progress` | `waiting_on_farm` | `closed`), assigned_to.
- `ticket_messages`: ticket_id, author_id, body, created_at.
- `library_documents`: title, category (`operations_manual` | `haccp` | `rearing_policy` | `other`), body_markdown, updated_by. Editable by ZMMC, read-only to farms.
- `audit_log`: actor_id, action, entity, entity_id, farm_id, created_at, metadata (jsonb).

**Later phases (do not create yet):** `slaughter_days`, `cold_chain_readings`, `packaging_weights`, `customers`, `customer_prices`, `farm_price_defaults`, `orders`, `invoices`, `advice_requests`, `pipeline_contacts`, `fee_statements`.

**Units:** store money as integer pence, weights as integer grams,
temperatures as numeric with one decimal place. Format for display only.

**Known figures to use as defaults:** chick sets of 600, Tuesday slaughter,
Wednesday delivery, mortality benchmark around 5% (alert threshold set in
admin settings, default 7%).

## 8. Look, language and UX

- **Mobile first.** Records are entered on a phone in a field or a processing container. Big touch targets, few taps, a mortality entry in under 30 seconds.
- **Brand:** deep teal `#0F1818`, gold `#C9A961`, cream `#F5ECD5`. Headings in Cormorant Garamond, body in Inter (load both through `next/font`). Keep the working screens plain and high contrast. The brand shows in the header, login and emails.
- **British English** throughout: "colour", "organisation", "kg".
- **No em dashes or en dashes** in any UI copy or email text. Use commas, colons or full stops.
- **Dates** displayed as DD/MM/YYYY, timezone Europe/London. **Currency** GBP.
- Plain, direct copy. No exclamation marks, no marketing tone inside the app.
- Accessible: proper labels, keyboard usable, WCAG AA contrast.

## 9. Working rules for Claude Code

- Never commit secrets. If one is committed by mistake, stop and tell Harry so the key can be rotated.
- Small, reviewable commits with clear messages. Open pull requests into `main` (see section 3).
- Every server action validates input with Zod and checks role and `farm_id`.
- Write a Vitest test for every permission rule in section 6.
- Keep `README.md` current: local setup, scripts, how to deploy.
- When something needs a decision from Harry, stop and ask in one or two lines. Do not invent business rules.

---

## Current task: initial build and integrations (Phase 1a foundation)

Goal: a deployed, working skeleton on staging and production, with every
third-party service connected and proven, ready for Phase 1a features.

Work through these in order. Tick them off in a `PROGRESS.md` file as you go.

1. **Scaffold** Next.js (App Router, TypeScript, Tailwind, ESLint) with npm. Add the structure:
   ```
   src/app/(auth)/login
   src/app/(farm)/dashboard
   src/app/(admin)/admin
   src/app/api/health
   src/db/schema
   src/db/client.ts
   src/server/data
   src/lib/env.ts
   src/lib/email
   src/emails
   docs/
   drizzle/
   ```
2. **Env handling:** `.env.example`, `src/lib/env.ts` with Zod validation, `.gitignore` covering all `.env*` except the example.
3. **Neon and Drizzle:** client, config, the Phase 1a schema (section 7), first migration, and a seed script that creates the two trial farms (Berkshire Broilers, Hampton Estate) and the admin users from `SEED_ADMIN_EMAILS`. Stop and ask Harry for the dev connection strings.
4. **Health route** `/api/health` that queries the database.
5. **Resend and React Email:** the send wrapper and the `MagicLink` template. Stop and ask Harry to verify the domain (5.2), then send a real test email to him.
6. **Auth:** Auth.js magic link login, invite-only, roles and `farmId` in the session, route protection so farm users only reach `(farm)` and ZMMC users reach `(admin)`.
7. **Data access layer** in `src/server/data/` with farm scoping enforced, plus Vitest tests proving a farm user cannot read another farm's data.
8. **App shell:** branded header, mobile navigation, sign out, empty dashboard and admin pages showing the signed-in user, role and farm.
9. **Deploy:** write `docs/deploy.md` with the exact Hostinger and Cloudflare steps (5.4, 5.5) and the values Harry needs. Wait for him to set them up, then confirm `/api/health` returns `ok` on both staging and production.
10. **README** with local setup, scripts and deploy notes.

**Done when:**
- `https://staging.zmmc.co.uk/api/health` and `https://app.zmmc.co.uk/api/health` both return `ok` with a working database check.
- Harry can sign in by magic link on his phone on production and lands in the admin panel.
- A seeded farm user signs in and lands on their farm dashboard, and cannot open `/admin` or any other farm's data.
- No secrets in the repository history.
- `PROGRESS.md` lists anything left open and every decision still needed from Harry.

Once this is done, the next task is Phase 1a features: seasons, batches, daily
mortality, support tickets, the Library and the admin farm directory.
