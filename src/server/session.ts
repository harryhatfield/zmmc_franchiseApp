import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { type Actor, canAccessAdminPanel, canAccessFarmDashboard } from "./permissions";

export type SessionUser = Actor & { email: string; name: string | null };

/** The signed-in user, or a redirect to /login. */
export async function requireUser(): Promise<SessionUser> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { id, email, name, role, farmId } = session.user;
  return { userId: id, email, name: name ?? null, role, farmId };
}

/** Where a user belongs after signing in. */
export function homeFor(actor: Actor): string {
  if (canAccessAdminPanel(actor)) return "/admin";
  if (canAccessFarmDashboard(actor)) return "/dashboard";
  return "/login?error=AccessDenied";
}

export async function requireZmmcUser() {
  const user = await requireUser();
  if (!canAccessAdminPanel(user)) redirect(homeFor(user));
  return user;
}

/** Cookie holding the farm a ZMMC user is viewing as its farmer portal. */
export const FARM_VIEW_COOKIE = "zmmc_view_farm";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FarmPortalUser = SessionUser & {
  farmId: string;
  /** True when a ZMMC user is viewing this farm's portal. */
  viewingAsZmmc: boolean;
};

/**
 * A user of the farmer portal: a farm user, or a ZMMC user who chose "view as farmer
 * portal" for a farm (their actor then carries that farm; every access is still
 * audited and every change is recorded under their own name).
 */
export async function requireFarmUser(): Promise<FarmPortalUser> {
  const user = await requireUser();
  const portal = await farmPortalFor(user);
  if (portal) return portal;
  redirect(homeFor(user));
}

async function farmPortalFor(user: SessionUser): Promise<FarmPortalUser | null> {
  if (canAccessFarmDashboard(user)) return { ...(user as SessionUser & { farmId: string }), viewingAsZmmc: false };
  if (canAccessAdminPanel(user)) {
    const farmId = (await cookies()).get(FARM_VIEW_COOKIE)?.value;
    if (farmId && UUID.test(farmId)) return { ...user, farmId, viewingAsZmmc: true };
  }
  return null;
}

/** For API routes: the farm portal user, or null (no redirect). */
export async function getFarmPortalUser(): Promise<FarmPortalUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  const { id, email, name, role, farmId } = session.user;
  return farmPortalFor({ userId: id, email, name: name ?? null, role, farmId });
}
