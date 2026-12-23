CREATE TYPE "public"."slaughter_check" AS ENUM('stunner_ok', 'stunner_fault', 'fci');--> statement-breakpoint
CREATE TYPE "public"."stunner_unit" AS ENUM('main', 'backup');--> statement-breakpoint
CREATE TABLE "cone_fills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"cone" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "cone_fills_cone_range" CHECK ("cone_fills"."cone" between 1 and 5),
	CONSTRAINT "cone_fills_correction_complete" CHECK ("cone_fills"."is_current" or ("cone_fills"."corrected_by" is not null and "cone_fills"."corrected_at" is not null and "cone_fills"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "device_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"device_name" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "device_codes_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "farm_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"station" text,
	"person_id" uuid,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "farm_devices_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "slaughter_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"kind" "slaughter_check" NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"unit" "stunner_unit",
	"birds_set" integer,
	"birds_received" integer,
	"dead_on_arrival" integer,
	"confirmed" jsonb,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "slaughter_checks_stunner_unit" CHECK (("slaughter_checks"."kind" = 'fci') = ("slaughter_checks"."unit" is null)),
	CONSTRAINT "slaughter_checks_fci_numbers" CHECK ("slaughter_checks"."kind" <> 'fci' or ("slaughter_checks"."birds_received" is not null and "slaughter_checks"."dead_on_arrival" is not null and "slaughter_checks"."dead_on_arrival" between 0 and "slaughter_checks"."birds_received" and "slaughter_checks"."birds_received" <= 20000)),
	CONSTRAINT "slaughter_checks_correction_complete" CHECK ("slaughter_checks"."is_current" or ("slaughter_checks"."corrected_by" is not null and "slaughter_checks"."corrected_at" is not null and "slaughter_checks"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "slaughter_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "cph" text;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "cone_fill_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "bled_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "waste_class" integer;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "vet_instructed" boolean;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD COLUMN "finished_person_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD COLUMN "finish_note" text;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cone_fills" ADD CONSTRAINT "cone_fills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_codes" ADD CONSTRAINT "device_codes_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_codes" ADD CONSTRAINT "device_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_devices" ADD CONSTRAINT "farm_devices_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_devices" ADD CONSTRAINT "farm_devices_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_devices" ADD CONSTRAINT "farm_devices_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_devices" ADD CONSTRAINT "farm_devices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_checks" ADD CONSTRAINT "slaughter_checks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_people" ADD CONSTRAINT "slaughter_people_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_people" ADD CONSTRAINT "slaughter_people_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cone_fills_day_idx" ON "cone_fills" USING btree ("slaughter_day_id","started_at");--> statement-breakpoint
CREATE INDEX "farm_devices_farm_id_idx" ON "farm_devices" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "slaughter_checks_day_idx" ON "slaughter_checks" USING btree ("slaughter_day_id","checked_at");--> statement-breakpoint
CREATE INDEX "slaughter_people_farm_id_idx" ON "slaughter_people" USING btree ("farm_id");--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_cone_fill_id_cone_fills_id_fk" FOREIGN KEY ("cone_fill_id") REFERENCES "public"."cone_fills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_finished_person_id_slaughter_people_id_fk" FOREIGN KEY ("finished_person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slaughter_birds_one_per_fill_uq" ON "slaughter_birds" USING btree ("cone_fill_id") WHERE "slaughter_birds"."is_current";--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_bled_90_seconds" CHECK ("slaughter_birds"."bled_out_at" is null or "slaughter_birds"."bled_out_at" >= "slaughter_birds"."slaughtered_at" + interval '90 seconds');--> statement-breakpoint
ALTER TABLE "slaughter_birds" ADD CONSTRAINT "slaughter_birds_waste_class" CHECK ("slaughter_birds"."waste_class" is null or ("slaughter_birds"."waste_class" in (2, 3) and not "slaughter_birds"."fit"));