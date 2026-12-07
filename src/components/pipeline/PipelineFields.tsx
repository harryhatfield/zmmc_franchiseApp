import { Field, SelectField } from "@/components/forms";
import { PIPELINE_STAGES, type PipelineStage } from "@/lib/pipeline";

type Contact = {
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  town: string | null;
  postcode: string | null;
  source: string | null;
  stage: PipelineStage;
  nextAction: string | null;
  nextActionDate: string | null;
};

export function PipelineFields({ contact }: { contact?: Contact }) {
  const won = contact?.stage === "won";
  const stages = PIPELINE_STAGES.filter((s) => (won ? s.value === "won" : s.value !== "won")).map((s) => ({ value: s.value, label: `${s.label}: ${s.hint}` }));
  return (
    <>
      <Field label="Name or business" name="name" required maxLength={120} defaultValue={contact?.name ?? ""} hint="For example The Plough Inn, or a person's name." />
      <SelectField label="Stage" name="stage" options={stages} defaultValue={contact?.stage ?? "new"} hint={won ? "Now a customer." : "Use Move to customers once they buy."} />
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="Next step (optional)" name="nextAction" maxLength={200} defaultValue={contact?.nextAction ?? ""} hint="For example: send price list, drop off a sample." />
        <Field label="By (optional)" name="nextActionDate" type="date" defaultValue={contact?.nextActionDate ?? ""} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contact name" name="contactName" maxLength={200} defaultValue={contact?.contactName ?? ""} />
        <Field label="Phone" name="phone" type="tel" maxLength={40} defaultValue={contact?.phone ?? ""} />
      </div>
      <Field label="Email" name="email" type="email" maxLength={200} defaultValue={contact?.email ?? ""} />
      <Field label="Address" name="addressLine1" maxLength={200} defaultValue={contact?.addressLine1 ?? ""} />
      <Field label="Address line 2" name="addressLine2" maxLength={200} defaultValue={contact?.addressLine2 ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Town" name="town" maxLength={200} defaultValue={contact?.town ?? ""} />
        <Field label="Postcode" name="postcode" maxLength={12} defaultValue={contact?.postcode ?? ""} />
      </div>
      <Field label="Where they came from (optional)" name="source" maxLength={200} defaultValue={contact?.source ?? ""} hint="For example: farmers' market, recommended by a customer." />
    </>
  );
}
