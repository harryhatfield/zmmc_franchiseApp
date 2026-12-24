import { cardClass } from "@/components/ui";
import { SALMONELLA } from "@/lib/assist";
import { formatDate, formatTime } from "@/lib/format";
import type { getAssistRecords } from "@/server/data";

type Records = Awaited<ReturnType<typeof getAssistRecords>>;

const what = (c: Records["checks"][number]) => {
  const unit = c.unit === "backup" ? "Back-up stunner" : "Stunner";
  if (c.kind === "stunner_ok") return `${unit} checked, working`;
  if (c.kind === "stunner_fault") return `${unit} not working`;
  return `FCI confirmed: ${c.birdsSet === null ? "" : `${c.birdsSet} birds set, `}${c.birdsReceived} received, ${c.deadOnArrival} dead on arrival`;
};

type Source = Records["sources"][number]["source"];

/** The FCI as it was typed in, for birds that are not one of the farm's batches. */
function sourceRows(s: Source): [string, string][] {
  return [
    ["Reared at", [s.farmName, s.address].filter(Boolean).join(", ")],
    ["CPH", s.cph ?? "Not given"],
    ...(s.ownBirds
      ? []
      : ([
          ["Producer", `${s.producerName}, ${s.producerPhone}`],
          ["Vet", s.vetPractice ?? ""],
          ["Slaughtered at FSA approved site", s.siteApprovalNumber ?? ""],
        ] as [string, string][])),
    ["Batch or house", s.batchRef],
    ["Breed and age", `${s.breed}, ${s.ageWeeks} weeks`],
    ["Birds set", s.birdsSet === null ? "Not given" : String(s.birdsSet)],
    ["Medicines", s.medicines ? `${s.medicines}. Withdrawal ended ${formatDate(s.withdrawalEnded!)}` : "None"],
    ["Salmonella test", `${SALMONELLA.find((x) => x.value === s.salmonella)!.label}${s.salmonellaTestedOn ? `, ${formatDate(s.salmonellaTestedOn)}` : ""}`],
    ["Disease or high deaths", s.healthNotes ?? "None"],
  ];
}

/** What the slaughter-man recorded on the iPad: checks, shortest bleed, and where rejects went. */
export function AssistRecords({ records, finishNote }: { records: Records; finishNote: string | null }) {
  if (!records.checks.length && !records.sources.length) return null;
  return (
    <section aria-labelledby="assist-records" className={cardClass}>
      <h2 id="assist-records" className="mb-3 font-serif text-2xl font-semibold text-teal">
        From Slaughter Assist
      </h2>
      {records.sources.map(({ source, person }) => (
        <details key={source.id} open={source.isCurrent} className="mb-4">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal">
            {source.ownBirds ? "Birds from this farm" : `Birds from ${source.farmName}`}, entered {formatTime(source.createdAt)}
            {person ? ` by ${person}` : ""}
            {source.isCurrent ? "" : ", replaced"}
          </summary>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {sourceRows(source).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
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
