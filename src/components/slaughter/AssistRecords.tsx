import { cardClass } from "@/components/ui";
import { formatTime } from "@/lib/format";
import type { getAssistRecords } from "@/server/data";

type Records = Awaited<ReturnType<typeof getAssistRecords>>;

const what = (c: Records["checks"][number]) => {
  const unit = c.unit === "backup" ? "Back-up stunner" : "Stunner";
  if (c.kind === "stunner_ok") return `${unit} checked, working`;
  if (c.kind === "stunner_fault") return `${unit} not working`;
  return `FCI confirmed: ${c.birdsSet} birds set, ${c.birdsReceived} received, ${c.deadOnArrival} dead on arrival`;
};

/** What the slaughter-man recorded on the iPad: checks, shortest bleed, and where rejects went. */
export function AssistRecords({ records, finishNote }: { records: Records; finishNote: string | null }) {
  if (!records.checks.length) return null;
  return (
    <section aria-labelledby="assist-records" className={cardClass}>
      <h2 id="assist-records" className="mb-3 font-serif text-2xl font-semibold text-teal">
        From Slaughter Assist
      </h2>
      <ul className="space-y-1">
        {records.checks.map((c) => (
          <li key={c.id}>
            {formatTime(c.checkedAt)}: {what(c)}. <span className="text-muted">{c.person}{c.isCurrent ? "" : ", replaced"}</span>
          </li>
        ))}
        {records.shortestBleed !== null ? <li>Shortest bleed: {records.shortestBleed} seconds. The least allowed is 90.</li> : null}
        {records.class2 + records.class3 > 0 ? (
          <li>
            Rejected at the cones: {records.class2} class 2, {records.class3} class 3.
          </li>
        ) : null}
        {records.finishedBy ? (
          <li>
            Finished by {records.finishedBy}.{finishNote ? ` Count did not add up: ${finishNote}.` : ""}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
