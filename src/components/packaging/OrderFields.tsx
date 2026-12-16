import { Field, SelectField } from "@/components/forms";
import { inputClass, labelClass } from "@/components/ui";

type Product = { id: string; name: string; kind: "whole_packed" | "whole_loose" | "extra"; active: boolean };
type Item = { productId: string; requestedBirds: number | null; requestedGrams: number | null };

/** Fields for a new or existing order: birds packed and loose, then any extras (feet, necks...). */
export function OrderFields({
  products,
  customers,
  items = [],
  reference,
  notes,
  idPrefix = "new",
}: {
  products: Product[];
  customers?: { id: string; name: string }[];
  items?: Item[];
  reference?: string | null;
  notes?: string | null;
  idPrefix?: string;
}) {
  const item = (id: string) => items.find((i) => i.productId === id);
  const whole = products.filter((p) => p.kind !== "extra");
  const extras = products.filter((p) => p.kind === "extra" && (p.active || item(p.id)));
  return (
    <>
      {customers ? (
        <SelectField label="Customer" name="customerId" options={[{ value: "", label: "Choose a customer" }, ...customers.map((c) => ({ value: c.id, label: c.name }))]} />
      ) : null}
      <div className="grid grid-cols-2 gap-4">
        {whole.map((p) => (
          <Field
            key={p.id}
            id={`${idPrefix}-birds-${p.id}`}
            label={`Birds, ${p.kind === "whole_packed" ? "packed" : "loose"}`}
            name={`birds_${p.id}`}
            inputMode="numeric"
            defaultValue={item(p.id)?.requestedBirds ?? ""}
          />
        ))}
      </div>
      {extras.length ? (
        <fieldset>
          <legend className={labelClass}>Extras</legend>
          <div className="space-y-2">
            {extras.map((p) => {
              const it = item(p.id);
              return (
                <div key={p.id} className="flex items-center gap-3">
                  <label className="flex min-h-11 flex-1 items-center gap-3 text-base">
                    <input type="checkbox" name={`extra_${p.id}`} defaultChecked={Boolean(it)} className="size-5 accent-teal" />
                    {p.name}
                  </label>
                  <label className="sr-only" htmlFor={`${idPrefix}-kg-${p.id}`}>
                    {p.name} wanted (kg, optional)
                  </label>
                  <input
                    id={`${idPrefix}-kg-${p.id}`}
                    name={`kg_${p.id}`}
                    inputMode="decimal"
                    placeholder="kg (optional)"
                    defaultValue={it?.requestedGrams ? String(it.requestedGrams / 1000) : ""}
                    className={`${inputClass} w-36`}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <Field id={`${idPrefix}-reference`} label="Customer's order reference (optional)" name="reference" maxLength={60} defaultValue={reference ?? ""} />
      <Field id={`${idPrefix}-notes`} label="Notes (optional)" name="notes" maxLength={2000} defaultValue={notes ?? ""} />
    </>
  );
}
