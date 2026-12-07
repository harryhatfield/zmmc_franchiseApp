import type { Metadata } from "next";
import { FeeStatement } from "@/components/fees/FeeStatement";
import { getDb } from "@/db/client";
import { farmFeeStatement } from "@/server/data";
import { orNotFound } from "@/server/pages";
import { requireMoneyUser } from "../sales/owner";

export const metadata: Metadata = { title: "Franchise fees" };

export default async function FeesPage({ searchParams }: { searchParams: Promise<{ year?: string; month?: string }> }) {
  const user = await requireMoneyUser();
  const q = await searchParams;
  const s = await orNotFound(farmFeeStatement(getDb(), user, { farmId: user.farmId, year: q.year ? Number(q.year) : undefined, month: q.month }));
  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-teal">Franchise fees</h1>
      <FeeStatement s={s} basePath="/fees" linkInvoices />
    </div>
  );
}
