import type { Metadata } from "next";
import { ActionForm, Field, TextAreaField } from "@/components/forms";
import { cardClass, inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { RULES, dateLong, timeRange } from "@/lib/discovery";
import { todayInLondon } from "@/lib/dates";
import { dayTiles } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";
import { addDayAction, updateDayAction } from "../actions";
import { DiscoveryTabs, PageHead } from "../parts";

export const metadata: Metadata = { title: "Discovery Day dates" };

export default async function DaysPage() {
  await requireZmmcUser();
  const tiles = await dayTiles(getDb());
  const today = todayInLondon();
  return (
    <div className="space-y-6">
      <PageHead
        title="Dates"
        intro={`Each Saturday's places, venue and arrival details, as they appear on the booking page and in emails. Bookings close ${RULES.cutoffDays} days before each date.`}
      />
      <DiscoveryTabs current="/admin/discovery/days" />
      <ul className="space-y-3">
        {tiles.map((t) => (
          <li key={t.id} className={cardClass}>
            <details>
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
                <span className="font-serif text-xl font-semibold text-teal">{dateLong(t.dayDate)}</span>
                <span className="text-sm text-muted">
                  {t.isOpen ? "Open" : "Closed"}, {t.taken} of {t.capacity} places taken, {timeRange(t.startTime, t.endTime)}
                  {t.dayDate < today ? ", past" : ""}
                </span>
              </summary>
              <ActionForm action={updateDayAction} submitLabel="Save date" submitClassName={secondaryButtonClass} className="mt-4 space-y-4">
                <input type="hidden" name="dayId" value={t.id} />
                <div className="grid gap-4 sm:grid-cols-4">
                  <Field label="Farms" name="capacity" id={`capacity-${t.id}`} type="number" min={0} max={200} defaultValue={t.capacity} inputMode="numeric" />
                  <div>
                    <label htmlFor={`isOpen-${t.id}`} className={labelClass}>
                      Bookings
                    </label>
                    <select id={`isOpen-${t.id}`} name="isOpen" defaultValue={t.isOpen ? "open" : "closed"} className={inputClass}>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>
                  <Field label="Starts" name="startTime" id={`start-${t.id}`} type="time" defaultValue={t.startTime.slice(0, 5)} />
                  <Field label="Ends" name="endTime" id={`end-${t.id}`} type="time" defaultValue={t.endTime.slice(0, 5)} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Venue" name="venue" id={`venue-${t.id}`} defaultValue={t.venue} maxLength={120} />
                  <Field label="what3words" name="what3words" id={`w3w-${t.id}`} defaultValue={t.what3words} maxLength={80} />
                </div>
                <TextAreaField
                  label="Parking and arrival notes"
                  name="directions"
                  id={`directions-${t.id}`}
                  defaultValue={t.directions}
                  rows={2}
                  maxLength={1000}
                  hint="Shown in confirmation and reminder emails. Optional."
                />
                <p className="text-sm text-muted">
                  Closing stops new bookings, waiting list joins and offers. Places already booked stay booked. Raising the number of farms, or reopening,
                  offers any free places to the waiting list straight away.
                </p>
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
      <section className={`${cardClass} space-y-3`} aria-labelledby="add">
        <h2 id="add" className="font-serif text-2xl font-semibold text-teal">
          Add a date
        </h2>
        <ActionForm action={addDayAction} submitLabel="Add date" submitClassName={secondaryButtonClass}>
          <Field label="Date" name="dayDate" type="date" min={today} hint="Starts with 15 places, 10:00 to 15:00 at Hampton Estate. Change them above once added." />
        </ActionForm>
      </section>
    </div>
  );
}
