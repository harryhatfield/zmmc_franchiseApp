import Link from "next/link";
import { Figure } from "@/components/fees/FeeStatement";
import { cardClass, linkClass } from "@/components/ui";
import { monthLabel } from "@/lib/fees";
import { formatCount, formatDate, formatPence } from "@/lib/format";
import { BASIS_LABELS, COST_BASIS, COST_CATEGORIES, COST_LABELS, formatPerBird } from "@/lib/pnl";
import type { FarmPnl } from "@/server/data";

const signed = (pence: number) => (pence < 0 ? `-${formatPence(-pence)}` : formatPence(pence));
const tone = (pence: number) => (pence < 0 ? "text-red-900" : "");

/**
 * A farm's P&L for a season. basePath is the page it sits on; links add ?season=. With
 * `editCosts`, each cost links to its edit page.
 */
export function PnlView({ p, basePath, editCosts, addForm }: { p: FarmPnl; basePath: string; editCosts: boolean; addForm?: React.ReactNode }) {
  if (!p.season || !p.total || !p.perBird) return <p className="text-muted">No seasons yet.</p>;
  const t = p.total;
  const over = t.costsTotal.actual - t.costsTotal.budget;
  return (
    <div className="space-y-6">
      {p.seasons.length > 1 ? (
        <nav aria-label="Season" className="flex flex-wrap gap-3 text-sm">
          {p.seasons.map((s) =>
            s.id === p.season!.id ? (
              <span key={s.id} aria-current="page" className="rounded-md bg-teal px-3 py-1 font-semibold text-cream">
                {s.name}
              </span>
            ) : (
              <Link key={s.id} href={`${basePath}?season=${s.id}`} className={`${linkClass} px-1 py-1`}>
                {s.name}
              </Link>
            ),
          )}
        </nav>
      ) : null}

      <section aria-label="Season totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Revenue" value={formatPence(t.revenuePence)} note={`${formatCount(t.invoices)} ${t.invoices === 1 ? "invoice" : "invoices"}`} />
        <Figure
          label="Costs"
          value={formatPence(t.costsTotal.actual)}
          note={t.costsTotal.budget ? `Budget ${formatPence(t.costsTotal.budget)}${over ? `, ${over > 0 ? "over" : "under"} by ${formatPence(Math.abs(over))}` : ""}` : "No budget: standards not set"}
        />
        <Figure label="ZMMC fees" value={formatPence(t.fees.totalPence)} note="Before VAT" />
        <Figure label="Profit" value={signed(t.profitPence)} note={`At budget costs ${signed(t.budgetProfitPence)}`} strong />
      </section>

      <section aria-label="Per bird" className={`${cardClass} grid grid-cols-2 gap-3 text-sm sm:grid-cols-5`}>
        <PerBird label="Chicks placed" value={formatCount(t.chicksPlaced)} />
        <PerBird label="Birds slaughtered" value={formatCount(t.birdsSlaughtered)} />
        <PerBird label="Revenue per bird" value={p.perBird.revenue === null ? "None yet" : formatPence(p.perBird.revenue)} />
        <PerBird label="Cost per bird" value={p.perBird.costs === null ? "None yet" : formatPence(p.perBird.costs)} />
        <PerBird label="Profit per bird" value={p.perBird.profit === null ? "None yet" : signed(p.perBird.profit)} className={p.perBird.profit !== null ? tone(p.perBird.profit) : ""} />
      </section>
      <p className="text-sm text-muted">Per bird figures are over birds slaughtered. Costs and fees exclude VAT.</p>

      <section aria-labelledby="by-category" className={`${cardClass} overflow-x-auto`}>
        <h2 id="by-category" className="mb-2 font-serif text-2xl font-semibold text-teal">
          Costs against budget
        </h2>
        <table className="w-full text-sm tabular-nums [&_td]:whitespace-nowrap">
          <thead className="text-left text-muted">
            <tr>
              <th scope="col" className="py-1 font-medium">Cost</th>
              <th scope="col" className="hidden py-1 pl-3 font-medium sm:table-cell">Standard</th>
              <th scope="col" className="py-1 pl-3 text-right font-medium">Actual</th>
              <th scope="col" className="py-1 pl-3 text-right font-medium">Budget</th>
              <th scope="col" className="py-1 pl-3 text-right font-medium">Difference</th>
            </tr>
          </thead>
          <tbody>
            {COST_CATEGORIES.map((c) => {
              const line = t.costs[c];
              const diff = line.actual - line.budget;
              return (
                <tr key={c} className="border-t border-teal/10">
                  <th scope="row" className="py-2 text-left font-normal">{COST_LABELS[c]}</th>
                  <td className="hidden py-2 pl-3 text-muted sm:table-cell">
                    {p.standards[c] ? `${formatPerBird(p.standards[c])} ${BASIS_LABELS[COST_BASIS[c]]}` : "Not set"}
                  </td>
                  <td className="py-2 pl-3 text-right">{formatPence(line.actual)}</td>
                  <td className="py-2 pl-3 text-right">{formatPence(line.budget)}</td>
                  <td className={`py-2 pl-3 text-right ${diff > 0 ? "text-red-900" : ""}`}>{diff === 0 ? "" : `${diff > 0 ? "+" : "-"}${formatPence(Math.abs(diff))}`}</td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-teal/30 font-semibold">
              <th scope="row" className="py-2 text-left">Total</th>
              <td className="hidden sm:table-cell" />
              <td className="py-2 pl-3 text-right">{formatPence(t.costsTotal.actual)}</td>
              <td className="py-2 pl-3 text-right">{formatPence(t.costsTotal.budget)}</td>
              <td className={`py-2 pl-3 text-right ${over > 0 ? "text-red-900" : ""}`}>{over === 0 ? "" : `${over > 0 ? "+" : "-"}${formatPence(Math.abs(over))}`}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section aria-labelledby="by-month" className={`${cardClass} overflow-x-auto`}>
        <h2 id="by-month" className="mb-2 font-serif text-2xl font-semibold text-teal">
          By month
        </h2>
        {p.months.length === 0 ? (
          <p className="text-muted">Nothing yet this season.</p>
        ) : (
          <table className="w-full text-sm tabular-nums [&_td]:whitespace-nowrap">
            <thead className="text-left text-muted">
              <tr>
                <th scope="col" className="py-1 font-medium">Month</th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">Revenue</th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">Costs</th>
                <th scope="col" className="hidden py-1 pl-3 text-right font-medium sm:table-cell">Budget</th>
                <th scope="col" className="hidden py-1 pl-3 text-right font-medium sm:table-cell">Fees</th>
                <th scope="col" className="py-1 pl-3 text-right font-medium">Profit</th>
              </tr>
            </thead>
            <tbody>
              {p.months.map((m) => (
                <tr key={m.month} className="border-t border-teal/10">
                  <th scope="row" className="py-2 text-left font-normal">
                    {monthLabel(m.month)}
                    <span className="block text-xs text-muted">
                      {[m.chicksPlaced ? `${formatCount(m.chicksPlaced)} chicks placed` : "", m.birdsSlaughtered ? `${formatCount(m.birdsSlaughtered)} slaughtered` : ""].filter(Boolean).join(" · ")}
                    </span>
                  </th>
                  <td className="py-2 pl-3 text-right">{formatPence(m.revenuePence)}</td>
                  <td className="py-2 pl-3 text-right">{formatPence(m.costsTotal.actual)}</td>
                  <td className="hidden py-2 pl-3 text-right text-muted sm:table-cell">{formatPence(m.costsTotal.budget)}</td>
                  <td className="hidden py-2 pl-3 text-right sm:table-cell">{formatPence(m.fees.totalPence)}</td>
                  <td className={`py-2 pl-3 text-right font-semibold ${tone(m.profitPence)}`}>{signed(m.profitPence)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-teal/30 font-semibold">
                <th scope="row" className="py-2 text-left">Season</th>
                <td className="py-2 pl-3 text-right">{formatPence(t.revenuePence)}</td>
                <td className="py-2 pl-3 text-right">{formatPence(t.costsTotal.actual)}</td>
                <td className="hidden py-2 pl-3 text-right sm:table-cell">{formatPence(t.costsTotal.budget)}</td>
                <td className="hidden py-2 pl-3 text-right sm:table-cell">{formatPence(t.fees.totalPence)}</td>
                <td className={`py-2 pl-3 text-right ${tone(t.profitPence)}`}>{signed(t.profitPence)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      {addForm}

      <section aria-labelledby="costs" className="space-y-3">
        <h2 id="costs" className="font-serif text-2xl font-semibold text-teal">
          Costs entered
        </h2>
        {p.costs.length === 0 ? (
          <p className="text-muted">No costs entered this season.</p>
        ) : (
          <ul className="divide-y divide-teal/10">
            {[...p.costs].reverse().map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span>
                  {editCosts ? (
                    <Link href={`/pnl/costs/${c.id}`} className={linkClass}>
                      {COST_LABELS[c.category]}
                    </Link>
                  ) : (
                    <span className="font-medium">{COST_LABELS[c.category]}</span>
                  )}
                  <span className="text-sm text-muted">
                    {" "}
                    {formatDate(c.date)}
                    {c.supplier ? ` · ${c.supplier}` : ""}
                    {c.description ? ` · ${c.description}` : ""}
                  </span>
                </span>
                <span className="tabular-nums">{formatPence(c.amountPence)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function PerBird({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <p className="text-muted">{label}</p>
      <p className={`font-semibold tabular-nums ${className}`}>{value}</p>
    </div>
  );
}
