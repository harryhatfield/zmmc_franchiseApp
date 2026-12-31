import { cardClass } from "@/components/ui";
import { KNIFE_CAUSE_TEXT, SALMONELLA, isCutKnife, scaldOk } from "@/lib/assist";
import { formatDate, formatTime } from "@/lib/format";
import { UNFIT_REASON_LABELS, formatCelsius } from "@/lib/slaughter";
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
    ...(s.ownBirds ? [] : ([["Salmonella test", `${SALMONELLA.find((x) => x.value === s.salmonella)!.label}${s.salmonellaTestedOn ? `, ${formatDate(s.salmonellaTestedOn)}` : ""}`]] as [string, string][])),
    ["Disease or high deaths", s.healthNotes ?? "None"],
  ];
}

/** What the slaughter-man recorded on the iPad: checks, shortest bleed, and where rejects went. */
export function AssistRecords({ records, finishNote, closed }: { records: Records; finishNote: string | null; closed: { at: Date; note: string | null } | null }) {
  if (!records.checks.length && !records.sources.length) return null;
  const cutKnives = records.knives.filter((k) => isCutKnife(k.cause));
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
        {cutKnives.length ? <li>Slaughter knife changed: {cutKnives.map((k) => `${k.times} ${KNIFE_CAUSE_TEXT[k.cause]}`).join(", ")}.</li> : null}
        {records.scald.map((s) => (
          <li key={s.id}>
            {formatTime(s.at)}: scald tank {formatCelsius(s.temperatureC)}{scaldOk(s.temperatureC) ? "" : ", out of range"}. <span className="text-muted">{s.person}</span>
          </li>
        ))}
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
      <AfterTheCones records={records} />
      {closed ? (
        <p className="mt-4">
          Day closed at {formatTime(closed.at)}
          {records.closedBy ? ` by ${records.closedBy}` : ""}.{closed.note ? ` Counts did not agree: ${closed.note}.` : ""}
        </p>
      ) : null}
    </section>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Evisceration and the clean room: birds and knife changes for each person, rejects, racks and temperatures. */
function AfterTheCones({ records }: { records: Records }) {
  const { work, racks, room, probes } = records;
  const knives = records.knives.filter((k) => !isCutKnife(k.cause));
  if (!work.length && !racks.length && !room.length) return null;
  const people = [...new Set([...work.map((w) => w.person), ...knives.map((k) => k.person)])];
  const rejects = work.filter((w) => w.outcome !== "complete");
  const heading = "mt-5 mb-1 text-lg font-semibold text-teal";
  return (
    <>
      {people.length ? (
        <>
          <h3 className={heading}>Evisceration</h3>
          <ul className="space-y-1">
            {people.map((person) => {
              const mine = work.filter((w) => w.person === person);
              const changes = knives.filter((k) => k.person === person);
              return (
                <li key={person}>
                  {person}: {plural(mine.filter((w) => w.outcome !== "rejected").length, "bird")} done. Knife changes:{" "}
                  {changes.length ? changes.map((k) => `${k.times} ${KNIFE_CAUSE_TEXT[k.cause]}`).join(", ") : "none"}.
                </li>
              );
            })}
          </ul>
          {rejects.length ? (
            <details className="mt-2">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal">
                {plural(rejects.filter((r) => r.outcome === "rejected").length, "whole reject")}, {plural(rejects.filter((r) => r.outcome === "partial").length, "partial reject")}
              </summary>
              <ul className="space-y-1">
                {rejects.map((r) => (
                  <li key={r.id}>
                    {formatTime(r.at)}: {r.parts ? r.parts.join(", ") : "Whole bird"}, {UNFIT_REASON_LABELS[r.reason!].toLowerCase()}, class {r.wasteClass}
                    {r.vet ? " on the vet's instruction" : ""}. <span className="text-muted">{r.person}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
      {racks.length ? (
        <>
          <h3 className={heading}>Racks</h3>
          <ul className="space-y-1">
            {racks.map((r) => (
              <li key={r.rack}>
                Rack {r.rack}: {plural(r.chilled?.birds ?? r.birds, "bird")}{r.firstAt ? `, into pre-chill ${formatTime(r.firstAt)}` : ""}
                {r.chilled ? `, into the chiller ${formatTime(r.chilled.at)}` : ", still in pre-chill"}.{r.chilled && r.chilled.birds !== r.birds ? ` ${r.birds} were tapped on.` : ""}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {room.length ? (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal">Pre-chill room: {plural(room.length, "reading")}</summary>
          <ul className="space-y-1">
            {room.map((r) => (
              <li key={r.id}>
                {formatTime(r.at)}: {formatCelsius(r.temperatureC)} <span className="text-muted">{r.person}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {probes.map((p) => (
        <p key={p.id} className="mt-1">
          {formatTime(p.at)}: bird probed at {formatCelsius(p.temperatureC)} because the chiller was warm. <span className="text-muted">{p.person}</span>
        </p>
      ))}
    </>
  );
}
