import { pgEnum } from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["zmmc_admin", "zmmc_ops", "farm_owner", "farm_staff"]);
export const feeModelEnum = pgEnum("fee_model", ["msf", "set_fee"]);
export const farmStatusEnum = pgEnum("farm_status", ["onboarding", "active", "paused", "archived"]);
export const seasonStatusEnum = pgEnum("season_status", ["planning", "active", "closed"]);
export const breedEnum = pgEnum("breed", ["hubbard_787", "hubbard_757"]);
export const broodStatusEnum = pgEnum("brood_status", ["brooding", "split"]);
export const batchStageEnum = pgEnum("batch_stage", ["brooder", "pasture", "processed", "closed"]);
export const mortalityCauseEnum = pgEnum("mortality_cause", ["predator", "heat", "culled", "unknown", "other"]);
export const ticketCategoryEnum = pgEnum("ticket_category", ["equipment", "supply", "systems", "food_safety", "other"]);
export const ticketUrgencyEnum = pgEnum("ticket_urgency", ["low", "normal", "urgent"]);
export const ticketStatusEnum = pgEnum("ticket_status", ["open", "in_progress", "waiting_on_farm", "closed"]);
export const libraryCategoryEnum = pgEnum("library_category", ["operations_manual", "haccp", "rearing_policy", "other"]);

export type Role = (typeof roleEnum.enumValues)[number];
// Packaging day and sales (Phase 1b).
export const productKindEnum = pgEnum("product_kind", ["whole_packed", "whole_loose", "extra"]);
export const orderStatusEnum = pgEnum("order_status", ["ordered", "packed", "invoiced", "cancelled"]);
// Slaughter day. Reasons a bird is unfit for consumption (list to be confirmed by Maciej).
export const unfitReasonEnum = pgEnum("unfit_reason", [
  "bruising",
  "skin_damage",
  "abscess_infection",
  "ascites",
  "broken_bone",
  "overscald",
  "dead_on_arrival",
  "other",
]);

/** Slaughter Assist: checks made before and during slaughter. */
export const slaughterCheckEnum = pgEnum("slaughter_check", ["stunner_ok", "stunner_fault", "fci"]);
export const stunnerUnitEnum = pgEnum("stunner_unit", ["main", "backup"]);

/** How often a customer's planned order repeats: a one-off, every week, or every two weeks. */
export const orderFrequencyEnum = pgEnum("order_frequency", ["once", "weekly", "fortnightly"]);

/** Sales pipeline: where a prospective customer is. Won means they became a customer. */
export const pipelineStageEnum = pgEnum("pipeline_stage", ["new", "contacted", "interested", "won", "lost"]);

/** Farm P&L cost categories (Harry, 07/12/2026). Amounts are entered excluding VAT. */
export const costCategoryEnum = pgEnum("cost_category", ["chicks", "feed", "bedding", "vet", "packaging", "processing", "labour", "delivery"]);
export type CostCategory = (typeof costCategoryEnum.enumValues)[number];
