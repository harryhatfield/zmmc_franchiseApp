import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, TextAreaField } from "@/components/forms";
import { PipelineFields } from "@/components/pipeline/PipelineFields";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { STAGE_LABELS } from "@/lib/pipeline";
import { getPipelineContact } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireMoneyUser } from "../../owner";
import { addNoteAction, moveToCustomersAction, updateContactAction } from "../actions";

export const metadata: Metadata = { title: "Sales pipeline" };

export default async function ContactPage({ params, searchParams }: { params: Promise<{ contactId: string }>; searchParams: Promise<{ added?: string }> }) {
  const user = await requireMoneyUser();
  const contactId = routeId((await params).contactId);
  const { added } = await searchParams;
  const { contact, notes, customer } = await orNotFound(getPipelineContact(getDb(), user, contactId));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/sales/pipeline" className={linkClass}>
            Sales pipeline
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{contact.name}</h1>
        <p className="mt-1 text-muted">
          {STAGE_LABELS[contact.stage]}
          {contact.source ? ` · from ${contact.source}` : ""}
        </p>
      </div>
      {added ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          Added to the pipeline.
        </p>
      ) : null}

      <section aria-labelledby="customer" className={cardClass}>
        <h2 id="customer" className="font-serif text-2xl font-semibold text-teal">
          Customer
        </h2>
        {customer ? (
          <p className="mt-2">
            Now a customer:{" "}
            <Link href={`/sales/customers/${customer.id}`} className={linkClass}>
              {customer.name}
            </Link>
          </p>
        ) : (
          <>
            <p className="mt-2 text-muted">When they buy, move them to customers. Their name, contact details and address are copied over; this record and its notes are kept.</p>
            <ActionForm action={moveToCustomersAction} submitLabel="Move to customers" pendingLabel="Moving" submitClassName={`${secondaryButtonClass} mt-3`} className="">
              <input type="hidden" name="contactId" value={contact.id} />
            </ActionForm>
          </>
        )}
      </section>

      <section aria-labelledby="notes" className={cardClass}>
        <h2 id="notes" className="font-serif text-2xl font-semibold text-teal">
          Notes
        </h2>
        <ActionForm action={addNoteAction} submitLabel="Add note" pendingLabel="Adding" resetOnSuccess className="mt-3 space-y-3">
          <input type="hidden" name="contactId" value={contact.id} />
          <TextAreaField label="New note" name="body" maxLength={4000} rows={3} hint="A call, a visit, what was agreed." />
        </ActionForm>
        {notes.length ? (
          <ul className="mt-4 divide-y divide-teal/10">
            {notes.map((n) => (
              <li key={n.id} className="py-3">
                <p className="text-sm text-muted">
                  {formatDateTime(n.createdAt)} · {n.author}
                </p>
                <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-muted">No notes yet.</p>
        )}
      </section>

      <section aria-labelledby="details" className={cardClass}>
        <h2 id="details" className="mb-3 font-serif text-2xl font-semibold text-teal">
          Details
        </h2>
        <ActionForm action={updateContactAction} submitLabel="Save" pendingLabel="Saving">
          <input type="hidden" name="contactId" value={contact.id} />
          <PipelineFields contact={contact} />
        </ActionForm>
      </section>
    </div>
  );
}
