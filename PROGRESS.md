# Progress: Phase 1a foundation

## Checklist

- [x] 1. Scaffold: Next.js 16 (App Router, TypeScript strict, Tailwind 4, ESLint), npm, folder structure
- [x] 2. Env handling: `.env.example`, `src/lib/env.ts` (Zod, validated at server start), `.gitignore`
- [~] 3. Neon and Drizzle: client, config, Phase 1a schema, first migration (`drizzle/0000_init.sql`), seed script. **Waiting for the Neon `dev` connection strings** to run it against a real database
- [~] 4. Health route `/api/health`. Built and tested locally (returns 503 with no database). Needs Neon to show `ok`
- [~] 5. Resend and React Email: send wrapper, `MagicLink`, `TicketCreated`, `TicketReply`. **Waiting for Harry to verify `zmmc.co.uk` in Resend**, then a real test email
- [x] 6. Auth: magic link, invite only (unknown emails see the same screen, no email sent), role and `farmId` in the session, route protection by group. Needs a real database and Resend key for an end to end check
- [x] 7. Data access layer with farm scoping and audit logging. Vitest proves a farm user cannot read another farm's data (runs against an in-memory Postgres with the real migration)
- [x] 8. App shell: branded header, mobile bottom navigation, sign out, dashboard and admin pages showing user, role and farm
- [~] 9. Deploy: `docs/deploy.md` and `docs/cloudflare.md` written. **Waiting for Harry** to set up Hostinger, Neon, Resend and Cloudflare
- [x] 10. README

Tests: 61 Vitest tests (every section 6 rule, scoping, constraints, env), 6 Playwright checks (login page, signed out redirects, validation, on mobile and desktop).

## Waiting on Harry

1. **Neon**: the `dev` branch pooled and direct connection strings (for local work), then staging and production in Hostinger. See `docs/deploy.md` step 1.
2. **Resend**: verify `zmmc.co.uk` and create an API key. See `docs/deploy.md` step 2.
3. **Hostinger and Cloudflare**: both web apps, domains, environment variables. See `docs/deploy.md` steps 3 to 5.
4. **Seed emails**: which addresses should be the first ZMMC admins (`SEED_ADMIN_EMAILS`), and one farm user email per trial farm for the sign in test (`SEED_FARM_USERS`).

## Decisions needed from Harry

1. **Fee base**: which figure do the 6% MSF and 1% Marketing Levy apply to (for example gross sales excluding VAT)? Needed for fee statements, not for Phase 1a.
2. **Farm status values**: I used `onboarding`, `active`, `paused`, `left`. Confirm or replace.
3. **zmmc_ops and money**: can ops see prices, P&L and invoices? Currently no (section 6 says operational data only).
4. **Owners inviting owners**: can a farm owner invite another `farm_owner` for their farm, or only `farm_staff`? Currently both.
5. **Who changes the mortality threshold**: I made it `zmmc_admin` only, like fee settings. Should `zmmc_ops` be able to change it too?

## Decided

- **Fees**: 6% Management Service Fee (MSF) and 1% Marketing Levy. Both trial farms are on the `msf` model. Rates are stored per farm in basis points (`msf_rate_bps` 600, `marketing_levy_bps` 100), defaulting to these, editable by `zmmc_admin` only.
- **ZMMC altering farm data**: `zmmc_ops` and `zmmc_admin` can enter and correct any farm's records and manage its seasons. Closed seasons stay read-only for everyone. Each ZMMC access is written to `audit_log`.
- **Mortality alert threshold**: 7%, one value for the whole network, stored in `network_settings.mortality_alert_bps` (700). Created by the seed.

- **File uploads**: Neon object storage is on, with one private bucket, `uploads`. No upload code yet. It is wired in when the first feature needs files (for example ticket photos). Files stay private and are served through the app with permission checks, never by public link.

## Notes

- Next.js 16 renames middleware to `proxy` (`src/proxy.ts`). It only checks for a session cookie; layouts and the data layer do the real checks against the database.
- The database client is created on first use, so `npm run build` works without credentials.
- Mortality corrections: a new row with `supersedes_id`, the old row marked `is_current = false`. A database check requires `corrected_by`, `corrected_at` and `correction_reason` on every correction.
- Two factor for admins and owners: TODO markers in `src/db/schema/auth.ts` and `src/types/next-auth.d.ts` (Phase 1b).
