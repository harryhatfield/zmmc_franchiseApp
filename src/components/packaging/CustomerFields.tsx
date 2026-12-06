import { Field, TextAreaField } from "@/components/forms";

type Customer = {
  name: string;
  xeroContactName: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  town: string | null;
  postcode: string | null;
  notes: string | null;
};

export function CustomerFields({ customer }: { customer?: Customer }) {
  return (
    <>
      <Field label="Customer name" name="name" required maxLength={120} defaultValue={customer?.name ?? ""} />
      <Field
        label="Name in Xero (optional)"
        name="xeroContactName"
        maxLength={200}
        defaultValue={customer?.xeroContactName ?? ""}
        hint="Only if it is different in Xero. The invoice import matches on this name, so spell it exactly as in Xero."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contact name" name="contactName" maxLength={200} defaultValue={customer?.contactName ?? ""} />
        <Field label="Phone" name="phone" type="tel" maxLength={40} defaultValue={customer?.phone ?? ""} />
      </div>
      <Field label="Email for invoices" name="email" type="email" maxLength={200} defaultValue={customer?.email ?? ""} />
      <Field label="Address" name="addressLine1" maxLength={200} defaultValue={customer?.addressLine1 ?? ""} />
      <Field label="Address line 2" name="addressLine2" maxLength={200} defaultValue={customer?.addressLine2 ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Town" name="town" maxLength={200} defaultValue={customer?.town ?? ""} />
        <Field label="Postcode" name="postcode" maxLength={12} defaultValue={customer?.postcode ?? ""} />
      </div>
      <TextAreaField label="Notes (optional)" name="notes" maxLength={2000} defaultValue={customer?.notes ?? ""} hint="For example: always takes feet and necks." />
    </>
  );
}
