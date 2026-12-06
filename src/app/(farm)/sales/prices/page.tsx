import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { SUGGESTED_EXTRAS } from "@/lib/packaging";
import { getInvoiceSettings, listProducts } from "@/server/data";
import { addExtraAction, saveInvoiceSettingsAction, savePriceListAction } from "../actions";
import { requireMoneyUser } from "../owner";

export const metadata: Metadata = { title: "Prices and invoicing" };

const pounds = (pence: number | null) => (pence === null ? "" : (pence / 100).toFixed(2));

export default async function PricesPage() {
  const user = await requireMoneyUser();
  const db = getDb();
  const products = await listProducts(db, user, { farmId: user.farmId, includeInactive: true });
  const settings = await getInvoiceSettings(db, user, user.farmId);
  const extraNames = new Set(products.map((p) => p.name.toLowerCase()));
  const suggestions = SUGGESTED_EXTRAS.filter((s) => !extraNames.has(s.toLowerCase()));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/packaging" className={linkClass}>
            Packing
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Prices and invoicing</h1>
      </div>

      <section aria-labelledby="price-list" className={cardClass}>
        <h2 id="price-list" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Farm price list
        </h2>
        <p className="mb-4 text-muted">Pounds per kg, charged on the weight packed. A customer can have their own prices instead.</p>
        <ActionForm action={savePriceListAction} submitLabel="Save price list">
          <div className="space-y-4">
            {products.map((p) => (
              <div key={p.id} className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_auto]">
                <Field id={`name-${p.id}`} label="Name" name={`name_${p.id}`} defaultValue={p.name} maxLength={80} required />
                <Field id={`price-${p.id}`} label="£ per kg" name={`price_${p.id}`} inputMode="decimal" defaultValue={pounds(p.pricePencePerKg)} />
                {p.kind === "extra" ? (
                  <label className="flex min-h-12 items-center gap-2 text-base">
                    <input type="checkbox" name={`active_${p.id}`} defaultChecked={p.active} className="size-5 accent-teal" />
                    Offered
                  </label>
                ) : (
                  <input type="hidden" name={`active_${p.id}`} value="on" />
                )}
              </div>
            ))}
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="add-extra" className={cardClass}>
        <h2 id="add-extra" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Add an extra
        </h2>
        <p className="mb-4 text-muted">Weighed and charged by the kg, for example {suggestions.length ? suggestions.join(", ").toLowerCase() : "necks or feet"}.</p>
        <ActionForm action={addExtraAction} submitLabel="Add extra" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="extra-name" label="Name" name="name" maxLength={80} list="extra-suggestions" />
            <Field id="extra-price" label="£ per kg" name="price" inputMode="decimal" />
          </div>
          <datalist id="extra-suggestions">
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </ActionForm>
      </section>

      <section aria-labelledby="invoice-settings" className={cardClass}>
        <h2 id="invoice-settings" className="mb-1 font-serif text-2xl font-semibold text-teal">
          Invoice settings
        </h2>
        <p className="mb-4 text-muted">Used for invoices made on packaging days and the Xero import file. Chicken is zero-rated for VAT.</p>
        <ActionForm action={saveInvoiceSettingsAction} submitLabel="Save invoice settings">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Invoice number prefix (optional)" name="invoicePrefix" maxLength={10} defaultValue={settings.invoicePrefix ?? ""} hint="For example INV- or BB-." />
            <Field
              label="Next invoice number"
              name="nextInvoiceNumber"
              inputMode="numeric"
              required
              defaultValue={settings.nextInvoiceNumber}
              hint="One more than your latest invoice in Xero, so numbers never clash."
            />
            <Field
              label="Xero sales account code"
              name="xeroSalesAccountCode"
              maxLength={10}
              required
              defaultValue={settings.xeroSalesAccountCode ?? ""}
              hint="The account chicken sales go to in Xero. Xero's standard Sales account is 200."
            />
            <Field
              label="Payment terms (days)"
              name="paymentTermsDays"
              inputMode="numeric"
              required
              defaultValue={settings.paymentTermsDays ?? ""}
              hint="Days from the packaging date to the due date."
            />
          </div>
        </ActionForm>
      </section>
    </div>
  );
}
