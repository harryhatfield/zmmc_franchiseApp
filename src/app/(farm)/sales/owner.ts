import "server-only";
import { notFound } from "next/navigation";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";

/** Customers and prices: the farm owner (or zmmc_admin viewing the farm). Others get a 404. */
export async function requireMoneyUser() {
  const user = await requireFarmUser();
  if (!canViewFinancials(user, user.farmId)) notFound();
  return user;
}
