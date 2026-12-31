"use client";

import { type ReactNode, useEffect, useState } from "react";
import { RACK_BIRDS, ROOM_READING_MINUTES, SCALD_HIGH_C, SCALD_LOW_C, chillerNow, currentRack, howLong, processed, roomDueAt, tooWarm } from "@/lib/assist";
import { formatTime } from "@/lib/format";
import { FRIDGE_LIMIT_C, formatCelsius } from "@/lib/slaughter";
import { Tap, gold, outline, solid, useSettle } from "./parts";
import type { Assist } from "./useAssist";

type Taking = "room_temp" | "chiller_temp" | "probe" | "scald_temp";
type Open = null | "move" | "close" | { taking: Taking; from: null | "move" };

const TITLES: Record<Taking, { title: string; sub: string; start: number }> = {
  room_temp: { title: "Pre-chill room temperature", sub: "Read the monitor in the room and match the number.", start: 12 },
  chiller_temp: { title: "Chiller temperature", sub: "Read the chiller's monitor and match the number.", start: 4 },
  probe: { title: "Probe a bird", sub: "Put a clean probe in the thickest part of a breast, and wait for the number to settle.", start: 4 },
  scald_temp: { title: "Scald tank temperature", sub: `Stir the water and probe it. It must be ${SCALD_LOW_C} to ${SCALD_HIGH_C} °C.`, start: 53 },
};

export function CleanRoom({ assist }: { assist: Assist }) {
  const day = assist.day!;
  const [now, setNow] = useState(() => assist.now());
  const [open, setOpen] = useState<Open>(null);
  // The rack whose "full" alert has been answered with "Not yet".
  const [later, setLater] = useState<number | null>(null);
  // Changed by hand while moving a rack, on top of the taps. Kept here so entering a temperature part way does not lose it.
  const [extra, setExtra] = useState(0);
  const closeSheet = () => {
    setExtra(0);
    setOpen(null);
  };
  const clockNow = assist.now;
  useEffect(() => {
    const timer = setInterval(() => setNow(clockNow()), 1000);
    return () => clearInterval(timer);
  }, [clockNow]);

  const rack = currentRack(day);
  const counts = processed(day);
  const full = rack.birds >= RACK_BIRDS;
  const chiller = chillerNow(day);
  const alert = !open && chiller.probeNeeded ? "probe" : !open && full && later !== rack.rack ? "full" : null;
  useSettle(`clean ${typeof open === "string" ? open : (open?.taking ?? "")} ${alert ?? ""}`);

  if (alert === "probe") {
    return (
      <div role="alertdialog" aria-label="Chiller too warm" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-8 bg-[#a33a32] px-16 text-center text-white">
        <h1 className="font-serif text-[88px] leading-none font-bold">Chiller is at {formatCelsius(chiller.latest!.temperatureC)}</h1>
        <p className="text-[28px] leading-snug font-semibold">
          It should stay at {FRIDGE_LIMIT_C} °C or below. Check the door and the chiller, then probe a bird.
        </p>
        <Tap id="probe-now" onTap={() => setOpen({ taking: "probe", from: null })} className={`min-h-[140px] w-[620px] text-[40px] ${gold}`}>
          Probe a bird now
        </Tap>
      </div>
    );
  }
  if (alert === "full") {
    return (
      <div role="alertdialog" aria-label="Move the rack" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-8 bg-gold text-center text-teal">
        <h1 className="font-serif text-[104px] leading-none font-bold">
          Rack {rack.rack} is full:
          <br />
          move it to the chiller
        </h1>
        <p className="text-[28px] font-semibold">
          {rack.birds} birds. First bird on at {formatTime(rack.firstAt!)}, {howLong(rack.firstAt!, now)} ago.
        </p>
        <Tap id="move-now" onTap={() => setOpen("move")} className={`min-h-[140px] w-[620px] text-[40px] ${solid}`}>
          Move it now
        </Tap>
        <Tap id="move-later" onTap={() => setLater(rack.rack)} className="min-h-[88px] w-[300px] border-2 border-teal text-2xl">
          Not yet
        </Tap>
      </div>
    );
  }

  const roomDue = roomDueAt(day);
  const roomOver = roomDue !== null && roomDue <= now;
  const chillerOver = chiller.dueAt !== null && chiller.dueAt <= now;
  const inside = day.racks.filter((r) => r.chilled);
  const allIn = Boolean(day.finishedAt) && rack.birds === 0;

  return (
    <>
      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_440px] gap-5 p-6">
        <div className="flex flex-col gap-[18px]">
          <section className="flex flex-col gap-[18px] rounded-2xl bg-cream p-6">
            <div className="flex items-end justify-between gap-5">
              <div className="flex flex-col gap-2.5">
                <h1 className="font-serif text-[40px] leading-none font-bold">Loading rack {rack.rack}</h1>
                <span className="text-[19px] font-semibold">{rack.firstAt ? `First bird on at ${formatTime(rack.firstAt)}` : "No birds on yet"}</span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span aria-live="polite" className="text-[88px] leading-[.85] font-bold">
                  {rack.birds}
                </span>
                <span className="text-[22px] font-semibold">{rack.birds === 1 ? "bird" : "birds"}</span>
              </div>
            </div>
            <div role="img" aria-label={`${rack.birds} of about ${RACK_BIRDS} birds`} className="h-11 overflow-hidden rounded-[10px] border-[3px] border-teal bg-white">
              <div className="h-full bg-gold" style={{ width: `${Math.min(100, Math.round((100 * rack.birds) / RACK_BIRDS))}%` }} />
            </div>
            <div className="flex justify-between text-lg">
              <span className="font-semibold">{full ? "Full: move it to the chiller" : rack.birds >= RACK_BIRDS - 15 ? "Nearly full" : `Room for about ${RACK_BIRDS - rack.birds} more`}</span>
              <span className="text-muted">Full is about {RACK_BIRDS}</span>
            </div>
          </section>
          <Tap id="bird-on-rack" onTap={() => assist.record({ type: "racked", rack: rack.rack })} className="flex flex-1 flex-col items-center justify-center gap-2 !rounded-[20px] bg-teal text-gold">
            <span className="text-[60px] leading-tight">Bird on rack</span>
            <span className="text-[19px] font-normal text-cream">{counts.waitingToRack < 0 ? `${-counts.waitingToRack} more than evisceration has counted` : `${counts.waitingToRack} waiting from evisceration`}</span>
          </Tap>
          <div className="grid grid-cols-2 gap-[18px]">
            <Tap id="undo" disabled={!assist.canUndo} onTap={assist.undo} className={`min-h-[110px] text-[22px] disabled:opacity-50 ${outline}`}>
              Undo last
            </Tap>
            {allIn ? (
              <Tap id="close-day" onTap={() => setOpen("close")} className={`min-h-[110px] text-[26px] ${day.closedAt ? outline : gold}`}>
                {day.closedAt ? "Day closed" : "Close the day"}
              </Tap>
            ) : (
              <Tap id="rack-in" disabled={!rack.birds} onTap={() => setOpen("move")} className={`min-h-[110px] border-2 border-teal text-[26px] text-teal disabled:opacity-50 ${full ? "bg-gold" : "bg-white"}`}>
                Rack into chiller
              </Tap>
            )}
          </div>
        </div>

        <aside className="flex min-h-0 flex-col gap-3.5">
          <h2 className="text-[21px] font-bold">1. Pre-chill room</h2>
          <section className={`rounded-2xl border border-teal/20 p-5 ${full ? "bg-gold" : "bg-cream"}`}>
            <div className="flex items-baseline justify-between">
              <span className="text-[21px] font-bold">Rack {rack.rack}</span>
              <span className="text-[17px] font-semibold">{rack.birds} {rack.birds === 1 ? "bird" : "birds"} in</span>
            </div>
            <div className="mt-3 text-[44px] leading-none font-bold">{rack.firstAt ? howLong(rack.firstAt, now) : "Empty"}</div>
            <div className="mt-1.5 text-base">{rack.firstAt ? `since the first bird, at ${formatTime(rack.firstAt)}` : "The time starts with the first bird"}</div>
          </section>
          <section className={`flex items-center justify-between gap-3 rounded-2xl border border-teal/20 px-5 py-4 ${roomOver ? "bg-gold" : "bg-white"}`}>
            <div>
              <div className="text-[17px] font-bold">{roomOver ? "Room reading due now" : "Pre-chill room temperature"}</div>
              <div className={`mt-1.5 leading-none font-bold ${day.room ? "text-[44px]" : "text-[26px]"}`}>{day.room ? formatCelsius(day.room.temperatureC) : "No reading yet"}</div>
              <div className="mt-1.5 text-base">
                {day.room ? `Entered ${formatTime(day.room.at)}` : `Every ${ROOM_READING_MINUTES} minutes while a rack fills`}
                {day.room && roomDue !== null && !roomOver ? `, next at ${formatTime(new Date(roomDue))}` : ""}
              </div>
            </div>
            <Tap id="enter-room" onTap={() => setOpen({ taking: "room_temp", from: null })} className={`min-h-[88px] flex-none px-[22px] text-[19px] ${solid}`}>
              Enter temp
            </Tap>
          </section>
          <section className={`mt-auto flex flex-col gap-3 rounded-2xl border border-teal/20 p-5 ${chillerOver ? "bg-gold" : "bg-white"}`}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-[21px] font-bold">2. Chiller</h2>
              <span className="text-[17px] font-semibold">{counts.chilled} {counts.chilled === 1 ? "bird" : "birds"} in</span>
            </div>
            {inside.slice(-2).map((r) => (
              <div key={r.rack} className="flex justify-between gap-3 border-t border-teal/20 pt-2.5 text-[17px]">
                <span className="font-semibold">
                  Rack {r.rack}, {r.chilled!.birds} birds
                </span>
                <span>{r.firstAt ? `Pre-chill ${formatTime(r.firstAt)} to ${formatTime(r.chilled!.at)}` : `In at ${formatTime(r.chilled!.at)}`}</span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3">
              <ChillerReading assist={assist} over={chillerOver} />
              <Tap id="enter-chiller" onTap={() => setOpen({ taking: "chiller_temp", from: null })} className={`min-h-20 flex-none px-[22px] text-[19px] ${outline}`}>
                Enter temp
              </Tap>
            </div>
          </section>
        </aside>
      </main>
      {open === "move" ? (
        <MoveRack key={rack.rack} assist={assist} now={now} extra={extra} onExtra={setExtra} onTemp={() => setOpen({ taking: "chiller_temp", from: "move" })} onClose={closeSheet} />
      ) : open === "close" ? (
        <CloseDay assist={assist} onClose={() => setOpen(null)} />
      ) : open ? (
        <EnterTemperature key={open.taking} assist={assist} taking={open.taking} onClose={() => setOpen(open.from)} />
      ) : null}
    </>
  );
}

function ChillerReading({ assist, over }: { assist: Assist; over?: boolean }) {
  const { latest, dueAt } = chillerNow(assist.day!);
  return (
    <div>
      {over ? <div className="text-[17px] font-bold">Chiller reading due now</div> : null}
      <div className={`leading-none font-bold ${latest ? "text-[44px]" : "text-[26px]"} ${latest && tooWarm(latest.temperatureC) ? "text-[#a33a32]" : ""}`}>{latest ? formatCelsius(latest.temperatureC) : "No reading yet"}</div>
      <div className="mt-1.5 text-base">
        {latest ? `Entered ${formatTime(latest.readAt)}` : `Every hour until it is at ${FRIDGE_LIMIT_C} °C`}
        {latest && dueAt !== null && !over ? `, next at ${formatTime(new Date(dueAt))}` : ""}
      </div>
    </div>
  );
}

function Sheet({ title, sub, back = "Cancel", onClose, children }: { title: string; sub: string; back?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-label={title} className="absolute inset-x-0 top-[76px] bottom-0 z-10 flex flex-col gap-5 bg-cream-50 px-8 py-7">
      <div className="flex items-center justify-between gap-5">
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold text-teal">{title}</h1>
          <p className="mt-2 text-[19px] text-muted">{sub}</p>
        </div>
        <Tap id="sheet-cancel" onTap={onClose} className={`min-h-20 px-8 text-xl ${outline}`}>
          {back}
        </Tap>
      </div>
      {children}
    </div>
  );
}

/** Plus and minus buttons: quick taps in a row are meant, so the wet hands pause does not apply. */
function Steps({ steps, onStep, big = false }: { steps: number[]; onStep: (by: number) => void; big?: boolean }) {
  return (
    <div className={`flex ${big ? "gap-[18px]" : "gap-3.5"}`}>
      {steps.map((by) => (
        <button key={by} type="button" onClick={() => onStep(by)} className={`cursor-pointer rounded-xl font-bold ${outline} ${big ? "min-h-[110px] w-[190px] text-[34px]" : "min-h-[88px] w-[110px] text-[28px]"}`}>
          {by < 0 ? "−" : "+"}
          {Math.abs(by)}
        </button>
      ))}
    </div>
  );
}

function MoveRack({ assist, now, extra, onExtra, onTemp, onClose }: { assist: Assist; now: number; extra: number; onExtra: (extra: number) => void; onTemp: () => void; onClose: () => void }) {
  const rack = currentRack(assist.day!);
  const birds = Math.max(1, rack.birds + extra);
  const time = (label: string, value: string, note: string) => (
    <div className="flex flex-col gap-2">
      <span className="text-xl font-bold">{label}</span>
      <span className="text-[62px] leading-none font-bold">{value}</span>
      <span className="text-[17px] text-muted">{note}</span>
    </div>
  );
  return (
    <Sheet title={`Rack ${rack.rack} into the chiller`} sub="Check the count, then move the rack." onClose={onClose}>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-6">
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-cream">
          <span className="text-[21px] font-bold">Birds on the rack</span>
          <span aria-live="polite" className="text-[170px] leading-none font-bold">
            {birds}
          </span>
          <Steps steps={[-10, -1, 1, 10]} onStep={(by) => onExtra(Math.max(1 - rack.birds, extra + by))} />
        </div>
        <div className="grid grid-rows-2 gap-[18px]">
          <div className="grid grid-cols-2 items-center rounded-2xl border border-teal/20 bg-white px-7">
            {time("Into pre-chill", rack.firstAt ? formatTime(rack.firstAt) : "Empty", "First bird on the rack")}
            {time("Out of pre-chill", formatTime(new Date(now)), "Now, when you save")}
          </div>
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-teal/20 bg-white px-7">
            <div className="flex flex-col gap-2">
              <span className="text-xl font-bold">Chiller now</span>
              <ChillerReading assist={assist} />
            </div>
            <Tap id="move-temp" onTap={onTemp} className={`min-h-[88px] px-7 text-xl ${outline}`}>
              Enter temp
            </Tap>
          </div>
        </div>
      </div>
      <Tap
        id="rack-is-in"
        onTap={() => {
          assist.record({ type: "rack_in", rack: rack.rack, birds });
          onClose();
        }}
        className={`min-h-[132px] text-[36px] ${gold}`}
      >
        Rack is in the chiller
      </Tap>
    </Sheet>
  );
}

export function EnterTemperature({ assist, taking, onClose }: { assist: Assist; taking: Taking; onClose: () => void }) {
  const day = assist.day!;
  const { title, sub, start } = TITLES[taking];
  const chiller = chillerNow(day).latest;
  const last = taking === "room_temp" ? day.room : taking === "scald_temp" ? day.scald : taking === "chiller_temp" && chiller ? { temperatureC: chiller.temperatureC, at: chiller.readAt } : null;
  const [text, setText] = useState(last ? last.temperatureC.toFixed(1) : "");
  const value = /^-?\d{1,2}(\.\d)?$/.test(text) ? Number(text) : null;
  const ok = value !== null && (taking === "scald_temp" ? value >= 0 && value <= 100 : value >= -30 && value <= 60);
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-7 rounded-2xl bg-cream">
        <div className="flex items-baseline justify-center gap-4 text-[150px] leading-none font-bold">
          <input
            aria-label={`${title} in °C`}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            placeholder="0.0"
            onFocus={(e) => e.target.select()}
            onChange={(e) => setText(e.target.value.replace(",", ".").replace("−", "-").replace(/[^\d.-]/g, "").slice(0, 5))}
            className="w-[420px] rounded-xl bg-transparent text-right font-bold select-text placeholder:text-teal/25"
          />
          <span>°C</span>
        </div>
        <Steps big steps={[-1, -0.1, 0.1, 1]} onStep={(by) => setText((t) => (Math.round(((Number(t) || (t === "" ? start : 0)) + by) * 10) / 10).toFixed(1))} />
        <span className="text-lg">{last ? `Starts from the last reading, ${formatCelsius(last.temperatureC)} at ${formatTime(last.at)}. ` : ""}Tap the number to type it.</span>
      </div>
      <Tap
        id="temp-save"
        disabled={!ok}
        onTap={() => {
          if (!ok) return;
          assist.record({ type: taking, temperatureC: value });
          onClose();
        }}
        className={`min-h-[132px] text-[36px] ${ok ? gold : "border-2 border-dashed border-muted text-muted"}`}
      >
        {ok ? "Save temperature" : "Enter the temperature"}
      </Tap>
    </Sheet>
  );
}

const WHY = ["A bird was missed or tapped twice", "Some birds were kept back", "An iPad has not sent its records"];

/** Every bird from the cones to the chiller, side by side, before the day is closed. */
function CloseDay({ assist, onClose }: { assist: Assist; onClose: () => void }) {
  const day = assist.day!;
  const { silent, practice } = assist.state!;
  const { done, rejected, chilled, waitingToGut, waitingToRack } = processed(day);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const agrees = waitingToGut === 0 && waitingToRack === 0;
  const asks = !agrees || silent.length > 0;
  const blocked = assist.waiting ? `Waiting to send ${assist.waiting}: needs a signal` : asks && !note ? "Say why first" : null;
  const run = async (body: unknown) => {
    setSaving(true);
    setError(await assist.act("day", body));
    setSaving(false);
  };
  const line = (label: string, value: number, off = 0) => (
    <div className="flex items-baseline justify-between border-t border-teal/15 py-3 text-[22px]">
      <dt>{label}</dt>
      <dd className={`font-bold ${off ? "text-[#a33a32]" : ""}`}>
        {value}
        {off ? ` (${Math.abs(off)} ${off > 0 ? "short" : "over"})` : ""}
      </dd>
    </div>
  );
  return (
    <Sheet title={day.closedAt ? "Day closed" : "Close the day"} sub={day.closedAt ? `Saved at ${formatTime(day.closedAt)}. The records are on the Slaughter page in the farm's app.` : "Check that every bird is accounted for."} back={day.closedAt ? "Back" : "Cancel"} onClose={onClose}>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-8">
        <section className="rounded-2xl bg-cream p-7">
          <dl>
            {line("Passed on from the cones", day.passed)}
            {line("Rejected at evisceration", rejected)}
            {line("Done at evisceration", done, waitingToGut)}
            {line("Birds in the chiller", chilled, waitingToRack)}
            {line("Racks in the chiller", day.racks.filter((r) => r.chilled).length)}
          </dl>
        </section>
        <section className="flex flex-col gap-3.5">
          {day.closedAt ? (
            practice ? (
              <Tap id="practise" disabled={saving} onTap={() => void run({ action: "practise", slaughterDayId: day.id })} className={`mt-auto min-h-[104px] text-2xl ${outline}`}>
                Practise again with a new day
              </Tap>
            ) : null
          ) : (
            <>
              {silent.map((d) => (
                <p key={d.name} className="rounded-xl bg-[#a33a32] px-5 py-3 text-lg font-semibold text-white">
                  {d.name} has not checked in since {formatTime(d.lastSeenAt)}. It may hold records: open it near the Wi-Fi first.
                </p>
              ))}
              {asks ? (
                <>
                  <h2 className="text-[22px] font-bold">{agrees ? "Closing without it? Say why" : "Why do the counts not agree?"}</h2>
                  {WHY.map((w) => (
                    <Tap key={w} id={`close-why-${w}`} pressed={note === w} onTap={() => setNote(w)} className={`min-h-20 border-2 border-teal px-6 text-left text-xl !font-semibold ${note === w ? solid : "bg-white text-teal"}`}>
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
              <Tap
                id="close-save"
                disabled={blocked !== null || saving}
                onTap={() => void run({ action: "close", slaughterDayId: day.id, personId: assist.me!.personId, note: asks ? note : null })}
                className={`mt-auto min-h-[120px] text-2xl ${blocked ? "border-2 border-dashed border-muted text-muted" : gold}`}
              >
                {blocked ?? (saving ? "Saving" : "Close the day")}
              </Tap>
            </>
          )}
        </section>
      </div>
    </Sheet>
  );
}
