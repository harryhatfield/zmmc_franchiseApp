import Link from "next/link";
import { ActionForm, TextAreaField } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import {
  TICKET_CATEGORY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_URGENCY_SHORT,
  type TicketStatus,
  type TicketUrgency,
} from "@/lib/tickets";
import { closeTicketAction, replyToTicketAction } from "@/app/ticket-actions";

type Row = {
  ticket: { id: string; title: string; status: TicketStatus; urgency: TicketUrgency; category: keyof typeof TICKET_CATEGORY_LABELS; createdAt: Date };
  farmName: string;
  raisedByName: string;
  assigneeName: string | null;
  replies: number;
  lastActivity: string | Date;
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const tone =
    status === "closed"
      ? "bg-teal/10 text-muted"
      : status === "waiting_on_farm"
        ? "bg-gold/30 text-teal"
        : status === "in_progress"
          ? "bg-teal text-cream"
          : "border border-teal text-teal";
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{TICKET_STATUS_LABELS[status]}</span>;
}

export function UrgencyBadge({ urgency }: { urgency: TicketUrgency }) {
  if (urgency === "normal") return null;
  const tone = urgency === "urgent" ? "bg-red-800 text-white" : "bg-teal/10 text-muted";
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{TICKET_URGENCY_SHORT[urgency]}</span>;
}

/** A list of tickets. `hrefBase` is /tickets (farm) or /admin/tickets (ZMMC). */
export function TicketList({ rows, hrefBase, showFarm }: { rows: Row[]; hrefBase: string; showFarm: boolean }) {
  if (rows.length === 0) return <p className="text-muted">No tickets.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.ticket.id} className={cardClass}>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.ticket.status} />
            <UrgencyBadge urgency={r.ticket.urgency} />
            <span className="text-xs text-muted">{TICKET_CATEGORY_LABELS[r.ticket.category]}</span>
          </div>
          <h2 className="mt-2 text-lg font-semibold">
            <Link href={`${hrefBase}/${r.ticket.id}`} className={linkClass}>
              {r.ticket.title}
            </Link>
          </h2>
          <p className="mt-1 text-sm text-muted">
            {showFarm ? `${r.farmName} · ` : ""}
            {r.raisedByName} · {r.replies} {r.replies === 1 ? "reply" : "replies"} · last activity {formatDateTime(r.lastActivity)}
            {showFarm ? ` · ${r.assigneeName ? `with ${r.assigneeName}` : "unassigned"}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

type Thread = Row & {
  ticket: Row["ticket"] & { description: string };
  messages: { id: string; body: string; createdAt: Date; authorName: string; authorRole: string }[];
};

/** The conversation, with a reply box (and, for the farm, a way to close it). */
export function TicketConversation({ thread, canReply, canClose }: { thread: Thread; canReply: boolean; canClose: boolean }) {
  const { ticket } = thread;
  return (
    <div className="space-y-6">
      <ol className="space-y-3" aria-label="Conversation">
        <li className={`${cardClass} border-teal/25`}>
          <p className="text-sm text-muted">
            <strong className="text-ink">{thread.raisedByName}</strong> raised this on {formatDateTime(ticket.createdAt)}
          </p>
          <p className="mt-2 whitespace-pre-wrap text-base">{ticket.description}</p>
        </li>
        {thread.messages.map((m) => {
          const zmmc = m.authorRole === "zmmc_admin" || m.authorRole === "zmmc_ops";
          return (
            <li key={m.id} className={`${cardClass} ${zmmc ? "ml-4 border-gold/60 bg-cream-50 sm:ml-10" : "mr-4 sm:mr-10"}`}>
              <p className="text-sm text-muted">
                <strong className="text-ink">{m.authorName}</strong>
                {zmmc ? " (ZMMC)" : ""} · {formatDateTime(m.createdAt)}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-base">{m.body}</p>
            </li>
          );
        })}
      </ol>

      {canReply ? (
        <section aria-labelledby="reply" className={cardClass}>
          <h2 id="reply" className="mb-3 font-serif text-2xl font-semibold text-teal">
            {ticket.status === "closed" ? "Reply to reopen" : "Reply"}
          </h2>
          <ActionForm action={replyToTicketAction} submitLabel="Send reply" pendingLabel="Sending" className="space-y-4" resetOnSuccess>
            <input type="hidden" name="ticketId" value={ticket.id} />
            <TextAreaField label="Message" name="body" required rows={5} maxLength={5000} />
          </ActionForm>
        </section>
      ) : null}

      {canClose && ticket.status !== "closed" ? (
        <ActionForm action={closeTicketAction} submitLabel="Mark as resolved" submitClassName={secondaryButtonClass} className="space-y-2">
          <input type="hidden" name="ticketId" value={ticket.id} />
        </ActionForm>
      ) : null}
    </div>
  );
}
