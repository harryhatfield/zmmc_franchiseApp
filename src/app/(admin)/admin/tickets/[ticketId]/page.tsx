import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SelectField } from "@/components/forms";
import { StatusBadge, TicketConversation, UrgencyBadge } from "@/components/tickets/TicketParts";
import { cardClass, linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { TICKET_CATEGORY_LABELS, TICKET_STATUS_LABELS, type TicketStatus } from "@/lib/tickets";
import { getTicketThread, listZmmcStaff } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireZmmcUser } from "@/server/session";
import { manageTicketAction } from "@/app/ticket-actions";

export const metadata: Metadata = { title: "Ticket" };

const STATUSES = (Object.keys(TICKET_STATUS_LABELS) as TicketStatus[]).map((value) => ({ value, label: TICKET_STATUS_LABELS[value] }));

export default async function AdminTicketPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const user = await requireZmmcUser();
  const ticketId = routeId((await params).ticketId);
  const db = getDb();
  const thread = await orNotFound(getTicketThread(db, user, ticketId));
  const staff = await listZmmcStaff(db, user);
  const { ticket } = thread;
  const assignees = [
    { value: "none", label: "Nobody" },
    ...staff.map((s) => ({ value: s.id, label: s.id === user.userId ? `${s.name} (you)` : s.name })),
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/admin/tickets" className={linkClass}>
            Tickets
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{ticket.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <UrgencyBadge urgency={ticket.urgency} />
          <span className="text-sm text-muted">
            <Link href={`/admin/farms/${ticket.farmId}`} className={linkClass}>
              {thread.farmName}
            </Link>{" "}
            · {TICKET_CATEGORY_LABELS[ticket.category]}
          </span>
        </div>
      </div>

      <section aria-labelledby="manage" className={cardClass}>
        <h2 id="manage" className="mb-3 font-serif text-2xl font-semibold text-teal">
          Status and owner
        </h2>
        {/* Keyed on the replies, which can change the status and owner, so the selects follow them. */}
        <ActionForm
          key={thread.messages.length}
          action={manageTicketAction}
          submitLabel="Update ticket"
          className="space-y-4"
        >
          <input type="hidden" name="ticketId" value={ticket.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Status" name="status" options={STATUSES} defaultValue={ticket.status} />
            <SelectField label="Assigned to" name="assignedTo" options={assignees} defaultValue={ticket.assignedTo ?? "none"} />
          </div>
        </ActionForm>
        <p className="mt-3 text-sm text-muted">
          Replying to an open ticket marks it in progress and, if nobody has it, assigns it to you. Set it to waiting on farm
          when you need something from them.
        </p>
      </section>

      <TicketConversation thread={thread} canReply canClose={false} />
    </div>
  );
}
