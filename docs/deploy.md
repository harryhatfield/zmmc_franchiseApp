# Deploying

Two Hostinger managed Node.js web apps, both building from GitHub on push.

| Environment | Domain | Git branch | Neon branch | `APP_ENV` |
| --- | --- | --- | --- | --- |
| Production | `app.zmmc.co.uk` | `main` | `main` | `production` |
| Staging | `staging.zmmc.co.uk` | `staging` | `staging` | `staging` |

In the growing season, nothing deploys to production Monday to Wednesday.

## 1. Neon (once)

1. Create a Neon project named `zmmc-app`, region **AWS Europe (London)** if offered, otherwise Frankfurt.
   Services: **Postgres database** on, **Object storage** on with one bucket named `uploads`,
   visibility **Private**. Functions, AI gateway and Realtime off.
2. Rename the default branch to `main`. Create branches `staging` and `dev` from it.
3. For each branch, copy two connection strings:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`
   - **Direct** (no `-pooler`) → `DATABASE_URL_UNPOOLED`
4. Turn on point-in-time restore covering at least 7 days.
5. Note the object storage connection details Neon shows for the `uploads` bucket. The app does not
   use them yet; they are added to the environment when the first upload feature is built.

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
6. Confirm auto-deploy on push is on.

## 4. Hostinger: staging web app

Repeat step 3 with branch `staging`, domain `staging.zmmc.co.uk`, `APP_ENV=staging`,
`NEXT_PUBLIC_APP_URL` and `AUTH_URL` set to `https://staging.zmmc.co.uk`, the Neon
`staging` branch connection strings and its own `AUTH_SECRET`.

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
  npm run db:seed
```

Where port 5432 is blocked, add `DATABASE_DRIVER=http` to either command to go over HTTPS.
Never run `drizzle-kit push` against staging or production.

## 7. Check

- `https://staging.zmmc.co.uk/api/health` and `https://app.zmmc.co.uk/api/health` return
  `{"ok":true,"env":"...","version":"...","db":"ok"}`. A `503` with `"db":"error"` means the
  app is running but cannot reach Neon: check `DATABASE_URL`.
- If the app fails to start, the Hostinger runtime log names any missing environment variable.

## Release flow

feature branch → pull request into `staging` → test on staging → merge `staging` into `main`
(not Monday to Wednesday in the growing season).
