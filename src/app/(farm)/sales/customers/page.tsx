import type { Metadata } from "next";
import Link from "next/link";
import { cardClass, linkClass, primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { listCustomers } from "@/server/data";
import { requireMoneyUser } from "../owner";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage() {
  const user = await requireMoneyUser();
  const customers = await listCustomers(getDb(), user, user.farmId);
  const active = customers.filter((c) => !c.archivedAt);
  const archived = customers.filter((c) => c.archivedAt);

  return (
    <div className="space-y-6">
      <div>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href="/packaging" className={linkClass}>
            Packing
          </Link>
          <Link href="/sales/pipeline" className={linkClass}>
            Sales pipeline
          </Link>
        </p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <h1 className="font-serif text-3xl font-semibold text-teal">Customers</h1>
          <Link href="/sales/customers/new" className={primaryButtonClass}>
            Add a customer
          </Link>
        </div>
      </div>
      {active.length === 0 ? <p className="text-muted">No customers yet.</p> : null}
      <ul className="space-y-3">
        {active.map((c) => (
          <li key={c.id} className={`${cardClass} flex flex-wrap items-baseline justify-between gap-2`}>
            <Link href={`/sales/customers/${c.id}`} className={`${linkClass} text-lg`}>
              {c.name}
            </Link>
            <span className="text-sm text-muted">
              {[c.town, c.ownPrices ? `${c.ownPrices} own ${c.ownPrices === 1 ? "price" : "prices"}` : "farm prices"].filter(Boolean).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      {archived.length ? (
        <details className={cardClass}>
          <summary className="cursor-pointer font-medium text-teal">Archived ({archived.length})</summary>
          <ul className="mt-3 space-y-2">
            {archived.map((c) => (
              <li key={c.id}>
                <Link href={`/sales/customers/${c.id}`} className={linkClass}>
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
