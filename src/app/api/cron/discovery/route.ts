import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { env } from "@/lib/env";
import { runDiscoveryJobs } from "@/server/discovery/jobs";
import { pruneRateLimits } from "@/server/rate-limit";

/**
 * The timer (every 15 minutes) calls this with "Authorization: Bearer <CRON_SECRET>".
 * Expires 48 and 12 hour offers, clears the waiting lists of closed days sends the 14, 7 and 1 day reminders, and clears finished rate limit counters.
 */
export async function POST(request: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set on this server." }, { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const db = getDb();
  const result = await runDiscoveryJobs(db);
  const rateLimitsPruned = await pruneRateLimits(db);
  return NextResponse.json({ ok: true, ...result, rateLimitsPruned }, { headers: { "Cache-Control": "no-store" } });
}

/** Some free schedulers only send GET. Same check. */
export const GET = POST;
