import type { Metadata } from "next";
import Link from "next/link";
import { SectionTabs } from "@/components/SectionTabs";
import { ActionForm } from "@/components/forms";
import { OrderFields } from "@/components/packaging/OrderFields";
import { PlanFields } from "@/components/orders/PlanFields";
import { ComingWeeks } from "@/components/orders/ComingWeeks";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { describeOrder } from "@/lib/order-text";
import { FREQUENCY_LABELS } from "@/lib/standing-orders";
import { comingWeeks, listCustomerNames, listProducts, listStandingOrders } from "@/server/data";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { createStandingOrderAction } from "./actions";

export const metadata: Metadata = { title: "Customer orders" };

export default async function OrdersPage() {
  const user = await requireFarmUser();
  const db = getDb();
  const [plans, weeks, customers, products] = await Promise.all([
    listStandingOrders(db, user, { farmId: user.farmId }),
    comingWeeks(db, user, { farmId: user.farmId, weeks: 6 }),
    listCustomerNames(db, user, user.farmId),
    listProducts(db, user, { farmId: user.farmId }),
  ]);

  return (
    <div className="space-y-8">
      <SectionTabs section="sales" current="/orders" money={canViewFinancials(user, user.farmId)} />
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Customer orders</h1>
        <p className="mt-1 text-muted">
          Orders set ahead: every week, every two weeks or one-off. When a packaging day is added, the orders due that week go onto it.
        </p>
      </div>

      <section aria-labelledby="coming" className="space-y-3">
        <h2 id="coming" className="font-serif text-2xl font-semibold text-teal">
          Birds on order, coming weeks
        </h2>
        <ComingWeeks data={weeks} />
      </section>

      <section aria-labelledby="plans" className="space-y-3">
        <h2 id="plans" className="font-serif text-2xl font-semibold text-teal">
          Set orders
        </h2>
        {plans.length === 0 ? <p className="text-muted">None yet. Add the first below.</p> : null}
        <ul className="space-y-3">
          {plans.map((p) => (
            <li key={p.plan.id} className={`${cardClass} space-y-1`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/orders/${p.plan.id}`} className={`${linkClass} text-lg`}>
                  {p.customerName}
                </Link>
                <span className="text-sm font-semibold">{FREQUENCY_LABELS[p.plan.frequency]}</span>
              </div>
              <p>{describeOrder(p.items)}</p>
              <p className="text-sm text-muted">
                {p.plan.stoppedAt
                  ? "Stopped"
                  : p.nextWeeks.length
                    ? `Next: w/c ${p.nextWeeks.map(formatDate).join(", ")}`
                    : `From w/c ${formatDate(p.plan.startDate)}`}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="new-plan" className={cardClass}>
        <h2 id="new-plan" className="mb-4 font-serif text-2xl font-semibold text-teal">
          Set an order
        </h2>
        {customers.length ? (
          <ActionForm action={createStandingOrderAction} submitLabel="Save order" pendingLabel="Saving">
            <OrderFields products={products} customers={customers} idPrefix="plan" />
            <PlanFields startDate={todayInLondon()} />
          </ActionForm>
        ) : (
          <p className="text-muted">The farm owner needs to add customers first.</p>
        )}
      </section>
    </div>
  );
}
