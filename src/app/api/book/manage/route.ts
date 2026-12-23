import { after, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { dateLong } from "@/lib/discovery";
import { manageRequest, type ManageResponse } from "@/lib/discovery-form";
import {
  acceptOffer,
  bookingByToken,
  BookingError,
  cancelBooking,
  declineOffer,
  ExpiredOfferError,
  moveBooking,
  type EmailEffect,
} from "@/server/discovery/bookings";
import { dayById } from "@/server/discovery/days";
import { sendDiscoveryEmails } from "@/server/discovery/emails";
import { clientIp } from "@/lib/request";
import { LIMITS, withinLimit } from "@/server/rate-limit";

const json = (body: ManageResponse, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The farmer's manage page actions. The long private token is the only key (spec section 7). */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Something went wrong. Please try again." }, 400);
  }
  const parsed = manageRequest.safeParse(raw);
  if (!parsed.success) return json({ ok: false, error: "Something went wrong. Please try again." }, 400);
  const v = parsed.data;

  const db = getDb();
  if (!(await withinLimit(db, LIMITS.managePerIp, clientIp(request.headers)))) {
    return json({ ok: false, error: "Too many requests. Please wait a few minutes and try again." }, 429);
  }
  const booking = await bookingByToken(db, v.token);
  if (!booking) return json({ ok: false, error: "This link is not valid. Please use the link in your latest email." }, 404);

  const send = (effects: EmailEffect[]) => after(() => sendDiscoveryEmails(db, effects));
  try {
    let message: string;
    if (v.action === "accept") {
      send(await acceptOffer(db, booking.id));
      message = "Your place is confirmed. We've emailed you the details.";
    } else if (v.action === "decline") {
      send(await declineOffer(db, booking.id));
      message = "Thanks for letting us know. We've offered the place to the next farm.";
    } else if (v.action === "cancel") {
      send(await cancelBooking(db, booking.id));
      message = booking.status === "waitlist" ? "You've left the waiting list." : "Your booking is cancelled.";
    } else {
      send(await moveBooking(db, booking.id, v.dayId));
      const day = await dayById(db, v.dayId);
      message = `Your booking is now for ${day ? dateLong(day.dayDate) : "your new date"}. We've emailed you the details.`;
    }
    return json({ ok: true, message });
  } catch (error) {
    if (error instanceof ExpiredOfferError) {
      send(error.effects);
      return json({ ok: false, error: error.message }, 409);
    }
    if (error instanceof BookingError) return json({ ok: false, error: error.message }, 409);
    console.error("Discovery Day manage action failed", error);
    return json({ ok: false, error: "Could not update your booking just now. Please try again in a moment." }, 500);
  }
}
