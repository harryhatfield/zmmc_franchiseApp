import type { Env } from "@/lib/env";
import { getDb } from "./client";
import { appliedMigrations, databaseFingerprint } from "./describe";

/** At start on staging: say in the log which database this is. Never stops the app starting. */
export async function prepareStaging(config: Env): Promise<void> {
  try {
    const pooled = databaseFingerprint(config.DATABASE_URL);
    const direct = config.DATABASE_URL_UNPOOLED ? databaseFingerprint(config.DATABASE_URL_UNPOOLED) : "not set";
    console.info(`[staging] Database ${pooled}, direct ${direct}, ${await appliedMigrations(getDb())} updates applied.`);
  } catch (error) {
    console.error("[staging] Could not check the database", error);
  }
}
