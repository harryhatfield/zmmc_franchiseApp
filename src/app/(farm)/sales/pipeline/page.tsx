import type { Metadata } from "next";
import Link from "next/link";
import { cardClass, linkClass, primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { todayInLondon } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { PIPELINE_STAGES, STAGE_LABELS, isOpenStage } from "@/lib/pipeline";
import { listPipeline } from "@/server/data";
import { requireMoneyUser } from "../owner";

export const metadata: Metadata = { title: "Sales pipeline" };

type Row = Awaited<ReturnType<typeof listPipeline>>[number];

export default async function PipelinePage() {
  const user = await requireMoneyUser();
  const rows = await listPipeline(getDb(), user, user.farmId);
  const today = todayInLondon();
  const open = rows.filter((r) => isOpenStage(r.contact.stage));
  const closed = rows.filter((r) => !isOpenStage(r.contact.stage));
  const due = open.filter((r) => r.contact.nextActionDate && r.contact.nextActionDate <= today);

  return (
    <div className="space-y-8">
      <div>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href="/sales/customers" className={linkClass}>
            Customers
          </Link>
          <Link href="/packaging" className={linkClass}>
            Packing
          </Link>
        </p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-teal">Sales pipeline</h1>
            <p className="mt-1 text-muted">People and businesses who might buy, with notes and the next step. Move them to customers when they buy.</p>
          </div>
          <Link href="/sales/pipeline/new" className={primaryButtonClass}>
            Add to the pipeline
          </Link>
        </div>
      </div>

      {rows.length === 0 ? <p className="text-muted">No one in the pipeline yet.</p> : null}

      {due.length ? (
        <section aria-labelledby="due" className="space-y-3">
          <h2 id="due" className="font-serif text-2xl font-semibold text-teal">
            Next steps due
          </h2>
          <ul className="space-y-3">
            {due.map((r) => (
              <ContactCard key={r.contact.id} row={r} today={today} />
            ))}
          </ul>
        </section>
      ) : null}

      {PIPELINE_STAGES.filter((s) => isOpenStage(s.value)).map((stage) => {
        const list = open.filter((r) => r.contact.stage === stage.value && !due.includes(r));
        if (!list.length) return null;
        return (
          <section key={stage.value} aria-labelledby={`stage-${stage.value}`} className="space-y-3">
            <h2 id={`stage-${stage.value}`} className="font-serif text-2xl font-semibold text-teal">
              {stage.label} <span className="text-base font-normal text-muted">({list.length})</span>
            </h2>
            <ul className="space-y-3">
              {list.map((r) => (
                <ContactCard key={r.contact.id} row={r} today={today} />
              ))}
            </ul>
          </section>
        );
      })}

      {closed.length ? (
        <details className={cardClass}>
          <summary className="cursor-pointer font-medium text-teal">
            Won and lost ({closed.length})
          </summary>
          <ul className="mt-3 space-y-2">
            {closed.map((r) => (
              <li key={r.contact.id} className="flex flex-wrap justify-between gap-2">
                <Link href={`/sales/pipeline/${r.contact.id}`} className={linkClass}>
                  {r.contact.name}
                </Link>
                <span className="text-sm text-muted">{STAGE_LABELS[r.contact.stage]}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function ContactCard({ row, today }: { row: Row; today: string }) {
  const c = row.contact;
  const overdue = c.nextActionDate && c.nextActionDate < today;
  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={`/sales/pipeline/${c.id}`} className={`${linkClass} text-lg`}>
          {c.name}
        </Link>
        <span className="text-sm text-muted">{STAGE_LABELS[c.stage]}</span>
      </div>
      <p className="mt-1 text-sm text-muted">
        {[c.contactName, c.phone, c.town].filter(Boolean).join(" · ") || "No contact details yet"}
        {row.notes ? ` · ${row.notes} ${row.notes === 1 ? "note" : "notes"}, last ${formatDate(row.lastNoteAt!)}` : ""}
      </p>
      {c.nextAction || c.nextActionDate ? (
        <p className={`mt-1 text-sm ${overdue ? "font-semibold text-red-900" : ""}`}>
          Next: {c.nextAction ?? "follow up"}
          {c.nextActionDate ? ` by ${formatDate(c.nextActionDate)}${overdue ? " (overdue)" : c.nextActionDate === today ? " (today)" : ""}` : ""}
        </p>
      ) : null}
    </li>
  );
}
