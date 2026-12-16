import type { CostCategory } from "@/db/schema/enums";

export const COST_CATEGORIES: CostCategory[] = ["chicks", "feed", "bedding", "vet", "packaging", "processing", "labour", "delivery"];

export const COST_LABELS: Record<CostCategory, string> = {
  chicks: "Chicks",
  feed: "Feed",
  bedding: "Bedding",
  vet: "Vet and medicine",
  packaging: "Packaging",
  processing: "Processing",
  labour: "Labour",
  delivery: "Delivery",
};

export const COST_HINTS: Record<CostCategory, string> = {
  chicks: "Day-old chicks",
  feed: "Feed",
  bedding: "Straw, shavings",
  vet: "Vet visits, medicine",
  packaging: "Bags, labels, crates, ice",
  processing: "Gas, electric, consumables for the container",
  labour: "Wages, contractors",
  delivery: "Fuel, delivery costs",
};

/** Which bird count a category's standard cost applies to. */
export const COST_BASIS: Record<CostCategory, "placed" | "slaughtered"> = {
  chicks: "placed",
  feed: "placed",
  bedding: "placed",
  vet: "placed",
  packaging: "slaughtered",
  processing: "slaughtered",
  labour: "slaughtered",
  delivery: "slaughtered",
};

export const BASIS_LABELS = { placed: "per chick placed", slaughtered: "per bird slaughtered" } as const;

/** Budget in pence: a standard (hundredths of a penny per bird) times a number of birds, rounded. */
export function budgetPence(centipencePerBird: number, birds: number): number {
  return Math.round((centipencePerBird * birds) / 100);
}

/** "£1.25" from hundredths of a penny (12500), keeping fractions of a penny ("£0.015" for 150). */
export function formatPerBird(centipence: number): string {
  const pounds = centipence / 10_000;
  const digits = centipence % 100 === 0 ? 2 : 4;
  return `£${pounds.toFixed(digits).replace(/0+$/, "").replace(/\.(\d)$/, ".$10").replace(/\.$/, ".00")}`;
}

/** Parse "1.25" or "£1.25" (pounds per bird) into hundredths of a penny, or an error. */
export function parsePerBird(text: string | undefined | null): number | { error: string } {
  const t = (text ?? "").trim().replace(/^£/, "");
  if (t === "") return 0;
  if (!/^\d{1,4}(\.\d{1,4})?$/.test(t)) return { error: "Enter pounds per bird, such as 1.25." };
  return Math.round(Number(t) * 10_000);
}

/** Parse "12.50" or "£1,234.50" into pence, or an error. */
export function parsePounds(text: string | undefined | null): number | { error: string } {
  const t = (text ?? "").trim().replace(/^£/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return { error: "Enter the amount in pounds, such as 125.50." };
  const pence = Math.round(Number(t) * 100);
  if (pence <= 0) return { error: "Enter an amount above zero." };
  return pence;
}
