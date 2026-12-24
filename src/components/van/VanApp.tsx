"use client";

import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { Tap, outline, useOpensOffline, useScreenOn, useSettle } from "@/components/assist/parts";
import { formatDateWithDay, formatTime } from "@/lib/format";
import { formatCelsius, parseTemperature } from "@/lib/slaughter";
import { NOT_DELIVERED_REASONS, VAN_LIMIT_C, type VanCheck, type VanDay, type VanLoad, type VanOrder, currentRun, orderPlace, vanReadings } from "@/lib/van";
import { type Van, useVan } from "./useVan";

const big = "flex min-h-16 w-full items-center justify-center rounded-xl px-4 text-center text-xl font-bold";
const RED = "bg-red-800 text-white";

const amount = (o: Pick<VanOrder, "birds" | "grams">) => `${o.birds ? `${o.birds} ${o.birds === 1 ? "bird" : "birds"}, ` : ""}${(o.grams / 1000).toFixed(1)} kg`;
const list = (names: string[]) => names.join(", ");

/** The van driver's page, on their own phone: load, stops, hand over, receipt. */
export function VanApp() {
  const van = useVan();
  useOpensOffline("/van");
  const [stop, setStop] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const { day } = van;
  const run = day ? currentRun(day) : null;
  useScreenOn(Boolean(run));
  useSettle(`${stop}-${receipt}-${run?.id}`);

  if (van.status === "opening" && !van.offline) return <Page title="Van delivery">{null}</Page>;
  if (van.status === "no_day") return <Message title="Choose a packing day" text="Open Packing, choose the day, then tap Van delivery." href="/packaging" link="Open Packing" />;
  if (van.status === "signed_out") return <Message title="Sign in again" text={`You have been signed out.${van.waiting ? " What you recorded is safe on this phone and will be sent once you sign in." : ""}`} href="/login" link="Sign in" />;
  if (van.status === "not_found") return <Message title="Packing day not found" text="It may belong to another farm." href="/packaging" link="Open Packing" />;
  if (!day) return <Message title="No signal" text="This day has not been opened on this phone yet. It needs a signal the first time." href="/van" link="Try again" />;

  const done = receipt ? day.checks.find((c) => c.orderId === receipt && c.outcome === "delivered") : null;
  if (done) return <Receipt van={van} day={day} check={done} next={run ? undelivered(day, run)[0] : undefined} onNext={() => { setReceipt(null); setStop(null); setChosen(null); }} />;
  if (!run) return <Load van={van} day={day} />;
  if (stop && orderPlace(day, stop).at === "van" && run.orderIds.includes(stop)) {
    return <HandOver key={stop} van={van} day={day} run={run} order={day.orders.find((o) => o.id === stop)!} onBack={() => setStop(null)} onDone={() => setReceipt(stop)} />;
  }
  return <Stops van={van} day={day} run={run} chosen={chosen} onChoose={setChosen} onArrive={setStop} onReceipt={setReceipt} />;
}

const undelivered = (day: VanDay, run: VanLoad) => day.orders.filter((o) => run.orderIds.includes(o.id) && orderPlace(day, o.id).at === "van" && orderPlace(day, o.id).load?.id === run.id);

function Page({ title, sub, van, children }: { title: string; sub?: string; van?: Van; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col bg-cream-50 text-ink lining-nums tabular-nums">
      <header className="flex-none bg-teal px-5 pt-5 pb-4 text-cream">
        <h1 className="font-serif text-3xl leading-tight font-bold text-gold">{title}</h1>
        {sub ? <p className="mt-1 text-[15px]">{sub}</p> : null}
      </header>
      {van && (van.waiting > 0 || van.offline) ? (
        <p role="status" className="bg-gold px-5 py-2 text-[15px] font-semibold text-teal">
          {van.waiting ? `${van.waiting} ${van.waiting === 1 ? "entry" : "entries"} waiting to send. Safe on this phone.` : "No signal. Carry on, it will be saved on this phone."}
        </p>
      ) : null}
      {van?.problems.length ? (
        <div role="alert" className="space-y-2 bg-red-800 px-5 py-3 text-white">
          <p className="font-bold">Not saved</p>
          {van.problems.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <Tap id="problems" onTap={van.clearProblems} className="min-h-12 border-2 border-white px-4">
            I have read this
          </Tap>
        </div>
      ) : null}
      <main className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-6">{children}</main>
    </div>
  );
}

function Message({ title, text, href, link }: { title: string; text: string; href: string; link: string }) {
  return (
    <Page title={title}>
      <p className="text-lg">{text}</p>
      {/* A full page load: this page may have been opened from the phone's own copy. */}
      <a href={href} className={`${big} mt-auto bg-gold text-teal`}>
        {link}
      </a>
    </Page>
  );
}

/** A reading: typed, or moved a tenth at a time, which also gets below zero on a phone keypad with no minus. */
function Temperature({ id, label, text, onText, start, note, bad }: { id: string; label: string; text: string; onText: (t: string) => void; start: number; note: string; bad: boolean }) {
  const inputId = useId();
  const move = (by: number) => {
    const parsed = parseTemperature(text);
    onText((("celsius" in parsed ? parsed.celsius : start - by) + by).toFixed(1));
  };
  const button = "h-16 w-16 flex-none cursor-pointer rounded-xl bg-teal text-4xl leading-none text-cream";
  return (
    <section className={`space-y-2 rounded-xl border-2 bg-white px-3.5 py-3 ${bad ? "border-red-800" : "border-teal"}`}>
      <label htmlFor={inputId} className="block text-[17px] font-bold">
        {label}
      </label>
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label={`${label}: lower`} onClick={() => move(-0.1)} className={button}>
          −
        </button>
        <span className="flex items-baseline justify-center gap-1 text-4xl font-bold">
          <input id={inputId} name={id} type="text" inputMode="decimal" autoComplete="off" placeholder="0.0" value={text} onChange={(e) => onText(e.target.value)} className="h-16 w-28 rounded-lg bg-transparent text-right placeholder:text-muted/40" />
          °C
        </span>
        <button type="button" aria-label={`${label}: higher`} onClick={() => move(0.1)} className={button}>
          +
        </button>
      </div>
      <p aria-live="polite" className={`text-[15px] font-semibold ${bad ? "text-red-800" : ""}`}>
        {note}
      </p>
    </section>
  );
}

const reading = (text: string): number | null => {
  const parsed = parseTemperature(text);
  return "celsius" in parsed ? parsed.celsius : null;
};

function Why({ children }: { children: ReactNode }) {
  return <p className={`${big} mt-auto border-2 border-dashed border-muted !text-lg text-muted`}>{children}</p>;
}

function Tick({ id, on, onTap, title, sub }: { id: string; on: boolean; onTap: () => void; title: string; sub?: string }) {
  return (
    <Tap id={id} pressed={on} onTap={onTap} className={`flex w-full items-center gap-3.5 border-2 border-teal p-3.5 text-left ${on ? "bg-cream" : "bg-white"}`}>
      <span aria-hidden className={`flex h-9 w-9 flex-none items-center justify-center rounded-lg border-2 border-teal text-xl leading-none ${on ? "bg-teal text-cream" : "bg-white"}`}>
        {on ? "✓" : ""}
      </span>
      <span>
        <span className="block text-[17px]">{title}</span>
        {sub ? <span className="block text-[15px] font-normal text-muted">{sub}</span> : null}
      </span>
    </Tap>
  );
}

const birdNote = (c: number | null) => (c === null ? `It must be ${VAN_LIMIT_C} °C or below.` : c > 15 ? "Check this number. That is very warm." : c > VAN_LIMIT_C ? `Above the ${VAN_LIMIT_C} °C limit.` : `${VAN_LIMIT_C} °C or below. Fine to go.`);

function Load({ van, day }: { van: Van; day: VanDay }) {
  const [on, setOn] = useState<Set<string>>(() => new Set());
  const [bird, setBird] = useState("");
  const [air, setAir] = useState("");
  const places = day.orders.map((o) => ({ order: o, ...orderPlace(day, o.id) }));
  const waiting = places.filter((p) => p.at === "farm");
  const ready = waiting.filter((p) => p.order.packed);
  const ticked = ready.filter((p) => on.has(p.order.id));
  const [birdC, vanC] = [reading(bird), reading(air)];
  const tooWarm = birdC !== null && birdC > VAN_LIMIT_C;
  const lastLoad = day.loads.at(-1);
  const lastStopped = lastLoad && !lastLoad.orderIds.length ? lastLoad : null;
  const sub = `${day.batch ? `Batch ${day.batch}, ` : ""}packed ${formatDateWithDay(day.date)}. ${day.driver}`;

  if (!waiting.length) {
    return (
      <Page title={day.orders.length ? "Nothing left to load" : "No orders yet"} sub={sub} van={van}>
        <Outcomes day={day} />
        <Link href={`/packaging/${day.id}`} prefetch={false} className={`${big} mt-auto ${outline}`}>
          Back to the packing day
        </Link>
      </Page>
    );
  }
  return (
    <Page title="Load the van" sub={sub} van={van}>
      <p className="text-base">Tick each order as it goes on, once its labels and seals are checked.</p>
      <ul className="space-y-2.5">
        {waiting.map(({ order, end }) => (
          <li key={order.id}>
            {order.packed ? (
              <Tick
                id={`on-${order.id}`}
                on={on.has(order.id)}
                title={order.customer}
                sub={`${amount(order)}${end ? `. Brought back ${formatTime(end.at)}` : ""}`}
                onTap={() => setOn((s) => { const next = new Set(s); if (!next.delete(order.id)) next.add(order.id); return next; })}
              />
            ) : (
              <p className="rounded-xl border border-ink/20 p-3.5 text-muted">
                <span className="block text-[17px] font-bold">{order.customer}</span>Not marked packed yet
              </p>
            )}
          </li>
        ))}
      </ul>
      <Outcomes day={day} />
      {ready.length ? (
        <>
          <h2 className="text-lg font-bold">Temperatures at loading</h2>
          <Temperature id="bird" label="Probe a bird" text={bird} onText={setBird} start={3} note={birdNote(birdC)} bad={tooWarm} />
          <Temperature id="van" label="Van air" text={air} onText={setAir} start={3} note={vanC !== null && vanC > VAN_LIMIT_C ? `Above ${VAN_LIMIT_C} °C. Let the van cool before you load, if you can.` : "Read the van's own display."} bad={vanC !== null && vanC > VAN_LIMIT_C} />
          {tooWarm ? (
            <section role="alert" className={`space-y-3 rounded-xl p-5 ${RED}`}>
              <h2 className="text-2xl font-bold">Do not leave</h2>
              <p className="text-[17px]">The bird is above {VAN_LIMIT_C} °C. Put them back in the chiller and tell the site lead.</p>
              {vanC === null ? (
                <p className="font-bold">Enter the van air too, then save both.</p>
              ) : (
                <Tap id="stopped" onTap={() => { van.record({ type: "load", birdC, vanC, orderIds: [] }); setBird(""); setAir(""); }} className={`${big} bg-white text-red-800`}>
                  Save these readings
                </Tap>
              )}
            </section>
          ) : ticked.length === 0 ? (
            <Why>Tick what is on the van</Why>
          ) : birdC === null ? (
            <Why>Probe a bird first</Why>
          ) : vanC === null ? (
            <Why>Enter the van air</Why>
          ) : (
            <Tap id="leave" onTap={() => van.record({ type: "load", birdC, vanC, orderIds: ticked.map((p) => p.order.id) })} className={`${big} mt-auto bg-gold text-teal`}>
              {ticked.length === ready.length ? (ready.length === 1 ? "Order on: leave farm" : `All ${ready.length} orders on: leave farm`) : `${ticked.length} of ${ready.length} orders on: leave farm`}
            </Tap>
          )}
          {lastStopped && !tooWarm ? (
            <p role="status" className="text-[15px]">
              Bird at {formatCelsius(lastStopped.birdC)} saved at {formatTime(lastStopped.at)}. Probe again once they are cold.
            </p>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

/** Orders that have already gone, with who has them. */
function Outcomes({ day }: { day: VanDay }) {
  const gone = day.orders.map((o) => ({ order: o, ...orderPlace(day, o.id) })).filter((p) => p.at !== "farm");
  if (!gone.length) return null;
  return (
    <ul className="space-y-1 text-[15px]">
      {gone.map(({ order, at, load, end }) => (
        <li key={order.id}>
          <strong>{order.customer}</strong>: {at === "delivered" ? `delivered ${formatTime(end!.at)}, ${end!.receivedBy}` : `on ${load!.driver}'s van since ${formatTime(load!.at)}`}
        </li>
      ))}
    </ul>
  );
}

function Stops({ van, day, run, chosen, onChoose, onArrive, onReceipt }: { van: Van; day: VanDay; run: VanLoad; chosen: string | null; onChoose: (id: string) => void; onArrive: (id: string) => void; onReceipt: (id: string) => void }) {
  const left = undelivered(day, run);
  const next = left.find((o) => o.id === chosen) ?? left[0];
  const stops = day.orders.filter((o) => run.orderIds.includes(o.id));
  const readings = vanReadings(day, run);
  return (
    <Page title="Your stops" sub={`Left the farm at ${formatTime(run.at)}`} van={van}>
      <ol className="space-y-2.5">
        {stops.map((o) => {
          const { at, end } = orderPlace(day, o.id);
          const held = at === "van" && day.checks.some((c) => c.loadId === run.id && c.orderId === o.id && c.outcome === "held");
          const isNext = o.id === next.id;
          const state = at === "delivered" ? `Delivered ${formatTime(end!.at)}` : at === "farm" ? `Not delivered ${formatTime(end!.at)}` : held ? "On hold" : isNext ? "Next" : "To do";
          const body = (
            <>
              <span>
                <span className="block text-lg">{o.customer}</span>
                <span className="block text-[15px] font-normal text-muted">{amount(o)}</span>
                {o.address.length ? <span className="block text-[15px] font-normal text-muted">{list(o.address)}</span> : null}
              </span>
              <span className={`w-24 flex-none text-right text-[15px] font-bold ${held || at === "farm" ? "text-red-800" : ""}`}>{state}</span>
            </>
          );
          const look = `flex w-full items-start justify-between gap-3 p-4 text-left ${isNext && at === "van" ? "border-2 border-teal bg-cream" : "border border-ink/20 bg-white"}`;
          return (
            <li key={o.id}>
              {at === "farm" ? (
                <div className={`rounded-xl font-bold ${look}`}>{body}</div>
              ) : (
                <Tap id={`stop-${o.id}`} onTap={() => (at === "delivered" ? onReceipt(o.id) : onChoose(o.id))} className={look}>
                  {body}
                </Tap>
              )}
            </li>
          );
        })}
      </ol>
      <h2 className="text-lg font-bold">Van temperature so far</h2>
      <Trail items={readings.slice(-3).map((r) => ({ label: r.label, value: formatCelsius(r.vanC), note: formatTime(r.at) }))} />
      <div className="mt-auto space-y-2.5">
        <div className={`grid gap-2.5 ${next.phone && next.address.length ? "grid-cols-2" : ""}`}>
          {next.address.length ? (
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(list(next.address))}`} target="_blank" rel="noreferrer" className={`${big} !min-h-14 !text-[17px] ${outline}`}>
              Directions
            </a>
          ) : null}
          {next.phone ? (
            <a href={`tel:${next.phone.replace(/[^+\d]/g, "")}`} className={`${big} !min-h-14 !text-[17px] ${outline}`}>
              Call them
            </a>
          ) : null}
        </div>
        <Tap id={`arrive-${next.id}`} onTap={() => onArrive(next.id)} className={`${big} bg-gold text-teal`}>
          I&apos;m at {next.customer}
        </Tap>
      </div>
    </Page>
  );
}

function Trail({ items }: { items: { label: string; value: string; note: string }[] }) {
  return (
    <ol className="grid grid-cols-3 gap-2">
      {items.map((x, i) => (
        <li key={i} className={`min-w-0 rounded-lg px-3 py-2.5 ${i === items.length - 1 ? "bg-teal text-cream" : "bg-cream"}`}>
          <span className="block truncate text-sm">{x.label}</span>
          <span className="block text-xl font-bold whitespace-nowrap">{x.value}</span>
          <span className="block text-sm">{x.note}</span>
        </li>
      ))}
    </ol>
  );
}

function HandOver({ van, day, run, order, onBack, onDone }: { van: Van; day: VanDay; run: VanLoad; order: VanOrder; onBack: () => void; onDone: () => void }) {
  const [air, setAir] = useState("");
  const [bird, setBird] = useState("");
  const [seals, setSeals] = useState(false);
  const [name, setName] = useState("");
  const [again, setAgain] = useState(false);
  const [bringing, setBringing] = useState(false);
  const holds = day.checks.filter((c) => c.loadId === run.id && c.orderId === order.id && c.outcome === "held");
  const held = holds.at(-1);
  const [vanC, birdC] = [reading(air), reading(bird)];
  const vanWarm = vanC !== null && vanC > VAN_LIMIT_C;
  // After a warm bird, a bird is probed whatever the van says.
  const needBird = vanWarm || Boolean(held);
  const birdWarm = needBird && birdC !== null && birdC > VAN_LIMIT_C;
  const ids = { loadId: run.id, orderId: order.id };
  const sub = `${amount(order)}. Birds ${formatCelsius(run.birdC)} at loading, ${formatTime(run.at)}`;
  const back = (
    <Tap id="back" onTap={onBack} className="min-h-12 self-start text-[17px] underline">
      Back to your stops
    </Tap>
  );

  if (bringing) {
    return (
      <Page title={order.customer} sub={sub} van={van}>
        <h2 className="text-xl font-bold">Why are they not being delivered?</h2>
        {NOT_DELIVERED_REASONS.map((reason) => (
          <Tap key={reason} id={`why-${reason}`} onTap={() => { van.record({ type: "bring_back", ...ids, reason }); onBack(); }} className={`${big} ${outline}`}>
            {reason}
          </Tap>
        ))}
        <p className="text-base">Keep the birds in the van and take them back to the farm.</p>
        <Tap id="keep" onTap={() => setBringing(false)} className="mt-auto min-h-12 text-[17px] underline">
          Go back
        </Tap>
      </Page>
    );
  }
  if (held && !again) {
    return (
      <Page title={order.customer} sub={sub} van={van}>
        <section role="alert" className={`flex flex-1 flex-col gap-3 rounded-xl p-5 ${RED}`}>
          <h2 className="text-3xl leading-tight font-bold">Do not hand over</h2>
          <p className="text-[17px]">
            The bird was {formatCelsius(held.birdC!)} at {formatTime(held.at)}. The limit is {VAN_LIMIT_C} °C. Close the van and call the site lead.
          </p>
          <p className="text-[17px]">Both readings are saved and will show on the report.</p>
          <div className="mt-auto space-y-2.5">
            {day.farmPhone ? (
              <a href={`tel:${day.farmPhone.replace(/[^+\d]/g, "")}`} className={`${big} bg-white text-red-800`}>
                Call the farm
              </a>
            ) : null}
            <Tap id="again" onTap={() => { setAir(""); setBird(""); setAgain(true); }} className={`${big} border-2 border-white`}>
              Probe a second bird
            </Tap>
            <Tap id="bring" onTap={() => setBringing(true)} className={`${big} border-2 border-white`}>
              Take them back
            </Tap>
          </div>
        </section>
        {back}
      </Page>
    );
  }
  const receivedBy = name.trim();
  return (
    <Page title={order.customer} sub={sub} van={van}>
      {back}
      <Temperature id="van" label="Van temperature now" text={air} onText={setAir} start={3} bad={vanWarm} note={vanC === null ? "Read the van's own display." : vanWarm ? `Above ${VAN_LIMIT_C} °C. Probe a bird before you hand over.` : held ? "Probe a bird too, as one was too warm." : `${VAN_LIMIT_C} °C or below. No need to probe a bird.`} />
      {needBird ? <Temperature id="bird" label="Probe a bird" text={bird} onText={setBird} start={3} bad={birdWarm} note={birdNote(birdC).replace("Fine to go", "Fine to hand over")} /> : null}
      {birdWarm ? (
        vanC === null ? (
          <Why>Enter the van temperature</Why>
        ) : (
          <Tap id="hold" onTap={() => { van.record({ type: "hold", ...ids, vanC, birdC }); setAgain(false); }} className={`${big} mt-auto ${RED}`}>
            Save: bird at {formatCelsius(birdC)}
          </Tap>
        )
      ) : (
        <>
          <Tick id="seals" on={seals} onTap={() => setSeals(!seals)} title="All labels and seals whole" />
          <label className="block text-base font-semibold">
            Customer&apos;s name
            <input type="text" name="receivedBy" autoComplete="off" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 h-14 w-full rounded-lg border-2 border-teal bg-white px-3.5 text-lg font-normal" />
          </label>
          {vanC === null ? (
            <Why>Enter the van temperature</Why>
          ) : needBird && birdC === null ? (
            <Why>Probe a bird first</Why>
          ) : !seals ? (
            <Why>Check the labels and seals</Why>
          ) : !receivedBy ? (
            <Why>Enter the customer&apos;s name</Why>
          ) : (
            <Tap id="deliver" onTap={() => { van.record({ type: "deliver", ...ids, vanC, birdC: needBird ? birdC : null, receivedBy }); onDone(); }} className={`${big} mt-auto bg-gold text-teal`}>
              Confirm delivery
            </Tap>
          )}
          <Tap id="cannot" onTap={() => setBringing(true)} className="min-h-12 text-[17px] underline">
            Cannot deliver
          </Tap>
        </>
      )}
    </Page>
  );
}

function Receipt({ van, day, check, next, onNext }: { van: Van; day: VanDay; check: VanCheck; next?: VanOrder; onNext: () => void }) {
  const order = day.orders.find((o) => o.id === check.orderId)!;
  const load = day.loads.find((l) => l.id === check.loadId)!;
  const rows: [string, string][] = [
    ...(day.batch ? ([["Batch", day.batch]] as [string, string][]) : []),
    ["Delivered", amount(order)],
    ["Birds at loading", `${formatCelsius(load.birdC)} at ${formatTime(load.at)}`],
    ["Van at delivery", `${formatCelsius(check.vanC!)} at ${formatTime(check.at)}`],
    ...(check.birdC === null ? [] : ([["Birds at delivery", formatCelsius(check.birdC)]] as [string, string][])),
    ["Labels and seals", "All whole"],
    ["Received by", check.receivedBy!],
    ["Driver", load.driver],
  ];
  return (
    <Page title="Delivered" sub={`${order.customer}, ${formatDateWithDay(check.at)}, ${formatTime(check.at)}`} van={van}>
      <section className="rounded-xl border border-ink/20 bg-white px-4 pt-4 pb-1">
        <h2 className="mb-2 text-[19px] font-bold">Delivery receipt</h2>
        <dl>
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-t border-ink/15 py-3 text-base">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="text-base">
        {order.receiptTo ? `A copy goes to ${order.receiptTo}.` : "There is no email address for this customer, so no copy is sent."} The time and temperatures go onto the slaughter day report.
      </p>
      <Tap id="next" onTap={onNext} className={`${big} mt-auto bg-gold text-teal`}>
        {next ? `Next stop: ${next.customer}` : "Finish"}
      </Tap>
    </Page>
  );
}
