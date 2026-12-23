/** The Discovery Day booking form: one Zod schema for the browser and the server. */
import { z } from "zod";
import { ATTENDING, ENTERPRISE, FUNDING, HEARD_VIA, LAND, SALES_ROUTES, SITE } from "./discovery";

const text = (max: number) => z.string().trim().max(max);
const yesNo = z.enum(["yes", "no"], { error: "Please answer each question under Before you come." });
const many = <T extends readonly [string, ...string[]]>(opts: T, message: string) =>
  z
    .array(z.enum(opts))
    .min(1, message)
    .max(opts.length)
    .transform((a) => [...new Set(a)]);

export const bookingRequest = z.object({
  dayIds: z.array(z.uuid()).min(1, "Please choose a Saturday first.").max(10),
  fullName: text(120).min(1, "Please add your name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email({ error: "Please check your email address." })),
  phone: text(40).refine((v) => v.replace(/\D/g, "").length >= 10, "Please add a phone number."),
  farmName: text(120).default(""),
  location: text(120).min(1, "Please add your farm location and postcode."),
  postcode: text(10)
    .min(1, "Please add your farm location and postcode.")
    .transform((v) => v.toUpperCase()),
  attending: z.enum(ATTENDING, { error: "Please tell us how many people are coming." }),
  land: z.enum(LAND, { error: "Please pick how much land you could use." }),
  enterprise: many(ENTERPRISE, "Please tap what you farm now."),
  salesRoutes: many(SALES_ROUTES, "Please tap where you sell now, or None yet."),
  site: many(SITE, "Please tap what's on site, or Not sure."),
  funding: z.enum(FUNDING, { error: "Please tell us how you would fund a container." }),
  heardVia: z.enum(HEARD_VIA, { error: "Please tell us how you heard about us." }),
  readProspectus: yesNo,
  watchedWebinar: yesNo,
  ndaWilling: yesNo,
  needs: text(500).default(""),
  consent: z.literal(true, { error: "Please tick the consent box so we can manage your booking." }),
  marketingOptIn: z.boolean().default(false),
  /** Honeypot: people never see it. */
  website: z.string().max(500).default(""),
  formToken: z.string().max(200),
  turnstileToken: z.string().max(4096).optional(),
});

export type BookingRequest = z.input<typeof bookingRequest>;

/** What the booking API answers. */
export type BookingResponse =
  | { ok: true; outcome: "confirmed" | "waitlist"; email: string; dayDates: string[] }
  | { ok: true; outcome: "ignored" }
  | { ok: false; error: string };

export const manageRequest = z.discriminatedUnion("action", [
  z.object({ token: z.string().max(100), action: z.literal("accept") }),
  z.object({ token: z.string().max(100), action: z.literal("decline") }),
  z.object({ token: z.string().max(100), action: z.literal("cancel") }),
  z.object({ token: z.string().max(100), action: z.literal("move"), dayId: z.uuid() }),
]);

export type ManageRequest = z.input<typeof manageRequest>;
export type ManageResponse = { ok: true; message: string } | { ok: false; error: string };
