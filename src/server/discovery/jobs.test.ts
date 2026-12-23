import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays } from "@/db/schema";
import { createTestDb } from "@/test/db";

const sent: { to: string; subject: string; from?: string; replyTo?: string; attachments?: { filename: string; content: Buffer }[]; text: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({
  env: () => ({ NEXT_PUBLIC_APP_URL: "https://staging.zmmc.co.uk", BOOK_PUBLIC_URL: undefined, AUTH_SECRET: "x".repeat(32) }),
}));
vi.mock("@/lib/email/send", async () => {
  const { render } = await import("@react-email/render");
  return {
    sendEmail: async (input: { to: string; subject: string; from?: string; react: React.ReactElement; attachments?: { filename: string; content: Buffer }[] }) => {
      sent.push({ ...input, text: await render(input.react, { plainText: true }) });
      return { id: "test", logged: true };
    },
  };
});

const { book, cancelBooking, manageToken } = await import("./bookings");
const { runDiscoveryJobs } = await import("./jobs");
const { sendDiscoveryEmails } = await import("./emails");

let db: Db;
let close: () => Promise<void>;
let days: { id: string; dayDate: string }[];
let n = 0;

function answers(over: Record<string, unknown> = {}) {
  n += 1;
  return {
    fullName: `Jane Farmer${n}`,
    email: `jane${n}@example.com`,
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
  days = await db.select({ id: discoveryDays.id, dayDate: discoveryDays.dayDate }).from(discoveryDays).orderBy(asc(discoveryDays.dayDate));
});

beforeEach(async () => {
  sent.length = 0;
  await db.delete(discoveryBookings);
  await db.update(discoveryDays).set({ capacity: 15 });
});

afterAll(async () => close());

describe("Discovery Day emails", () => {
  it("confirmation: from the Discovery Days address, details box, NDA note and a calendar invite", async () => {
    const r = await book(db, answers({ ndaWilling: true, readProspectus: false, watchedWebinar: false }), [days[0].id], new Date("2027-03-01T09:00:00Z"));
    await sendDiscoveryEmails(db, r.effects);
    expect(sent.map((s) => s.subject)).toEqual([
      "Your Discovery Day place is confirmed: 24 Apr",
      `New Discovery Day booking: ${r.booking.fullName}, 24 Apr`,
      "Your ZMMC Franchise Prospectus",
      "Watch our Farmers Weekly webinar",
    ]);
    // ZMMC hears about every confirmed place; replies go to the farmer.
    const notice = sent[1];
    expect(notice.to).toBe("info@thezeromilesmeatcompany.co.uk");
    expect(notice.replyTo).toBe(r.booking.email);
    expect(notice.attachments ?? []).toEqual([]);
    expect(notice.text).toContain(`Booking ref: ${r.booking.ref}`);
    expect(notice.text).toContain("Phone: 07700 900000");
    expect(notice.text).toContain("Happy to sign an NDA: Yes");
    expect(notice.text).toContain(`https://staging.zmmc.co.uk/admin/discovery/${r.booking.id}`);
    expect(notice.text).not.toMatch(/[–—!]/);
    const c = sent[0];
    expect(c.from).toBe("ZMMC Discovery Days <discoverydays@thezeromilesmeatcompany.co.uk>");
    expect(c.text).toContain("Hi Jane,");
    expect(c.text).toContain("Saturday, 24 April 2027");
    expect(c.text).toContain("what3words: ///tasteful.measures.asterisk");
    expect(c.text).toContain(`Booking ref: ${r.booking.ref}`);
    expect(c.text).toContain("Thanks for agreeing to sign our NDA");
    expect(c.text).toContain("privacy notice https://thezeromilesmeatcompany.co.uk/privacy.html");
    expect(c.text).toContain(`https://staging.zmmc.co.uk/book/manage/${manageToken(r.booking.id)}`);
    expect(c.text).not.toMatch(/[–—]/);
    const ics = c.attachments?.[0].content.toString() ?? "";
    expect(ics).toContain("DTSTART:20270424T090000Z");
    expect(ics).toContain("DTEND:20270424T140000Z");
    // The prospectus links to the same download as the website's prospectus email.
    const p = sent.find((s) => s.subject === "Your ZMMC Franchise Prospectus");
    expect(p?.attachments ?? []).toEqual([]);
    expect(p?.text).toContain("https://drive.google.com/uc?export=download&id=1e81FYGSswzp9MgOP-No9BzQmFkZnVSsK");
  });

  it("an offer shows the deadline and mentions the other waiting days", async () => {
    await db.update(discoveryDays).set({ capacity: 1 }).where(eq(discoveryDays.id, days[0].id));
    await db.update(discoveryDays).set({ capacity: 0 }).where(eq(discoveryDays.id, days[1].id));
    const a = await book(db, answers(), [days[0].id], new Date("2027-03-01T09:00:00Z"));
    await book(db, answers(), [days[0].id, days[1].id], new Date("2027-03-01T10:00:00Z"));
    const effects = await cancelBooking(db, a.booking.id, "farmer", new Date("2027-03-02T12:00:00Z"));
    await sendDiscoveryEmails(db, effects);
    const offer = sent.find((s) => s.subject.startsWith("A Discovery Day place"))!;
    expect(offer.subject).toBe("A Discovery Day place is available: please accept within 48 hours");
    expect(offer.text).toContain("Please accept by Thursday 4 March, 12:00.");
    expect(offer.text).toContain("you'll stay on the waiting list for your other dates");
  });
});

describe("Discovery Day jobs", () => {
  it("expires offers and moves the place on", async () => {
    await db.update(discoveryDays).set({ capacity: 1 }).where(eq(discoveryDays.id, days[0].id));
    const a = await book(db, answers(), [days[0].id], new Date("2027-03-01T09:00:00Z"));
    const x = await book(db, answers(), [days[0].id], new Date("2027-03-01T10:00:00Z"));
    const y = await book(db, answers(), [days[0].id], new Date("2027-03-01T11:00:00Z"));
    await cancelBooking(db, a.booking.id, "farmer", new Date("2027-03-02T12:00:00Z"));
    sent.length = 0;
    expect(await runDiscoveryJobs(db, new Date("2027-03-04T11:59:00Z"))).toEqual({ expired: 0, waitlistsClosed: 0, reminders: 0 });
    expect(await runDiscoveryJobs(db, new Date("2027-03-04T12:01:00Z"))).toEqual({ expired: 1, waitlistsClosed: 0, reminders: 0 });
    expect(sent.map((s) => [s.to, s.subject])).toEqual([
      [x.booking.email, "Your Discovery Day offer has expired"],
      [y.booking.email, "A Discovery Day place is available: please accept within 48 hours"],
    ]);
  });

  it("sends each reminder once: 14 days, 7 days and the day before", async () => {
    const r = await book(db, answers(), [days[0].id], new Date("2027-03-01T09:00:00Z"));
    const run = (iso: string) => runDiscoveryJobs(db, new Date(iso));
    expect((await run("2027-04-09T09:00:00Z")).reminders).toBe(0);
    expect((await run("2027-04-10T07:00:00Z")).reminders).toBe(1);
    expect((await run("2027-04-10T07:15:00Z")).reminders).toBe(0);
    expect((await run("2027-04-17T07:00:00Z")).reminders).toBe(1);
    expect((await run("2027-04-23T07:00:00Z")).reminders).toBe(1);
    expect((await run("2027-04-24T07:00:00Z")).reminders).toBe(0);
    expect(sent.filter((s) => s.to === r.booking.email).map((s) => s.subject)).toEqual([
      "Your Discovery Day place is confirmed: 24 Apr",
      "Your Discovery Day is in 14 days: 24 Apr",
      "Your Discovery Day is in a week: 24 Apr",
      "Your Discovery Day is tomorrow: 24 Apr",
    ].slice(1));
    const [b] = await db.select().from(discoveryBookings).where(eq(discoveryBookings.id, r.booking.id));
    expect(b.reminderDaysSent).toEqual([1, 7, 14]);
  });

  it("a booking made 5 days before gets only the day-before reminder", async () => {
    await book(db, answers(), [days[1].id], new Date("2027-05-02T09:00:00Z"));
    expect((await runDiscoveryJobs(db, new Date("2027-05-03T07:00:00Z"))).reminders).toBe(0);
    expect((await runDiscoveryJobs(db, new Date("2027-05-07T07:00:00Z"))).reminders).toBe(1);
  });
});
