export type PipelineStage = "new" | "contacted" | "interested" | "won" | "lost";

export const PIPELINE_STAGES: readonly { value: PipelineStage; label: string; hint: string }[] = [
  { value: "new", label: "New lead", hint: "Not spoken to yet" },
  { value: "contacted", label: "Contacted", hint: "Spoken to or written to" },
  { value: "interested", label: "Interested", hint: "Wants prices, a sample or a visit" },
  { value: "won", label: "Won", hint: "Now a customer" },
  { value: "lost", label: "Lost", hint: "Not going ahead" },
];

export const STAGE_LABELS = Object.fromEntries(PIPELINE_STAGES.map((s) => [s.value, s.label])) as Record<PipelineStage, string>;

/** Still being worked: not won or lost. */
export const isOpenStage = (stage: PipelineStage) => stage !== "won" && stage !== "lost";
