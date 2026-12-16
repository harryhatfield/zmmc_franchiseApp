CREATE TYPE "public"."discovery_booking_status" AS ENUM('confirmed', 'waitlist', 'offered', 'cancelled');--> statement-breakpoint
CREATE TABLE "discovery_booking_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"kind" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discovery_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ref" text NOT NULL,
	"manage_token" text NOT NULL,
	"status" "discovery_booking_status" NOT NULL,
	"day_id" uuid NOT NULL,
	"offer_expires_at" timestamp with time zone,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"farm_name" text DEFAULT '' NOT NULL,
	"location" text NOT NULL,
	"postcode" text NOT NULL,
	"attending" smallint NOT NULL,
	"land" text NOT NULL,
	"enterprise" text[] NOT NULL,
	"sales_routes" text[] NOT NULL,
	"site" text[] NOT NULL,
	"funding" text NOT NULL,
	"heard_via" text NOT NULL,
	"read_prospectus" boolean NOT NULL,
	"watched_webinar" boolean NOT NULL,
	"nda_willing" boolean NOT NULL,
	"nda_sent_at" timestamp with time zone,
	"needs" text DEFAULT '' NOT NULL,
	"consent" boolean NOT NULL,
	"marketing_opt_in" boolean DEFAULT false NOT NULL,
	"last_waitlist_email_at" timestamp with time zone,
	"reminder_days_sent" smallint[] DEFAULT '{}'::smallint[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_bookings_ref_unique" UNIQUE("ref"),
	CONSTRAINT "discovery_bookings_manage_token_unique" UNIQUE("manage_token"),
	CONSTRAINT "discovery_bookings_offer_expiry" CHECK (("discovery_bookings"."status" = 'offered') = ("discovery_bookings"."offer_expires_at" is not null)),
	CONSTRAINT "discovery_bookings_attending" CHECK ("discovery_bookings"."attending" between 1 and 4),
	CONSTRAINT "discovery_bookings_consent" CHECK ("discovery_bookings"."consent")
);
--> statement-breakpoint
CREATE TABLE "discovery_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_date" date NOT NULL,
	"start_time" time DEFAULT '10:00' NOT NULL,
	"end_time" time DEFAULT '15:00' NOT NULL,
	"venue" text DEFAULT 'Hampton Estate, Surrey' NOT NULL,
	"what3words" text DEFAULT '///tasteful.measures.asterisk' NOT NULL,
	"directions" text DEFAULT '' NOT NULL,
	"capacity" integer DEFAULT 15 NOT NULL,
	"is_open" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "discovery_days_day_date_unique" UNIQUE("day_date"),
	CONSTRAINT "discovery_days_capacity" CHECK ("discovery_days"."capacity" between 0 and 200)
);
--> statement-breakpoint
CREATE TABLE "discovery_settings" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"prospectus_key" text,
	"prospectus_size_bytes" integer,
	"prospectus_uploaded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "discovery_waitlist_dates" (
	"booking_id" uuid NOT NULL,
	"day_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_waitlist_dates_booking_id_day_id_pk" PRIMARY KEY("booking_id","day_id")
);
--> statement-breakpoint
ALTER TABLE "discovery_booking_events" ADD CONSTRAINT "discovery_booking_events_booking_id_discovery_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."discovery_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_bookings" ADD CONSTRAINT "discovery_bookings_day_id_discovery_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."discovery_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_days" ADD CONSTRAINT "discovery_days_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_settings" ADD CONSTRAINT "discovery_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_waitlist_dates" ADD CONSTRAINT "discovery_waitlist_dates_booking_id_discovery_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."discovery_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_waitlist_dates" ADD CONSTRAINT "discovery_waitlist_dates_day_id_discovery_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."discovery_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discovery_booking_events_booking" ON "discovery_booking_events" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "discovery_bookings_one_active_per_email" ON "discovery_bookings" USING btree ("email") WHERE "discovery_bookings"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "discovery_bookings_day_status" ON "discovery_bookings" USING btree ("day_id","status");--> statement-breakpoint
CREATE INDEX "discovery_bookings_offer_expiry_idx" ON "discovery_bookings" USING btree ("offer_expires_at") WHERE "discovery_bookings"."status" = 'offered';--> statement-breakpoint
CREATE INDEX "discovery_waitlist_day_order" ON "discovery_waitlist_dates" USING btree ("day_id","joined_at");--> statement-breakpoint
-- The 2027 dates: every other Saturday, last week of April to end of June.
INSERT INTO "discovery_days" ("day_date") VALUES ('2027-04-24'), ('2027-05-08'), ('2027-05-22'), ('2027-06-05'), ('2027-06-19') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "discovery_settings" ("id") VALUES (true) ON CONFLICT DO NOTHING;
