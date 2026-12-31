"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  CONES,
  CUT_KNIFE_EVERY,
  type DayState,
  SALMONELLA,
  SCALD_HIGH_C,
  SCALD_LOW_C,
  SCALD_MINUTES,
  STUNNER_CHECKS,
  birdsToGo,
  clock,
  coneView,
  fciChecks,
  mortalityPercent,
  scaldDueAt,
  scaldOk,
} from "@/lib/assist";
import { daysBetween, todayInLondon } from "@/lib/dates";
import { formatDate, formatTime } from "@/lib/format";
import { formatCelsius } from "@/lib/slaughter";
import { BLUE, CheckRow, Tap, gold, outline, solid, useSettle } from "./parts";
import { EnterTemperature } from "./CleanRoom";
import { RejectSheet } from "./RejectSheet";
import type { Assist } from "./useAssist";

const BREEDS: Record<string, string> = { hubbard_787: "Hubbard 787", hubbard_757: "Hubbard 757" };
const waitButton = "border-2 border-dashed border-muted bg-transparent !font-semibold text-muted";

// ---------- stunner

export function Stunner({ assist, onDone }: { assist: Assist; onDone: () => void }) {
  const last = assist.day!.stunner;
  const [fault, setFault] = useState(Boolean(last && !last.ok));
  const [ticks, setTicks] = useState(STUNNER_CHECKS.map(() => false));
  useSettle(`stunner ${fault}`);
  const started = Boolean(assist.day!.startedAt);
  if (fault) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-6 pt-10 pb-6">
        <div role="alert" className="flex flex-1 flex-col justify-center gap-5 rounded-2xl bg-[#a33a32] px-14 text-white">
          <h1 className="font-serif text-[76px] leading-none font-bold">{started ? "Stop: do not stun another bird" : "Do not start slaughter"}</h1>
          <p className="text-[28px] leading-snug">Slaughter waits until the stunner is working and checked. Neck dislocation is only for a bird the stunner has failed on, not a way to carry on.</p>
          <p className="text-xl">The fault is saved with the time and your name.{started ? " Birds already in the cones can still come out: tap Back to the cones." : ""}</p>
        </div>
        <Tap
          id="stunner-again"
          onTap={() => {
            setFault(false);
            setTicks(STUNNER_CHECKS.map(() => false));
          }}
          className={`min-h-[132px] text-[28px] ${gold}`}
        >
          Fixed: check it again
        </Tap>
      </main>
    );
  }
  const ready = ticks.every(Boolean);
  return (
    <main className="grid flex-1 grid-cols-[minmax(0,1fr)_350px] gap-6 p-6">
      <section className="flex flex-col gap-4">
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold">Stunner check</h1>
          <p className="mt-2 text-[19px]">{started ? "" : "Do this before the first bird. "}Tick each one as you check it.</p>
        </div>
        {STUNNER_CHECKS.map((label, i) => (
          <CheckRow key={label} id={`stunner-${i}`} label={label} on={ticks[i]} onTap={() => setTicks((t) => t.map((v, j) => (j === i ? !v : v)))} />
        ))}
      </section>
      <section className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-1.5 rounded-[14px] bg-cream p-6">
          <h2 className="text-xl font-bold">Lowest current for chickens</h2>
          <span className="text-[68px] leading-[1.1] font-bold">240 mA</span>
          <span className="text-[17px] text-muted">Stun each bird once, on the head, in the cone. Watch the light, then check with an eye tap: no blink.</span>
        </div>
        <Tap
          id="stunner-ok"
          disabled={!ready}
          onTap={() => {
            assist.record({ type: "stunner", unit: "main", ok: true });
            onDone();
          }}
          className={`flex-1 px-6 leading-tight ${ready ? `text-[32px] ${gold}` : `text-2xl ${waitButton}`}`}
        >
          {ready ? (assist.day!.fci ? "Stunner working: carry on" : "Stunner working: go to FCI") : "Tick all four checks first"}
        </Tap>
        <Tap
          id="stunner-fault"
          onTap={() => {
            assist.record({ type: "stunner", unit: "main", ok: false });
            setFault(true);
          }}
          className={`min-h-[92px] text-[22px] ${outline}`}
        >
          Stunner not working
        </Tap>
      </section>
    </main>
  );
}

// ---------- FCI

function age(arrival: string): string {
  const days = daysBetween(arrival, todayInLondon());
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  return `${weeks} week${weeks === 1 ? "" : "s"}${rest ? ` ${rest} day${rest === 1 ? "" : "s"}` : ""}`;
}

function Row({ label, children, warn }: { label: string; children: ReactNode; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-t border-teal/15 py-[9px] text-lg">
      <dt className="text-muted">{label}</dt>
      <dd className={`text-right font-semibold ${warn ? "text-[#a33a32]" : ""}`}>{children}</dd>
    </div>
  );
}

function Stepper({ title, value, onChange, note }: { title: string; value: string; onChange: (v: string) => void; note: ReactNode }) {
  const n = Number(value) || 0;
  const step = "h-[84px] w-[84px] flex-none cursor-pointer rounded-xl bg-teal text-[44px] leading-none font-medium text-cream";
  return (
    <section className="flex flex-col gap-3.5 rounded-[14px] border border-teal/15 bg-white p-5">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label={`${title}: fewer`} className={step} onClick={() => onChange(String(Math.max(0, n - 1)))}>
          −
        </button>
        <input
          aria-label={title}
          inputMode="numeric"
          value={value}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 5))}
          className="h-[84px] w-full min-w-0 rounded-xl bg-transparent text-center text-[68px] leading-none font-bold select-text"
        />
        <button type="button" aria-label={`${title}: more`} className={step} onClick={() => onChange(String(Math.min(20000, n + 1)))}>
          +
        </button>
      </div>
      {note}
    </section>
  );
}

export function Fci({ assist, onDone, onStunner, onBatch }: { assist: Assist; onDone: () => void; onStunner: () => void; onBatch: () => void }) {
  const day = assist.day!;
  const batch = day.batch!;
  const { source } = batch;
  const checks = fciChecks(source);
  // Typed-in birds have to be counted in, so the number received starts empty.
  const [received, setReceived] = useState(String(day.fci?.birdsReceived ?? (source ? "" : (batch.birdsSet ?? ""))));
  const [doa, setDoa] = useState(String(day.fci?.deadOnArrival ?? 0));
  const [ticks, setTicks] = useState(checks.map(() => false));
  const birds = Number(received) || 0;
  const dead = Number(doa) || 0;
  const { cph, name } = source ? { cph: source.cph, name: source.farmName } : assist.state!.farm;
  const problem = birds < 1 ? "Enter the birds received" : dead > birds ? "More dead than received: check the numbers" : !ticks.every(Boolean) ? `Tick all four FCI checks to ${day.startedAt ? "save" : "start"}` : null;
  return (
    <main className="grid min-h-0 flex-1 grid-cols-[350px_minmax(0,1fr)] gap-6 px-6 py-5">
      <section className="flex flex-col gap-3 rounded-[14px] bg-cream p-5">
        <h1 className="font-serif text-[40px] leading-none font-bold">FCI, batch {batch.code}</h1>
        <dl>
          <Row label="Farm">{name}</Row>
          <Row label="CPH" warn={!cph}>
            {cph ?? "Not set. Add it in Settings"}
          </Row>
          <Row label="Breed">
            {BREEDS[batch.breed] ?? batch.breed}
            {source ? `, ${source.ageWeeks} weeks` : ""}
          </Row>
          {source ? (
            <>
              <Row label="Medicines">{source.withdrawalEnded ? `Ended ${formatDate(source.withdrawalEnded)}` : "None"}</Row>
              {source.ownBirds ? null : (
                <Row label="Salmonella" warn={source.salmonella === "positive"}>
                  {SALMONELLA.find((s) => s.value === source.salmonella)!.label}
                </Row>
              )}
              {source.healthNotes ? (
                <Row label="Health" warn>
                  <span className="line-clamp-1">{source.healthNotes}</span>
                </Row>
              ) : null}
            </>
          ) : (
            <Row label="Chicks arrived">{batch.arrivalDate ? formatDate(batch.arrivalDate) : "Not set"}</Row>
          )}
          {batch.arrivalDate ? <Row label="Age today">{age(batch.arrivalDate)}</Row> : null}
          <Row label="Birds set">{batch.birdsSet ?? "Not given"}</Row>
          {source ? null : <Row label="Birds received">{birds}</Row>}
        </dl>
        <div className="flex items-baseline justify-between gap-3 rounded-xl bg-white px-[18px] py-4">
          <span className="text-xl font-bold">Mortality</span>
          <span className={`leading-none font-bold ${batch.birdsSet && birds ? "text-[44px]" : "text-xl"}`}>{!batch.birdsSet ? "Not given" : birds ? `${mortalityPercent(batch.birdsSet, birds).toFixed(1)}%` : "Count birds in"}</span>
        </div>
        <Tap id="fci-stunner" onTap={onStunner} className="mt-auto flex min-h-12 items-center justify-between text-lg !font-normal">
          <span className="text-muted">Stunner check, {formatTime(day.stunner!.at)}</span>
          <span className="font-semibold">Working</span>
        </Tap>
        {day.startedAt ? null : (
          <Tap id="fci-batch" onTap={onBatch} className="min-h-20 border-2 border-teal text-lg !font-semibold">
            {source ? "Wrong details? Change them" : "Wrong batch? Change it"}
          </Tap>
        )}
      </section>
      <div className="flex flex-col gap-[18px]">
        <div className="grid grid-cols-2 gap-[18px]">
          <Stepper title="Birds received" value={received} onChange={setReceived} note={<p className="text-base text-muted">Tap the number to type it.</p>} />
          <Stepper
            title="Dead on arrival (DOA)"
            value={doa}
            onChange={setDoa}
            note={
              <p className="text-lg font-semibold" style={{ color: BLUE }}>
                Class 2: slash and stain blue.
              </p>
            }
          />
        </div>
        <section className="flex flex-col gap-3 rounded-[14px] border border-teal/15 bg-white p-5">
          <h2 className="text-xl font-bold">Confirm the FCI</h2>
          <div className="grid grid-cols-2 gap-3">
            {checks.map((label, i) => (
              <CheckRow key={label} id={`fci-${i}`} size="small" label={label} on={ticks[i]} onTap={() => setTicks((t) => t.map((v, j) => (j === i ? !v : v)))} />
            ))}
          </div>
        </section>
        <Tap
          id="fci-save"
          disabled={problem !== null}
          onTap={() => {
            assist.record({ type: "fci", birdsReceived: birds, deadOnArrival: dead });
            onDone();
          }}
          className={`min-h-[84px] flex-1 ${problem ? `text-2xl ${waitButton}` : `text-[28px] ${gold}`}`}
        >
          {problem ?? (day.startedAt ? "Save the new numbers" : `Start slaughter: ${birds - dead} live birds`)}
        </Tap>
      </div>
    </main>
  );
}

// ---------- cones

const COLOURS = {
  empty: { bg: "#ffffff", fg: "#0f1818", line: "rgba(15,24,24,.3)", shell: "#e9e2cd" },
  bleeding: { bg: "#0f1818", fg: "#f5ecd5", line: "#0f1818", shell: "#2c3d3d" },
  ready: { bg: "#c9a961", fg: "#0f1818", line: "#c9a961", shell: "#a33b32" },
} as const;

function Cone({ n, day, now, assist, onReject }: { n: number; day: DayState; now: number; assist: Assist; onReject: (fillId: string) => void }) {
  const view = coneView(day, n, now);
  const c = COLOURS[view.state];
  const key = `cone-${n}`;
  return (
    <section aria-label={`Cone ${n}`} className="flex min-w-0 flex-col gap-2.5 rounded-2xl border-2 p-3.5" style={{ background: c.bg, color: c.fg, borderColor: c.line }}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[22px] font-bold">Cone {n}</h2>
        <span className="text-base font-semibold">{view.state === "empty" ? "Empty" : view.state === "bleeding" ? "Bleeding" : "Bled out"}</span>
      </div>
      <div aria-hidden className="relative min-h-0 flex-1" style={{ clipPath: "polygon(0 0, 100% 0, 66% 100%, 34% 100%)", background: c.shell }}>
        {view.state === "bleeding" ? <div className="absolute inset-x-0 bottom-0 bg-[#a33b32]" style={{ height: `${Math.round((100 * (90 - view.seconds)) / 90)}%` }} /> : null}
      </div>
      <div className="text-center">
        <div className="text-[54px] leading-none font-bold">{view.state === "empty" ? "1:30" : view.state === "bleeding" ? clock(view.seconds) : "Ready"}</div>
        <div className="mt-1.5 text-[17px] font-semibold">{view.state === "empty" ? "Ready for a bird" : view.state === "bleeding" ? "left to bleed" : `for ${clock(view.seconds)}`}</div>
      </div>
      {view.state === "empty" && !day.stunner?.ok ? (
        <Tap id={key} disabled onTap={() => {}} className={`min-h-[104px] px-2 text-xl leading-tight ${waitButton}`}>
          Check the stunner first
        </Tap>
      ) : view.state === "empty" ? (
        <Tap id={key} onTap={() => assist.record({ type: "fill", cone: n })} className={`min-h-[104px] px-2 text-[25px] leading-tight ${solid}`}>
          Neck cut: start
        </Tap>
      ) : view.state === "bleeding" ? (
        <Tap id={key} disabled onTap={() => {}} className="min-h-[104px] border-2 border-dashed border-[#8a9696] text-[25px]">
          Wait
        </Tap>
      ) : (
        <Tap id={key} onTap={() => assist.record({ type: "out", fillId: view.fillId, reject: null })} className={`min-h-[104px] text-[25px] ${solid}`}>
          Bird out
        </Tap>
      )}
      <Tap id={`${key}-reject`} disabled={view.state !== "ready"} onTap={() => view.state === "ready" && onReject(view.fillId)} className={`min-h-20 text-[19px] ${outline} ${view.state === "ready" ? "" : "invisible"}`}>
        Reject bird
      </Tap>
    </section>
  );
}

const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-[15px] text-muted">{label}</span>
    <span className="text-[32px] leading-none font-bold">{value}</span>
  </div>
);

/** The slaughter-man's knife and the scald tank. In view beside the timers: neither ever covers a bird that is bleeding. */
function Reminders({ day, now, assist, onScald }: { day: DayState; now: number; assist: Assist; onScald: () => void }) {
  const { since, changedAt } = day.cutKnife;
  const knifeNow = since >= CUT_KNIFE_EVERY;
  const due = scaldDueAt(day);
  const scaldNow = due !== null && due <= now;
  const bad = day.scald && !scaldOk(day.scald.temperatureC) ? (day.scald.temperatureC > SCALD_HIGH_C ? "too hot" : "too cool") : null;
  const box = "flex min-w-0 items-center justify-between gap-4 rounded-2xl border-2 px-5 py-3";
  return (
    <div className="grid flex-none grid-cols-2 gap-3.5 px-6 pb-4">
      <section aria-label="Your knife" className={`${box} ${knifeNow ? "border-teal bg-gold" : "border-teal/20 bg-white"}`}>
        <div role={knifeNow ? "alert" : undefined}>
          <h2 className="text-[22px] leading-tight font-bold">{knifeNow ? `Change knife: ${since} birds` : `Your knife: ${since} of ${CUT_KNIFE_EVERY} birds`}</h2>
          <p className="mt-0.5 text-base">{knifeNow ? "Put the used one in the steriliser." : changedAt ? `Changed ${formatTime(changedAt)}` : "Change at once if contaminated"}</p>
        </div>
        <Tap id="cut-knife" onTap={() => assist.record({ type: "knife", cause: knifeNow ? "fifty_birds" : "contaminated" })} className={`min-h-[76px] flex-none px-5 text-[18px] leading-tight ${knifeNow ? solid : outline}`}>
          {knifeNow ? (
            "Knife changed"
          ) : (
            <>
              Dirty, dropped or
              <br />
              blunt: changed
            </>
          )}
        </Tap>
      </section>
      <section aria-label="Scald tank" className={`${box} ${bad ? "border-[#a33a32] bg-[#a33a32] text-white" : scaldNow ? "border-teal bg-gold" : "border-teal/20 bg-white"}`}>
        <div role={bad || scaldNow ? "alert" : undefined}>
          <h2 className="text-[22px] leading-tight font-bold">{bad ? `Scald ${formatCelsius(day.scald!.temperatureC)}: ${bad}` : scaldNow ? "Probe the scald tank now" : `Scald tank ${day.scald ? formatCelsius(day.scald.temperatureC) : ""}`}</h2>
          <p className="mt-0.5 text-base">
            {bad ? `Put it right before the next dip: ${SCALD_LOW_C} to ${SCALD_HIGH_C} °C` : scaldNow || due === null ? `${SCALD_LOW_C} to ${SCALD_HIGH_C} °C, at the start and every ${SCALD_MINUTES} minutes` : `Checked ${formatTime(day.scald!.at)}, next at ${formatTime(new Date(due))}`}
          </p>
        </div>
        <Tap id="enter-scald" onTap={onScald} className={`min-h-[76px] flex-none px-5 text-[18px] ${bad ? gold : scaldNow ? solid : outline}`}>
          {bad ? "Check again" : "Enter temp"}
        </Tap>
      </section>
    </div>
  );
}

export function Cones({ assist, onFinish }: { assist: Assist; onFinish: () => void }) {
  const day = assist.day!;
  const [now, setNow] = useState(() => assist.now());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [scalding, setScalding] = useState(false);
  useSettle(`cones ${rejecting ?? ""} ${scalding}`);
  const clockNow = assist.now;
  useEffect(() => {
    const timer = setInterval(() => setNow(clockNow()), 250);
    return () => clearInterval(timer);
  }, [clockNow]);
  const reject = rejecting ? day.cones.find((c) => c.fillId === rejecting) : null;
  const toGo = birdsToGo(day) ?? 0;
  return (
    <>
      <main className="grid min-h-0 flex-1 grid-cols-5 gap-3.5 px-6 pt-5 pb-4">
        {Array.from({ length: CONES }, (_, i) => (
          <Cone key={i} n={i + 1} day={day} now={Math.max(now, 0)} assist={assist} onReject={setRejecting} />
        ))}
      </main>
      <Reminders day={day} now={now} assist={assist} onScald={() => setScalding(true)} />
      <footer className="flex flex-none items-center justify-between bg-cream px-6 py-3.5">
        <Stat label={toGo < 0 ? "Over the count" : "Still to go"} value={Math.abs(toGo)} />
        <Stat label="In cones" value={day.cones.length} />
        <Stat label="Passed on" value={day.passed} />
        <Stat label="Rejected" value={day.rejected} />
        <Stat label="DOA" value={day.fci?.deadOnArrival ?? 0} />
        <div className="flex gap-6">
          <Tap id="undo" disabled={!assist.canUndo} onTap={assist.undo} className={`min-h-20 px-6 text-lg disabled:opacity-50 ${outline}`}>
            Undo last
          </Tap>
          <Tap id="finish" onTap={onFinish} className={`min-h-20 px-6 text-lg ${solid}`}>
            Finish slaughter
          </Tap>
        </div>
      </footer>
      {scalding ? <EnterTemperature assist={assist} taking="scald_temp" onClose={() => setScalding(false)} /> : null}
      {reject ? (
        <RejectSheet
          key={reject.fillId}
          title={`Reject bird, cone ${reject.cone}`}
          sub="The bird has bled out. Saving this frees the cone."
          onClose={() => setRejecting(null)}
          onSave={({ reason, vet }) => {
            assist.record({ type: "out", fillId: reject.fillId, reject: { reason, vet } });
            setRejecting(null);
          }}
        />
      ) : null}
    </>
  );
}

// ---------- finish

const WHY = ["Birds received were miscounted", "Some birds were kept back", "A bird was missed or tapped twice"];

export function Finish({ assist, onBack }: { assist: Assist; onBack: () => void }) {
  const day = assist.day!;
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const left = birdsToGo(day) ?? 0;
  const finished = Boolean(day.finishedAt);
  const blocked = day.cones.length ? "Empty the cones first" : day.passed + day.rejected === 0 ? "No birds recorded yet" : assist.waiting ? `Waiting to send ${assist.waiting}: needs a signal` : left !== 0 && !note ? "Say why the count is out" : null;
  const run = async (body: unknown) => {
    setSaving(true);
    setError(await assist.act("day", body));
    setSaving(false);
  };
  const line = (label: string, value: number, strong = false) => (
    <div className={`flex items-baseline justify-between border-t border-teal/15 py-3.5 ${strong ? "text-[28px] font-bold" : "text-[22px]"}`}>
      <dt>{label}</dt>
      <dd className="font-bold">{value}</dd>
    </div>
  );
  return (
    <main className="grid flex-1 grid-cols-2 gap-8 p-8">
      <section className="rounded-2xl bg-cream p-8">
        <h1 className="mb-5 font-serif text-[44px] leading-none font-bold">{finished ? "Slaughter finished" : "Finish slaughter"}</h1>
        <dl>
          {line("Birds received", day.fci?.birdsReceived ?? 0)}
          {line("Dead on arrival", day.fci?.deadOnArrival ?? 0)}
          {line("Passed on", day.passed)}
          {line("Rejected", day.rejected)}
          {line("Still in cones", day.cones.length)}
          {line(left < 0 ? "Over the count" : "Not accounted for", Math.abs(left), true)}
        </dl>
      </section>
      <section className="flex flex-col gap-4">
        {finished ? (
          <>
            <p className="text-[26px] leading-snug">Saved at {formatTime(day.finishedAt!)}. The numbers are on the Slaughter page in the farm&apos;s app.</p>
            {assist.state!.practice ? (
              <Tap id="practise" disabled={saving} onTap={() => void run({ action: "practise", slaughterDayId: day.id })} className={`mt-auto min-h-[104px] text-2xl ${outline}`}>
                Practise again with a new day
              </Tap>
            ) : null}
          </>
        ) : (
          <>
            {left !== 0 ? (
              <>
                <h2 className="text-[24px] font-bold">Why is the count out by {Math.abs(left)}?</h2>
                {WHY.map((w) => (
                  <Tap key={w} id={`why-${w}`} pressed={note === w} onTap={() => setNote(w)} className={`min-h-[88px] border-2 border-teal px-6 text-left text-[22px] !font-semibold ${note === w ? solid : "bg-white text-teal"}`}>
                    {w}
                  </Tap>
                ))}
              </>
            ) : (
              <p className="text-[26px] leading-snug">Every bird is accounted for.</p>
            )}
            {error ? (
              <p role="alert" className="text-xl font-semibold text-[#a33a32]">
                {error}
              </p>
            ) : null}
            <div className="mt-auto grid grid-cols-2 gap-4">
              <Tap id="finish-back" onTap={onBack} className={`min-h-[120px] text-2xl ${outline}`}>
                Back to the cones
              </Tap>
              <Tap
                id="finish-save"
                disabled={blocked !== null || saving}
                onTap={() => void run({ action: "finish", slaughterDayId: day.id, personId: assist.me!.personId, note: left !== 0 ? note : null })}
                className={`min-h-[120px] px-4 text-2xl ${blocked ? waitButton : gold}`}
              >
                {blocked ?? (saving ? "Saving" : "Finish slaughter")}
              </Tap>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
