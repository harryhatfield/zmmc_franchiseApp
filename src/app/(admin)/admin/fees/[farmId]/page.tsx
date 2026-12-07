import type { Metadata } from "next";
import Link from "next/link";
import { FeeStatement } from "@/components/fees/FeeStatement";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { farmFeeStatement } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Franchise fees" };

export default async function AdminFarmFeesPage({
  params,
  searchParams,
}: {
  params: Promise<{ farmId: string }>;
  searchParams: Promise<{ year?: string; month?: string }>;
}) {
  const user = await requireZmmcUser();
  const farmId = routeId((await params).farmId);
  const q = await searchParams;
  const s = await orNotFound(farmFeeStatement(getDb(), user, { farmId, year: q.year ? Number(q.year) : undefined, month: q.month }));
  return (
    <div className="space-y-6">
      <div>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href="/admin#fees" className={linkClass}>
            Dashboard
          </Link>
          <Link href={`/admin/farms/${farmId}`} className={linkClass}>
            {s.farm.name}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Franchise fees: {s.farm.name}</h1>
      </div>
      <FeeStatement s={s} basePath={`/admin/fees/${farmId}`} linkInvoices={false} />
    </div>
  );
}
