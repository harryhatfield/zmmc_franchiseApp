import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

/** Any Drizzle Postgres database with our schema. Lets tests pass an in-memory database. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * - `pg` (default): node-postgres with a connection pool over TCP. Neon's recommendation for
 *   a long-running Node server, which is what Hostinger runs.
 * - `http`: Neon's serverless driver over HTTPS (port 443). For networks that block Postgres
 *   TCP, such as some sandboxes. One round trip per query, no interactive transactions.
 */
export type DatabaseDriver = "pg" | "http";

export type Connection = { db: Db; driver: DatabaseDriver; close: () => Promise<void> };

/**
 * node-postgres settings from a Neon connection string. Neon strings carry
 * `sslmode=require&channel_binding=require`: pg treats `require` as full certificate
 * verification and takes channel binding as an option, not a URL parameter.
 */
export function pgPoolConfig(connectionString: string) {
  const url = new URL(connectionString);
  const channelBinding = url.searchParams.get("channel_binding") === "require";
  url.searchParams.delete("channel_binding");
  if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
  return { connectionString: url.toString(), enableChannelBinding: channelBinding };
}

export function connect(connectionString: string, driver: DatabaseDriver = "pg"): Connection {
  if (driver === "http") {
    const db = drizzleHttp({ client: neon(connectionString), schema });
    return { db: db as unknown as Db, driver, close: async () => {} };
  }

  const pool = new Pool({ ...pgPoolConfig(connectionString), max: 10, idleTimeoutMillis: 30_000 });
  pool.on("error", (error) => console.error("Postgres pool error", error));
  const db = drizzlePg({ client: pool, schema });
  return { db: db as unknown as Db, driver, close: () => pool.end() };
}

export function driverFromEnv(value: string | undefined): DatabaseDriver {
  return value === "http" ? "http" : "pg";
}
