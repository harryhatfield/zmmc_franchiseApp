import Link from "next/link";
import { cardClass, linkClass } from "@/components/ui";
import { formatBps, monthLabel } from "@/lib/fees";
import { formatCount, formatDate, formatPence } from "@/lib/format";
import type { farmFeeStatement } from "@/server/data";

type Statement = Awaited<ReturnType<typeof farmFeeStatement>>;

/**
 * A farm's fee statement for a year. basePath is the page it sits on (/fees, or the admin page
 * for the farm); links add ?year= and ?month=. Farm pages link each invoice to its order.
 */
export function FeeStatement({ s, basePath, linkInvoices }: { s: Statement; basePath: string; linkInvoices: boolean }) {
  const msf = s.farm.feeModel === "msf";
  const href = (q: Record<string, string | number>) => `${basePath}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`;

  return (
    <div className="space-y-6">
      <p className="text-muted">
        {msf
          ? `Management Service Fee ${formatBps(s.farm.msfRateBps)} and Marketing Levy ${formatBps(s.farm.marketingLevyBps)}, on total revenue: every invoice dated in the month.`
          : "Set fee, by agreement with ZMMC: no Management Service Fee or Marketing Levy. Revenue is every invoice dated in the month."}
      </p>

      {s.years.length > 1 ? (
        <nav aria-label="Year" className="flex flex-wrap gap-3 text-sm">
          {s.years.map((y) =>
            y === s.year ? (
              <span key={y} aria-current="page" className="rounded-md bg-teal px-3 py-1 font-semibold text-cream">
                {y}
              </span>
            ) : (
              <Link key={y} href={href({ year: y })} className={`${linkClass} px-1 py-1`}>
                {y}
              </Link>
            ),
          )}
        </nav>
      ) : null}

      <section aria-label={`${s.year} totals`} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label={`Revenue ${s.year}`} value={formatPence(s.total.revenuePence)} note={`${formatCount(s.total.invoices)} ${s.total.invoices === 1 ? "invoice" : "invoices"}`} />
        {msf ? (
          <>
            <Figure label="Management Service Fee" value={formatPence(s.total.msfPence)} note={formatBps(s.farm.msfRateBps)} />
            <Figure label="Marketing Levy" value={formatPence(s.total.levyPence)} note={formatBps(s.farm.marketingLevyBps)} />
            <Figure label="Fees in total" value={formatPence(s.total.totalPence)} strong />
          </>
        ) : (
          <Figure label="Fees" value="By agreement" note="Set fee" strong />
        )}
      </section>

      {s.notInvoiced.orders ? (
        <p className="rounded-md border border-gold/60 bg-cream-50 px-3 py-2">
          {s.notInvoiced.orders} packed {s.notInvoiced.orders === 1 ? "order is" : "orders are"} not invoiced yet
          {s.notInvoiced.since ? ` (since ${formatDate(s.notInvoiced.since)})` : ""}. They count towards fees once invoiced.
        </p>
      ) : null}

      <section aria-labelledby="by-month" className={`${cardClass} overflow-x-auto`}>
        <h2 id="by-month" className="font-serif text-2xl font-semibold text-teal">
          By month
        </h2>
        {s.months.length === 0 ? (
          <p className="mt-2 text-muted">Nothing invoiced in {s.year}.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Fees by month, {s.year}</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-1 font-medium">Month</th>
                <th scope="col" className="hidden whitespace-nowrap py-1 pl-3 text-right font-medium sm:table-cell">Invoices</th>
                <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">Revenue</th>
                {msf ? <th scope="col" className="hidden whitespace-nowrap py-1 pl-3 text-right font-medium sm:table-cell">MSF</th> : null}
                {msf ? <th scope="col" className="hidden whitespace-nowrap py-1 pl-3 text-right font-medium sm:table-cell">Levy</th> : null}
                {msf ? <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">Fees</th> : null}
              </tr>
            </thead>
            <tbody>
              {s.months.map((m) => (
                <tr key={m.month} className="border-t border-teal/10">
                  <td className="py-2">
                    {m.invoices ? (
                      <Link href={href({ year: s.year, month: m.month }) + "#invoices"} className={linkClass}>
                        {monthLabel(m.month)}
                      </Link>
                    ) : (
                      monthLabel(m.month)
                    )}
                  </td>
                  <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatCount(m.invoices)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{formatPence(m.revenuePence)}</td>
                  {msf ? <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatPence(m.msfPence)}</td> : null}
                  {msf ? <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatPence(m.levyPence)}</td> : null}
                  {msf ? <td className="py-2 pl-3 text-right font-semibold tabular-nums">{formatPence(m.totalPence)}</td> : null}
                </tr>
              ))}
              <tr className="border-t-2 border-teal/30 font-semibold">
                <td className="py-2">Total</td>
                <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatCount(s.total.invoices)}</td>
                <td className="py-2 pl-3 text-right tabular-nums">{formatPence(s.total.revenuePence)}</td>
                {msf ? <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatPence(s.total.msfPence)}</td> : null}
                {msf ? <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatPence(s.total.levyPence)}</td> : null}
                {msf ? <td className="py-2 pl-3 text-right tabular-nums">{formatPence(s.total.totalPence)}</td> : null}
              </tr>
            </tbody>
          </table>
        )}
      </section>

      {s.monthInvoices ? <MonthInvoices s={s} linkInvoices={linkInvoices} /> : null}
    </div>
  );
}

function MonthInvoices({ s, linkInvoices }: { s: Statement; linkInvoices: boolean }) {
  const list = s.monthInvoices ?? [];
  const month = s.month;
  return (
    <section id="invoices" aria-labelledby="invoices-heading" className={cardClass}>
      <h2 id="invoices-heading" className="font-serif text-2xl font-semibold text-teal">
        {month ? `Invoices, ${monthLabel(month)}` : "Invoices"}
      </h2>
      {list.length === 0 ? (
        <p className="mt-2 text-muted">No invoices in this month.</p>
      ) : (
        <ul className="mt-3 divide-y divide-teal/10">
          {list.map((i) => (
            <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span>
                {linkInvoices ? (
                  <Link href={`/packaging/${i.packagingDayId}/orders/${i.orderId}`} className={linkClass}>
                    {i.number}
                  </Link>
                ) : (
                  <strong className="font-semibold">{i.number}</strong>
                )}{" "}
                <span className="text-muted">
                  {formatDate(i.invoiceDate)} · {i.customerName}
                </span>
              </span>
              <span className="tabular-nums">{formatPence(i.totalPence)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Figure({ label, value, note, strong = false }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={`${cardClass} ${strong ? "border-gold/60 bg-cream-50" : ""}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-teal">{value}</p>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
    </div>
  );
}
