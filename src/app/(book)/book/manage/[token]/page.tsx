import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { attendingLabel, dateList, dateLong, formatDeadline, timeRange } from "@/lib/discovery";
import { bookingByToken } from "@/server/discovery/bookings";
import { dayById, publicDays, queuePositions } from "@/server/discovery/days";
import { kickDiscoveryJobs } from "@/server/discovery/jobs";
import { bookBase } from "@/server/discovery/urls";
import { ManagePanel } from "./manage-panel";

export const metadata: Metadata = {
  title: { absolute: "Manage your Discovery Day booking | The Zero Miles Meat Company" },
  // The token is a password: keep it out of referrers.
  referrer: "no-referrer",
};

export default async function ManagePage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  kickDiscoveryJobs();
  const { token } = await params;
  const db = getDb();
  const booking = await bookingByToken(db, token);
  if (!booking) notFound();
  const [day, queue, days, base] = await Promise.all([dayById(db, booking.dayId), queuePositions(db, booking), publicDays(db), bookBase()]);
  if (!day) notFound();

  const waiting = booking.status === "waitlist";
  const alternatives = days
    .filter((d) => d.bookable && d.left > 0 && !(booking.status === "confirmed" && d.id === booking.dayId))
    .map((d) => ({ id: d.id, label: dateLong(d.dayDate), left: d.left }));

  return (
    <main className="wrap mg">
      <ManagePanel
        token={token}
        base={base}
        status={booking.status}
        name={booking.fullName}
        when={waiting && queue.length ? dateList(queue.map((q) => q.dayDate)) : dateLong(day.dayDate)}
        dayLabel={dateLong(day.dayDate)}
        time={timeRange(day.startTime, day.endTime)}
        venue={day.venue}
        email={booking.email}
        attending={attendingLabel(booking.attending)}
        reference={booking.ref}
        queue={queue.map((q) => `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${q.dayDate}T12:00:00Z`))}: ${q.position}`).join(", ")}
        offerDeadline={booking.status === "offered" && booking.offerExpiresAt ? formatDeadline(booking.offerExpiresAt) : null}
        alternatives={alternatives}
      />
    </main>
  );
}
