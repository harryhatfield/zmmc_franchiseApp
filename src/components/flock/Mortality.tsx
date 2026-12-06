import { ActionForm, Field, SelectField } from "@/components/forms";
import { cardClass, inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import { MORTALITY_CAUSE_LABELS, isOverMortalityThreshold } from "@/lib/mortality";
import { formatCount, formatDate, formatDateWithDay, formatPercent } from "@/lib/format";
import type { MortalityRow } from "@/server/data/mortality";
import { correctMortalityAction, recordMortalityAction } from "@/app/(farm)/actions";

const CAUSES = Object.entries(MORTALITY_CAUSE_LABELS).map(([value, label]) => ({ value, label }));

/** Quick daily entry: date (today), number, cause. Big targets for a phone in the field. */
export function MortalityForm({
  broodId,
  batchId,
  today,
  minDate,
  maxDate,
  heading,
}: {
  broodId: string;
  batchId: string | null;
  today: string;
  minDate: string;
  maxDate: string;
  heading: string;
}) {
  return (
    <section aria-labelledby="record-deaths" className={`${cardClass} border-teal/30`}>
      <h2 id="record-deaths" className="mb-4 font-serif text-2xl font-semibold text-teal">
        {heading}
      </h2>
      <ActionForm action={recordMortalityAction} submitLabel="Save deaths" className="space-y-4">
        <input type="hidden" name="broodId" value={broodId} />
        {batchId ? <input type="hidden" name="batchId" value={batchId} /> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" name="date" type="date" defaultValue={today} min={minDate} max={maxDate} required />
          <Field label="Number of birds" name="count" type="number" inputMode="numeric" min={0} required />
        </div>
        <SelectField label="Cause" name="cause" options={CAUSES} defaultValue="unknown" />
        <div>
          <label htmlFor="mortality-notes" className={labelClass}>
            Notes (optional)
          </label>
          <input id="mortality-notes" name="notes" className={inputClass} maxLength={500} />
        </div>
      </ActionForm>
    </section>
  );
}

/** Mortality so far, with a warning when the network threshold is reached. */
export function MortalitySummary({
  deaths,
  of,
  alertBps,
  rows,
}: {
  deaths: number;
  of: number;
  alertBps: number;
  rows: { label: string; value: string }[];
}) {
  const over = isOverMortalityThreshold(deaths, of, alertBps);
  return (
    <div className="space-y-3">
      {over ? (
        <p role="alert" className="rounded-md border border-red-800/40 bg-red-50 px-3 py-2 text-base font-semibold text-red-900">
          Mortality is {formatPercent(deaths, of)}, at or above the {alertBps / 100}% alert level. Contact ZMMC if you
          need advice.
        </p>
      ) : null}
      <dl className={`${cardClass} grid grid-cols-2 gap-3 text-sm sm:grid-cols-3`}>
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-muted">{r.label}</dt>
            <dd className="font-medium text-ink">{r.value}</dd>
          </div>
        ))}
        <div>
          <dt className="text-muted">Mortality</dt>
          <dd className={`font-semibold ${over ? "text-red-900" : "text-ink"}`}>
            {formatCount(deaths)} ({formatPercent(deaths, of)})
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** Entries, newest first. Each can be corrected (a new version with a reason, never an edit). */
export function MortalityEntries({
  entries,
  canCorrect,
  minDate,
  maxDate,
  title = "Deaths recorded",
}: {
  entries: MortalityRow[];
  canCorrect: boolean;
  minDate: string;
  maxDate: string;
  title?: string;
}) {
  return (
    <section aria-labelledby="mortality-entries">
      <h2 id="mortality-entries" className="font-serif text-2xl font-semibold text-teal">
        {title}
      </h2>
      {entries.length === 0 ? (
        <p className="mt-2 text-muted">None recorded.</p>
      ) : (
        <ul className="mt-3 divide-y divide-teal/10 rounded-lg border border-teal/15">
          {entries.map((e) => (
            <li key={e.id} className="p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-ink">{formatDateWithDay(e.date)}</span>
                <span className="text-base">
                  <strong>{formatCount(e.count)}</strong> {MORTALITY_CAUSE_LABELS[e.cause].toLowerCase()}
                </span>
              </div>
              {e.notes ? <p className="mt-1 text-sm text-muted">{e.notes}</p> : null}
              {e.supersedesId ? (
                <p className="mt-1 text-sm text-muted">
                  Corrected {e.correctedAt ? formatDate(e.correctedAt) : ""}: {e.correctionReason}
                </p>
              ) : null}
              {canCorrect ? (
                <details className="mt-2">
                  <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-teal">Correct this entry</summary>
                  <div className="mt-2">
                    <ActionForm action={correctMortalityAction} submitLabel="Save correction" submitClassName={secondaryButtonClass}>
                      <input type="hidden" name="entryId" value={e.id} />
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Date" name="date" id={`date-${e.id}`} type="date" defaultValue={e.date} min={minDate} max={maxDate} required />
                        <Field label="Number of birds" name="count" id={`count-${e.id}`} type="number" inputMode="numeric" min={0} defaultValue={e.count} required />
                      </div>
                      <div>
                        <label htmlFor={`cause-${e.id}`} className={labelClass}>
                          Cause
                        </label>
                        <select id={`cause-${e.id}`} name="cause" defaultValue={e.cause} className={inputClass}>
                          {CAUSES.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Field label="Notes (optional)" name="notes" id={`notes-${e.id}`} defaultValue={e.notes ?? ""} maxLength={500} />
                      <Field label="Reason for the correction" name="reason" id={`reason-${e.id}`} required maxLength={500} />
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
