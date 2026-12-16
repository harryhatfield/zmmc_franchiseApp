import "server-only";
import { after } from "next/server";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { getDb } from "@/db/client";
import { discoveryBookings, discoveryDays } from "@/db/schema";
import { RULES, reminderDue } from "@/lib/discovery";
import { addDays, todayInLondon } from "@/lib/dates";
import { type EmailEffect, closeWaitlists, closedWaitlistBookingIds, expireOffer, expiredOfferIds, recordEvent } from "./bookings";
import { sendDiscoveryEmails } from "./emails";

export type JobResult = { expired: number; waitlistsClosed: number; reminders: number };

/**
 * The scheduled work: expire offers past their deadline (each in its own transaction, the place
 * going to the next farmer), take farmers off the waiting lists of days that have closed, and
 * send the 14, 7 and 1 day reminders. Run every 15 minutes by the
 * timer calling /api/cron/discovery, and after page loads on the booking site and admin.
 */
export async function runDiscoveryJobs(db: Db, now = new Date()): Promise<JobResult> {
  let expired = 0;
  for (const id of await expiredOfferIds(db, now)) {
    const effects = await expireOffer(db, id, now);
    if (effects.length) expired += 1;
    await sendDiscoveryEmails(db, effects);
  }
  let waitlistsClosed = 0;
  for (const id of await closedWaitlistBookingIds(db, now)) {
    const effects = await closeWaitlists(db, id, now);
    if (effects.length) waitlistsClosed += 1;
    await sendDiscoveryEmails(db, effects);
  }
  const reminders = await sendReminders(db, now);
  return { expired, waitlistsClosed, reminders };
}

async function sendReminders(db: Db, now: Date): Promise<number> {
  const today = todayInLondon(now);
  const furthest = Math.max(...RULES.reminderDays);
  const candidates = await db
    .select({ id: discoveryBookings.id, sent: discoveryBookings.reminderDaysSent, dayDate: discoveryDays.dayDate })
    .from(discoveryBookings)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryBookings.dayId))
    .where(
      and(eq(discoveryBookings.status, "confirmed"), gte(discoveryDays.dayDate, today), lte(discoveryDays.dayDate, addDays(today, furthest))),
    );
  let sent = 0;
  for (const c of candidates) {
    const n = reminderDue(c.dayDate, c.sent, now);
    if (n === null) continue;
    // Claim it: mark this and any earlier (further out) reminder as sent, unless another run has.
    const mark = RULES.reminderDays.filter((d) => d >= n);
    const [claimed] = await db
      .update(discoveryBookings)
      .set({ reminderDaysSent: sql`(select array_agg(distinct x order by x) from unnest(${discoveryBookings.reminderDaysSent} || ${`{${mark.join(",")}}`}::smallint[]) as x)` })
      .where(and(eq(discoveryBookings.id, c.id), eq(discoveryBookings.status, "confirmed"), sql`not (${n}::smallint = any(${discoveryBookings.reminderDaysSent}))`))
      .returning({ id: discoveryBookings.id });
    if (!claimed) continue;
    const effect: EmailEffect = { kind: "reminder", bookingId: c.id, reminderDays: n };
    await sendDiscoveryEmails(db, [effect]);
    await recordEvent(db, c.id, "system", "reminder", { days_before: n });
    sent += 1;
  }
  return sent;
}

let lastKick = 0;

/**
 * Run the jobs after the response, at most once a minute per server: a backstop for the timer,
 * so an expired offer moves on as soon as anyone opens the booking site or the admin.
 */
export function kickDiscoveryJobs() {
  const now = Date.now();
  if (now - lastKick < 60_000) return;
  lastKick = now;
  after(async () => {
    try {
      await runDiscoveryJobs(getDb());
    } catch (error) {
      console.error("Discovery Day jobs failed", error);
    }
  });
}
