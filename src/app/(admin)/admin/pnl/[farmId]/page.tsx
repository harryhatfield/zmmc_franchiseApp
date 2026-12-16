import type { Metadata } from "next";
import Link from "next/link";
import { PnlView } from "@/components/pnl/PnlView";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { farmPnl, getFarm } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "P&L" };

/** A farm's P&L for ZMMC. Costs are entered in the farm's portal (View as farmer portal). */
export default async function AdminPnlPage({ params, searchParams }: { params: Promise<{ farmId: string }>; searchParams: Promise<{ season?: string }> }) {
  const user = await requireZmmcUser();
  const farmId = routeId((await params).farmId);
  const q = await searchParams;
  const db = getDb();
  const farm = await orNotFound(getFarm(db, user, farmId));
  const p = await orNotFound(farmPnl(db, user, { farmId, seasonId: q.season }));
  return (
    <div className="space-y-6">
      <div>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href={`/admin/farms/${farmId}`} className={linkClass}>
            {farm.name}
          </Link>
          <Link href={`/admin/fees/${farmId}`} className={linkClass}>
            Franchise fees
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">
          P&amp;L: {farm.name}
          {p.season ? `, ${p.season.name}` : ""}
        </h1>
        <p className="mt-1 text-muted">Costs are entered by the farm. To add or change one, use View as farmer portal.</p>
      </div>
      <PnlView p={p} basePath={`/admin/pnl/${farmId}`} editCosts={false} />
    </div>
  );
}
