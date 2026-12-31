# ZMMC franchisee platform

The Zero Miles Meat Company franchisee dashboard and franchisor admin panel.
Production: https://app.zmmc.co.uk · Staging: https://staging.zmmc.co.uk

Project brief and working rules: [`CLAUDE.md`](CLAUDE.md). Build status: [`PROGRESS.md`](PROGRESS.md).

## Stack

Next.js (App Router, TypeScript strict) on Node 22 · Neon Postgres with Drizzle ORM ·
Auth.js v5 magic links through Resend, database sessions · React Email · Tailwind CSS ·
Zod · Vitest and Playwright. Hosted on Hostinger, DNS on Cloudflare.

## Local setup

Requires Node 22 and npm.

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local`:

- `NEXT_PUBLIC_APP_URL` and `AUTH_URL`: `http://localhost:3000`
- `APP_ENV`: `development`
- `DATABASE_URL` / `DATABASE_URL_UNPOOLED`: Neon pooled / direct connection strings
- `DATABASE_DRIVER`: leave empty (node-postgres over TCP). Set `http` only where port 5432 is
  blocked: the app then talks to Neon over HTTPS (port 443)
- `AWS_*`: Neon object storage credentials for the `uploads` bucket (`neon env pull` writes them).
  Variables already set in your shell win over `.env.local`: if you have your own
  `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` exported, unset them before `npm run dev`
- `AUTH_SECRET`: run `npx auth secret`
- `EMAIL_FROM`, `EMAIL_REPLY_TO`: as in `.env.example`
- `RESEND_API_KEY`: leave empty to print emails (including sign in links) to the terminal
- `SEED_ADMIN_EMAILS`: your email, to create your admin account
- `SEED_OPS_EMAILS` (optional): emails created as `zmmc_ops`
- `SEED_FARM_USERS` (optional): `email=Berkshire Broilers` to create a farm owner for testing

Then:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000, enter your email, and use the link printed in the terminal.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build and server (`start` honours `PORT`) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm test` | Vitest: permission rules, farm scoping against an in-memory Postgres with the real migrations, env validation |
| `npm run test:e2e` | Playwright against a built app (`npm run build` first). Set `E2E_BASE_URL` to test a deployed site |
| `npm run db:generate` | Generate a SQL migration from schema changes in `src/db/schema` |
| `npm run db:migrate` | Apply migrations using `DATABASE_URL_UNPOOLED` (honours `DATABASE_DRIVER`) |
| `npm run db:studio` | Drizzle Studio |
| `npm run db:seed` | Create the trial farms and seed users (safe to re-run) |
| `npm run db:app-role` | Create or refresh the restricted `zmmc_app` login the app runs as (owner's strings; after every migration) |
| `npm run email:dev` | Preview email templates on http://localhost:3001 |
| `npm run email:test -- you@example.com` | Send a test email through the app's Resend wrapper |

## Layout

```
src/app/(auth)/login     sign in, check email
src/app/(farm)/dashboard franchisee dashboard (farm_owner, farm_staff)
src/app/(admin)/admin    ZMMC admin panel (zmmc_admin, zmmc_ops)
src/app/api/health       health check
src/auth.ts              Auth.js config (invite only)
src/proxy.ts             redirects signed out visitors to /login
src/db/schema            Drizzle schema; migrations in drizzle/
src/server/permissions.ts role rules (pure, unit tested)
src/server/data          data access layer: every farm-owned query is scoped here
src/lib/env.ts           environment validation
src/db/connect.ts        database drivers: node-postgres (default) or Neon HTTPS
src/lib/storage.ts       Neon object storage, private "uploads" bucket
src/lib/email/send.ts    the only way to send email
src/emails               React Email templates
```

## Neon

`neon.ts` declares the Neon services (Postgres, private bucket `uploads`). `.neon` (git ignored)
links the checkout to project `zmmc-app` (`floral-cake-58827842`, AWS Frankfurt), branch `main`. With the Neon CLI
signed in, `neon deploy` provisions what `neon.ts` declares and writes the credentials to
`.env.local`. `GET /api/health` reports `db` and `storage` (`ok`, `error` or `not_configured`).

## Access rules

Farm users are pinned to their own `farm_id` in `src/server/data/scope.ts`, whatever the
page asks for. ZMMC staff can open any farm, and each access writes to `audit_log`.
Route group layouts send farm users to `/dashboard` and ZMMC staff to `/admin`.

## Slaughter Assist

`/assist` is the iPad app for slaughter day. The farm owner sets up iPads and names at `/slaughter/assist`.
An iPad signs in with a one-time code and then holds its own cookie, which only `/api/assist` accepts.
Every tap is an event with its own id (`src/lib/assist.ts`), kept on the iPad until the server has it, so a
resend changes nothing. `src/server/data/assist.ts` holds the rules: no bird before the stunner check and the
FCI, 90 seconds of bleeding, one bird per cone, one exit per bird. `public/assist-sw.js` keeps the page on the
iPad so it opens without a signal.

The slaughter-man's page also counts birds on the knife (changed every 50, or after a contaminated bird) and asks
for the scald tank to be probed at the start and every 30 minutes. Neither covers the cone timers or blocks a bird.
There is no back-up stunner: slaughter waits until the stunner is checked and working.

Three stations share the day: slaughter, evisceration (birds and knife changes counted per person) and the clean
room (racks, pre-chill and chiller readings, closing the day). A rack going into the chiller is an ordinary
`chill_entries` row with a rack number, and a chiller reading an ordinary `fridge_readings` row, so the Slaughter
page and fridge alert emails work the same from either place. A step never waits for the one before it to sync:
counts that do not agree are shown, and explained when the day is closed.

`/slaughter/[dayId]/report` is the record for an FSA inspector, gathered by `src/server/data/slaughter-report.ts`.
It shows corrected entries as well as live ones. `/slaughter-report/[dayId]` is the A4 version for saving as a PDF
(`?log=full` adds every entry).

`/van?day=<packaging day>` is the driver's page, on their own phone and sign in, opened from the packing day. Like
`/assist` it is an empty page kept on the phone, and each step is an event sent to `/api/van/sync` when there is a
signal. `src/server/data/van.ts` holds the rules: only packed orders are loaded, a bird must be 4 °C or below to leave,
a van above 4 °C means a bird is probed, and a bird above 4 °C is never handed over. The customer is emailed a receipt
if the farm holds an address for them.

## Deploying

See [`docs/deploy.md`](docs/deploy.md) (Hostinger, Neon, Resend, Cloudflare, migrations)
and [`docs/cloudflare.md`](docs/cloudflare.md) (DNS records). Feature branches go by pull
request into `staging`, then `staging` is merged into `main`. No production deploys Monday
to Wednesday in the growing season.
