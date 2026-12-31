CREATE TABLE "scald_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"temperature_c" numeric(4, 1) NOT NULL,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "scald_checks_range" CHECK ("scald_checks"."temperature_c" between 0 and 100),
	CONSTRAINT "scald_checks_correction_complete" CHECK ("scald_checks"."is_current" or ("scald_checks"."corrected_by" is not null and "scald_checks"."corrected_at" is not null and "scald_checks"."correction_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "knife_changes" DROP CONSTRAINT "knife_changes_cause";--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scald_checks" ADD CONSTRAINT "scald_checks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scald_checks_day_idx" ON "scald_checks" USING btree ("slaughter_day_id","checked_at");--> statement-breakpoint
ALTER TABLE "knife_changes" ADD CONSTRAINT "knife_changes_cause" CHECK ("knife_changes"."cause" in ('five_birds', 'reject', 'early', 'fifty_birds', 'contaminated'));