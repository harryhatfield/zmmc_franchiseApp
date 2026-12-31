"use client";

import { type ReactNode, useState } from "react";
import { type BirdSource, NOT_APPROVED, SALMONELLA, checkSource, needsVet } from "@/lib/assist";
import { todayInLondon } from "@/lib/dates";
import { Stage, Tap, gold, outline, solid, useSettle } from "./parts";
import type { Assist } from "./useAssist";

/** Numbers stay as typed until they are checked. */
type Form = Omit<BirdSource, "ageWeeks" | "birdsSet"> & { ageWeeks: string; birdsSet: string };
const STEPS = ["Whose birds?", "The birds", "Medicines and health"] as const;
const STEP_FIELDS: (keyof BirdSource)[][] = [
  ["farmName", "cph", "address", "producerName", "producerPhone", "vetPractice"],
  ["batchRef", "breed", "ageWeeks", "birdsSet"],
  ["medicines", "withdrawalEnded", "salmonella", "salmonellaTestedOn", "healthNotes"],
];
const blank: Form = {
  ownBirds: true, farmName: "", cph: null, address: null, producerName: null, producerPhone: null, vetPractice: null,
  batchRef: "", breed: "", ageWeeks: "", birdsSet: "",
  medicines: null, withdrawalEnded: null, salmonella: "negative", salmonellaTestedOn: null, healthNotes: null,
};
const toSource = (f: Form): BirdSource => ({ ...f, ageWeeks: Number(f.ageWeeks || Number.NaN), birdsSet: f.birdsSet ? Number(f.birdsSet) : null });

function Input({ label, value, onChange, type = "text", inputMode, placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: "text" | "date"; inputMode?: "numeric" | "tel"; placeholder?: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-[19px] font-bold">
      {label}
      <input
        type={type}
        inputMode={inputMode}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        onChange={(e) => onChange(e.target.value)}
        className="h-[72px] w-full min-w-0 appearance-none rounded-xl border-2 border-teal bg-white px-4 text-left text-[22px] font-medium select-text"
      />
    </label>
  );
}

function Choices<T extends string>({ id, options, value, onChange }: { id: string; options: readonly { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-2.5">
      {options.map((o) => (
        <Tap key={o.value} id={`${id}-${o.value}`} pressed={value === o.value} onTap={() => onChange(o.value)} className={`min-h-[72px] flex-1 border-2 border-teal px-2 text-[19px] ${value === o.value ? solid : "bg-white text-teal"}`}>
          {o.label}
        </Tap>
      ))}
    </div>
  );
}
const NONE_SOME = [
  { value: "none", label: "None" },
  { value: "some", label: "Yes" },
] as const;

const Line = ({ title, choice, children }: { title: string; choice: ReactNode; children?: ReactNode }) => (
  <section className="grid grid-cols-[430px_minmax(0,1fr)] items-end gap-6">
    <div>
      <h2 className="mb-1.5 text-[19px] font-bold">{title}</h2>
      {choice}
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_240px] gap-4">{children}</div>
  </section>
);

/** A slaughter of birds that are not one of the farm's batches: the FCI is typed in, in three short pages. */
export function OtherBirds({ assist, onBack, onDone }: { assist: Assist; onBack: () => void; onDone: () => void }) {
  const old = assist.day?.batch?.source ?? null;
  const farm = assist.state!.farm;
  const [form, setForm] = useState<Form>(old ? { ...old, ageWeeks: String(old.ageWeeks), birdsSet: old.birdsSet ? String(old.birdsSet) : "" } : blank);
  const [step, setStep] = useState(0);
  // Nothing is answered for them: each health question needs its own tap.
  const [answered, setAnswered] = useState({ meds: old !== null, health: old !== null, salmonella: old !== null });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useSettle(`other birds ${step}`);
  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => {
    setError(null);
    setForm((f) => ({ ...f, [key]: value }));
  };
  const answer = <K extends keyof Form>(question: keyof typeof answered, key: K, value: Form[K]) => {
    setAnswered((a) => ({ ...a, [question]: true }));
    set(key)(value);
  };
  const approved = farm.fsaApprovalNumber !== null;
  const checked = checkSource(toSource(form), todayInLondon());
  const unanswered = !answered.meds ? "Answer: medicines" : !answered.health ? "Answer: disease or deaths" : !form.ownBirds && !answered.salmonella ? "Answer: salmonella test" : null;
  const wrong = "error" in checked && STEP_FIELDS[step].includes(checked.field) ? checked.error : null;
  const last = step === STEPS.length - 1;
  // Birds still in withdrawal must show straight away, before the questions below are answered.
  const medicinesWrong = answered.meds && "error" in checked && (checked.field === "medicines" || checked.field === "withdrawalEnded");
  const problem = last && !medicinesWrong ? (unanswered ?? wrong) : wrong;

  const next = async () => {
    if (!last) return setStep(step + 1);
    if ("error" in checked) return;
    setBusy(true);
    const failed = await assist.act("day", { action: "other", personId: assist.me!.personId, source: checked.source });
    setBusy(false);
    setError(failed);
    if (!failed) onDone();
  };

  return (
    <Stage>
      <header className="flex flex-none items-center justify-between gap-6 bg-teal px-6 py-3 text-cream">
        <div>
          <h1 className="font-serif text-[34px] leading-none font-bold text-gold">New slaughter: {STEPS[step].toLowerCase()}</h1>
          <p className="mt-1.5 text-base">Page {step + 1} of 3. Copy these from the food chain information (FCI).</p>
        </div>
        <div className="flex gap-3">
          <Tap id="other-back" onTap={() => (step ? setStep(step - 1) : onBack())} className="min-h-[68px] border border-gold px-6 text-[17px]">
            Back
          </Tap>
          <Tap id="other-next" disabled={problem !== null || busy} onTap={() => void next()} className={`min-h-[68px] max-w-[440px] min-w-[240px] px-6 text-[19px] leading-tight ${problem ? "border-2 border-dashed border-cream/60 text-cream" : gold}`}>
            {problem ?? (busy ? "Saving" : last ? "Save these birds" : "Next")}
          </Tap>
        </div>
      </header>
      {/* Fields sit in the top half, clear of the iPad's keyboard. */}
      <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {error ? (
          <p role="alert" className="text-xl font-semibold text-[#a33a32]">
            {error}
          </p>
        ) : null}
        {step === 0 ? (
          <>
            <div className="grid grid-cols-2 gap-5">
              <Tap id="own" pressed={form.ownBirds} onTap={() => set("ownBirds")(true)} className={`min-h-[96px] px-6 text-left ${form.ownBirds ? `border-2 border-teal ${solid}` : outline}`}>
                <span className="block text-[26px]">This farm&apos;s birds</span>
                <span className="text-lg font-medium">Reared at {farm.name}</span>
              </Tap>
              <Tap id="other" pressed={!form.ownBirds} disabled={!approved} onTap={() => set("ownBirds")(false)} className={`min-h-[96px] px-6 text-left ${!approved ? "border-2 border-dashed border-muted text-muted" : form.ownBirds ? outline : `border-2 border-teal ${solid}`}`}>
                <span className="block text-[26px]">Another farm&apos;s birds</span>
                <span className="text-lg font-medium">{approved ? `FSA approved site ${farm.fsaApprovalNumber}` : NOT_APPROVED}</span>
              </Tap>
            </div>
            {form.ownBirds ? (
              <p className="text-xl">
                {farm.name}, CPH {farm.cph ?? "not set. Add it in the farm app under Settings"}.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-x-5 gap-y-4">
                <Input label="Farm name" value={form.farmName} onChange={set("farmName")} />
                <Input label="CPH" value={form.cph ?? ""} onChange={set("cph")} placeholder="12/345/6789" />
                <Input label="Farm address and postcode" value={form.address ?? ""} onChange={set("address")} />
                <Input label="Producer's name" value={form.producerName ?? ""} onChange={set("producerName")} />
                <Input label="Producer's phone" value={form.producerPhone ?? ""} onChange={set("producerPhone")} inputMode="tel" />
                <Input label="Farm's vet and address" value={form.vetPractice ?? ""} onChange={set("vetPractice")} />
              </div>
            )}
          </>
        ) : step === 1 ? (
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Input label="Batch or house" value={form.batchRef} onChange={set("batchRef")} />
            <Input label="Breed" value={form.breed} onChange={set("breed")} />
            <Input label="Age in weeks" value={form.ageWeeks} onChange={(v) => set("ageWeeks")(v.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" />
            <Input label="Birds set, for mortality (if known)" value={form.birdsSet} onChange={(v) => set("birdsSet")(v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" />
          </div>
        ) : (
          <>
            <Line title="Medicines with a withdrawal period" choice={<Choices id="meds" options={NONE_SOME} value={!answered.meds ? null : form.medicines === null ? "none" : "some"} onChange={(v) => answer("meds", "medicines", v === "none" ? null : (form.medicines ?? ""))} />}>
              {form.medicines !== null ? (
                <>
                  <Input label="Which medicines" value={form.medicines} onChange={set("medicines")} />
                  <Input label="Withdrawal ended" type="date" value={form.withdrawalEnded ?? ""} onChange={(v) => set("withdrawalEnded")(v || null)} />
                </>
              ) : null}
            </Line>
            <Line title="Disease, or more deaths than usual" choice={<Choices id="health" options={NONE_SOME} value={!answered.health ? null : form.healthNotes === null ? "none" : "some"} onChange={(v) => answer("health", "healthNotes", v === "none" ? null : (form.healthNotes ?? ""))} />}>
              {form.healthNotes !== null ? <Input label="What was seen" value={form.healthNotes} onChange={set("healthNotes")} /> : null}
            </Line>
            {form.ownBirds ? null : <Line title="Salmonella test" choice={<Choices id="salmonella" options={SALMONELLA} value={answered.salmonella ? form.salmonella : null} onChange={(v) => answer("salmonella", "salmonella", v)} />}>
              <span />
              {answered.salmonella && form.salmonella !== "not_tested" ? <Input label="Test date" type="date" value={form.salmonellaTestedOn ?? ""} onChange={(v) => set("salmonellaTestedOn")(v || null)} /> : null}
            </Line>}
            {needsVet(form) ? (
              <p role="alert" className="rounded-xl bg-[#a33a32] px-6 py-4 text-xl font-bold text-white">
                Show the FCI to the vet before slaughter. You will be asked to confirm they agreed.
              </p>
            ) : null}
          </>
        )}
      </main>
    </Stage>
  );
}
