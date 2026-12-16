import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass } from "@/components/ui";
import { TICKET_CATEGORY_LABELS, TICKET_URGENCY_LABELS } from "@/lib/tickets";
import { requireFarmUser } from "@/server/session";
import { createTicketAction } from "@/app/ticket-actions";

export const metadata: Metadata = { title: "New ticket" };

const options = <T extends Record<string, string>>(labels: T) =>
  (Object.keys(labels) as (keyof T & string)[]).map((value) => ({ value, label: labels[value] }));

export default async function NewTicketPage() {
  const user = await requireFarmUser();
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/tickets" className={linkClass}>
            Support
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">New ticket</h1>
        <p className="mt-1 text-muted">ZMMC operations get an email straight away. For anything urgent, phone as well.</p>
      </div>
      {user.viewingAsZmmc ? (
        <p className="text-muted">Tickets are raised by the farm. Use the ticket queue in the admin panel to reply.</p>
      ) : (
        <section className={cardClass}>
          <ActionForm action={createTicketAction} submitLabel="Raise ticket" pendingLabel="Sending">
            <SelectField label="What is it about?" name="category" options={options(TICKET_CATEGORY_LABELS)} defaultValue="equipment" />
            <SelectField label="How urgent?" name="urgency" options={options(TICKET_URGENCY_LABELS)} defaultValue="normal" />
            <Field label="Title" name="title" required maxLength={120} hint="A few words, for example: Plucker drum not turning." />
            <TextAreaField label="What is happening?" name="description" required rows={6} maxLength={5000} />
          </ActionForm>
        </section>
      )}
    </div>
  );
}
