"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { parsePricePerKg } from "@/lib/packaging";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  addExtraProduct,
  createCustomer,
  listProducts,
  setCustomerPrices,
  updateCustomer,
  updateInvoiceSettings,
  updateProduct,
} from "@/server/data";
import { requireFarmUser } from "@/server/session";

function price(value: string | undefined, label: string): number | null {
  const parsed = parsePricePerKg(value ?? "");
  if (parsed !== null && typeof parsed === "object") throw new PriceError(`${label}: ${parsed.error}`);
  return parsed;
}
class PriceError extends Error {}

/** The whole price list in one form: name, price and (for extras) on or off, per product. */
export async function savePriceListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const db = getDb();
  const form = formObject(formData);
  try {
    const list = await listProducts(db, user, { farmId: user.farmId, includeInactive: true });
    for (const p of list) {
      const name = form[`name_${p.id}`] ?? p.name;
      await updateProduct(db, user, {
        productId: p.id,
        name,
        pricePencePerKg: price(form[`price_${p.id}`], name),
        active: formData.get(`active_${p.id}`) === "on",
      });
    }
  } catch (error) {
    if (error instanceof PriceError) return { error: error.message };
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Price list saved." };
}

export async function addExtraAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  try {
    if (!form.name) return { error: "Enter a name for the extra, for example Necks." };
    await addExtraProduct(getDb(), user, { farmId: user.farmId, name: form.name, pricePencePerKg: price(form.price, form.name) });
  } catch (error) {
    if (error instanceof PriceError) return { error: error.message };
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Extra added." };
}

const settingsSchema = z.object({
  invoicePrefix: z.string().optional(),
  nextInvoiceNumber: z.coerce.number({ error: "Enter the next invoice number." }).int("Enter a whole number."),
  xeroSalesAccountCode: z.string({ error: "Enter the Xero sales account code, for example 200." }),
  paymentTermsDays: z.coerce.number({ error: "Enter the payment terms in days." }).int("Enter a whole number of days."),
});

export async function saveInvoiceSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = settingsSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateInvoiceSettings(getDb(), user, { farmId: user.farmId, ...parsed.data, invoicePrefix: parsed.data.invoicePrefix ?? null });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Invoice settings saved." };
}

const customerSchema = z.object({
  name: z.string({ error: "Enter the customer's name." }),
  xeroContactName: z.string().optional(),
  contactName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  town: z.string().optional(),
  postcode: z.string().optional(),
  notes: z.string().optional(),
});

export async function createCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const parsed = customerSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let id: string;
  try {
    id = (await createCustomer(getDb(), user, { ...parsed.data, farmId: user.farmId })).id;
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/sales/customers/${id}?created=1`);
}

export async function updateCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const customerId = z.uuid().safeParse(form.customerId);
  const parsed = customerSchema.safeParse(form);
  if (!customerId.success) return { error: "Customer not found." };
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateCustomer(getDb(), user, { ...parsed.data, customerId: customerId.data, archived: formData.get("archived") === "on" });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Customer saved." };
}

/** The customer's own prices: blank means use the farm price list. */
export async function saveCustomerPricesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireFarmUser();
  const form = formObject(formData);
  const customerId = z.uuid().safeParse(form.customerId);
  if (!customerId.success) return { error: "Customer not found." };
  const db = getDb();
  try {
    const list = await listProducts(db, user, { farmId: user.farmId, includeInactive: true });
    await setCustomerPrices(db, user, {
      customerId: customerId.data,
      prices: list.map((p) => ({ productId: p.id, pricePencePerKg: price(form[`price_${p.id}`], p.name) })),
    });
  } catch (error) {
    if (error instanceof PriceError) return { error: error.message };
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Prices saved." };
}
