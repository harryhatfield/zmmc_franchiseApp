/**
 * Role rules from CLAUDE.md section 6. Pure functions, no database access,
 * so every rule has a unit test (permissions.test.ts).
 *
 * The data access layer (src/server/data) is the enforcement point. The UI may
 * use these to hide things, but hiding is never the only protection.
 */
import type { Role } from "@/db/schema/enums";

export type Actor = {
  userId: string;
  role: Role;
  /** Null for ZMMC staff, except while a ZMMC user is viewing a farm's portal (then that farm). */
  farmId: string | null;
};

export const ZMMC_ROLES = ["zmmc_admin", "zmmc_ops"] as const satisfies readonly Role[];
export const FARM_ROLES = ["farm_owner", "farm_staff"] as const satisfies readonly Role[];

export function isZmmcRole(role: Role): role is (typeof ZMMC_ROLES)[number] {
  return role === "zmmc_admin" || role === "zmmc_ops";
}

export function isFarmRole(role: Role): role is (typeof FARM_ROLES)[number] {
  return role === "farm_owner" || role === "farm_staff";
}

/** ZMMC staff see every farm. Farm users see only their own farm. */
export function canAccessFarm(actor: Actor, farmId: string): boolean {
  if (isZmmcRole(actor.role)) return true;
  return actor.farmId !== null && actor.farmId === farmId;
}

/** The franchisor admin panel and network-wide totals. */
export function canAccessAdminPanel(actor: Actor): boolean {
  return isZmmcRole(actor.role);
}

/** The franchisee dashboard. */
export function canAccessFarmDashboard(actor: Actor): boolean {
  return isFarmRole(actor.role) && actor.farmId !== null;
}

/** Franchise fee settings: zmmc_admin only. */
export function canManageFeeSettings(actor: Actor): boolean {
  return actor.role === "zmmc_admin";
}

/**
 * Prices, P&L, sales pipeline and invoices for a farm.
 * farm_staff never. farm_owner for their own farm. zmmc_admin for any farm.
 * zmmc_ops: section 6 limits ops to operational data, so no money until Harry decides otherwise.
 */
export function canViewFinancials(actor: Actor, farmId: string): boolean {
  if (actor.role === "zmmc_admin") return true;
  if (actor.role === "farm_owner") return canAccessFarm(actor, farmId);
  return false;
}

export type SeasonRef = { farmId: string; status: "planning" | "active" | "closed" };

/** farm_staff see the current (active) season only. Everyone else with farm access sees all seasons. */
export function canViewSeason(actor: Actor, season: SeasonRef): boolean {
  if (!canAccessFarm(actor, season.farmId)) return false;
  if (actor.role === "farm_staff") return season.status === "active";
  return true;
}

/**
 * Entering and correcting records (batches, mortality, later slaughter and cold chain) in a season.
 * Closed seasons are read-only for everyone.
 * ZMMC staff (ops and admin) can alter any farm's data. Farm users only their own farm,
 * and farm_staff only in the active season.
 */
export function canEnterSeasonRecords(actor: Actor, season: SeasonRef): boolean {
  if (season.status === "closed") return false;
  if (isZmmcRole(actor.role)) return true;
  if (!canAccessFarm(actor, season.farmId)) return false;
  if (actor.role === "farm_staff") return season.status === "active";
  return true;
}

/** Creating, opening and closing seasons: the farm owner, or ZMMC staff (ops and admin). */
export function canManageSeasons(actor: Actor, farmId: string): boolean {
  if (isZmmcRole(actor.role)) return true;
  return actor.role === "farm_owner" && canAccessFarm(actor, farmId);
}

/**
 * Farm operating settings such as the slaughter weekday: the farm owner, or ZMMC staff.
 * Not fee settings, which are zmmc_admin only.
 */
export function canManageFarmSettings(actor: Actor, farmId: string): boolean {
  if (isZmmcRole(actor.role)) return true;
  return actor.role === "farm_owner" && canAccessFarm(actor, farmId);
}

/**
 * Inviting users. zmmc_admin: anyone, any farm. farm_owner: farm users for their own farm only.
 * zmmc_ops and farm_staff cannot invite.
 */
export function canInviteUser(actor: Actor, target: { role: Role; farmId: string | null }): boolean {
  if (actor.role === "zmmc_admin") return true;
  if (actor.role === "farm_owner") {
    return isFarmRole(target.role) && target.farmId !== null && target.farmId === actor.farmId;
  }
  return false;
}

/** Raising a support ticket or advice request: farm users, for their own farm. */
export function canRaiseTicket(actor: Actor, farmId: string): boolean {
  return isFarmRole(actor.role) && canAccessFarm(actor, farmId);
}

/** Working the ticket and advice queues (assign, change status). */
export function canWorkTicketQueue(actor: Actor): boolean {
  return isZmmcRole(actor.role);
}

/** Reading a ticket and replying to it: ZMMC staff, or any user of the ticket's farm. */
export function canViewTicket(actor: Actor, ticket: { farmId: string }): boolean {
  return canAccessFarm(actor, ticket.farmId);
}

/** Library: read by everyone signed in, edited by ZMMC staff. */
export function canViewLibrary(actor: Actor): boolean {
  return actor.userId.length > 0;
}

export function canEditLibrary(actor: Actor): boolean {
  return isZmmcRole(actor.role);
}

/** Network settings such as the mortality alert threshold: zmmc_admin only, like fee settings. */
export function canManageNetworkSettings(actor: Actor): boolean {
  return actor.role === "zmmc_admin";
}

/** User management screens and role changes. */
export function canManageAllUsers(actor: Actor): boolean {
  return actor.role === "zmmc_admin";
}
