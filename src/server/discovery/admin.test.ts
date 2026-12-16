import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookingEvents, discoveryBookings, discoveryDays, users } from "@/db/schema";
import { ForbiddenError } from "@/server/data/errors";
import type { Actor as StaffActor } from "@/server/permissions";

const staff: StaffActor = { userId: "u1", role: "zmmc_ops", farmId: null };

const sent: { to: string; subject: string; text: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ NEXT_PUBLIC_APP_URL: "https://staging.zmmc.co.uk", AUTH_SECRET: "x".repeat(32) }) }));
vi.mock("@/lib/email/send", async () => {
  const { render } = await import("@react-email/render");
  return {
    sendEmail: async (input: { to: string; subject: string; react: React.ReactElement }) => {
      sent.push({ to: input.to, subject: input.subject, text: await render(input.react, { plainText: true }) });
      return { id: "test", logged: true };
    },
  };
});

const { book, cancelBooking, manageToken } = await import("./bookings");
const admin = await import("./admin");
const { sendWaitlistEmails } = await import("./emails");
const { createTestDb } = await import("@/test/db");

let db: Db;
let close: () => Promise<void>;
let days: { id: string; dayDate: string }[];
let n = 0;
const now = new Date("2027-03-01T09:00:00Z");

function answers(over: Record<string, unknown> = {}) {
  n += 1;
  return {
    fullName: `Farmer ${n} Smith`,
    email: `farmer${n}@example.com`,
    phone: "07700 900000",
    farmName: "",
    location: "Kent",
    postcode: "TN27 0DH",
    attending: 2,
    land: "50 to 200",
    enterprise: ["Sheep"],
    salesRoutes: ["Butcher"],
    site: ["Not sure"],
    funding: "Not sure yet",
    heardVia: "Farmers Weekly",
    readProspectus: true,
    watchedWebinar: true,
    ndaWilling: false,
    needs: "",
    consent: true as const,
    marketingOptIn: false,
    ...over,
  };
}

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await db.insert(users).values({ id: "u1", email: "ops@example.com", role: "zmmc_ops", name: "Ops" });
  days = await db.select({ id: discoveryDays.id, dayDate: discoveryDays.dayDate }).from(discoveryDays).orderBy(asc(discoveryDays.dayDate));
});
beforeEach(async () => {
  sent.length = 0;
  await db.delete(discoveryBookings);
  await db.update(discoveryDays).set({ capacity: 15, isOpen: true });
});
afterAll(async () => close());

describe("NDA queue", () => {
  it("spec test 13: only confirmed or offered farmers who said Yes and are not sent, in exactly four columns; marking removes them", async () => {
    await db.update(discoveryDays).set({ capacity: 1 }).where(eq(discoveryDays.id, days[0].id));
    const a = await book(db, answers({ fullName: "Ann Able", ndaWilling: true }), [days[0].id], now);
    await book(db, answers({ fullName: "Ben No", ndaWilling: false }), [days[1].id], now);
    const waiting = await book(db, answers({ fullName: "Cat Waiting", ndaWilling: true }), [days[0].id], now);
    expect(waiting.outcome).toBe("waitlist");
    const cancelled = await book(db, answers({ fullName: "Dan Gone", ndaWilling: true }), [days[2].id], now);
    await cancelBooking(db, cancelled.booking.id, "farmer", now);
    const e = await book(db, answers({ fullName: "Eve, Comma", ndaWilling: true }), [days[1].id], now);

    const queue = await admin.ndaQueue(db, staff);
    expect(queue.map((q) => q.fullName)).toEqual(["Ann Able", "Eve, Comma"]);
    expect(admin.ndaCsv(queue)).toBe(
      "Disclosee name,Disclosee email,Discloser name,Discloser email\r\n" +
        `Ann Able,${a.booking.email},Harry Hatfield,harry@thezeromilesmeatcompany.co.uk\r\n` +
        `"Eve, Comma",${e.booking.email},Harry Hatfield,harry@thezeromilesmeatcompany.co.uk\r\n`,
    );

    // Cat is offered Ann's place when Ann cancels: offered farmers appear once they hold a place.
    expect(await admin.markNdasSent(db, staff, [a.booking.id], now)).toBe(1);
    await cancelBooking(db, a.booking.id, "farmer", now);
    expect((await admin.ndaQueue(db, staff)).map((q) => q.fullName)).toEqual(["Cat Waiting", "Eve, Comma"]);

    // Marking only touches the listed farmers who still qualify.
    expect(await admin.markNdasSent(db, staff, [e.booking.id, a.booking.id], now)).toBe(1);
    expect((await admin.ndaQueue(db, staff)).map((q) => q.fullName)).toEqual(["Cat Waiting"]);
    const [row] = await admin.listBookings(db, staff, { q: "eve" });
    expect(admin.ndaLabel(row)).toBe("Yes, sent 01/03/2027");

    await admin.clearNdaSent(db, staff, e.booking.id);
    expect((await admin.ndaQueue(db, staff)).map((q) => q.fullName)).toEqual(["Cat Waiting", "Eve, Comma"]);
  });
});

describe("bookings table", () => {
  it("filters by a date including anyone waiting for it, by status and by search", async () => {
    await db.update(discoveryDays).set({ capacity: 0 }).where(eq(discoveryDays.id, days[1].id));
    await book(db, answers({ fullName: "On First" }), [days[0].id], now);
    await book(db, answers({ fullName: "Waits Second", postcode: "SO20 6AB" }), [days[1].id], now);
    const byDay = await admin.listBookings(db, staff, { dayId: days[1].id });
    expect(byDay.map((b) => b.fullName)).toEqual(["Waits Second"]);
    expect(byDay[0].waitingDates).toEqual(["2027-05-08"]);
    expect(byDay[0].latestUpdate).toBe("Joined the waiting list for Saturday, 8 May 2027");
    expect((await admin.listBookings(db, staff, { status: "confirmed" })).map((b) => b.fullName)).toEqual(["On First"]);
    expect((await admin.listBookings(db, staff, { q: "so20" })).map((b) => b.fullName)).toEqual(["Waits Second"]);
    expect(await admin.listBookings(db, staff, { q: "100%_" })).toEqual([]);
  });

  it("CSV has the spec's columns in order", async () => {
    await book(db, answers({ fullName: "=Sneaky", enterprise: ["Sheep", "Beef"] }), [days[0].id], now);
    const csv = admin.bookingsCsv(await admin.listBookings(db, staff));
    const [head, row] = csv.split("\r\n");
    expect(head).toBe(admin.CSV_COLUMNS.join(","));
    expect(head.split(",")).toHaveLength(26);
    expect(row).toContain("'=Sneaky");
    expect(row).toContain('"Sheep, Beef"');
    expect(row).toContain('"Saturday, 24 April 2027",Confirmed');
  });
});

describe("dates", () => {
  it("raising capacity offers the free place to the waiting list", async () => {
    await db.update(discoveryDays).set({ capacity: 1 }).where(eq(discoveryDays.id, days[0].id));
    await book(db, answers(), [days[0].id], now);
    const w = await book(db, answers(), [days[0].id], now);
    const tile = (await admin.dayTiles(db, staff)).find((t) => t.id === days[0].id)!;
    expect(tile).toMatchObject({ taken: 1, people: 2, waiting: 1 });
    const effects = await admin.updateDay(
      db,
      staff,
      days[0].id,
      { capacity: 2, isOpen: true, venue: "Hampton Estate, Surrey", what3words: "///a.b.c", directions: "", startTime: "10:00", endTime: "15:00" },
      now,
    );
    expect(effects).toEqual([{ kind: "offered", bookingId: w.booking.id }]);
    const [b] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, w.booking.id));
    expect(b.status).toBe("offered");
  });

  it("adding a date that exists is refused", async () => {
    await expect(admin.addDay(db, staff, days[0].dayDate)).rejects.toThrow("That date is already on the list.");
  });
});

describe("staff only", () => {
  it("refuses farm users in every admin function, even if a page forgets to check", async () => {
    const farmer: StaffActor = { userId: "u1", role: "farm_owner", farmId: days[0].id };
    const calls = [
      () => admin.dayTiles(db, farmer),
      () => admin.listBookings(db, farmer),
      () => admin.bookingDetail(db, farmer, days[0].id),
      () => admin.ndaQueue(db, farmer),
      () => admin.markNdasSent(db, farmer, [days[0].id]),
      () => admin.clearNdaSent(db, farmer, days[0].id),
      () => admin.waitlistRecipients(db, farmer),
      () => admin.addDay(db, farmer, "2030-01-05"),
      () => admin.updateDay(db, farmer, days[0].id, { capacity: 1, isOpen: true, venue: "", what3words: "", directions: "", startTime: "10:00", endTime: "15:00" }),
    ];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("waiting list email", () => {
  it("fills the merge fields, adds the buttons and records the send", async () => {
    await db.update(discoveryDays).set({ capacity: 0 }).where(eq(discoveryDays.id, days[1].id));
    await db.update(discoveryDays).set({ capacity: 0 }).where(eq(discoveryDays.id, days[2].id));
    const w = await book(db, answers({ fullName: "Wendy Wait" }), [days[1].id, days[2].id], now);
    const recipients = await admin.waitlistRecipients(db, staff, days[2].id);
    expect(recipients.map((r) => r.fullName)).toEqual(["Wendy Wait"]);
    const result = await sendWaitlistEmails(
      db,
      recipients,
      admin.WAITLIST_SUBJECT,
      `Hi {first},\n\n${admin.WAITLIST_BODY}`,
      [{ dayDate: "2027-06-05", left: 6 }],
      "admin:u1",
    );
    expect(result).toEqual({ sent: 1, failed: [] });
    expect(sent[0].subject).toBe("An update on your Discovery Day waiting list place");
    expect(sent[0].text).toContain("Hi Wendy,");
    expect(sent[0].text.match(/Hi Wendy/g)).toHaveLength(1);
    expect(sent[0].text).toContain("waiting list for 8 May or 22 May");
    expect(sent[0].text).toContain("- Saturday, 5 June 2027 (6 left)");
    expect(sent[0].text).toContain(`/book/manage/${manageToken(w.booking.id)}`);
    const [b] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, w.booking.id));
    expect(b.lastWaitlistEmailAt).not.toBeNull();
    const events = await db.select().from(discoveryBookingEvents).where(eq(discoveryBookingEvents.bookingId, w.booking.id));
    expect(events.some((e) => e.kind === "waitlist_email")).toBe(true);
  });
});
