import "server-only";
import { createElement } from "react";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays, discoveryWaitlistDates } from "@/db/schema";
import DiscoveryDayEmail, { type DiscoveryButton, type DiscoveryEmailProps } from "@/emails/DiscoveryDay";
import {
  DISCOVERY,
  RULES,
  attendingLabel,
  dateList,
  dateLong,
  dateShort,
  firstName,
  formatDeadline,
  timeRange,
} from "@/lib/discovery";
import { sendEmail } from "@/lib/email/send";
import { type Actor, type Booking, type Day, type EmailEffect, manageToken, recordEvent } from "./bookings";
import { calendarInvite } from "./ics";
import { adminBookingUrl, assetUrl, bookUrl, manageUrl } from "./urls";

export type ComposedEmail = {
  subject: string;
  props: DiscoveryEmailProps;
  attachments: { filename: string; content: Buffer; contentType?: string }[];
};

type Context = { booking: Booking; day: Day; days: Day[]; otherWaitingDays: Day[] };

function detailsBox(b: Booking, day: Day): string[] {
  return [
    dateLong(day.dayDate),
    timeRange(day.startTime, day.endTime),
    day.venue,
    `what3words: ${day.what3words}`,
    ...(day.directions.trim() ? [day.directions.trim()] : []),
    `${attendingLabel(b.attending)} attending`,
    `Booking ref: ${b.ref}`,
  ];
}

const farmNotes = { biosecurity: DISCOVERY.biosecurity, workingFarm: DISCOVERY.workingFarm };

/**
 * The subject, content and attachments of one email. Copy from EMAILS.md; the reminders,
 * "left the waiting list" and "waiting list has closed" copy are new (not in the handoff), for Harry to check.
 */
export function composeEmail(effect: EmailEffect, ctx: Context): ComposedEmail | null {
  const { booking: b, day } = ctx;
  const manage = manageUrl(manageToken(b.id));
  const base = { logoUrl: assetUrl("/discovery/lockup.png"), first: firstName(b.fullName), contact: DISCOVERY.contact, privacyUrl: DISCOVERY.privacyUrl };
  const placeButtons: DiscoveryButton[] = [
    { label: "Reschedule", href: manage },
    { label: "Cancel booking", href: manage, alt: true },
  ];
  const waitButtons: DiscoveryButton[] = [
    { label: "Change date", href: manage },
    { label: "Leave waiting list", href: manage, alt: true },
  ];
  const bookAgain: DiscoveryButton[] = [{ label: "Book another date", href: bookUrl() }];
  const hours = `${b.offerExpiresAt ? Math.round((b.offerExpiresAt.getTime() - b.updatedAt.getTime()) / 3_600_000) : RULES.offerHours} hours`;
  const ics = () => [{ filename: "zmmc-discovery-day.ics", content: Buffer.from(calendarInvite(b, day)), contentType: "text/calendar; charset=utf-8" }];
  const waitingDates = ctx.days.map((d) => d.dayDate);

  switch (effect.kind) {
    case "confirmed":
      return {
        subject: `Your Discovery Day place is confirmed: ${dateShort(day.dayDate)}`,
        attachments: ics(),
        props: {
          ...base,
          preview: `Your place on ${dateLong(day.dayDate)} is confirmed.`,
          intro: ["Thanks for booking. Your place on a ZMMC Discovery Day is confirmed."],
          details: detailsBox(b, day),
          body: [
            "On the day you'll see the on-farm processing container working, walk the chicken tractors and have time to ask the founders anything about running a franchise.",
            ...(b.ndaWilling
              ? ["Thanks for agreeing to sign our NDA. We will send it to you separately to sign before the day, so we can take you through the franchise figures."]
              : []),
          ],
          farmNotes,
          beforeButtons: [
            "A calendar invite is attached so you can add the day to your diary.",
            "Plans change. If you can no longer make it, please use the buttons below so we can offer your place to another farm.",
          ],
          buttons: placeButtons,
        },
      };
    case "moved":
      return {
        subject: `Discovery Day moved to ${dateShort(day.dayDate)}`,
        attachments: ics(),
        props: {
          ...base,
          preview: `Your booking is now on ${dateLong(day.dayDate)}.`,
          intro: ["No problem, we've moved your booking. Here are your new details."],
          details: detailsBox(b, day),
          farmNotes,
          beforeButtons: ["A calendar invite is attached so you can add the day to your diary."],
          buttons: placeButtons,
        },
      };
    case "cancelled":
      return {
        subject: "Discovery Day booking cancelled",
        attachments: [],
        props: {
          ...base,
          preview: `Your booking for ${dateLong(day.dayDate)} has been cancelled.`,
          intro: [
            `Your booking for ${dateLong(day.dayDate)} has been cancelled and your place released.`,
            "If you'd like to come along on another Saturday, you can book again at any time.",
          ],
          buttons: bookAgain,
        },
      };
    case "left_waitlist":
      return {
        subject: "You've left the Discovery Day waiting list",
        attachments: [],
        props: {
          ...base,
          preview: "You've been taken off the waiting list.",
          intro: [
            `You've been taken off the waiting list${waitingDates.length ? ` for ${dateList(waitingDates)}` : ""}.`,
            "If you'd like to come along on another Saturday, you can book again at any time.",
          ],
          buttons: bookAgain,
        },
      };
    case "waitlisted": {
      const several = waitingDates.length > 1;
      return {
        subject: "You're on the Discovery Day waiting list",
        attachments: [],
        props: {
          ...base,
          preview: "We've added you to the waiting list.",
          intro: [
            several
              ? `Thanks for your interest. Those dates are fully booked, so we've added you to the waiting list for ${dateList(waitingDates)}. Places are offered first come, first served, and you'll get the first of these dates where one opens up.`
              : `Thanks for your interest. ${dateLong(waitingDates[0] ?? day.dayDate)} is fully booked, so we've added you to the waiting list.`,
            `If a place opens up we'll email you and hold it for ${RULES.offerHours} hours while you accept. If you'd rather pick a date with space, or leave the list, use the buttons below.`,
          ],
          buttons: waitButtons,
        },
      };
    }
    case "offered": {
      if (b.status !== "offered" || !b.offerExpiresAt) return null;
      const others = ctx.otherWaitingDays.length > 0;
      return {
        subject: `A Discovery Day place is available: please accept within ${hours}`,
        attachments: [],
        props: {
          ...base,
          preview: `A place on ${dateLong(day.dayDate)} is being held for you.`,
          intro: ["Good news. A place has come free and we're holding it for you."],
          details: detailsBox(b, day),
          body: [
            { strong: `Please accept by ${formatDeadline(b.offerExpiresAt)}.` },
            `If we don't hear from you within ${hours}, the place will go to the next farm on the waiting list${others ? " and you'll stay on the waiting list for your other dates" : ""}.`,
          ],
          buttons: [
            { label: "Accept my place", href: manage },
            { label: "Decline", href: manage, alt: true },
          ],
        },
      };
    }
    case "waitlist_closed": {
      const when = dateList(waitingDates);
      const still = b.status === "waitlist" ? [day.dayDate, ...ctx.otherWaitingDays.map((d) => d.dayDate)] : [];
      return {
        subject: "The Discovery Day waiting list has closed",
        attachments: [],
        props: {
          ...base,
          preview: `No place came up on ${when}.`,
          intro: still.length
            ? [
                `Sorry, no place came up on ${when}, and bookings for it have now closed, so we've taken you off its waiting list.`,
                `You're still on the waiting list for ${dateList(still)}. We'll email you if a place opens up.`,
              ]
            : [
                `Sorry, no place came up on ${when}, and bookings for it have now closed, so we've taken you off the waiting list.`,
                "If you'd still like to come along on another Saturday, you can book again at any time.",
              ],
          buttons: still.length ? waitButtons : bookAgain,
        },
      };
    }
    case "offer_expired": {
      const [expiredDay, ...stillWaiting] = ctx.days;
      const when = dateLong((expiredDay ?? day).dayDate);
      const intro = `We held a place for you on ${when}, but didn't hear back in time, so it has gone to the next farm.`;
      return stillWaiting.length && b.status !== "cancelled"
        ? {
            subject: "Your Discovery Day offer has expired",
            attachments: [],
            props: {
              ...base,
              preview: "Your offer has expired. You're still on the waiting list.",
              intro: [`${intro} You're still on the waiting list for ${dateList(stillWaiting.map((d) => d.dayDate))}.`],
              buttons: [{ label: "Manage my booking", href: manage }],
            },
          }
        : {
            subject: "Your Discovery Day offer has expired",
            attachments: [],
            props: {
              ...base,
              preview: "Your offer has expired.",
              intro: [`${intro} If you'd still like to come, you can book another date at any time.`],
              buttons: bookAgain,
            },
          };
    }
    case "prospectus":
      return {
        subject: "Your ZMMC Franchise Prospectus",
        attachments: [],
        props: {
          ...base,
          preview: "Download our Franchise Prospectus before your Discovery Day.",
          intro: [
            "Here is our Franchise Prospectus to read before your Discovery Day. It covers how the franchise works, the on-farm processing container, our rearing standards and the support you get from us.",
          ],
          buttons: [{ label: "Download the prospectus", href: DISCOVERY.prospectusUrl }],
          after: [`See you on ${dateLong(day.dayDate)}.`],
        },
      };
    case "webinar":
      return {
        subject: "Watch our Farmers Weekly webinar",
        attachments: [],
        props: {
          ...base,
          preview: "The recording of our Farmers Weekly webinar.",
          intro: [
            "Here is the recording of our Farmers Weekly webinar on small-scale production versus factory farming. It is a good primer before your Discovery Day and answers many of the questions farmers ask us first.",
          ],
          buttons: [{ label: "Watch the webinar", href: DISCOVERY.webinarUrl }],
          after: [`See you on ${dateLong(day.dayDate)}.`],
        },
      };
    case "reminder": {
      const n = effect.reminderDays ?? 0;
      const when = n === 1 ? "tomorrow" : n === 7 ? "in a week" : `in ${n} days`;
      return {
        subject: `Your Discovery Day is ${when}: ${dateShort(day.dayDate)}`,
        attachments: [],
        props: {
          ...base,
          preview: `A reminder: your Discovery Day is ${when}.`,
          intro: [`A reminder that your ZMMC Discovery Day is ${when}. We're looking forward to seeing you.`],
          details: detailsBox(b, day),
          farmNotes,
          beforeButtons: [
            n === 1
              ? "If you can no longer make it, please cancel below so we know not to expect you."
              : "Plans change. If you can no longer make it, please use the buttons below so we can offer your place to another farm.",
          ],
          buttons: n === 1 ? [{ label: "Cancel booking", href: manage, alt: true }] : placeButtons,
        },
      };
    }
  }
}

async function contextFor(db: Db, effect: EmailEffect): Promise<Context | null> {
  const [booking] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, effect.bookingId));
  if (!booking) return null;
  const [day] = await db.select().from(discoveryDays).where(eq(discoveryDays.id, booking.dayId));
  // Days named by the effect, in the order given (the expired day first).
  const named = effect.dayIds?.length ? await db.select().from(discoveryDays).where(inArray(discoveryDays.id, effect.dayIds)) : [];
  const days = (effect.dayIds ?? []).map((id) => named.find((d) => d.id === id)!).filter(Boolean);
  const otherWaitingDays = await db
    .select({ day: discoveryDays })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryWaitlistDates.dayId))
    .where(and(eq(discoveryWaitlistDates.bookingId, booking.id), sql`${discoveryWaitlistDates.dayId} <> ${booking.dayId}`))
    .orderBy(asc(discoveryDays.dayDate));
  return { booking, day, days, otherWaitingDays: otherWaitingDays.map((r) => r.day) };
}

/** The note to ZMMC that a farmer has a confirmed place. Replies go to the farmer. */
export function composeTeamNotice(ctx: Context): ComposedEmail {
  const { booking: b, day } = ctx;
  const yesNo = (v: boolean) => (v ? "Yes" : "No");
  return {
    subject: `New Discovery Day booking: ${b.fullName}, ${dateShort(day.dayDate)}`,
    attachments: [],
    props: {
      logoUrl: assetUrl("/discovery/lockup.png"),
      first: "ZMMC team",
      contact: DISCOVERY.contact,
      preview: `${b.fullName} has a place on ${dateLong(day.dayDate)}.`,
      intro: [`${b.fullName} has a confirmed place on a Discovery Day. Reply to this email to write to them.`],
      details: [
        dateLong(day.dayDate),
        `${attendingLabel(b.attending)} attending`,
        `Booking ref: ${b.ref}`,
        `Name: ${b.fullName}`,
        ...(b.farmName.trim() ? [`Farm: ${b.farmName.trim()}`] : []),
        `Email: ${b.email}`,
        `Phone: ${b.phone}`,
        `Location: ${b.location}, ${b.postcode}`,
      ],
      body: [
        `Land: ${b.land}`,
        `Enterprise: ${b.enterprise.join(", ")}`,
        `Sells through: ${b.salesRoutes.join(", ")}`,
        `Site: ${b.site.join(", ")}`,
        `Funding: ${b.funding}`,
        `Heard about us: ${b.heardVia}`,
        `Read the prospectus: ${yesNo(b.readProspectus)}. Watched the webinar: ${yesNo(b.watchedWebinar)}. Happy to sign an NDA: ${yesNo(b.ndaWilling)}.`,
        ...(b.needs.trim() ? [`Needs on the day: ${b.needs.trim()}`] : []),
      ],
      buttons: [{ label: "Open the booking", href: adminBookingUrl(b.id) }],
    },
  };
}

/**
 * Send the emails a booking change produced, after its transaction has committed. Each send,
 * skip or failure is written to the booking's events. Never throws.
 */
export async function sendDiscoveryEmails(db: Db, effects: EmailEffect[]): Promise<void> {
  for (const effect of effects) {
    try {
      const ctx = await contextFor(db, effect);
      if (!ctx) continue;
      const email = composeEmail(effect, ctx);
      if (!email) {
        await recordEvent(db, effect.bookingId, "system", "email_skipped", { email: effect.kind, reason: "No longer applies" });
        continue;
      }
      const sent = await sendEmail({
        to: ctx.booking.email,
        from: DISCOVERY.from,
        replyTo: DISCOVERY.replyTo,
        subject: email.subject,
        react: createElement(DiscoveryDayEmail, email.props),
        attachments: email.attachments,
      });
      await recordEvent(db, effect.bookingId, "system", "email_sent", { email: effect.kind, subject: email.subject, id: sent.id });
      if (effect.kind === "confirmed") await sendTeamNotice(db, ctx);
    } catch (error) {
      console.error(`Discovery Day email ${effect.kind} for ${effect.bookingId} failed`, error);
      await recordEvent(db, effect.bookingId, "system", "email_failed", { email: effect.kind, error: String(error).slice(0, 300) }).catch(() => {});
    }
  }
}

/** Tell ZMMC about a confirmed place. A failure is recorded and never stops the farmer's emails. */
async function sendTeamNotice(db: Db, ctx: Context): Promise<void> {
  try {
    const email = composeTeamNotice(ctx);
    const sent = await sendEmail({
      to: DISCOVERY.bookingAlerts,
      from: DISCOVERY.from,
      replyTo: ctx.booking.email,
      subject: email.subject,
      react: createElement(DiscoveryDayEmail, email.props),
    });
    await recordEvent(db, ctx.booking.id, "system", "email_sent", { email: "team_notice", subject: email.subject, id: sent.id });
  } catch (error) {
    console.error(`Discovery Day team notice for ${ctx.booking.id} failed`, error);
    await recordEvent(db, ctx.booking.id, "system", "email_failed", { email: "team_notice", error: String(error).slice(0, 300) }).catch(() => {});
  }
}

/* Waiting list update, written and sent by ZMMC from the admin (EMAILS.md section 10). */

export type WaitlistRecipient = Pick<Booking, "id" | "fullName" | "email" | "dayId"> & { waitingDates: string[]; dayDate: string };
export type OpenDay = { dayDate: string; left: number };

/** Fill {first}, {date} and {open_dates}. */
export function fillWaitlistText(text: string, r: WaitlistRecipient, open: readonly OpenDay[]): string {
  const dates = r.waitingDates.length ? r.waitingDates : [r.dayDate];
  const openLines = open.length ? open.map((d) => `- ${dateLong(d.dayDate)} (${d.left} left)`).join("\n") : "(no dates have space at the moment)";
  return text.replace(/\{first\}/g, firstName(r.fullName)).replace(/\{date\}/g, dateList(dates)).replace(/\{open_dates\}/g, openLines);
}

export function composeWaitlistEmail(subject: string, body: string, r: WaitlistRecipient, open: readonly OpenDay[]): ComposedEmail {
  const manage = manageUrl(manageToken(r.id));
  // The template greets the farmer itself, so drop a greeting line someone typed.
  const text = fillWaitlistText(body, r, open)
    .replace(/\r\n/g, "\n")
    .replace(/^\s*(hi|hello|dear)\b[^\n]*\n+/i, "")
    .trim();
  const paragraphs = text.split(/\n{2,}/).map((para) => para.trim()).filter(Boolean);
  return {
    subject: fillWaitlistText(subject, r, open).replace(/\s+/g, " ").trim(),
    attachments: [],
    props: {
      preview: paragraphs[0]?.slice(0, 120) ?? "",
      logoUrl: assetUrl("/discovery/lockup.png"),
      first: firstName(r.fullName),
      contact: DISCOVERY.contact,
      privacyUrl: DISCOVERY.privacyUrl,
      intro: paragraphs,
      buttons: [
        { label: "Change date", href: manage },
        { label: "Leave waiting list", href: manage, alt: true },
      ],
    },
  };
}

/**
 * Send the update to each farmer, one at a time (Resend allows a few a second), recording
 * each send on the booking and setting the last waiting list email time.
 */
export async function sendWaitlistEmails(
  db: Db,
  recipients: readonly WaitlistRecipient[],
  subject: string,
  body: string,
  open: readonly OpenDay[],
  actor: Actor,
): Promise<{ sent: number; failed: string[] }> {
  let sent = 0;
  const failed: string[] = [];
  for (const [i, r] of recipients.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 600));
    const email = composeWaitlistEmail(subject, body, r, open);
    try {
      const result = await sendEmail({
        to: r.email,
        from: DISCOVERY.from,
        replyTo: DISCOVERY.replyTo,
        subject: email.subject,
        react: createElement(DiscoveryDayEmail, email.props),
      });
      await db.update(discoveryBookings).set({ lastWaitlistEmailAt: new Date() }).where(eq(discoveryBookings.id, r.id));
      await recordEvent(db, r.id, actor, "waitlist_email", { subject: email.subject, id: result.id });
      sent += 1;
    } catch (error) {
      console.error(`Waiting list email to ${r.id} failed`, error);
      await recordEvent(db, r.id, actor, "email_failed", { email: "waitlist_update", error: String(error).slice(0, 300) }).catch(() => {});
      failed.push(r.fullName);
    }
  }
  return { sent, failed };
}
