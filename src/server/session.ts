import "server-only";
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

export async function requireFarmUser() {
  const user = await requireUser();
  if (!canAccessFarmDashboard(user)) redirect(homeFor(user));
  return user as SessionUser & { farmId: string };
}
