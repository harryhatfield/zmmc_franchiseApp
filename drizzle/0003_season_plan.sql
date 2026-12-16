ALTER TABLE "seasons" ADD COLUMN "plan_target_birds" integer;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "plan_mortality_bps" integer;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "plan_chicks_per_delivery" integer;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "plan_first_delivery" date;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "plan_grow_out_weeks" integer[];--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "plan_finish_by" date;--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_plan_target_range" CHECK ("seasons"."plan_target_birds" is null or "seasons"."plan_target_birds" between 1 and 200000);--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_plan_mortality_range" CHECK ("seasons"."plan_mortality_bps" is null or "seasons"."plan_mortality_bps" between 0 and 5000);--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_plan_chicks_range" CHECK ("seasons"."plan_chicks_per_delivery" is null or "seasons"."plan_chicks_per_delivery" between 1 and 20000);