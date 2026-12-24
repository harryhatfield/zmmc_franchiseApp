import type { Metadata } from "next";
import Link from "next/link";
import { ReportLog } from "@/components/slaughter/ReportLog";
import { TemperatureChart } from "@/components/slaughter/TemperatureChart";
import { cardClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatCount, formatDateWithDay, formatTime } from "@/lib/format";
import { FRIDGE_LIMIT_C, formatCelsius } from "@/lib/slaughter";
import { type SlaughterReport, getSlaughterReport } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Slaughter day report" };

const h2 = "mb-3 font-serif text-2xl font-semibold text-teal";
const plural = (n: number, word: string) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;
const span = (from: Date | null, to: Date | null) => (!from || !to ? "" : from.getTime() === to.getTime() ? formatTime(from) : `${formatTime(from)} to ${formatTime(to)}`);

/** The main finding, from the records. */
function headline(r: SlaughterReport): string {
  const { chill } = r;
  if (!r.slaughter.birds) return "No birds recorded yet";
  if (chill.alerts) return `The chiller went above ${FRIDGE_LIMIT_C} °C ${chill.alerts === 1 ? "once" : `${chill.alerts} times`} after it had cooled`;
  if (chill.cooledAt) return `${plural(chill.birds, "bird")} in the chiller, down to ${FRIDGE_LIMIT_C} °C by ${formatTime(chill.cooledAt)} and not above it since`;
  return chill.birds ? `${plural(chill.birds, "bird")} in the chiller, still cooling` : `${plural(r.slaughter.birds, "bird")} slaughtered, none in the chiller yet`;
}

function stages(r: SlaughterReport) {
  const { slaughter, evisceration, prechill, chill, packing, van } = r;
  return [
    { name: "Slaughter", time: span(slaughter.from, slaughter.to), big: slaughter.birds, label: `birds, ${slaughter.rejected} rejected`, note: slaughter.shortest === null ? "Bleed times not recorded" : `Shortest bleed ${slaughter.shortest} seconds`, who: slaughter.who },
    ...(evisceration.from ? [{ name: "Evisceration", time: span(evisceration.from, evisceration.to), big: evisceration.birds, label: `birds passed, ${evisceration.rejected} rejected`, note: `${evisceration.partials} part rejected`, who: evisceration.who }] : []),
    ...(prechill.from ? [{ name: "Pre-chill room", time: span(prechill.from, prechill.to), big: prechill.racks.reduce((n, x) => n + x.birds, 0), label: `birds on ${plural(prechill.racks.length, "rack")}`, note: prechill.range ? `Room ${prechill.range}` : "Room not read", who: prechill.who }] : []),
    { name: "Into the chiller", time: span(chill.from, chill.to), big: chill.birds, label: "birds", note: chill.latest === null ? "No readings yet" : `Last read ${formatCelsius(chill.latest)}`, who: chill.who },
    ...packing.filter((p) => p.firstAt).map((p) => ({ name: "Packing", time: `${formatDateWithDay(p.date).slice(0, 9)}, ${span(p.firstAt, p.lastAt)}`, big: p.birds, label: `birds, ${(p.grams / 1000).toFixed(1)} kg`, note: plural(p.orders.length, "order"), who: p.who })),
    ...(van.from ? [{ name: "Van", time: `${formatDateWithDay(van.from).slice(0, 9)}, ${span(van.from, van.to)}`, big: van.birds, label: `birds, ${van.deliveries.length} of ${plural(van.orders, "order")} delivered`, note: `Warmest van ${formatCelsius(van.highest!)}`, who: van.who }] : []),
  ];
}

export default async function SlaughterReportPage({ params }: { params: Promise<{ dayId: string }> }) {
  const user = await requireFarmUser();
  const dayId = routeId((await params).dayId);
  const r = await orNotFound(getSlaughterReport(getDb(), user, dayId, user.farmId));
  const { facts } = r;
  const room = r.temperatures.filter((t) => t.where === "Pre-chill room");
  const chiller = r.temperatures.filter((t) => t.where === "Chiller");
  const probes = r.temperatures.filter((t) => t.where === "Bird");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-sm">
            <Link href={`/slaughter/${dayId}`} className={linkClass}>
              Slaughter day
            </Link>
          </p>
          <p className="mt-2 text-muted">
            {facts.rearedAt}
            {facts.cph ? `, CPH ${facts.cph}` : ""}
            {facts.batch ? `. Batch ${facts.batch}` : ""}, slaughtered {formatDateWithDay(r.day.date)}
          </p>
          <h1 className="mt-1 text-balance font-serif text-3xl font-semibold text-teal">{headline(r)}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/slaughter-report/${dayId}`} className={primaryButtonClass}>
            Export PDF
          </Link>
          <Link href={`/slaughter-report/${dayId}?log=full`} className={secondaryButtonClass}>
            PDF with full log
          </Link>
        </div>
      </div>

      <section aria-labelledby="stages">
        <h2 id="stages" className={h2}>
          The birds, stage by stage
        </h2>
        <ol className={`grid gap-3 sm:grid-cols-2 ${stages(r).length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-3"}`}>
          {stages(r).map((s, i) => (
            <li key={i} className={`${cardClass} flex flex-col gap-1`}>
              <h3 className="text-lg font-semibold text-teal">{s.name}</h3>
              <span className="text-sm font-semibold">{s.time}</span>
              <span className="mt-2 text-4xl font-semibold tabular-nums">{formatCount(s.big)}</span>
              <span className="text-sm text-muted">{s.label}</span>
              <span className="mt-2 text-sm">{s.note}</span>
              <span className="text-sm text-muted">{s.who}</span>
            </li>
          ))}
        </ol>
      </section>

      {r.temperatures.length ? (
        <section aria-labelledby="temperatures">
          <h2 id="temperatures" className={h2}>
            Temperatures
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {room.length ? (
              <figure className={cardClass}>
                <figcaption className="mb-2 font-semibold">Pre-chill room: monitored only, no limit</figcaption>
                <TemperatureChart label={`Pre-chill room, ${plural(room.length, "reading")}`} readings={room} />
              </figure>
            ) : null}
            {chiller.length || probes.length ? (
              <figure className={cardClass}>
                <figcaption className="mb-2 font-semibold">Chiller: limit {FRIDGE_LIMIT_C} °C (dashed line){probes.length ? ", birds probed (diamonds)" : ""}</figcaption>
                <TemperatureChart label={`Chiller, ${plural(chiller.length, "reading")}`} readings={chiller} probes={probes} limit={FRIDGE_LIMIT_C} />
              </figure>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="counts">
          <h2 id="counts" className={h2}>
            Every bird accounted for
          </h2>
          <table className="w-full text-left tabular-nums">
            <thead className="border-b-2 border-teal text-sm text-muted">
              <tr>
                <th scope="col" className="py-2">Bird count</th>
                <th scope="col" className="py-2 text-right">Birds</th>
                <th scope="col" className="py-2 pl-4">Went to</th>
              </tr>
            </thead>
            <tbody>
              {r.counts.map((c, i) => (
                <tr key={i} className="border-b border-teal/15">
                  <td className="py-2">{c.label}</td>
                  <td className="py-2 text-right">{c.birds}</td>
                  <td className="py-2 pl-4">{c.went}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="font-semibold">
              <tr>
                <td className="py-2">Received</td>
                <td className="py-2 text-right">{r.received}</td>
                <td className={`py-2 pl-4 ${r.unaccounted ? "text-red-900" : ""}`}>{r.unaccounted === 0 ? "All matched" : r.unaccounted > 0 ? `${r.unaccounted} not in the chiller` : `${-r.unaccounted} more than received`}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-3 text-sm text-muted">
            Class 2 means dead on arrival, signs of disease, or the FSA vet&apos;s instruction.
            {facts.mortality ? ` ${facts.birdsSet} birds set, ${facts.received} received: ${facts.mortality} mortality.` : ""}
          </p>
        </section>

        <section aria-labelledby="checks">
          <h2 id="checks" className={h2}>
            Checks
          </h2>
          <ul className="divide-y divide-teal/15 border-t-2 border-teal">
            {r.checks.map((c, i) => (
              <li key={i} className="grid grid-cols-2 gap-x-4 py-2">
                <span>
                  {c.check} <span className="block text-sm text-muted">{c.must}</span>
                </span>
                <span className={`text-right font-semibold ${c.ok ? "" : "text-red-900"}`}>
                  {c.result}
                  <span className="block text-sm font-normal text-muted">
                    {c.at ? formatTime(c.at) : ""} {c.by}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="issues">
        <h2 id="issues" className={h2}>
          {r.issues.length ? `${plural(r.issues.length, "thing")} to look at` : "Nothing to look at"}
        </h2>
        {r.issues.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {r.issues.map((x, i) => (
              <li key={i} className={cardClass}>
                <p className="font-semibold">
                  {formatDateWithDay(x.at).slice(0, 3)} {formatTime(x.at)}: {x.what}
                </p>
                <p className="mt-1 text-sm">{x.done}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">No problems, corrections or late entries were recorded.</p>
        )}
      </section>

      <section aria-labelledby="log">
        <h2 id="log" className={h2}>
          Full log
        </h2>
        <p className="mb-3 max-w-2xl text-sm text-muted">Happened is when the button was tapped. Saved is when it reached the server. A gap means the entry was made without signal. A corrected entry is never deleted.</p>
        <ReportLog log={r.log} />
      </section>
    </div>
  );
}
