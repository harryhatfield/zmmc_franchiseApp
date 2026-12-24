import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { DEFAULT_FEE_RATES } from "../../lib/fees";
import { farmStatusEnum, feeModelEnum } from "./enums";

export const farms = pgTable("farms", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  territory: text("territory"),
  feeModel: feeModelEnum("fee_model").notNull().default("msf"),
  // Starting fee rates in basis points (600 = 6%). Integers, like money. Later changes are dated
  // rows in fee_rates (zmmc_admin only), so these stay as the rates before the first change.
  msfRateBps: integer("msf_rate_bps").notNull().default(DEFAULT_FEE_RATES.msfRateBps),
  marketingLevyBps: integer("marketing_levy_bps").notNull().default(DEFAULT_FEE_RATES.marketingLevyBps),
  status: farmStatusEnum("status").notNull().default("onboarding"),
  // ISO weekday the farm slaughters on: 1 = Monday ... 7 = Sunday. Tuesday by default; set by the farm.
  slaughterWeekday: integer("slaughter_weekday").notNull().default(2),
  // County parish holding number, "12/345/6789". Shown on the food chain information.
  cph: text("cph"),
  // Set by ZMMC only, once the FSA has approved the site as a slaughterhouse. Approval is site by site.
  // Without it the site may only slaughter birds it reared itself.
  fsaApprovalNumber: text("fsa_approval_number"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  town: text("town"),
  postcode: text("postcode"),
  // Invoicing (packaging day). Set by the owner before the first invoice.
  invoicePrefix: text("invoice_prefix"),
  nextInvoiceNumber: integer("next_invoice_number").notNull().default(1),
  xeroSalesAccountCode: text("xero_sales_account_code"),
  paymentTermsDays: integer("payment_terms_days"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Nullable: farms created by the seed script have no human author.
  createdBy: text("created_by"),
}, (t) => [
  check("farms_msf_rate_range", sql`${t.msfRateBps} between 0 and 10000`),
  check("farms_marketing_levy_range", sql`${t.marketingLevyBps} between 0 and 10000`),
  check("farms_slaughter_weekday_range", sql`${t.slaughterWeekday} between 1 and 7`),
  check("farms_next_invoice_number_positive", sql`${t.nextInvoiceNumber} > 0`),
  check("farms_payment_terms_range", sql`${t.paymentTermsDays} is null or ${t.paymentTermsDays} between 0 and 365`),
]);
