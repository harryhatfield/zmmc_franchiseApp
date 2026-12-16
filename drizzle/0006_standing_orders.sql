CREATE TYPE "public"."order_frequency" AS ENUM('once', 'weekly', 'fortnightly');--> statement-breakpoint
CREATE TABLE "standing_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"standing_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"requested_birds" integer,
	"requested_grams" integer,
	CONSTRAINT "standing_order_items_birds_range" CHECK ("standing_order_items"."requested_birds" is null or "standing_order_items"."requested_birds" between 0 and 100000),
	CONSTRAINT "standing_order_items_grams_range" CHECK ("standing_order_items"."requested_grams" is null or "standing_order_items"."requested_grams" between 0 and 100000000)
);
--> statement-breakpoint
CREATE TABLE "standing_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farm_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"frequency" "order_frequency" NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"reference" text,
	"notes" text,
	"stopped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp with time zone,
	"updated_by" text,
	CONSTRAINT "standing_orders_end_after_start" CHECK ("standing_orders"."end_date" is null or "standing_orders"."end_date" >= "standing_orders"."start_date")
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "standing_order_id" uuid;--> statement-breakpoint
ALTER TABLE "standing_order_items" ADD CONSTRAINT "standing_order_items_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_order_items" ADD CONSTRAINT "standing_order_items_standing_order_id_standing_orders_id_fk" FOREIGN KEY ("standing_order_id") REFERENCES "public"."standing_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_order_items" ADD CONSTRAINT "standing_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_farm_id_farms_id_fk" FOREIGN KEY ("farm_id") REFERENCES "public"."farms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "standing_order_items_order_product_uq" ON "standing_order_items" USING btree ("standing_order_id","product_id");--> statement-breakpoint
CREATE INDEX "standing_orders_farm_id_idx" ON "standing_orders" USING btree ("farm_id");--> statement-breakpoint
CREATE INDEX "standing_orders_customer_id_idx" ON "standing_orders" USING btree ("customer_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_standing_order_id_standing_orders_id_fk" FOREIGN KEY ("standing_order_id") REFERENCES "public"."standing_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_standing_order_id_idx" ON "orders" USING btree ("standing_order_id");