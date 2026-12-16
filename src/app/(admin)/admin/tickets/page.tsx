import type { Metadata } from "next";
import { TicketList } from "@/components/tickets/TicketParts";
import { cardClass, inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { TICKET_STATUS_LABELS, type TicketStatus } from "@/lib/tickets";
import { type QueueFilter, listFarmDirectory, listTicketQueue, listZmmcStaff } from "@/server/data";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Tickets" };

const STATUS_OPTIONS = [
  { value: "active", label: "All open" },
  ...(Object.keys(TICKET_STATUS_LABELS) as TicketStatus[]).map((value) => ({ value, label: TICKET_STATUS_LABELS[value] })),
  { value: "all", label: "Everything" },
];

function pick(value: string | string[] | undefined) {
  return typeof value === "string" && value ? value : undefined;
}

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireZmmcUser();
  const query = await searchParams;
  const db = getDb();
  const [farms, staff] = [await listFarmDirectory(db, user), await listZmmcStaff(db, user)];

  const statusParam = pick(query.status);
  const status = STATUS_OPTIONS.some((o) => o.value === statusParam) ? (statusParam as QueueFilter["status"]) : "active";
  const farmParam = pick(query.farm);
  const farmId = farms.some((f) => f.id === farmParam) ? farmParam : undefined;
  const assignedParam = pick(query.assigned);
  const assignedTo = assignedParam === "none" || staff.some((s) => s.id === assignedParam) ? assignedParam : undefined;

  const rows = await listTicketQueue(db, user, { status, farmId, assignedTo });
  const urgent = rows.filter((r) => r.ticket.urgency === "urgent" && r.ticket.status !== "closed").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Tickets</h1>
        <p className="mt-1 text-muted">
          {rows.length} {rows.length === 1 ? "ticket" : "tickets"}
          {urgent ? `, ${urgent} urgent` : ""}. Urgent first, then most recent activity.
        </p>
      </div>

      <form method="get" className={`${cardClass} grid gap-4 sm:grid-cols-4 sm:items-end`}>
        <div>
          <label htmlFor="status" className={labelClass}>
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className={inputClass}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="farm" className={labelClass}>
            Farm
          </label>
          <select id="farm" name="farm" defaultValue={farmId ?? ""} className={inputClass}>
            <option value="">All farms</option>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="assigned" className={labelClass}>
            Assigned to
          </label>
          <select id="assigned" name="assigned" defaultValue={assignedTo ?? ""} className={inputClass}>
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id === user.userId ? `${s.name} (you)` : s.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={secondaryButtonClass}>
          Show
        </button>
      </form>

      <TicketList rows={rows} hrefBase="/admin/tickets" showFarm />
    </div>
  );
}
