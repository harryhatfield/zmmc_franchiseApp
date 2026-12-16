# Discovery Day booking: build spec

Owner: Harry Hatfield, The Zero Miles Meat Company Ltd
Status: prototype approved, ready to build
Reference: `prototype/index.html` (layout, copy and behaviour are the source of truth for anything visual)

---

## 1. Summary

Farmers book a place on a Saturday Discovery Day at Hampton Estate, Surrey. Each day takes up to 15 farms. When a day is full, farmers can join the waiting list for one or more full days; freed places are offered first come, first served and held for 48 hours. Every booking change sends an email. The franchisor team manages everything from an admin area in the existing web app.

## 2. Stack and hosting

- Existing ZMMC Node.js web app, hosted on Hostinger. Follow its framework, routing, auth and DB access patterns.
- Database: Neon Postgres.
- Email: Resend, sending from the verified `thezeromilesmeatcompany.co.uk` domain.
- DNS and SSL: Cloudflare.
- Public URL: `https://book.thezeromilesmeatcompany.co.uk`
  - `/` booking page
  - `/manage/:token` farmer's manage page
- Admin: inside the existing app behind the franchisor login (for example `/admin/discovery-days`).

## 3. Configuration (environment or config table)

| Key | Value |
|---|---|
| Capacity per day | 15 farms (store per day, see schema) |
| Offer hold | 48 hours |
| Time | 10:00 to 15:00 |
| Venue | Hampton Estate, Surrey |
| what3words | ///tasteful.measures.asterisk |
| Directions | empty for now (optional parking or arrival notes) |
| From address | `ZMMC Discovery Days <discoverydays@thezeromilesmeatcompany.co.uk>` |
| Reply-to | `info@thezeromilesmeatcompany.co.uk` |
| Curious-visitor contact | `harry@thezeromilesmeatcompany.co.uk` |
| Target season | 2028 |
| Prospectus | attach PDF (no public link) |
| Webinar link | `https://thezeromilesmeatcompany.co.uk/regenerative-farming/` |
| NDAs | Not automated. Sent manually by Harry from an exported CSV (section 10a). Discloser: Harry Hatfield, harry@thezeromilesmeatcompany.co.uk |

Dates (2027, every other Saturday): 24 April, 8 May, 22 May, 5 June, 19 June. Seeded in `db/schema.sql`. Admin should be able to add, close or change capacity for a date later.

## 4. Public booking page

Match the prototype. Sections in order:

1. **Header**: dark teal, gold horizontal logo, "Book a place" button (scrolls to booking).
2. **Hero**: looping muted background video (`public/assets/hero.mp4`, poster `hero-poster.jpg`) under a dark teal gradient. Label "Franchise · Discovery Days", headline "See a working hub before you commit.", intro paragraph, details box (dates, Hampton Estate Surrey with "what3words and location details sent when you book", time, limited to 15 farms a day, for farmers in England ready to start in the 2028 season), "Book a place" button. Respect `prefers-reduced-motion` (show poster, no autoplay).
3. **Booking** (teal band): heading "Book your Discovery Day. Places are limited." plus the limited-places note:
   > Please only book if you are genuinely interested in the opportunity and in a position to start in the 2028 season. Curious, but not there yet? Email harry@thezeromilesmeatcompany.co.uk and we can arrange a farm visit separately.
   - Left: date list (day tile, date, progress bar, "X of 15 left", "Full / Join waiting list", "Closed" for past dates), then biosecurity and working farm notes.
   - Right: three-step form (section 5).
4. **What you'll see and do**: four cards (container working, birds on pasture, the numbers under NDA, time with the founders).
5. **Who we are**: two photos (`tractors.jpg`, `birds.jpg`), heading "One farm. One container. A better way of doing it.", two paragraphs.
6. **Closing call to action** over the birds photo.
7. **Footer**:
   > Meat, raised and sold as close to home as possible.
   > The Zero Miles Meat Company® Ltd · Company No. 16993134
   > Registered office: Albany House, 14 Shute End, Wokingham, Berkshire, RG40 1BJ
   > info@thezeromilesmeatcompany.co.uk · 020 8720 9265 · FSB member
   > The Zero Miles Meat Company® and the roundel logo® are registered trademarks of The Zero Miles Meat Company Ltd.

Notes text:
- Biosecurity: "Please wear suitable footwear, such as wellies or rubber boots, that can be foot dipped on arrival. This is especially important if you are coming from a livestock or poultry farm."
- Working farm: "This is a working farm. Children must be supervised at all times, and please leave dogs at home."

Brand: teal `#0F1818`, gold `#C9A961`, cream `#F5ECD5`, sand `#EADFC0`. Fonts: Anton (labels, buttons, uppercase), Cormorant Garamond (headings), Inter (body). British English, no em or en dashes in copy.

Remove the prototype's "Fill test data" button and "Admin" nav link from the public page.

## 5. Booking form

Date picking:
- Tapping a day with space selects that one day (normal booking).
- Tapping a full day adds it to a waiting list selection; the farmer can tap several full days. Tapping a day with space clears the waiting list selection.
- Summary box above the form shows the chosen day, or "Waiting list for 24 Apr, 8 May" with an explanation that they will be offered the first of these where a place opens.
- Submit button reads "Confirm my place" or "Join the waiting list".

Three steps with a progress bar; Next validates the current step; Back keeps answers; Enter on step 1 or 2 acts as Next.

**Step 1, You**
| Field | Rules |
|---|---|
| Full name | required |
| Email | required, valid, stored lower case |
| Phone | required, at least 10 digits |
| Farm name | optional |
| Farm location (town or county) | required |
| Postcode | required, stored upper case |
| How many people are coming? | required, tap 1 / 2 / 3 / 4 |

**Step 2, Your farm** (tap to pick)
| Field | Options |
|---|---|
| Land you could put to pasture (single) | Under 10 acres, 10 to 50, 50 to 200, Over 200 |
| What do you farm now? (multi) | Arable, Beef, Sheep, Dairy, Pigs, Poultry, Mixed, Not farming yet |
| Where do you sell now? (multi) | Farm shop, Butcher, Box scheme, Restaurants, Markets, Online, None yet |
| Already on site? (multi) | Hardstanding, Mains water, Mains power, Not sure |

**Step 3, Finish**
| Field | Rules |
|---|---|
| How would you fund a container? (single) | Equipment finance, Own capital, A mix of finance and capital, Not sure yet |
| How did you hear about us? (dropdown) | Farmers Weekly, Farmers Weekly webinar, Google, Social media, Word of mouth, Show or event, Other |
| Have you read our Franchise Prospectus? | Yes / No. No: hint "No problem. We'll email it to you." and send prospectus email |
| Have you watched our Farmers Weekly webinar? | Yes / No. No: hint "No problem. We'll email you the link." and send webinar email |
| Happy to sign an NDA before the day, so we can show you the franchise figures? | Yes / No. Yes: hint "Great. We'll send you the NDA to sign before the day." No automatic email: the farmer joins the NDA queue (section 10a) |
| Dietary or access needs | optional |
| Booking consent | required: "I'm happy for ZMMC to store these details to manage my booking and to contact me about the franchise." |
| Marketing opt-in | optional, separate: "Keep me updated with ZMMC news and future events." |

Add a privacy notice link under the consent tick.

Spam protection: hidden honeypot field (reject silently if filled), minimum 4 seconds between page load and submit (reject silently), plus Cloudflare Turnstile on submit.

Duplicate rule: one active booking (confirmed, waitlist or offered) per email. Message: "This email is already booked on / on the waiting list for {date}. Use the manage link in your email to change it."

## 6. Booking rules (server side)

Statuses: `confirmed`, `waitlist`, `offered`, `cancelled`.

**Capacity**: places taken on a day = bookings with status `confirmed` or `offered` on that day. Never above the day's capacity.

**All writes that touch places run in one transaction that locks the day row** (`SELECT ... FROM discovery_days WHERE id = $1 FOR UPDATE`), recounts, then writes. When a write touches two days (reschedule), lock both rows in a fixed order (by date) to avoid deadlocks.

**Book**
- If the chosen day has space: create `confirmed`.
- If it filled in the meantime, or the farmer chose full days: create `waitlist` with one `booking_waitlist_dates` row per chosen day (`joined_at` = now). `bookings.date` holds the first chosen day for display.

**Waiting list order**: first come, first served by `joined_at` for that day.

**Promote** (runs after any cancellation, move away, declined or expired offer on a day):
1. While the day has space, take the earliest waiting farmer for that day.
2. Lock the farmer's booking row (`FOR UPDATE`); skip if no longer `waitlist`, or if the same email already holds a confirmed or offered place.
3. Set status `offered`, `date` = that day, `offer_expires_at` = now + 48 hours. Keep their other waiting dates stored but inactive while the offer stands (they are excluded from all waiting lists while `offered`).
4. Send the "place offered" email.

A farmer can never hold more than one place: this is guaranteed by the row lock, the status check and a partial unique index on email for active bookings.

**Accept offer** (manage page): if still `offered` and not expired, set `confirmed`, clear `offer_expires_at`, delete their waiting dates, send the confirmation email (with .ics) plus any prospectus or webinar emails their answers call for (NDAs are never emailed automatically). If expired: "Sorry, this offer has expired."

**Decline or expiry**: remove that day from their waiting dates. If other future waiting dates remain, return them to `waitlist` keeping their original `joined_at` on those days. Otherwise set `cancelled`. Then promote the next farmer for the freed day; if nobody is waiting, the place returns to the booking page. Send the waiting list email (still waiting) or the offer expired email (nothing left).

**Reschedule** (manage page): offer only future days with space. Move in one transaction, set `confirmed`, delete waiting dates, then promote on the old day if the farmer was `confirmed` or `offered`.

**Cancel** (manage page, with a confirm step; or admin): set `cancelled`, then promote on that day if the farmer was `confirmed` or `offered`.

Every change writes a `booking_events` row (who, what, when) and every email sent is logged there too.

## 7. Manage page (`/manage/:token`)

- Token: 32+ random bytes, URL safe, stored hashed or unique-indexed. Never use the booking reference in links.
- Shows name, status pill (Confirmed / Waiting list / Offer pending / Cancelled), date or waiting dates, time, email, reference.
- Waiting list: shows queue position per date, for example "24 Apr: 1, 8 May: 3".
- Offer pending: "A place is waiting for you. Please accept by {deadline}." with Accept and Decline.
- Confirmed or waiting: list of other days with space to move to, and "Cancel my booking" with a confirm step.
- Cancelled: link to book another date.

## 8. Scheduled job

Every 15 minutes (Hostinger cron calling a protected endpoint with a secret, or an in-app scheduler): find `offered` bookings with `offer_expires_at <= now()`, process each as expiry (section 6), each in its own transaction.

Recommended phase 2 rules (not in prototype, confirm with Harry):
- Booking cut-off 3 days before each date.
- Shorten the offer hold to 12 hours inside the final 7 days; no new offers in the last 24 hours.
- Reminder emails 7 days and 1 day before.

## 9. Acceptance tests

1. Booking a day with space creates a confirmed booking and sends confirmation (with .ics) plus prospectus and webinar emails where answered No. Answering Yes to the NDA sends no NDA email and adds the farmer to the NDA queue.
2. Two simultaneous bookings for the last place: exactly one confirmed, the other goes to the waiting list.
3. A full day can be waitlisted; several full days can be chosen in one booking.
4. Cancelling a confirmed place offers it to the earliest waiting farmer for that day, and the day still shows 0 left while the offer stands.
5. A farmer waiting on two days, offered a place on one, is not offered the other at the same time.
6. Two places freeing at once on two days where the same farmer is first on both: they get one offer; the other day goes to the next farmer.
7. An offer not accepted within 48 hours moves to the next farmer; the original farmer returns to their other waiting dates in their original position, or is cancelled if none.
8. An offer with nobody else waiting is released back to the booking page on expiry.
9. Accepting after expiry is refused.
10. The same email cannot hold two active bookings.
11. Honeypot or sub-4-second submissions create nothing.
12. Manage links work only with the correct token.
13. The NDA CSV lists only confirmed or offered farmers who answered Yes and have not been marked as sent, with exactly the four columns in section 10a. Marking as sent removes them from the next export.

## 10. Admin (behind franchisor login)

- Tiles per day: farms booked / capacity, people attending, number waiting.
- Bookings table: name, phone, location, people, acres, funding, date(s), status (with offer deadline), actions (View, Cancel). Search, filter by date (includes anyone waiting on that date) and status.
- View: every field, latest update, offer expiry, last waiting list email.
- Email waiting list: choose everyone waiting or one day's list; editable subject and message with merge fields `{first}`, `{date}`, `{open_dates}`; preview for the first recipient; send through Resend; log per farmer.
- CSV export with all fields (columns in section 11).

### 10a. NDA queue and CSV (manual sending)

NDAs cannot be sent automatically. The admin area has an **NDA CSV** panel:
- Lists farmers with status `confirmed` or `offered`, `nda_willing = true` and `nda_sent_at IS NULL`, ordered by date then booking time. Waiting list farmers appear once they hold a place.
- **Download CSV** (file name `The Zero Miles Meat Company Non-Disclosure Agreement.csv`) and **Copy CSV**, in exactly this format, which matches Harry's e-signing bulk send template:
  ```
  Disclosee name,Disclosee email,Discloser name,Discloser email
  Jane Smith,jane@farm.co.uk,Harry Hatfield,harry@thezeromilesmeatcompany.co.uk
  ```
  Disclosee = the farmer (full name, email). Discloser = configured ZMMC signer.
- **Mark these as sent**: sets `nda_sent_at = now()` for every farmer in the current list and logs an event. They then drop out of the next export.
- The admin table and View show NDA as "No", "Yes, to send" or "Yes, sent {date}". Admin can also clear `nda_sent_at` for one farmer if an NDA needs resending.
- The confirmation email tells NDA farmers: "Thanks for agreeing to sign our NDA. We will send it to you separately to sign before the day, so we can take you through the franchise figures."

- Manage days: add a date, change capacity, close a date.
- Phase 2: printable check-in list per day with attended / no-show marking; next-step column (NDA signed, call booked, not proceeding); flag same postcode or farm name duplicates.

## 11. CSV columns

Ref, Name, Email, Phone, Farm, Location, Postcode, People attending, Land, Farms now, Sells via, On site, Funding, Heard via, Read prospectus, Watched webinar, NDA (No / Yes, to send / Yes, sent date), Needs, Marketing opt-in, Discovery day, Status, Offer expires, Latest update, Last waiting list email, Booked at, Last change.

## 12. Domain setup

1. Cloudflare DNS for `thezeromilesmeatcompany.co.uk`: add `book` as an A record to the Hostinger server IP (VPS) or a CNAME to the Hostinger hostname. Proxied, SSL Full (strict).
2. Hostinger: add `book.thezeromilesmeatcompany.co.uk` to the Node app.
3. App: requests on that host serve the booking page at `/` and manage pages at `/manage/:token`; everything else 404s or redirects to `/`.
4. Resend: domain verified (SPF, DKIM, and ideally DMARC). Links in emails use `https://book.thezeromilesmeatcompany.co.uk/manage/{token}`.
5. Add `noindex` until launch.

## 13. Data protection

- Consent tick required; marketing opt-in separate and optional.
- Link the privacy notice. Keep retention in line with it (franchise enquiry data kept for a reasonable period after the enquiry, then deleted or anonymised).
- Admin access only for franchisor users.
