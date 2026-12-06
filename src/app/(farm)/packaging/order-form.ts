import "server-only";
import { getDb } from "@/db/client";
import { type OrderItemInput, listProducts } from "@/server/data";
import type { FarmPortalUser } from "@/server/session";

/** Order lines from the form: birds_<id> for whole birds, extra_<id> (and kg_<id>) for extras. */
export async function itemsFrom(formData: FormData, farmId: string, user: FarmPortalUser) {
  const list = await listProducts(getDb(), user, { farmId, includeInactive: true });
  const items: OrderItemInput[] = [];
  for (const p of list) {
    if (p.kind === "extra") {
      if (formData.get(`extra_${p.id}`) !== "on") continue;
      const kg = String(formData.get(`kg_${p.id}`) ?? "").trim().replace(",", ".");
      if (kg && !/^\d{1,4}(\.\d{1,3})?$/.test(kg)) return { error: `Enter the ${p.name.toLowerCase()} wanted in kg, or leave it blank.` };
      items.push({ productId: p.id, requestedGrams: kg ? Math.round(Number(kg) * 1000) : null });
    } else {
      const birds = String(formData.get(`birds_${p.id}`) ?? "").trim();
      if (!birds) continue;
      if (!/^\d{1,5}$/.test(birds)) return { error: `Enter the number of ${p.name.toLowerCase()} birds as a whole number.` };
      items.push({ productId: p.id, requestedBirds: Number(birds) });
    }
  }
  return { items };
}

