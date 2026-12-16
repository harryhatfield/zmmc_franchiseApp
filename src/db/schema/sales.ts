import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { orderFrequencyEnum, orderStatusEnum, pipelineStageEnum, productKindEnum } from "./enums";
import { farms } from "./farms";
import { batches, seasons } from "./operations";
import { slaughterDays } from "./slaughter";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const createdBy = () =>
  text("created_by")
    .notNull()
    .references(() => users.id);
const farmId = () =>
  uuid("farm_id")
    .notNull()
    .references(() => farms.id);

/**
 * The farm's price list (the brief's farm_price_defaults): whole birds packed, whole birds
 * loose, and extras such as necks and feet. Everything is sold by the kg; prices in pence per kg.
 * A customer can have its own price for any product (customer_prices).
 */
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    kind: productKindEnum("kind").notNull(),
    name: text("name").notNull(),
    pricePencePerKg: integer("price_pence_per_kg"),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("products_farm_id_idx").on(t.farmId),
    // One packed and one loose whole bird product per farm.
    uniqueIndex("products_one_whole_kind_per_farm_uq").on(t.farmId, t.kind).where(sql`${t.kind} <> 'extra'`),
    uniqueIndex("products_farm_name_uq").on(t.farmId, sql`lower(${t.name})`),
    check("products_price_range", sql`${t.pricePencePerKg} is null or ${t.pricePencePerKg} between 0 and 1000000`),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    name: text("name").notNull(),
    // The contact name in the farm's Xero, used in the invoice export. Defaults to the name.
    xeroContactName: text("xero_contact_name"),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    town: text("town"),
    postcode: text("postcode"),
    notes: text("notes"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [index("customers_farm_id_idx").on(t.farmId), uniqueIndex("customers_farm_name_uq").on(t.farmId, sql`lower(${t.name})`)],
);

/** A customer's own price for a product, in place of the farm price list. */
export const customerPrices = pgTable(
  "customer_prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    pricePencePerKg: integer("price_pence_per_kg").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    uniqueIndex("customer_prices_customer_product_uq").on(t.customerId, t.productId),
    index("customer_prices_farm_id_idx").on(t.farmId),
    check("customer_prices_price_range", sql`${t.pricePencePerKg} between 0 and 1000000`),
  ],
);

/** A day birds are weighed and packed into customer orders. Usually one batch. */
export const packagingDays = pgTable(
  "packaging_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => seasons.id),
    date: date("date").notNull(),
    batchId: uuid("batch_id").references(() => batches.id),
    // The slaughter day these birds came from, for fit birds against birds packed.
    slaughterDayId: uuid("slaughter_day_id").references(() => slaughterDays.id),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("packaging_days_farm_id_idx").on(t.farmId),
    index("packaging_days_season_id_idx").on(t.seasonId),
    uniqueIndex("packaging_days_farm_date_uq").on(t.farmId, t.date),
  ],
);

/** A customer's order for a packaging day: taken beforehand, filled and weighed on the day. */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    packagingDayId: uuid("packaging_day_id")
      .notNull()
      .references(() => packagingDays.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    // The customer's own reference (purchase order), shown on the invoice.
    reference: text("reference"),
    notes: text("notes"),
    status: orderStatusEnum("status").notNull().default("ordered"),
    // Set when the order was made from a customer's planned order.
    standingOrderId: uuid("standing_order_id").references(() => standingOrders.id),
    packedAt: timestamp("packed_at", { withTimezone: true }),
    packedBy: text("packed_by").references(() => users.id),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("orders_farm_id_idx").on(t.farmId),
    index("orders_packaging_day_id_idx").on(t.packagingDayId),
    index("orders_customer_id_idx").on(t.customerId),
    index("orders_standing_order_id_idx").on(t.standingOrderId),
  ],
);

/**
 * A customer's planned order, taken ahead of the slaughter day: a one-off for a given week, or
 * repeating every week or every two weeks from a start date (until an optional end date). When a
 * packaging day is set up, the plans due that week become orders on it.
 */
export const standingOrders = pgTable(
  "standing_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    frequency: orderFrequencyEnum("frequency").notNull(),
    // The first week it is wanted (for a one-off, the week it is wanted).
    startDate: date("start_date").notNull(),
    // The last week it is wanted, if it stops.
    endDate: date("end_date"),
    reference: text("reference"),
    notes: text("notes"),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    createdAt: createdAt(),
    createdBy: createdBy(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [
    index("standing_orders_farm_id_idx").on(t.farmId),
    index("standing_orders_customer_id_idx").on(t.customerId),
    check("standing_orders_end_after_start", sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`),
  ],
);

export const standingOrderItems = pgTable(
  "standing_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    standingOrderId: uuid("standing_order_id")
      .notNull()
      .references(() => standingOrders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    requestedBirds: integer("requested_birds"),
    requestedGrams: integer("requested_grams"),
  },
  (t) => [
    uniqueIndex("standing_order_items_order_product_uq").on(t.standingOrderId, t.productId),
    check("standing_order_items_birds_range", sql`${t.requestedBirds} is null or ${t.requestedBirds} between 0 and 100000`),
    check("standing_order_items_grams_range", sql`${t.requestedGrams} is null or ${t.requestedGrams} between 0 and 100000000`),
  ],
);

/** What the customer asked for: birds for whole bird products, an optional rough kg for extras. */
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    requestedBirds: integer("requested_birds"),
    requestedGrams: integer("requested_grams"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("order_items_order_product_uq").on(t.orderId, t.productId),
    check("order_items_requested_birds_range", sql`${t.requestedBirds} is null or ${t.requestedBirds} between 0 and 100000`),
    check("order_items_requested_grams_range", sql`${t.requestedGrams} is null or ${t.requestedGrams} between 0 and 100000000`),
  ],
);

/**
 * Food safety record: one weighing. For whole bird products each row is one bird; for extras,
 * one weighed bag. Never hard deleted: an entry made in error is marked not current with who,
 * when and why. The id is made on the phone, so a weight sent twice (poor signal) is stored once.
 */
export const packagingWeights = pgTable(
  "packaging_weights",
  {
    id: uuid("id").primaryKey(),
    farmId: farmId(),
    packagingDayId: uuid("packaging_day_id")
      .notNull()
      .references(() => packagingDays.id),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    weightGrams: integer("weight_grams").notNull(),
    // When it was weighed on the phone (it may reach the server later).
    weighedAt: timestamp("weighed_at", { withTimezone: true }).notNull(),
    isCurrent: boolean("is_current").notNull().default(true),
    correctedBy: text("corrected_by").references(() => users.id),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    correctionReason: text("correction_reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("packaging_weights_farm_id_idx").on(t.farmId),
    index("packaging_weights_order_idx").on(t.orderId),
    index("packaging_weights_day_idx").on(t.packagingDayId),
    check("packaging_weights_range", sql`${t.weightGrams} between 1 and 100000`),
    check(
      "packaging_weights_correction_complete",
      sql`${t.isCurrent} or (${t.correctedBy} is not null and ${t.correctedAt} is not null and ${t.correctionReason} is not null)`,
    ),
  ],
);

/** An invoice made from a packed order. Zero-rated for VAT (chicken). Totals in pence. */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    number: text("number").notNull(),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date").notNull(),
    totalPence: integer("total_pence").notNull(),
    exportedAt: timestamp("exported_at", { withTimezone: true }),
    exportedBy: text("exported_by").references(() => users.id),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("invoices_farm_id_idx").on(t.farmId),
    uniqueIndex("invoices_order_uq").on(t.orderId),
    uniqueIndex("invoices_farm_number_uq").on(t.farmId, t.number),
    check("invoices_total_non_negative", sql`${t.totalPence} >= 0`),
  ],
);

/** One line per product: weight times the price per kg at the time of invoicing. */
export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    description: text("description").notNull(),
    birds: integer("birds"),
    grams: integer("grams").notNull(),
    pricePencePerKg: integer("price_pence_per_kg").notNull(),
    amountPence: integer("amount_pence").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("invoice_lines_invoice_idx").on(t.invoiceId)],
);

/**
 * Sales pipeline: a prospective customer the farm is talking to, with contact details and where
 * they are. Moved to customers (customer_id set, stage won) once they buy. Owner and ZMMC only.
 */
export const pipelineContacts = pgTable(
  "pipeline_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    town: text("town"),
    postcode: text("postcode"),
    // How they came to the farm, for example a farmers' market.
    source: text("source"),
    stage: pipelineStageEnum("stage").notNull().default("new"),
    // The next thing to do and when, for example "Send price list" on 12/01/2027.
    nextAction: text("next_action"),
    nextActionDate: date("next_action_date"),
    // Set when moved to customers.
    customerId: uuid("customer_id").references(() => customers.id),
    createdAt: createdAt(),
    createdBy: createdBy(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [
    index("pipeline_contacts_farm_id_idx").on(t.farmId),
    uniqueIndex("pipeline_contacts_customer_uq").on(t.customerId),
  ],
);

/** A dated note on a pipeline contact: a call, a visit, what was said. Kept, never edited. */
export const pipelineNotes = pgTable(
  "pipeline_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: farmId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => pipelineContacts.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [index("pipeline_notes_contact_idx").on(t.contactId)],
);
