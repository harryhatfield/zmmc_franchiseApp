import type { Env } from "@/lib/env";
import { getDb } from "./client";
import { pgPoolConfig } from "./connect";
import { appliedMigrations, databaseFingerprint } from "./describe";

/** The staging database's fingerprint (see describe.ts). Updates run by themselves on this one only. */
const STAGING_DATABASE = "e2dc8cb4fe00";

/**
 * At start on staging: bring its database up to date with the committed updates in drizzle/, so a
 * push to the staging branch is all it takes to try something. The live database is never touched
 * here: its updates are still run by hand (docs/deploy.md). Never stops the app starting.
 */
export async function prepareStaging(config: Env): Promise<void> {
  try {
    const url = config.DATABASE_URL_UNPOOLED;
    if (!url || databaseFingerprint(url) !== STAGING_DATABASE || databaseFingerprint(config.DATABASE_URL) !== STAGING_DATABASE) {
      console.error("[staging] This is not the staging database. Its updates were not run.");
      return;
    }
    const { Client } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const client = new Client(pgPoolConfig(url));
    await client.connect();
    try {
      // Two copies of the app can start at once: the second waits, then finds nothing to do.
      await client.query("select pg_advisory_lock(716001)");
      await migrate(drizzle({ client }), { migrationsFolder: "./drizzle" });
    } finally {
      await client.end();
    }
    console.info(`[staging] Database up to date: ${await appliedMigrations(getDb())} updates applied.`);
  } catch (error) {
    console.error("[staging] Could not update the database", error);
  }
}
