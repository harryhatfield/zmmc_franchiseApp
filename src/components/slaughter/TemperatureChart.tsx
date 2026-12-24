import { formatDateWithDay, formatTime } from "@/lib/format";
import { formatCelsius } from "@/lib/slaughter";
import { timeTicks } from "@/lib/slaughter-report";

type Point = { id: string; at: Date; temperatureC: number; over?: boolean };

const LEFT = 44;
const RIGHT = 18;
const TOP = 26;
const BOTTOM = 30;

/** Readings over time, with bird probes as diamonds and an optional limit line. Drawn on the server, so it prints. */
export function TemperatureChart({ label, readings, probes = [], limit, width = 580, height = 260 }: { label: string; readings: Point[]; probes?: Point[]; limit?: number; width?: number; height?: number }) {
  const all = [...readings, ...probes];
  if (!all.length) return null;
  const times = all.map((p) => p.at.getTime());
  // A single reading still needs some width around it.
  const pad = Math.max(...times) === Math.min(...times) ? 30 * 60_000 : 0;
  const from = Math.min(...times) - pad;
  const to = Math.max(...times) + pad;
  const values = [...all.map((p) => p.temperatureC), ...(limit === undefined ? [] : [limit])];
  const step = Math.max(...values) - Math.min(0, ...values) > 12 ? 4 : 2;
  const low = Math.floor(Math.min(0, ...values) / step) * step;
  const high = Math.ceil((Math.max(...values) + 0.5) / step) * step;
  const x = (ms: number) => LEFT + ((ms - from) / (to - from)) * (width - LEFT - RIGHT);
  const y = (v: number) => TOP + (1 - (v - low) / (high - low)) * (height - TOP - BOTTOM);
  const lines = Array.from({ length: (high - low) / step + 1 }, (_, i) => low + i * step);
  const highest = readings.reduce<Point | null>((a, p) => (!a || p.temperatureC > a.temperatureC ? p : a), null);
  // Written on the chart: the highest, and any over the limit after cooling, or else the latest.
  const over = readings.filter((p) => p.over);
  const named = new Set([highest, ...(over.length ? over : [readings.at(-1)])].map((p) => p?.id));
  const days = to - from > 20 * 3600_000;
  const anchor = (at: number) => (at > width - 40 ? "end" : at < LEFT + 24 ? "start" : "middle");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full">
      {lines.map((v) => (
        <g key={v}>
          <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} stroke="#d9d6cb" />
          <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" fontSize="13" className="fill-muted">
            {v}°
          </text>
        </g>
      ))}
      {timeTicks(from, to, width > 800 ? 10 : 7).map((t) => (
        <text key={t} x={x(t)} y={height - 8} textAnchor={anchor(x(t))} fontSize="13" className="fill-muted">
          {days ? `${formatDateWithDay(new Date(t)).slice(0, 3)} ` : ""}
          {formatTime(new Date(t))}
        </text>
      ))}
      {limit === undefined ? null : (
        <line x1={LEFT} x2={width - RIGHT} y1={y(limit)} y2={y(limit)} stroke="#a33a32" strokeWidth="2" strokeDasharray="6 4" />
      )}
      <polyline fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-teal" points={readings.map((p) => `${x(p.at.getTime())},${y(p.temperatureC)}`).join(" ")} />
      {readings.map((p) => (
        <circle key={p.id} cx={x(p.at.getTime())} cy={y(p.temperatureC)} r="5" stroke="#ffffff" strokeWidth="2" className="fill-teal">
          <title>{`${formatTime(p.at)}: ${formatCelsius(p.temperatureC)}`}</title>
        </circle>
      ))}
      {readings
        .filter((p) => named.has(p.id))
        .map((p) => (
          <text key={p.id} x={x(p.at.getTime())} y={y(p.temperatureC) - 11} textAnchor={anchor(x(p.at.getTime()))} fontSize="14" fontWeight="700" className="fill-ink">
            {p.temperatureC.toFixed(1)}
          </text>
        ))}
      {probes.map((p) => {
        const [cx, cy] = [x(p.at.getTime()), y(p.temperatureC)];
        return (
          <g key={p.id}>
            <path d={`M${cx} ${cy - 8}L${cx + 8} ${cy}L${cx} ${cy + 8}L${cx - 8} ${cy}Z`} strokeWidth="2" className="fill-gold stroke-teal">
              <title>{`${formatTime(p.at)}: bird probed at ${formatCelsius(p.temperatureC)}`}</title>
            </path>
            <text x={cx} y={cy + 24} textAnchor={anchor(cx)} fontSize="14" fontWeight="700" className="fill-ink">
              {p.temperatureC.toFixed(1)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
