import { gramsToKg } from "@/lib/packaging";

type Row = { productId: string; name: string; count: number; totalGrams: number; averageGrams: number; minGrams: number; maxGrams: number; kind: string };

/** Count, total, average and range per product. */
export function WeightSummary({ rows, caption }: { rows: Row[]; caption: string }) {
  if (rows.length === 0) return <p className="text-muted">Nothing weighed yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-base tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-sm text-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">
              Product
            </th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">
              Count
            </th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">
              kg
            </th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">
              Average
            </th>
            <th scope="col" className="hidden py-1 text-right font-medium sm:table-cell">
              Range
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.productId} className="border-t border-teal/10">
              <th scope="row" className="py-2 pr-3 font-medium">
                {r.name}
              </th>
              <td className="py-2 pr-3 text-right">{r.count}</td>
              <td className="py-2 pr-3 text-right">{gramsToKg(r.totalGrams)}</td>
              <td className="py-2 pr-3 text-right">{gramsToKg(r.averageGrams)}</td>
              <td className="hidden py-2 text-right text-sm sm:table-cell">
                {gramsToKg(r.minGrams)} to {gramsToKg(r.maxGrams)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
