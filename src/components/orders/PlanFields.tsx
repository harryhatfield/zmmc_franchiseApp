import { Field } from "@/components/forms";
import { labelClass } from "@/components/ui";
import { FREQUENCIES, FREQUENCY_LABELS, type Frequency } from "@/lib/standing-orders";

const HINTS: Record<Frequency, string> = {
  weekly: "The same order every week.",
  fortnightly: "Every other week, from the first week.",
  once: "A single order for one week.",
};

/** How often, and from when: for a customer's planned order. */
export function PlanFields({
  frequency = "weekly",
  startDate,
  endDate,
  idPrefix = "plan",
}: {
  frequency?: Frequency;
  startDate?: string;
  endDate?: string | null;
  idPrefix?: string;
}) {
  return (
    <>
      <fieldset>
        <legend className={labelClass}>How often</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {FREQUENCIES.map((f) => (
            <label key={f} className="flex min-h-14 cursor-pointer items-start gap-3 rounded-md border border-teal/20 bg-white p-3 has-[:checked]:border-teal has-[:checked]:bg-teal/5">
              <input type="radio" name="frequency" value={f} defaultChecked={f === frequency} className="mt-1 size-5 accent-teal" />
              <span>
                <span className="block font-semibold">{FREQUENCY_LABELS[f]}</span>
                <span className="block text-sm text-muted">{HINTS[f]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${idPrefix}-start`}
          label="First week (or the week, for a one-off)"
          name="startDate"
          type="date"
          defaultValue={startDate ?? ""}
          hint="Any day in the week: the order goes on that week's packaging day."
          required
        />
        <Field
          id={`${idPrefix}-end`}
          label="Last week (optional)"
          name="endDate"
          type="date"
          defaultValue={endDate ?? ""}
          hint="Leave blank to keep going. Not used for a one-off."
        />
      </div>
    </>
  );
}
