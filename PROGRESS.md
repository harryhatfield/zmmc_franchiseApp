# Progress: Phase 1a foundation

## Checklist

- [x] 1. Scaffold: Next.js 16 (App Router, TypeScript strict, Tailwind 4, ESLint), npm, folder structure
- [x] 2. Env handling: `.env.example`, `src/lib/env.ts` (Zod, validated at server start), `.gitignore`
- [x] 3. Neon and Drizzle: Neon project `small-rain-76465433` (branch `production`), migration applied (13 tables), seed run (both trial farms, network settings). ZMMC users created: Harry and Maciej (`zmmc_admin`), Jack (`zmmc_ops`, operations manager)
- [x] 4. Health route `/api/health`: `{"ok":true,"db":"ok","storage":"ok"}` against Neon
- [x] Neon object storage: private bucket `uploads` on branch `production`, credentials from `neon deploy`. Tested: upload, download, presigned link (200), anonymous read refused (403)
- [x] 5. Resend and React Email: send wrapper, `MagicLink`, `TicketCreated`, `TicketReply`, `TestEmail`. `zmmc.co.uk` verified in Resend (eu-west-1). Real test email sent to Harry through the app wrapper: Resend status `delivered`. `npm run email:test -- <address>` repeats it
- [x] 6. Auth: magic link, invite only (unknown emails see the same screen, no email sent), role and `farmId` in the session, route protection by group. Needs a real database and Resend key for an end to end check
- [x] 7. Data access layer with farm scoping and audit logging. Vitest proves a farm user cannot read another farm's data (runs against an in-memory Postgres with the real migration)
- [x] 8. App shell: branded header, mobile bottom navigation, sign out, dashboard and admin pages showing user, role and farm
- [~] 9. Deploy: `docs/deploy.md` and `docs/cloudflare.md` written. **Waiting for Harry** to set up Hostinger, Neon, Resend and Cloudflare
- [x] 10. README

Tests: 61 Vitest tests (every section 6 rule, scoping, constraints, env), 6 Playwright checks (login page, signed out redirects, validation, on mobile and desktop).

## Waiting on Harry

- **Reset the `neondb_owner` password** in Neon: the connection string was shared in chat. Update `.env.local` and Hostinger afterwards.

1. **Neon branches**: the project has a `production` branch (the brief planned `main`). Create `staging` and `dev` branches and give each environment its own connection strings. See `docs/deploy.md` step 1.
2. **Resend key in Hostinger**: add the sending key as `RESEND_API_KEY` in both Hostinger web apps (the cloud session's copy is held by its network proxy, not in any file).
3. **Hostinger and Cloudflare**: both web apps, domains, environment variables. See `docs/deploy.md` steps 3 to 5.
4. **Farm user emails**: one email per trial farm (Berkshire Broilers, Hampton Estate) for the farm owner accounts (`SEED_FARM_USERS`).

## Decisions needed from Harry

- **Neon region**: the project is in AWS US East (Ohio). The brief asked for London, otherwise Frankfurt. Object storage is offered in Frankfurt (`aws-eu-central-1`) but not London. Keep Ohio, or recreate in Frankfurt before real farm data goes in? Recreating now costs nothing; later it means a data move.

1. **Fee base**: which figure do the 6% MSF and 1% Marketing Levy apply to (for example gross sales excluding VAT)? Needed for fee statements, not for Phase 1a.
2. **Farm status values**: I used `onboarding`, `active`, `paused`, `left`. Confirm or replace.
3. **zmmc_ops and money**: can ops see prices, P&L and invoices? Currently no (section 6 says operational data only).
4. **Owners inviting owners**: can a farm owner invite another `farm_owner` for their farm, or only `farm_staff`? Currently both.
5. **Who changes the mortality threshold**: I made it `zmmc_admin` only, like fee settings. Should `zmmc_ops` be able to change it too?

## Decided

- **Fees**: 6% Management Service Fee (MSF) and 1% Marketing Levy. Both trial farms are on the `msf` model. Rates are stored per farm in basis points (`msf_rate_bps` 600, `marketing_levy_bps` 100), defaulting to these, editable by `zmmc_admin` only.
- **ZMMC altering farm data**: `zmmc_ops` and `zmmc_admin` can enter and correct any farm's records and manage its seasons. Closed seasons stay read-only for everyone. Each ZMMC access is written to `audit_log`.
- **Mortality alert threshold**: 7%, one value for the whole network, stored in `network_settings.mortality_alert_bps` (700). Created by the seed.

- **File uploads**: Neon object storage, one private bucket, `uploads`. Client in `src/lib/storage.ts`; no upload screens yet. Keys start with `farms/<farmId>/`. Files stay private and are served through the app with permission checks, never by public link.

## Notes

- Hostinger needs the four `AWS_*` storage variables from `neon env pull` for each branch. If a machine already has `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` set for something else, those win over `.env.local`: unset them before `npm run dev`.

- Database driver: node-postgres with a pool by default (Neon's recommendation for a long-running Node server such as Hostinger). `DATABASE_DRIVER=http` switches to Neon's HTTPS driver, used to test from the cloud sandbox, which blocks Postgres TCP. The node-postgres path is unit tested but first runs against Neon on Hostinger: confirm with `/api/health` after deploying.

- Next.js 16 renames middleware to `proxy` (`src/proxy.ts`). It only checks for a session cookie; layouts and the data layer do the real checks against the database.
- The database client is created on first use, so `npm run build` works without credentials.
- Mortality corrections: a new row with `supersedes_id`, the old row marked `is_current = false`. A database check requires `corrected_by`, `corrected_at` and `correction_reason` on every correction.
- Two factor for admins and owners: TODO markers in `src/db/schema/auth.ts` and `src/types/next-auth.d.ts` (Phase 1b).
