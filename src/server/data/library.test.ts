import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { auditLog, farms, libraryDocuments, users } from "@/db/schema";
import { checkLibraryFile, formatBytes, safeFileName } from "@/lib/library";
import { createTestDb } from "@/test/db";
import type { Actor } from "../permissions";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  createLibraryDocument,
  getLibraryDocument,
  libraryObjectKey,
  listLibrary,
  removeLibraryDocument,
  restoreLibraryDocument,
  setLibraryFile,
  updateLibraryDocument,
} from ".";

let db: Db;
let close: () => Promise<void>;
let owner: Actor;
let staff: Actor;
let ops: Actor;
let admin: Actor;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  const [a] = await db.insert(farms).values([{ name: "Alpha Farm" }]).returning();
  const rows = await db
    .insert(users)
    .values([
      { email: "o@a.example", role: "farm_owner", farmId: a.id },
      { email: "s@a.example", role: "farm_staff", farmId: a.id },
      { email: "ops@zmmc.example", name: "Jack", role: "zmmc_ops" },
      { email: "admin@zmmc.example", role: "zmmc_admin" },
    ])
    .returning();
  owner = { userId: rows[0].id, role: "farm_owner", farmId: a.id };
  staff = { userId: rows[1].id, role: "farm_staff", farmId: a.id };
  ops = { userId: rows[2].id, role: "zmmc_ops", farmId: null };
  admin = { userId: rows[3].id, role: "zmmc_admin", farmId: null };
});

afterAll(async () => close());

describe("Library", () => {
  it("ZMMC adds documents; every farm user reads them, by category", async () => {
    const rear = await createLibraryDocument(db, ops, { title: "Rearing policy", category: "rearing_policy" });
    const manual = await createLibraryDocument(db, admin, { title: "Operations manual", category: "operations_manual", body: "Read first." });
    for (const actor of [owner, staff]) {
      const list = await listLibrary(db, actor);
      expect(list.map((r) => r.doc.id)).toEqual([manual.id, rear.id]);
      expect(list[1].updatedByName).toBe("Jack");
    }
    const doc = await getLibraryDocument(db, staff, manual.id);
    expect(doc.bodyMarkdown).toBe("Read first.");
    expect(doc.fileKey).toBeNull();
  });

  it("farm users cannot add, edit, attach, remove or restore", async () => {
    const doc = await createLibraryDocument(db, ops, { title: "HACCP", category: "haccp" });
    for (const actor of [owner, staff]) {
      await expect(createLibraryDocument(db, actor, { title: "Mine", category: "other" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updateLibraryDocument(db, actor, doc.id, { title: "Changed", category: "haccp" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        setLibraryFile(db, actor, doc.id, { key: libraryObjectKey(doc.id, "a.pdf"), name: "a.pdf", type: "application/pdf", sizeBytes: 10 }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(removeLibraryDocument(db, actor, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(restoreLibraryDocument(db, actor, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("checks the title", async () => {
    await expect(createLibraryDocument(db, ops, { title: " ", category: "other" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("attaches a file, keeps the replaced file's key in the audit log", async () => {
    const doc = await createLibraryDocument(db, ops, { title: "Cleaning schedule", category: "haccp" });
    const first = libraryObjectKey(doc.id, "v1.pdf");
    await setLibraryFile(db, ops, doc.id, { key: first, name: "v1.pdf", type: "application/pdf", sizeBytes: 1000 });
    const second = libraryObjectKey(doc.id, "v2.pdf");
    const updated = await setLibraryFile(db, admin, doc.id, { key: second, name: "v2.pdf", type: "application/pdf", sizeBytes: 2000 });
    expect(updated).toMatchObject({ fileKey: second, fileName: "v2.pdf", fileSizeBytes: 2000, fileUploadedBy: admin.userId });
    const [log] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, doc.id), eq(auditLog.action, "library.file_replace")));
    expect(log.metadata).toMatchObject({ previousKey: first, previousName: "v1.pdf" });
    // A key outside the document's folder is refused.
    await expect(
      setLibraryFile(db, ops, doc.id, { key: "farms/x/a.pdf", name: "a.pdf", type: "application/pdf", sizeBytes: 1 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("the database refuses half a file", async () => {
    const doc = await createLibraryDocument(db, ops, { title: "Half", category: "other" });
    await expect(db.update(libraryDocuments).set({ fileKey: "library/x" }).where(eq(libraryDocuments.id, doc.id))).rejects.toThrow();
  });

  it("a removed document is hidden from farms, kept for ZMMC and can be put back", async () => {
    const doc = await createLibraryDocument(db, ops, { title: "Old policy", category: "other" });
    await removeLibraryDocument(db, ops, doc.id);
    expect((await listLibrary(db, owner)).some((r) => r.doc.id === doc.id)).toBe(false);
    expect((await listLibrary(db, owner, { includeRemoved: true })).some((r) => r.doc.id === doc.id)).toBe(false);
    await expect(getLibraryDocument(db, staff, doc.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listLibrary(db, ops)).some((r) => r.doc.id === doc.id)).toBe(false);
    expect((await listLibrary(db, ops, { includeRemoved: true })).some((r) => r.doc.id === doc.id)).toBe(true);
    expect((await getLibraryDocument(db, ops, doc.id)).removedBy).toBe(ops.userId);
    await restoreLibraryDocument(db, admin, doc.id);
    expect((await getLibraryDocument(db, staff, doc.id)).removedAt).toBeNull();
  });
});

describe("Library files", () => {
  it("accepts documents and images up to 20 MB", () => {
    expect(checkLibraryFile("Manual.PDF", 1000)).toEqual({ type: "application/pdf" });
    expect(checkLibraryFile("plan.docx", 1000)).toHaveProperty("type");
    expect(checkLibraryFile("run.exe", 1000)).toHaveProperty("error");
    expect(checkLibraryFile("big.pdf", 21 * 1024 * 1024)).toHaveProperty("error");
    expect(checkLibraryFile("empty.pdf", 0)).toHaveProperty("error");
  });

  it("cleans file names and sizes for display", () => {
    expect(safeFileName("C:\\docs\\HACCP plan (v2).pdf")).toBe("HACCP plan _v2_.pdf");
    expect(safeFileName("../../")).toBe("file");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2_400_000)).toBe("2.3 MB");
  });
});
