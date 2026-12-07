CREATE TYPE "public"."cost_category" AS ENUM('chicks', 'feed', 'bedding', 'vet', 'packaging', 'processing', 'labour', 'delivery');--> statement-breakpoint
CREATE TABLE "cost_standards" (
	"category" "cost_category" PRIMARY KEY NOT NULL,
	"centipence_per_bird" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "cost_standards_range" CHECK ("cost_standards"."centipence_per_bird" between 0 and 10000000)
);
--> statement-breakpoint
CREATE TABLE "farm_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"season_id" uuid NOT NULL,
	"date" date NOT NULL,
	"category" "cost_category" NOT NULL,
	"amount_pence" integer NOT NULL,
	"supplier" text,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp with time zone,
	"updated_by" text,
	"removed_at" timestamp with time zone,
	"removed_by" text,
	CONSTRAINT "farm_costs_amount_range" CHECK ("farm_costs"."amount_pence" between 1 and 100000000),
	CONSTRAINT "farm_costs_removed_complete" CHECK (("farm_costs"."removed_at" is null) = ("farm_costs"."removed_by" is null))
);
--> statement-breakpoint
ALTER TABLE "cost_standards" ADD CONSTRAINT "cost_standards_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_costs" ADD CONSTRAINT "farm_costs_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_costs" ADD CONSTRAINT "farm_costs_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_costs" ADD CONSTRAINT "farm_costs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_costs" ADD CONSTRAINT "farm_costs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farm_costs" ADD CONSTRAINT "farm_costs_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "farm_costs_farm_id_idx" ON "farm_costs" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "farm_costs_season_id_idx" ON "farm_costs" USING btree ("season_id");