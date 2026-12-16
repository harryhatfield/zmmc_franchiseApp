/**
 * Seed script: creates the two 2027 trial farms (MSF model: 6% MSF, 1% Marketing Levy)
 * and the first ZMMC admin users.
 * Safe to run more than once.
 *
 *   npm run db:seed
 *
 * Reads DATABASE_URL_UNPOOLED (falls back to DATABASE_URL), SEED_ADMIN_EMAILS and,
 * optionally, SEED_FARM_USERS from .env.local or the environment.
 *
 * SEED_OPS_EMAILS (optional): comma separated, each created as zmmc_ops.
 *
 * SEED_FARM_USERS format: comma separated `email=Farm Name`, each created as farm_owner.
 *   SEED_FARM_USERS="someone@example.com=Berkshire Broilers,other@example.com=Hampton Estate"
 */
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { DEFAULT_FEE_RATES } from "../lib/fees";
import { connect, driverFromEnv } from "./connect";
import * as schema from "./schema";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const TRIAL_FARMS = ["Berkshire Broilers", "Hampton Estate"] as const;

function splitList(value: string | undefined) {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL_UNPOOLED or DATABASE_URL before seeding.");

  const { db, close } = connect(url, driverFromEnv(process.env.DATABASE_DRIVER));

  try {
    const farmIds = new Map<string, string>();
    for (const name of TRIAL_FARMS) {
      const [existing] = await db.select().from(schema.farms).where(eq(schema.farms.name, name));
      if (existing) {
        farmIds.set(name, existing.id);
        console.log(`Farm exists: ${name}`);
        continue;
      }
      const [created] = await db
        .insert(schema.farms)
        .values({ name, status: "onboarding", feeModel: "msf", ...DEFAULT_FEE_RATES })
        .returning({ id: schema.farms.id });
      farmIds.set(name, created.id);
      console.log(`Farm created: ${name}`);
    }

    await db.insert(schema.networkSettings).values({}).onConflictDoNothing();
    console.log("Network settings present (mortality alert 7% unless changed).");

    const adminEmails = splitList(process.env.SEED_ADMIN_EMAILS).map((e) => e.toLowerCase());
    if (adminEmails.length === 0) console.warn("SEED_ADMIN_EMAILS is empty, no admin users created.");
    for (const email of adminEmails) {
      const inserted = await db
        .insert(schema.users)
        .values({ email, role: "zmmc_admin" })
        .onConflictDoNothing({ target: schema.users.email })
        .returning({ id: schema.users.id });
      console.log(inserted.length ? `Admin created: ${email}` : `User exists: ${email}`);
    }

    for (const email of splitList(process.env.SEED_OPS_EMAILS).map((e) => e.toLowerCase())) {
      const inserted = await db
        .insert(schema.users)
        .values({ email, role: "zmmc_ops" })
        .onConflictDoNothing({ target: schema.users.email })
        .returning({ id: schema.users.id });
      console.log(inserted.length ? `Ops user created: ${email}` : `User exists: ${email}`);
    }

    for (const pair of splitList(process.env.SEED_FARM_USERS)) {
      const [rawEmail, farmName] = pair.split("=").map((s) => s?.trim());
      const farmId = farmName ? farmIds.get(farmName) : undefined;
      if (!rawEmail || !farmId) {
        console.warn(`Skipped SEED_FARM_USERS entry "${pair}": expected email=Farm Name with a trial farm name.`);
        continue;
      }
      const email = rawEmail.toLowerCase();
      const inserted = await db
        .insert(schema.users)
        .values({ email, role: "farm_owner", farmId })
        .onConflictDoNothing({ target: schema.users.email })
        .returning({ id: schema.users.id });
      console.log(inserted.length ? `Farm owner created: ${email} (${farmName})` : `User exists: ${email}`);
    }
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
