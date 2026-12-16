import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/connect";
import { customerPrices, customers, farms, products } from "@/db/schema";
import { WHOLE_BIRD_PRODUCTS, type ProductKind } from "@/lib/packaging";
import { type Actor, canViewFinancials } from "../permissions";
import { ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "./errors";
import { resolveFarmScope } from "./scope";

export type Product = typeof products.$inferSelect;
export type Customer = typeof customers.$inferSelect;

/** Customers, prices and invoices: the farm owner, or ZMMC staff (not farm staff). */
async function scopeForMoney(db: Db, actor: Actor, farmId: string | undefined, audit: { entity: string; entityId?: string; action?: string }) {
  const scoped = await resolveFarmScope(db, actor, farmId, audit);
  if (!canViewFinancials(actor, scoped)) throw new ForbiddenError("Only the farm owner can manage customers, prices and invoices.");
  return scoped;
}

/** Every farm has a packed and a loose whole bird product; create them on first use. */
async function ensureWholeBirdProducts(db: Db, farmId: string, userId: string) {
  await db
    .insert(products)
    .values(WHOLE_BIRD_PRODUCTS.map((p) => ({ farmId, kind: p.kind, name: p.name, sortOrder: p.sortOrder, createdBy: userId })))
    .onConflictDoNothing();
}

/**
 * The farm's products. Prices are left out for anyone who may not see money (staff and ops),
 * who still need the names to fill orders.
 */
export async function listProducts(db: Db, actor: Actor, opts: { farmId?: string; includeInactive?: boolean } = {}) {
  const scoped = await resolveFarmScope(db, actor, opts.farmId, { entity: "product" });
  await ensureWholeBirdProducts(db, scoped, actor.userId);
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.farmId, scoped), opts.includeInactive ? undefined : eq(products.active, true)))
    .orderBy(asc(products.sortOrder), asc(products.name));
  const money = canViewFinancials(actor, scoped);
  return rows.map((p) => (money ? p : { ...p, pricePencePerKg: null }));
}

function cleanName(value: string, what: string, max = 80): string {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) throw new ValidationError(`Enter ${what}.`);
  if (text.length > max) throw new ValidationError(`Keep ${what} to ${max} characters.`);
  return text;
}

function checkPrice(price: number | null): number | null {
  if (price === null) return null;
  if (!Number.isInteger(price) || price < 0 || price > 1_000_000) throw new ValidationError("Enter a price between £0 and £10,000 per kg.");
  return price;
}

export async function updateProduct(
  db: Db,
  actor: Actor,
  input: { productId: string; name: string; pricePencePerKg: number | null; active: boolean },
): Promise<Product> {
  const [existing] = await db.select().from(products).where(eq(products.id, input.productId));
  if (!existing) throw new NotFoundError("Product not found.");
  await scopeForMoney(db, actor, existing.farmId, { entity: "product", entityId: existing.id, action: "farm_data.update" });
  const isWhole = existing.kind !== "extra";
  try {
    const [row] = await db
      .update(products)
      .set({
        name: cleanName(input.name, "a name"),
        pricePencePerKg: checkPrice(input.pricePencePerKg),
        // Whole birds can't be switched off: every order needs them.
        active: isWhole ? true : input.active,
      })
      .where(eq(products.id, existing.id))
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a product with that name.");
    throw error;
  }
}

export async function addExtraProduct(
  db: Db,
  actor: Actor,
  input: { farmId?: string; name: string; pricePencePerKg: number | null },
): Promise<Product> {
  const farmId = await scopeForMoney(db, actor, input.farmId, { entity: "product", action: "farm_data.create" });
  const [{ next }] = await db
    .select({ next: sql<number>`coalesce(max(${products.sortOrder}), 1) + 1` })
    .from(products)
    .where(eq(products.farmId, farmId));
  try {
    const [row] = await db
      .insert(products)
      .values({
        farmId,
        kind: "extra" satisfies ProductKind,
        name: cleanName(input.name, "a name"),
        pricePencePerKg: checkPrice(input.pricePencePerKg),
        sortOrder: Number(next),
        createdBy: actor.userId,
      })
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a product with that name.");
    throw error;
  }
}

/** Invoice settings: number prefix and next number, Xero sales account and payment terms. */
export async function getInvoiceSettings(db: Db, actor: Actor, farmId?: string) {
  const scoped = await scopeForMoney(db, actor, farmId, { entity: "farm_invoice_settings" });
  const [row] = await db
    .select({
      invoicePrefix: farms.invoicePrefix,
      nextInvoiceNumber: farms.nextInvoiceNumber,
      xeroSalesAccountCode: farms.xeroSalesAccountCode,
      paymentTermsDays: farms.paymentTermsDays,
    })
    .from(farms)
    .where(eq(farms.id, scoped));
  return row;
}

export function invoiceSettingsMissing(s: { xeroSalesAccountCode: string | null; paymentTermsDays: number | null }): string[] {
  const missing: string[] = [];
  if (!s.xeroSalesAccountCode) missing.push("Xero sales account code");
  if (s.paymentTermsDays === null) missing.push("payment terms");
  return missing;
}

export async function updateInvoiceSettings(
  db: Db,
  actor: Actor,
  input: { farmId?: string; invoicePrefix: string | null; nextInvoiceNumber: number; xeroSalesAccountCode: string; paymentTermsDays: number },
) {
  const scoped = await scopeForMoney(db, actor, input.farmId, { entity: "farm_invoice_settings", action: "farm_data.update" });
  const prefix = input.invoicePrefix?.trim() || null;
  if (prefix && !/^[A-Za-z0-9\-/]{1,10}$/.test(prefix)) throw new ValidationError("Use up to 10 letters, numbers, - or / for the prefix.");
  if (!Number.isInteger(input.nextInvoiceNumber) || input.nextInvoiceNumber < 1 || input.nextInvoiceNumber > 99_999_999) {
    throw new ValidationError("Enter the next invoice number as a whole number.");
  }
  const account = input.xeroSalesAccountCode.trim();
  if (!/^[A-Za-z0-9.\-]{1,10}$/.test(account)) throw new ValidationError("Enter the Xero sales account code, for example 200.");
  if (!Number.isInteger(input.paymentTermsDays) || input.paymentTermsDays < 0 || input.paymentTermsDays > 365) {
    throw new ValidationError("Enter payment terms between 0 and 365 days.");
  }
  await db
    .update(farms)
    .set({ invoicePrefix: prefix, nextInvoiceNumber: input.nextInvoiceNumber, xeroSalesAccountCode: account, paymentTermsDays: input.paymentTermsDays })
    .where(eq(farms.id, scoped));
}

/** Customer names for picking on an order (anyone on the farm); no contact details or prices. */
export async function listCustomerNames(db: Db, actor: Actor, farmId?: string) {
  const scoped = await resolveFarmScope(db, actor, farmId, { entity: "customer" });
  return db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(and(eq(customers.farmId, scoped), isNull(customers.archivedAt)))
    .orderBy(asc(customers.name));
}

/** Customers with their own prices (owner and zmmc_admin). */
export async function listCustomers(db: Db, actor: Actor, farmId?: string) {
  const scoped = await scopeForMoney(db, actor, farmId, { entity: "customer" });
  const [rows, prices] = [
    await db.select().from(customers).where(eq(customers.farmId, scoped)).orderBy(asc(customers.name)),
    await db.select().from(customerPrices).where(eq(customerPrices.farmId, scoped)),
  ];
  return rows.map((c) => ({ ...c, ownPrices: prices.filter((p) => p.customerId === c.id).length }));
}

export async function getCustomer(db: Db, actor: Actor, customerId: string) {
  const [customer] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!customer) throw new NotFoundError("Customer not found.");
  await scopeForMoney(db, actor, customer.farmId, { entity: "customer", entityId: customer.id });
  const prices = await db.select().from(customerPrices).where(eq(customerPrices.customerId, customer.id));
  return { customer, prices: new Map(prices.map((p) => [p.productId, p.pricePencePerKg])) };
}

export type CustomerInput = {
  name: string;
  xeroContactName?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  town?: string | null;
  postcode?: string | null;
  notes?: string | null;
};

export function customerValues(input: CustomerInput) {
  const opt = (v: string | null | undefined, max = 200) => {
    const t = v?.trim();
    if (!t) return null;
    if (t.length > max) throw new ValidationError(`Keep each detail to ${max} characters.`);
    return t;
  };
  const email = opt(input.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError("Enter a valid email address.");
  return {
    name: cleanName(input.name, "the customer's name", 120),
    xeroContactName: opt(input.xeroContactName),
    contactName: opt(input.contactName),
    email,
    phone: opt(input.phone, 40),
    addressLine1: opt(input.addressLine1),
    addressLine2: opt(input.addressLine2),
    town: opt(input.town),
    postcode: opt(input.postcode, 12)?.toUpperCase() ?? null,
    notes: opt(input.notes, 2000),
  };
}

export async function createCustomer(db: Db, actor: Actor, input: CustomerInput & { farmId?: string }): Promise<Customer> {
  const farmId = await scopeForMoney(db, actor, input.farmId, { entity: "customer", action: "farm_data.create" });
  try {
    const [row] = await db.insert(customers).values({ ...customerValues(input), farmId, createdBy: actor.userId }).returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a customer with that name.");
    throw error;
  }
}

export async function updateCustomer(db: Db, actor: Actor, input: CustomerInput & { customerId: string; archived?: boolean }) {
  const { customer } = await getCustomer(db, actor, input.customerId);
  try {
    const [row] = await db
      .update(customers)
      .set({
        ...customerValues(input),
        archivedAt: input.archived === undefined ? customer.archivedAt : input.archived ? (customer.archivedAt ?? new Date()) : null,
      })
      .where(eq(customers.id, customer.id))
      .returning();
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("There is already a customer with that name.");
    throw error;
  }
}

/** Set (or with null, clear) a customer's own prices. Products not listed are left alone. */
export async function setCustomerPrices(
  db: Db,
  actor: Actor,
  input: { customerId: string; prices: { productId: string; pricePencePerKg: number | null }[] },
) {
  const { customer } = await getCustomer(db, actor, input.customerId);
  const farmProducts = await db.select({ id: products.id }).from(products).where(eq(products.farmId, customer.farmId));
  const allowed = new Set(farmProducts.map((p) => p.id));
  for (const { productId, pricePencePerKg } of input.prices) {
    if (!allowed.has(productId)) throw new NotFoundError("Product not found.");
    const price = checkPrice(pricePencePerKg);
    if (price === null) {
      await db.delete(customerPrices).where(and(eq(customerPrices.customerId, customer.id), eq(customerPrices.productId, productId)));
    } else {
      await db
        .insert(customerPrices)
        .values({ farmId: customer.farmId, customerId: customer.id, productId, pricePencePerKg: price, updatedBy: actor.userId })
        .onConflictDoUpdate({
          target: [customerPrices.customerId, customerPrices.productId],
          set: { pricePencePerKg: price, updatedBy: actor.userId, updatedAt: new Date() },
        });
    }
  }
}
