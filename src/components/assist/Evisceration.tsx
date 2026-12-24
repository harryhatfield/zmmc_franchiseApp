"use client";

import { useState } from "react";
import { KNIFE_EVERY, gutter, knifeDue, processed } from "@/lib/assist";
import { formatTime } from "@/lib/format";
import { RejectSheet } from "./RejectSheet";
import { Tap, gold, outline, solid, useSettle } from "./parts";
import type { Assist } from "./useAssist";

const Line = ({ label, value, strong }: { label: string; value: string | number; strong?: boolean }) => (
  <div className={`flex justify-between gap-3 text-[19px] ${strong ? "font-bold" : ""}`}>
    <span>{label}</span>
    <span className="text-right">{value}</span>
  </div>
);

/** One person's iPad: a tap for each bird, their rejects, and when to change their knife. */
export function Evisceration({ assist, name }: { assist: Assist; name: string }) {
  const day = assist.day!;
  const personId = assist.me!.personId;
  const [rejecting, setRejecting] = useState<"partial" | "whole" | null>(null);
  const me = gutter(day, personId);
  const due = knifeDue(me);
  useSettle(`evisceration ${rejecting ?? ""} ${due ?? ""}`);
  const { waitingToGut } = processed(day);
  const others = day.evisceration.filter((g) => g.personId !== personId && g.done + g.rejected > 0);
  const left = Math.max(0, KNIFE_EVERY - me.since);
  const undo = (className: string) => (
    <Tap id="undo" disabled={!assist.canUndo} onTap={assist.undo} className={`min-h-20 disabled:opacity-50 ${className}`}>
      {due ? "Undo last entry" : "Undo last"}
    </Tap>
  );

  if (due) {
    return (
      <div role="alertdialog" aria-label="Change knife" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-7 bg-gold text-center text-teal">
        <svg aria-hidden width="420" height="96" viewBox="0 0 420 96">
          <path d="M150 26 H392 C388 58 350 74 300 74 H150 Z" fill="#fbf7ec" stroke="#0f1818" strokeWidth="5" strokeLinejoin="round" />
          <rect x="14" y="24" width="138" height="38" rx="14" fill="#0f1818" />
          <circle cx="52" cy="43" r="5" fill="#c9a961" />
          <circle cx="104" cy="43" r="5" fill="#c9a961" />
        </svg>
        <h1 className="font-serif text-[132px] leading-[.9] font-bold">Change knife</h1>
        <p className="text-[28px] font-semibold">
          {name}, {due === "reject" ? "change it after every reject." : `that is ${KNIFE_EVERY} birds.`} You have done {me.done} today.
        </p>
        <Tap id="knife-changed" onTap={() => assist.record({ type: "knife", cause: due })} className={`min-h-[140px] w-[620px] text-[40px] ${solid}`}>
          Knife changed
        </Tap>
        {undo("px-8 text-[19px] underline")}
      </div>
    );
  }
  return (
    <>
      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_340px] gap-5 p-6">
        <div className="flex flex-col gap-[18px]">
          <Tap id="bird-complete" onTap={() => assist.record({ type: "done", reject: null })} className={`flex flex-1 flex-col items-center justify-center gap-3 !rounded-[20px] ${solid}`}>
            <span className="text-[190px] leading-[.95]">{me.done}</span>
            <span className="text-[44px] text-gold">Bird complete</span>
            <span className="text-[19px] font-normal">{name}, tap once for each bird you finish</span>
          </Tap>
          <div className="grid grid-cols-2 gap-[18px]">
            <Tap id="partial" onTap={() => setRejecting("partial")} className={`min-h-[120px] text-[28px] ${outline}`}>
              Partial reject
            </Tap>
            <Tap id="whole" onTap={() => setRejecting("whole")} className={`min-h-[120px] text-[28px] ${outline}`}>
              Reject whole bird
            </Tap>
          </div>
        </div>
        <aside className="flex min-h-0 flex-col gap-[18px]">
          <section className="flex flex-col gap-3 rounded-2xl bg-cream p-[18px]">
            <h2 className="text-xl font-bold">Your knife</h2>
            <p className="text-[52px] leading-none font-bold">
              {left} <span className="text-xl font-semibold">{left === 1 ? "bird until change" : "birds until change"}</span>
            </p>
            <div role="img" aria-label={`${me.since} birds since the last knife change`} className="grid grid-cols-5 gap-2">
              {Array.from({ length: KNIFE_EVERY }, (_, i) => (
                <div key={i} className={`h-11 rounded-lg border-2 border-teal ${i < me.since ? "bg-teal" : ""}`} />
              ))}
            </div>
            <p className="text-base text-muted">{me.changedAt ? `Last changed at ${formatTime(me.changedAt)}.` : "Not changed yet today."} Change it after any reject too.</p>
            <Tap id="knife-early" disabled={me.since === 0} onTap={() => assist.record({ type: "knife", cause: "early" })} className={`min-h-20 text-lg disabled:opacity-50 ${outline}`}>
              Changed early
            </Tap>
          </section>
          <section className="flex min-h-0 flex-1 flex-col justify-between gap-3 rounded-2xl border border-teal/15 bg-white p-[18px]">
            <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
              <h2 className="text-xl font-bold">Birds done today</h2>
              <Line label={`${name} (you)`} value={me.done} strong />
              {others.length ? <Line label={others.length === 1 ? (assist.state!.people.find((p) => p.id === others[0].personId)?.name ?? "Someone else") : `${others.length} others`} value={others.reduce((n, g) => n + g.done, 0)} /> : null}
              <div className="border-t border-teal/20 pt-2.5">
                <Line label={waitingToGut < 0 ? "More than passed on" : "Waiting to be done"} value={Math.abs(waitingToGut)} strong={waitingToGut < 0} />
              </div>
              <Line label="Your rejects" value={`${me.rejected} whole, ${me.partials} partial`} />
            </div>
            {undo(`flex-none text-lg ${outline}`)}
          </section>
        </aside>
      </main>
      {day.closedAt ? <p className={`px-6 py-3 text-center text-lg font-bold ${gold}`}>The day was closed at {formatTime(day.closedAt)}. Anything you add now still counts.</p> : null}
      {rejecting ? (
        <RejectSheet
          key={rejecting}
          title={rejecting === "partial" ? "Partial reject" : "Reject whole bird"}
          sub={rejecting === "partial" ? "The rest of the bird carries on to the clean room." : "The bird leaves the line."}
          withParts={rejecting === "partial"}
          onClose={() => setRejecting(null)}
          onSave={(reject) => {
            assist.record({ type: "done", reject });
            setRejecting(null);
          }}
        />
      ) : null}
    </>
  );
}
