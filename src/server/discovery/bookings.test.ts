import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays, discoveryWaitlistDates } from "@/db/schema";
import { bookingCutoff, offerHoldHours, reminderDue, remindersAlreadyDue } from "@/lib/discovery";
import { createTestDb } from "@/test/db";

vi.mock("@/lib/env", () => ({ env: () => ({ AUTH_SECRET: "x".repeat(32) }) }));
import {
  type BookingAnswers,
  BookingError,
  ExpiredOfferError,
  acceptOffer,
  book,
  bookingByToken,
  manageToken,
  cancelBooking,
  closeWaitlists,
  closedWaitlistBookingIds,
  declineOffer,
  expireOffer,
  expiredOfferIds,
  moveBooking,
  placesTaken,
} from "./bookings";

let db: Db;
let close: () => Promise<void>;
let days: { id: string; dayDate: string }[];
let n = 0;

/** Early March 2027: every seeded day is open and more than a week away. */
const MARCH = new Date("2027-03-01T09:00:00Z");
const later = (hours: number, from = MARCH) => new Date(from.getTime() + hours * 3_600_000);

function answers(over: Partial<BookingAnswers> = {}): BookingAnswers {
  n += 1;
  return {
    fullName: `Farmer ${n}`,
    email: `farmer${n}@example.com`,
    phone: "07700 900000",
    farmName: "",
    location: "Hampshire",
    postcode: "so20 6ab",
    attending: 2,
    land: "10 to 50",
    enterprise: ["Beef"],
    salesRoutes: ["Farm shop"],
    site: ["Mains water"],
    funding: "Own capital",
    heardVia: "Google",
    readProspectus: true,
    watchedWebinar: true,
    ndaWilling: false,
    needs: "",
    consent: true,
    marketingOptIn: false,
    ...over,
  };
}

async function status(id: string) {
  const [b] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, id));
  return b;
}

async function setCapacity(dayId: string, capacity: number) {
  await db.update(discoveryDays).set({ capacity }).where(eq(discoveryDays.id, dayId));
}

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  days = await db.select({ id: discoveryDays.id, dayDate: discoveryDays.dayDate }).from(discoveryDays).orderBy(asc(discoveryDays.dayDate));
});

beforeEach(async () => {
  await db.delete(discoveryBookings);
  await db.update(discoveryDays).set({ capacity: 15, isOpen: true });
});

afterAll(async () => close());

describe("Discovery Day booking", () => {
  it("has the five 2027 dates", () => {
    expect(days.map((d) => d.dayDate)).toEqual(["2027-04-24", "2027-05-08", "2027-05-22", "2027-06-05", "2027-06-19"]);
  });

  it("1. books a day with space: confirmation plus the prospectus and webinar for No answers, never an NDA email", async () => {
    const r = await book(db, answers({ readProspectus: false, watchedWebinar: false, ndaWilling: true, email: " Jane@Example.com " }), [days[0].id], MARCH);
    expect(r.outcome).toBe("confirmed");
    expect(r.booking).toMatchObject({ status: "confirmed", email: "jane@example.com", postcode: "SO20 6AB", ndaWilling: true });
    expect(r.effects.map((e) => e.kind)).toEqual(["confirmed", "prospectus", "webinar"]);
    expect(r.booking.ref).toMatch(/^[A-Z2-9]{6}$/);
    expect(manageToken(r.booking.id)).toHaveLength(65);
    const yes = await book(db, answers(), [days[0].id], MARCH);
    expect(yes.effects.map((e) => e.kind)).toEqual(["confirmed"]);
  });

  it("2. two bookings at once for the last place: one confirmed, one waiting", async () => {
    await setCapacity(days[0].id, 1);
    const results = await Promise.all([book(db, answers(), [days[0].id], MARCH), book(db, answers(), [days[0].id], MARCH)]);
    expect(results.map((r) => r.outcome).sort()).toEqual(["confirmed", "waitlist"]);
    expect(await placesTaken(db, days[0].id)).toBe(1);
  });

  it("3. waits for several full days in one booking", async () => {
    await setCapacity(days[0].id, 0);
    await setCapacity(days[2].id, 0);
    const r = await book(db, answers(), [days[2].id, days[0].id], MARCH);
    expect(r.outcome).toBe("waitlist");
    expect(r.booking.dayId).toBe(days[0].id);
    const rows = await db.select().from(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, r.booking.id));
    expect(rows.map((w) => w.dayId).sort()).toEqual([days[0].id, days[2].id].sort());
    expect(r.effects).toEqual([{ kind: "waitlisted", bookingId: r.booking.id, dayIds: [days[0].id, days[2].id] }]);
  });

  it("4. a cancelled place goes to the earliest waiting farmer, and the day stays full while the offer stands", async () => {
    await setCapacity(days[0].id, 1);
    const held = await book(db, answers(), [days[0].id], MARCH);
    const first = await book(db, answers(), [days[0].id], later(1));
    const second = await book(db, answers(), [days[0].id], later(2));
    const effects = await cancelBooking(db, held.booking.id, "farmer", later(3));
    expect(effects.map((e) => e.kind)).toEqual(["cancelled", "offered"]);
    expect((await status(first.booking.id)).status).toBe("offered");
    expect((await status(first.booking.id)).offerExpiresAt).toEqual(later(51));
    expect((await status(second.booking.id)).status).toBe("waitlist");
    expect(await placesTaken(db, days[0].id)).toBe(1);
  });

  it("5. a farmer waiting on two days, offered one, is not offered the other at the same time", async () => {
    await setCapacity(days[0].id, 1);
    await setCapacity(days[1].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const b = await book(db, answers(), [days[1].id], MARCH);
    const x = await book(db, answers(), [days[0].id, days[1].id], later(1));
    const y = await book(db, answers(), [days[1].id], later(2));
    await cancelBooking(db, a.booking.id, "farmer", later(3));
    expect((await status(x.booking.id)).status).toBe("offered");
    await cancelBooking(db, b.booking.id, "farmer", later(4));
    expect((await status(x.booking.id)).dayId).toBe(days[0].id);
    expect((await status(y.booking.id)).status).toBe("offered");
  });

  it("6. two places freeing at once where the same farmer is first on both: one offer, the other day to the next farmer", async () => {
    await setCapacity(days[0].id, 1);
    await setCapacity(days[1].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const b = await book(db, answers(), [days[1].id], MARCH);
    const x = await book(db, answers(), [days[0].id, days[1].id], later(1));
    const y = await book(db, answers(), [days[0].id, days[1].id], later(2));
    await Promise.all([cancelBooking(db, a.booking.id, "farmer", later(3)), cancelBooking(db, b.booking.id, "farmer", later(3))]);
    const [sx, sy] = [await status(x.booking.id), await status(y.booking.id)];
    expect([sx.status, sy.status]).toEqual(["offered", "offered"]);
    expect(sx.dayId).not.toBe(sy.dayId);
  });

  it("7. an unanswered offer moves on after 48 hours; the farmer returns to their other day in their original place", async () => {
    await setCapacity(days[0].id, 1);
    await setCapacity(days[1].id, 0);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id, days[1].id], later(1));
    const z = await book(db, answers(), [days[1].id], later(2));
    const y = await book(db, answers(), [days[0].id], later(3));
    await cancelBooking(db, a.booking.id, "farmer", later(4));
    expect((await status(x.booking.id)).status).toBe("offered");
    expect(await expireOffer(db, x.booking.id, later(51))).toEqual([]);
    expect(await expiredOfferIds(db, later(53))).toEqual([x.booking.id]);
    const effects = await expireOffer(db, x.booking.id, later(53));
    expect(effects.map((e) => e.kind)).toEqual(["offer_expired", "offered"]);
    expect(await status(x.booking.id)).toMatchObject({ status: "waitlist", dayId: days[1].id, offerExpiresAt: null });
    expect((await status(y.booking.id)).status).toBe("offered");
    // x joined day 2's list before z, and keeps that place.
    await setCapacity(days[1].id, 1);
    const { offerFreePlaces } = await import("./bookings");
    await offerFreePlaces(db, days[1].id, later(54));
    expect((await status(x.booking.id)).status).toBe("offered");
    expect((await status(z.booking.id)).status).toBe("waitlist");
  });

  it("7b. with no other days left, an expired offer cancels the booking", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    await cancelBooking(db, a.booking.id, "farmer", later(2));
    const effects = await expireOffer(db, x.booking.id, later(60));
    expect(effects).toEqual([{ kind: "offer_expired", bookingId: x.booking.id, dayIds: [days[0].id] }]);
    expect((await status(x.booking.id)).status).toBe("cancelled");
  });

  it("8. an expired offer with nobody else waiting goes back on the booking page", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    await cancelBooking(db, a.booking.id, "farmer", later(2));
    expect(await placesTaken(db, days[0].id)).toBe(1);
    await expireOffer(db, x.booking.id, later(60));
    expect(await placesTaken(db, days[0].id)).toBe(0);
  });

  it("9. accepting after expiry is refused, and the place moves on", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    const y = await book(db, answers(), [days[0].id], later(2));
    await cancelBooking(db, a.booking.id, "farmer", later(3));
    await expect(acceptOffer(db, x.booking.id, later(52))).rejects.toBeInstanceOf(ExpiredOfferError);
    expect((await status(x.booking.id)).status).toBe("cancelled");
    expect((await status(y.booking.id)).status).toBe("offered");
    const ok = await acceptOffer(db, y.booking.id, later(53));
    expect(ok[0].kind).toBe("confirmed");
    expect(await status(y.booking.id)).toMatchObject({ status: "confirmed", offerExpiresAt: null });
    expect(await db.select().from(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, y.booking.id))).toEqual([]);
  });

  it("declining keeps the farmer waiting on their other days, or cancels", async () => {
    await setCapacity(days[0].id, 1);
    await setCapacity(days[1].id, 0);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id, days[1].id], later(1));
    await cancelBooking(db, a.booking.id, "farmer", later(2));
    const effects = await declineOffer(db, x.booking.id, later(3));
    expect(effects[0]).toEqual({ kind: "waitlisted", bookingId: x.booking.id, dayIds: [days[1].id] });
    expect(await status(x.booking.id)).toMatchObject({ status: "waitlist", dayId: days[1].id });
    expect(await placesTaken(db, days[0].id)).toBe(0);
  });

  it("10. the same email cannot hold two active bookings", async () => {
    await book(db, answers({ email: "dup@example.com" }), [days[0].id], MARCH);
    await expect(book(db, answers({ email: "DUP@example.com" }), [days[1].id], MARCH)).rejects.toThrow(
      "This email is already booked on Saturday, 24 April 2027. Use the manage link in your email to change it.",
    );
    await expect(
      db.insert(discoveryBookings).values({ ...(await status((await book(db, answers(), [days[1].id], MARCH)).booking.id)), id: undefined, ref: "ZZZZZZ", email: "dup@example.com" }),
    ).rejects.toThrow();
  });

  it("12. a manage link works only with the right token", async () => {
    const r = await book(db, answers(), [days[0].id], MARCH);
    expect((await bookingByToken(db, manageToken(r.booking.id)))?.id).toBe(r.booking.id);
    expect(await bookingByToken(db, manageToken(r.booking.id).replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(await bookingByToken(db, r.booking.ref)).toBeNull();
  });

  it("moves a confirmed booking and offers the old place on", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    const effects = await moveBooking(db, a.booking.id, days[1].id, "farmer", later(2));
    expect(effects.map((e) => e.kind)).toEqual(["moved", "offered"]);
    expect((await status(a.booking.id)).dayId).toBe(days[1].id);
    expect((await status(x.booking.id)).status).toBe("offered");
    await setCapacity(days[2].id, 0);
    await expect(moveBooking(db, a.booking.id, days[2].id, "farmer", later(3))).rejects.toBeInstanceOf(BookingError);
  });

  it("moves a waiting farmer onto a day with space as a new confirmation", async () => {
    await setCapacity(days[0].id, 0);
    const x = await book(db, answers({ watchedWebinar: false }), [days[0].id], MARCH);
    const effects = await moveBooking(db, x.booking.id, days[1].id, "farmer", later(1));
    expect(effects.map((e) => e.kind)).toEqual(["confirmed", "webinar"]);
    expect(await db.select().from(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, x.booking.id))).toEqual([]);
  });

  it("leaving the waiting list is its own email", async () => {
    await setCapacity(days[0].id, 0);
    const x = await book(db, answers(), [days[0].id], MARCH);
    expect((await cancelBooking(db, x.booking.id, "farmer", later(1)))[0]).toMatchObject({ kind: "left_waitlist", dayIds: [days[0].id] });
  });

  it("closes bookings, joins and offers at the end of the Wednesday before", async () => {
    const lastMinute = new Date("2027-04-21T22:59:00Z"); // 23:59 on Wednesday 21 April, London (BST)
    const tooLate = new Date("2027-04-21T23:00:00Z"); // 00:00 Thursday 22 April
    expect(bookingCutoff("2027-04-24")).toEqual(tooLate);
    await book(db, answers(), [days[0].id], lastMinute);
    await expect(book(db, answers(), [days[0].id], tooLate)).rejects.toThrow("Bookings for that date have closed");
    await setCapacity(days[0].id, 1);
    const x = await book(db, answers(), [days[1].id], lastMinute);
    expect(x.outcome).toBe("confirmed");
  });

  it("no offers inside the cut-off: a place freed then stays free", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    const effects = await cancelBooking(db, a.booking.id, "farmer", new Date("2027-04-22T09:00:00Z"));
    expect(effects.map((e) => e.kind)).toEqual(["cancelled"]);
    expect((await status(x.booking.id)).status).toBe("waitlist");
  });

  it("holds offers for 12 hours inside the final week", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    const now = new Date("2027-04-18T09:00:00Z"); // Sunday before, 6 days out
    await cancelBooking(db, a.booking.id, "farmer", now);
    expect((await status(x.booking.id)).offerExpiresAt).toEqual(later(12, now));
    expect(offerHoldHours({ dayDate: "2027-04-24", startTime: "10:00:00", isOpen: true }, new Date("2027-04-17T09:01:00Z"))).toBe(12);
    expect(offerHoldHours({ dayDate: "2027-04-24", startTime: "10:00:00", isOpen: true }, new Date("2027-04-17T08:59:00Z"))).toBe(48);
  });

  it("takes farmers off a day's waiting list once bookings for it close", async () => {
    await setCapacity(days[0].id, 0);
    await setCapacity(days[1].id, 0);
    const both = await book(db, answers(), [days[0].id, days[1].id], MARCH);
    const one = await book(db, answers(), [days[0].id], MARCH);
    const lastMinute = new Date("2027-04-21T22:59:00Z");
    const closed = new Date("2027-04-21T23:00:00Z");
    expect(await closedWaitlistBookingIds(db, lastMinute)).toEqual([]);
    expect((await closedWaitlistBookingIds(db, closed)).sort()).toEqual([both.booking.id, one.booking.id].sort());

    // Still waiting for 8 May: stays on that list.
    expect(await closeWaitlists(db, both.booking.id, closed)).toEqual([{ kind: "waitlist_closed", bookingId: both.booking.id, dayIds: [days[0].id] }]);
    expect(await status(both.booking.id)).toMatchObject({ status: "waitlist", dayId: days[1].id });
    expect(await db.select().from(discoveryWaitlistDates).where(eq(discoveryWaitlistDates.bookingId, both.booking.id))).toHaveLength(1);

    // Nothing else: the booking ends.
    expect((await closeWaitlists(db, one.booking.id, closed))[0]).toMatchObject({ kind: "waitlist_closed" });
    expect((await status(one.booking.id)).status).toBe("cancelled");

    // Run again: nothing more to do.
    expect(await closedWaitlistBookingIds(db, closed)).toEqual([]);
    expect(await closeWaitlists(db, both.booking.id, closed)).toEqual([]);
  });

  it("a farmer holding an offer keeps it when the day closes", async () => {
    await setCapacity(days[0].id, 1);
    const a = await book(db, answers(), [days[0].id], MARCH);
    const x = await book(db, answers(), [days[0].id], later(1));
    await cancelBooking(db, a.booking.id, "farmer", new Date("2027-04-21T20:00:00Z"));
    expect((await status(x.booking.id)).status).toBe("offered");
    expect(await closeWaitlists(db, x.booking.id, new Date("2027-04-21T23:30:00Z"))).toEqual([]);
    expect((await status(x.booking.id)).status).toBe("offered");
  });

  it("a closed day takes no bookings", async () => {
    await db.update(discoveryDays).set({ isOpen: false }).where(eq(discoveryDays.id, days[0].id));
    await expect(book(db, answers(), [days[0].id], MARCH)).rejects.toThrow("closed");
  });
});

describe("Discovery Day reminders", () => {
  it("sends 14, 7 and 1 day reminders, skipping those already past when the place was confirmed", () => {
    const at = (iso: string) => new Date(`${iso}T09:00:00Z`);
    expect(remindersAlreadyDue("2027-04-24", at("2027-03-01"))).toEqual([]);
    expect(remindersAlreadyDue("2027-04-24", at("2027-04-19"))).toEqual([14, 7]);
    expect(reminderDue("2027-04-24", [], at("2027-04-10"))).toBe(14);
    expect(reminderDue("2027-04-24", [], at("2027-04-09"))).toBeNull();
    expect(reminderDue("2027-04-24", [14], at("2027-04-17"))).toBe(7);
    expect(reminderDue("2027-04-24", [14, 7], at("2027-04-20"))).toBeNull();
    expect(reminderDue("2027-04-24", [14, 7], at("2027-04-23"))).toBe(1);
    expect(reminderDue("2027-04-24", [14], at("2027-04-23"))).toBe(1);
    expect(reminderDue("2027-04-24", [14, 7, 1], at("2027-04-24"))).toBeNull();
    expect(reminderDue("2027-04-24", [], at("2027-04-25"))).toBeNull();
  });
});
