import { after, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { bookingRequest, type BookingResponse } from "@/lib/discovery-form";
import { clientIp } from "@/lib/request";
import { book, BookingError } from "@/server/discovery/bookings";
import { publicDays } from "@/server/discovery/days";
import { sendDiscoveryEmails } from "@/server/discovery/emails";
import { kickDiscoveryJobs } from "@/server/discovery/jobs";
import { checkFormToken, verifyTurnstile } from "@/server/discovery/spam";
import { LIMITS, withinLimit } from "@/server/rate-limit";

const json = (body: BookingResponse, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Today's days and places left, for refreshing the date list without a reload. */
export async function GET() {
  kickDiscoveryJobs();
  const days = await publicDays(getDb());
  return NextResponse.json({ days }, { headers: { "Cache-Control": "no-store" } });
}

/** Book a place, or join the waiting list for one or more full days (spec sections 4 and 5). */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Something went wrong. Please try again." }, 400);
  }
  const parsed = bookingRequest.safeParse(raw);
  if (!parsed.success) return json({ ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." }, 400);
  const v = parsed.data;

  // Spam: honeypot filled or sent in under 4 seconds. Create nothing, say nothing.
  const timing = checkFormToken(v.formToken);
  if (v.website || timing === "too_fast") return json({ ok: true, outcome: "ignored" });
  if (timing === "invalid") return json({ ok: false, error: "This page has been open a long time. Please refresh it and try again." }, 400);
  if (!(await verifyTurnstile(v.turnstileToken, clientIp(request.headers)))) {
    return json({ ok: false, error: "Please complete the security check and try again." }, 400);
  }

  const db = getDb();
  const ipOk = await withinLimit(db, LIMITS.bookingPerIp, clientIp(request.headers));
  const emailOk = await withinLimit(db, LIMITS.bookingPerEmail, v.email);
  if (!ipOk || !emailOk) {
    return json({ ok: false, error: "Too many booking requests. Please wait an hour and try again, or email us." }, 429);
  }
  try {
    const result = await book(
      db,
      {
        fullName: v.fullName,
        email: v.email,
        phone: v.phone,
        farmName: v.farmName,
        location: v.location,
        postcode: v.postcode,
        attending: Number(v.attending),
        land: v.land,
        enterprise: v.enterprise,
        salesRoutes: v.salesRoutes,
        site: v.site,
        funding: v.funding,
        heardVia: v.heardVia,
        readProspectus: v.readProspectus === "yes",
        watchedWebinar: v.watchedWebinar === "yes",
        ndaWilling: v.ndaWilling === "yes",
        needs: v.needs,
        consent: true,
        marketingOptIn: v.marketingOptIn,
      },
      v.dayIds,
    );
    after(() => sendDiscoveryEmails(db, result.effects));
    const days = await publicDays(db);
    const ids = result.outcome === "confirmed" ? [result.booking.dayId] : v.dayIds;
    const dayDates = days.filter((d) => ids.includes(d.id)).map((d) => d.dayDate);
    return json({ ok: true, outcome: result.outcome, email: result.booking.email, dayDates });
  } catch (error) {
    if (error instanceof BookingError) return json({ ok: false, error: error.message }, 409);
    console.error("Discovery Day booking failed", error);
    return json({ ok: false, error: "Could not save your booking just now. Please try again in a moment." }, 500);
  }
}

