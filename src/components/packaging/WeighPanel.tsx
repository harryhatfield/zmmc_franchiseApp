"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { removeWeightAction } from "@/app/(farm)/packaging/actions";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { WeightSummary } from "./WeightSummary";
import { type ProductKind, gramsToKg, isWholeBird, parseWeightKg, weightStats } from "@/lib/packaging";

type Product = { id: string; name: string; kind: ProductKind; requestedBirds: number | null };
type Saved = { id: string; productId: string; weightGrams: number; weighedAt: string };
type Pending = Saved & { pending: true };

const REMOVE_REASONS = ["Typed wrong", "Weighed twice", "Wrong order", "Bird rejected"] as const;

/**
 * Weighing screen. It never refreshes the page itself: on a weak signal a failed refresh makes
 * Next.js reload the page, which would lose the screen. Totals are worked out here instead.
 * Each weight is kept on the phone (localStorage) until the server confirms it,
 * so a weak signal in the container loses nothing; ids are made here, so a resend is stored once.
 */
export function WeighPanel({ orderId, products, saved, locked }: { orderId: string; products: Product[]; saved: Saved[]; locked: boolean }) {
  const storageKey = `zmmc-weights-${orderId}`;
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  // Weights the server confirmed since the page last loaded, and ones removed since.
  const [justSaved, setJustSaved] = useState<Saved[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [offline, setOffline] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const sending = useRef(false);
  // Ids in the request on its way to the server, so they are not dropped locally mid-send.
  const inFlight = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);

  // The page's weights, plus any confirmed since it loaded, less any removed since.
  const confirmed = useMemo(() => {
    const ids = new Set(saved.map((s) => s.id));
    return [...saved, ...justSaved.filter((j) => !ids.has(j.id))].filter((w) => !removed.has(w.id));
  }, [saved, justSaved, removed]);

  // Load anything left unsent from an earlier visit. localStorage only exists in the browser,
  // so this has to run after hydration.
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as Pending[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage once after hydration
      if (stored.length) setPending(stored);
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey]);

  const persist = useCallback(
    (list: Pending[]) => {
      if (list.length) localStorage.setItem(storageKey, JSON.stringify(list));
      else localStorage.removeItem(storageKey);
    },
    [storageKey],
  );

  const readQueue = useCallback((): Pending[] => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "[]") as Pending[];
    } catch {
      return [];
    }
  }, [storageKey]);

  /** Send everything queued on the phone, batch after batch, until the queue is empty or the signal goes. */
  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      for (let queue = readQueue(); queue.length > 0; queue = readQueue()) {
        inFlight.current = new Set(queue.map((q) => q.id));
        const response = await fetch("/api/packaging/weights", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, entries: queue.map(({ id, productId, weightGrams, weighedAt }) => ({ id, productId, weightGrams, weighedAt })) }),
        });
        const result = (await response.json()) as { stored?: string[]; error?: string };
        if (result.error) {
          setError(result.error);
          return;
        }
        const stored = new Set(result.stored ?? []);
        if (stored.size === 0) return;
        const sent = queue.filter((q) => stored.has(q.id));
        setJustSaved((prev) => [
          ...prev,
          ...sent.filter((x) => !prev.some((p) => p.id === x.id)).map((x) => ({ id: x.id, productId: x.productId, weightGrams: x.weightGrams, weighedAt: x.weighedAt })),
        ]);
        // localStorage is the queue; React state just mirrors it.
        const left = readQueue().filter((p) => !stored.has(p.id));
        persist(left);
        setPending(left);
        setOffline(false);
      }
    } catch {
      // No signal: keep them on the phone and try again shortly.
      setOffline(true);
    } finally {
      sending.current = false;
      inFlight.current = new Set();
    }
  }, [orderId, persist, readQueue]);

  useEffect(() => {
    if (pending.length === 0) return;
    const timer = setInterval(flush, 5000);
    window.addEventListener("online", flush);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flush);
    };
  }, [flush, pending.length]);

  const product = products.find((p) => p.id === productId);
  const all = useMemo(() => [...confirmed, ...pending].sort((a, b) => a.weighedAt.localeCompare(b.weighedAt)), [confirmed, pending]);
  const forProduct = all.filter((w) => w.productId === productId);
  const stats = weightStats(forProduct.map((w) => w.weightGrams));

  function add(event: React.FormEvent) {
    event.preventDefault();
    if (!product || locked) return;
    const parsed = parseWeightKg(value, product.kind);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    const entry: Pending = { id: crypto.randomUUID(), productId: product.id, weightGrams: parsed.grams, weighedAt: new Date().toISOString(), pending: true };
    const next = [...readQueue(), entry];
    persist(next);
    setPending(next);
    setValue("");
    setError(null);
    inputRef.current?.focus();
    queueMicrotask(flush);
  }

  async function remove(id: string, reason: string) {
    if (!navigator.onLine && !pending.some((p) => p.id === id)) {
      setError("No signal: remove it once you have signal again.");
      return;
    }
    if (inFlight.current.has(id)) {
      setError("That weight is still being saved. Try again in a moment.");
      return;
    }
    const unsent = pending.find((p) => p.id === id);
    if (unsent) {
      // Never reached the server, so it is not yet a record: just drop it.
      const next = readQueue().filter((p) => p.id !== id);
      persist(next);
      setPending(next);
    } else {
      const result = await removeWeightAction(id, reason);
      if (result.error) {
        setError(result.error);
        return;
      }
      setRemoved((prev) => new Set(prev).add(id));
    }
    setRemoving(null);
  }

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="What is being weighed" className="flex flex-wrap gap-2">
        {products.map((p) => {
          const n = all.filter((w) => w.productId === p.id).length;
          const selected = p.id === productId;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setProductId(p.id);
                setError(null);
                inputRef.current?.focus();
              }}
              className={`min-h-12 rounded-md border px-4 text-base font-semibold ${selected ? "border-teal bg-teal text-cream" : "border-teal/30 bg-white text-teal"}`}
            >
              {p.name.replace(/^Whole chicken, /, "")} · {n}
              {p.requestedBirds ? `/${p.requestedBirds}` : ""}
            </button>
          );
        })}
      </div>

      {locked ? (
        <p className="text-muted">This order is closed for weighing.</p>
      ) : (
        <form onSubmit={add} className="flex items-end gap-3" noValidate>
          <div className="flex-1">
            <label htmlFor="weight" className={labelClass}>
              {product && isWholeBird(product.kind) ? "Bird weight (kg)" : `${product?.name ?? ""} weight (kg)`}
            </label>
            <input
              ref={inputRef}
              id="weight"
              name="weight"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="enter"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={`${inputClass} text-2xl font-semibold tabular-nums`}
              aria-describedby="weigh-status"
              autoFocus
            />
          </div>
          <button type="submit" className={`${primaryButtonClass} min-h-14 px-6 text-lg`}>
            Add
          </button>
        </form>
      )}
      {error ? (
        <p role="alert" className="rounded-md border border-red-800/30 bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      ) : null}

      <p id="weigh-status" aria-live="polite" className="text-base">
        <strong>{stats.count}</strong> {product && isWholeBird(product.kind) ? (stats.count === 1 ? "bird" : "birds") : stats.count === 1 ? "bag" : "bags"}
        {product?.requestedBirds ? ` of ${product.requestedBirds}` : ""} · {gramsToKg(stats.totalGrams)} kg
        {stats.count ? ` · average ${gramsToKg(stats.averageGrams)} kg` : ""}
        {pending.length ? (
          <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${offline ? "bg-gold/40 text-teal" : "bg-teal/10 text-muted"}`}>
            {offline ? `${pending.length} waiting for signal, kept on this phone` : `Saving ${pending.length}`}
          </span>
        ) : null}
      </p>

      {forProduct.length ? (
        <ol className="divide-y divide-teal/10 rounded-md border border-teal/15 bg-white" aria-label="Weights">
          {[...forProduct].reverse().map((w, i) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="tabular-nums">
                <span className="mr-3 text-sm text-muted">{forProduct.length - i}.</span>
                <strong>{gramsToKg(w.weightGrams)} kg</strong>
                {"pending" in w ? <span className="ml-2 text-xs text-muted">not sent yet</span> : null}
              </span>
              {locked ? null : removing === w.id ? (
                <span className="flex flex-wrap gap-2">
                  {REMOVE_REASONS.map((r) => (
                    <button key={r} type="button" onClick={() => remove(w.id, r)} className="min-h-10 rounded border border-red-800/40 px-2 text-sm text-red-900">
                      {r}
                    </button>
                  ))}
                  <button type="button" onClick={() => setRemoving(null)} className="min-h-10 px-2 text-sm text-muted underline">
                    Keep
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setRemoving(w.id)} className={`${secondaryButtonClass} min-h-10 px-3 py-1 text-sm`}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : null}

      <div>
        <h3 className="mb-2 text-lg font-semibold">Order totals</h3>
        <WeightSummary
          caption="Weights on this order by product"
          rows={products
            .map((p) => ({ productId: p.id, name: p.name, kind: p.kind, ...weightStats(all.filter((w) => w.productId === p.id).map((w) => w.weightGrams)) }))
            .filter((r) => r.count > 0)}
        />
      </div>
    </div>
  );
}
