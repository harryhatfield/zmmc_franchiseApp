ALTER TABLE "fee_statements" DROP CONSTRAINT "fee_statements_total";--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_name" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_address" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_company_number" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_vat_number" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_email" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "zmmc_phone" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "bank_account_name" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "bank_sort_code" text;--> statement-breakpoint
ALTER TABLE "network_settings" ADD COLUMN "bank_account_number" text;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD COLUMN "vat_rate_bps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD COLUMN "vat_pence" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_vat_range" CHECK ("fee_statements"."vat_rate_bps" between 0 and 10000);--> statement-breakpoint
ALTER TABLE "fee_statements" ADD CONSTRAINT "fee_statements_total" CHECK ("fee_statements"."total_pence" = "fee_statements"."msf_pence" + "fee_statements"."levy_pence" + "fee_statements"."vat_pence");