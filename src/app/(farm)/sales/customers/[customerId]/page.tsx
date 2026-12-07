import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field } from "@/components/forms";
import { CustomerFields } from "@/components/packaging/CustomerFields";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatPence } from "@/lib/format";
import { getCustomer, listProducts, listStandingOrders } from "@/server/data";
import { describeOrder } from "@/lib/order-text";
import { FREQUENCY_LABELS } from "@/lib/standing-orders";
import { orNotFound, routeId } from "@/server/pages";
import { saveCustomerPricesAction, updateCustomerAction } from "../../actions";
import { requireMoneyUser } from "../../owner";

export const metadata: Metadata = { title: "Customer" };

const pounds = (pence: number | null | undefined) => (pence === null || pence === undefined ? "" : (pence / 100).toFixed(2));

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ customerId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const user = await requireMoneyUser();
  const customerId = routeId((await params).customerId);
  const { created } = await searchParams;
  const db = getDb();
  const { customer, prices } = await orNotFound(getCustomer(db, user, customerId));
  const products = await listProducts(db, user, { farmId: user.farmId, includeInactive: true });
  const plans = await listStandingOrders(db, user, { farmId: user.farmId, customerId: customer.id });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/sales/customers" className={linkClass}>
            Customers
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{customer.name}</h1>
        {customer.archivedAt ? <p className="mt-1 text-muted">Archived: not offered on new orders.</p> : null}
      </div>
      {created ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          {created === "pipeline" ? "Moved from the sales pipeline." : "Customer added."} Set their own prices below if they differ from the farm price list.
        </p>
      ) : null}

      <section aria-labelledby="set-orders" className={cardClass}>
        <h2 id="set-orders" className="mb-2 font-serif text-2xl font-semibold text-teal">
          Set orders
        </h2>
        {plans.length ? (
          <ul className="mb-2 space-y-1">
            {plans.map((p) => (
              <li key={p.plan.id}>
                <Link href={`/orders/${p.plan.id}`} className={linkClass}>
                  {FREQUENCY_LABELS[p.plan.frequency]}
                </Link>
                : {describeOrder(p.items)}
                {p.plan.stoppedAt ? " (stopped)" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-2 text-muted">None.</p>
        )}
        <Link href="/orders#new-plan" className={`${linkClass} text-sm`}>
          Set an order
        </Link>
      </section>

      <section aria-labelledby="prices" className={cardClass}>
        <h2 id="prices" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Prices for {customer.name}
        </h2>
        <p className="mb-4 text-muted">Pounds per kg. Leave blank to use the farm price shown.</p>
        <ActionForm action={saveCustomerPricesAction} submitLabel="Save prices">
          <input type="hidden" name="customerId" value={customer.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            {products
              .filter((p) => p.active || prices.has(p.id))
              .map((p) => (
                <Field
                  key={p.id}
                  label={`${p.name} (£/kg)`}
                  name={`price_${p.id}`}
                  inputMode="decimal"
                  defaultValue={pounds(prices.get(p.id))}
                  placeholder={p.pricePencePerKg === null ? "no farm price" : pounds(p.pricePencePerKg)}
                  hint={p.pricePencePerKg === null ? "No farm price set yet." : `Farm price ${formatPence(p.pricePencePerKg)}/kg.`}
                />
              ))}
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="details" className={cardClass}>
        <h2 id="details" className="mb-4 font-serif text-2xl font-semibold text-teal">
          Details
        </h2>
        <ActionForm action={updateCustomerAction} submitLabel="Save customer">
          <input type="hidden" name="customerId" value={customer.id} />
          <CustomerFields customer={customer} />
          <label className="flex min-h-11 items-center gap-3 text-base">
            <input type="checkbox" name="archived" defaultChecked={Boolean(customer.archivedAt)} className="size-5 accent-teal" />
            Archived (no longer a customer)
          </label>
        </ActionForm>
      </section>
    </div>
  );
}
