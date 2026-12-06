import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { env } from "@/lib/env";
import * as schema from "./schema";

/** Any Drizzle Postgres database with our schema. Lets tests pass an in-memory database. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalForDb = globalThis as unknown as { zmmcDb?: NeonDatabase<typeof schema> };

/**
 * The app's database. Created on first use, not at import, so `next build`
 * works without database credentials.
 *
 * Hostinger runs a long-lived Node process, so one pool per process. Node 22
 * provides a global WebSocket, which the Neon serverless driver uses.
 */
export function getDb(): NeonDatabase<typeof schema> {
  if (!globalForDb.zmmcDb) {
    const pool = new Pool({ connectionString: env().DATABASE_URL });
    globalForDb.zmmcDb = drizzle({ client: pool, schema });
  }
  return globalForDb.zmmcDb;
}

export { schema };
