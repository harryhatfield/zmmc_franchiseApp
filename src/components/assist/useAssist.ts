"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type AssistEvent, type AssistState, type Station, UNDO_STATION, type UndoTarget, applyEvents } from "@/lib/assist";

export type NewEvent = AssistEvent extends infer E ? (E extends AssistEvent ? Omit<E, "id" | "at" | "personId"> : never) : never;
export type Me = { station: Station; personId: string };
type Queued = { dayId: string; event: AssistEvent };
type Undoable = { target: UndoTarget; id: string; dayId: string; personId: string };
export type Problem = { id: string; error: string; at: string };

const SEND = "zmmc-assist-send";
// The state key changes when the shape of the day does, so an old copy is never read as a new one.
const KEYS = { state: "zmmc-assist-state-2", queue: "zmmc-assist-queue", me: "zmmc-assist-me", offset: "zmmc-assist-offset", undo: "zmmc-assist-undo", problems: "zmmc-assist-problems" } as const;
const POLL_MS = 3000;
const TIMEOUT_MS = 12_000;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

async function post<T>(path: string, body: unknown): Promise<{ status: number; data: T & { error?: string } }> {
  const response = await fetch(`/api/assist/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: response.status, data: (await response.json()) as T & { error?: string } };
}

/**
 * The iPad's copy of the day. Taps are written to the iPad first and shown at once, then sent in
 * order; the same call brings back what the other iPads have done.
 */
export function useAssist() {
  const [ready, setReady] = useState(false);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [state, setState] = useState<AssistState | null>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [me, setMeState] = useState<Me | null>(null);
  const [undoList, setUndoList] = useState<Undoable[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [offline, setOffline] = useState(false);
  // Server clock minus this iPad's. Set once per opening, so a running bleed timer never jumps.
  const offset = useRef<number | null>(null);
  const busy = useRef(false);
  // A tap made while the last send was still going goes straight after it, not at the next poll.
  const again = useRef(false);
  // Counts the steps taken with act(): a sync that set off before one must not put the old day back.
  const steps = useRef(0);
  const meRef = useRef<Me | null>(null);

  const now = useCallback(() => Date.now() + (offset.current ?? 0), []);

  const take = useCallback((next: AssistState) => {
    write(KEYS.state, next);
    setState(next);
    setPaired(true);
  }, []);

  const sync = useCallback(async (): Promise<boolean> => {
    if (busy.current) {
      again.current = true;
      return false;
    }
    busy.current = true;
    const step = steps.current;
    try {
      const waiting = read<Queued[]>(KEYS.queue, []);
      const dayId = waiting[0]?.dayId ?? null;
      const batch = waiting.filter((q) => q.dayId === dayId).slice(0, 200);
      const sentAt = Date.now();
      const { status, data } = await post<{ stored: string[]; problems: { id: string; error: string }[]; state: AssistState }>("sync", {
        ...meRef.current,
        slaughterDayId: dayId,
        events: batch.map((q) => q.event),
      });
      if (status === 401) {
        setPaired(false);
        setOffline(false);
        return false;
      }
      if (status !== 200) {
        setOffline(true);
        return false;
      }
      if (offset.current === null || !sessionStorage.getItem(KEYS.offset)) {
        const middle = (sentAt + Date.now()) / 2;
        const found = Math.round(new Date(data.state.serverTime).getTime() - middle);
        // Small differences are the signal's delay, not the clock.
        offset.current = Math.abs(found) < 1500 ? 0 : found;
        write(KEYS.offset, offset.current);
        sessionStorage.setItem(KEYS.offset, "set");
      }
      if (step !== steps.current) return false;
      const done = new Set([...data.stored, ...data.problems.map((p) => p.id)]);
      const left = read<Queued[]>(KEYS.queue, []).filter((q) => !done.has(q.event.id));
      write(KEYS.queue, left);
      if (data.problems.length) {
        const all = [...read<Problem[]>(KEYS.problems, []), ...data.problems.map((p) => ({ ...p, at: batch.find((q) => q.event.id === p.id)?.event.at ?? "" }))];
        write(KEYS.problems, all);
        setProblems(all);
        // What could not be saved cannot be undone.
        const undo = read<Undoable[]>(KEYS.undo, []).filter((u) => !data.problems.some((p) => p.id === u.id));
        write(KEYS.undo, undo);
        setUndoList(undo);
      }
      setQueue(left);
      take(data.state);
      setOffline(false);
      return left.length === 0;
    } catch {
      setOffline(true);
      return false;
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        setTimeout(() => window.dispatchEvent(new Event(SEND)), 0);
      }
    }
  }, [take]);

  useEffect(() => {
    const kept = read<AssistState | null>(KEYS.state, null);
    offset.current = read<number | null>(KEYS.offset, null);
    meRef.current = read<Me | null>(KEYS.me, null);
    setMeState(meRef.current);
    setQueue(read<Queued[]>(KEYS.queue, []));
    setUndoList(read<Undoable[]>(KEYS.undo, []));
    setProblems(read<Problem[]>(KEYS.problems, []));
    if (kept) {
      setState(kept);
      setPaired(true);
    }
    setReady(true);
    void sync();
    const timer = setInterval(() => {
      if (!document.hidden) void sync();
    }, POLL_MS);
    const wake = () => void sync();
    window.addEventListener("online", wake);
    window.addEventListener(SEND, wake);
    document.addEventListener("visibilitychange", wake);
    void navigator.storage?.persist?.();
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", wake);
      window.removeEventListener(SEND, wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [sync]);

  const day = useMemo(() => {
    if (!state?.day) return null;
    return applyEvents(state.day, queue.filter((q) => q.dayId === state.day!.id).map((q) => q.event));
  }, [state, queue]);

  const setMe = useCallback(
    (next: Me | null) => {
      meRef.current = next;
      write(KEYS.me, next);
      setMeState(next);
      void sync();
    },
    [sync],
  );

  /** Saves a tap. The iPad's storage is written before anything else happens. */
  const record = useCallback(
    (event: NewEvent): string | null => {
      if (!state?.day || !meRef.current) return null;
      const dayId = state.day.id;
      const full = { ...event, id: crypto.randomUUID(), at: new Date(now()).toISOString(), personId: meRef.current.personId } as AssistEvent;
      const next = [...read<Queued[]>(KEYS.queue, []), { dayId, event: full }];
      write(KEYS.queue, next);
      setQueue(next);
      if (full.type in UNDO_STATION) {
        const undo = [{ target: full.type as UndoTarget, id: full.id, dayId, personId: full.personId }, ...read<Undoable[]>(KEYS.undo, [])].slice(0, 10);
        write(KEYS.undo, undo);
        setUndoList(undo);
      }
      queueMicrotask(() => void sync());
      return full.id;
    },
    [now, state, sync],
  );

  // Only this person's own taps, at the station they are on now.
  const mine = useCallback((u: Undoable) => u.dayId === state?.day?.id && u.personId === me?.personId && UNDO_STATION[u.target] === me?.station, [state, me]);
  const undo = useCallback(() => {
    const list = read<Undoable[]>(KEYS.undo, []);
    const last = list.find(mine);
    if (!last) return;
    record({ type: "undo", target: last.target, targetId: last.id });
    const rest = list.filter((u) => u !== last);
    write(KEYS.undo, rest);
    setUndoList(rest);
  }, [mine, record]);

  /** The steps that need a signal. Returns what went wrong, or null. */
  const act = useCallback(
    async (path: "pair" | "day", body: unknown): Promise<string | null> => {
      try {
        const { status, data } = await post<{ state?: AssistState }>(path, body);
        if (status !== 200 || !data.state) return data.error ?? "That did not work. Try again.";
        steps.current += 1;
        take(data.state);
        return null;
      } catch {
        return "No signal. This step needs one: try again in a moment.";
      }
    },
    [take],
  );

  const clearProblems = useCallback(() => {
    write(KEYS.problems, []);
    setProblems([]);
  }, []);

  return { ready, paired, state, day, me, setMe, record, undo, canUndo: undoList.some(mine), waiting: queue.length, offline, problems, clearProblems, act, now };
}

export type Assist = ReturnType<typeof useAssist>;
