import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/PrintButton";
import { LogTable } from "@/components/slaughter/ReportLog";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDate, formatDateTime, formatDateWithDay, formatTime } from "@/lib/format";
import { FRIDGE_LIMIT_C, formatCelsius } from "@/lib/slaughter";
import { getSlaughterReport } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Slaughter day record" };

const dayTime = (d: Date | null) => (d ? `${formatDateWithDay(d).slice(0, 3)}\u00a0${formatTime(d)}` : "");
const between = (from: Date | null, to: Date | null) => (from && to ? `${dayTime(from)} to ${formatTime(to)}` : "Not recorded");

/** A table for A4: rows are not split across pages, and the heading repeats. */
function Table({ head, rows, foot, right = [] }: { head: string[]; rows: (string | number)[][]; foot?: (string | number)[]; right?: number[] }) {
  const align = (i: number) => (right.includes(i) ? "text-right" : "");
  return (
    <table className="w-full text-left tabular-nums">
      <thead className="border-b border-teal text-muted">
        <tr>
          {head.map((h, i) => (
            <th key={h} scope="col" className={`py-1 pr-3 font-semibold ${align(i)}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, r) => (
          <tr key={r} className="break-inside-avoid border-b border-ink/15 align-top">
            {cells.map((c, i) => (
              <td key={i} className={`py-1 pr-3 ${align(i)}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
        {foot ? (
          <tr className="font-semibold">
            {foot.map((c, i) => (
              <td key={i} className={`py-1 pr-3 ${align(i)}`}>
                {c}
              </td>
            ))}
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}

const h2 = "mb-1 break-after-avoid text-base font-bold text-teal";

/** The slaughter day on A4 for an FSA inspector, saved as a PDF from the browser's print window. */
export default async function SlaughterReportPrintPage({ params, searchParams }: { params: Promise<{ dayId: string }>; searchParams: Promise<{ log?: string }> }) {
  const user = await requireFarmUser();
  const dayId = routeId((await params).dayId);
  const full = (await searchParams).log === "full";
  const r = await orNotFound(getSlaughterReport(getDb(), user, dayId, user.farmId));
  const { facts, source, farm } = r;
  const packed = r.packing.flatMap((p) => p.orders.map((o) => ({ ...o, date: p.date })));
  const details: [string, string][] = [
    ["Slaughtered at", `${farm.name}${farm.fsaApprovalNumber ? `, FSA ${farm.fsaApprovalNumber}` : ""}`],
    ["Reared at", facts.rearedAt],
    ["CPH", facts.cph ?? "Not given"],
    ["Batch", facts.batch ?? "Not given"],
    ["Breed", facts.breed ?? "Not given"],
    ["Chicks arrived", facts.arrived ? formatDate(facts.arrived) : source ? `${source.ageWeeks} weeks old` : "Not given"],
    ["Birds set", facts.birdsSet === null ? "Not given" : String(facts.birdsSet)],
    ["Birds received", facts.received === null ? "Not recorded" : `${facts.received}${facts.mortality ? `, ${facts.mortality} mortality` : ""}`],
    ["Slaughter", between(r.slaughter.from, r.slaughter.to)],
    ["Pre-chill room", between(r.prechill.from, r.prechill.to)],
    ["Into the chiller", between(r.chill.from, r.chill.to)],
    ["Packing", r.packing[0]?.firstAt ? between(r.packing[0].firstAt, r.packing[0].lastAt) : "Not recorded"],
  ];
  // Page numbers, in the browsers that print them.
  const paper = `@page { size: A4; margin: 14mm 13mm 16mm; @bottom-left { content: "Slaughter day record, ${formatDate(r.day.date)}"; font: 9pt sans-serif; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9pt sans-serif; } }`;

  return (
    <div className="space-y-5 text-[13px] leading-snug">
      <style>{paper}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 text-base print:hidden">
        <Link href={`/slaughter/${dayId}/report`} className={linkClass}>
          Back to the report
        </Link>
        <PrintButton label="Print or save as PDF" />
      </div>

      <header className="border-b-2 border-teal pb-3">
        <h1 className="font-serif text-3xl font-semibold text-teal">Slaughter day record</h1>
        <p className="text-sm">
          {formatDateWithDay(r.day.date)}. Printed {formatDateTime(new Date())}
        </p>
      </header>

      <dl className="grid grid-cols-3 gap-x-4 gap-y-2">
        {details.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>

      <section>
        <h2 className={h2}>1. Checks</h2>
        <Table head={["Check", "Must be", "Result", "Time", "By"]} rows={[...r.checks.map((c) => [c.check, c.must, c.ok ? c.result : `${c.result} *`, dayTime(c.at), c.by]), ["Cleaning", "Recorded on paper", "Paper copy", "", ""]]} />
        {r.checks.some((c) => !c.ok) ? <p className="mt-1">* Not met or not recorded.</p> : null}
      </section>

      {source ? (
        <section>
          <h2 className={h2}>Food chain information</h2>
          <Table
            head={["Detail", "As typed in"]}
            rows={[
              ...(source.ownBirds ? [] : [["Producer", `${source.producerName}, ${source.producerPhone}. ${source.address}`], ["Vet", source.vetPractice ?? ""]]),
              ["Medicines", source.medicines ? `${source.medicines}. Withdrawal ended ${formatDate(source.withdrawalEnded!)}` : "None"],
              ...(source.ownBirds ? [] : [["Salmonella test", `${{ negative: "Negative", positive: "Positive", not_tested: "Not tested" }[source.salmonella]}${source.salmonellaTestedOn ? `, ${formatDate(source.salmonellaTestedOn)}` : ""}`]]),
              ["Disease or high deaths", source.healthNotes ?? "None"],
            ]}
          />
        </section>
      ) : null}

      <section className="break-inside-avoid">
        <h2 className={h2}>2. Birds</h2>
        <Table
          head={["Count", "Birds", "Where they went"]}
          right={[1]}
          rows={r.counts.map((c) => [c.label, c.birds, c.went === "Class 2" ? "Class 2. Slashed and stained blue" : c.went])}
          foot={["Birds received", r.received, r.unaccounted === 0 ? "All matched" : r.unaccounted > 0 ? `${r.unaccounted} not in the chiller` : `${-r.unaccounted} more than received`]}
        />
        <p className="mt-1">
          {r.partials ? `${r.partials} had a part rejected and carried on. ` : ""}
          Class 2 means dead on arrival, signs of disease, or the FSA vet&apos;s instruction. All else is class 3.
        </p>
      </section>

      <section>
        <h2 className={h2}>3. Temperatures and racks</h2>
        {r.prechill.racks.length ? (
          <Table head={["Rack", "Birds", "Into pre-chill", "Into the chiller", "By"]} right={[1]} rows={r.prechill.racks.map((x) => [`Rack ${x.rack}`, x.birds, dayTime(x.firstAt), dayTime(x.chilledAt), x.who])} />
        ) : null}
        <p className="my-2">The scald tank must be 52 to 54 °C. The pre-chill room is monitored only. The chiller must reach {FRIDGE_LIMIT_C} °C or below and stay there. A bird is probed if it goes back above.</p>
        {r.temperatures.length ? (
          <Table head={["Time", "Where", "Temperature", "By"]} right={[2]} rows={r.temperatures.map((t) => [dayTime(t.at), t.where === "Bird" ? "Bird, probed" : t.where, `${formatCelsius(t.temperatureC)}${t.over ? " *" : ""}`, t.who])} />
        ) : (
          <p>No temperatures were recorded.</p>
        )}
        {r.temperatures.some((t) => t.over) ? <p className="mt-1">* Scald tank out of range, or above {FRIDGE_LIMIT_C} °C in the chiller after it had cooled, or on the van. See sections 4 and 5.</p> : null}
      </section>

      <section className="break-inside-avoid">
        <h2 className={h2}>4. Packing and delivery</h2>
        {packed.length ? (
          <Table
            head={["Customer", "Packed", "Birds", "Weight", "Delivered", "Received by"]}
            right={[2, 3]}
            rows={packed.map((o) => {
              const d = r.van.deliveries.find((x) => x.orderId === o.orderId);
              return [o.customer, formatDate(o.date), o.birds, `${(o.grams / 1000).toFixed(1)} kg`, d ? `${dayTime(d.at)}, van ${formatCelsius(d.vanC)}${d.birdC === null ? "" : `, bird ${formatCelsius(d.birdC)}`}` : "Not recorded", d?.receivedBy ?? ""];
            })}
            foot={["Total", "", packed.reduce((n, o) => n + o.birds, 0), `${(packed.reduce((n, o) => n + o.grams, 0) / 1000).toFixed(1)} kg`, "", ""]}
          />
        ) : (
          <p>Not packed yet.</p>
        )}
      </section>

      <section>
        <h2 className={h2}>5. Problems and corrections</h2>
        {r.issues.length ? <Table head={["Time", "What happened", "What was done or said"]} rows={r.issues.map((x) => [dayTime(x.at), x.what, x.done])} /> : <p>None recorded.</p>}
      </section>

      <section className="break-inside-avoid">
        <h2 className={h2}>6. Sign-off</h2>
        <div className="grid grid-cols-2 gap-8">
          {["Farm", "Inspector"].map((who) => (
            <p key={who} className="border-b border-ink/40 pb-10">
              {who}: name, signature and date
            </p>
          ))}
        </div>
        <p className="mt-3 border-b border-ink/40 pb-24">Inspector&apos;s notes</p>
      </section>

      {full ? (
        <section className="break-before-page">
          <h2 className={h2}>7. Full log</h2>
          <p className="mb-2">Happened is when the button was tapped. Saved is when it reached the server.</p>
          <LogTable log={r.log} />
        </section>
      ) : null}
    </div>
  );
}
