/**
 * Creates (or refreshes) the restricted database login the app runs as, so the app is not the
 * database owner. Run with the OWNER's connection strings, after every migration:
 *
 *   npm run db:app-role -- --out /private/path/app-url.txt
 *
 * What the app login may do:
 *   - read, add and change rows in every table (new tables get this automatically);
 *   - delete rows only in the tables listed in DELETABLE, which the app genuinely deletes from;
 *   - on food safety tables, change only the correction columns, so a record can be marked
 *     corrected but never rewritten or deleted;
 *   - on audit_log, only read and add: history cannot be changed or removed.
 * It cannot create, alter or drop tables, and cannot see the migrations table.
 *
 * When the login is first created (or with --rotate) a new password is made and the app's pooled
 * connection string is written to the --out file (never printed). Put that in Hostinger as
 * DATABASE_URL. Migrations keep using the owner (DATABASE_URL_UNPOOLED).
 */
import { randomBytes } from "node:crypto";
import { chmodSync, writeFileSync } from "node:fs";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

export const APP_ROLE = "zmmc_app";

/** Tables the app deletes rows from. Add a table here (and re-run) when new code deletes from it. */
export const DELETABLE = [
  "sessions",
  "verification_tokens",
  "rate_limits",
  "discovery_waitlist_dates",
  "customer_prices",
  "customers",
  "order_items",
  "standing_order_items",
];

/** Food safety records: never deleted, and only the correction fields may change. */
export const FOOD_SAFETY = ["mortality_entries", "slaughter_birds", "chill_entries", "fridge_readings", "packaging_weights", "slaughter_checks", "cone_fills", "slaughter_sources", "eviscerated_birds", "knife_changes", "racked_birds", "room_readings", "scald_checks", "bird_probes", "van_loads", "van_load_orders", "delivery_checks"];
export const CORRECTION_COLUMNS = ["is_current", "corrected_by", "corrected_at", "correction_reason"];

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected name: ${name}`);
  return `"${name}"`;
};

/** The grants, in order. Re-running gives the same result. */
export function grantStatements(owner: string, database: string): string[] {
  const r = ident(APP_ROLE);
  const o = ident(owner);
  const cols = CORRECTION_COLUMNS.map(ident).join(", ");
  return [
    `GRANT CONNECT ON DATABASE ${ident(database)} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`,
    `GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ${r}`,
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`,
    ...DELETABLE.map((t) => `GRANT DELETE ON ${ident(t)} TO ${r}`),
    ...FOOD_SAFETY.flatMap((t) => [`REVOKE UPDATE ON ${ident(t)} FROM ${r}`, `GRANT UPDATE (${cols}) ON ${ident(t)} TO ${r}`]),
    `REVOKE UPDATE ON "audit_log" FROM ${r}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO ${r}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${r}`,
  ];
}

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
  const rotate = args.includes("--rotate");
  const ownerUrl = process.env.DATABASE_URL_UNPOOLED;
  const pooledOwnerUrl = process.env.DATABASE_URL;
  if (!ownerUrl || !pooledOwnerUrl) throw new Error("Set DATABASE_URL_UNPOOLED and DATABASE_URL to the OWNER's connection strings.");

  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(ownerUrl);
  const [{ owner, database }] = (await sql`select current_user as owner, current_database() as database`) as { owner: string; database: string }[];
  if (owner === APP_ROLE) throw new Error("Run this with the owner's connection string, not the app login's.");

  const [{ exists }] = (await sql`select exists (select 1 from pg_roles where rolname = ${APP_ROLE}) as exists`) as { exists: boolean }[];
  let password: string | null = null;
  if (!exists || rotate) {
    if (!out) throw new Error("Give --out <file> so the new connection string has somewhere private to go.");
    password = randomBytes(24).toString("base64url");
    const verb = exists ? "ALTER" : "CREATE";
    await sql.query(`${verb} ROLE ${ident(APP_ROLE)} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${password}'`);
  }
  for (const statement of grantStatements(owner, database)) await sql.query(statement);

  if (password && out) {
    const url = new URL(pooledOwnerUrl);
    url.username = APP_ROLE;
    url.password = password;
    writeFileSync(out, `${url.toString()}\n`, { mode: 0o600 });
    chmodSync(out, 0o600);
    console.log(`${exists ? "Password changed" : "Login created"} for ${APP_ROLE}. Its pooled connection string is in ${out}.`);
  }
  console.log(`Grants applied for ${APP_ROLE} on ${database}.`);
}

if (process.argv[1]?.endsWith("app-role.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
