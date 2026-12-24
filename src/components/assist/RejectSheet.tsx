"use client";

import { useState } from "react";
import { PARTS, type Part, REJECT_REASONS, type RejectReason, wasteClass } from "@/lib/assist";
import { BLUE, Tap, outline, solid } from "./parts";

export type Reject = { parts: Part[] | null; reason: RejectReason; vet: boolean };

/** Why a bird, or part of one, is rejected, and its waste class. Used at the cones and at evisceration. */
export function RejectSheet({ title, sub, withParts = false, onSave, onClose }: { title: string; sub: string; withParts?: boolean; onSave: (reject: Reject) => void; onClose: () => void }) {
  const [parts, setParts] = useState<Part[]>([]);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [vet, setVet] = useState(false);
  const disease = reason !== null && wasteClass(reason, false) === 2;
  const two = disease || vet;
  const missing = withParts && !parts.length ? "Pick a part first" : !reason ? "Pick a reason first" : null;
  const klass = "flex min-h-[124px] flex-col justify-center gap-1.5 border-[3px] px-6 text-left";
  const chip = (on: boolean) => `min-h-20 border-2 border-teal px-4 text-left text-[19px] !font-semibold ${on ? solid : "bg-white text-teal"}`;
  return (
    <div role="dialog" aria-label={title} className="absolute inset-x-0 top-[76px] bottom-0 z-10 flex flex-col gap-5 bg-cream-50 px-8 py-7">
      <div className="flex items-center justify-between gap-5">
        <div>
          <h1 className="font-serif text-[44px] leading-none font-bold text-teal">{title}</h1>
          <p className="mt-2 text-[19px] text-muted">{sub}</p>
        </div>
        <Tap id="reject-cancel" onTap={onClose} className={`min-h-20 px-8 text-xl ${outline}`}>
          Cancel
        </Tap>
      </div>
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)_440px] gap-8">
        <div className="flex flex-col gap-3.5">
          {withParts ? (
            <>
              <h2 className="text-[21px] font-bold">Which part?</h2>
              <div className="mb-3.5 grid grid-cols-3 gap-3">
                {PARTS.map((p) => (
                  <Tap key={p} id={`part-${p}`} pressed={parts.includes(p)} onTap={() => setParts((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]))} className={chip(parts.includes(p))}>
                    {p}
                  </Tap>
                ))}
              </div>
            </>
          ) : null}
          <h2 className="text-[21px] font-bold">Why?</h2>
          <div className="grid grid-cols-2 gap-3">
            {REJECT_REASONS.map((r) => (
              <Tap key={r.value} id={`why-${r.value}`} pressed={reason === r.value} onTap={() => setReason(r.value)} className={chip(reason === r.value)}>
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
            disabled={missing !== null}
            onClick={() => reason && onSave({ parts: withParts ? parts : null, reason, vet })}
            className="mt-auto min-h-[120px] cursor-pointer rounded-[14px] text-[26px] font-bold text-white"
            style={{ background: missing ? "#4b5757" : two ? BLUE : "#0f1818" }}
          >
            {missing ?? (two ? "Slashed and stained: save" : "In class 3 bin: save")}
          </button>
        </div>
      </div>
    </div>
  );
}
