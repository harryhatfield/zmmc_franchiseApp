# Discovery Days: setup

The booking site and its admin are part of this app.

| What | Where |
| --- | --- |
| Public booking page | `https://book.thezeromilesmeatcompany.co.uk` (production), `https://staging.zmmc.co.uk/book` (staging) |
| Farmer's manage link | `.../manage/<token>` on the booking site. The token is the booking id signed with `AUTH_SECRET` (`src/lib/manage-token.ts`); nothing that opens a booking is stored. Changing `AUTH_SECRET` stops every earlier manage link working |
| Admin | admin > **Discovery Days** (`/admin/discovery`) on `app.zmmc.co.uk` or staging, for `zmmc_admin` and `zmmc_ops` |
| Timer | `POST https://app.zmmc.co.uk/api/cron/discovery` every 15 minutes |

## How the booking host works

The production web app serves both host names. `src/proxy.ts` checks the host:

- On `BOOK_HOST` it shows only the booking site: `/` is the booking page, `/manage/<token>`
  the manage page, plus `/api/book`, the images under `/discovery/` and `/brand/`, and the
  icons. Every other address (login, dashboard, admin, health, timer) redirects to `/`.
- On the app host, `/book` redirects to the booking host once `BOOK_HOST` is set. Staging
  has no `BOOK_HOST`, so it serves the booking page at `/book` for testing.

The booking pages are marked `noindex`. Take that off when the site goes live, if the
page should appear in search results.

## Environment variables

| Key | Production | Staging |
| --- | --- | --- |
| `BOOK_HOST` | `book.thezeromilesmeatcompany.co.uk` | leave empty |
| `BOOK_PUBLIC_URL` | `https://book.thezeromilesmeatcompany.co.uk` | leave empty (emails link to `https://staging.zmmc.co.uk/book`) |
| `CRON_SECRET` | new random value, at least 24 characters: `openssl rand -base64 33` | its own random value |
| `TURNSTILE_SITE_KEY` | from Cloudflare Turnstile (below) | optional |
| `TURNSTILE_SECRET_KEY` | from Cloudflare Turnstile | optional |

Without Turnstile keys the form still has its other spam checks (a signed form token
with a minimum fill time, and a hidden field). `NEXT_PUBLIC_APP_URL`, `BOOK_PUBLIC_URL`
and `BOOK_HOST` are read when pages are built or requested: redeploy after changing them.

## Harry does

### 1. Domain on Hostinger

1. hPanel, the production web app (`app.zmmc.co.uk`): add `book.thezeromilesmeatcompany.co.uk`
   as an extra domain on the same web app. If hPanel only allows one domain per Node.js web
   app, stop and tell me: the fallback is a second web app from the same branch.
2. Note the DNS target Hostinger shows for it.

### 2. DNS for `book`

`thezeromilesmeatcompany.co.uk` is not the `zmmc.co.uk` zone. Add the record wherever that
domain's DNS is managed (Cloudflare if the zone is there):

| Name | Type | Value | Proxy |
| --- | --- | --- | --- |
| `book` | as given by Hostinger | Hostinger's DNS target | DNS only until Hostinger's SSL is active, then Proxied with SSL/TLS **Full (strict)** |

Do not change the main website's records.

### 3. Email

`thezeromilesmeatcompany.co.uk` is already verified in Resend, so the Discovery Day emails
send from `discoverydays@thezeromilesmeatcompany.co.uk` with replies to `info@`. If the
app's Resend API key is restricted to `zmmc.co.uk`, create a sending key that covers both
domains and replace it in Hostinger.

Every confirmed place (a new booking, an accepted waiting list offer, or a move from the
waiting list onto a day) also emails ZMMC at `info@` (`DISCOVERY.bookingAlerts` in
`src/lib/discovery.ts`) with the farmer's answers and a link to the booking in the admin.
Replying to it writes to the farmer.

### 4. Turnstile (spam check, optional but recommended)

1. Cloudflare dashboard > **Turnstile** > **Add widget**. Name `ZMMC Discovery Days`.
2. Hostnames: `book.thezeromilesmeatcompany.co.uk` and `staging.zmmc.co.uk`.
3. Widget mode **Managed**.
4. Put the site key in `TURNSTILE_SITE_KEY` and the secret key in `TURNSTILE_SECRET_KEY`
   in Hostinger (never in the repository or chat), then redeploy.

### 5. Timer (cron-job.org, free)

Hostinger can pause an idle app, so the timer lives outside it. It expires offers that
were not accepted in time, takes farmers off the waiting lists of dates whose bookings have
closed (the end of the Wednesday before), and sends the 14, 7 and 1 day reminders. If the timer stops,
nothing is lost: the booking, manage and admin pages also run the same jobs when opened, so they catch up on the next visit.

1. Set `CRON_SECRET` in Hostinger and redeploy.
2. At cron-job.org, create a job:
   - URL `https://app.zmmc.co.uk/api/cron/discovery` (staging: `https://staging.zmmc.co.uk/api/cron/discovery`)
   - Schedule: every 15 minutes
   - Advanced > Request method **POST**, header `Authorization` with the value `Bearer ` followed by the `CRON_SECRET`
   - Turn on failure notifications
3. Use "Test run": the answer is `{"ok":true,...}`. A `401` means the secret does not match;
   `503` means `CRON_SECRET` is not set on that server.

### 6. Database

Migration `0013_discovery_days` creates the tables and the five 2027 Saturdays. It runs with
the other migrations (`docs/deploy.md`, step 6).

## Checks after setup

- `https://book.thezeromilesmeatcompany.co.uk` shows the booking page, and
  `https://book.thezeromilesmeatcompany.co.uk/login` goes back to it.
- `https://app.zmmc.co.uk/book` redirects to the booking site.
- A test booking arrives by email with the calendar invite attached and a working link to
  manage the booking. Cancel it from that link afterwards.
- admin > Discovery Days lists the booking, and the CSV downloads.
