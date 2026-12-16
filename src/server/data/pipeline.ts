import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customers, pipelineContacts, pipelineNotes, users } from "@/db/schema";
import { isIsoDate, todayInLondon } from "@/lib/dates";
import { type PipelineStage, PIPELINE_STAGES, isOpenStage } from "@/lib/pipeline";
import { type Actor, canViewFinancials, isZmmcRole } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { customerValues } from "./sales";
import { resolveFarmScope } from "./scope";

export type PipelineContact = typeof pipelineContacts.$inferSelect;

/** The sales pipeline: the farm owner, or ZMMC staff (not farm staff). */
async function scopeForPipeline(db: Db, actor: Actor, farmId: string | undefined, audit: { entityId?: string; action?: string } = {}) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "pipeline_contact", ...audit });
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can use the sales pipeline.");
  return scoped;
}

export type PipelineInput = {
  name: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  town?: string | null;
  postcode?: string | null;
  source?: string | null;
  stage?: PipelineStage;
  nextAction?: string | null;
  nextActionDate?: string | null;
};

function pipelineValues(input: PipelineInput) {
  const { xeroContactName: _x, notes: _n, ...details } = customerValues({ ...input, xeroContactName: null, notes: null });
  void _x;
  void _n;
  const text = (v: string | null | undefined, max: number, what: string) => {
    const t = v?.trim();
    if (!t) return null;
    if (t.length > max) throw new ValidationError(`Keep ${what} to ${max} characters.`);
    return t;
  };
  const stage = input.stage ?? "new";
  if (!PIPELINE_STAGES.some((s) => s.value === stage)) throw new ValidationError("Choose a stage.");
  const date = input.nextActionDate?.trim() || null;
  if (date && !isIsoDate(date)) throw new ValidationError("Enter a valid date for the next step.");
  return {
    ...details,
    source: text(input.source, 200, "where they came from"),
    stage,
    nextAction: text(input.nextAction, 200, "the next step"),
    nextActionDate: date,
  };
}

function noteBody(body: string) {
  const t = body.trim();
  if (!t) throw new ValidationError("Write the note.");
  if (t.length > 4000) throw new ValidationError("Keep the note to 4000 characters.");
  return t;
}

/** Every pipeline contact for the farm, with its note count and latest note date. */
export async function listPipeline(db: Db, actor: Actor, farmId?: string) {
  const scoped = await scopeForPipeline(db, actor, farmId);
  return db
    .select({
      contact: pipelineContacts,
      notes: sql<number>`(select count(*)::int from pipeline_notes n where n.contact_id = "pipeline_contacts"."id")`,
      lastNoteAt: sql<string | null>`(select max(n.created_at)::text from pipeline_notes n where n.contact_id = "pipeline_contacts"."id")`,
    })
    .from(pipelineContacts)
    .where(eq(pipelineContacts.farmId, scoped))
    .orderBy(sql`${pipelineContacts.nextActionDate} asc nulls last`, asc(pipelineContacts.name));
}

export async function getPipelineContact(db: Db, actor: Actor, contactId: string) {
  const [contact] = await db.select().from(pipelineContacts).where(eq(pipelineContacts.id, contactId));
  if (!contact) throw new NotFoundError("Contact not found.");
  // Farm users asking for another farm's contact get NotFound, not Forbidden.
  if (!isZmmcRole(actor.role) && actor.farmId !== contact.farmId) throw new NotFoundError("Contact not found.");
  await scopeForPipeline(db, actor, contact.farmId, { entityId: contact.id });
  const notes = await db
    .select({ id: pipelineNotes.id, body: pipelineNotes.body, createdAt: pipelineNotes.createdAt, author: sql<string>`coalesce(${users.name}, ${users.email})` })
    .from(pipelineNotes)
    .innerJoin(users, eq(users.id, pipelineNotes.createdBy))
    .where(eq(pipelineNotes.contactId, contact.id))
    .orderBy(desc(pipelineNotes.createdAt));
  const customer = contact.customerId
    ? ((await db.select({ id: customers.id, name: customers.name }).from(customers).where(eq(customers.id, contact.customerId)))[0] ?? null)
    : null;
  return { contact, notes, customer };
}

export async function createPipelineContact(db: Db, actor: Actor, input: PipelineInput & { farmId?: string; note?: string | null }): Promise<PipelineContact> {
  const farmId = await scopeForPipeline(db, actor, input.farmId, { action: "farm_data.create" });
  const values = pipelineValues(input);
  if (values.stage === "won") throw new ValidationError("Add them first, then move them to customers.");
  const note = input.note?.trim() ? noteBody(input.note) : null;
  const [row] = await db.insert(pipelineContacts).values({ ...values, farmId, createdBy: actor.userId }).returning();
  if (note) await db.insert(pipelineNotes).values({ farmId, contactId: row.id, body: note, createdBy: actor.userId });
  return row;
}

export async function updatePipelineContact(db: Db, actor: Actor, input: PipelineInput & { contactId: string }): Promise<PipelineContact> {
  const { contact } = await getPipelineContact(db, actor, input.contactId);
  const values = pipelineValues(input);
  // Won is set by moving them to customers; a won contact stays won.
  if (values.stage === "won" && !contact.customerId) throw new ValidationError("Use Move to customers to mark them as won.");
  if (contact.customerId) values.stage = "won";
  const [row] = await db
    .update(pipelineContacts)
    .set({ ...values, updatedAt: new Date(), updatedBy: actor.userId })
    .where(eq(pipelineContacts.id, contact.id))
    .returning();
  return row;
}

export async function addPipelineNote(db: Db, actor: Actor, input: { contactId: string; body: string }) {
  const { contact } = await getPipelineContact(db, actor, input.contactId);
  const [row] = await db.insert(pipelineNotes).values({ farmId: contact.farmId, contactId: contact.id, body: noteBody(input.body), createdBy: actor.userId }).returning();
  return row;
}

/**
 * Move a contact to customers: a customer is made with their name, contact details and address,
 * and the contact is marked won and linked to it. The pipeline record and its notes are kept.
 */
export async function moveToCustomers(db: Db, actor: Actor, input: { contactId: string }) {
  const { contact } = await getPipelineContact(db, actor, input.contactId);
  if (contact.customerId) throw new ValidationError("They are already a customer.");
  let customerId: string;
  try {
    const [c] = await db
      .insert(customers)
      .values({
        ...customerValues({ ...contact, xeroContactName: null, notes: contact.source ? `From the sales pipeline (${contact.source}).` : "From the sales pipeline." }),
        farmId: contact.farmId,
        createdBy: actor.userId,
      })
      .returning({ id: customers.id });
    customerId = c.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a customer with that name. Change the name here, or link them on the customer's page.");
    throw error;
  }
  const done = await db
    .update(pipelineContacts)
    .set({ customerId, stage: "won", nextAction: null, nextActionDate: null, updatedAt: new Date(), updatedBy: actor.userId })
    .where(and(eq(pipelineContacts.id, contact.id), isNull(pipelineContacts.customerId)))
    .returning({ id: pipelineContacts.id });
  if (done.length === 0) {
    await db.delete(customers).where(eq(customers.id, customerId));
    throw new ValidationError("They are already a customer.");
  }
  return { customerId };
}

/** For the farm dashboard: open contacts by stage, and next steps due today or earlier. */
export async function pipelineSummary(db: Db, actor: Actor, opts: { farmId?: string; today?: string } = {}) {
  const today = opts.today ?? todayInLondon();
  const rows = (await listPipeline(db, actor, opts.farmId)).map((r) => r.contact);
  const open = rows.filter((c) => isOpenStage(c.stage));
  return {
    open: open.length,
    byStage: Object.fromEntries(PIPELINE_STAGES.map((s) => [s.value, rows.filter((c) => c.stage === s.value).length])) as Record<PipelineStage, number>,
    due: open.filter((c) => c.nextActionDate && c.nextActionDate <= today),
  };
}
