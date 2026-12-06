"use client";

import { useState } from "react";
import { ActionForm, type FormState } from "@/components/forms";
import { hintClass, inputClass, labelClass } from "@/components/ui";
import { splitEvenly } from "@/lib/flock";

/** Split a brood into batches. Batch sizes start as an even share of the birds alive. */
export function SplitForm({
  action,
  broodId,
  available,
  defaultSplitDate,
  defaultBatches,
  maxBatches,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  broodId: string;
  available: number;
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
        <select
          id="count"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
          className={inputClass}
        >
          {Array.from({ length: maxBatches }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <p className={hintClass}>{available} birds alive to split.</p>
      </div>

      {/* Re-mount the rows when the count changes, so the even shares refill. */}
      <div key={count} className="space-y-4">
        {shares.map((share, i) => {
          const letter = String.fromCharCode(65 + i);
          return (
            <fieldset key={letter} className="space-y-3 rounded-md border border-teal/15 p-3">
              <legend className="px-1 text-base font-semibold text-ink">Batch {letter}</legend>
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
                <label htmlFor={`target_${i}`} className={labelClass}>
                  Target slaughter date (optional)
                </label>
                <input id={`target_${i}`} name={`target_${i}`} type="date" className={inputClass} />
              </div>
            </fieldset>
          );
        })}
      </div>
    </ActionForm>
  );
}
