CREATE TYPE "public"."pipeline_stage" AS ENUM('new', 'contacted', 'interested', 'won', 'lost');--> statement-breakpoint
CREATE TABLE "pipeline_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"email" text,
	"phone" text,
	"address_line1" text,
	"address_line2" text,
	"town" text,
	"postcode" text,
	"source" text,
	"stage" "pipeline_stage" DEFAULT 'new' NOT NULL,
	"next_action" text,
	"next_action_date" date,
	"customer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp with time zone,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "pipeline_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TYPE "public"."farm_status" RENAME VALUE 'left' TO 'archived';--> statement-breakpoint
ALTER TABLE "pipeline_contacts" ADD CONSTRAINT "pipeline_contacts_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_contacts" ADD CONSTRAINT "pipeline_contacts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_contacts" ADD CONSTRAINT "pipeline_contacts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_contacts" ADD CONSTRAINT "pipeline_contacts_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_notes" ADD CONSTRAINT "pipeline_notes_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_notes" ADD CONSTRAINT "pipeline_notes_contact_id_pipeline_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."pipeline_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_notes" ADD CONSTRAINT "pipeline_notes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pipeline_contacts_farm_id_idx" ON "pipeline_contacts" USING btree ("farm_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_contacts_customer_uq" ON "pipeline_contacts" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "pipeline_notes_contact_idx" ON "pipeline_notes" USING btree ("contact_id");