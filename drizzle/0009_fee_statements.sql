CREATE TABLE "fee_statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "fee_statements_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"farm_id" uuid NOT NULL,
	"month" date NOT NULL,
	"revenue_pence" integer NOT NULL,
	"invoice_count" integer NOT NULL,
	"msf_rate_bps" integer NOT NULL,
	"msf_pence" integer NOT NULL,
	"marketing_levy_bps" integer NOT NULL,
	"levy_pence" integer NOT NULL,
	"total_pence" integer NOT NULL,
	"statement_date" date NOT NULL,
	"due_date" date NOT NULL,
	"paid_on" date,
	"paid_recorded_by" text,
	"is_current" boolean DEFAULT true NOT NULL,
	"replaced_at" timestamp with time zone,
	"replaced_by" text,
	"replace_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "fee_statements_month_first" CHECK (extract(day from "fee_statements"."month") = 1),
	CONSTRAINT "fee_statements_total" CHECK ("fee_statements"."total_pence" = "fee_statements"."msf_pence" + "fee_statements"."levy_pence"),
	CONSTRAINT "fee_statements_replace_complete" CHECK ("fee_statements"."is_current" or ("fee_statements"."replaced_at" is not null and "fee_statements"."replaced_by" is not null and "fee_statements"."replace_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_paid_recorded_by_users_id_fk" FOREIGN KEY ("paid_recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_replaced_by_users_id_fk" FOREIGN KEY ("replaced_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_statements_farm_id_idx" ON "fee_statements" USING btree ("farm_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_statements_farm_month_current_uq" ON "fee_statements" USING btree ("farm_id","month") WHERE "fee_statements"."is_current";