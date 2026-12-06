CREATE TYPE "public"."brood_status" AS ENUM('brooding', 'split');--> statement-breakpoint
CREATE TABLE "broods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"code" text NOT NULL,
	"breed" "breed" NOT NULL,
	"chicks_delivered" integer NOT NULL,
	"arrival_date" date NOT NULL,
	"brooding_days" integer DEFAULT 14 NOT NULL,
	"status" "brood_status" DEFAULT 'brooding' NOT NULL,
	"split_date" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "broods_chicks_delivered_positive" CHECK ("broods"."chicks_delivered" > 0),
	CONSTRAINT "broods_brooding_days_range" CHECK ("broods"."brooding_days" between 1 and 42),
	CONSTRAINT "broods_split_date_matches_status" CHECK (("broods"."status" = 'split') = ("broods"."split_date" is not null))
);
--> statement-breakpoint
ALTER TABLE "batches" ALTER COLUMN "chicks_placed" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "batches" ALTER COLUMN "stage" SET DEFAULT 'pasture';--> statement-breakpoint
ALTER TABLE "mortality_entries" ALTER COLUMN "batch_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "slaughter_weekday" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "brood_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "mortality_entries" ADD COLUMN "brood_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "broods" ADD CONSTRAINT "broods_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "broods" ADD CONSTRAINT "broods_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "broods" ADD CONSTRAINT "broods_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "broods_farm_id_idx" ON "broods" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "broods_season_id_idx" ON "broods" USING btree ("season_id");--> statement-breakpoint
CREATE UNIQUE INDEX "broods_farm_code_uq" ON "broods" USING btree ("farm_id","code");--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_brood_id_broods_id_fk" FOREIGN KEY ("brood_id") REFERENCES "public"."broods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mortality_entries" ADD CONSTRAINT "mortality_entries_brood_id_broods_id_fk" FOREIGN KEY ("brood_id") REFERENCES "public"."broods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batches_brood_id_idx" ON "batches" USING btree ("brood_id");--> statement-breakpoint
CREATE INDEX "mortality_brood_date_idx" ON "mortality_entries" USING btree ("brood_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "seasons_one_active_per_farm_uq" ON "seasons" USING btree ("farm_id") WHERE "seasons"."status" = 'active';--> statement-breakpoint
ALTER TABLE "farms" ADD CONSTRAINT "farms_slaughter_weekday_range" CHECK ("farms"."slaughter_weekday" between 1 and 7);--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_dates_ordered" CHECK ("seasons"."end_date" is null or "seasons"."start_date" is null or "seasons"."end_date" >= "seasons"."start_date");