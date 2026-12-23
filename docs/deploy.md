# Deploying

Two Hostinger managed Node.js web apps, both building from GitHub on push.

| Environment | Domain | Git branch | Neon branch | `APP_ENV` |
| --- | --- | --- | --- | --- |
| Production | `app.zmmc.co.uk` | `main` | `main` | `production` |
| Staging | `staging.zmmc.co.uk` | `staging` | `staging` | `staging` |

In the growing season, nothing deploys to production Monday to Wednesday.

## 1. Neon

Project `zmmc-app` (`floral-cake-58827842`), region **AWS Europe (Frankfurt)**, `aws-eu-central-1`,
Postgres 18. Services from `neon.ts`: Postgres and a private bucket `uploads`.
(London is not offered for Neon object storage; Frankfurt is the nearest region that has it.)

| Neon branch | Used by |
| --- | --- |
| `main` | Production |
| `staging` | Staging (create from `main`) |
| `dev` | Local development (create from `main`) |

For each branch, with the Neon CLI signed in (`NEON_API_KEY` or `neon login`):

```bash
neon checkout <branch>
neon deploy        # provisions the uploads bucket on that branch
neon env pull      # writes its variables to .env.local
```

Copy into that environment's Hostinger settings:
- `DATABASE_URL` (pooled, host contains `-pooler`) and `DATABASE_URL_UNPOOLED` (direct)
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`

Turn on point-in-time restore covering at least 7 days.

## 2. Resend (once)

1. Add the sending domain `zmmc.co.uk`.
2. In Cloudflare, add every DNS record Resend shows, exactly as given, **DNS only (grey cloud)**.
3. If there is no DMARC record: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:info@thezeromilesmeatcompany.co.uk`.
4. When Resend shows the domain as verified, create an API key with **sending access only**.
   Use one key per environment if you want to revoke them separately.

## 3. Hostinger: production web app

1. hPanel: **Websites → Add Website → Node.js web app**.
2. Connect GitHub and choose `harryhatfield/zmmc_franchiseApp`, branch `main`.
3. Framework **Next.js**, Node **22**. Build command `npm run build`, start command `npm run start`
   (Hostinger usually fills these in from `package.json`).
4. Attach the domain `app.zmmc.co.uk`. Hostinger shows a DNS target: add it in Cloudflare (step 5).
5. Add these environment variables (Settings → Environment variables):

   | Key | Value |
   | --- | --- |
   | `NEXT_PUBLIC_APP_URL` | `https://app.zmmc.co.uk` |
   | `APP_ENV` | `production` |
   | `DATABASE_URL` | Neon `main` branch, pooled |
   | `DATABASE_URL_UNPOOLED` | Neon `main` branch, direct |
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION` | Neon object storage for the branch (`neon env pull` shows them) |
   | `AUTH_SECRET` | New random value: run `npx auth secret` or `openssl rand -base64 33`. Different from staging. |
   | `AUTH_URL` | `https://app.zmmc.co.uk` |
   | `AUTH_TRUST_HOST` | `true` |
   | `RESEND_API_KEY` | From Resend |
   | `EMAIL_FROM` | `ZMMC <notifications@zmmc.co.uk>` |
   | `EMAIL_REPLY_TO` | `info@thezeromilesmeatcompany.co.uk` |

   Leave `DATABASE_DRIVER` unset: Hostinger runs a long-lived Node process, so the app uses
   node-postgres with a connection pool (Neon's recommendation for that runtime).
   `SEED_ADMIN_EMAILS` and the Xero keys are not needed on the server.
   `NEXT_PUBLIC_APP_URL` is read at build time, so redeploy after changing it.
   Discovery Days adds `BOOK_HOST`, `BOOK_PUBLIC_URL`, `CRON_SECRET` and the optional
   Turnstile keys, plus the `book.thezeromilesmeatcompany.co.uk` domain and a timer:
   see `docs/discovery-days.md`.
6. Confirm auto-deploy on push is on.

## 4. Hostinger: staging web app

Repeat step 3 with branch `staging`, domain `staging.zmmc.co.uk`, `APP_ENV=staging`,
`NEXT_PUBLIC_APP_URL` and `AUTH_URL` set to `https://staging.zmmc.co.uk`, the Neon
`staging` branch connection strings and its own `AUTH_SECRET`. Leave `BOOK_HOST` and
`BOOK_PUBLIC_URL` empty on staging so the booking page is served at `/book`.

Staging differs from production in two ways:
- It runs waiting migrations itself when it starts, and only if it is connected to the staging database
  (`src/db/staging.ts`). The runtime log says "Database up to date". Production migrations are still run by hand.
- It only emails addresses at `thezeromilesmeatcompany.co.uk` (`src/lib/email/recipients.ts`), so tests cannot
  reach farms or customers.

## 5. Cloudflare

1. Confirm `zmmc.co.uk` is an active zone.
2. Add the `app` and `staging` records exactly as Hostinger specifies, **DNS only (grey cloud)**.
3. When Hostinger shows each SSL certificate as active, switch the record to **Proxied**.
4. SSL/TLS mode **Full (strict)**. Turn on **Always Use HTTPS**.
5. Record the final values in `docs/cloudflare.md`.

## 6. Database migrations and seed

Migrations are committed SQL in `drizzle/`. Run them from a local machine against each
branch's **direct** connection string before (or straight after) deploying code that needs them:

```bash
DATABASE_URL_UNPOOLED="<neon direct url>" npm run db:migrate
```

Seed once per environment (creates the trial farms and admin users; safe to re-run):

```bash
DATABASE_URL_UNPOOLED="<neon direct url>" \
  SEED_ADMIN_EMAILS="harry@thezeromilesmeatcompany.co.uk,maciej@thezeromilesmeatcompany.co.uk" \
  SEED_OPS_EMAILS="jack@thezeromilesmeatcompany.co.uk" \
  SEED_FARM_USERS="info@berkshirebroilers.co.uk=Berkshire Broilers,info+surrey@berkshirebroilers.co.uk=Hampton Estate" \
  npm run db:seed
```

Where port 5432 is blocked, add `DATABASE_DRIVER=http` to either command to go over HTTPS.

### The app's own database login

Production does not run as the database owner. The app connects as `zmmc_app`, which can read,
add and change rows but cannot create, alter or drop tables, can delete only from the tables
listed in `src/db/app-role.ts`, can only mark food safety records as corrected (never rewrite or
delete them), and can only read and add to `audit_log`.

- `DATABASE_URL` in Hostinger is the `zmmc_app` **pooled** connection string.
- `DATABASE_URL_UNPOOLED` stays the **owner's** direct connection string: migrations and the
  scripts below use it. The running app never uses it.

After every migration, refresh the grants with the owner's strings:

```bash
DATABASE_URL="<owner pooled url>" DATABASE_URL_UNPOOLED="<owner direct url>" npm run db:app-role
```

New tables get read, add and change rights automatically. If new code deletes rows from a table,
add it to `DELETABLE` in `src/db/app-role.ts` and re-run. The first run on a branch (or
`--rotate` to change the password) needs `--out <private file>`: the new `zmmc_app` connection
string is written there, never printed, for pasting into Hostinger as `DATABASE_URL`.

Production (Neon `main`) uses `zmmc_app` since 16/12/2026. Staging and dev can follow the same
steps when they next need it.
Never run `drizzle-kit push` against staging or production.

## 7. Check

- `https://staging.zmmc.co.uk/api/health` and `https://app.zmmc.co.uk/api/health` return
  `{"ok":true,"env":"...","version":"...","db":"ok"}`. A `503` with `"db":"error"` means the
  app is running but cannot reach Neon: check `DATABASE_URL`.
- If the app fails to start, the Hostinger runtime log names any missing environment variable.

## Release flow

feature branch → pull request into `staging` → test on staging → merge `staging` into `main`
(not Monday to Wednesday in the growing season).
