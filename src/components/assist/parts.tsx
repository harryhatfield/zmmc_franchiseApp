"use client";

import Image from "next/image";
import { type ReactNode, useEffect, useRef, useState } from "react";

export const BLUE = "#1d4ea8";
export const outline = "border-2 border-teal bg-white text-teal";
export const solid = "bg-teal text-cream";
export const gold = "bg-gold text-teal";

/** Wet hands: a second tap on the same button within a second does nothing. */
const REPEAT_MS = 1000;
const lastTap = new Map<string, number>();
/** After the page changes, the second half of a double tap must not land on the new page's button. */
const SETTLE_MS = 500;
let quietUntil = 0;
export function useSettle(page: string) {
  useEffect(() => {
    quietUntil = performance.now() + SETTLE_MS;
    lastTap.clear();
  }, [page]);
}
export function once(key: string, action: () => void) {
  const now = performance.now();
  if (now < quietUntil) return;
  if (now - (lastTap.get(key) ?? -REPEAT_MS) < REPEAT_MS) return;
  lastTap.set(key, now);
  action();
}

export function Tap({ id, onTap, className = "", children, disabled, pressed }: { id: string; onTap: () => void; className?: string; children: ReactNode; disabled?: boolean; pressed?: boolean }) {
  return (
    <button type="button" disabled={disabled} aria-pressed={pressed} onClick={() => once(id, onTap)} className={`cursor-pointer rounded-xl font-bold ${className}`}>
      {children}
    </button>
  );
}

const WIDTH = 1180;
const HEIGHT = 820;

/**
 * The pages are drawn for an 1180 by 820 iPad. Other sizes, and Safari's own bars, scale the whole
 * page to fit, so buttons keep their place and nothing scrolls.
 */
export function Stage({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const measure = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const scale = size ? Math.min(size.w / WIDTH, size.h / HEIGHT) : 1;
  const upright = size !== null && size.h > size.w;
  return (
    <div className={`fixed inset-0 touch-manipulation overflow-hidden select-none ${dark ? "bg-teal text-cream" : "bg-cream-50 text-ink"}`} style={{ WebkitTouchCallout: "none" }}>
      <div
        className="relative flex origin-top-left flex-col lining-nums tabular-nums"
        style={size ? { width: size.w / scale, height: size.h / scale, transform: `scale(${scale})` } : { width: WIDTH, height: HEIGHT, visibility: "hidden" }}
      >
        {children}
      </div>
      {upright ? (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-teal p-8 text-center text-cream">
          <p className="font-serif text-5xl font-bold text-gold">Turn the iPad on its side</p>
          <p className="text-xl">Slaughter Assist works in landscape. Nothing is lost, and the cone timers are still running.</p>
        </div>
      ) : null}
    </div>
  );
}

export const Roundel = ({ size }: { size: number }) => <Image src="/brand/roundel-gold.png" alt="The Zero Miles Meat Company" width={size} height={size} unoptimized priority className="object-contain" style={{ width: size, height: size }} />;

export function DarkHead({ title, sub, action }: { title: string; sub: string; action?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-6 px-8 pt-7 pb-6">
      <div className="flex items-center gap-[18px]">
        <Roundel size={72} />
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold text-gold">{title}</h1>
          <p className="mt-2 text-lg">{sub}</p>
        </div>
      </div>
      {action}
    </header>
  );
}

export const darkButton = "min-h-[72px] flex-none border border-gold px-6 text-[17px] text-cream";

export function CheckRow({ id, label, on, onTap, size = "large" }: { id: string; label: string; on: boolean; onTap: () => void; size?: "large" | "small" }) {
  const large = size === "large";
  return (
    <Tap id={id} pressed={on} onTap={onTap} className={`flex items-center border-2 border-teal text-left !font-semibold text-teal ${on ? "bg-cream" : "bg-white"} ${large ? "flex-1 gap-5 px-6 text-[23px]" : "min-h-20 gap-4 px-4 text-[19px]"}`}>
      <span aria-hidden className={`flex flex-none items-center justify-center rounded-[10px] border-2 border-teal bg-white leading-none ${large ? "h-12 w-12 text-[32px]" : "h-9 w-9 text-2xl"}`}>
        {on ? "✓" : ""}
      </span>
      {label}
    </Tap>
  );
}

/** Keeps the screen on while a station is open. Asked for again each time the iPad comes back. */
export function useScreenOn(active: boolean) {
  const lock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let stopped = false;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) await next.release();
        else lock.current = next;
      } catch {
        // Low power mode can refuse. The iPad's own auto-lock setting then applies.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", ask);
      void lock.current?.release().catch(() => {});
    };
  }, [active]);
}

/** Keeps the page and its files on the device, so it opens without a signal. */
export function useOpensOffline(page: "/assist" | "/van") {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    const keep = async () => {
      await navigator.serviceWorker.register("/assist-sw.js", { scope: page });
      const { active } = await navigator.serviceWorker.ready;
      const paths = performance.getEntriesByType("resource").map((e) => new URL(e.name)).filter((u) => u.origin === location.origin).map((u) => u.pathname);
      active?.postMessage({ type: "keep", paths });
    };
    // After the page has settled, so every file it uses is on the list.
    const timer = setTimeout(() => void keep().catch(() => {}), 1500);
    return () => clearTimeout(timer);
  }, [page]);
}
