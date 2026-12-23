import "server-only";
import { lt, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { rateLimits } from "@/db/schema";

export type Limit = { name: string; max: number; windowSeconds: number };

/** The limits in one place. Generous for real use, tight enough to stop a script. */
export const LIMITS = {
  /** Sign in links to one email address: stops someone flooding a person's inbox. */
  loginPerEmail: { name: "login-email", max: 3, windowSeconds: 15 * 60 },
  /** Sign in link requests from one visitor, across any addresses. */
  loginPerIp: { name: "login-ip", max: 10, windowSeconds: 15 * 60 },
  /** Bookings or waiting list requests for one email address. */
  bookingPerEmail: { name: "book-email", max: 5, windowSeconds: 60 * 60 },
  /** Booking form posts from one visitor. */
  bookingPerIp: { name: "book-ip", max: 20, windowSeconds: 60 * 60 },
  /** Slaughter Assist set-up codes tried from one visitor. */
  pairPerIp: { name: "pair-ip", max: 10, windowSeconds: 15 * 60 },
  /** Manage page actions (cancel, move, accept) from one visitor. */
  managePerIp: { name: "manage-ip", max: 30, windowSeconds: 15 * 60 },
} satisfies Record<string, Limit>;

/**
 * Counts one request against `limit` for `subject` (an email address or IP) and says whether it
 * is still within the limit. Fixed windows: the count resets at the start of each window.
 * A missing subject (no IP header) is not counted. Never throws: if the database is unreachable
 * the request is allowed, so a counter fault cannot lock everyone out.
 */
export async function withinLimit(db: Db, limit: Limit, subject: string | null | undefined, now = new Date()): Promise<boolean> {
  if (!subject) return true;
  const windowMs = limit.windowSeconds * 1000;
  const start = Math.floor(now.getTime() / windowMs) * windowMs;
  const key = `${limit.name}:${subject.trim().toLowerCase()}:${start}`;
  try {
    const [row] = await db
      .insert(rateLimits)
      .values({ key, count: 1, expiresAt: new Date(start + windowMs) })
      .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
      .returning({ count: rateLimits.count });
    return (row?.count ?? 1) <= limit.max;
  } catch (error) {
    console.error("Rate limit check failed", error);
    return true;
  }
}

/** Removes finished windows. Run by the 15 minute timer. */
export async function pruneRateLimits(db: Db, now = new Date()): Promise<number> {
  const removed = await db.delete(rateLimits).where(lt(rateLimits.expiresAt, now)).returning({ key: rateLimits.key });
  return removed.length;
}
