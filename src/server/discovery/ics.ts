import { londonInstant } from "@/lib/discovery";

type IcsBooking = { id: string; ref: string };
type IcsDay = { dayDate: string; startTime: string; endTime: string; venue: string; what3words: string };

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Escape text for an iCalendar value. */
function text(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Calendar invite for a Discovery Day, with times in UTC. */
export function calendarInvite(b: IcsBooking, day: IcsDay, now = new Date()): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ZMMC//Discovery Day//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${b.id}@thezeromilesmeatcompany.co.uk`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(londonInstant(day.dayDate, day.startTime))}`,
    `DTEND:${stamp(londonInstant(day.dayDate, day.endTime))}`,
    "SUMMARY:ZMMC Discovery Day",
    `LOCATION:${text(day.venue)}`,
    `DESCRIPTION:${text(`Booking ref ${b.ref}. what3words ${day.what3words}. Wear footwear suitable for foot dipping.`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
