import "server-only";
import { notFound } from "next/navigation";
import { canViewFinancials } from "@/server/permissions";
import { requireFarmUser } from "@/server/session";

/** Customers, prices, fees and the sales pipeline: the farm owner (or ZMMC viewing the farm). Others get a 404. */
export async function requireMoneyUser() {
  const user = await requireFarmUser();
  if (!canViewFinancials(user, user.farmId)) notFound();
  return user;
}
