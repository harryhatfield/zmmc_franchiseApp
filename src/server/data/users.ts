import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { users } from "@/db/schema";
import { ValidationError } from "./errors";

/** Used by sign in: only an existing, enabled user can receive a login link. */
export async function findActiveUserByEmail(db: Db, email: string) {
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(eq(users.email, email.trim().toLowerCase()), isNull(users.disabledAt)));
  return user ?? null;
}

/** A user's own display name (asked for on first sign in). */
export async function updateOwnName(db: Db, actor: { userId: string }, name: string) {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 120) throw new ValidationError("Enter your name.");
  await db.update(users).set({ name: clean }).where(eq(users.id, actor.userId));
}
