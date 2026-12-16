# ZMMC Discovery Day booking: build handoff

This pack lets you build the Discovery Day booking system in the ZMMC web app (Node.js on Hostinger, Neon Postgres, Resend, Cloudflare) and serve it at **book.thezeromilesmeatcompany.co.uk**.

## What is in here

| Path | What it is |
|---|---|
| `docs/SPEC.md` | The full build spec: pages, business rules, data model, routes, scheduled job, admin, domain setup and acceptance tests. **Read this first.** |
| `docs/EMAILS.md` | Copy for every transactional email, with merge fields. |
| `db/schema.sql` | Postgres schema for Neon (tables, constraints, indexes, seed dates). |
| `prototype/index.html` | The approved working prototype. Open it in a browser to see the exact look, copy and behaviour. It runs on its own (bookings are held in memory when opened as a local file). Treat it as the design and behaviour reference, not production code. |
| `prototype/assets/` | Images and video used by the prototype. |
| `public/assets/` | Production-ready assets: compressed hero video (1.8 MB), poster frame, two farm photos, logos. |

## How to use it with Claude Code

1. Unzip this folder into the root of the `zmmc_franchiseApp` repo as `handoff/discovery-days/` (or anywhere in the repo).
2. Open Claude Code in the repo and paste the prompt below.

```
Read handoff/discovery-days/README.md and handoff/discovery-days/docs/SPEC.md in full,
then look at how the existing app is structured (framework, routing, auth, DB access,
email sending, env vars) before writing any code.

Build the Discovery Day booking feature described in the spec inside this app, following
the app's existing patterns. Use prototype/index.html as the reference for layout, copy
and behaviour, and public/assets for the images and video.

Work in this order and stop for review after each phase:
  1. Database: migrations from db/schema.sql adapted to our migration tooling.
  2. Public booking page and booking API, including capacity locking and the waiting list.
  3. Manage page (reschedule, cancel, accept or decline an offer) via private token links.
  4. Emails through Resend using docs/EMAILS.md, plus the .ics calendar attachment.
  5. Scheduled job for expiring 48 hour offers.
  6. Admin pages behind the existing franchisor login.
  7. Serving the feature on book.thezeromilesmeatcompany.co.uk.

Write tests for the booking rules in SPEC.md section 9 (capacity, one place per farmer,
waiting list order, offer expiry). Ask me before choosing anything the spec leaves open.
```

## Still to supply before launch

- Franchise Prospectus PDF to attach to the prospectus email (`ZMMC Franchise Prospectus 2027.pdf`).
- Optional parking and arrival directions for Hampton Estate.
- Privacy notice link under the form (the site has `https://thezeromilesmeatcompany.co.uk/privacy.html`).
- Sending address confirmed and verified in Resend (spec assumes `discoverydays@thezeromilesmeatcompany.co.uk`, replies to `info@`).
- NDAs are sent manually: the admin exports a CSV in the e-signing template format (see SPEC.md section 10a). Confirm the discloser should be Harry Hatfield, harry@thezeromilesmeatcompany.co.uk.
- Final check of the four "What you'll see and do" cards and the "Who we are" copy.
