import Link from "next/link";
import { linkClass } from "@/components/ui";
import { formatDate, formatDateWithDay } from "@/lib/format";
import { FREQUENCY_LABELS } from "@/lib/standing-orders";
import type { WeekDemand } from "@/server/data";

/** Birds on order week by week: orders on packaging days plus planned orders still to come. */
export function WeekTable({ weeks, compact = false }: { weeks: WeekDemand[]; compact?: boolean }) {
  return (
    <ul className="space-y-3">
      {weeks.map((w) => (
        <li key={w.monday} className="rounded-lg border border-teal/15 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">w/c {formatDate(w.monday)}</h3>
            <p className="text-base">
              <strong className="tabular-nums">{w.packed + w.loose}</strong> birds · {w.packed} packed · {w.loose} loose
            </p>
          </div>
          <p className="text-sm text-muted">
            {w.packagingDays.length
              ? w.packagingDays.map((d, i) => (
                  <span key={d.id}>
                    {i ? ", " : ""}
                    Packing{" "}
                    <Link href={`/packaging/${d.id}`} className={linkClass}>
                      {formatDateWithDay(d.date)}
                    </Link>
                  </span>
                ))
              : "No packaging day set up yet"}
          </p>
          {!compact && w.rows.length ? (
            <table className="mt-2 w-full text-sm">
              <caption className="sr-only">Orders in the week of {formatDate(w.monday)}</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col" className="py-1 font-medium">
                    Customer
                  </th>
                  <th scope="col" className="py-1 pl-4 text-right font-medium">
                    Packed
                  </th>
                  <th scope="col" className="py-1 pl-4 text-right font-medium">
                    Loose
                  </th>
                  <th scope="col" className="hidden py-1 pl-3 font-medium sm:table-cell">
                    Extras
                  </th>
                </tr>
              </thead>
              <tbody>
                {w.rows.map((r) => (
                  <tr key={r.orderId ?? r.planId} className="border-t border-teal/10">
                    <td className="py-1">
                      {r.customerName}
                      <span className="block text-xs text-muted">
                        {r.frequency ? FREQUENCY_LABELS[r.frequency] : "Added on the day"}
                        {r.orderId ? "" : ", not on a packaging day yet"}
                      </span>
                    </td>
                    <td className="py-1 pl-4 text-right tabular-nums">{r.packed || ""}</td>
                    <td className="py-1 pl-4 text-right tabular-nums">{r.loose || ""}</td>
                    <td className="hidden py-1 pl-3 sm:table-cell">{r.extras.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : !w.rows.length ? (
            <p className="mt-1 text-sm text-muted">No orders.</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
