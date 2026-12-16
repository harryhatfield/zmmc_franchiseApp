const LABELS = { ordered: "To pack", packed: "Packed", invoiced: "Invoiced", cancelled: "Cancelled" } as const;
const TONES = {
  ordered: "border border-teal text-teal",
  packed: "bg-teal text-cream",
  invoiced: "bg-gold/40 text-teal",
  cancelled: "bg-teal/10 text-muted line-through",
} as const;

export function OrderStatusBadge({ status }: { status: keyof typeof LABELS }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[status]}`}>{LABELS[status]}</span>;
}
