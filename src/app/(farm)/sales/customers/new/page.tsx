import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { CustomerFields } from "@/components/packaging/CustomerFields";
import { cardClass, linkClass } from "@/components/ui";
import { createCustomerAction } from "../../actions";
import { requireMoneyUser } from "../../owner";

export const metadata: Metadata = { title: "Add a customer" };

export default async function NewCustomerPage() {
  await requireMoneyUser();
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/sales/customers" className={linkClass}>
            Customers
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Add a customer</h1>
        <p className="mt-1 text-muted">They pay the farm price list unless you set their own prices on the next page.</p>
      </div>
      <section className={cardClass}>
        <ActionForm action={createCustomerAction} submitLabel="Add customer" pendingLabel="Adding">
          <CustomerFields />
        </ActionForm>
      </section>
    </div>
  );
}
