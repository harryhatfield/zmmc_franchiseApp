import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { farmStatusEnum, feeModelEnum } from "./enums";

export const farms = pgTable("farms", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  territory: text("territory"),
  // Nullable until the fee model for each farm is agreed.
  feeModel: feeModelEnum("fee_model"),
  status: farmStatusEnum("status").notNull().default("onboarding"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  town: text("town"),
  postcode: text("postcode"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Nullable: farms created by the seed script have no human author.
  createdBy: text("created_by"),
});
