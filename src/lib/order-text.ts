/** "20 packed, 10 loose, feet, necks" for an order's lines. */
export function describeOrder(items: { kind: "whole_packed" | "whole_loose" | "extra"; productName: string; requestedBirds: number | null; requestedGrams: number | null }[]) {
  const parts: string[] = [];
  const packed = items.find((i) => i.kind === "whole_packed")?.requestedBirds;
  const loose = items.find((i) => i.kind === "whole_loose")?.requestedBirds;
  if (packed) parts.push(`${packed} packed`);
  if (loose) parts.push(`${loose} loose`);
  for (const i of items.filter((x) => x.kind === "extra")) {
    parts.push(i.requestedGrams ? `${i.productName.toLowerCase()} ${i.requestedGrams / 1000} kg` : i.productName.toLowerCase());
  }
  return parts.join(", ");
}
