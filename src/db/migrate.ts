/**
 * Applies the SQL migrations in drizzle/ to DATABASE_URL_UNPOOLED (direct connection).
 *
 *   npm run db:migrate
 *
 * Uses node-postgres by default, or Neon's HTTPS driver with DATABASE_DRIVER=http
 * where Postgres TCP is blocked. Both record progress in drizzle.__drizzle_migrations,
 * the same table drizzle-kit uses.
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL_UNPOOLED (direct Neon connection string) before migrating.");
  const driver = process.env.DATABASE_DRIVER === "http" ? "http" : "pg";
  const migrationsFolder = "./drizzle";

  if (driver === "http") {
    const { neon } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-http");
    const { migrate } = await import("drizzle-orm/neon-http/migrator");
    await migrate(drizzle({ client: neon(url) }), { migrationsFolder });
  } else {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const { pgPoolConfig } = await import("./connect");
    const pool = new Pool(pgPoolConfig(url));
    try {
      await migrate(drizzle({ client: pool }), { migrationsFolder });
    } finally {
      await pool.end();
    }
  }
  console.log(`Migrations applied (${driver} driver).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
