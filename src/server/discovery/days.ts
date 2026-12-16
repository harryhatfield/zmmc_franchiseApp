import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { discoveryBookings, discoveryDays, discoveryWaitlistDates } from "@/db/schema";
import { isBookable, isUpcoming } from "@/lib/discovery";
import type { Booking } from "./bookings";

/** A day as the booking page shows it. */
export type PublicDay = {
  id: string;
  dayDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  capacity: number;
  taken: number;
  left: number;
  /** Takes bookings, waiting list joins and moves (open and before the cut-off). */
  bookable: boolean;
};

/** Upcoming days with places taken (confirmed plus offered), soonest first. */
export async function publicDays(db: Db, now = new Date()): Promise<PublicDay[]> {
  const rows = await db
    .select({
      id: discoveryDays.id,
      dayDate: discoveryDays.dayDate,
      startTime: discoveryDays.startTime,
      endTime: discoveryDays.endTime,
      venue: discoveryDays.venue,
      capacity: discoveryDays.capacity,
      isOpen: discoveryDays.isOpen,
      // Written out in full: an interpolated column renders unqualified here and would match b.id.
      taken: sql<number>`(select count(*)::int from discovery_bookings b where b.day_id = discovery_days.id and b.status in ('confirmed', 'offered'))`,
    })
    .from(discoveryDays)
    .orderBy(asc(discoveryDays.dayDate));
  return rows
    .filter((d) => isUpcoming(d.dayDate, now))
    .map((d) => ({
      id: d.id,
      dayDate: d.dayDate,
      startTime: d.startTime,
      endTime: d.endTime,
      venue: d.venue,
      capacity: d.capacity,
      taken: d.taken,
      left: Math.max(0, d.capacity - d.taken),
      bookable: isBookable(d, now),
    }));
}

/** The days a waiting booking is waiting for, with its place in each queue (1 is next). */
export async function queuePositions(db: Db, booking: Booking): Promise<{ dayId: string; dayDate: string; position: number }[]> {
  if (booking.status !== "waitlist") return [];
  const mine = await db
    .select({ dayId: discoveryWaitlistDates.dayId, joinedAt: discoveryWaitlistDates.joinedAt, dayDate: discoveryDays.dayDate })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryDays, eq(discoveryDays.id, discoveryWaitlistDates.dayId))
    .where(eq(discoveryWaitlistDates.bookingId, booking.id))
    .orderBy(asc(discoveryDays.dayDate));
  if (mine.length === 0) return [];
  const ahead = await db
    .select({ dayId: discoveryWaitlistDates.dayId, joinedAt: discoveryWaitlistDates.joinedAt, bookingId: discoveryWaitlistDates.bookingId })
    .from(discoveryWaitlistDates)
    .innerJoin(discoveryBookings, eq(discoveryBookings.id, discoveryWaitlistDates.bookingId))
    .where(
      and(
        inArray(
          discoveryWaitlistDates.dayId,
          mine.map((m) => m.dayId),
        ),
        eq(discoveryBookings.status, "waitlist"),
      ),
    );
  return mine.map((m) => ({
    dayId: m.dayId,
    dayDate: m.dayDate,
    position:
      1 +
      ahead.filter(
        (a) =>
          a.dayId === m.dayId &&
          a.bookingId !== booking.id &&
          (a.joinedAt < m.joinedAt || (a.joinedAt.getTime() === m.joinedAt.getTime() && a.bookingId < booking.id)),
      ).length,
  }));
}

/** The day a booking is for. */
export async function dayById(db: Db, id: string) {
  const [d] = await db.select().from(discoveryDays).where(eq(discoveryDays.id, id));
  return d ?? null;
}
