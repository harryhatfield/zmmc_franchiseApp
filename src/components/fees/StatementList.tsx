import Link from "next/link";
import { linkClass } from "@/components/ui";
import { formatBps, monthLabel, statementNumber, type StatementStatus } from "@/lib/fees";
import { formatDate, formatPence } from "@/lib/format";
import type { FeeStatementSummary } from "@/server/data";

const STATUS: Record<StatementStatus, { label: string; className: string }> = {
  paid: { label: "Paid", className: "bg-cream-50 text-teal" },
  due: { label: "Due", className: "bg-gold/20 text-ink" },
  overdue: { label: "Overdue", className: "bg-red-100 font-semibold text-red-900" },
};

export function StatusBadge({ status }: { status: StatementStatus }) {
  const s = STATUS[status];
  return <span className={`inline-block rounded px-2 py-0.5 text-sm ${s.className}`}>{s.label}</span>;
}

/**
 * Monthly fee statements: what is owed for each finished month, Management Service Fee and
 * Marketing Levy shown separately. `farmName` adds a farm column (network list); `actions`
 * renders anything extra for a row, such as ZMMC's "mark paid".
 */
export function StatementList({
  statements,
  showFarm = false,
  showEmailed = false,
  actions,
}: {
  statements: (FeeStatementSummary & { farmName?: string })[];
  showFarm?: boolean;
  /** ZMMC: when each statement was emailed to the farm. */
  showEmailed?: boolean;
  actions?: (s: FeeStatementSummary) => React.ReactNode;
}) {
  if (!statements.length) return <p className="text-muted">No statements.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="border-b border-teal/20 text-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">Statement</th>
            {showFarm ? <th scope="col" className="py-2 pr-3 font-medium">Farm</th> : null}
            <th scope="col" className="py-2 pr-3 font-medium">Month</th>
            <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Management Service Fee</th>
            <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Marketing Levy</th>
            <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">VAT</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Total</th>
            <th scope="col" className="py-2 pr-3 font-medium">Due</th>
            <th scope="col" className="py-2 pr-3 font-medium">Status</th>
            {actions ? <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {statements.map((s) => (
            <tr key={s.id} className="border-b border-teal/10 align-top">
              <td className="py-2 pr-3">
                <Link href={`/fee-statement/${s.id}`} className={linkClass}>
                  {statementNumber(s.number)}
                </Link>
              </td>
              {showFarm ? <td className="py-2 pr-3">{s.farmName}</td> : null}
              <td className="py-2 pr-3">
                {monthLabel(s.month)}
                {s.revenueNow !== null ? (
                  <span className="block text-xs text-red-900">Invoices changed since: now {formatPence(s.revenueNow)}</span>
                ) : null}
              </td>
              <td className="hidden py-2 pr-3 text-right sm:table-cell">
                {formatPence(s.msfPence)} <span className="text-muted">({formatBps(s.msfRateBps)})</span>
              </td>
              <td className="hidden py-2 pr-3 text-right sm:table-cell">
                {formatPence(s.levyPence)} <span className="text-muted">({formatBps(s.marketingLevyBps)})</span>
              </td>
              <td className="hidden py-2 pr-3 text-right sm:table-cell">
                {formatPence(s.vatPence)} <span className="text-muted">({formatBps(s.vatRateBps)})</span>
              </td>
              <td className="py-2 pr-3 text-right font-semibold">{formatPence(s.totalPence)}</td>
              <td className="py-2 pr-3">{formatDate(s.dueDate)}</td>
              <td className="py-2 pr-3">
                <StatusBadge status={s.status} />
                {s.paidOn ? <span className="block text-xs text-muted">{formatDate(s.paidOn)}</span> : null}
                {showEmailed ? <span className="block text-xs text-muted">{s.emailedAt ? `Emailed ${formatDate(s.emailedAt)}` : "Not emailed yet"}</span> : null}
              </td>
              {actions ? <td className="py-2">{actions(s)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Outstanding and overdue at a glance. */
export function OwedSummary({ outstandingPence, overduePence, nextDue }: { outstandingPence: number; overduePence: number; nextDue: string | null }) {
  if (!outstandingPence) return <p className="text-muted">Nothing owed on statements.</p>;
  return (
    <p>
      <span className="font-semibold">{formatPence(outstandingPence)} owed</span>
      {overduePence ? <span className="font-semibold text-red-900">, {formatPence(overduePence)} overdue</span> : null}
      {nextDue ? <span className="text-muted">. Next due {formatDate(nextDue)}.</span> : null}
    </p>
  );
}
