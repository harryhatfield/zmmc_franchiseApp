import type { Metadata } from "next";
import Link from "next/link";
import { OwedSummary, StatementList } from "@/components/fees/StatementList";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { FEE_TERMS_DAYS } from "@/lib/fees";
import { allFeeStatements } from "@/server/data";
import { canManageFeeSettings } from "@/server/permissions";
import { requireZmmcUser } from "@/server/session";
import { FeeNotice, StatementActions } from "./StatementActions";

export const metadata: Metadata = { title: "Fee statements" };

/** Every farm's monthly fee statements: unpaid by default, or all. */
export default async function AdminFeesPage({ searchParams }: { searchParams: Promise<{ show?: string; done?: string }> }) {
  const user = await requireZmmcUser();
  const q = await searchParams;
  const show = q.show === "all" ? "all" : "unpaid";
  const data = await allFeeStatements(getDb(), user, { show });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Fee statements</h1>
        <p className="mt-1 text-muted">
          Made for each farm when a month ends: the Management Service Fee and Marketing Levy on the month&apos;s invoices, due within {FEE_TERMS_DAYS} days. Set fee farms
          get none.
        </p>
      </div>
      <FeeNotice done={q.done} />
      <OwedSummary {...data} />
      <nav aria-label="Show" className="flex gap-4 text-sm">
        {show === "unpaid" ? <span className="font-semibold">Unpaid</span> : <Link href="/admin/fees" className={linkClass}>Unpaid</Link>}
        {show === "all" ? <span className="font-semibold">All</span> : <Link href="/admin/fees?show=all" className={linkClass}>All</Link>}
      </nav>
      {data.statements.length ? (
        <StatementList statements={data.statements} showFarm actions={(s) => <StatementActions s={s} admin={canManageFeeSettings(user)} returnTo="/admin/fees" />} />
      ) : (
        <p className="text-muted">{show === "unpaid" ? "Nothing unpaid." : "No statements yet."}</p>
      )}
    </div>
  );
}
