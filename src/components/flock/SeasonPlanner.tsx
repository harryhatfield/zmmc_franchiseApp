"use client";

import { useMemo, useState } from "react";
import { ActionForm, type FormState } from "@/components/forms";
import { cardClass, hintClass, inputClass, labelClass } from "@/components/ui";
import { GROW_OUT_WEEK_OPTIONS } from "@/lib/flock";
import { formatCount, formatDate } from "@/lib/format";
import { type PlanInput, mortalityScenarios, planInputError, planSeason } from "@/lib/planner";

export type ActualDelivery = { code: string; arrivalDate: string; chicks: number; deaths: number; alive: number };

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%`;
const wc = (monday: string | null) => (monday ? `w/c ${formatDate(monday)}` : "-");

/**
 * The season planner: change the numbers and the plan updates as you type.
 * Saving keeps them on the season (owner or ZMMC only).
 */
export function SeasonPlanner({
  seasonId,
  initial,
  saved,
  canSave,
  action,
  actual,
}: {
  seasonId: string;
  initial: PlanInput;
  saved: boolean;
  canSave: boolean;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  actual: ActualDelivery[];
}) {
  const [v, setV] = useState({
    targetBirds: String(initial.targetBirds),
    mortalityPercent: String(initial.mortalityBps / 100),
    chicksPerDelivery: String(initial.chicksPerDelivery),
    firstDelivery: initial.firstDelivery,
    firstWeeks: String(initial.growOutWeeks[0]),
    secondWeeks: String(initial.growOutWeeks[1]),
    finishBy: initial.finishBy ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((old) => ({ ...old, [k]: e.target.value }));

  const input: PlanInput = {
    targetBirds: Number(v.targetBirds),
    mortalityBps: Math.round(Number(v.mortalityPercent) * 100),
    chicksPerDelivery: Number(v.chicksPerDelivery),
    firstDelivery: v.firstDelivery,
    growOutWeeks: [Number(v.firstWeeks), Number(v.secondWeeks)],
    finishBy: v.finishBy || null,
  };
  const problem = v.targetBirds === "" || v.mortalityPercent === "" || v.chicksPerDelivery === "" ? "Fill in every number." : planInputError(input);
  const key = JSON.stringify(input);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (problem ? null : planSeason(input)), [key, problem]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scenarios = useMemo(() => (problem ? [] : mortalityScenarios(input)), [key, problem]);

  const fields = (
    <div className="grid grid-cols-2 gap-3">
      <NumberField id="targetBirds" label="Birds aimed for at slaughter" value={v.targetBirds} onChange={set("targetBirds")} min={1} />
      <NumberField id="mortalityPercent" label="Mortality aim (%)" value={v.mortalityPercent} onChange={set("mortalityPercent")} min={0} max={50} step={0.1} />
      <NumberField id="chicksPerDelivery" label="Chicks per delivery" value={v.chicksPerDelivery} onChange={set("chicksPerDelivery")} min={1} />
      <div>
        <label htmlFor="firstDelivery" className={labelClass}>First delivery</label>
        <input id="firstDelivery" name="firstDelivery" type="date" required value={v.firstDelivery} onChange={set("firstDelivery")} className={inputClass} />
      </div>
      <WeeksSelect id="firstWeeks" label="First batch slaughter age" value={v.firstWeeks} onChange={set("firstWeeks")} />
      <WeeksSelect id="secondWeeks" label="Second batch slaughter age" value={v.secondWeeks} onChange={set("secondWeeks")} />
      <div className="col-span-2">
        <label htmlFor="finishBy" className={labelClass}>Finish slaughter by (optional)</label>
        <input id="finishBy" name="finishBy" type="date" value={v.finishBy} onChange={set("finishBy")} className={inputClass} />
        <p className={hintClass}>The planner checks whether the season fits before this week.</p>
      </div>
    </div>
  );

  // Actual against plan.
  const recorded = actual.length;
  const chicksIn = actual.reduce((n, a) => n + a.chicks, 0);
  const deaths = actual.reduce((n, a) => n + a.deaths, 0);
  const aliveNow = actual.reduce((n, a) => n + a.alive, 0);
  const remaining = plan ? Math.max(0, plan.deliveriesNeeded - recorded) : 0;
  const onCourse = plan ? aliveNow + remaining * plan.birdsPerDelivery : 0;

  return (
    <div className="space-y-8">
      <section aria-labelledby="plan-inputs" className={cardClass}>
        <h2 id="plan-inputs" className="mb-1 font-serif text-2xl font-semibold text-teal">Your numbers</h2>
        <p className="mb-4 text-sm text-muted">
          {saved ? "The saved plan for this season. Change any number to see the effect." : "Not saved yet: these are ZMMC's defaults."}
        </p>
        {canSave ? (
          <ActionForm action={action} submitLabel="Save plan" className="space-y-4">
            <input type="hidden" name="seasonId" value={seasonId} />
            {fields}
          </ActionForm>
        ) : (
          <div className="space-y-4">
            {fields}
            <p className="text-sm text-muted">You can try numbers here. Only the farm owner or ZMMC can save the plan.</p>
          </div>
        )}
      </section>

      {problem || !plan ? (
        <p role="alert" className="rounded-md border border-red-800/40 bg-red-50 px-3 py-2 text-red-900">{problem}</p>
      ) : (
        <>
          <section aria-labelledby="plan-result">
            <h2 id="plan-result" className="font-serif text-2xl font-semibold text-teal">The plan</h2>
            <dl className={`${cardClass} mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`} data-testid="plan-summary">
              <Item label="Deliveries needed" value={`${plan.deliveriesNeeded} of ${formatCount(input.chicksPerDelivery)}`} />
              <Item label="Slaughter weeks" value={`${plan.slaughterWeeks} (one batch a week)`} />
              <Item label="Birds per week" value={`About ${formatCount(plan.birdsPerBatch[0])}`} />
              <Item label="Expected birds" value={formatCount(plan.projectedBirds)} />
              <Item label="First slaughter" value={wc(plan.firstSlaughterWeek)} />
              <Item label="Last slaughter" value={wc(plan.lastSlaughterWeek)} />
              <Item label="Last delivery" value={plan.lastDelivery ? formatDate(plan.lastDelivery) : "-"} />
              <Item label="Chicks to order" value={formatCount(plan.deliveriesNeeded * input.chicksPerDelivery)} />
            </dl>
            {plan.capped ? (
              <p className="mt-3 text-red-900">That target needs more than a year of deliveries. Showing the first 52.</p>
            ) : null}
            {plan.window ? (
              plan.window.fits ? (
                <p role="status" className="mt-3 rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
                  <strong>Fits.</strong> The last slaughter is {wc(plan.lastSlaughterWeek)}, by your finish week ({wc(plan.window.finishByWeek)}).
                </p>
              ) : (
                <div role="status" className="mt-3 space-y-1 rounded-md border border-gold-700/50 bg-cream-50 px-3 py-2">
                  <p>
                    <strong>Does not fit.</strong> Finishing by {wc(plan.window.finishByWeek)} leaves room for {plan.window.maxDeliveries} deliveries
                    {plan.window.lastDeliveryBy ? ` (the last on ${formatDate(plan.window.lastDeliveryBy)})` : ""}, about{" "}
                    {formatCount(plan.window.birdsInWindow)} birds.
                  </p>
                  {plan.window.maxDeliveries > 0 ? (
                    <p>
                      To reach {formatCount(input.targetBirds)} in that time:
                      {plan.window.chicksPerDeliveryNeeded ? ` order ${formatCount(plan.window.chicksPerDeliveryNeeded)} chicks per delivery` : ""}
                      {plan.window.mortalityNeededBps !== null ? `, or keep mortality to ${pct(plan.window.mortalityNeededBps)}` : ""}.
                    </p>
                  ) : null}
                </div>
              )
            ) : null}
          </section>

          <section aria-labelledby="scenarios">
            <h2 id="scenarios" className="font-serif text-2xl font-semibold text-teal">At other mortality rates</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-teal/20 text-muted">
                    <th className="py-2 pr-3 font-medium">Mortality</th>
                    <th className="py-2 pr-3 font-medium">Birds a delivery</th>
                    <th className="py-2 pr-3 font-medium">Deliveries</th>
                    <th className="py-2 pr-3 font-medium">Weeks</th>
                    <th className="py-2 pr-3 font-medium">Last slaughter</th>
                    {plan.window ? <th className="py-2 font-medium">Fits</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {scenarios.map((s) => (
                    <tr key={s.mortalityBps} className={`border-b border-teal/10 ${s.isAim ? "bg-cream-50 font-semibold" : ""}`}>
                      <td className="py-2 pr-3">{pct(s.mortalityBps)}{s.isAim ? " (your aim)" : ""}</td>
                      <td className="py-2 pr-3">{formatCount(s.plan.birdsPerDelivery)}</td>
                      <td className="py-2 pr-3">{s.plan.deliveriesNeeded}</td>
                      <td className="py-2 pr-3">{s.plan.slaughterWeeks}</td>
                      <td className="py-2 pr-3">{wc(s.plan.lastSlaughterWeek)}</td>
                      {plan.window ? <td className="py-2">{s.plan.window?.fits ? "Yes" : "No"}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="progress">
            <h2 id="progress" className="font-serif text-2xl font-semibold text-teal">So far</h2>
            <dl className={`${cardClass} mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`}>
              <Item label="Deliveries recorded" value={`${recorded} of ${plan.deliveriesNeeded}`} />
              <Item label="Chicks delivered" value={formatCount(chicksIn)} />
              <Item
                label="Mortality so far"
                value={chicksIn ? `${((deaths / chicksIn) * 100).toFixed(1)}% (aim ${pct(input.mortalityBps)})` : "-"}
              />
              <Item label="On course for" value={`${formatCount(onCourse)} birds`} />
            </dl>
            <p className="mt-2 text-sm text-muted">
              On course for: birds alive now from recorded deliveries, plus the deliveries still to come at your mortality aim.
            </p>
          </section>

          <section aria-labelledby="schedule">
            <h2 id="schedule" className="font-serif text-2xl font-semibold text-teal">Schedule</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-teal/20 text-muted">
                    <th className="py-2 pr-3 font-medium">Brood</th>
                    <th className="py-2 pr-3 font-medium">Delivery</th>
                    <th className="py-2 pr-3 font-medium">Slaughter</th>
                    <th className="py-2 font-medium">Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.deliveries.map((d, i) => {
                    const a = actual[i];
                    return (
                      <tr key={d.number} className="border-b border-teal/10 align-top">
                        <td className="py-2 pr-3">{String(d.number).padStart(2, "0")}</td>
                        <td className="py-2 pr-3">{formatDate(d.date)}</td>
                        <td className="py-2 pr-3">{d.slaughterWeeks.map((w) => wc(w)).join(", ")}</td>
                        <td className="py-2">
                          {a ? `${formatDate(a.arrivalDate)}, ${formatCount(a.chicks)} chicks, ${formatCount(a.deaths)} deaths` : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  );
}

function NumberField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <div>
      <label htmlFor={props.id} className={labelClass}>{props.label}</label>
      <input
        id={props.id}
        name={props.id}
        type="number"
        inputMode="decimal"
        required
        value={props.value}
        onChange={props.onChange}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        className={inputClass}
      />
    </div>
  );
}

function WeeksSelect(props: { id: string; label: string; value: string; onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void }) {
  return (
    <div>
      <label htmlFor={props.id} className={labelClass}>{props.label}</label>
      <select id={props.id} name={props.id} value={props.value} onChange={props.onChange} className={inputClass}>
        {GROW_OUT_WEEK_OPTIONS.map((w) => (
          <option key={w} value={w}>{w} weeks</option>
        ))}
      </select>
    </div>
  );
}
