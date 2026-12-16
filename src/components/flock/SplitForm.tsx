"use client";

import { useState } from "react";
import { ActionForm, type FormState } from "@/components/forms";
import { hintClass, inputClass, labelClass } from "@/components/ui";
import { GROW_OUT_WEEK_OPTIONS, defaultGrowOutWeeks, slaughterDate, splitEvenly, targetSlaughterWeekFor } from "@/lib/flock";
import { formatDateWithDay } from "@/lib/format";

const ORDINALS = ["First", "Second", "Third", "Fourth"];

/**
 * Split a brood into batches. Batch sizes start as an even share of the birds alive,
 * slaughter ages as 9 and 10 weeks. The slaughter date for each age is shown as you choose.
 */
export function SplitForm({
  action,
  broodId,
  available,
  arrivalDate,
  slaughterWeekday,
  defaultSplitDate,
  defaultBatches,
  maxBatches,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  broodId: string;
  available: number;
  arrivalDate: string;
  slaughterWeekday: number;
  defaultSplitDate: string;
  defaultBatches: number;
  maxBatches: number;
}) {
  const [count, setCount] = useState(defaultBatches);
  const shares = splitEvenly(available, count);

  return (
    <ActionForm action={action} submitLabel="Split into batches" pendingLabel="Splitting">
      <input type="hidden" name="broodId" value={broodId} />
      <input type="hidden" name="batchCount" value={count} />
      <div>
        <label htmlFor="splitDate" className={labelClass}>
          Date the birds went out to pasture
        </label>
        <input id="splitDate" name="splitDate" type="date" defaultValue={defaultSplitDate} required className={inputClass} />
      </div>
      <div>
        <label htmlFor="count" className={labelClass}>
          Number of batches
        </label>
        <select id="count" value={count} onChange={(e) => setCount(Number(e.target.value))} className={inputClass}>
          {Array.from({ length: maxBatches }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <p className={hintClass}>{available} birds alive to split. Batch numbers are given in slaughter order when you save.</p>
      </div>

      {/* Re-mount the rows when the count changes, so the defaults refill. */}
      <div key={count} className="space-y-4">
        {shares.map((share, i) => (
          <fieldset key={i} className="space-y-3 rounded-md border border-teal/15 p-3">
            <legend className="px-1 text-base font-semibold text-ink">{ORDINALS[i]} batch</legend>
            <div>
              <label htmlFor={`chicks_${i}`} className={labelClass}>
                Birds
              </label>
              <input
                id={`chicks_${i}`}
                name={`chicks_${i}`}
                type="number"
                inputMode="numeric"
                min={1}
                defaultValue={share}
                required
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor={`weeks_${i}`} className={labelClass}>
                Slaughter age
              </label>
              <select id={`weeks_${i}`} name={`weeks_${i}`} defaultValue={defaultGrowOutWeeks(i)} className={inputClass}>
                {GROW_OUT_WEEK_OPTIONS.map((w) => (
                  <option key={w} value={w}>
                    {w} weeks, {formatDateWithDay(slaughterDate(targetSlaughterWeekFor(arrivalDate, w), slaughterWeekday))}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
        ))}
      </div>
    </ActionForm>
  );
}
