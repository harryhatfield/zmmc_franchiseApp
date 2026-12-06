CREATE TYPE "public"."unfit_reason" AS ENUM('bruising', 'skin_damage', 'abscess_infection', 'ascites', 'broken_bone', 'overscald', 'dead_on_arrival', 'other');--> statement-breakpoint
CREATE TABLE "chill_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"birds" integer NOT NULL,
	"chilled_at" timestamp with time zone NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "chill_entries_birds_range" CHECK ("chill_entries"."birds" between 1 and 5000),
	CONSTRAINT "chill_entries_correction_complete" CHECK ("chill_entries"."is_current" or ("chill_entries"."corrected_by" is not null and "chill_entries"."corrected_at" is not null and "chill_entries"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "fridge_readings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"temperature_c" numeric(4, 1) NOT NULL,
	"note" text,
	"alert_sent_at" timestamp with time zone,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "fridge_readings_range" CHECK ("fridge_readings"."temperature_c" between -30 and 60),
	CONSTRAINT "fridge_readings_correction_complete" CHECK ("fridge_readings"."is_current" or ("fridge_readings"."corrected_by" is not null and "fridge_readings"."corrected_at" is not null and "fridge_readings"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "slaughter_birds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"slaughtered_at" timestamp with time zone NOT NULL,
	"fit" boolean DEFAULT true NOT NULL,
	"unfit_reason" "unfit_reason",
	"unfit_note" text,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "slaughter_birds_unfit_has_reason" CHECK ("slaughter_birds"."fit" = ("slaughter_birds"."unfit_reason" is null)),
	CONSTRAINT "slaughter_birds_correction_complete" CHECK ("slaughter_birds"."is_current" or ("slaughter_birds"."corrected_by" is not null and "slaughter_birds"."corrected_at" is not null and "slaughter_birds"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "slaughter_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"batch_id" uuid,
	"date" date NOT NULL,
	"finished_at" timestamp with time zone,
	"finished_by" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "packaging_days" ADD COLUMN "slaughter_day_id" uuid;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_finished_by_users_id_fk" FOREIGN KEY ("finished_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chill_entries_day_idx" ON "chill_entries" USING btree ("slaughter_day_id");--> statement-breakpoint
CREATE INDEX "fridge_readings_day_idx" ON "fridge_readings" USING btree ("slaughter_day_id","read_at");--> statement-breakpoint
CREATE INDEX "slaughter_birds_farm_id_idx" ON "slaughter_birds" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "slaughter_birds_day_idx" ON "slaughter_birds" USING btree ("slaughter_day_id","slaughtered_at");--> statement-breakpoint
CREATE INDEX "slaughter_days_farm_id_idx" ON "slaughter_days" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "slaughter_days_season_id_idx" ON "slaughter_days" USING btree ("season_id");--> statement-breakpoint
CREATE UNIQUE INDEX "slaughter_days_farm_date_uq" ON "slaughter_days" USING btree ("farm_id","date");--> statement-breakpoint
ALTER TABLE "packaging_days" ADD CONSTRAINT "packaging_days_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;