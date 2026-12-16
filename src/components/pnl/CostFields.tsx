import { Field, SelectField, TextAreaField } from "@/components/forms";
import type { CostCategory } from "@/db/schema/enums";
import { COST_CATEGORIES, COST_HINTS, COST_LABELS } from "@/lib/pnl";

/** The fields of a cost, for adding and changing one. */
export function CostFields({ cost, today }: { cost?: { date: string; category: CostCategory; amountPence: number; supplier: string | null; description: string | null }; today: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Date" name="date" type="date" required defaultValue={cost?.date ?? today} />
      <SelectField
        label="What for"
        name="category"
        defaultValue={cost?.category ?? "feed"}
        options={COST_CATEGORIES.map((c) => ({
          value: c,
          label: COST_HINTS[c].toLowerCase() === COST_LABELS[c].toLowerCase() ? COST_LABELS[c] : `${COST_LABELS[c]}: ${COST_HINTS[c].toLowerCase()}`,
        }))}
      />
      <Field label="Amount excluding VAT (£)" name="amount" inputMode="decimal" required defaultValue={cost ? (cost.amountPence / 100).toFixed(2) : ""} hint="As on the invoice, before VAT." />
      <Field label="Supplier (optional)" name="supplier" maxLength={120} defaultValue={cost?.supplier ?? ""} />
      <div className="sm:col-span-2">
        <TextAreaField label="Note (optional)" name="description" rows={2} maxLength={500} defaultValue={cost?.description ?? ""} />
      </div>
    </div>
  );
}
