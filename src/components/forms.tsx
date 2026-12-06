"use client";

import { startTransition, useActionState } from "react";
import { hintClass, inputClass, labelClass, primaryButtonClass } from "./ui";

export type FormState = { error?: string; ok?: string };
type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** A form bound to a server action, showing its error or success message. */
export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel,
  className = "space-y-4",
  submitClassName = primaryButtonClass,
}: {
  action: Action;
  children?: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  submitClassName?: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  // Submit through onSubmit rather than the action prop: React resets a form after an
  // action prop runs, which would wipe what the user typed whenever the server says no.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }
  return (
    <form onSubmit={onSubmit} className={className} noValidate>
      {children}
      {state.error ? (
        <p role="alert" className="rounded-md border border-red-800/30 bg-red-50 px-3 py-2 text-sm text-red-900">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p role="status" className="rounded-md border border-teal/20 bg-cream-50 px-3 py-2 text-sm text-ink">
          {state.ok}
        </p>
      ) : null}
      <SubmitButton label={submitLabel} pendingLabel={pendingLabel} className={submitClassName} pending={pending} />
    </form>
  );
}

function SubmitButton({
  label,
  pendingLabel,
  className,
  pending,
}: {
  label: string;
  pendingLabel?: string;
  className: string;
  pending: boolean;
}) {
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingLabel ?? "Saving") : label}
    </button>
  );
}

type FieldProps = {
  label: string;
  name: string;
  hint?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name">;

export function Field({ label, name, hint, id, ...input }: FieldProps) {
  const inputId = id ?? name;
  return (
    <div>
      <label htmlFor={inputId} className={labelClass}>
        {label}
      </label>
      <input id={inputId} name={name} className={inputClass} aria-describedby={hint ? `${inputId}-hint` : undefined} {...input} />
      {hint ? (
        <p id={`${inputId}-hint`} className={hintClass}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  name,
  options,
  defaultValue,
  hint,
}: {
  label: string;
  name: string;
  options: readonly { value: string; label: string }[];
  defaultValue?: string;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <select id={name} name={name} defaultValue={defaultValue} className={inputClass}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint ? <p className={hintClass}>{hint}</p> : null}
    </div>
  );
}

export function TextAreaField({ label, name, defaultValue }: { label: string; name: string; defaultValue?: string }) {
  return (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <textarea id={name} name={name} rows={3} defaultValue={defaultValue} className={inputClass} />
    </div>
  );
}
