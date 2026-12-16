import Link from "next/link";
import { cardClass, linkClass } from "@/components/ui";
import type { Db } from "@/db/connect";
import { monthLabel } from "@/lib/fees";
import { formatDate, formatPence } from "@/lib/format";
import { farmFeeStatement, listFeeStatements, pipelineSummary } from "@/server/data";
import type { Actor } from "@/server/permissions";

/** Farm dashboard cards for the owner (and ZMMC viewing): fees so far and the sales pipeline. */
export async function OwnerCards({ db, user, farmId }: { db: Db; user: Actor; farmId: string }) {
  const owed = await listFeeStatements(db, user, { farmId });
  const [fees, pipeline] = await Promise.all([farmFeeStatement(db, user, { farmId }), pipelineSummary(db, user, { farmId })]);
  const thisMonth = fees.months.at(-1);
  return (
    <section aria-label="Sales and fees" className="grid gap-3 sm:grid-cols-2">
      <div className={cardClass}>
        <p className="text-sm text-muted">Franchise fees {fees.year}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-teal">{fees.current.feeModel === "msf" || fees.total.totalPence ? formatPence(fees.total.totalPence) : "By agreement"}</p>
        <p className="mt-1 text-sm text-muted">
          On {formatPence(fees.total.revenuePence)} invoiced
          {thisMonth && thisMonth.rates.feeModel === "msf" ? ` · ${monthLabel(thisMonth.month)} so far ${formatPence(thisMonth.totalPence)}` : ""}
        </p>
        {owed.outstandingPence ? (
          <p className={`mt-1 text-sm ${owed.overduePence ? "font-semibold text-red-900" : "text-ink"}`}>
            {formatPence(owed.outstandingPence)} owed to ZMMC
            {owed.overduePence ? `, ${formatPence(owed.overduePence)} overdue` : owed.nextDue ? `, due ${formatDate(owed.nextDue)}` : ""}
          </p>
        ) : null}
        <Link href="/fees" className={`${linkClass} mt-2 inline-block`}>
          Fees and statements
        </Link>
      </div>
      <div className={cardClass}>
        <p className="text-sm text-muted">Sales pipeline</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-teal">{pipeline.open} open</p>
        <p className={`mt-1 text-sm ${pipeline.due.length ? "font-semibold text-red-900" : "text-muted"}`}>
          {pipeline.due.length
            ? `${pipeline.due.length} next ${pipeline.due.length === 1 ? "step" : "steps"} due: ${pipeline.due
                .slice(0, 3)
                .map((c) => c.name)
                .join(", ")}`
            : "No next steps due"}
        </p>
        <Link href="/sales/pipeline" className={`${linkClass} mt-2 inline-block`}>
          Open the pipeline
        </Link>
      </div>
    </section>
  );
}
