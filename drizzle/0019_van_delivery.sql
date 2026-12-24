CREATE TABLE "delivery_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"load_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"van_temperature_c" numeric(4, 1),
	"bird_temperature_c" numeric(4, 1),
	"received_by" text,
	"reason" text,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "delivery_checks_outcome" CHECK (("delivery_checks"."outcome" = 'delivered' and "delivery_checks"."van_temperature_c" is not null and "delivery_checks"."received_by" is not null)
        or ("delivery_checks"."outcome" = 'held' and "delivery_checks"."van_temperature_c" is not null and "delivery_checks"."bird_temperature_c" is not null)
        or ("delivery_checks"."outcome" = 'not_delivered' and "delivery_checks"."reason" is not null)),
	CONSTRAINT "delivery_checks_range" CHECK (coalesce("delivery_checks"."van_temperature_c", 0) between -30 and 60 and coalesce("delivery_checks"."bird_temperature_c", 0) between -30 and 60),
	CONSTRAINT "delivery_checks_correction_complete" CHECK ("delivery_checks"."is_current" or ("delivery_checks"."corrected_by" is not null and "delivery_checks"."corrected_at" is not null and "delivery_checks"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "van_load_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"load_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"birds" integer NOT NULL,
	"grams" integer NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "van_load_orders_amounts" CHECK ("van_load_orders"."birds" >= 0 and "van_load_orders"."grams" > 0),
	CONSTRAINT "van_load_orders_correction_complete" CHECK ("van_load_orders"."is_current" or ("van_load_orders"."corrected_by" is not null and "van_load_orders"."corrected_at" is not null and "van_load_orders"."correction_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "van_loads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"farm_id" uuid NOT NULL,
	"packaging_day_id" uuid NOT NULL,
	"loaded_at" timestamp with time zone NOT NULL,
	"bird_temperature_c" numeric(4, 1) NOT NULL,
	"van_temperature_c" numeric(4, 1) NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"correction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "van_loads_range" CHECK ("van_loads"."bird_temperature_c" between -30 and 60 and "van_loads"."van_temperature_c" between -30 and 60),
	CONSTRAINT "van_loads_correction_complete" CHECK ("van_loads"."is_current" or ("van_loads"."corrected_by" is not null and "van_loads"."corrected_at" is not null and "van_loads"."correction_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "delivery_checks" ADD CONSTRAINT "delivery_checks_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_checks" ADD CONSTRAINT "delivery_checks_load_id_van_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."van_loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_checks" ADD CONSTRAINT "delivery_checks_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_checks" ADD CONSTRAINT "delivery_checks_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_checks" ADD CONSTRAINT "delivery_checks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_load_orders" ADD CONSTRAINT "van_load_orders_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_load_orders" ADD CONSTRAINT "van_load_orders_load_id_van_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."van_loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_load_orders" ADD CONSTRAINT "van_load_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_load_orders" ADD CONSTRAINT "van_load_orders_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_load_orders" ADD CONSTRAINT "van_load_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_loads" ADD CONSTRAINT "van_loads_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_loads" ADD CONSTRAINT "van_loads_packaging_day_id_packaging_days_id_fk" FOREIGN KEY ("packaging_day_id") REFERENCES "public"."packaging_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_loads" ADD CONSTRAINT "van_loads_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "van_loads" ADD CONSTRAINT "van_loads_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_checks_load_idx" ON "delivery_checks" USING btree ("load_id");--> statement-breakpoint
CREATE INDEX "delivery_checks_order_idx" ON "delivery_checks" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "van_load_orders_load_idx" ON "van_load_orders" USING btree ("load_id");--> statement-breakpoint
CREATE INDEX "van_load_orders_order_idx" ON "van_load_orders" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "van_loads_day_idx" ON "van_loads" USING btree ("packaging_day_id","loaded_at");