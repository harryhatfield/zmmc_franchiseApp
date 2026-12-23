import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookingEvents, discoveryBookings, discoveryDays, discoveryWaitlistDates } from "@/db/schema";
import { toCsv } from "@/lib/csv";
import { DISCOVERY, STATUS_LABELS, type DiscoveryStatus, dateList, dateShort, formatDeadline } from "@/lib/discovery";
import { formatDate, formatDateTime } from "@/lib/format";
import { ForbiddenError } from "@/server/data/errors";
import { type Actor as StaffActor, canAccessAdminPanel } from "@/server/permissions";
import { type Booking, BookingError, type Day, type EmailEffect, inTransaction, offerFreePlaces, recordEvent } from "./bookings";

/**
 * Every function here is for ZMMC staff only. Pages already check the role, and each function
 * checks again, so a new page that forgets cannot leak farmers' details.
 */
function assertStaff(staff: StaffActor): void {
  if (!canAccessAdminPanel(staff)) throw new ForbiddenError("Discovery Days admin is for ZMMC staff only.");
}

/* Days */

export type DayTile = Day & { taken: number; confirmed: number; offered: number; people: number; waiting: number };

/** Every day with farms booked (confirmed plus offered), people attending (confirmed) and number waiting. */
export async function dayTiles(db: Db, staff: StaffActor): Promise<DayTile[]> {
  assertStaff(staff);
  const days = await db.select().from(discoveryDays).orderBy(asc(discoveryDays.dayDate));
  const counts = await db
    .select({
      dayId: discoveryBookings.dayId,
      status: discoveryBookings.status,
      n: sql<number>`count(*)::int`,
      people: sql<number>`coalesce(sum(${discoveryBookings.attending}), 0)::int`,
    })
    .from(discoveryBookings)
    .where(inArray(discoveryBookings.status, ["confirmed", "offered"]))
    .groupBy(discoveryBookings.dayId, discoveryBookings.status);
  const waiting = await db
    .select({ dayId: discoveryWaitlistDates.dayId, n: sql<number>`count(*)::int` })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryBookings, eq(discoveryBookings.id, discoveryWaitlistDates.bookingId))
    .where(eq(discoveryBookings.status, "waitlist"))
    .groupBy(discoveryWaitlistDates.dayId);
  return days.map((d) => {
    const c = counts.filter((x) => x.dayId === d.id);
    const confirmed = c.find((x) => x.status === "confirmed");
    const offered = c.find((x) => x.status === "offered");
    return {
      ...d,
      confirmed: confirmed?.n ?? 0,
      offered: offered?.n ?? 0,
      taken: (confirmed?.n ?? 0) + (offered?.n ?? 0),
      people: confirmed?.people ?? 0,
      waiting: waiting.find((w) => w.dayId === d.id)?.n ?? 0,
    };
  });
}

export type DayChanges = {
  capacity: number;
  isOpen: boolean;
  venue: string;
  what3words: string;
  directions: string;
  startTime: string;
  endTime: string;
};

/** Add a Saturday. */
export async function addDay(db: Db, staff: StaffActor, dayDate: string): Promise<Day> {
  assertStaff(staff);
  if (new Date(`${dayDate}T12:00:00Z`).getUTCDay() !== 6) throw new BookingError("Discovery Days are on Saturdays. Choose a Saturday.");
  const [clash] = await db.select({ id: discoveryDays.id }).from(discoveryDays).where(eq(discoveryDays.dayDate, dayDate));
  if (clash) throw new BookingError("That date is already on the list.");
  const [day] = await db.insert(discoveryDays).values({ dayDate, updatedBy: staff.userId }).returning();
  return day;
}

/**
 * Change a day. Locked like a booking, so places never go over capacity. If places open up
 * (more capacity, or reopened), they are offered to the waiting list straight away.
 */
export async function updateDay(db: Db, staff: StaffActor, dayId: string, changes: DayChanges, now = new Date()): Promise<EmailEffect[]> {
  assertStaff(staff);
  await inTransaction(db, async (tx) => {
    const [day] = await tx.select().from(discoveryDays).where(eq(discoveryDays.id, dayId)).for("update");
    if (!day) throw new BookingError("Day not found.");
    await tx
      .update(discoveryDays)
      .set({ ...changes, updatedAt: now, updatedBy: staff.userId })
      .where(eq(discoveryDays.id, dayId));
  });
  return offerFreePlaces(db, dayId, now);
}

/* Bookings */

export type AdminBookingRow = Booking & {
  dayDate: string;
  /** The days a waiting farmer is waiting for, in date order. */
  waitingDates: string[];
  latestUpdate: string;
};

export type BookingFilter = { q?: string; dayId?: string; status?: DiscoveryStatus };

function describeEvent(e: { kind: string; detail: Record<string, unknown>; actor: string }): string {
  const d = e.detail;
  const day = typeof d.day === "string" ? dateShort(d.day) : "";
  const by = e.actor.startsWith("admin:") ? " by ZMMC" : "";
  switch (e.kind) {
    case "booked":
      return `Booked ${day}`;
    case "waitlisted":
      return Array.isArray(d.days) ? `Joined the waiting list for ${dateList(d.days as string[])}` : "Joined the waiting list";
    case "offered":
      return `Offered a place on ${day}`;
    case "accepted":
      return `Accepted the place on ${day}`;
    case "declined":
      return `Declined the place on ${day}${d.back_to_waitlist ? ", back on the waiting list" : ""}`;
    case "expired":
      return `Offer for ${day} expired${d.back_to_waitlist ? ", back on the waiting list" : ""}`;
    case "waitlist_closed":
      return `Taken off the waiting list for ${Array.isArray(d.days) ? dateList(d.days as string[]) : "a closed date"}: bookings closed${d.still_waiting ? "" : ", booking ended"}`;
    case "moved":
      return `Moved${typeof d.to === "string" ? ` to ${dateShort(d.to)}` : ""}${by}`;
    case "cancelled":
      return `Cancelled${by}`;
    case "nda_sent":
      return "NDA marked as sent";
    case "nda_cleared":
      return "NDA to send again";
    case "waitlist_email":
      return `Waiting list email: ${String(d.subject ?? "")}`;
    case "email_sent":
      return `Email sent: ${String(d.subject ?? d.email ?? "")}`;
    case "email_failed":
      return `Email failed: ${String(d.email ?? "")}`;
    case "reminder":
      return `${String(d.days_before ?? "")} day reminder sent`;
    default:
      return e.kind.replace(/_/g, " ");
  }
}

/** The bookings table: search, a day (including anyone waiting for it) and a status. Date order, then booking time. */
export async function listBookings(db: Db, staff: StaffActor, filter: BookingFilter = {}): Promise<AdminBookingRow[]> {
  assertStaff(staff);
  const conditions = [];
  if (filter.status) conditions.push(eq(discoveryBookings.status, filter.status));
  if (filter.dayId) {
    conditions.push(
      sql`(${discoveryBookings.dayId} = ${filter.dayId} or exists (select 1 from discovery_waitlist_dates w where w.booking_id = ${discoveryBookings.id} and w.day_id = ${filter.dayId}))`,
    );
  }
  const q = filter.q?.trim().toLowerCase();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conditions.push(
      sql`lower(${discoveryBookings.fullName} || ' ' || ${discoveryBookings.email} || ' ' || ${discoveryBookings.location} || ' ' || ${discoveryBookings.postcode} || ' ' || ${discoveryBookings.farmName} || ' ' || ${discoveryBookings.ref}) like ${like}`,
    );
  }
  const rows = await db
    .select({ b: discoveryBookings, dayDate: discoveryDays.dayDate })
    .from(discoveryBookings)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryBookings.dayId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(discoveryDays.dayDate), asc(discoveryBookings.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.b.id);
  const waits = await db
    .select({ bookingId: discoveryWaitlistDates.bookingId, dayDate: discoveryDays.dayDate })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryWaitlistDates.dayId))
    .where(inArray(discoveryWaitlistDates.bookingId, ids))
    .orderBy(asc(discoveryDays.dayDate));
  // The latest status change per booking (emails left out).
  const latest = await db
    .selectDistinctOn([discoveryBookingEvents.bookingId], {
      bookingId: discoveryBookingEvents.bookingId,
      kind: discoveryBookingEvents.kind,
      detail: discoveryBookingEvents.detail,
      actor: discoveryBookingEvents.actor,
    })
    .from(discoveryBookingEvents)
    .where(and(inArray(discoveryBookingEvents.bookingId, ids), sql`${discoveryBookingEvents.kind} not in ('email_sent', 'email_skipped', 'email_failed')`))
    .orderBy(discoveryBookingEvents.bookingId, desc(discoveryBookingEvents.createdAt));
  return rows.map(({ b, dayDate }) => {
    const e = latest.find((l) => l.bookingId === b.id);
    return {
      ...b,
      dayDate,
      waitingDates: b.status === "waitlist" ? waits.filter((w) => w.bookingId === b.id).map((w) => w.dayDate) : [],
      latestUpdate: e ? describeEvent(e) : "",
    };
  });
}

export type BookingEvent = { id: string; at: Date; actor: string; text: string; kind: string };

/** One booking with its full history, newest first. */
export async function bookingDetail(db: Db, staff: StaffActor, id: string): Promise<{ booking: AdminBookingRow; events: BookingEvent[] } | null> {
  assertStaff(staff);
  const [row] = await db.select({ id: discoveryBookings.id }).from(discoveryBookings).where(eq(discoveryBookings.id, id));
  if (!row) return null;
  const [booking] = (await listBookings(db, staff, {})).filter((b) => b.id === id);
  const events = await db
    .select()
    .from(discoveryBookingEvents)
    .where(eq(discoveryBookingEvents.bookingId, id))
    .orderBy(desc(discoveryBookingEvents.createdAt));
  return {
    booking,
    events: events.map((e) => ({
      id: e.id,
      at: e.createdAt,
      actor: e.actor === "farmer" ? "Farmer" : e.actor === "system" ? "System" : "ZMMC",
      kind: e.kind,
      text: describeEvent(e),
    })),
  };
}

/* Labels shared by the table, the View page and the CSV */

export function ndaLabel(b: Pick<Booking, "ndaWilling" | "ndaSentAt">): string {
  if (!b.ndaWilling) return "No";
  return b.ndaSentAt ? `Yes, sent ${formatDate(b.ndaSentAt)}` : "Yes, to send";
}

export function datesLabel(b: AdminBookingRow): string {
  return b.status === "waitlist" && b.waitingDates.length ? dateList(b.waitingDates) : dateList([b.dayDate]);
}

export function offerLabel(b: Pick<Booking, "status" | "offerExpiresAt">): string {
  return b.status === "offered" && b.offerExpiresAt ? formatDeadline(b.offerExpiresAt) : "";
}

const yesNo = (v: boolean) => (v ? "Yes" : "No");

/** Spec section 11, in that order. */
export const CSV_COLUMNS = [
  "Ref",
  "Name",
  "Email",
  "Phone",
  "Farm",
  "Location",
  "Postcode",
  "People attending",
  "Land",
  "Farms now",
  "Sells via",
  "On site",
  "Funding",
  "Heard via",
  "Read prospectus",
  "Watched webinar",
  "NDA",
  "Needs",
  "Marketing opt-in",
  "Discovery day",
  "Status",
  "Offer expires",
  "Latest update",
  "Last waiting list email",
  "Booked at",
  "Last change",
] as const;

export function bookingsCsv(rows: readonly AdminBookingRow[]): string {
  const stamp = (d: Date | null) => (d ? formatDateTime(d) : "");
  return toCsv([
    [...CSV_COLUMNS],
    ...rows.map((b) => [
      b.ref,
      b.fullName,
      b.email,
      b.phone,
      b.farmName,
      b.location,
      b.postcode,
      String(b.attending),
      b.land,
      b.enterprise.join(", "),
      b.salesRoutes.join(", "),
      b.site.join(", "),
      b.funding,
      b.heardVia,
      yesNo(b.readProspectus),
      yesNo(b.watchedWebinar),
      ndaLabel(b),
      b.needs,
      yesNo(b.marketingOptIn),
      datesLabel(b),
      STATUS_LABELS[b.status],
      offerLabel(b),
      b.latestUpdate,
      stamp(b.lastWaitlistEmailAt),
      stamp(b.createdAt),
      stamp(b.updatedAt),
    ]),
  ]);
}

/* NDA queue (spec section 10a) */

/** Confirmed or offered farmers who said Yes to the NDA and have not been sent one: date order, then booking time. */
export async function ndaQueue(db: Db, staff: StaffActor) {
  assertStaff(staff);
  return db
    .select({ id: discoveryBookings.id, fullName: discoveryBookings.fullName, email: discoveryBookings.email, dayDate: discoveryDays.dayDate, status: discoveryBookings.status })
    .from(discoveryBookings)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryBookings.dayId))
    .where(and(inArray(discoveryBookings.status, ["confirmed", "offered"]), eq(discoveryBookings.ndaWilling, true), isNull(discoveryBookings.ndaSentAt)))
    .orderBy(asc(discoveryDays.dayDate), asc(discoveryBookings.createdAt));
}

/** Exactly the four columns of Harry's e-signing bulk send template. */
export function ndaCsv(rows: readonly { fullName: string; email: string }[]): string {
  const { name, email } = DISCOVERY.ndaDiscloser;
  return toCsv([["Disclosee name", "Disclosee email", "Discloser name", "Discloser email"], ...rows.map((r) => [r.fullName, r.email, name, email])]);
}

/** Mark the listed farmers as sent, skipping any who no longer qualify. Returns how many were marked. */
export async function markNdasSent(db: Db, staff: StaffActor, ids: string[], now = new Date()): Promise<number> {
  assertStaff(staff);
  if (!ids.length) return 0;
  const marked = await db
    .update(discoveryBookings)
    .set({ ndaSentAt: now })
    .where(
      and(
        inArray(discoveryBookings.id, ids),
        inArray(discoveryBookings.status, ["confirmed", "offered"]),
        eq(discoveryBookings.ndaWilling, true),
        isNull(discoveryBookings.ndaSentAt),
      ),
    )
    .returning({ id: discoveryBookings.id });
  for (const m of marked) await recordEvent(db, m.id, `admin:${staff.userId}`, "nda_sent");
  return marked.length;
}

/** Put one farmer back in the NDA queue, if an NDA needs sending again. */
export async function clearNdaSent(db: Db, staff: StaffActor, id: string): Promise<void> {
  assertStaff(staff);
  const [b] = await db.update(discoveryBookings).set({ ndaSentAt: null }).where(eq(discoveryBookings.id, id)).returning({ id: discoveryBookings.id });
  if (!b) throw new BookingError("Booking not found.");
  await recordEvent(db, id, `admin:${staff.userId}`, "nda_cleared");
}

/* Waiting list email (EMAILS.md section 10) */

export const WAITLIST_SUBJECT = "An update on your Discovery Day waiting list place";
export const WAITLIST_BODY = `Thanks for your patience on the waiting list for {date}. Places are still available on these Saturdays:

{open_dates}

If one of these suits you, use the button below to move across. Otherwise we'll keep your place on the waiting list and email you if a place opens up.`;

/** Everyone waiting, or one day's list, in the order they joined. */
export async function waitlistRecipients(db: Db, staff: StaffActor, dayId?: string): Promise<AdminBookingRow[]> {
  const rows = await listBookings(db, staff, { status: "waitlist", dayId });
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}
