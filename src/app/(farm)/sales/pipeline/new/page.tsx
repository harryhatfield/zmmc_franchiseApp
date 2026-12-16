import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, TextAreaField } from "@/components/forms";
import { PipelineFields } from "@/components/pipeline/PipelineFields";
import { cardClass, linkClass } from "@/components/ui";
import { requireMoneyUser } from "../../owner";
import { createContactAction } from "../actions";

export const metadata: Metadata = { title: "Add to the pipeline" };

export default async function NewContactPage() {
  await requireMoneyUser();
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/sales/pipeline" className={linkClass}>
            Sales pipeline
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Add to the pipeline</h1>
        <p className="mt-1 text-muted">Someone who might buy from the farm. Only the name is needed now.</p>
      </div>
      <section className={cardClass}>
        <ActionForm action={createContactAction} submitLabel="Add" pendingLabel="Adding">
          <PipelineFields />
          <TextAreaField label="First note (optional)" name="note" maxLength={4000} rows={4} hint="What was said, what they want, how many birds." />
        </ActionForm>
      </section>
    </div>
  );
}
