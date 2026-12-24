import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { AssistRecords } from "@/components/slaughter/AssistRecords";
import { SlaughterPanel } from "@/components/slaughter/SlaughterPanel";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDateTime, formatDateWithDay } from "@/lib/format";
import { UNFIT_REASON_LABELS, formatCelsius } from "@/lib/slaughter";
import { getAssistRecords, getSlaughterDay } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";
import { setSlaughterFinishedAction } from "../actions";

export const metadata: Metadata = { title: "Slaughter day" };

export default async function SlaughterDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ dayId: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const user = await requireFarmUser();
  const dayId = routeId((await params).dayId);
  const done = (await searchParams).done;
  const data = await orNotFound(getSlaughterDay(getDb(), user, dayId, user.farmId));
  const { day, season, batch } = data;
  const assist = await getAssistRecords(getDb(), user, day);
  // Records can be added while the season is open (staff: the active season only).
  const editable = season.status !== "closed" && (user.role !== "farm_staff" || season.status === "active");
  const iso = (d: Date) => d.toISOString();
  const saved = [
    ...data.birds
      .filter((b) => b.isCurrent)
      .map((b) => ({ kind: "bird" as const, id: b.id, slaughteredAt: iso(b.slaughteredAt), fit: b.fit, unfitReason: b.unfitReason, unfitNote: b.unfitNote })),
    ...data.chills.filter((c) => c.isCurrent).map((c) => ({ kind: "chill" as const, id: c.id, birds: c.birds, chilledAt: iso(c.chilledAt) })),
    ...data.readings
      .filter((r) => r.isCurrent)
      .map((r) => ({ kind: "reading" as const, id: r.id, readAt: iso(r.readAt), temperatureC: r.temperatureC, note: r.note })),
  ];
  const history = [
    ...data.birds
      .filter((b) => !b.isCurrent)
      .map((b) => ({ id: b.id, what: `Bird at ${formatDateTime(b.slaughteredAt)} (${b.fit ? "fit" : `unfit: ${b.unfitReason ? UNFIT_REASON_LABELS[b.unfitReason] : ""}`})`, reason: b.correctionReason, by: b.byName })),
    ...data.chills.filter((c) => !c.isCurrent).map((c) => ({ id: c.id, what: `${c.birds} into the fridge at ${formatDateTime(c.chilledAt)}`, reason: c.correctionReason, by: c.byName })),
    ...data.readings
      .filter((r) => !r.isCurrent)
      .map((r) => ({ id: r.id, what: `Reading ${formatCelsius(r.temperatureC)} at ${formatDateTime(r.readAt)}`, reason: r.correctionReason, by: r.byName })),
  ];

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/slaughter" className={linkClass}>
            Slaughter
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">{formatDateWithDay(day.date)}</h1>
        <p className="mt-1 text-muted">
          {season.name}
          {batch ? ` · batch ${batch.code}` : ""}
          {day.finishedAt ? ` · finished ${formatDateTime(day.finishedAt)}` : ""}
        </p>
        <Link href={`/slaughter/${day.id}/report`} className={`${secondaryButtonClass} mt-3`}>
          Report for an inspector
        </Link>
      </div>

      {done === "finished" ? (
        <p role="status" className="rounded-md bg-teal/10 px-3 py-2 font-semibold text-teal">
          Slaughter finished. Keep taking fridge readings.
        </p>
      ) : done === "reopened" ? (
        <p role="status" className="rounded-md bg-teal/10 px-3 py-2 font-semibold text-teal">
          Slaughter reopened: birds can be added again.
        </p>
      ) : null}

      <AssistRecords records={assist} finishNote={day.finishNote} closed={day.closedAt ? { at: day.closedAt, note: day.closeNote } : null} />

      <SlaughterPanel dayId={day.id} saved={saved} rejectedLater={data.rejectedLater} finished={Boolean(day.finishedAt)} editable={editable} />

      {editable ? (
        <section aria-labelledby="finish" className={cardClass}>
          <h2 id="finish" className="mb-3 font-serif text-2xl font-semibold text-teal">
            {day.finishedAt ? "Reopen slaughter" : "Finish slaughter"}
          </h2>
          <ActionForm
            action={setSlaughterFinishedAction}
            submitLabel={day.finishedAt ? "Reopen slaughter" : "Finish slaughter"}
            pendingLabel="Saving"
          >
            <input type="hidden" name="slaughterDayId" value={day.id} />
            <input type="hidden" name="finished" value={day.finishedAt ? "no" : "yes"} />
            {day.finishedAt ? (
              <p className="text-muted">Reopen only to add birds that were missed.</p>
            ) : (
              <>
                <p className="text-muted">Once every bird is in, finish slaughter. Make sure nothing is waiting for signal first. Fridge readings carry on afterwards.</p>
                {batch && batch.stage !== "processed" ? (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="markBatchProcessed" defaultChecked className="h-5 w-5" />
                    Mark batch {batch.code} as processed
                  </label>
                ) : null}
              </>
            )}
          </ActionForm>
        </section>
      ) : null}

      {history.length ? (
        <section aria-labelledby="history">
          <h2 id="history" className="mb-3 font-serif text-2xl font-semibold text-teal">
            Removed or changed
          </h2>
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                {h.what}: {h.reason} <span className="text-muted">(entered by {h.by})</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
