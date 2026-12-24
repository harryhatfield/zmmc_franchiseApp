"use client";

import { useState } from "react";
import { formatDateWithDay, formatTime } from "@/lib/format";
import { LOG_STAGES, type LogEntry, isLate } from "@/lib/slaughter-report";

const when = (at: string) => `${formatDateWithDay(at).slice(0, 3)} ${formatTime(at)}`;
const FLAGGED = "Problems and corrections";

/** Every entry of the day in the order it happened, filtered by stage. */
export function ReportLog({ log }: { log: LogEntry[] }) {
  const stages = LOG_STAGES.filter((s) => log.some((e) => e.stage === s));
  const [show, setShow] = useState<string>("Everything");
  const shown = log.filter((e) => show === "Everything" || (show === FLAGGED ? e.flag : e.stage === show));
  return (
    <>
      <div role="group" aria-label="Show entries from" className="flex flex-wrap gap-2">
        {["Everything", ...stages, FLAGGED].map((label) => (
          <button
            key={label}
            type="button"
            aria-pressed={show === label}
            onClick={() => setShow(label)}
            className={`min-h-12 rounded-md border px-4 font-semibold ${show === label ? "border-teal bg-teal text-cream" : "border-teal/40 bg-white text-teal"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="my-3 text-sm text-muted">
        {shown.length} {shown.length === 1 ? "entry" : "entries"} shown
      </p>
      <div className="max-h-[70vh] overflow-auto rounded-lg border border-teal/15 bg-white">
        <LogTable log={shown} />
      </div>
    </>
  );
}

export function LogTable({ log }: { log: LogEntry[] }) {
  return (
    <table className="w-full min-w-[640px] text-left text-sm tabular-nums print:min-w-0 print:text-xs">
      <thead className="sticky top-0 border-b-2 border-teal bg-white text-muted print:static">
        <tr>
          {["Happened", "Stage", "What was recorded", "Temperature", "Who", "Saved"].map((h) => (
            <th key={h} scope="col" className="px-3 py-2 font-semibold print:px-1 print:py-1">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {log.map((e) => (
          <tr key={e.id} className={`break-inside-avoid border-b border-teal/15 align-top *:px-3 *:py-2 print:*:px-1 print:*:py-0.5 ${e.flag ? "bg-red-50" : ""}`}>
            <td className="whitespace-nowrap font-semibold">{when(e.at)}</td>
            <td className="whitespace-nowrap">{e.stage}</td>
            <td>
              {e.flag ? <strong className="text-red-900">{e.flag === "problem" ? "Check: " : "Corrected: "}</strong> : null}
              {e.what}
            </td>
            <td className="whitespace-nowrap font-semibold">{e.temperature}</td>
            <td className="whitespace-nowrap">{e.who}</td>
            <td className={`whitespace-nowrap ${isLate(e) ? "font-semibold" : "text-muted"}`}>{when(e.saved).slice(isLate(e) ? 0 : 4)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
