import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { OrderStatusBadge } from "@/components/packaging/OrderStatusBadge";
import { OrderFields } from "@/components/packaging/OrderFields";
import { PlanFields } from "@/components/orders/PlanFields";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDate, formatDateWithDay } from "@/lib/format";
import { FREQUENCY_LABELS } from "@/lib/standing-orders";
import { getStandingOrder, listProducts } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";
import { setStandingOrderStoppedAction, updateStandingOrderAction } from "../actions";

export const metadata: Metadata = { title: "Customer order" };

const NOTICES: Record<string, string> = {
  new: "Order set. It goes onto the packaging day of each week it is due.",
  stopped: "Order stopped. Orders already on a packaging day stay.",
  restarted: "Order started again.",
};

export default async function PlanPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: Promise<{ saved?: string }> }) {
  const user = await requireFarmUser();
  const planId = routeId((await params).planId);
  const saved = (await searchParams).saved;
  const db = getDb();
  const data = await orNotFound(getStandingOrder(db, user, planId));
  const { plan, customer, items, made } = data;
  const products = await listProducts(db, user, { farmId: user.farmId, includeInactive: true });

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/orders" className={linkClass}>
            Customer orders
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{customer.name}</h1>
        <p className="mt-1 text-muted">
          {FREQUENCY_LABELS[plan.frequency]}
          {plan.stoppedAt ? " · stopped" : data.finished ? " · finished" : ""}
          {!plan.stoppedAt && data.nextWeeks.length ? ` · next w/c ${data.nextWeeks.map(formatDate).join(", ")}` : ""}
        </p>
      </div>

      {saved && NOTICES[saved] ? (
        <p role="status" className="rounded-md bg-teal/10 px-3 py-2 font-semibold text-teal">
          {NOTICES[saved]}
        </p>
      ) : null}

      <section aria-labelledby="edit" className={cardClass}>
        <h2 id="edit" className="mb-4 font-serif text-2xl font-semibold text-teal">
          The order
        </h2>
        <ActionForm action={updateStandingOrderAction} submitLabel="Save changes" pendingLabel="Saving">
          <input type="hidden" name="standingOrderId" value={plan.id} />
          <OrderFields products={products} items={items} reference={plan.reference} notes={plan.notes} idPrefix="edit" />
          <PlanFields frequency={plan.frequency} startDate={plan.startDate} endDate={plan.endDate} idPrefix="edit" />
        </ActionForm>
      </section>

      <section aria-labelledby="stop" className={cardClass}>
        <h2 id="stop" className="mb-3 font-serif text-2xl font-semibold text-teal">
          {plan.stoppedAt ? "Start again" : "Stop this order"}
        </h2>
        <ActionForm action={setStandingOrderStoppedAction} submitLabel={plan.stoppedAt ? "Start again" : "Stop order"} pendingLabel="Saving">
          <input type="hidden" name="standingOrderId" value={plan.id} />
          <input type="hidden" name="stopped" value={plan.stoppedAt ? "no" : "yes"} />
          <p className="text-muted">
            {plan.stoppedAt
              ? "It will go onto packaging days again from the next one set up."
              : "No more orders are made from it. To skip one week only, cancel that week's order on its packaging day."}
          </p>
        </ActionForm>
      </section>

      <section aria-labelledby="made">
        <h2 id="made" className="mb-3 font-serif text-2xl font-semibold text-teal">
          Orders made from it
        </h2>
        {made.length === 0 ? (
          <p className="text-muted">None yet.</p>
        ) : (
          <ul className="space-y-2">
            {made.map((m) => (
              <li key={m.orderId} className="flex flex-wrap items-center gap-3">
                <Link href={`/packaging/${m.dayId}/orders/${m.orderId}`} className={linkClass}>
                  {formatDateWithDay(m.date)}
                </Link>
                <OrderStatusBadge status={m.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
