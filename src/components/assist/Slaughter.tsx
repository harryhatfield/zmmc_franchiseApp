"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  CONES,
  type DayState,
  REJECT_REASONS,
  SALMONELLA,
  type RejectReason,
  type StunnerUnit,
  birdsToGo,
  clock,
  coneView,
  fciChecks,
  mortalityPercent,
  stunnerChecks,
  wasteClass,
} from "@/lib/assist";
import { daysBetween, todayInLondon } from "@/lib/dates";
import { formatDate, formatTime } from "@/lib/format";
import { BLUE, CheckRow, Tap, gold, outline, solid, useSettle } from "./parts";
import type { Assist } from "./useAssist";

const BREEDS: Record<string, string> = { hubbard_787: "Hubbard 787", hubbard_757: "Hubbard 757" };
const waitButton = "border-2 border-dashed border-muted bg-transparent !font-semibold text-muted";

// ---------- stunner

export function Stunner({ assist, onDone }: { assist: Assist; onDone: () => void }) {
  const last = assist.day!.stunner;
  const [unit, setUnit] = useState<StunnerUnit>(last && !last.ok ? last.unit : "main");
  const [fault, setFault] = useState(Boolean(last && !last.ok));
  const [ticks, setTicks] = useState([false, false, false, false]);
  useSettle(`stunner ${unit} ${fault}`);
  const started = Boolean(assist.day!.startedAt);
  const again = (next: StunnerUnit) => {
    setUnit(next);
    setFault(false);
    setTicks([false, false, false, false]);
  };
  if (fault) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-6 pt-10 pb-6">
        <div role="alert" className="flex flex-1 flex-col justify-center gap-5 rounded-2xl bg-[#a33a32] px-14 text-white">
          <h1 className="font-serif text-[76px] leading-none font-bold">{started ? "Stop: do not stun another bird" : "Do not start slaughter"}</h1>
          <p className="text-[28px] leading-snug">
            {unit === "main" ? "Switch the stunner off and put it to one side. Check the back-up before you go on." : "Neither stunner is working. Wait until one is fixed and checked."}
          </p>
          <p className="text-xl">The fault is saved with the time and your name.{started ? " Birds already in the cones can still come out: tap Back to the cones." : ""}</p>
        </div>
        <div className="grid grid-cols-2 gap-5">
          <Tap id="stunner-again" onTap={() => again(unit)} className={`min-h-[132px] text-[28px] ${outline}`}>
            Fixed: check it again
          </Tap>
          {unit === "main" ? (
            <Tap id="stunner-swap" onTap={() => again("backup")} className={`min-h-[132px] text-[28px] ${gold}`}>
              Check the back-up stunner
            </Tap>
          ) : null}
        </div>
      </main>
    );
  }
  const ready = ticks.every(Boolean);
  return (
    <main className="grid flex-1 grid-cols-[minmax(0,1fr)_350px] gap-6 p-6">
      <section className="flex flex-col gap-4">
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold">{unit === "main" ? "Stunner check" : "Back-up stunner check"}</h1>
          <p className="mt-2 text-[19px]">{started ? "" : "Do this before the first bird. "}Tick each one as you check it.</p>
        </div>
        {stunnerChecks(unit).map((label, i) => (
          <CheckRow key={label} id={`stunner-${i}`} label={label} on={ticks[i]} onTap={() => setTicks((t) => t.map((v, j) => (j === i ? !v : v)))} />
        ))}
      </section>
      <section className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-1.5 rounded-[14px] bg-cream p-6">
          <h2 className="text-xl font-bold">Lowest current for chickens</h2>
          <span className="text-[68px] leading-[1.1] font-bold">240 mA</span>
          <span className="text-[17px] text-muted">For each bird, stunned on the head.</span>
        </div>
        <Tap
          id="stunner-ok"
          disabled={!ready}
          onTap={() => {
            assist.record({ type: "stunner", unit, ok: true });
            onDone();
          }}
          className={`flex-1 px-6 leading-tight ${ready ? `text-[32px] ${gold}` : `text-2xl ${waitButton}`}`}
        >
          {ready ? (assist.day!.fci ? "Stunner working: carry on" : "Stunner working: go to FCI") : "Tick all four checks first"}
        </Tap>
        <Tap
          id="stunner-fault"
          onTap={() => {
            assist.record({ type: "stunner", unit, ok: false });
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
  const problem = birds < 1 ? "Enter the birds received" : dead > birds ? "More dead than received: check the numbers" : !ticks.every(Boolean) ? `Tick all three FCI checks to ${day.startedAt ? "save" : "start"}` : null;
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
              <Row label="Salmonella" warn={source.salmonella === "positive"}>
                {SALMONELLA.find((s) => s.value === source.salmonella)!.label}
              </Row>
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
          {checks.map((label, i) => (
            <CheckRow key={label} id={`fci-${i}`} size="small" label={label} on={ticks[i]} onTap={() => setTicks((t) => t.map((v, j) => (j === i ? !v : v)))} />
          ))}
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

export function Cones({ assist, onFinish }: { assist: Assist; onFinish: () => void }) {
  const day = assist.day!;
  const [now, setNow] = useState(() => assist.now());
  const [rejecting, setRejecting] = useState<string | null>(null);
  useSettle(`cones ${rejecting ?? ""}`);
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
      {reject ? <RejectSheet key={reject.fillId} cone={reject.cone} assist={assist} fillId={reject.fillId} onClose={() => setRejecting(null)} /> : null}
    </>
  );
}

function RejectSheet({ cone, fillId, assist, onClose }: { cone: number; fillId: string; assist: Assist; onClose: () => void }) {
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [vet, setVet] = useState(false);
  const disease = reason !== null && wasteClass(reason, false) === 2;
  const two = disease || vet;
  const klass = "flex min-h-[124px] flex-col justify-center gap-1.5 border-[3px] px-6 text-left";
  return (
    <div role="dialog" aria-label={`Reject bird, cone ${cone}`} className="absolute inset-x-0 top-[76px] bottom-0 flex flex-col gap-5 bg-cream-50 px-8 py-7">
      <div className="flex items-center justify-between gap-5">
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold text-teal">Reject bird, cone {cone}</h1>
          <p className="mt-2 text-[19px] text-muted">The bird has bled out. Saving this frees the cone.</p>
        </div>
        <Tap id="reject-cancel" onTap={onClose} className={`min-h-20 px-8 text-xl ${outline}`}>
          Cancel
        </Tap>
      </div>
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)_440px] gap-8">
        <div className="flex flex-col gap-3.5">
          <h2 className="text-[21px] font-bold">Why?</h2>
          <div className="grid grid-cols-2 gap-3">
            {REJECT_REASONS.map((r) => (
              <Tap key={r.value} id={`why-${r.value}`} pressed={reason === r.value} onTap={() => setReason(r.value)} className={`min-h-20 border-2 border-teal px-4 text-left text-[19px] !font-semibold ${reason === r.value ? solid : "bg-white text-teal"}`}>
                {r.label}
              </Tap>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3.5">
          <h2 className="text-[21px] font-bold">Which class?</h2>
          <Tap id="class-3" pressed={!two} disabled={disease} onTap={() => setVet(false)} className={`${klass} border-teal ${two ? "bg-white text-teal" : solid}`}>
            <span className="text-[30px]">Class 3</span>
            <span className="text-lg leading-snug font-medium">{disease ? "Not for birds with signs of disease." : "No stain. Class 3 bin."}</span>
          </Tap>
          <button type="button" aria-pressed={two} onClick={() => setVet(true)} className={`cursor-pointer rounded-xl font-bold ${klass}`} style={{ borderColor: BLUE, background: two ? BLUE : "#ffffff", color: two ? "#ffffff" : BLUE }}>
            <span className="text-[30px]">Class 2</span>
            <span className="text-lg leading-snug font-medium">{disease ? "Signs of disease. Slash it, stain it blue, class 2 bin." : "If the FSA vet tells you to. Slash it, stain it blue, class 2 bin."}</span>
          </button>
          <button
            type="button"
            disabled={!reason}
            onClick={() => {
              if (!reason) return;
              assist.record({ type: "out", fillId, reject: { reason, vet } });
              onClose();
            }}
            className="mt-auto min-h-[120px] cursor-pointer rounded-[14px] text-[26px] font-bold text-white"
            style={{ background: !reason ? "#4b5757" : two ? BLUE : "#0f1818" }}
          >
            {!reason ? "Pick a reason first" : two ? "Slashed and stained: save" : "In class 3 bin: save"}
          </button>
        </div>
      </div>
    </div>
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
