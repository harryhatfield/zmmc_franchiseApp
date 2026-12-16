import { describe, expect, it } from "vitest";
import {
  XERO_COLUMNS,
  buildInvoiceLines,
  dueDate,
  invoiceNumber,
  lineAmountPence,
  parsePricePerKg,
  parseWeightKg,
  weightStats,
  xeroInvoiceCsv,
} from "./packaging";

describe("parseWeightKg", () => {
  it("reads kg with a point or comma", () => {
    expect(parseWeightKg("2.345", "whole_packed")).toEqual({ grams: 2345 });
    expect(parseWeightKg("2,3", "whole_loose")).toEqual({ grams: 2300 });
    expect(parseWeightKg(" 3 kg", "whole_packed")).toEqual({ grams: 3000 });
    expect(parseWeightKg(".25", "extra")).toEqual({ grams: 250 });
  });
  it("refuses slipped decimals and rubbish", () => {
    expect(parseWeightKg("23.45", "whole_packed")).toHaveProperty("error");
    expect(parseWeightKg("0.2", "whole_packed")).toHaveProperty("error");
    expect(parseWeightKg("2345", "whole_packed")).toHaveProperty("error");
    expect(parseWeightKg("abc", "whole_packed")).toHaveProperty("error");
    expect(parseWeightKg("", "extra")).toHaveProperty("error");
    expect(parseWeightKg("51", "extra")).toHaveProperty("error");
  });
});

describe("weightStats", () => {
  it("totals, averages and finds the range", () => {
    expect(weightStats([2100, 2400, 2350])).toEqual({ count: 3, totalGrams: 6850, averageGrams: 2283, minGrams: 2100, maxGrams: 2400 });
    expect(weightStats([])).toEqual({ count: 0, totalGrams: 0, averageGrams: 0, minGrams: 0, maxGrams: 0 });
  });
});

describe("invoice lines", () => {
  const products = [
    { id: "p", kind: "whole_packed" as const, name: "Whole chicken, packed", sortOrder: 0, pricePencePerKg: 750 },
    { id: "l", kind: "whole_loose" as const, name: "Whole chicken, loose", sortOrder: 1, pricePencePerKg: 700 },
    { id: "f", kind: "extra" as const, name: "Feet", sortOrder: 2, pricePencePerKg: 150 },
    { id: "n", kind: "extra" as const, name: "Necks", sortOrder: 3, pricePencePerKg: null },
  ];
  it("rounds weight times price to the penny", () => {
    expect(lineAmountPence(2345, 750)).toBe(1759); // 17.5875
    expect(lineAmountPence(1000, 699)).toBe(699);
  });
  it("makes one line per product weighed, using customer prices first", () => {
    const lines = buildInvoiceLines(
      [
        { productId: "l", weightGrams: 2000 },
        { productId: "p", weightGrams: 2345 },
        { productId: "p", weightGrams: 2655 },
        { productId: "f", weightGrams: 1500 },
      ],
      products,
      new Map([["p", 800]]),
    );
    expect(lines.map((l) => [l.description, l.birds, l.grams, l.pricePencePerKg, l.amountPence])).toEqual([
      ["Whole chicken, packed: 2 birds", 2, 5000, 800, 4000],
      ["Whole chicken, loose: 1 bird", 1, 2000, 700, 1400],
      ["Feet", null, 1500, 150, 225],
    ]);
  });
  it("refuses a product with no price", () => {
    expect(() => buildInvoiceLines([{ productId: "n", weightGrams: 500 }], products, new Map())).toThrow(/no price for Necks/);
  });
});

describe("invoice numbers and dates", () => {
  it("joins the prefix and number, and adds the terms", () => {
    expect(invoiceNumber("BB-", 1043)).toBe("BB-1043");
    expect(invoiceNumber(null, 7)).toBe("7");
    expect(dueDate("2027-04-14", 14)).toBe("2027-04-28");
  });
});

describe("parsePricePerKg", () => {
  it("reads pounds per kg", () => {
    expect(parsePricePerKg("6.50")).toBe(650);
    expect(parsePricePerKg("£7")).toBe(700);
    expect(parsePricePerKg("")).toBeNull();
    expect(parsePricePerKg("6.505")).toHaveProperty("error");
  });
});

describe("xeroInvoiceCsv", () => {
  it("writes Xero's 29 columns, one row per line, zero-rated", () => {
    const csv = xeroInvoiceCsv(
      [
        {
          contactName: 'Smith, "The" Butchers',
          email: "orders@example.com",
          addressLine1: "1 High St",
          addressLine2: null,
          town: "Newbury",
          postcode: "RG14 1AA",
          number: "BB-1043",
          reference: "=PO 55",
          invoiceDate: "2027-04-14",
          dueDate: "2027-04-28",
          lines: [
            { description: "Whole chicken, packed: 2 birds", grams: 5000, pricePencePerKg: 800 },
            { description: "Feet", grams: 1500, pricePencePerKg: 150 },
          ],
        },
      ],
      "200",
    );
    const rows = csv.trim().split("\r\n");
    expect(XERO_COLUMNS).toHaveLength(29);
    expect(rows).toHaveLength(3);
    expect(rows[0].split(",")).toHaveLength(29);
    expect(rows[1]).toBe(
      `"Smith, ""The"" Butchers",orders@example.com,1 High St,,,,Newbury,,RG14 1AA,United Kingdom,BB-1043,'=PO 55,14/04/2027,28/04/2027,,,"Whole chicken, packed: 2 birds",5.000,8.00,,200,Zero Rated Income,,,,,,GBP,`,
    );
    expect(rows[2]).toContain(",Feet,1.500,1.50,,200,Zero Rated Income,");
  });
});
