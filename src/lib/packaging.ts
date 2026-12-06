/**
 * Packaging day rules: weights, order totals, invoice lines and the Xero CSV.
 * Pure functions (no database), so each is unit tested (packaging.test.ts).
 *
 * Units: weights in integer grams, money in integer pence, prices in pence per kg.
 */
import { addDays } from "./dates";

export type ProductKind = "whole_packed" | "whole_loose" | "extra";

export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = {
  whole_packed: "Packed",
  whole_loose: "Loose",
  extra: "Extra",
};

/** The two whole bird products every farm has, created with its price list. */
export const WHOLE_BIRD_PRODUCTS = [
  { kind: "whole_packed", name: "Whole chicken, packed", sortOrder: 0 },
  { kind: "whole_loose", name: "Whole chicken, loose", sortOrder: 1 },
] as const;

/** Extras offered when a farm sets up its price list. The owner can rename, add or switch them off. */
export const SUGGESTED_EXTRAS = ["Necks", "Feet", "Livers", "Hearts"] as const;

export const isWholeBird = (kind: ProductKind) => kind !== "extra";

/** Sensible limits, to catch a slipped decimal point. */
export const WEIGHT_LIMITS: Record<"bird" | "extra", { min: number; max: number }> = {
  bird: { min: 500, max: 8_000 },
  extra: { min: 1, max: 50_000 },
};

/**
 * A weight typed on the scale, in kg ("2.345", "2,345" or "2.3"), to grams.
 * Returns an error message instead when it is not a plausible weight for that product.
 */
export function parseWeightKg(input: string, kind: ProductKind): { grams: number } | { error: string } {
  const text = input.trim().replace(",", ".").replace(/\s*kg$/i, "");
  if (!/^\d{1,3}(\.\d{1,3})?$|^\.\d{1,3}$/.test(text)) return { error: "Enter the weight in kg, for example 2.35." };
  const grams = Math.round(Number(text) * 1000);
  const limits = WEIGHT_LIMITS[isWholeBird(kind) ? "bird" : "extra"];
  if (grams < limits.min || grams > limits.max) {
    return {
      error: isWholeBird(kind)
        ? `A bird should weigh between ${limits.min / 1000} and ${limits.max / 1000} kg. Check the number.`
        : `An extra should weigh between 0.001 and ${limits.max / 1000} kg. Check the number.`,
    };
  }
  return { grams };
}

/** Grams to kg with three decimals for entry lists and exports, e.g. "2.345". */
export function gramsToKg(grams: number): string {
  return (grams / 1000).toFixed(3);
}

export type WeightStats = { count: number; totalGrams: number; averageGrams: number; minGrams: number; maxGrams: number };

export function weightStats(weights: readonly number[]): WeightStats {
  if (weights.length === 0) return { count: 0, totalGrams: 0, averageGrams: 0, minGrams: 0, maxGrams: 0 };
  let total = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const w of weights) {
    total += w;
    if (w < min) min = w;
    if (w > max) max = w;
  }
  return { count: weights.length, totalGrams: total, averageGrams: Math.round(total / weights.length), minGrams: min, maxGrams: max };
}

/** Weight times price per kg, to the nearest penny. */
export function lineAmountPence(grams: number, pricePencePerKg: number): number {
  return Math.round((grams * pricePencePerKg) / 1000);
}

export type PricedProduct = { id: string; kind: ProductKind; name: string; sortOrder: number; pricePencePerKg: number | null };

export type InvoiceLineDraft = {
  productId: string;
  description: string;
  birds: number | null;
  grams: number;
  pricePencePerKg: number;
  amountPence: number;
  sortOrder: number;
};

/**
 * Invoice lines for a packed order: one per product weighed, with the customer's price
 * where it has one, otherwise the farm's. Throws a readable error when a price is missing.
 */
export function buildInvoiceLines(
  weights: readonly { productId: string; weightGrams: number }[],
  products: readonly PricedProduct[],
  customerPrices: ReadonlyMap<string, number>,
): InvoiceLineDraft[] {
  const byProduct = new Map<string, number[]>();
  for (const w of weights) byProduct.set(w.productId, [...(byProduct.get(w.productId) ?? []), w.weightGrams]);
  const lines: InvoiceLineDraft[] = [];
  for (const product of [...products].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))) {
    const list = byProduct.get(product.id);
    if (!list?.length) continue;
    const price = customerPrices.get(product.id) ?? product.pricePencePerKg;
    if (price === null || price === undefined) throw new Error(`There is no price for ${product.name}. Set one in the price list.`);
    const stats = weightStats(list);
    const birds = isWholeBird(product.kind) ? stats.count : null;
    lines.push({
      productId: product.id,
      description: birds === null ? product.name : `${product.name}: ${birds} ${birds === 1 ? "bird" : "birds"}`,
      birds,
      grams: stats.totalGrams,
      pricePencePerKg: price,
      amountPence: lineAmountPence(stats.totalGrams, price),
      sortOrder: lines.length,
    });
  }
  return lines;
}

export function invoiceNumber(prefix: string | null, n: number): string {
  return `${prefix ?? ""}${n}`;
}

export function dueDate(invoiceDate: string, termsDays: number): string {
  return addDays(invoiceDate, termsDays);
}

/** Xero's sales invoice import columns, in Xero's order (29). Starred columns are required by Xero. */
export const XERO_COLUMNS = [
  "*ContactName",
  "EmailAddress",
  "POAddressLine1",
  "POAddressLine2",
  "POAddressLine3",
  "POAddressLine4",
  "POCity",
  "PORegion",
  "POPostalCode",
  "POCountry",
  "*InvoiceNumber",
  "Reference",
  "*InvoiceDate",
  "*DueDate",
  "Total",
  "InventoryItemCode",
  "*Description",
  "*Quantity",
  "*UnitAmount",
  "Discount",
  "*AccountCode",
  "*TaxType",
  "TaxAmount",
  "TrackingName1",
  "TrackingOption1",
  "TrackingName2",
  "TrackingOption2",
  "Currency",
  "BrandingTheme",
] as const;

/** Chicken is zero-rated for VAT. Xero's name for the UK zero-rated sales rate. */
export const XERO_ZERO_RATED = "Zero Rated Income";

export type XeroInvoice = {
  contactName: string;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  town: string | null;
  postcode: string | null;
  number: string;
  reference: string | null;
  invoiceDate: string;
  dueDate: string;
  lines: { description: string; grams: number; pricePencePerKg: number }[];
};

function xeroDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function csvCell(value: string): string {
  // Guard against spreadsheet formulas, then quote when needed.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The Xero sales invoice import file: one row per invoice line. Quantity is the weight in kg
 * (three decimals) and the unit amount the price per kg, so Xero works out the same line totals.
 */
export function xeroInvoiceCsv(invoices: readonly XeroInvoice[], accountCode: string): string {
  const rows: string[][] = [[...XERO_COLUMNS]];
  for (const inv of invoices) {
    for (const line of inv.lines) {
      const row: Record<(typeof XERO_COLUMNS)[number], string> = Object.fromEntries(XERO_COLUMNS.map((c) => [c, ""])) as never;
      row["*ContactName"] = inv.contactName;
      row.EmailAddress = inv.email ?? "";
      row.POAddressLine1 = inv.addressLine1 ?? "";
      row.POAddressLine2 = inv.addressLine2 ?? "";
      row.POCity = inv.town ?? "";
      row.POPostalCode = inv.postcode ?? "";
      row.POCountry = inv.addressLine1 ? "United Kingdom" : "";
      row["*InvoiceNumber"] = inv.number;
      row.Reference = inv.reference ?? "";
      row["*InvoiceDate"] = xeroDate(inv.invoiceDate);
      row["*DueDate"] = xeroDate(inv.dueDate);
      row["*Description"] = line.description;
      row["*Quantity"] = gramsToKg(line.grams);
      row["*UnitAmount"] = (line.pricePencePerKg / 100).toFixed(2);
      row["*AccountCode"] = accountCode;
      row["*TaxType"] = XERO_ZERO_RATED;
      row.Currency = "GBP";
      rows.push(XERO_COLUMNS.map((c) => row[c]));
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Price typed in pounds per kg ("6.50") to pence per kg. */
export function parsePricePerKg(input: string): number | null | { error: string } {
  const text = input.trim().replace(/^£/, "");
  if (text === "") return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(text)) return { error: "Enter the price in pounds per kg, for example 6.50." };
  return Math.round(Number(text) * 100);
}
