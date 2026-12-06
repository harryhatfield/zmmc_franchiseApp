import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { users } from "@/db/schema";

/** Used by sign in: only an existing, enabled user can receive a login link. */
export async function findActiveUserByEmail(db: Db, email: string) {
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(eq(users.email, email.trim().toLowerCase()), isNull(users.disabledAt)));
  return user ?? null;
}
