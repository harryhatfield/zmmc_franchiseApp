import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { OrderFields } from "@/components/packaging/OrderFields";
import { OrderStatusBadge } from "@/components/packaging/OrderStatusBadge";
import { WeightSummary } from "@/components/packaging/WeightSummary";
import { cardClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDateWithDay, formatPence, formatTime } from "@/lib/format";
import { orderPlace } from "@/lib/van";
import { gramsToKg, isWholeBird } from "@/lib/packaging";
import { getInvoiceSettings, getPackagingDay, getVanDay, invoiceSettingsMissing, listCustomerNames, plannedOrdersWaiting } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { addPlannedOrdersAction, createInvoicesAction, createOrderAction } from "../actions";

export const metadata: Metadata = { title: "Packaging day" };

export default async function PackagingDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ dayId: string }>;
  searchParams: Promise<{ invoiced?: string; planned?: string }>;
}) {
  const user = await requireFarmUser();
  const dayId = routeId((await params).dayId);
  const query = await searchParams;
  const invoicedNow = Number(query.invoiced);
  const plannedNow = query.planned === undefined ? null : Number(query.planned);
  const db = getDb();
  const data = await orNotFound(getPackagingDay(db, user, dayId, user.farmId));
  const { day, season, batch, summary } = data;
  const customers = await listCustomerNames(db, user, user.farmId);
  const money = canViewFinancials(user, day.farmId);
  const settings = money ? await getInvoiceSettings(db, user, user.farmId) : null;
  const missing = settings ? invoiceSettingsMissing(settings) : [];
  const open = season.status !== "closed";
  const waiting = open ? await plannedOrdersWaiting(db, day.farmId, day.date) : 0;
  const van = await getVanDay(db, user, dayId, user.farmId);
  const live = data.orders.filter((o) => o.order.status !== "cancelled");
  const packedCount = live.filter((o) => o.order.status === "packed").length;
  const invoiced = live.filter((o) => o.invoiceNumber);
  const notExported = invoiced.filter((o) => !o.exportedAt).length;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/packaging" className={linkClass}>
            Packing
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{formatDateWithDay(day.date)}</h1>
        <p className="mt-1 text-muted">
          {season.name}
          {batch ? ` · batch ${batch.code}` : ""} · {live.length} {live.length === 1 ? "order" : "orders"}
        </p>
      </div>

      <section aria-labelledby="day-figures" className={cardClass}>
        <h2 id="day-figures" className="mb-1 font-serif text-2xl font-semibold text-teal">
          The day so far
        </h2>
        <p className="mb-3 text-base">
          <strong>{summary.birds.count}</strong> birds · {gramsToKg(summary.birds.totalGrams)} kg
          {summary.birds.count ? ` · average bird ${gramsToKg(summary.birds.averageGrams)} kg` : ""}
        </p>
        {data.slaughter ? (
          <p className="mb-3 text-base">
            From{" "}
            <Link href={`/slaughter/${data.slaughter.day.id}`} className={linkClass}>
              slaughter on {formatDateWithDay(data.slaughter.day.date)}
            </Link>
            : {data.slaughter.figures.total} slaughtered · {data.slaughter.figures.unfit} unfit · <strong>{data.slaughter.figures.fit} fit</strong>
            {data.slaughter.figures.fit >= summary.birds.count
              ? ` · ${data.slaughter.figures.fit - summary.birds.count} not yet weighed`
              : ` · ${summary.birds.count - data.slaughter.figures.fit} more weighed than fit birds: check the counts`}
          </p>
        ) : null}
        <WeightSummary rows={summary.byProduct} caption="Weights for the day by product" />
      </section>

      <section aria-labelledby="orders" className="space-y-3">
        <h2 id="orders" className="font-serif text-2xl font-semibold text-teal">
          Orders
        </h2>
        {plannedNow !== null ? (
          <p role="status" className="rounded-md bg-teal/10 px-3 py-2 font-semibold text-teal">
            {plannedNow === 0
              ? "No set customer orders were due this week."
              : `${plannedNow} set customer ${plannedNow === 1 ? "order" : "orders"} added for this week.`}
          </p>
        ) : null}
        {waiting > 0 ? (
          <div className="rounded-md border border-gold bg-cream-50 p-3">
            <p className="mb-2">
              {waiting} set customer {waiting === 1 ? "order is" : "orders are"} due this week and not on this day yet.
            </p>
            <ActionForm action={addPlannedOrdersAction} submitLabel={`Add ${waiting === 1 ? "it" : `all ${waiting}`}`} pendingLabel="Adding">
              <input type="hidden" name="packagingDayId" value={day.id} />
            </ActionForm>
          </div>
        ) : null}
 {van.orders.some((o) => o.packed) ? (
          <p>
            <a href={`/van?day=${day.id}`} className={secondaryButtonClass}>
              Van delivery
            </a>
          </p>
        ) : null}
        <p className="text-sm">
          <Link href="/orders" className={linkClass}>
            Set customer orders
          </Link>
        </p>
        {data.orders.length === 0 ? <p className="text-muted">No orders yet. Add the first one below.</p> : null}
        <ul className="space-y-3">
          {data.orders.map((o) => (
            <li key={o.order.id} className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/packaging/${day.id}/orders/${o.order.id}`} className={`${linkClass} text-lg`}>
                  {o.customerName}
                </Link>
                <span className="flex items-center gap-2">
                  {o.order.standingOrderId ? <span className="text-xs text-muted">Set order</span> : null}
                  <OrderStatusBadge status={o.order.status} />
                </span>
              </div>
              <ul className="mt-2 space-y-0.5 text-sm text-muted">
                {data.products
                  .filter((p) => o.items.some((i) => i.productId === p.id) || o.byProduct.some((b) => b.productId === p.id))
                  .map((p) => {
                    const asked = o.items.find((i) => i.productId === p.id);
                    const got = o.byProduct.find((b) => b.productId === p.id);
                    return (
                      <li key={p.id}>
                        {p.name}: {got ? `${got.count} ${isWholeBird(p.kind) ? (got.count === 1 ? "bird" : "birds") : "weighed"}, ${gramsToKg(got.totalGrams)} kg` : "none yet"}
                        {asked?.requestedBirds ? ` of ${asked.requestedBirds} ordered` : ""}
                      </li>
                    );
                  })}
              </ul>
              <Delivery place={orderPlace(van, o.order.id)} />
              {o.invoiceNumber ? (
                <p className="mt-2 text-sm">
                  Invoice {o.invoiceNumber}
                  {o.invoiceTotal !== null ? `, ${formatPence(o.invoiceTotal)}` : ""}
                  {o.exportedAt ? " · exported to Xero" : ""}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {money ? (
        <section aria-labelledby="invoicing" className={cardClass}>
          <h2 id="invoicing" className="mb-3 font-serif text-2xl font-semibold text-teal">
            Invoices
          </h2>
          {invoicedNow > 0 ? (
            <p role="status" className="mb-3 rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
              {invoicedNow} {invoicedNow === 1 ? "invoice" : "invoices"} created. Download the Xero file to import them.
            </p>
          ) : null}
          {missing.length ? (
            <p className="mb-3 text-gold-700">
              Before invoicing, set the {missing.join(" and ")} in{" "}
              <Link href="/sales/prices" className={linkClass}>
                prices and invoicing
              </Link>
              .
            </p>
          ) : null}
          <p className="mb-3 text-muted">
            {packedCount} packed and ready to invoice · {invoiced.length} invoiced{notExported ? `, ${notExported} not yet in Xero` : ""}.
          </p>
          <div className="flex flex-wrap gap-3">
            {packedCount && open ? (
              <ActionForm action={createInvoicesAction} submitLabel={`Create ${packedCount} ${packedCount === 1 ? "invoice" : "invoices"}`} pendingLabel="Creating" className="space-y-2">
                <input type="hidden" name="packagingDayId" value={day.id} />
              </ActionForm>
            ) : null}
            {invoiced.length ? (
              <a href={`/packaging/${day.id}/xero?new=${notExported ? 1 : 0}`} className={primaryButtonClass} download>
                {notExported ? `Download Xero file (${notExported} new)` : "Download Xero file again (all)"}
              </a>
            ) : null}
          </div>
          {invoiced.length ? (
            <p className="mt-3 text-sm text-muted">
              In Xero: Business, Invoices, Import, and choose the file. The invoices arrive as drafts to check and approve.
            </p>
          ) : null}
        </section>
      ) : null}

      {open ? (
        <section aria-labelledby="new-order" className={cardClass}>
          <h2 id="new-order" className="mb-4 font-serif text-2xl font-semibold text-teal">
            Add an order
          </h2>
          {customers.length === 0 ? (
            <p className="text-muted">
              {money ? (
                <>
                  Add your customers first, under{" "}
                  <Link href="/sales/customers" className={linkClass}>
                    Customers
                  </Link>
                  .
                </>
              ) : (
                "The farm owner needs to add customers first."
              )}
            </p>
          ) : (
            <ActionForm action={createOrderAction} submitLabel="Add order" pendingLabel="Adding" resetOnSuccess>
              <input type="hidden" name="packagingDayId" value={day.id} />
              <OrderFields products={data.products} customers={customers} />
            </ActionForm>
          )}
        </section>
      ) : null}
    </div>
  );
}

/** Where the order is once it has left the farm. */
function Delivery({ place }: { place: ReturnType<typeof orderPlace> }) {
  if (!place.load) return null;
  const { at, load, end } = place;
  return (
    <p className="mt-2 text-sm font-semibold">
      {at === "delivered"
        ? `Delivered ${formatDateWithDay(end!.at)} at ${formatTime(end!.at)}, received by ${end!.receivedBy}`
        : at === "van"
          ? `On ${load.driver}'s van since ${formatTime(load.at)}`
          : `Not delivered: ${end!.reason?.toLowerCase()}. Back at the farm`}
    </p>
  );
}
