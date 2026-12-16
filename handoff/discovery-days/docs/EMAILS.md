# Discovery Day emails

All emails: from `ZMMC Discovery Days <discoverydays@thezeromilesmeatcompany.co.uk>`, reply-to `info@thezeromilesmeatcompany.co.uk`. HTML with the gold horizontal logo on a teal band at the top (`public/assets/lockup.png`, host it at an absolute URL), gold Anton buttons, and a plain text version. British English, no em or en dashes.

Merge fields: `{first}` first name, `{date_long}` e.g. Saturday, 24 April 2027, `{date_short}` e.g. 24 Apr, `{dates}` list of waiting dates, `{time}` 10:00 to 15:00, `{venue}` Hampton Estate, Surrey, `{w3w}` ///tasteful.measures.asterisk, `{directions}` optional, `{attending}` e.g. 2 people, `{ref}` booking reference, `{manage_url}`, `{deadline}` offer expiry date and time, `{hours}` 48 hours.

**Details box** (used where marked):
```
{date_long}
{time}
{venue}
what3words: {w3w}
{directions}            (only if set)
{attending} attending
Booking ref: {ref}
```

**Biosecurity and working farm lines** (used where marked):
> **Biosecurity:** Please wear suitable footwear, such as wellies or rubber boots, that can be foot dipped on arrival. This is especially important if you are coming from a livestock or poultry farm.
> **Working farm:** This is a working farm. Children must be supervised at all times, and please leave dogs at home.

**Sign-off** (all emails):
> Best wishes,
> Harry and Maciej
> The Zero Miles Meat Company

Footer: "Questions? Reply to this email or contact info@thezeromilesmeatcompany.co.uk."

---

## 1. Booking confirmed (attach .ics)
Subject: `Your Discovery Day place is confirmed: {date_short}`

> Hi {first},
>
> Thanks for booking. Your place on a ZMMC Discovery Day is confirmed.
>
> [Details box]
>
> On the day you'll see the on-farm processing container working, walk the chicken tractors and have time to ask the founders anything about running a franchise.
>
> *Only if they agreed to the NDA:* Thanks for agreeing to sign our NDA. We will send it to you separately to sign before the day, so we can take you through the franchise figures.
>
> [Biosecurity and working farm lines]
>
> A calendar invite is attached so you can add the day to your diary.
>
> Plans change. If you can no longer make it, please use the buttons below so we can offer your place to another farm.
>
> [Reschedule → {manage_url}] [Cancel booking → {manage_url}]

## 2. Booking moved (attach .ics)
Subject: `Discovery Day moved to {date_short}`

> Hi {first},
>
> No problem, we've moved your booking. Here are your new details.
>
> [Details box] [Biosecurity and working farm lines]
>
> A calendar invite is attached so you can add the day to your diary.
>
> [Reschedule] [Cancel booking]

## 3. Booking cancelled
Subject: `Discovery Day booking cancelled`

> Hi {first},
>
> Your booking for {date_long} has been cancelled and your place released.
>
> If you'd like to come along on another Saturday, you can book again at any time.
>
> [Book another date → https://book.thezeromilesmeatcompany.co.uk]

## 4. Joined the waiting list
Subject: `You're on the Discovery Day waiting list`

One date:
> Hi {first},
>
> Thanks for your interest. {date_long} is fully booked, so we've added you to the waiting list.

Several dates:
> Hi {first},
>
> Thanks for your interest. Those dates are fully booked, so we've added you to the waiting list for {dates}. Places are offered first come, first served, and you'll get the first of these dates where one opens up.

Both continue:
> If a place opens up we'll email you and hold it for {hours} while you accept. If you'd rather pick a date with space, or leave the list, use the buttons below.
>
> [Change date → {manage_url}] [Leave waiting list → {manage_url}]

## 5. Place offered from the waiting list
Subject: `A Discovery Day place is available: please accept within {hours}`

> Hi {first},
>
> Good news. A place has come free and we're holding it for you.
>
> [Details box]
>
> **Please accept by {deadline}.** If we don't hear from you within {hours}, the place will go to the next farm on the waiting list{ and you'll stay on the waiting list for your other dates | only if they have other dates}.
>
> [Accept my place → {manage_url}] [Decline → {manage_url}]

On accept, send email 1 (confirmed) plus any checklist emails (7 and 8).

## 6. Offer expired (new, not in prototype)
Subject: `Your Discovery Day offer has expired`

Still waiting on other dates:
> Hi {first},
>
> We held a place for you on {date_long}, but didn't hear back within {hours}, so it has gone to the next farm. You're still on the waiting list for {dates}.
>
> [Manage my booking → {manage_url}]

Nothing left:
> Hi {first},
>
> We held a place for you on {date_long}, but didn't hear back within {hours}, so it has gone to the next farm. If you'd still like to come, you can book another date at any time.
>
> [Book another date → https://book.thezeromilesmeatcompany.co.uk]

## 7. Prospectus (sent when "Have you read our Franchise Prospectus?" = No, confirmed bookings only)
Subject: `Your ZMMC Franchise Prospectus`
Attachment: `ZMMC Franchise Prospectus 2027.pdf`

> Hi {first},
>
> Our Franchise Prospectus is attached to this email for you to read before your Discovery Day. It covers how the franchise works, the on-farm processing container, our rearing standards and the support you get from us.
>
> See you on {date_long}.

## 8. Webinar (sent when "Have you watched our Farmers Weekly webinar?" = No, confirmed bookings only)
Subject: `Watch our Farmers Weekly webinar`

> Hi {first},
>
> Here is the recording of our Farmers Weekly webinar on small-scale production versus factory farming. It is a good primer before your Discovery Day and answers many of the questions farmers ask us first.
>
> [Watch the webinar → https://thezeromilesmeatcompany.co.uk/regenerative-farming/]
>
> See you on {date_long}.

## 9. NDA (not sent automatically)

There is no automatic NDA email. Farmers who agree are added to the NDA queue and Harry sends NDAs manually from the exported CSV (SPEC.md section 10a). The confirmation email (1) carries a one-line note instead.

## 10. Waiting list update (sent manually from admin)
Default subject: `An update on your Discovery Day waiting list place`

> Hi {first},
>
> Thanks for your patience on the waiting list for {date}. Places are still available on these Saturdays:
>
> {open_dates}
>
> If one of these suits you, use the button below to move across. Otherwise we'll keep your place on the waiting list and email you if a place opens up.
>
> [Change date → {manage_url}] [Leave waiting list → {manage_url}]

`{open_dates}` is one line per future date with space: `- Saturday, 8 May 2027 (6 left)`.

## Calendar invite (.ics)

```
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//ZMMC//Discovery Day//EN
BEGIN:VEVENT
UID:{booking_id}@thezeromilesmeatcompany.co.uk
DTSTAMP:{utc now}
DTSTART;TZID=Europe/London:{yyyymmdd}T100000
DTEND;TZID=Europe/London:{yyyymmdd}T150000
SUMMARY:ZMMC Discovery Day
LOCATION:Hampton Estate, Surrey
DESCRIPTION:Booking ref {ref}. what3words ///tasteful.measures.asterisk. Wear footwear suitable for foot dipping.
END:VEVENT
END:VCALENDAR
```
Include a VTIMEZONE block for Europe/London, or send times in UTC.
