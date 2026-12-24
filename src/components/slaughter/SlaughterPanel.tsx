"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { correctBirdAction, removeSlaughterRecordAction } from "@/app/(farm)/slaughter/actions";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { formatTime } from "@/lib/format";
import {
  FRIDGE_LIMIT_C,
  UNFIT_REASONS,
  UNFIT_REASON_LABELS,
  type UnfitReason,
  formatCelsius,
  formatMinutes,
  fridgeStatus,
  parseTemperature,
  slaughterSummary,
} from "@/lib/slaughter";

export type BirdRecord = { kind: "bird"; id: string; slaughteredAt: string; fit: boolean; unfitReason: UnfitReason | null; unfitNote: string | null };
export type ChillRecord = { kind: "chill"; id: string; birds: number; chilledAt: string };
export type ReadingRecord = { kind: "reading"; id: string; readAt: string; temperatureC: number; note: string | null };
type SlaughterRecord = BirdRecord | ChillRecord | ReadingRecord;

const BIRD_REMOVE_REASONS = ["Tapped twice", "Tapped by mistake"] as const;
const OTHER_REMOVE_REASONS = ["Typed wrong", "Entered twice"] as const;

const timeOf = (r: SlaughterRecord) => (r.kind === "bird" ? r.slaughteredAt : r.kind === "chill" ? r.chilledAt : r.readAt);
const byTime = (a: SlaughterRecord, b: SlaughterRecord) => timeOf(a).localeCompare(timeOf(b));

/**
 * The slaughter day screen: a tap per bird, birds into the fridge, fridge temperatures.
 * Like the weighing screen, it never refreshes the page itself (a failed refresh on a weak signal
 * reloads the page). Records are kept on the phone until the server confirms them; ids are made
 * here, so a resend is stored once.
 */
export function SlaughterPanel({
  dayId,
  saved,
  rejectedLater,
  finished,
  editable,
}: {
  dayId: string;
  saved: SlaughterRecord[];
  /** Birds that passed the cones and were rejected at evisceration. */
  rejectedLater: number;
  finished: boolean;
  editable: boolean;
}) {
  const storageKey = `zmmc-slaughter-${dayId}`;
  const [pending, setPending] = useState<SlaughterRecord[]>([]);
  const [justSaved, setJustSaved] = useState<SlaughterRecord[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  // Birds changed between fit and unfit: old id to the new record.
  const [replaced, setReplaced] = useState<Map<string, BirdRecord>>(() => new Map());
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unfitOpen, setUnfitOpen] = useState(false);
  const [unfitReason, setUnfitReason] = useState<UnfitReason | null>(null);
  const [unfitNote, setUnfitNote] = useState("");
  const [chillBirds, setChillBirds] = useState("");
  const [temperature, setTemperature] = useState("");
  const [readingNote, setReadingNote] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sending = useRef(false);
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as SlaughterRecord[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage once after hydration
      if (stored.length) setPending(stored);
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey]);

  const readQueue = useCallback((): SlaughterRecord[] => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "[]") as SlaughterRecord[];
    } catch {
      return [];
    }
  }, [storageKey]);

  const persist = useCallback(
    (list: SlaughterRecord[]) => {
      if (list.length) localStorage.setItem(storageKey, JSON.stringify(list));
      else localStorage.removeItem(storageKey);
    },
    [storageKey],
  );

  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      for (let queue = readQueue(); queue.length > 0; queue = readQueue()) {
        inFlight.current = new Set(queue.map((q) => q.id));
        const body = {
          slaughterDayId: dayId,
          birds: queue
            .filter((q): q is BirdRecord => q.kind === "bird")
            .map(({ id, slaughteredAt, fit, unfitReason, unfitNote }) => ({ id, slaughteredAt, fit, unfitReason, unfitNote })),
          chills: queue.filter((q): q is ChillRecord => q.kind === "chill").map(({ id, birds, chilledAt }) => ({ id, birds, chilledAt })),
          readings: queue.filter((q): q is ReadingRecord => q.kind === "reading").map(({ id, readAt, temperatureC, note }) => ({ id, readAt, temperatureC, note })),
        };
        const response = await fetch("/api/slaughter/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = (await response.json()) as { stored?: string[]; alerts?: string[]; error?: string };
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.alerts?.length) setNotice("Fridge alert sent: the farm owner and ZMMC have been emailed.");
        const stored = new Set(result.stored ?? []);
        if (stored.size === 0) return;
        const sent = queue.filter((q) => stored.has(q.id));
        setJustSaved((prev) => [...prev, ...sent.filter((x) => !prev.some((p) => p.id === x.id))]);
        const left = readQueue().filter((p) => !stored.has(p.id));
        persist(left);
        setPending(left);
        setOffline(false);
      }
    } catch {
      setOffline(true);
    } finally {
      sending.current = false;
      inFlight.current = new Set();
    }
  }, [dayId, persist, readQueue]);

  useEffect(() => {
    if (pending.length === 0) return;
    const timer = setInterval(flush, 5000);
    window.addEventListener("online", flush);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flush);
    };
  }, [flush, pending.length]);

  const all = useMemo(() => {
    const ids = new Set(saved.map((s) => s.id));
    const confirmed = [...saved, ...justSaved.filter((j) => !ids.has(j.id))]
      .filter((r) => !removed.has(r.id))
      .map((r) => (r.kind === "bird" && replaced.has(r.id) ? replaced.get(r.id)! : r));
    return [...confirmed, ...pending].sort(byTime);
  }, [saved, justSaved, removed, replaced, pending]);

  const birds = all.filter((r): r is BirdRecord => r.kind === "bird");
  const chills = all.filter((r): r is ChillRecord => r.kind === "chill");
  const readings = all.filter((r): r is ReadingRecord => r.kind === "reading");
  const summary = slaughterSummary(birds);
  const toChill = summary.fit - rejectedLater;
  const chilled = chills.reduce((sum, c) => sum + c.birds, 0);
  const fridge = fridgeStatus(readings);
  const pendingIds = new Set(pending.map((p) => p.id));
  const overdue = fridge.nextDueAt ? now > fridge.nextDueAt.getTime() : false;

  function queue(record: SlaughterRecord) {
    const next = [...readQueue(), record];
    persist(next);
    setPending(next);
    setError(null);
    queueMicrotask(flush);
  }

  function addBird(fit: boolean) {
    if (!fit) {
      if (!unfitReason) {
        setError("Choose why the bird is unfit.");
        return;
      }
      if (unfitReason === "other" && !unfitNote.trim()) {
        setError("Add a note saying why the bird is unfit.");
        return;
      }
    }
    queue({
      kind: "bird",
      id: crypto.randomUUID(),
      slaughteredAt: new Date().toISOString(),
      fit,
      unfitReason: fit ? null : unfitReason,
      unfitNote: fit ? null : unfitNote.trim() || null,
    });
    setUnfitOpen(false);
    setUnfitReason(null);
    setUnfitNote("");
  }

  function addChill(event: React.FormEvent) {
    event.preventDefault();
    const n = chillBirds.trim();
    if (!/^\d{1,4}$/.test(n) || Number(n) < 1) {
      setError("Enter how many birds went into the fridge.");
      return;
    }
    queue({ kind: "chill", id: crypto.randomUUID(), birds: Number(n), chilledAt: new Date().toISOString() });
    setChillBirds("");
  }

  function addReading(event: React.FormEvent) {
    event.preventDefault();
    const parsed = parseTemperature(temperature);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    queue({ kind: "reading", id: crypto.randomUUID(), readAt: new Date().toISOString(), temperatureC: parsed.celsius, note: readingNote.trim() || null });
    setTemperature("");
    setReadingNote("");
  }

  async function remove(record: SlaughterRecord, reason: string) {
    if (inFlight.current.has(record.id)) {
      setError("That is still being saved. Try again in a moment.");
      return;
    }
    if (pendingIds.has(record.id)) {
      // Never reached the server, so it is not yet a record: just drop it.
      const next = readQueue().filter((p) => p.id !== record.id);
      persist(next);
      setPending(next);
    } else {
      if (!navigator.onLine) {
        setError("No signal: remove it once you have signal again.");
        return;
      }
      const result = await removeSlaughterRecordAction(record.kind, record.id, reason);
      if (result.error) {
        setError(result.error);
        return;
      }
      setRemoved((prev) => new Set(prev).add(record.id));
    }
    setRemoving(null);
  }

  async function markFit(bird: BirdRecord, fit: boolean, reason: UnfitReason | null) {
    if (pendingIds.has(bird.id) || inFlight.current.has(bird.id)) {
      setError("That bird is still being saved. Try again in a moment.");
      return;
    }
    if (reason === "other") {
      setError("For Other, remove the bird and tap Unfit bird again with a note.");
      return;
    }
    const result = await correctBirdAction({ birdId: bird.id, fit, unfitReason: reason });
    if (result.error || !result.id) {
      setError(result.error ?? "That bird could not be changed.");
      return;
    }
    setReplaced((prev) => new Map(prev).set(bird.id, { ...bird, id: result.id!, fit, unfitReason: reason, unfitNote: null }));
    setRemoving(null);
    setError(null);
  }

  const canTap = editable && !finished;
  const recentBirds = [...birds].reverse().slice(0, 8);

  return (
    <div className="space-y-8">
      {error ? (
        <p role="alert" className="rounded-md border border-red-800/30 bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-md border border-red-800/30 bg-red-50 px-3 py-2 font-semibold text-red-900">
          {notice}
        </p>
      ) : null}
      {pending.length ? (
        <p aria-live="polite" className={`rounded-md px-3 py-2 text-sm font-semibold ${offline ? "bg-gold/40 text-teal" : "bg-teal/10 text-muted"}`}>
          {offline ? `${pending.length} waiting for signal, kept on this phone` : `Saving ${pending.length}`}
        </p>
      ) : null}

      <section aria-labelledby="birds-heading" className="space-y-4">
        <h2 id="birds-heading" className="font-serif text-2xl font-semibold text-teal">
          Birds
        </h2>
        <p aria-live="polite" className="text-lg">
          <strong className="text-3xl tabular-nums">{summary.total}</strong> {summary.total === 1 ? "bird" : "birds"} · {summary.fit} fit ·{" "}
          <span className={summary.unfit ? "font-semibold text-red-900" : ""}>{summary.unfit} unfit</span>
          {rejectedLater ? ` · ${rejectedLater} of the fit birds rejected later, at evisceration` : ""}
        </p>
        <p className="text-sm text-muted">
          {summary.firstAt ? `First bird ${formatTime(summary.firstAt)}` : "No birds yet"}
          {summary.lastAt && summary.total > 1 ? ` · last ${formatTime(summary.lastAt)} · ${formatMinutes(summary.minutes ?? 0)}` : ""}
        </p>
        {summary.byReason.length ? (
          <ul className="text-sm">
            {summary.byReason.map((r) => (
              <li key={r.reason}>
                {UNFIT_REASON_LABELS[r.reason]}: {r.count}
              </li>
            ))}
          </ul>
        ) : null}

        {canTap ? (
          unfitOpen ? (
            <div className="space-y-3 rounded-lg border border-red-800/30 bg-red-50/50 p-3">
              <p id="unfit-label" className="font-semibold">
                Why is the bird unfit?
              </p>
              <div role="radiogroup" aria-labelledby="unfit-label" className="grid grid-cols-2 gap-2">
                {UNFIT_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={unfitReason === r}
                    onClick={() => setUnfitReason(r)}
                    className={`min-h-12 rounded-md border px-3 text-left text-sm font-semibold ${unfitReason === r ? "border-red-900 bg-red-900 text-white" : "border-red-800/30 bg-white text-red-900"}`}
                  >
                    {UNFIT_REASON_LABELS[r]}
                  </button>
                ))}
              </div>
              <div>
                <label htmlFor="unfit-note" className={labelClass}>
                  Note about the bird {unfitReason === "other" ? "" : "(optional)"}
                </label>
                <input id="unfit-note" value={unfitNote} onChange={(e) => setUnfitNote(e.target.value)} maxLength={500} className={inputClass} />
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => addBird(false)} className="min-h-12 flex-1 rounded-md bg-red-900 px-4 font-semibold text-white">
                  Save unfit bird
                </button>
                <button type="button" onClick={() => setUnfitOpen(false)} className={secondaryButtonClass}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-3">
              <button type="button" onClick={() => addBird(true)} className="min-h-24 flex-[2] rounded-lg bg-teal text-3xl font-semibold text-cream active:bg-teal/80">
                Bird
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnfitOpen(true);
                  setError(null);
                }}
                className="min-h-24 flex-1 rounded-lg border-2 border-red-900 bg-white text-lg font-semibold text-red-900"
              >
                Unfit bird
              </button>
            </div>
          )
        ) : finished ? (
          <p className="text-muted">Slaughter is finished for this day.</p>
        ) : null}

        {recentBirds.length ? (
          <div>
            <h3 className="mb-2 text-lg font-semibold">Latest birds</h3>
            <ol className="divide-y divide-teal/10 rounded-md border border-teal/15 bg-white" aria-label="Latest birds">
              {recentBirds.map((b, i) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="mr-3 text-sm text-muted tabular-nums">{summary.total - i}.</span>
                    <span className="tabular-nums">{formatTime(b.slaughteredAt)}</span>{" "}
                    {b.fit ? (
                      <span>fit</span>
                    ) : (
                      <strong className="text-red-900">
                        unfit: {b.unfitReason ? UNFIT_REASON_LABELS[b.unfitReason] : ""}
                        {b.unfitNote ? ` (${b.unfitNote})` : ""}
                      </strong>
                    )}
                    {pendingIds.has(b.id) ? <span className="ml-2 text-xs text-muted">not sent yet</span> : null}
                  </span>
                  {!editable ? null : removing === b.id ? (
                    <span className="flex flex-wrap gap-2">
                      {BIRD_REMOVE_REASONS.map((r) => (
                        <button key={r} type="button" onClick={() => remove(b, r)} className="min-h-10 rounded border border-red-800/40 px-2 text-sm text-red-900">
                          Remove: {r.toLowerCase()}
                        </button>
                      ))}
                      {b.fit ? (
                        <select
                          aria-label="Mark unfit"
                          defaultValue=""
                          onChange={(e) => e.target.value && markFit(b, false, e.target.value as UnfitReason)}
                          className="min-h-10 rounded border border-red-800/40 bg-white px-2 text-sm text-red-900"
                        >
                          <option value="">Mark unfit…</option>
                          {UNFIT_REASONS.filter((r) => r !== "other").map((r) => (
                            <option key={r} value={r}>
                              {UNFIT_REASON_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <button type="button" onClick={() => markFit(b, true, null)} className="min-h-10 rounded border border-teal/40 px-2 text-sm text-teal">
                          Mark fit
                        </button>
                      )}
                      <button type="button" onClick={() => setRemoving(null)} className="min-h-10 px-2 text-sm text-muted underline">
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setRemoving(b.id)} className={`${secondaryButtonClass} min-h-10 px-3 py-1 text-sm`}>
                      Change
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="chill-heading" className="space-y-4">
        <h2 id="chill-heading" className="font-serif text-2xl font-semibold text-teal">
          Into the fridge
        </h2>
        <p aria-live="polite" className="text-lg">
          <strong className="tabular-nums">{chilled}</strong> of {toChill} fit birds in the fridge
          {toChill > chilled ? ` · ${toChill - chilled} still to go in` : ""}
        </p>
        {editable ? (
          <form onSubmit={addChill} className="flex items-end gap-3" noValidate>
            <div className="flex-1">
              <label htmlFor="chill-birds" className={labelClass}>
                Birds put in the fridge now
              </label>
              <input
                id="chill-birds"
                inputMode="numeric"
                autoComplete="off"
                value={chillBirds}
                onChange={(e) => setChillBirds(e.target.value)}
                className={`${inputClass} text-xl tabular-nums`}
              />
            </div>
            <button type="submit" className={`${primaryButtonClass} min-h-12 px-5`}>
              Add
            </button>
          </form>
        ) : null}
        {chills.length ? (
          <ol className="divide-y divide-teal/10 rounded-md border border-teal/15 bg-white" aria-label="Birds into the fridge">
            {chills.map((c) => (
              <RecordRow key={c.id} record={c} editable={editable} pending={pendingIds.has(c.id)} removing={removing} setRemoving={setRemoving} remove={remove}>
                <span className="tabular-nums">{formatTime(c.chilledAt)}</span> · <strong>{c.birds}</strong> {c.birds === 1 ? "bird" : "birds"}
              </RecordRow>
            ))}
          </ol>
        ) : null}
      </section>

      <section aria-labelledby="fridge-heading" className="space-y-4">
        <h2 id="fridge-heading" className="font-serif text-2xl font-semibold text-teal">
          Fridge temperature
        </h2>
        <p aria-live="polite" className={`rounded-md px-3 py-2 ${fridge.alertIds.length ? "bg-red-50 font-semibold text-red-900" : overdue ? "bg-red-50 font-semibold text-red-900" : "bg-teal/5"}`}>
          {fridge.phase === "not_started"
            ? `Take the first reading once the first birds go in. Then every hour until it is at ${FRIDGE_LIMIT_C} °C or below.`
            : fridge.phase === "cooling"
              ? `Cooling: ${formatCelsius(fridge.latest!.temperatureC)} at ${formatTime(fridge.latest!.readAt)}. Next reading ${overdue ? "overdue since" : "due by"} ${formatTime(fridge.nextDueAt!)}.`
              : fridge.alertIds.length
                ? `Fridge has risen above ${FRIDGE_LIMIT_C} °C after cooling (${fridge.alertIds.length} ${fridge.alertIds.length === 1 ? "reading" : "readings"}). Latest ${formatCelsius(fridge.latest!.temperatureC)} at ${formatTime(fridge.latest!.readAt)}.`
                : `At ${FRIDGE_LIMIT_C} °C or below since ${formatTime(fridge.belowLimitAt!)}. Keep checking for any rise. Latest ${formatCelsius(fridge.latest!.temperatureC)} at ${formatTime(fridge.latest!.readAt)}.`}
        </p>
        {editable ? (
          <form onSubmit={addReading} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end" noValidate>
            <div>
              <label htmlFor="temperature" className={labelClass}>
                Temperature (°C)
              </label>
              <input
                id="temperature"
                inputMode="decimal"
                autoComplete="off"
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
                className={`${inputClass} text-xl tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="reading-note" className={labelClass}>
                Reading note (optional)
              </label>
              <input id="reading-note" value={readingNote} onChange={(e) => setReadingNote(e.target.value)} maxLength={500} className={inputClass} />
            </div>
            <button type="submit" className={`${primaryButtonClass} min-h-12 px-5`}>
              Add reading
            </button>
          </form>
        ) : null}
        {readings.length ? (
          <ol className="divide-y divide-teal/10 rounded-md border border-teal/15 bg-white" aria-label="Fridge readings">
            {readings.map((r) => {
              const alert = fridge.alertIds.includes(r.id);
              return (
                <RecordRow key={r.id} record={r} editable={editable} pending={pendingIds.has(r.id)} removing={removing} setRemoving={setRemoving} remove={remove}>
                  <span className="tabular-nums">{formatTime(r.readAt)}</span> ·{" "}
                  <strong className={alert ? "text-red-900" : ""}>
                    {formatCelsius(r.temperatureC)}
                    {alert ? " alert" : ""}
                  </strong>
                  {r.note ? <span className="text-muted"> · {r.note}</span> : null}
                </RecordRow>
              );
            })}
          </ol>
        ) : null}
      </section>
    </div>
  );
}

function RecordRow({
  record,
  editable,
  pending,
  removing,
  setRemoving,
  remove,
  children,
}: {
  record: ChillRecord | ReadingRecord;
  editable: boolean;
  pending: boolean;
  removing: string | null;
  setRemoving: (id: string | null) => void;
  remove: (record: SlaughterRecord, reason: string) => void;
  children: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <span>
        {children}
        {pending ? <span className="ml-2 text-xs text-muted">not sent yet</span> : null}
      </span>
      {!editable ? null : removing === record.id ? (
        <span className="flex flex-wrap gap-2">
          {OTHER_REMOVE_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => remove(record, r)} className="min-h-10 rounded border border-red-800/40 px-2 text-sm text-red-900">
              Remove: {r.toLowerCase()}
            </button>
          ))}
          <button type="button" onClick={() => setRemoving(null)} className="min-h-10 px-2 text-sm text-muted underline">
            Keep
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setRemoving(record.id)} className={`${secondaryButtonClass} min-h-10 px-3 py-1 text-sm`}>
          Remove
        </button>
      )}
    </li>
  );
}
