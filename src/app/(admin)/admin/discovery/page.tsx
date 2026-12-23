import type { Metadata } from "next";
import Link from "next/link";
import { inputClass, labelClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { STATUS_LABELS, dateShort, type DiscoveryStatus } from "@/lib/discovery";
import { dayTiles, listBookings, ndaLabel, ndaQueue, offerLabel } from "@/server/discovery/admin";
import { kickDiscoveryJobs } from "@/server/discovery/jobs";
import { bookUrl } from "@/server/discovery/urls";
import { requireZmmcUser } from "@/server/session";
import { DiscoveryTabs, PageHead, StatusPill } from "./parts";

export const metadata: Metadata = { title: "Discovery Days" };

const STATUSES = Object.keys(STATUS_LABELS) as DiscoveryStatus[];

type Search = { q?: string; day?: string; status?: string };

export default async function DiscoveryAdminPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireZmmcUser();
  kickDiscoveryJobs();
  const s = await searchParams;
  const db = getDb();
  const tiles = await dayTiles(db, user);
  const dayId = tiles.some((t) => t.id === s.day) ? s.day : undefined;
  const status = STATUSES.includes(s.status as DiscoveryStatus) ? (s.status as DiscoveryStatus) : undefined;
  const q = s.q?.trim().slice(0, 100) || undefined;
  const [rows, nda] = await Promise.all([listBookings(db, user, { q, dayId, status }), ndaQueue(db, user)]);
  const exportQuery = new URLSearchParams(Object.entries({ q, day: dayId, status }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="space-y-6">
      <PageHead
        title="Discovery Days"
        intro={
          <>
            Bookings from the public booking page at{" "}
            <a href={bookUrl()} className={linkClass}>
              {bookUrl().replace(/^https?:\/\//, "")}
            </a>
            .
          </>
        }
      />
      <DiscoveryTabs current="/admin/discovery" ndaCount={nda.length} />

      <section aria-label="Dates" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <Link
            key={t.id}
            href={`/admin/discovery?day=${t.id}`}
            className={`rounded-lg border p-3 hover:border-teal ${t.id === dayId ? "border-teal bg-cream-50" : "border-teal/15 bg-white"}`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-xl font-semibold text-teal">{dateShort(t.dayDate)}</h2>
              {!t.isOpen ? <span className="text-xs font-semibold uppercase text-red-800">Closed</span> : null}
            </div>
            <p className="text-2xl font-semibold">
              {t.taken}
              <span className="text-sm font-normal text-muted"> / {t.capacity} farms</span>
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-teal/10">
              <div className="h-full bg-gold" style={{ width: `${Math.min(100, t.capacity ? (t.taken / t.capacity) * 100 : 100)}%` }} />
            </div>
            <p className="mt-1 text-sm text-muted">
              {t.people} {t.people === 1 ? "person" : "people"}
              {t.offered ? `, ${t.offered} offered` : ""}
              {t.waiting ? `, ${t.waiting} waiting` : ""}
            </p>
          </Link>
        ))}
      </section>

      <form method="get" className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" role="search">
        <div>
          <label htmlFor="q" className={labelClass}>
            Search
          </label>
          <input id="q" name="q" defaultValue={q} placeholder="Name, email, location, postcode or ref" className={inputClass} />
        </div>
        <div>
          <label htmlFor="day" className={labelClass}>
            Date
          </label>
          <select id="day" name="day" defaultValue={dayId ?? ""} className={inputClass}>
            <option value="">All dates</option>
            {tiles.map((t) => (
              <option key={t.id} value={t.id}>
                {dateShort(t.dayDate)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="status" className={labelClass}>
            Status
          </label>
          <select id="status" name="status" defaultValue={status ?? ""} className={inputClass}>
            <option value="">All statuses</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={secondaryButtonClass}>
          Filter
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">
          {rows.length} booking{rows.length === 1 ? "" : "s"}
          {q || dayId || status ? (
            <>
              {" "}
              matching.{" "}
              <Link href="/admin/discovery" className={linkClass}>
                Clear filters
              </Link>
            </>
          ) : null}
        </p>
        <a href={`/admin/discovery/export${exportQuery ? `?${exportQuery}` : ""}`} className={secondaryButtonClass}>
          Download CSV
        </a>
      </div>

      {rows.length ? (
        <div className="overflow-x-auto rounded-lg border border-teal/15 bg-white">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="border-b border-teal/15 bg-cream-50 text-muted">
              <tr>
                <th className="p-3 font-medium">Name</th>
                <th className="p-3 font-medium">Phone</th>
                <th className="p-3 font-medium">Location</th>
                <th className="p-3 font-medium">People</th>
                <th className="p-3 font-medium">Land</th>
                <th className="p-3 font-medium">Funding</th>
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium">NDA</th>
                <th className="p-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-b border-teal/10 last:border-0 align-top">
                  <td className="p-3">
                    <div className="font-medium">{b.fullName}</div>
                    <div className="text-muted">{b.farmName}</div>
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <a href={`tel:${b.phone.replace(/\s/g, "")}`} className={linkClass}>
                      {b.phone}
                    </a>
                  </td>
                  <td className="p-3">
                    {b.location}
                    <div className="text-muted">{b.postcode}</div>
                  </td>
                  <td className="p-3">{b.attending}</td>
                  <td className="p-3">{b.land}</td>
                  <td className="p-3">{b.funding}</td>
                  <td className="p-3 whitespace-nowrap">{(b.waitingDates.length ? b.waitingDates : [b.dayDate]).map(dateShort).join(", ")}</td>
                  <td className="p-3">
                    <StatusPill status={b.status} />
                    {b.status === "offered" ? <div className="mt-1 text-muted">until {offerLabel(b)}</div> : null}
                  </td>
                  <td className="p-3">{ndaLabel(b)}</td>
                  <td className="p-3">
                    <Link href={`/admin/discovery/${b.id}`} className={linkClass}>
                      View<span className="sr-only"> {b.fullName}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted">{q || dayId || status ? "No bookings match." : "No bookings yet."}</p>
      )}
    </div>
  );
}
