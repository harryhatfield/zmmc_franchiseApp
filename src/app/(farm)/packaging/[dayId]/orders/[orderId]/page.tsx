import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/forms";
import { OrderFields } from "@/components/packaging/OrderFields";
import { OrderStatusBadge } from "@/components/packaging/OrderStatusBadge";
import { WeighPanel } from "@/components/packaging/WeighPanel";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDateTime, formatDateWithDay, formatPence } from "@/lib/format";
import { gramsToKg } from "@/lib/packaging";
import { getOrder } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";
import { deleteDraftInvoiceAction, setOrderStatusAction, updateOrderAction } from "../../../actions";

export const metadata: Metadata = { title: "Order" };

const DONE = {
  packed: "Order packed. The farm owner can now invoice it.",
  ordered: "Order reopened for weighing.",
  cancelled: "Order cancelled.",
} as const;

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ dayId: string; orderId: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const user = await requireFarmUser();
  const p = await params;
  const dayId = routeId(p.dayId);
  const orderId = routeId(p.orderId);
  const { done } = await searchParams;
  const notice = done && done in DONE ? DONE[done as keyof typeof DONE] : null;
  const data = await orNotFound(getOrder(getDb(), user, orderId, user.farmId));
  if (data.day.id !== dayId) notFound();
  const { order, day, season, customer, items, weights, invoice } = data;
  const money = canViewFinancials(user, day.farmId);
  const open = season.status !== "closed";
  const weighing = open && order.status === "ordered";
  const current = weights.filter((w) => w.isCurrent);
  const removed = weights.filter((w) => !w.isCurrent);

  // Weigh the products on the order, plus any already weighed against it.
  const weighProducts = data.products
    .filter((pr) => items.some((i) => i.productId === pr.id) || current.some((w) => w.productId === pr.id))
    .map((pr) => ({ id: pr.id, name: pr.name, kind: pr.kind, requestedBirds: items.find((i) => i.productId === pr.id)?.requestedBirds ?? null }));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/packaging" className={linkClass}>
            Packing
          </Link>{" "}
          ›{" "}
          <Link href={`/packaging/${day.id}`} className={linkClass}>
            {formatDateWithDay(day.date)}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{customer.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <OrderStatusBadge status={order.status} />
          {order.reference ? <span className="text-sm text-muted">Ref {order.reference}</span> : null}
        </div>
        {order.notes ? <p className="mt-2 whitespace-pre-wrap">{order.notes}</p> : null}
      </div>

      {notice && order.status === done ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="weigh" className={cardClass}>
        <h2 id="weigh" className="mb-3 font-serif text-2xl font-semibold text-teal">
          Weigh
        </h2>
        <WeighPanel
          orderId={order.id}
          products={weighProducts}
          saved={current.map((w) => ({ id: w.id, productId: w.productId, weightGrams: w.weightGrams, weighedAt: w.weighedAt.toISOString() }))}
          locked={!weighing}
        />
      </section>

      <section aria-label="Order actions" className={cardClass}>
        <div className="flex flex-wrap gap-3">
          {open && order.status === "ordered" ? (
            <ActionForm action={setOrderStatusAction} submitLabel="Order packed" pendingLabel="Saving" className="space-y-2">
              <input type="hidden" name="orderId" value={order.id} />
              <input type="hidden" name="status" value="packed" />
            </ActionForm>
          ) : null}
          {open && order.status === "packed" ? (
            <ActionForm action={setOrderStatusAction} submitLabel="Reopen for weighing" submitClassName={secondaryButtonClass} className="space-y-2">
              <input type="hidden" name="orderId" value={order.id} />
              <input type="hidden" name="status" value="ordered" />
            </ActionForm>
          ) : null}
          {order.status !== "cancelled" ? (
            <Link href={`/delivery-note/${order.id}`} className={secondaryButtonClass} target="_blank">
              Delivery note
            </Link>
          ) : null}
        </div>
      </section>

      {invoice && money ? (
        <section aria-labelledby="invoice" className={cardClass}>
          <h2 id="invoice" className="mb-3 font-serif text-2xl font-semibold text-teal">
            Invoice {invoice.number}
          </h2>
          <table className="w-full text-left text-base tabular-nums">
            <thead className="text-sm text-muted">
              <tr>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Item
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-medium">
                  kg
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-medium">
                  £/kg
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((l) => (
                <tr key={l.id} className="border-t border-teal/10">
                  <td className="py-2 pr-3">{l.description}</td>
                  <td className="py-2 pr-3 text-right">{gramsToKg(l.grams)}</td>
                  <td className="py-2 pr-3 text-right">{formatPence(l.pricePencePerKg)}</td>
                  <td className="py-2 text-right">{formatPence(l.amountPence)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-teal/30 font-semibold">
                <td className="py-2" colSpan={3}>
                  Total (VAT zero-rated)
                </td>
                <td className="py-2 text-right">{formatPence(invoice.totalPence ?? 0)}</td>
              </tr>
            </tbody>
          </table>
          {invoice.exportedAt ? (
            <p className="mt-3 text-sm text-muted">Exported to Xero {formatDateTime(invoice.exportedAt)}. Make any changes in Xero.</p>
          ) : open ? (
            <div className="mt-4">
              <ActionForm action={deleteDraftInvoiceAction} submitLabel="Undo this invoice" submitClassName={secondaryButtonClass} className="space-y-2">
                <input type="hidden" name="orderId" value={order.id} />
              </ActionForm>
            </div>
          ) : null}
        </section>
      ) : null}

      {open && (order.status === "ordered" || order.status === "packed") ? (
        <details className={cardClass}>
          <summary className="cursor-pointer font-medium text-teal">Change the order</summary>
          <div className="mt-4 space-y-4">
            <ActionForm action={updateOrderAction} submitLabel="Save order" pendingLabel="Saving">
              <input type="hidden" name="orderId" value={order.id} />
              <OrderFields products={data.products} items={items} reference={order.reference} notes={order.notes} idPrefix="edit" />
            </ActionForm>
            {current.length === 0 ? (
              <ActionForm action={setOrderStatusAction} submitLabel="Cancel this order" submitClassName={secondaryButtonClass} className="space-y-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="status" value="cancelled" />
              </ActionForm>
            ) : null}
          </div>
        </details>
      ) : null}

      {removed.length ? (
        <details className={cardClass}>
          <summary className="cursor-pointer font-medium text-teal">Removed weights ({removed.length})</summary>
          <ul className="mt-3 space-y-1 text-sm text-muted">
            {removed.map((w) => (
              <li key={w.id}>
                <span className="line-through">{gramsToKg(w.weightGrams)} kg</span> weighed {formatDateTime(w.weighedAt)} by {w.byName}: {w.correctionReason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
