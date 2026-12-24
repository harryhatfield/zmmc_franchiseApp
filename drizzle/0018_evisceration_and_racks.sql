CREATE TABLE "bird_probes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"probed_at" timestamp with time zone NOT NULL,
	"temperature_c" numeric(4, 1) NOT NULL,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "bird_probes_range" CHECK ("bird_probes"."temperature_c" between -30 and 60),
	CONSTRAINT "bird_probes_correction_complete" CHECK ("bird_probes"."is_current" or ("bird_probes"."corrected_by" is not null and "bird_probes"."corrected_at" is not null and "bird_probes"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "eviscerated_birds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"done_at" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"parts" jsonb,
	"unfit_reason" "unfit_reason",
	"waste_class" integer,
	"vet_instructed" boolean,
	"person_id" uuid NOT NULL,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "eviscerated_birds_outcome" CHECK ("eviscerated_birds"."outcome" in ('complete', 'partial', 'rejected') and ("eviscerated_birds"."outcome" = 'partial') = ("eviscerated_birds"."parts" is not null)),
	CONSTRAINT "eviscerated_birds_reject" CHECK (("eviscerated_birds"."outcome" = 'complete') = ("eviscerated_birds"."unfit_reason" is null) and ("eviscerated_birds"."unfit_reason" is null) = ("eviscerated_birds"."waste_class" is null) and ("eviscerated_birds"."waste_class" is null or "eviscerated_birds"."waste_class" in (2, 3))),
	CONSTRAINT "eviscerated_birds_correction_complete" CHECK ("eviscerated_birds"."is_current" or ("eviscerated_birds"."corrected_by" is not null and "eviscerated_birds"."corrected_at" is not null and "eviscerated_birds"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "knife_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"cause" text NOT NULL,
	"person_id" uuid NOT NULL,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "knife_changes_cause" CHECK ("knife_changes"."cause" in ('five_birds', 'reject', 'early')),
	CONSTRAINT "knife_changes_correction_complete" CHECK ("knife_changes"."is_current" or ("knife_changes"."corrected_by" is not null and "knife_changes"."corrected_at" is not null and "knife_changes"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "racked_birds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"rack" integer NOT NULL,
	"racked_at" timestamp with time zone NOT NULL,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "racked_birds_rack_range" CHECK ("racked_birds"."rack" between 1 and 200),
	CONSTRAINT "racked_birds_correction_complete" CHECK ("racked_birds"."is_current" or ("racked_birds"."corrected_by" is not null and "racked_birds"."corrected_at" is not null and "racked_birds"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "room_readings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"temperature_c" numeric(4, 1) NOT NULL,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "room_readings_range" CHECK ("room_readings"."temperature_c" between -30 and 60),
	CONSTRAINT "room_readings_correction_complete" CHECK ("room_readings"."is_current" or ("room_readings"."corrected_by" is not null and "room_readings"."corrected_at" is not null and "room_readings"."correction_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "chill_entries" ADD COLUMN "rack" integer;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD COLUMN "closed_person_id" uuid;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD COLUMN "close_note" text;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bird_probes" ADD CONSTRAINT "bird_probes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eviscerated_birds" ADD CONSTRAINT "eviscerated_birds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "racked_birds" ADD CONSTRAINT "racked_birds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_readings" ADD CONSTRAINT "room_readings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bird_probes_day_idx" ON "bird_probes" USING btree ("slaughter_day_id","probed_at");--> statement-breakpoint
CREATE INDEX "eviscerated_birds_day_idx" ON "eviscerated_birds" USING btree ("slaughter_day_id","done_at");--> statement-breakpoint
CREATE INDEX "knife_changes_day_idx" ON "knife_changes" USING btree ("slaughter_day_id","changed_at");--> statement-breakpoint
CREATE INDEX "racked_birds_day_idx" ON "racked_birds" USING btree ("slaughter_day_id","rack");--> statement-breakpoint
CREATE INDEX "room_readings_day_idx" ON "room_readings" USING btree ("slaughter_day_id","read_at");--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chill_entries" ADD CONSTRAINT "chill_entries_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fridge_readings" ADD CONSTRAINT "fridge_readings_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_days" ADD CONSTRAINT "slaughter_days_closed_person_id_slaughter_people_id_fk" FOREIGN KEY ("closed_person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chill_entries_one_per_rack_uq" ON "chill_entries" USING btree ("slaughter_day_id","rack") WHERE "chill_entries"."is_current";