"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type VanDay, type VanEvent, applyVanEvents } from "@/lib/van";

export type NewVanEvent = VanEvent extends infer E ? (E extends VanEvent ? Omit<E, "id" | "at"> : never) : never;
type Queued = { dayId: string; event: VanEvent };

const QUEUE = "zmmc-van-queue";
const DAY = "zmmc-van-day";
const PROBLEMS = "zmmc-van-problems";
const POLL_MS = 15_000;
const TIMEOUT_MS = 12_000;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

/**
 * The phone's copy of the day. Each step is written to the phone first and shown at once, then sent
 * when there is a signal, so a delivery down a farm track is never lost.
 */
export function useVan() {
  const [status, setStatus] = useState<"opening" | "no_day" | "signed_out" | "not_found" | "ready">("opening");
  const [day, setDay] = useState<VanDay | null>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [offline, setOffline] = useState(false);
  const dayId = useRef<string | null>(null);
  const busy = useRef(false);

  const sync = useCallback(async () => {
    if (!dayId.current || busy.current) return;
    busy.current = true;
    try {
      // Steps still waiting from another day go first, then this day's until none are left.
      // A day this person may not write to is left waiting for the driver who made the entries.
      const refused = new Set<string>();
      for (let tries = 0; tries < 5; tries++) {
        const waiting: Queued[] = read<Queued[]>(QUEUE, []).filter((q) => !refused.has(q.dayId));
        const target: string = waiting.find((q) => q.dayId !== dayId.current)?.dayId ?? dayId.current!;
        const batch = waiting.filter((q) => q.dayId === target).slice(0, 200);
        const response = await fetch("/api/van/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packagingDayId: target, events: batch.map((q) => q.event) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.status === 401) {
          // Customers' details do not stay on a phone that is signed out. Unsent steps do.
          localStorage.removeItem(DAY);
          setDay(null);
          setStatus("signed_out");
          return;
        }
        if (response.status === 404 || response.status === 403) {
          if (batch.length) {
            refused.add(target);
            continue;
          }
          setStatus("not_found");
          return;
        }
        if (!response.ok) {
          setOffline(true);
          return;
        }
        const data = (await response.json()) as { stored: string[]; problems: { id: string; error: string }[]; day: VanDay };
        const done = new Set([...data.stored, ...data.problems.map((p) => p.id)]);
        const left = read<Queued[]>(QUEUE, []).filter((q) => !done.has(q.event.id));
        write(QUEUE, left);
        if (data.problems.length) {
          const all = [...read<string[]>(PROBLEMS, []), ...data.problems.map((p) => p.error)];
          write(PROBLEMS, all);
          setProblems(all);
        }
        setQueue(left);
        setOffline(false);
        if (target === dayId.current) {
          write(DAY, data.day);
          setDay(data.day);
          setStatus("ready");
          if (!left.some((q) => !refused.has(q.dayId))) return;
        }
      }
    } catch {
      setOffline(true);
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    const kept = read<VanDay | null>(DAY, null);
    dayId.current = new URLSearchParams(location.search).get("day") ?? kept?.id ?? null;
    // Browser storage can only be read once the page has loaded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQueue(read<Queued[]>(QUEUE, []));
    setProblems(read<string[]>(PROBLEMS, []));
    if (!dayId.current) {
      setStatus("no_day");
      return;
    }
    if (kept?.id === dayId.current) {
      setDay(kept);
      setStatus("ready");
    }
    const wake = () => {
      if (!document.hidden) void sync();
    };
    wake();
    const timer = setInterval(wake, POLL_MS);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    void navigator.storage?.persist?.();
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [sync]);

  const record = useCallback(
    (event: NewVanEvent) => {
      const full = { ...event, id: crypto.randomUUID(), at: new Date().toISOString() } as VanEvent;
      const next = [...read<Queued[]>(QUEUE, []), { dayId: dayId.current!, event: full }];
      write(QUEUE, next);
      setQueue(next);
      queueMicrotask(() => void sync());
    },
    [sync],
  );

  const clearProblems = useCallback(() => {
    write(PROBLEMS, []);
    setProblems([]);
  }, []);

  const shown = useMemo(() => (day ? applyVanEvents(day, queue.filter((q) => q.dayId === day.id).map((q) => q.event)) : null), [day, queue]);
  return { status, day: shown, record, waiting: queue.length, offline, problems, clearProblems };
}

export type Van = ReturnType<typeof useVan>;
