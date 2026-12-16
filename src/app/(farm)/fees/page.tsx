import type { Metadata } from "next";
import { SectionTabs } from "@/components/SectionTabs";
import { FeeStatement } from "@/components/fees/FeeStatement";
import { OwedSummary, StatementList } from "@/components/fees/StatementList";
import { getDb } from "@/db/client";
import { FEE_TERMS_DAYS } from "@/lib/fees";
import { farmFeeStatement, listFeeStatements } from "@/server/data";
import { orNotFound } from "@/server/pages";
import { requireMoneyUser } from "../sales/owner";

export const metadata: Metadata = { title: "Franchise fees" };

export default async function FeesPage({ searchParams }: { searchParams: Promise<{ year?: string; month?: string }> }) {
  const user = await requireMoneyUser();
  const q = await searchParams;
  const db = getDb();
  // Statements first: looking at fees makes any statement now due.
  const owed = await listFeeStatements(db, user, { farmId: user.farmId });
  const s = await orNotFound(farmFeeStatement(db, user, { farmId: user.farmId, year: q.year ? Number(q.year) : undefined, month: q.month }));
  return (
    <div className="space-y-6">
      <SectionTabs section="sales" current="/fees" money />
      <h1 className="font-serif text-3xl font-semibold text-teal">Franchise fees</h1>
      <section aria-labelledby="statements" className="space-y-3">
        <h2 id="statements" className="font-serif text-2xl font-semibold text-teal">
          Statements
        </h2>
        <p className="text-muted">
          When a month ends, ZMMC&apos;s statement for it is made here: the Management Service Fee and Marketing Levy owed on that month&apos;s invoices, plus VAT, due within {FEE_TERMS_DAYS} days.
        </p>
        <OwedSummary {...owed} />
        {owed.statements.length ? <StatementList statements={owed.statements} /> : null}
      </section>
      <section aria-labelledby="by-month" className="space-y-3">
        <h2 id="by-month" className="font-serif text-2xl font-semibold text-teal">
          Fees by month
        </h2>
        <FeeStatement s={s} basePath="/fees" linkInvoices />
      </section>
    </div>
  );
}
