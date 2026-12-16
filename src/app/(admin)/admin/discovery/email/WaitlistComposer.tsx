"use client";

import { useEffect, useState } from "react";
import { ActionForm } from "@/components/forms";
import { hintClass, inputClass, labelClass } from "@/components/ui";
import { type WaitlistPreview, previewWaitlistEmailAction, sendWaitlistEmailAction } from "../actions";

export function WaitlistComposer(props: { lists: { id: string; label: string }[]; defaultSubject: string; defaultBody: string }) {
  const [dayId, setDayId] = useState("");
  const [subject, setSubject] = useState(props.defaultSubject);
  const [body, setBody] = useState(props.defaultBody);
  const [preview, setPreview] = useState<WaitlistPreview>({});

  // Refresh the preview a moment after typing stops.
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const p = await previewWaitlistEmailAction({ dayId, subject, body });
      if (live) setPreview(p);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [dayId, subject, body]);

  const names = preview.names ?? [];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ActionForm action={sendWaitlistEmailAction} submitLabel={names.length ? `Send to ${names.length}` : "Send"} pendingLabel="Sending">
        <div>
          <label htmlFor="dayId" className={labelClass}>
            Send to
          </label>
          <select id="dayId" name="dayId" value={dayId} onChange={(e) => setDayId(e.target.value)} className={inputClass}>
            <option value="">Everyone on a waiting list</option>
            {props.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="subject" className={labelClass}>
            Subject
          </label>
          <input id="subject" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={inputClass} />
        </div>
        <div>
          <label htmlFor="body" className={labelClass}>
            Message
          </label>
          <textarea
            id="body"
            name="body"
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={5000}
            className={inputClass}
            aria-describedby="body-hint"
          />
          <p id="body-hint" className={hintClass}>
            Use {"{first}"} for their first name, {"{date}"} for the dates they&apos;re waiting for and {"{open_dates}"} for the Saturdays with space. Leave a
            blank line between paragraphs.
          </p>
        </div>
        <p className="text-sm" aria-live="polite">
          {preview.error ? (
            <span className="text-red-900">{preview.error}</span>
          ) : names.length ? (
            <>
              Will send to {names.length} farmer{names.length === 1 ? "" : "s"}: {names.join(", ")}.
            </>
          ) : (
            "Nobody is on that waiting list right now."
          )}
        </p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="yes" className="mt-1 size-5" /> Yes, send this email now
        </label>
      </ActionForm>
      <section aria-labelledby="preview-title" className="space-y-2">
        <h2 id="preview-title" className="font-serif text-2xl font-semibold text-teal">
          Preview
        </h2>
        {preview.html ? (
          <>
            <p className="text-sm text-muted">
              As {preview.to} will see it. Subject: <span className="font-medium text-ink">{preview.subject}</span>
            </p>
            <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-[36rem] w-full rounded-lg border border-teal/15 bg-white" />
          </>
        ) : (
          <p className="text-sm text-muted">The preview appears here when someone is on the list.</p>
        )}
      </section>
    </div>
  );
}
