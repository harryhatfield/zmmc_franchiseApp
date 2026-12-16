import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { CostFields } from "@/components/pnl/CostFields";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { getCost } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireMoneyUser } from "../../../sales/owner";
import { removeCostAction, updateCostAction } from "../../actions";

export const metadata: Metadata = { title: "Change a cost" };

export default async function CostPage({ params }: { params: Promise<{ costId: string }> }) {
  const user = await requireMoneyUser();
  const id = routeId((await params).costId);
  const cost = await orNotFound(getCost(getDb(), user, id));
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/pnl#costs" className={linkClass}>
            P&amp;L
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Change a cost</h1>
      </div>
      <section className={cardClass}>
        <ActionForm action={updateCostAction} submitLabel="Save cost" pendingLabel="Saving">
          <input type="hidden" name="costId" value={cost.id} />
          <CostFields cost={cost} today={todayInLondon()} />
        </ActionForm>
      </section>
      <section className={cardClass}>
        <ActionForm action={removeCostAction} submitLabel="Remove this cost" pendingLabel="Removing" submitClassName={secondaryButtonClass}>
          <input type="hidden" name="costId" value={cost.id} />
          <p className="text-muted">Only for a cost entered by mistake. It is kept on record, marked removed.</p>
        </ActionForm>
      </section>
    </div>
  );
}
