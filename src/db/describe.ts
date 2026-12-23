import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "./connect";

/**
 * Tells two databases apart in a log without naming either: a short fingerprint of the Neon
 * endpoint (the same for its pooled and direct address) and how many updates it has had.
 */
export function databaseFingerprint(connectionString: string): string {
  const endpoint = new URL(connectionString).hostname.split(".")[0].replace(/-pooler$/, "");
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 12);
}

export async function appliedMigrations(db: Db): Promise<number> {
  const result = await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
  const rows = (Array.isArray(result) ? result : (result as unknown as { rows: unknown[] }).rows) as { n: number }[];
  return Number(rows[0].n);
}
