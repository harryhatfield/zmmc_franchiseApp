import { Field } from "@/components/forms";

type Profile = {
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  town: string | null;
  postcode: string | null;
};

/** The farm's contact details and address. All required except address line 2. */
export function FarmProfileFields({ farm, defaultEmail }: { farm: Profile; defaultEmail?: string }) {
  return (
    <>
      <Field label="Contact name" name="contactName" defaultValue={farm.contactName ?? ""} autoComplete="name" required />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Phone number" name="contactPhone" type="tel" defaultValue={farm.contactPhone ?? ""} autoComplete="tel" required />
        <Field
          label="Contact email"
          name="contactEmail"
          type="email"
          defaultValue={farm.contactEmail ?? defaultEmail ?? ""}
          autoComplete="email"
          required
        />
      </div>
      <Field label="Address" name="addressLine1" defaultValue={farm.addressLine1 ?? ""} autoComplete="address-line1" required />
      <Field label="Address line 2 (optional)" name="addressLine2" defaultValue={farm.addressLine2 ?? ""} autoComplete="address-line2" />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Town" name="town" defaultValue={farm.town ?? ""} autoComplete="address-level2" required />
        <Field label="Postcode" name="postcode" defaultValue={farm.postcode ?? ""} autoComplete="postal-code" required />
      </div>
    </>
  );
}
