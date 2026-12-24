"use client";

import { type ReactNode, useEffect, useState } from "react";
import { type Station, processed } from "@/lib/assist";
import { formatDate, formatDateWithDay, formatTime } from "@/lib/format";
import { CleanRoom } from "./CleanRoom";
import { Evisceration } from "./Evisceration";
import { Cones, Fci, Finish, Stunner } from "./Slaughter";
import { OtherBirds } from "./OtherBirds";
import { DarkHead, Roundel, Stage, Tap, darkButton, gold, outline, solid, useScreenOn, useSettle } from "./parts";
import { type Assist, useAssist } from "./useAssist";

const NAMES: Record<Station, string> = { slaughter: "Slaughter-man", evisceration: "Evisceration", clean_room: "Clean room / QC" };
type View = "stations" | "join" | "batch" | "stunner" | "fci" | "cones" | "finish";

/** Keeps the page and its files on the iPad, so it opens without a signal. */
function useOpensOffline() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    const keep = async () => {
      await navigator.serviceWorker.register("/assist-sw.js", { scope: "/assist" });
      const { active } = await navigator.serviceWorker.ready;
      const paths = performance.getEntriesByType("resource").map((e) => new URL(e.name)).filter((u) => u.origin === location.origin).map((u) => u.pathname);
      active?.postMessage({ type: "keep", paths });
    };
    // After the page has settled, so every file it uses is on the list.
    const timer = setTimeout(() => void keep().catch(() => {}), 1500);
    return () => clearTimeout(timer);
  }, []);
}

export function AssistApp() {
  const assist = useAssist();
  const [view, setView] = useState<View | null>(null);
  const [joining, setJoining] = useState<Station>("slaughter");
  useOpensOffline();
  const { day, me, state } = assist;
  const working = Boolean(me && day);
  useScreenOn(working);
  useSettle(view ?? "start");

  if (!assist.ready || (assist.paired === null && !assist.offline)) return <Stage dark>{null}</Stage>;
  if (assist.paired === null) return <Notice title="No signal" text="This iPad has not been set up yet. It needs a signal the first time." />;
  if (!assist.paired || !state) return <Pair assist={assist} />;

  // Reopened part way through: straight back to where the day had got to.
  const next: View = !day?.batch ? "batch" : !day.stunner?.ok ? "stunner" : !day.fci ? "fci" : day.finishedAt ? "finish" : "cones";
  const chosen = view ?? (me ? next : "stations");
  if (chosen === "stations" || (!me && chosen !== "join")) {
    return (
      <Stations
        assist={assist}
        onPick={(station) => {
          setJoining(station);
          setView("join");
        }}
      />
    );
  }
  if (chosen === "join" || !me) {
    return (
      <Join
        assist={assist}
        station={joining}
        onBack={() => setView("stations")}
        onPick={(personId) => {
          assist.setMe({ station: joining, personId });
          setView(joining === "slaughter" ? next : null);
        }}
      />
    );
  }
  const leave = () => {
    assist.setMe(null);
    setView("stations");
  };
  const name = state.people.find((p) => p.id === me.personId)?.name ?? "";
  if (me.station !== "slaughter") {
    if (!day?.fci) {
      return (
        <Notice title="Waiting for the slaughter-man" text="This opens by itself once the stunner check and FCI are done.">
          <Tap id="waiting-leave" onTap={leave} className={darkButton}>
            Change station
          </Tap>
        </Notice>
      );
    }
    return (
      <Stage>
        <Header assist={assist} name={name} onLeave={leave}>
          <Counts assist={assist} />
        </Header>
        {me.station === "evisceration" ? <Evisceration key={me.personId} assist={assist} name={name} /> : <CleanRoom assist={assist} />}
        <Problems assist={assist} />
      </Stage>
    );
  }
  if (chosen === "batch" || !day?.batch) return <PickBatch assist={assist} onBack={() => setView("stations")} onDone={() => setView(null)} />;
  // The checks cannot be skipped before the first bird. After a fault later in the day the cones stay
  // open, so birds already bleeding can come out, but no new bird can go in.
  const screen: View = chosen === "stunner" || (!day.stunner?.ok && !(day.startedAt && day.fci)) ? "stunner" : chosen === "fci" || !day.fci ? "fci" : day.finishedAt || chosen === "finish" ? "finish" : "cones";
  return (
    <Stage>
      <Header assist={assist} name={name} onLeave={leave}>
          <div className="flex items-baseline gap-2 rounded-lg bg-gold px-4 py-2.5 text-teal">
            <span className="text-[15px] font-semibold">Passed on</span>
            <span className="text-2xl leading-none font-bold">{day.passed}</span>
          </div>
          {screen === "cones" ? (
            <>
              <Tap id="to-stunner" onTap={() => setView("stunner")} className="min-h-[60px] border border-gold/60 px-4 text-[15px] !font-semibold">
                Stunner check
              </Tap>
              <Tap id="to-fci" onTap={() => setView("fci")} className="min-h-[60px] border border-gold/60 px-4 text-[15px] !font-semibold">
                FCI numbers
              </Tap>
            </>
          ) : (screen === "stunner" || screen === "fci") && day.startedAt ? (
            <Tap id="to-cones" onTap={() => setView("cones")} className="min-h-[60px] border border-gold/60 px-4 text-[15px] !font-semibold">
              Back to the cones
            </Tap>
          ) : null}
      </Header>
      {screen === "stunner" ? (
        <Stunner key="stunner" assist={assist} onDone={() => setView(day.fci ? "cones" : "fci")} />
      ) : screen === "fci" ? (
        <Fci key={day.batch.id} assist={assist} onDone={() => setView("cones")} onStunner={() => setView("stunner")} onBatch={() => setView("batch")} />
      ) : screen === "finish" ? (
        <Finish assist={assist} onBack={() => setView("cones")} />
      ) : (
        <Cones assist={assist} onFinish={() => setView("finish")} />
      )}
      <Problems assist={assist} />
    </Stage>
  );
}

/** The bar across the top of every station: the birds, who is on this iPad, and whether everything has been sent. */
function Header({ assist, name, onLeave, children }: { assist: Assist; name: string; onLeave: () => void; children: ReactNode }) {
  return (
    <header className="flex h-[76px] flex-none items-center justify-between gap-4 bg-teal px-6 text-cream">
      <div className="flex items-center gap-3.5">
        <Roundel size={48} />
        <div className="flex flex-col">
          <span className="font-serif text-2xl leading-[1.1] font-bold text-gold">Slaughter Assist</span>
          <span className="text-sm">
            Batch {assist.day?.batch?.code}, {name}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2">{children}</div>
      <div className="flex items-center gap-3.5">
        <Saved assist={assist} />
        <Tap id="leave" onTap={onLeave} className="min-h-[60px] border border-gold px-5 text-[15px] !font-semibold">
          Change station
        </Tap>
      </div>
    </header>
  );
}

/** Birds through each station so far. */
function stationCounts(assist: Assist): Record<Station, number> {
  const { day } = assist;
  if (!day) return { slaughter: 0, evisceration: 0, clean_room: 0 };
  const { done, racked } = processed(day);
  return { slaughter: day.passed, evisceration: done, clean_room: racked };
}

function Counts({ assist }: { assist: Assist }) {
  const counts = stationCounts(assist);
  return ([["slaughter", "Slaughter"], ["evisceration", "Evisceration"], ["clean_room", "Clean room"]] as const).map(([station, label]) => (
    <div key={station} className={`flex items-baseline gap-2 rounded-lg px-4 py-2.5 ${station === assist.me?.station ? "bg-gold text-teal" : "bg-[#1d2b2b] text-cream"}`}>
      <span className="text-[15px] font-semibold">{label}</span>
      <span className="text-2xl leading-none font-bold">{counts[station]}</span>
    </div>
  ));
}

function Saved({ assist }: { assist: Assist }) {
  const { waiting, offline } = assist;
  return (
    <span role="status" className={`max-w-[170px] text-right text-sm leading-tight ${offline ? "font-bold text-gold" : ""}`}>
      {offline ? (waiting ? `No signal. ${waiting} kept on this iPad` : "No signal. Carry on") : waiting ? `Sending ${waiting}` : "All saved"}
    </span>
  );
}

/** Taps the server would not accept: shown until someone has read them, never dropped silently. */
function Problems({ assist }: { assist: Assist }) {
  if (!assist.problems.length) return null;
  return (
    <div role="alert" className="absolute inset-x-6 bottom-6 z-40 flex items-center justify-between gap-6 rounded-2xl bg-[#a33a32] p-6 text-white shadow-2xl">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold">{assist.problems.length === 1 ? "One tap was not saved" : `${assist.problems.length} taps were not saved`}</h2>
        {assist.problems.slice(-3).map((p) => (
          <p key={p.id} className="text-lg">
            {p.at ? `${formatTime(p.at)}: ` : ""}
            {p.error}
          </p>
        ))}
      </div>
      <Tap id="problems-ok" onTap={assist.clearProblems} className={`min-h-20 flex-none px-8 text-xl ${outline}`}>
        I have read this
      </Tap>
    </div>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <Stage dark>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Roundel size={120} />
        <h1 className="font-serif text-[56px] font-bold text-gold">{title}</h1>
        <p className="text-2xl">{text}</p>
        {children}
      </div>
    </Stage>
  );
}

function Pair({ assist }: { assist: Assist }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const press = (key: string) => {
    setError(null);
    setCode((c) => (key === "back" ? c.slice(0, -1) : (c + key).slice(0, 8)));
  };
  const send = async () => {
    setBusy(true);
    const problem = await assist.act("pair", { code });
    setBusy(false);
    setError(problem);
    if (problem) setCode("");
  };
  const pad = "min-h-0 text-[40px]";
  return (
    <Stage dark>
      <DarkHead title="Set up this iPad" sub="The farm owner gets a code in the farm app: Processing, then Set up iPads for Slaughter Assist." />
      <main className="grid flex-1 grid-cols-2 gap-10 px-8 pb-8">
        <section className="flex flex-col justify-center gap-6">
          <p className="text-[26px]">Type the eight numbers</p>
          <p aria-live="polite" aria-label="Code typed so far" className="rounded-2xl border-2 border-gold px-6 py-8 text-center text-[64px] leading-none font-bold tracking-[0.12em]">
            {code.padEnd(8, "·").replace(/^(.{4})/, "$1 ")}
          </p>
          <p role="alert" className="min-h-8 text-xl font-semibold text-gold">
            {error}
          </p>
          <p className="text-lg">
            First tap Share, then Add to Home Screen, and open Slaughter Assist from there. Then type the code. The iPad only needs this once.
            {assist.waiting ? ` ${assist.waiting} records on this iPad will be sent once it is set up again.` : ""}
          </p>
        </section>
        <section className="grid grid-cols-3 grid-rows-4 gap-4">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0"].map((k) => (
            <button key={k} type="button" aria-label={k === "back" ? "Delete the last number" : k} onClick={() => press(k)} className={`cursor-pointer rounded-2xl bg-cream-50 font-bold text-teal ${pad}`}>
              {k === "back" ? "←" : k}
            </button>
          ))}
          <Tap id="pair" disabled={code.length !== 8 || busy} onTap={() => void send()} className={`${pad} !text-[28px] disabled:opacity-50 ${gold}`}>
            {busy ? "Checking" : "Set up"}
          </Tap>
        </section>
      </main>
    </Stage>
  );
}

const STATION_CARDS: { station: Station; text: string; counted: string }[] = [
  { station: "slaughter", text: "Stunner check, FCI and bird numbers, then the five bleed cone timers.", counted: "birds passed on" },
  { station: "evisceration", text: "Count birds, reject whole or part, knife change every 5.", counted: "birds done" },
  { station: "clean_room", text: "Birds onto racks in pre-chill, then each rack into the chiller.", counted: "birds on racks" },
];

function Stations({ assist, onPick }: { assist: Assist; onPick: (station: Station) => void }) {
  const { day, state } = assist;
  const counts = stationCounts(assist);
  const sub = !day ? "No slaughter started today." : `Batch ${day.batch?.code ?? "not chosen"}, ${formatDateWithDay(day.date)}. ${day.closedAt ? `Day closed ${formatTime(day.closedAt)}.` : day.finishedAt ? `Slaughter finished ${formatTime(day.finishedAt)}.` : day.startedAt ? `Slaughter started ${formatTime(day.startedAt)}.` : "Slaughter has not started."}`;
  return (
    <Stage dark>
      <DarkHead title="Choose your station" sub={sub} action={<Saved assist={assist} />} />
      <main className="grid flex-1 grid-cols-3 gap-5 px-8 pb-8">
        {STATION_CARDS.map(({ station, text, counted }) => {
          const who = state!.presence.filter((p) => p.station === station && !p.thisDevice).map((p) => state!.people.find((x) => x.id === p.personId)?.name).filter(Boolean);
          const early = station !== "slaughter" && !day?.fci;
          return (
            <Tap key={station} id={`station-${station}`} onTap={() => onPick(station)} className="flex flex-col justify-between rounded-2xl bg-cream-50 p-7 text-left !font-normal text-teal">
              <span className="flex flex-col gap-2.5">
                <span className="font-serif text-[42px] leading-none font-bold">{NAMES[station]}</span>
                <span className="text-lg leading-normal text-ink">{text}</span>
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-[88px] leading-none font-bold">{counts[station]}</span>
                <span className="text-lg text-muted">{counted}</span>
              </span>
              <span className="flex flex-col gap-3.5">
                <span className="text-[17px] font-semibold">{who.length ? `${who.join(" and ")} on this station` : early ? "Opens once the FCI is done" : "Nobody here now"}</span>
                <span className={`flex min-h-[76px] items-center justify-center rounded-xl text-[22px] font-bold ${who.length || early ? solid : gold}`}>{who.length || early ? "Join station" : "Start here"}</span>
              </span>
            </Tap>
          );
        })}
      </main>
      <p className="px-8 pb-4 text-sm text-cream/70">
        {state!.farm.name}, {state!.device.name}
      </p>
    </Stage>
  );
}

const JOIN_NOTES: Record<Station, string> = {
  slaughter: "Your name goes on the stunner check, the FCI and every bird.",
  evisceration: "One iPad each: your birds and your knife changes are counted under your name.",
  clean_room: "Your name goes on every bird, rack and temperature.",
};

function Join({ assist, station, onPick, onBack }: { assist: Assist; station: Station; onPick: (personId: string) => void; onBack: () => void }) {
  const { people, presence } = assist.state!;
  const cols = people.length > 6 ? "grid-cols-4" : people.length > 4 ? "grid-cols-3" : "grid-cols-2";
  return (
    <Stage dark>
      <DarkHead
        title={`${NAMES[station]}: tap your name`}
        sub={JOIN_NOTES[station]}
        action={
          <Tap id="join-back" onTap={onBack} className={darkButton}>
            Back to stations
          </Tap>
        }
      />
      {people.length === 0 ? (
        <p className="px-8 text-[26px] leading-snug">There are no names yet. The farm owner adds them in the farm app: Processing, then Set up iPads for Slaughter Assist.</p>
      ) : (
        <main className={`grid min-h-0 flex-1 auto-rows-fr gap-5 overflow-y-auto px-8 pb-8 ${cols}`}>
          {people.map((p) => {
            const at = presence.find((x) => x.personId === p.id && !x.thisDevice);
            return (
              <Tap key={p.id} id={`person-${p.id}`} onTap={() => onPick(p.id)} className="flex min-h-[120px] flex-col items-center justify-center gap-2 bg-cream-50 px-3 text-teal">
                <span className="text-[46px] leading-none">{p.name}</span>
                <span className="text-lg font-normal text-muted">{at ? `On ${NAMES[at.station].toLowerCase()}, another iPad` : "Free to join"}</span>
              </Tap>
            );
          })}
        </main>
      )}
    </Stage>
  );
}

function PickBatch({ assist, onDone, onBack }: { assist: Assist; onDone: () => void; onBack: () => void }) {
  const { batches } = assist.state!;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Details already typed in: "Change them" opens them straight away.
  const [typing, setTyping] = useState(Boolean(assist.day?.batch?.source));
  const pick = async (batchId: string) => {
    if (busy) return;
    setBusy(true);
    const problem = await assist.act("day", { action: "batch", batchId });
    setBusy(false);
    setError(problem);
    if (!problem) onDone();
  };
  if (typing) return <OtherBirds assist={assist} onBack={() => setTyping(false)} onDone={onDone} />;
  const sorted = [...batches].sort((a, b) => Number(b.dueThisWeek) - Number(a.dueThisWeek));
  return (
    <Stage dark>
      <DarkHead
        title="Which batch today?"
        sub={batches.length ? "Tap the batch being slaughtered. If it is not here, tap New slaughter." : "There are no batches on pasture in the current season. Tap New slaughter to enter the birds."}
        action={
          <Tap id="batch-back" onTap={onBack} className={darkButton}>
            Back to stations
          </Tap>
        }
      />
      {error ? (
        <p role="alert" className="px-8 pb-4 text-xl font-semibold text-gold">
          {error}
        </p>
      ) : null}
      <main className="grid min-h-0 flex-1 auto-rows-[minmax(190px,1fr)] grid-cols-3 gap-5 overflow-y-auto px-8 pb-8">
        {sorted.map((b) => (
          <Tap key={b.id} id={`batch-${b.id}`} disabled={busy} onTap={() => void pick(b.id)} className={`flex flex-col items-center justify-center gap-2 disabled:opacity-60 ${b.dueThisWeek ? gold : "bg-cream-50 text-teal"}`}>
            <span className="text-[46px] leading-none">{b.code}</span>
            <span className="text-lg font-normal">
              {b.birdsSet} birds set{b.arrivalDate ? `, arrived ${formatDate(b.arrivalDate)}` : ""}
            </span>
            {b.dueThisWeek ? <span className="text-lg">Due this week</span> : null}
          </Tap>
        ))}
        <Tap id="new-slaughter" onTap={() => setTyping(true)} className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gold px-4 text-cream">
          <span className="text-[34px] leading-none">New slaughter</span>
          <span className="text-lg font-normal">Not listed? Enter the FCI details</span>
        </Tap>
      </main>
    </Stage>
  );
}
