import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { libraryCategoryEnum, ticketCategoryEnum, ticketStatusEnum, ticketUrgencyEnum } from "./enums";
import { farms } from "./farms";

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    raisedBy: text("raised_by")
      .notNull()
      .references(() => users.id),
    category: ticketCategoryEnum("category").notNull(),
    urgency: ticketUrgencyEnum("urgency").notNull().default("normal"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    status: ticketStatusEnum("status").notNull().default("open"),
    assignedTo: text("assigned_to").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tickets_farm_id_idx").on(t.farmId), index("tickets_status_idx").on(t.status)],
);

export const ticketMessages = pgTable(
  "ticket_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Denormalised so farm scoping works without a join.
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => [index("ticket_messages_ticket_id_idx").on(t.ticketId)],
);

export const libraryDocuments = pgTable("library_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  category: libraryCategoryEnum("category").notNull(),
  bodyMarkdown: text("body_markdown").notNull().default(""),
  // The document's file in object storage (library/<id>/...). Null until ZMMC uploads it:
  // the document then shows as "File to follow".
  fileKey: text("file_key"),
  fileName: text("file_name"),
  fileType: text("file_type"),
  fileSizeBytes: integer("file_size_bytes"),
  fileUploadedAt: timestamp("file_uploaded_at", { withTimezone: true }),
  fileUploadedBy: text("file_uploaded_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by")
    .notNull()
    .references(() => users.id),
  // Removed documents are kept, hidden from farms.
  removedAt: timestamp("removed_at", { withTimezone: true }),
  removedBy: text("removed_by").references(() => users.id),
}, (t) => [
  check(
    "library_documents_file_complete",
    sql`(${t.fileKey} is null and ${t.fileName} is null and ${t.fileType} is null and ${t.fileSizeBytes} is null and ${t.fileUploadedAt} is null and ${t.fileUploadedBy} is null)
      or (${t.fileKey} is not null and ${t.fileName} is not null and ${t.fileType} is not null and ${t.fileSizeBytes} is not null and ${t.fileUploadedAt} is not null and ${t.fileUploadedBy} is not null)`,
  ),
  check("library_documents_removed_complete", sql`(${t.removedAt} is null) = (${t.removedBy} is null)`),
]);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => users.id),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    farmId: uuid("farm_id").references(() => farms.id),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_farm_id_idx").on(t.farmId), index("audit_log_actor_id_idx").on(t.actorId)],
);
