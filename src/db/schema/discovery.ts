import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Discovery Days: farmers book a Saturday at Hampton Estate (book.thezeromilesmeatcompany.co.uk).
 * Spec: handoff/discovery-days/docs/SPEC.md. Not farm data: no farm_id.
 */

export const discoveryBookingStatusEnum = pgEnum("discovery_booking_status", ["confirmed", "waitlist", "offered", "cancelled"]);

/** One row per Discovery Day. Locked with SELECT ... FOR UPDATE by every write that changes places. */
export const discoveryDays = pgTable(
  "discovery_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dayDate: date("day_date").notNull().unique(),
    startTime: time("start_time").notNull().default("10:00"),
    endTime: time("end_time").notNull().default("15:00"),
    venue: text("venue").notNull().default("Hampton Estate, Surrey"),
    what3words: text("what3words").notNull().default("///tasteful.measures.asterisk"),
    directions: text("directions").notNull().default(""),
    capacity: integer("capacity").notNull().default(15),
    /** Closed by ZMMC: no new bookings, waiting list joins or offers. */
    isOpen: boolean("is_open").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [check("discovery_days_capacity", sql`${t.capacity} between 0 and 200`)],
);

export const discoveryBookings = pgTable(
  "discovery_bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Short reference shown in emails. Never used in links. */
    ref: text("ref").notNull().unique(),
    /** Private manage link token, 32 random bytes, base64url. */
    manageToken: text("manage_token").notNull().unique(),
    status: discoveryBookingStatusEnum("status").notNull(),
    /** The confirmed or offered day, or the first waiting day. */
    dayId: uuid("day_id")
      .notNull()
      .references(() => discoveryDays.id),
    offerExpiresAt: timestamp("offer_expires_at", { withTimezone: true }),

    fullName: text("full_name").notNull(),
    /** Lower case. */
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    farmName: text("farm_name").notNull().default(""),
    location: text("location").notNull(),
    /** Upper case. */
    postcode: text("postcode").notNull(),
    attending: smallint("attending").notNull(),

    land: text("land").notNull(),
    enterprise: text("enterprise").array().notNull(),
    salesRoutes: text("sales_routes").array().notNull(),
    site: text("site").array().notNull(),

    funding: text("funding").notNull(),
    heardVia: text("heard_via").notNull(),
    readProspectus: boolean("read_prospectus").notNull(),
    watchedWebinar: boolean("watched_webinar").notNull(),
    ndaWilling: boolean("nda_willing").notNull(),
    ndaSentAt: timestamp("nda_sent_at", { withTimezone: true }),
    needs: text("needs").notNull().default(""),
    consent: boolean("consent").notNull(),
    marketingOptIn: boolean("marketing_opt_in").notNull().default(false),

    lastWaitlistEmailAt: timestamp("last_waitlist_email_at", { withTimezone: true }),
    /** Reminders already sent (or skipped) for the current day, as days before: 14, 7, 1. */
    reminderDaysSent: smallint("reminder_days_sent").array().notNull().default(sql`'{}'::smallint[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("discovery_bookings_offer_expiry", sql`(${t.status} = 'offered') = (${t.offerExpiresAt} is not null)`),
    check("discovery_bookings_attending", sql`${t.attending} between 1 and 4`),
    check("discovery_bookings_consent", sql`${t.consent}`),
    // One active booking per email: a farmer never holds two places or two waiting entries.
    uniqueIndex("discovery_bookings_one_active_per_email").on(t.email).where(sql`${t.status} <> 'cancelled'`),
    index("discovery_bookings_day_status").on(t.dayId, t.status),
    index("discovery_bookings_offer_expiry_idx").on(t.offerExpiresAt).where(sql`${t.status} = 'offered'`),
  ],
);

/**
 * The days each waiting farmer is waiting for, in order of joined_at. Kept (inactive) while the
 * farmer holds an offer, so they return to their other days in their original place if they
 * decline or the offer expires. Deleted on accept, move or cancel.
 */
export const discoveryWaitlistDates = pgTable(
  "discovery_waitlist_dates",
  {
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => discoveryBookings.id, { onDelete: "cascade" }),
    dayId: uuid("day_id")
      .notNull()
      .references(() => discoveryDays.id),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.dayId] }), index("discovery_waitlist_day_order").on(t.dayId, t.joinedAt)],
);

/** Every status change, admin action and email sent. */
export const discoveryBookingEvents = pgTable(
  "discovery_booking_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => discoveryBookings.id, { onDelete: "cascade" }),
    /** "farmer", "system" or "admin:<user id>". */
    actor: text("actor").notNull(),
    kind: text("kind").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("discovery_booking_events_booking").on(t.bookingId, t.createdAt)],
);

/** Settings for the booking site. One row. */
export const discoverySettings = pgTable("discovery_settings", {
  id: boolean("id").primaryKey().default(true),
  /** The Franchise Prospectus PDF in object storage, attached to the prospectus email. */
  prospectusKey: text("prospectus_key"),
  prospectusSizeBytes: integer("prospectus_size_bytes"),
  prospectusUploadedAt: timestamp("prospectus_uploaded_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by").references(() => users.id),
});
