import "server-only";
import { createElement } from "react";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays, discoverySettings, discoveryWaitlistDates } from "@/db/schema";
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
import { getUploads, isStorageConfigured } from "@/lib/storage";
import { type Booking, type Day, type EmailEffect, recordEvent } from "./bookings";
import { calendarInvite } from "./ics";
import { assetUrl, bookUrl, manageUrl } from "./urls";

export type ComposedEmail = {
  subject: string;
  props: DiscoveryEmailProps;
  attachments: { filename: string; content: Buffer; contentType?: string }[];
};

type Context = { booking: Booking; day: Day; days: Day[]; otherWaitingDays: Day[]; prospectus: Buffer | null };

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
 * The subject, content and attachments of one email. Copy from EMAILS.md; the reminders and
 * "left the waiting list" copy are new (not in the handoff), for Harry to check.
 */
export function composeEmail(effect: EmailEffect, ctx: Context): ComposedEmail | null {
  const { booking: b, day } = ctx;
  const manage = manageUrl(b.manageToken);
  const base = { logoUrl: assetUrl("/discovery/lockup.png"), first: firstName(b.fullName), contact: DISCOVERY.contact };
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
      if (!ctx.prospectus) return null;
      return {
        subject: "Your ZMMC Franchise Prospectus",
        attachments: [{ filename: DISCOVERY.prospectusFileName, content: ctx.prospectus, contentType: "application/pdf" }],
        props: {
          ...base,
          preview: "Our Franchise Prospectus is attached.",
          intro: [
            "Our Franchise Prospectus is attached to this email for you to read before your Discovery Day. It covers how the franchise works, the on-farm processing container, our rearing standards and the support you get from us.",
            `See you on ${dateLong(day.dayDate)}.`,
          ],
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

/** The stored Franchise Prospectus PDF, or null if ZMMC has not uploaded it. */
export async function loadProspectus(db: Db): Promise<Buffer | null> {
  const [s] = await db.select().from(discoverySettings).limit(1);
  if (!s?.prospectusKey || !isStorageConfigured()) return null;
  const file = await getUploads().download(s.prospectusKey);
  return Buffer.from(await file.arrayBuffer());
}

async function contextFor(db: Db, effect: EmailEffect, prospectus: Buffer | null): Promise<Context | null> {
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
  return { booking, day, days, otherWaitingDays: otherWaitingDays.map((r) => r.day), prospectus };
}

/**
 * Send the emails a booking change produced, after its transaction has committed. Each send,
 * skip or failure is written to the booking's events. Never throws.
 */
export async function sendDiscoveryEmails(db: Db, effects: EmailEffect[]): Promise<void> {
  let prospectus: Buffer | null | undefined;
  for (const effect of effects) {
    try {
      if (effect.kind === "prospectus" && prospectus === undefined) prospectus = await loadProspectus(db).catch(() => null);
      const ctx = await contextFor(db, effect, prospectus ?? null);
      if (!ctx) continue;
      const email = composeEmail(effect, ctx);
      if (!email) {
        await recordEvent(db, effect.bookingId, "system", "email_skipped", {
          email: effect.kind,
          reason: effect.kind === "prospectus" ? "No prospectus uploaded yet" : "No longer applies",
        });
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
    } catch (error) {
      console.error(`Discovery Day email ${effect.kind} for ${effect.bookingId} failed`, error);
      await recordEvent(db, effect.bookingId, "system", "email_failed", { email: effect.kind, error: String(error).slice(0, 300) }).catch(() => {});
    }
  }
}
