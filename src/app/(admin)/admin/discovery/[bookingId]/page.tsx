import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { bookingDetail, datesLabel, ndaLabel, offerLabel } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";
import { adminCancelBookingAction, clearNdaSentAction } from "../actions";
import { Notice, StatusPill } from "../parts";

export const metadata: Metadata = { title: "Discovery Day booking" };

const yesNo = (v: boolean) => (v ? "Yes" : "No");

const NOTICES: Record<string, string> = {
  cancelled: "Booking cancelled and the farmer emailed.",
  "cancelled-offered": "Booking cancelled and the farmer emailed. The place has been offered to the next farm on the waiting list.",
};

export default async function BookingViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ bookingId: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const user = await requireZmmcUser();
  const { bookingId } = await params;
  const doneKey = (await searchParams).done ?? "";
  const notice = Object.hasOwn(NOTICES, doneKey) ? NOTICES[doneKey] : undefined;
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) notFound();
  const found = await bookingDetail(getDb(), user, bookingId);
  if (!found) notFound();
  const { booking: b, events } = found;
  const fields: [string, React.ReactNode][] = [
    ["Reference", b.ref],
    ["Email", <a key="e" href={`mailto:${b.email}`} className={linkClass}>{b.email}</a>],
    ["Phone", <a key="p" href={`tel:${b.phone.replace(/\s/g, "")}`} className={linkClass}>{b.phone}</a>],
    ["Farm", b.farmName || "Not given"],
    ["Location", `${b.location}, ${b.postcode}`],
    [b.status === "waitlist" ? "Waiting for" : "Discovery day", datesLabel(b)],
    ["People attending", String(b.attending)],
    ["Land", b.land],
    ["Farms now", b.enterprise.join(", ")],
    ["Sells via", b.salesRoutes.join(", ")],
    ["On site", b.site.join(", ")],
    ["Funding", b.funding],
    ["Heard via", b.heardVia],
    ["Read prospectus", yesNo(b.readProspectus)],
    ["Watched webinar", yesNo(b.watchedWebinar)],
    ["NDA", ndaLabel(b)],
    ["Dietary or access needs", b.needs || "None"],
    ["Marketing opt-in", yesNo(b.marketingOptIn)],
    ["Offer expires", offerLabel(b) || "No offer"],
    ["Latest update", b.latestUpdate || "None"],
    ["Last waiting list email", b.lastWaitlistEmailAt ? formatDateTime(b.lastWaitlistEmailAt) : "Never"],
    ["Booked at", formatDateTime(b.createdAt)],
    ["Last change", formatDateTime(b.updatedAt)],
  ];
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/discovery" className={linkClass}>
          Back to bookings
        </Link>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-serif text-3xl font-semibold text-teal">{b.fullName}</h1>
        <StatusPill status={b.status} />
      </div>
      {notice ? <Notice>{notice}</Notice> : null}
      <dl className={`${cardClass} grid gap-x-6 gap-y-3 sm:grid-cols-2`}>
        {fields.map(([k, v]) => (
          <div key={k}>
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="font-medium break-words">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 md:grid-cols-2">
        {b.status !== "cancelled" ? (
          <section className={`${cardClass} space-y-3`} aria-labelledby="cancel">
            <h2 id="cancel" className="font-serif text-2xl font-semibold text-teal">
              Cancel this booking
            </h2>
            <ActionForm action={adminCancelBookingAction} submitLabel="Cancel booking" pendingLabel="Cancelling" submitClassName={secondaryButtonClass}>
              <input type="hidden" name="bookingId" value={b.id} />
              <p className="text-sm text-muted">
                {b.status === "waitlist"
                  ? "Takes the farmer off the waiting list and emails them."
                  : "Emails the farmer, and offers the place to the next farm on that date's waiting list."}
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" className="mt-1 size-5" /> Yes, cancel {b.fullName}&apos;s booking
              </label>
            </ActionForm>
          </section>
        ) : null}
        {b.ndaWilling && b.ndaSentAt ? (
          <section className={`${cardClass} space-y-3`} aria-labelledby="nda">
            <h2 id="nda" className="font-serif text-2xl font-semibold text-teal">
              NDA
            </h2>
            <ActionForm action={clearNdaSentAction} submitLabel="Send the NDA again" pendingLabel="Saving" submitClassName={secondaryButtonClass}>
              <input type="hidden" name="bookingId" value={b.id} />
              <p className="text-sm text-muted">Puts {b.fullName} back in the NDA queue, for the next CSV.</p>
            </ActionForm>
          </section>
        ) : null}
      </div>

      <section aria-labelledby="history" className="space-y-2">
        <h2 id="history" className="font-serif text-2xl font-semibold text-teal">
          History
        </h2>
        <ol className="divide-y divide-teal/10 rounded-lg border border-teal/15 bg-white text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2 p-3">
              <span>{e.text}</span>
              <span className="text-muted">
                {e.actor}, {formatDateTime(e.at)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
