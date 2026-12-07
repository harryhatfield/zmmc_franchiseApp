import type { Metadata } from "next";
import Link from "next/link";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatCount, formatDate, formatDateWithDay, formatPence } from "@/lib/format";
import { type Fees, describeRates, monthLabel } from "@/lib/fees";
import { activeTicketCounts, type BirdSource, networkDashboard, networkFees } from "@/server/data";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

const SOURCE: Record<BirdSource, string> = {
  batches: "batches on pasture",
  brooding: "brooding, not yet split",
  plan: "season plan",
};

const pct = (bps: number) => `${(bps / 100).toFixed(1)}%`;

function Tile({ label, value, note, alert = false }: { label: string; value: string; note?: string; alert?: boolean }) {
  return (
    <div className={`${cardClass} ${alert ? "border-red-800/40 bg-red-50" : ""}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-3xl font-semibold tabular-nums ${alert ? "text-red-900" : "text-teal"}`}>{value}</p>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
    </div>
  );
}

function FeeCell({ f, strong = false, setFee = false }: { f: Fees; strong?: boolean; setFee?: boolean }) {
  return (
    <td className="py-2 pl-3 text-right tabular-nums">
      <span className={strong ? "font-semibold" : ""}>{setFee ? "By agreement" : formatPence(f.totalPence)}</span>
      <span className="block text-xs text-muted">on {formatPence(f.revenuePence)}</span>
    </td>
  );
}

function ToSell({ n }: { n: number }) {
  if (n < 0) return <span className="font-semibold text-red-900">{formatCount(-n)} over</span>;
  return <span className={n > 0 ? "font-semibold" : "text-muted"}>{formatCount(n)}</span>;
}

export default async function AdminDashboardPage() {
  const user = await requireZmmcUser();
  const db = getDb();
  const [data, tickets, fees] = await Promise.all([networkDashboard(db, user, { weeks: 8 }), activeTicketCounts(db, user), networkFees(db, user)]);
  const { totals, weeks, mortality, thresholdBps } = data;
  const openTickets = [...tickets.values()].reduce((s, n) => s + n, 0);

  return (
    <div className="space-y-10">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Network</h1>
        <p className="mt-1 text-muted">Fees, planned slaughters, orders and mortality across every farm.</p>
      </div>

      <section aria-label="Network figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Farms" value={formatCount(totals.farms)} note={`${totals.activeFarms} active`} />
        <Tile label="Chicks delivered" value={formatCount(totals.chicks)} note={`${formatCount(totals.alive)} alive now`} />
        <Tile
          label="Season mortality"
          value={pct(totals.bps)}
          note={`${formatCount(totals.deaths)} deaths · alert at ${pct(thresholdBps)}`}
          alert={totals.chicks > 0 && totals.bps >= thresholdBps}
        />
        <Tile label="Open tickets" value={formatCount(openTickets)} note="All farms" />
      </section>

      <section aria-labelledby="fees" className="space-y-3">
        <div>
          <h2 id="fees" className="font-serif text-2xl font-semibold text-teal">
            Franchise fees
          </h2>
          <p className="text-sm text-muted">Management Service Fee and Marketing Levy on each farm&apos;s invoiced revenue (set fee farms pay by agreement, so add nothing here). Open a farm for its fees by month. <Link href="/admin/fees" className={linkClass}>Monthly statements</Link></p>
        </div>
        <div className={`${cardClass} overflow-x-auto`}>
          <table className="w-full text-sm">
            <caption className="sr-only">Franchise fees by farm</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-1 font-medium">
                  Farm
                </th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">
                  {monthLabel(fees.month)} so far
                </th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">
                  {monthLabel(fees.lastMonth)}
                </th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">
                  {fees.year} to date
                </th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">
                  Owed on statements
                </th>
              </tr>
            </thead>
            <tbody>
              {fees.rows.map((r) => (
                <tr key={r.farmId} className="border-t border-teal/10 align-top">
                  <td className="py-2">
                    <Link href={`/admin/fees/${r.farmId}`} className={linkClass}>
                      {r.farmName}
                    </Link>
                    <span className="block text-xs text-muted">
                      {describeRates(r.current)}
                      {r.notInvoiced ? ` · ${r.notInvoiced} packed, not invoiced` : ""}
                    </span>
                  </td>
                  <FeeCell f={r.thisMonth} setFee={r.current.feeModel === "set_fee"} />
                  <FeeCell f={r.lastMonth} />
                  <FeeCell f={r.yearToDate} strong />
                  <OwedCell outstanding={r.outstandingPence} overdue={r.overduePence} />
                </tr>
              ))}
              <tr className="border-t-2 border-teal/30 align-top font-semibold">
                <td className="py-2">All farms</td>
                <FeeCell f={fees.totals.thisMonth} />
                <FeeCell f={fees.totals.lastMonth} />
                <FeeCell f={fees.totals.yearToDate} strong />
                <OwedCell outstanding={fees.totals.outstandingPence} overdue={fees.totals.overduePence} />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="slaughters" className="space-y-4">
        <div>
          <h2 id="slaughters" className="font-serif text-2xl font-semibold text-teal">
            Planned slaughters
          </h2>
          <p className="text-sm text-muted">
            Each farm&apos;s coming slaughter weeks. Expected birds come from batches on pasture where there are any, then broods not yet split, then the season plan.
            To sell is expected birds less birds on order.
          </p>
        </div>
        {weeks.length === 0 ? (
          <p className="text-muted">No slaughter weeks coming up. Farms need a current season with a saved season plan.</p>
        ) : (
          weeks.map((w) => (
            <div key={w.monday} className={cardClass}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-lg font-semibold">w/c {formatDate(w.monday)}</h3>
                <p className="text-base">
                  <strong className="tabular-nums">{formatCount(w.expected)}</strong> expected · {formatCount(w.ordered)} ordered · <ToSell n={w.toSell} /> to sell
                  {w.over ? <span className="font-semibold text-red-900"> · {formatCount(w.over)} over</span> : null}
                </p>
              </div>
              <table className="mt-3 w-full text-sm">
                <caption className="sr-only">Slaughters in the week of {formatDate(w.monday)}</caption>
                <thead>
                  <tr className="text-left text-muted">
                    <th scope="col" className="py-1 font-medium">
                      Farm
                    </th>
                    <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                      Expected
                    </th>
                    <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                      Ordered
                    </th>
                    <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                      To sell
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {w.farms.map((f) => (
                    <tr key={f.farmId} className="border-t border-teal/10 align-top">
                      <td className="py-2">
                        <Link href={`/admin/farms/${f.farmId}`} className={linkClass}>
                          {f.farmName}
                        </Link>
                        <span className="block text-xs text-muted">
                          {formatDateWithDay(f.slaughterDate)} · {f.batchCodes.length ? `batch ${f.batchCodes.join(", ")}` : SOURCE[f.source]}
                        </span>
                      </td>
                      <td className="py-2 pl-3 text-right tabular-nums">{formatCount(f.expected)}</td>
                      <td className="py-2 pl-3 text-right tabular-nums">
                        {formatCount(f.ordered)}
                        {f.ordered ? (
                          <span className="block text-xs text-muted">
                            {f.packed} packed · {f.loose} loose · {f.customers} {f.customers === 1 ? "customer" : "customers"}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pl-3 text-right tabular-nums">
                        <ToSell n={f.toSell} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </section>

      <section aria-labelledby="mortality" className="space-y-3">
        <div>
          <h2 id="mortality" className="font-serif text-2xl font-semibold text-teal">
            Mortality by farm
          </h2>
          <p className="text-sm text-muted">This season to date, from arrival. Red at or above the alert threshold of {pct(thresholdBps)}.</p>
        </div>
        <div className={`${cardClass} overflow-x-auto`}>
          <table className="w-full text-sm">
            <caption className="sr-only">Mortality by farm this season</caption>
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-1 font-medium">
                  Farm
                </th>
                <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                  Chicks
                </th>
                <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                  Deaths
                </th>
                <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                  Mortality
                </th>
                <th scope="col" className="hidden whitespace-nowrap py-1 pl-3 text-right font-medium sm:table-cell">
                  Last 7 days
                </th>
                <th scope="col" className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                  Alive
                </th>
              </tr>
            </thead>
            <tbody>
              {mortality.map((m) => (
                <tr key={m.farmId} className="border-t border-teal/10 align-top">
                  <td className="py-2">
                    <Link href={`/admin/farms/${m.farmId}`} className={linkClass}>
                      {m.farmName}
                    </Link>
                    <span className="block text-xs text-muted">
                      {m.seasonName ? `${m.seasonName} · ${m.broodsBrooding} brooding · ${m.batchesOnPasture} on pasture` : "No current season"}
                    </span>
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums">{formatCount(m.chicks)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{formatCount(m.deaths)}</td>
                  <td className={`py-2 pl-3 text-right tabular-nums ${m.overThreshold ? "font-semibold text-red-900" : ""}`}>{m.chicks ? pct(m.bps) : "None yet"}</td>
                  <td className="hidden py-2 pl-3 text-right tabular-nums sm:table-cell">{formatCount(m.deathsLast7Days)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{formatCount(m.alive)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function OwedCell({ outstanding, overdue }: { outstanding: number; overdue: number }) {
  return (
    <td className="py-2 pl-3 text-right tabular-nums">
      {outstanding ? formatPence(outstanding) : <span className="text-muted">None</span>}
      {overdue ? <span className="block text-xs font-semibold text-red-900">{formatPence(overdue)} overdue</span> : null}
    </td>
  );
}
