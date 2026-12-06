import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by")
    .notNull()
    .references(() => users.id),
});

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
