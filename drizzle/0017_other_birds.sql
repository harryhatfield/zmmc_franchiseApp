CREATE TABLE "slaughter_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"slaughter_day_id" uuid NOT NULL,
	"own_birds" boolean NOT NULL,
	"farm_name" text NOT NULL,
	"cph" text,
	"address" text,
	"producer_name" text,
	"producer_phone" text,
	"vet_practice" text,
	"batch_ref" text NOT NULL,
	"breed" text NOT NULL,
	"age_weeks" integer NOT NULL,
	"birds_set" integer,
	"medicines" text,
	"withdrawal_ended" date,
	"salmonella" text NOT NULL,
	"salmonella_tested_on" date,
	"health_notes" text,
	"site_approval_number" text,
	"person_id" uuid,
	"device_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "slaughter_sources_other_farm" CHECK ("slaughter_sources"."own_birds" or ("slaughter_sources"."site_approval_number" is not null and "slaughter_sources"."cph" is not null and "slaughter_sources"."address" is not null and "slaughter_sources"."producer_name" is not null and "slaughter_sources"."producer_phone" is not null and "slaughter_sources"."vet_practice" is not null)),
	CONSTRAINT "slaughter_sources_age" CHECK ("slaughter_sources"."age_weeks" between 1 and 200),
	CONSTRAINT "slaughter_sources_birds_set" CHECK ("slaughter_sources"."birds_set" is null or "slaughter_sources"."birds_set" between 1 and 100000),
	CONSTRAINT "slaughter_sources_medicines" CHECK (("slaughter_sources"."medicines" is null) = ("slaughter_sources"."withdrawal_ended" is null)),
	CONSTRAINT "slaughter_sources_salmonella" CHECK ("slaughter_sources"."salmonella" in ('negative', 'positive', 'not_tested') and ("slaughter_sources"."salmonella" = 'not_tested') = ("slaughter_sources"."salmonella_tested_on" is null)),
	CONSTRAINT "slaughter_sources_correction_complete" CHECK ("slaughter_sources"."is_current" or ("slaughter_sources"."corrected_by" is not null and "slaughter_sources"."corrected_at" is not null and "slaughter_sources"."correction_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "fsa_approval_number" text;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_slaughter_day_id_slaughter_days_id_fk" FOREIGN KEY ("slaughter_day_id") REFERENCES "public"."slaughter_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_person_id_slaughter_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."slaughter_people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_device_id_farm_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."farm_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughter_sources" ADD CONSTRAINT "slaughter_sources_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slaughter_sources_one_per_day_uq" ON "slaughter_sources" USING btree ("slaughter_day_id") WHERE "slaughter_sources"."is_current";