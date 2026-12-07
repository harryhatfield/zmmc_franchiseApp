CREATE TABLE "fee_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"fee_model" "fee_model" NOT NULL,
	"msf_rate_bps" integer NOT NULL,
	"marketing_levy_bps" integer NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "fee_rates_first_of_month" CHECK (extract(day from "fee_rates"."effective_from") = 1),
	CONSTRAINT "fee_rates_msf_range" CHECK ("fee_rates"."msf_rate_bps" between 0 and 10000),
	CONSTRAINT "fee_rates_levy_range" CHECK ("fee_rates"."marketing_levy_bps" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "fee_rates" ADD CONSTRAINT "fee_rates_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_rates" ADD CONSTRAINT "fee_rates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_rates_farm_id_idx" ON "fee_rates" USING btree ("farm_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_rates_farm_month_uq" ON "fee_rates" USING btree ("farm_id","effective_from");