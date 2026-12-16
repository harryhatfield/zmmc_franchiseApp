import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays } from "@/db/schema";

let db: Db;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({
  env: () => ({ NEXT_PUBLIC_APP_URL: "https://staging.zmmc.co.uk", AUTH_SECRET: "x".repeat(32) }),
}));
vi.mock("@/db/client", () => ({ getDb: () => db }));
vi.mock("@/server/discovery/emails", () => ({ sendDiscoveryEmails: async () => {} }));
vi.mock("@/server/discovery/jobs", () => ({ kickDiscoveryJobs: () => {} }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => void fn(),
}));

const { GET, POST } = await import("./route");
const manage = await import("./manage/route");
const { formToken } = await import("@/server/discovery/spam");
const { manageToken } = await import("@/server/discovery/bookings");
const { createTestDb } = await import("@/test/db");

let close: () => Promise<void>;
let dayIds: string[];

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  dayIds = (await db.select({ id: discoveryDays.id }).from(discoveryDays).orderBy(asc(discoveryDays.dayDate))).map((d) => d.id);
});
beforeEach(async () => {
  await db.delete(discoveryBookings);
});
afterAll(async () => close());

const form = (over: Record<string, unknown> = {}) => ({
  dayIds: [dayIds[0]],
  fullName: "Jane Farmer",
  email: "Jane@Example.com",
  phone: "07700 900000",
  location: "Kent",
  postcode: "tn27 0dh",
  attending: "2",
  land: "50 to 200",
  enterprise: ["Sheep", "Beef"],
  salesRoutes: ["Butcher"],
  site: ["Not sure"],
  funding: "Not sure yet",
  heardVia: "Farmers Weekly",
  readProspectus: "yes",
  watchedWebinar: "no",
  ndaWilling: "yes",
  consent: true,
  formToken: formToken(Date.now() - 5000),
  ...over,
});

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://localhost/api/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

const count = async () => (await db.select().from(discoveryBookings)).length;

describe("booking API", () => {
  it("books a place and stores the answers", async () => {
    const res = await post(POST, form());
    expect(await res.json()).toMatchObject({ ok: true, outcome: "confirmed", email: "jane@example.com" });
    const [b] = await db.select().from(discoveryBookings);
    expect(b).toMatchObject({ status: "confirmed", postcode: "TN27 0DH", attending: 2, ndaWilling: true, watchedWebinar: false });
    const { days } = await (await GET()).json();
    expect(days.map((d: { left: number }) => d.left)).toEqual([14, 15, 15, 15, 15]);
  });

  it("spec test 11: a filled honeypot creates nothing", async () => {
    const res = await post(POST, form({ website: "http://spam.example" }));
    expect(await res.json()).toEqual({ ok: true, outcome: "ignored" });
    expect(await count()).toBe(0);
  });

  it("spec test 11: a submission under 4 seconds creates nothing", async () => {
    const res = await post(POST, form({ formToken: formToken(Date.now() - 1000) }));
    expect(await res.json()).toEqual({ ok: true, outcome: "ignored" });
    expect(await count()).toBe(0);
  });

  it("rejects a forged page-load time", async () => {
    const res = await post(POST, form({ formToken: `${Date.now() - 60_000}.forged` }));
    expect(res.status).toBe(400);
    expect(await count()).toBe(0);
  });

  it("rejects missing consent with the form's message", async () => {
    const res = await post(POST, form({ consent: false }));
    expect(await res.json()).toEqual({ ok: false, error: "Please tick the consent box so we can manage your booking." });
  });

  it("reports a duplicate email in the spec's words", async () => {
    await post(POST, form());
    const res = await post(POST, form({ dayIds: [dayIds[1]] }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("This email is already booked on Saturday, 24 April 2027. Use the manage link in your email to change it.");
  });
});

describe("manage API", () => {
  it("spec test 12: only the right token works", async () => {
    await post(POST, form());
    const [b] = await db.select().from(discoveryBookings);
    const wrong = await post(manage.POST, { token: "A".repeat(43), action: "cancel" });
    expect(wrong.status).toBe(404);
    const byRef = await post(manage.POST, { token: b.ref, action: "cancel" });
    expect(byRef.status).toBe(404);
    const right = await post(manage.POST, { token: manageToken(b.id), action: "move", dayId: dayIds[1] });
    expect(await right.json()).toEqual({ ok: true, message: "Your booking is now for Saturday, 8 May 2027. We've emailed you the details." });
    const cancel = await post(manage.POST, { token: manageToken(b.id), action: "cancel" });
    expect(await cancel.json()).toEqual({ ok: true, message: "Your booking is cancelled." });
  });
});
