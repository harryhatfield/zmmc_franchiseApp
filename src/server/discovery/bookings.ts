import { randomInt } from "node:crypto";
import { env } from "@/lib/env";
import { bookingIdFromManageToken, manageTokenFor } from "@/lib/manage-token";
import { and, asc, eq, inArray, is, lte, ne, sql } from "drizzle-orm";
import { NeonHttpDatabase } from "drizzle-orm/neon-http";
import type { Db } from "@/db/connect";
import { discoveryBookingEvents, discoveryBookings, discoveryDays, discoveryWaitlistDates } from "@/db/schema";
import { RULES, bookingCutoff, isBookable, offerHoldHours, remindersAlreadyDue } from "@/lib/discovery";
import { addDays, todayInLondon } from "@/lib/dates";
import { isUniqueViolation } from "../data/errors";

/**
 * Discovery Day booking rules (SPEC.md section 6). Every write that changes places runs in one
 * transaction that locks the day rows (in date order), recounts, then writes. Emails are not
 * sent here: each function returns the emails to send once the transaction has committed.
 */

export type Booking = typeof discoveryBookings.$inferSelect;
export type Day = typeof discoveryDays.$inferSelect;

export type EmailKind =
  | "confirmed"
  | "moved"
  | "waitlisted"
  | "offered"
  | "cancelled"
  | "left_waitlist"
  | "offer_expired"
  | "waitlist_closed"
  | "prospectus"
  | "webinar"
  | "reminder";

/** An email to send after commit. `dayIds`: the days it is about, where that is not the booking's day. */
export type EmailEffect = { kind: EmailKind; bookingId: string; dayIds?: string[]; reminderDays?: number };

export type Actor = "farmer" | "system" | `admin:${string}`;

export class BookingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingError";
  }
}

export type BookingAnswers = {
  fullName: string;
  email: string;
  phone: string;
  farmName: string;
  location: string;
  postcode: string;
  attending: number;
  land: string;
  enterprise: string[];
  salesRoutes: string[];
  site: string[];
  funding: string;
  heardVia: string;
  readProspectus: boolean;
  watchedWebinar: boolean;
  ndaWilling: boolean;
  needs: string;
  consent: true;
  marketingOptIn: boolean;
};

type Tx = Db;

/**
 * Run `fn` in a transaction. Neon's HTTP driver (used only from sandboxes that block Postgres
 * TCP) has no interactive transactions: there `fn` runs without one, so locks do not hold.
 * Hostinger uses node-postgres, where they do.
 */
export async function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (is(db, NeonHttpDatabase)) return fn(db);
  return db.transaction((tx) => fn(tx as unknown as Tx));
}

async function logEvent(tx: Tx, bookingId: string, actor: Actor, kind: string, detail: Record<string, unknown> = {}) {
  await tx.insert(discoveryBookingEvents).values({ bookingId, actor, kind, detail });
}

/** Lock day rows in date order (a fixed order, so two transactions never deadlock). */
async function lockDays(tx: Tx, ids: string[]): Promise<Map<string, Day>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await tx.select().from(discoveryDays).where(inArray(discoveryDays.id, unique)).orderBy(asc(discoveryDays.dayDate)).for("update");
  return new Map(rows.map((d) => [d.id, d]));
}

async function lockBooking(tx: Tx, id: string): Promise<Booking | undefined> {
  const [b] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, id)).for("update");
  return b;
}

/** Places taken on a day: confirmed and offered bookings. */
export async function placesTaken(tx: Tx, dayId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(discoveryBookings)
    .where(and(eq(discoveryBookings.dayId, dayId), inArray(discoveryBookings.status, ["confirmed", "offered"])));
  return row?.n ?? 0;
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newRef(): string {
  return Array.from({ length: 6 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");
}

/** A booking's private manage link token. Signed, not stored: see lib/manage-token.ts. */
export function manageToken(bookingId: string): string {
  return manageTokenFor(bookingId, env().AUTH_SECRET);
}

/** The active booking for an email, if any. */
export async function activeBookingFor(db: Db, email: string) {
  const [row] = await db
    .select({ booking: discoveryBookings, dayDate: discoveryDays.dayDate })
    .from(discoveryBookings)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryBookings.dayId))
    .where(and(eq(discoveryBookings.email, email.trim().toLowerCase()), ne(discoveryBookings.status, "cancelled")));
  return row ?? null;
}

/** Checklist emails due when a place is confirmed: the prospectus and webinar for anyone who answered No. */
function checklistEmails(b: Booking): EmailEffect[] {
  const out: EmailEffect[] = [];
  if (!b.readProspectus) out.push({ kind: "prospectus", bookingId: b.id });
  if (!b.watchedWebinar) out.push({ kind: "webinar", bookingId: b.id });
  return out;
}

/**
 * Offer freed places on a day to the waiting list, first come first served. Call with the day
 * row locked. A farmer holding an offer is no longer `waitlist`, so they are never offered two.
 */
async function promote(tx: Tx, day: Day, now: Date, effects: EmailEffect[]) {
  while (isBookable(day, now) && (await placesTaken(tx, day.id)) < day.capacity) {
    const [next] = await tx
      .select({ id: discoveryBookings.id })
      .from(discoveryWaitlistDates)
      .innerJoin(discoveryBookings, eq(discoveryBookings.id, discoveryWaitlistDates.bookingId))
      .where(and(eq(discoveryWaitlistDates.dayId, day.id), eq(discoveryBookings.status, "waitlist")))
      .orderBy(asc(discoveryWaitlistDates.joinedAt), asc(discoveryBookings.createdAt))
      .limit(1)
      .for("update", { of: discoveryBookings, skipLocked: true });
    if (!next) return;
    const hours = offerHoldHours(day, now);
    const expires = new Date(now.getTime() + hours * 3_600_000);
    await tx
      .update(discoveryBookings)
      .set({ status: "offered", dayId: day.id, offerExpiresAt: expires, updatedAt: now })
      .where(eq(discoveryBookings.id, next.id));
    await logEvent(tx, next.id, "system", "offered", { day: day.dayDate, expires: expires.toISOString(), hours });
    effects.push({ kind: "offered", bookingId: next.id });
  }
}

export type BookResult = { booking: Booking; outcome: "confirmed" | "waitlist"; effects: EmailEffect[] };

/**
 * Book one day with space, or join the waiting list for full days. `dayIds`: one day to book,
 * or the full days to wait for. If the one day filled in the meantime, the farmer waits for it.
 */
export async function book(db: Db, answers: BookingAnswers, dayIds: string[], now = new Date()): Promise<BookResult> {
  const email = answers.email.trim().toLowerCase();
  if (!dayIds.length) throw new BookingError("Please choose a Saturday first.");
  const existing = await activeBookingFor(db, email);
  if (existing) throw duplicateError(existing.booking.status, existing.dayDate);
  try {
    return await inTransaction(db, async (tx) => {
      const days = await lockDays(tx, dayIds);
      if (days.size !== new Set(dayIds).size) throw new BookingError("That date is no longer available. Please choose another.");
      const chosen = [...days.values()];
      if (chosen.some((d) => !isBookable(d, now))) throw new BookingError("Bookings for that date have closed. Please choose another.");
      const values = {
        ...answers,
        email,
        postcode: answers.postcode.trim().toUpperCase(),
        ref: newRef(),
        createdAt: now,
        updatedAt: now,
      };
      const effects: EmailEffect[] = [];
      if (chosen.length === 1 && (await placesTaken(tx, chosen[0].id)) < chosen[0].capacity) {
        const day = chosen[0];
        const [b] = await tx
          .insert(discoveryBookings)
          .values({ ...values, status: "confirmed", dayId: day.id, reminderDaysSent: remindersAlreadyDue(day.dayDate, now) })
          .returning();
        await logEvent(tx, b.id, "farmer", "booked", { day: day.dayDate });
        effects.push({ kind: "confirmed", bookingId: b.id }, ...checklistEmails(b));
        return { booking: b, outcome: "confirmed" as const, effects };
      }
      // chosen is in date order: the first waiting day is shown as the booking's date.
      const [b] = await tx.insert(discoveryBookings).values({ ...values, status: "waitlist", dayId: chosen[0].id }).returning();
      await tx.insert(discoveryWaitlistDates).values(chosen.map((d) => ({ bookingId: b.id, dayId: d.id, joinedAt: now })));
      await logEvent(tx, b.id, "farmer", "waitlisted", { days: chosen.map((d) => d.dayDate) });
      effects.push({ kind: "waitlisted", bookingId: b.id, dayIds: chosen.map((d) => d.id) });
      // A chosen day may have had space after all: offer it straight away.
      for (const d of chosen) await promote(tx, d, now, effects);
      const [fresh] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, b.id));
      if (fresh.status === "offered") effects.splice(effects.findIndex((e) => e.kind === "waitlisted"), 1);
      return { booking: fresh, outcome: "waitlist" as const, effects };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const again = await activeBookingFor(db, email);
      if (again) throw duplicateError(again.booking.status, again.dayDate);
    }
    throw error;
  }
}

function duplicateError(status: Booking["status"], dayDate: string) {
  const what = status === "waitlist" ? "on the waiting list for" : "booked on";
  return new BookingError(
    `This email is already ${what} ${new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(`${dayDate}T12:00:00Z`))
      .replace(/^(\w+) /, "$1, ")}. Use the manage link in your email to change it.`,
  );
}

/** The booking for a manage link, or null. */
export async function bookingByToken(db: Db, token: string): Promise<Booking | null> {
  const id = bookingIdFromManageToken(token, env().AUTH_SECRET);
  if (!id) return null;
  const [b] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, id));
  return b ?? null;
}

async function waitingDayIds(tx: Tx, bookingId: string): Promise<string[]> {
  const rows = await tx
    .select({ dayId: discoveryWaitlistDates.dayId })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryWaitlistDates.dayId))
    .where(eq(discoveryWaitlistDates.bookingId, bookingId))
    .orderBy(asc(discoveryDays.dayDate));
  return rows.map((r) => r.dayId);
}

/**
 * An offer declined or expired: the farmer leaves that day's list. With other days still taking
 * bookings they go back to waiting on those, in their original places; otherwise the booking is
 * cancelled. The freed place goes to the next farmer.
 */
async function releaseOffer(tx: Tx, b: Booking, reason: "declined" | "expired", actor: Actor, now: Date, effects: EmailEffect[]) {
  const others = (await waitingDayIds(tx, b.id)).filter((id) => id !== b.dayId);
  const days = await lockDays(tx, [b.dayId, ...others]);
  const offeredDay = days.get(b.dayId)!;
  await tx.delete(discoveryWaitlistDates).where(and(eq(discoveryWaitlistDates.bookingId, b.id), eq(discoveryWaitlistDates.dayId, b.dayId)));
  const remaining = others.filter((id) => isBookable(days.get(id)!, now));
  if (remaining.length) {
    await tx
      .update(discoveryBookings)
      .set({ status: "waitlist", dayId: remaining[0], offerExpiresAt: null, updatedAt: now })
      .where(eq(discoveryBookings.id, b.id));
  } else {
    await tx.delete(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, b.id));
    await tx.update(discoveryBookings).set({ status: "cancelled", offerExpiresAt: null, updatedAt: now }).where(eq(discoveryBookings.id, b.id));
  }
  await logEvent(tx, b.id, actor, reason, { day: offeredDay.dayDate, back_to_waitlist: remaining.length > 0 });
  if (reason === "expired") effects.push({ kind: "offer_expired", bookingId: b.id, dayIds: [b.dayId, ...remaining] });
  else if (remaining.length) effects.push({ kind: "waitlisted", bookingId: b.id, dayIds: remaining });
  else effects.push({ kind: "cancelled", bookingId: b.id, dayIds: [b.dayId] });
  await promote(tx, offeredDay, now, effects);
  // Back on the list: a place may be free on one of their other days.
  for (const id of remaining) await promote(tx, days.get(id)!, now, effects);
}

export async function acceptOffer(db: Db, bookingId: string, now = new Date()): Promise<EmailEffect[]> {
  const result = await inTransaction(db, async (tx) => {
    const b = await lockOffer(tx, bookingId);
    const effects: EmailEffect[] = [];
    if (!b.offerExpiresAt || b.offerExpiresAt.getTime() <= now.getTime()) {
      // Too late: process the expiry (committed with this transaction), then tell the farmer.
      await releaseOffer(tx, b, "expired", "system", now, effects);
      return { expired: true, effects };
    }
    const [day] = await tx.select().from(discoveryDays).where(eq(discoveryDays.id, b.dayId));
    await tx.delete(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, b.id));
    const [done] = await tx
      .update(discoveryBookings)
      .set({ status: "confirmed", offerExpiresAt: null, updatedAt: now, reminderDaysSent: remindersAlreadyDue(day.dayDate, now) })
      .where(eq(discoveryBookings.id, b.id))
      .returning();
    await logEvent(tx, b.id, "farmer", "accepted", { day: day.dayDate });
    effects.push({ kind: "confirmed", bookingId: b.id }, ...checklistEmails(done));
    return { expired: false, effects };
  });
  if (result.expired) throw new ExpiredOfferError(result.effects);
  return result.effects;
}

/** Lock an offered booking with its offered day and waiting days (in date order), then the booking. */
async function lockOffer(tx: Tx, bookingId: string): Promise<Booking> {
  const [peek] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, bookingId));
  if (!peek) throw new BookingError("Booking not found.");
  await lockDays(tx, [peek.dayId, ...(await waitingDayIds(tx, peek.id))]);
  const b = await lockBooking(tx, bookingId);
  if (!b || b.status !== "offered") throw new BookingError("This offer is no longer open.");
  return b;
}

/** Accepting too late: the expiry is processed (and its emails returned) but the farmer is told no. */
export class ExpiredOfferError extends BookingError {
  constructor(readonly effects: EmailEffect[]) {
    super("Sorry, this offer has expired.");
  }
}

export async function declineOffer(db: Db, bookingId: string, now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const b = await lockOffer(tx, bookingId);
    const effects: EmailEffect[] = [];
    await releaseOffer(tx, b, "declined", "farmer", now, effects);
    return effects;
  });
}

/** Process one expired offer. Returns nothing if it was already dealt with. */
export async function expireOffer(db: Db, bookingId: string, now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const [peek] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, bookingId));
    if (!peek || peek.status !== "offered") return [];
    await lockDays(tx, [peek.dayId, ...(await waitingDayIds(tx, peek.id))]);
    const b = await lockBooking(tx, bookingId);
    if (!b || b.status !== "offered" || !b.offerExpiresAt || b.offerExpiresAt.getTime() > now.getTime()) return [];
    const effects: EmailEffect[] = [];
    await releaseOffer(tx, b, "expired", "system", now, effects);
    return effects;
  });
}

/** Ids of offers past their deadline. */
/**
 * Waiting list places for days past their booking cut off (Harry, 16/12/2026: remove them).
 * Returns the bookings still waiting on such a day.
 */
export async function closedWaitlistBookingIds(db: Db, now = new Date()): Promise<string[]> {
  // Only days within the cut off window can have just closed; check each exactly.
  const rows = await db
    .selectDistinct({ id: discoveryWaitlistDates.bookingId, dayDate: discoveryDays.dayDate })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryWaitlistDates.dayId))
    .where(lte(discoveryDays.dayDate, addDays(todayInLondon(now), RULES.cutoffDays)));
  return [...new Set(rows.filter((r) => now.getTime() >= bookingCutoff(r.dayDate).getTime()).map((r) => r.id))];
}

/**
 * Take one farmer off the waiting lists of days that have closed. Still waiting for a later day:
 * they wait on that. Nothing left: the booking is cancelled. An offered farmer keeps the offer.
 */
export async function closeWaitlists(db: Db, bookingId: string, now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (!b || b.status === "cancelled" || b.status === "confirmed") return [];
    const waiting = await waitingDayIds(tx, b.id);
    const days = await lockDays(tx, waiting);
    const closed = waiting.filter((id) => now.getTime() >= bookingCutoff(days.get(id)!.dayDate).getTime() && !(b.status === "offered" && id === b.dayId));
    if (!closed.length) return [];
    await tx.delete(discoveryWaitlistDates).where(and(eq(discoveryWaitlistDates.bookingId, b.id), inArray(discoveryWaitlistDates.dayId, closed)));
    const closedDates = closed.map((id) => days.get(id)!.dayDate);
    if (b.status === "offered") {
      await logEvent(tx, b.id, "system", "waitlist_closed", { days: closedDates, still_waiting: true });
      return [];
    }
    const remaining = waiting.filter((id) => !closed.includes(id));
    if (remaining.length) {
      await tx.update(discoveryBookings).set({ dayId: remaining[0], updatedAt: now }).where(eq(discoveryBookings.id, b.id));
    } else {
      await tx.update(discoveryBookings).set({ status: "cancelled", offerExpiresAt: null, updatedAt: now }).where(eq(discoveryBookings.id, b.id));
    }
    await logEvent(tx, b.id, "system", "waitlist_closed", { days: closedDates, still_waiting: remaining.length > 0 });
    return [{ kind: "waitlist_closed", bookingId: b.id, dayIds: closed }];
  });
}

export async function expiredOfferIds(db: Db, now = new Date()): Promise<string[]> {
  const rows = await db
    .select({ id: discoveryBookings.id })
    .from(discoveryBookings)
    .where(and(eq(discoveryBookings.status, "offered"), lte(discoveryBookings.offerExpiresAt, now)));
  return rows.map((r) => r.id);
}

/** Move a confirmed or waiting farmer to another day with space. The place they leave is offered on. */
export async function moveBooking(db: Db, bookingId: string, toDayId: string, actor: Actor = "farmer", now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const [peek] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, bookingId));
    if (!peek) throw new BookingError("Booking not found.");
    const days = await lockDays(tx, [peek.dayId, toDayId]);
    const b = await lockBooking(tx, bookingId);
    if (!b || (b.status !== "confirmed" && b.status !== "waitlist")) throw new BookingError("This booking can no longer be moved.");
    const to = days.get(toDayId);
    if (!to || (b.status === "confirmed" && to.id === b.dayId)) throw new BookingError("Please choose a different Saturday.");
    if (!isBookable(to, now)) throw new BookingError("Bookings for that date have closed. Please choose another.");
    if ((await placesTaken(tx, to.id)) >= to.capacity) throw new BookingError("Sorry, that Saturday has just filled up. Please choose another.");
    const from = days.get(b.dayId)!;
    await tx.delete(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, b.id));
    const [done] = await tx
      .update(discoveryBookings)
      .set({ status: "confirmed", dayId: to.id, updatedAt: now, reminderDaysSent: remindersAlreadyDue(to.dayDate, now) })
      .where(eq(discoveryBookings.id, b.id))
      .returning();
    await logEvent(tx, b.id, actor, "moved", { from: from.dayDate, to: to.dayDate, was: b.status });
    const effects: EmailEffect[] = [];
    if (b.status === "confirmed") {
      effects.push({ kind: "moved", bookingId: b.id });
      await promote(tx, from, now, effects);
    } else {
      // From the waiting list to a place: the full confirmation, as for a new booking.
      effects.push({ kind: "confirmed", bookingId: b.id }, ...checklistEmails(done));
    }
    return effects;
  });
}

/** Cancel a booking or leave the waiting list. A place given up is offered to the next farmer. */
export async function cancelBooking(db: Db, bookingId: string, actor: Actor = "farmer", now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const [peek] = await tx.select().from(discoveryBookings).where(eq(discoveryBookings.id, bookingId));
    if (!peek) throw new BookingError("Booking not found.");
    const days = await lockDays(tx, [peek.dayId]);
    const b = await lockBooking(tx, bookingId);
    if (!b || b.status === "cancelled") throw new BookingError("This booking is already cancelled.");
    const waiting = b.status === "waitlist" ? await waitingDayIds(tx, b.id) : [];
    await tx.delete(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, b.id));
    await tx.update(discoveryBookings).set({ status: "cancelled", offerExpiresAt: null, updatedAt: now }).where(eq(discoveryBookings.id, b.id));
    const day = days.get(b.dayId)!;
    await logEvent(tx, b.id, actor, "cancelled", { was: b.status, day: day.dayDate });
    const effects: EmailEffect[] = [];
    if (b.status === "waitlist") effects.push({ kind: "left_waitlist", bookingId: b.id, dayIds: waiting });
    else effects.push({ kind: "cancelled", bookingId: b.id, dayIds: [b.dayId] });
    if (b.status === "confirmed" || b.status === "offered") await promote(tx, day, now, effects);
    return effects;
  });
}

/**
 * Offer any free places to waiting farmers: after ZMMC raises a day's capacity or reopens it.
 */
export async function offerFreePlaces(db: Db, dayId: string, now = new Date()): Promise<EmailEffect[]> {
  return inTransaction(db, async (tx) => {
    const days = await lockDays(tx, [dayId]);
    const day = days.get(dayId);
    if (!day) return [];
    const effects: EmailEffect[] = [];
    await promote(tx, day, now, effects);
    return effects;
  });
}

/** Write an event outside a booking change, such as an email sent. */
export async function recordEvent(db: Db, bookingId: string, actor: Actor, kind: string, detail: Record<string, unknown> = {}) {
  await logEvent(db, bookingId, actor, kind, detail);
}
