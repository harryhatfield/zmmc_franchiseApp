import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { farms, users } from "@/db/schema";
import type { Role } from "@/db/schema/enums";
import { missingFarmProfile, normalisePostcode, parseCph } from "@/lib/farm-profile";
import {
  type Actor,
  canAccessAdminPanel,
  canInviteUser,
  canManageAllUsers,
  canManageFarmSettings,
  isZmmcRole,
} from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { resolveFarmScope } from "./scope";

/** Farm directory. ZMMC staff get every farm, farm users get only their own. */
export async function listFarms(db: Db, actor: Actor) {
  if (isZmmcRole(actor.role)) {
    return db.select().from(farms).orderBy(asc(farms.name));
  }
  if (!actor.farmId) return [];
  return db.select().from(farms).where(eq(farms.id, actor.farmId));
}

export async function getFarm(db: Db, actor: Actor, farmId: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "farm", entityId: farmId });
  const [farm] = await db.select().from(farms).where(eq(farms.id, scoped));
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}

/** Farm operating settings: the farm owner or ZMMC staff. */
export async function updateFarmSettings(
  db: Db,
  actor: Actor,
  input: { farmId?: string; slaughterWeekday: number },
) {
  const scoped = await resolveFarmScope(db, actor, input.farmId, {
    entity: "farm",
    entityId: input.farmId,
    action: "farm_data.update",
  });
  if (!canManageFarmSettings(actor, scoped)) throw new ForbiddenError("Only the farm owner or ZMMC can change farm settings.");
  if (!Number.isInteger(input.slaughterWeekday) || input.slaughterWeekday < 1 || input.slaughterWeekday > 7) {
    throw new ValidationError("Choose a slaughter day.");
  }
  const [farm] = await db
    .update(farms)
    .set({ slaughterWeekday: input.slaughterWeekday })
    .where(eq(farms.id, scoped))
    .returning();
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}

// Farm directory and onboarding (ZMMC admin panel, first sign in)

export type FarmUser = { id: string; email: string; name: string | null; role: Role; disabledAt: Date | null; createdAt: Date };
export type FarmDirectoryEntry = Farm & { owners: FarmUser[]; profileMissing: string[] };
export type Farm = typeof farms.$inferSelect;

const userColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  disabledAt: users.disabledAt,
  createdAt: users.createdAt,
};

/** Every farm with its owners and whether its details are complete. ZMMC only. */
export async function listFarmDirectory(db: Db, actor: Actor): Promise<FarmDirectoryEntry[]> {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError();
  const [farmRows, ownerRows] = await Promise.all([
    db.select().from(farms).orderBy(asc(farms.name)),
    db
      .select({ ...userColumns, farmId: users.farmId })
      .from(users)
      .where(eq(users.role, "farm_owner"))
      .orderBy(asc(users.createdAt)),
  ]);
  return farmRows.map((f) => ({
    ...f,
    owners: ownerRows.filter((u) => u.farmId === f.id),
    profileMissing: missingFarmProfile(f),
  }));
}

/** One farm and its users, for the admin farm page. ZMMC only; audited. */
export async function getFarmWithUsers(db: Db, actor: Actor, farmId: string) {
  if (!canAccessAdminPanel(actor)) throw new ForbiddenError();
  const farm = await getFarm(db, actor, farmId);
  const people = await db
    .select(userColumns)
    .from(users)
    .where(eq(users.farmId, farm.id))
    .orderBy(asc(users.role), asc(users.createdAt));
  return { farm, users: people, profileMissing: missingFarmProfile(farm) };
}

function cleanEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new ValidationError("Enter a valid email address.");
  return email;
}

function cleanText(value: string | null | undefined, label: string, max = 200): string | null {
  const text = value?.trim() ?? "";
  if (text.length > max) throw new ValidationError(`${label} must be ${max} characters or less.`);
  return text || null;
}

async function emailTaken(db: Db, email: string) {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return Boolean(row);
}

export type CreateFarmInput = { name: string; territory?: string | null; ownerEmail: string; ownerName?: string | null };

/**
 * A new farm and its owner's account, in one statement. The owner fills in the
 * farm's details on first sign in. zmmc_admin only.
 */
export async function createFarm(db: Db, actor: Actor, input: CreateFarmInput): Promise<{ farm: Farm; ownerEmail: string }> {
  if (!canManageAllUsers(actor)) throw new ForbiddenError("Only a ZMMC admin can add farms.");
  const name = cleanText(input.name, "Farm name", 120);
  if (!name) throw new ValidationError("Enter the farm name.");
  const territory = cleanText(input.territory, "Territory", 120);
  const ownerEmail = cleanEmail(input.ownerEmail);
  const ownerName = cleanText(input.ownerName, "Owner name", 120);
  if (await emailTaken(db, ownerEmail)) throw new ValidationError("That email address already has an account.");

  try {
    const result = await db.execute(sql`
      with new_farm as (
        insert into farms (name, territory, contact_email, contact_name, status, created_by)
        values (${name}, ${territory}, ${ownerEmail}, ${ownerName}, 'onboarding', ${actor.userId})
        returning *
      ), owner as (
        insert into users (id, email, name, role, farm_id, created_by)
        select gen_random_uuid()::text, ${ownerEmail}, ${ownerName}, 'farm_owner', id, ${actor.userId} from new_farm
        returning farm_id
      )
      select new_farm.id from new_farm join owner on owner.farm_id = new_farm.id
    `);
    const rows = (Array.isArray(result) ? result : (result as { rows: { id: string }[] }).rows) as { id: string }[];
    const [farm] = await db.select().from(farms).where(eq(farms.id, rows[0].id));
    return { farm, ownerEmail };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("That email address already has an account.");
    throw error;
  }
}

/** Add an owner or staff member to a farm (zmmc_admin, or the farm's owner for their own farm). */
export async function addFarmUser(
  db: Db,
  actor: Actor,
  input: { farmId: string; email: string; role: "farm_owner" | "farm_staff"; name?: string | null },
): Promise<FarmUser> {
  if (!canInviteUser(actor, { role: input.role, farmId: input.farmId })) throw new ForbiddenError("You cannot add users to this farm.");
  await getFarm(db, actor, input.farmId);
  const email = cleanEmail(input.email);
  if (await emailTaken(db, email)) throw new ValidationError("That email address already has an account.");
  try {
    const [user] = await db
      .insert(users)
      .values({ id: crypto.randomUUID(), email, name: cleanText(input.name, "Name", 120), role: input.role, farmId: input.farmId, createdBy: actor.userId })
      .returning(userColumns);
    return user;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("That email address already has an account.");
    throw error;
  }
}

export type FarmProfileInput = {
  farmId?: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  addressLine1: string;
  addressLine2?: string | null;
  town: string;
  postcode: string;
  /** Left as it is when not given. */
  cph?: string | null;
};

function normaliseCph(value: string | null): string | null {
  if (!value?.trim()) return null;
  const cph = parseCph(value);
  if (!cph) throw new ValidationError("Enter the CPH as nine numbers, for example 12/345/6789.");
  return cph;
}

/** The farm's contact details and address: the farm owner, or ZMMC staff. All but address line 2 are required. */
export async function updateFarmProfile(db: Db, actor: Actor, input: FarmProfileInput): Promise<Farm> {
  const scoped = await resolveFarmScope(db, actor, input.farmId, { entity: "farm", entityId: input.farmId, action: "farm_data.update" });
  if (!canManageFarmSettings(actor, scoped)) throw new ForbiddenError("Only the farm owner or ZMMC can change the farm's details.");
  const values = {
    contactName: cleanText(input.contactName, "Contact name", 120),
    contactPhone: cleanText(input.contactPhone, "Phone number", 40),
    contactEmail: input.contactEmail.trim() ? cleanEmail(input.contactEmail) : null,
    addressLine1: cleanText(input.addressLine1, "Address", 200),
    addressLine2: cleanText(input.addressLine2, "Address line 2", 200),
    town: cleanText(input.town, "Town", 120),
    postcode: input.postcode.trim() ? normalisePostcode(input.postcode) : null,
  };
  if (input.postcode.trim() && !values.postcode) throw new ValidationError("Enter a valid UK postcode.");
  if (values.contactPhone && !/^[0-9+()\s-]{7,40}$/.test(values.contactPhone)) throw new ValidationError("Enter a valid phone number.");
  const cph = input.cph === undefined ? undefined : normaliseCph(input.cph);
  const missing = missingFarmProfile(values);
  if (missing.length) throw new ValidationError(`Fill in: ${missing.join(", ").toLowerCase()}.`);
  const [farm] = await db.update(farms).set({ ...values, cph }).where(eq(farms.id, scoped)).returning();
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}

/** Farm status (onboarding, active, paused, archived): zmmc_admin only. */
export async function setFarmStatus(db: Db, actor: Actor, input: { farmId: string; status: Farm["status"] }): Promise<Farm> {
  if (!canManageAllUsers(actor)) throw new ForbiddenError("Only a ZMMC admin can change a farm's status.");
  await resolveFarmScope(db, actor, input.farmId, { entity: "farm", entityId: input.farmId, action: "farm_data.update" });
  const [farm] = await db.update(farms).set({ status: input.status }).where(eq(farms.id, input.farmId)).returning();
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}

/**
 * The site's FSA approval number, or none. ZMMC admins only (Harry, 24/12/2026): it is what lets a
 * site slaughter another farm's birds.
 */
export async function setFsaApproval(db: Db, actor: Actor, input: { farmId: string; approvalNumber?: string | null }): Promise<Farm> {
  if (!canManageAllUsers(actor)) throw new ForbiddenError("Only a ZMMC admin can change a site's FSA approval.");
  await resolveFarmScope(db, actor, input.farmId, { entity: "farm", entityId: input.farmId, action: "farm_data.update" });
  const number = cleanText(input.approvalNumber, "Approval number", 20);
  if (number && !/\d/.test(number)) throw new ValidationError("Enter the approval number the FSA gave the site.");
  const [farm] = await db.update(farms).set({ fsaApprovalNumber: number }).where(eq(farms.id, input.farmId)).returning();
  if (!farm) throw new NotFoundError("Farm not found.");
  return farm;
}
