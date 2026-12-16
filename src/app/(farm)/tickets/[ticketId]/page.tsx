import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge, TicketConversation, UrgencyBadge } from "@/components/tickets/TicketParts";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { TICKET_CATEGORY_LABELS } from "@/lib/tickets";
import { getTicketThread } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Ticket" };

export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticketId: string }>;
  searchParams: Promise<{ raised?: string; closed?: string }>;
}) {
  const user = await requireFarmUser();
  const ticketId = routeId((await params).ticketId);
  const { raised, closed } = await searchParams;
  const thread = await orNotFound(getTicketThread(getDb(), user, ticketId, user.farmId));
  const { ticket } = thread;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/tickets" className={linkClass}>
            Support
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{ticket.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <UrgencyBadge urgency={ticket.urgency} />
          <span className="text-sm text-muted">
            {TICKET_CATEGORY_LABELS[ticket.category]}
            {thread.assigneeName ? ` · with ${thread.assigneeName} at ZMMC` : ""}
          </span>
        </div>
      </div>
      {raised ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          Ticket raised. ZMMC has been emailed and will reply here.
        </p>
      ) : null}
      {closed && ticket.status === "closed" ? (
        <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
          Ticket closed. Reply any time to reopen it.
        </p>
      ) : null}
      {ticket.status === "waiting_on_farm" ? (
        <p className="rounded-md border border-gold bg-gold/15 px-3 py-2">ZMMC is waiting for a reply from you.</p>
      ) : null}
      <TicketConversation thread={thread} canReply canClose />
    </div>
  );
}
