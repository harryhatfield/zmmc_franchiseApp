import type { Metadata } from "next";
import { SectionTabs } from "@/components/SectionTabs";
import { ActionForm } from "@/components/forms";
import { CostFields } from "@/components/pnl/CostFields";
import { PnlView } from "@/components/pnl/PnlView";
import { cardClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { farmPnl } from "@/server/data";
import { orNotFound } from "@/server/pages";
import { requireMoneyUser } from "../sales/owner";
import { addCostAction } from "./actions";

export const metadata: Metadata = { title: "P&L" };

const DONE = { saved: "Cost saved.", removed: "Cost removed." } as const;

export default async function PnlPage({ searchParams }: { searchParams: Promise<{ season?: string; done?: string }> }) {
  const user = await requireMoneyUser();
  const q = await searchParams;
  const p = await orNotFound(farmPnl(getDb(), user, { farmId: user.farmId, seasonId: q.season }));
  const notice = q.done && q.done in DONE ? DONE[q.done as keyof typeof DONE] : null;
  const open = p.season && p.season.status !== "closed";
  return (
    <div className="space-y-6">
      <SectionTabs section="sales" current="/pnl" money />
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">P&amp;L{p.season ? `: ${p.season.name}` : ""}</h1>
        <p className="mt-1 text-muted">Revenue from the season&apos;s invoices, less the costs you enter and ZMMC&apos;s fees. The budget is ZMMC&apos;s standard cost per bird.</p>
      </div>
      {notice ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          {notice}
        </p>
      ) : null}
      <PnlView
        p={p}
        basePath="/pnl"
        editCosts={Boolean(open)}
        addForm={
          open ? (
            <section aria-labelledby="add-cost" className={cardClass}>
              <h2 id="add-cost" className="mb-4 font-serif text-2xl font-semibold text-teal">
                Add a cost
              </h2>
              <ActionForm action={addCostAction} submitLabel="Add cost" pendingLabel="Adding" resetOnSuccess>
                <input type="hidden" name="seasonId" value={p.season!.id} />
                <CostFields today={todayInLondon()} />
              </ActionForm>
            </section>
          ) : p.season ? (
            <p className="text-muted">This season is closed: its costs can no longer be changed.</p>
          ) : null
        }
      />
    </div>
  );
}
