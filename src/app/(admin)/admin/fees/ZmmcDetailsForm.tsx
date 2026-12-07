import { ActionForm, Field, TextAreaField } from "@/components/forms";
import { cardClass, secondaryButtonClass } from "@/components/ui";
import type { ZmmcDetails } from "@/server/data";
import { saveZmmcDetailsAction } from "../../actions";

/** ZMMC's own details, printed on every fee statement and its email. Admin edits, ops read. */
export function ZmmcDetailsForm({ details: d, canEdit }: { details: ZmmcDetails; canEdit: boolean }) {
  const rows: [string, string | null][] = [
    ["Company name", d.zmmcName],
    ["Address", d.zmmcAddress],
    ["Company number", d.zmmcCompanyNumber],
    ["VAT number", d.zmmcVatNumber],
    ["Email", d.zmmcEmail],
    ["Phone", d.zmmcPhone],
    ["Bank account name", d.bankAccountName],
    ["Sort code", d.bankSortCode],
    ["Account number", d.bankAccountNumber],
  ];
  return (
    <section aria-labelledby="zmmc-details" className={`${cardClass} space-y-4`}>
      <div>
        <h2 id="zmmc-details" className="font-serif text-2xl font-semibold text-teal">
          ZMMC details
        </h2>
        <p className="text-sm text-muted">Shown on every fee statement and its email, with the bank details farms pay into.</p>
      </div>
      {canEdit ? (
        <ActionForm action={saveZmmcDetailsAction} submitLabel="Save ZMMC details" pendingLabel="Saving" submitClassName={secondaryButtonClass}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name" name="zmmcName" defaultValue={d.zmmcName ?? ""} maxLength={120} hint="As registered, for example The Zero Miles Meat Company Ltd." />
            <TextAreaField label="Address" name="zmmcAddress" defaultValue={d.zmmcAddress ?? ""} rows={3} maxLength={400} />
            <Field label="Company number" name="zmmcCompanyNumber" defaultValue={d.zmmcCompanyNumber ?? ""} maxLength={20} />
            <Field label="VAT number" name="zmmcVatNumber" defaultValue={d.zmmcVatNumber ?? ""} maxLength={20} hint="Needed for the statement to be a VAT invoice." />
            <Field label="Email for fee queries" name="zmmcEmail" type="email" defaultValue={d.zmmcEmail ?? ""} maxLength={254} />
            <Field label="Phone" name="zmmcPhone" type="tel" defaultValue={d.zmmcPhone ?? ""} maxLength={40} />
            <Field label="Bank account name" name="bankAccountName" defaultValue={d.bankAccountName ?? ""} maxLength={120} />
            <Field label="Sort code" name="bankSortCode" inputMode="numeric" defaultValue={d.bankSortCode ?? ""} maxLength={20} />
            <Field label="Account number" name="bankAccountNumber" inputMode="numeric" defaultValue={d.bankAccountNumber ?? ""} maxLength={20} />
          </div>
        </ActionForm>
      ) : (
        <dl className="grid gap-2 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="whitespace-pre-line">{v ?? "Not set"}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
