import type { Metadata } from "next";
import { PrintButton } from "@/components/PrintButton";
import { getDb } from "@/db/client";
import { formatDate } from "@/lib/format";
import { gramsToKg, isWholeBird } from "@/lib/packaging";
import { getFarm, getOrder } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Delivery note" };

/** A delivery note for the driver and customer: what went in the crates, no prices. */
export default async function DeliveryNotePage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireFarmUser();
  const orderId = routeId((await params).orderId);
  const db = getDb();
  const data = await orNotFound(getOrder(db, user, orderId, user.farmId));
  const farm = await getFarm(db, user, data.day.farmId);
  const { customer, order, byProduct, birds } = data;
  const farmAddress = [farm.addressLine1, farm.addressLine2, farm.town, farm.postcode].filter(Boolean).join(", ");
  const customerAddress = [customer.addressLine1, customer.addressLine2, customer.town, customer.postcode].filter(Boolean);

  return (
    <div className="space-y-6 text-base">
      <div className="flex justify-end">
        <PrintButton label="Print or save as PDF" />
      </div>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-teal pb-4">
        <div>
          <p className="font-serif text-3xl font-semibold text-teal">{farm.name}</p>
          {farmAddress ? <p className="text-sm text-muted">{farmAddress}</p> : null}
          {farm.contactPhone ? <p className="text-sm text-muted">{farm.contactPhone}</p> : null}
          <p className="mt-1 text-xs text-muted">A franchise of The Zero Miles Meat Company®</p>
        </div>
        <div className="text-right">
          <h1 className="font-serif text-2xl font-semibold">Delivery note</h1>
          <p>Packed {formatDate(data.day.date)}</p>
          {order.reference ? <p>Your ref {order.reference}</p> : null}
        </div>
      </header>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Deliver to</h2>
        <p className="font-semibold">{customer.name}</p>
        {customerAddress.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {customer.phone ? <p>{customer.phone}</p> : null}
      </section>

      <table className="w-full text-left tabular-nums">
        <thead className="border-b border-ink/40 text-sm">
          <tr>
            <th scope="col" className="py-2 pr-3">
              Item
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Birds
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Total kg
            </th>
            <th scope="col" className="py-2 text-right">
              Average kg
            </th>
          </tr>
        </thead>
        <tbody>
          {byProduct.map((r) => (
            <tr key={r.productId} className="border-b border-ink/15">
              <td className="py-2 pr-3">{r.name}</td>
              <td className="py-2 pr-3 text-right">{isWholeBird(r.kind) ? r.count : ""}</td>
              <td className="py-2 pr-3 text-right">{gramsToKg(r.totalGrams)}</td>
              <td className="py-2 text-right">{isWholeBird(r.kind) ? gramsToKg(r.averageGrams) : ""}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-2 pr-3">Whole birds in total</td>
            <td className="py-2 pr-3 text-right">{birds.count}</td>
            <td className="py-2 pr-3 text-right">{gramsToKg(birds.totalGrams)}</td>
            <td className="py-2 text-right">{birds.count ? gramsToKg(birds.averageGrams) : ""}</td>
          </tr>
        </tbody>
      </table>
      {byProduct.length === 0 ? <p className="text-muted">Nothing has been weighed for this order yet.</p> : null}


      <div className="grid grid-cols-2 gap-8 pt-8 text-sm">
        <p className="border-t border-ink/40 pt-2">Received by (name and signature)</p>
        <p className="border-t border-ink/40 pt-2">Date and time</p>
      </div>
    </div>
  );
}
