import { getDb } from "@/db/client";
import { STATUS_LABELS, type DiscoveryStatus } from "@/lib/discovery";
import { todayInLondon } from "@/lib/dates";
import { bookingsCsv, listBookings } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";

/** Every booking matching the page's filters, with every field (spec section 11). */
export async function GET(request: Request) {
  const user = await requireZmmcUser();
  const p = new URL(request.url).searchParams;
  const status = p.get("status");
  const day = p.get("day");
  const rows = await listBookings(getDb(), user, {
    q: p.get("q")?.slice(0, 100) || undefined,
    dayId: day && /^[0-9a-f-]{36}$/i.test(day) ? day : undefined,
    status: status && status in STATUS_LABELS ? (status as DiscoveryStatus) : undefined,
  });
  // A byte order mark so Excel reads names with accents correctly.
  return new Response(`﻿${bookingsCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="discovery-day-bookings-${todayInLondon()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
