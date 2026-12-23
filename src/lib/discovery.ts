/**
 * Discovery Days: settings, answer lists and time rules shared by the booking site, emails
 * and admin. Safe for the browser (no server imports).
 * Spec: handoff/discovery-days/docs/SPEC.md.
 */
import { addDays, daysBetween, todayInLondon } from "./dates";

export const DISCOVERY = {
  defaultCapacity: 15,
  season: "2028",
  from: "ZMMC Discovery Days <discoverydays@thezeromilesmeatcompany.co.uk>",
  replyTo: "info@thezeromilesmeatcompany.co.uk",
  contact: "info@thezeromilesmeatcompany.co.uk",
  /** Told about every confirmed place (Harry, 16/12/2026). */
  bookingAlerts: "info@thezeromilesmeatcompany.co.uk",
  /** For farmers who are curious but not ready to book. */
  visits: "harry@thezeromilesmeatcompany.co.uk",
  webinarUrl: "https://thezeromilesmeatcompany.co.uk/regenerative-farming/",
  /** The main website. Links that leave the booking site go here, never to the zmmc.co.uk app. */
  websiteUrl: "https://thezeromilesmeatcompany.co.uk/",
  privacyUrl: "https://thezeromilesmeatcompany.co.uk/privacy.html",
  /** The same download link as the website's prospectus email (Resend template zmmc-prospectus-1-download). */
  prospectusUrl: "https://drive.google.com/uc?export=download&id=1e81FYGSswzp9MgOP-No9BzQmFkZnVSsK",
  ndaDiscloser: { name: "Harry Hatfield", email: "harry@thezeromilesmeatcompany.co.uk" },
  ndaCsvFileName: "The Zero Miles Meat Company Non-Disclosure Agreement.csv",
  biosecurity:
    "Please wear suitable footwear, such as wellies or rubber boots, that can be foot dipped on arrival. This is especially important if you are coming from a livestock or poultry farm.",
  workingFarm: "This is a working farm. Children must be supervised at all times, and please leave dogs at home.",
} as const;

/** Booking rules (Harry, 16/12/2026: cut-off, shorter hold and reminders all wanted now). */
export const RULES = {
  /** A place offered from the waiting list is held this long. */
  offerHours: 48,
  /** Inside the last week before the day, the hold is shorter. */
  shortOfferHours: 12,
  shortHoldWithinDays: 7,
  /**
   * Bookings close at the end of the day 3 days before (the Wednesday before a Saturday, Harry
   * 16/12/2026): no new bookings, waiting list joins, moves to the day or offers after that,
   * and anyone still waiting for the day comes off its list.
   */
  cutoffDays: 3,
  /** Reminder emails, days before the day. */
  reminderDays: [14, 7, 1] as readonly number[],
} as const;

export const ATTENDING = ["1", "2", "3", "4"] as const;
export const LAND = ["Under 10 acres", "10 to 50", "50 to 200", "Over 200"] as const;
export const ENTERPRISE = ["Arable", "Beef", "Sheep", "Dairy", "Pigs", "Poultry", "Mixed", "Not farming yet"] as const;
export const SALES_ROUTES = ["Farm shop", "Butcher", "Box scheme", "Restaurants", "Markets", "Online", "None yet"] as const;
export const SITE = ["Hardstanding", "Mains water", "Mains power", "Not sure"] as const;
export const FUNDING = ["Equipment finance", "Own capital", "A mix of finance and capital", "Not sure yet"] as const;
export const HEARD_VIA = ["Farmers Weekly", "Farmers Weekly webinar", "Google", "Social media", "Word of mouth", "Show or event", "Other"] as const;

export const CHECKS = [
  { key: "readProspectus", q: "Have you read our Franchise Prospectus?", hintOn: "no", hint: "No problem. We'll email it to you." },
  { key: "watchedWebinar", q: "Have you watched our Farmers Weekly webinar?", hintOn: "no", hint: "No problem. We'll email you the link." },
  {
    key: "ndaWilling",
    q: "Happy to sign an NDA before the day, so we can show you the franchise figures?",
    hintOn: "yes",
    hint: "Great. We'll send you the NDA to sign before the day.",
  },
] as const;

export type DiscoveryStatus = "confirmed" | "waitlist" | "offered" | "cancelled";

export const STATUS_LABELS: Record<DiscoveryStatus, string> = {
  confirmed: "Confirmed",
  waitlist: "Waiting list",
  offered: "Offer pending",
  cancelled: "Cancelled",
};

const tz = "Europe/London";

/** "Saturday, 24 April 2027" */
export function dateLong(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T12:00:00Z`))
    .replace(/^(\w+) /, "$1, ");
}

/** "24 Apr" */
export function dateShort(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
}

/** "24 Apr, 8 May or 22 May" */
export function dateList(isos: string[]): string {
  if (isos.length === 1) return dateLong(isos[0]);
  const s = isos.map(dateShort);
  return `${s.slice(0, -1).join(", ")} or ${s[s.length - 1]}`;
}

/** "10:00 to 15:00" from Postgres times ("10:00:00"). */
export function timeRange(start: string, end: string): string {
  return `${start.slice(0, 5)} to ${end.slice(0, 5)}`;
}

/** "Monday 18 Jan 2027, 14:30" in London time. */
export function formatDeadline(at: Date): string {
  const d = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(at);
  const t = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(at);
  return `${d}, ${t}`;
}

/** The instant of a London wall clock time on a date. */
export function londonInstant(iso: string, hhmm = "00:00"): Date {
  const guess = new Date(`${iso}T${hhmm.slice(0, 5)}:00Z`);
  // London is UTC or UTC+1: find the offset at that moment and correct for it.
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(guess);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const hours = Number(name.replace("GMT", "") || "0");
  return new Date(guess.getTime() - hours * 3_600_000);
}

type DayTimes = { dayDate: string; startTime: string; isOpen: boolean };

/** Bookings, waiting list joins, moves to the day and offers stop at the end of the day 3 days before. */
export function bookingCutoff(dayDate: string): Date {
  return londonInstant(addDays(dayDate, -RULES.cutoffDays + 1));
}

/** The closing rule in words, for the booking page and admin. */
export const CUTOFF_TEXT = "Bookings for each Saturday close at the end of the Wednesday before.";

/** Whether a day takes new bookings, waiting list joins, moves and offers. */
export function isBookable(day: DayTimes, now: Date): boolean {
  return day.isOpen && now.getTime() < bookingCutoff(day.dayDate).getTime();
}

/** How long a new offer is held: 48 hours, or 12 inside the final week. */
export function offerHoldHours(day: DayTimes, now: Date): number {
  const start = londonInstant(day.dayDate, day.startTime);
  const within = start.getTime() - now.getTime() <= RULES.shortHoldWithinDays * 86_400_000;
  return within ? RULES.shortOfferHours : RULES.offerHours;
}

/** Whether a day is still to come (today counts). */
export function isUpcoming(dayDate: string, now: Date): boolean {
  return daysBetween(todayInLondon(now), dayDate) >= 0;
}

/** Days from today (London) to the day. */
export function daysUntil(dayDate: string, now: Date): number {
  return daysBetween(todayInLondon(now), dayDate);
}

/**
 * Reminders already due for a day, marked as done when a place is confirmed, so a farmer who
 * books 5 days ahead gets only the 1 day reminder.
 */
export function remindersAlreadyDue(dayDate: string, now: Date): number[] {
  const left = daysUntil(dayDate, now);
  return RULES.reminderDays.filter((n) => left <= n);
}

/** The reminder to send now, if one is due and not sent: the nearest threshold reached. */
export function reminderDue(dayDate: string, sent: number[], now: Date): number | null {
  const left = daysUntil(dayDate, now);
  if (left < 0) return null;
  const due = RULES.reminderDays.filter((n) => left <= n && !sent.includes(n));
  return due.length ? Math.min(...due) : null;
}

/** "Jane" from "Jane Smith". */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** "1 person" / "2 people" */
export function attendingLabel(n: number): string {
  return n === 1 ? "1 person" : `${n} people`;
}
