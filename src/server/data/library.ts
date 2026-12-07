import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { auditLog, libraryDocuments, users } from "@/db/schema";
import { LIBRARY_CATEGORIES, type LibraryCategory } from "@/lib/library";
import { type Actor, canEditLibrary, canViewLibrary } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";

export type LibraryDocument = typeof libraryDocuments.$inferSelect;

export type LibraryInput = { title: string; category: LibraryCategory; body?: string };

export type LibraryFile = { key: string; name: string; type: string; sizeBytes: number };

function assertView(actor: Actor) {
  if (!canViewLibrary(actor)) throw new ForbiddenError();
}

function assertEdit(actor: Actor) {
  if (!canEditLibrary(actor)) throw new ForbiddenError("Only ZMMC staff can change the Library.");
}

function cleanInput(input: LibraryInput) {
  const title = input.title.trim();
  if (title.length < 2 || title.length > 160) throw new ValidationError("Enter a title of up to 160 characters.");
  if (!LIBRARY_CATEGORIES.includes(input.category)) throw new ValidationError("Choose a category.");
  const body = (input.body ?? "").trim();
  if (body.length > 20_000) throw new ValidationError("Keep the description under 20,000 characters.");
  return { title, category: input.category, bodyMarkdown: body };
}

async function audit(db: Db, actor: Actor, action: string, id: string, metadata?: Record<string, unknown>) {
  await db.insert(auditLog).values({ actorId: actor.userId, action, entity: "library_document", entityId: id, metadata });
}

/**
 * The Library's documents, by category then title. Everyone signed in reads it.
 * Removed documents are left out unless a ZMMC user asks for them.
 */
export async function listLibrary(db: Db, actor: Actor, opts: { includeRemoved?: boolean } = {}) {
  assertView(actor);
  const withRemoved = opts.includeRemoved && canEditLibrary(actor);
  return db
    .select({
      doc: libraryDocuments,
      updatedByName: sql<string>`coalesce(${users.name}, ${users.email})`,
    })
    .from(libraryDocuments)
    .innerJoin(users, eq(users.id, libraryDocuments.updatedBy))
    .where(withRemoved ? undefined : isNull(libraryDocuments.removedAt))
    .orderBy(
      sql`array_position(array['operations_manual','haccp','rearing_policy','other']::library_category[], ${libraryDocuments.category})`,
      asc(libraryDocuments.title),
    );
}

/** One document. A removed document is only found by ZMMC. */
export async function getLibraryDocument(db: Db, actor: Actor, id: string): Promise<LibraryDocument> {
  assertView(actor);
  const [doc] = await db.select().from(libraryDocuments).where(eq(libraryDocuments.id, id));
  if (!doc || (doc.removedAt && !canEditLibrary(actor))) throw new NotFoundError("That document is not in the Library.");
  return doc;
}

export async function createLibraryDocument(db: Db, actor: Actor, input: LibraryInput): Promise<LibraryDocument> {
  assertEdit(actor);
  const values = cleanInput(input);
  const [doc] = await db
    .insert(libraryDocuments)
    .values({ ...values, createdBy: actor.userId, updatedBy: actor.userId })
    .returning();
  await audit(db, actor, "library.create", doc.id, { title: doc.title });
  return doc;
}

export async function updateLibraryDocument(db: Db, actor: Actor, id: string, input: LibraryInput): Promise<LibraryDocument> {
  assertEdit(actor);
  const values = cleanInput(input);
  const [doc] = await db
    .update(libraryDocuments)
    .set({ ...values, updatedBy: actor.userId, updatedAt: new Date() })
    .where(eq(libraryDocuments.id, id))
    .returning();
  if (!doc) throw new NotFoundError("That document is not in the Library.");
  await audit(db, actor, "library.update", id, { title: doc.title });
  return doc;
}

/**
 * Record a file uploaded to object storage as the document's file. A replaced file stays in
 * storage, and its key is kept in the audit log.
 */
export async function setLibraryFile(db: Db, actor: Actor, id: string, file: LibraryFile): Promise<LibraryDocument> {
  assertEdit(actor);
  if (!file.key.startsWith(`library/${id}/`)) throw new ValidationError("The file is not stored under this document.");
  const before = await getLibraryDocument(db, actor, id);
  const now = new Date();
  const [doc] = await db
    .update(libraryDocuments)
    .set({
      fileKey: file.key,
      fileName: file.name,
      fileType: file.type,
      fileSizeBytes: file.sizeBytes,
      fileUploadedAt: now,
      fileUploadedBy: actor.userId,
      updatedAt: now,
      updatedBy: actor.userId,
    })
    .where(eq(libraryDocuments.id, id))
    .returning();
  await audit(db, actor, before.fileKey ? "library.file_replace" : "library.file_add", id, {
    fileName: file.name,
    sizeBytes: file.sizeBytes,
    ...(before.fileKey ? { previousKey: before.fileKey, previousName: before.fileName } : {}),
  });
  return doc;
}

/** Hide a document from farms. It is kept and can be put back. */
export async function removeLibraryDocument(db: Db, actor: Actor, id: string) {
  assertEdit(actor);
  const [doc] = await db
    .update(libraryDocuments)
    .set({ removedAt: new Date(), removedBy: actor.userId })
    .where(and(eq(libraryDocuments.id, id), isNull(libraryDocuments.removedAt)))
    .returning();
  if (!doc) throw new NotFoundError("That document is not in the Library.");
  await audit(db, actor, "library.remove", id, { title: doc.title });
  return doc;
}

export async function restoreLibraryDocument(db: Db, actor: Actor, id: string) {
  assertEdit(actor);
  const [doc] = await db
    .update(libraryDocuments)
    .set({ removedAt: null, removedBy: null, updatedAt: new Date(), updatedBy: actor.userId })
    .where(eq(libraryDocuments.id, id))
    .returning();
  if (!doc) throw new NotFoundError("That document is not in the Library.");
  await audit(db, actor, "library.restore", id, { title: doc.title });
  return doc;
}

/** The object key for a new upload: library/<documentId>/<random>-<file name>. */
export function libraryObjectKey(documentId: string, fileName: string, random = crypto.randomUUID()): string {
  return `library/${documentId}/${random}-${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
}
