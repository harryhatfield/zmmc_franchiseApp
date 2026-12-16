"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { STATUS_LABELS, type DiscoveryStatus } from "@/lib/discovery";
import type { ManageRequest, ManageResponse } from "@/lib/discovery-form";

type Props = {
  token: string;
  base: string;
  status: DiscoveryStatus;
  name: string;
  when: string;
  dayLabel: string;
  time: string;
  venue: string;
  email: string;
  attending: string;
  reference: string;
  queue: string;
  offerDeadline: string | null;
  alternatives: { id: string; label: string; left: number }[];
};

type ManageAction = ManageRequest extends infer R ? (R extends unknown ? Omit<R, "token"> : never) : never;

const pill: Record<DiscoveryStatus, string> = { confirmed: "", waitlist: "w", offered: "w", cancelled: "x" };

export function ManagePanel(p: Props) {
  const router = useRouter();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();
  const waiting = p.status === "waitlist";
  const active = p.status === "confirmed" || waiting;

  async function act(body: ManageAction) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/book/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, token: p.token }),
      });
      const data = (await res.json()) as ManageResponse;
      if (data.ok) setMessage(data.message);
      else setError(data.error);
    } catch {
      setError("Could not update your booking just now. Please try again in a moment.");
    } finally {
      setBusy(false);
      setConfirmCancel(false);
      startTransition(() => router.refresh());
    }
  }

  return (
    <div className="panel">
      <div className="step">Manage your booking</div>
      <h2>{p.name}</h2>
      <span className={`status ${pill[p.status]}`}>{STATUS_LABELS[p.status]}</span>
      {waiting && p.queue && <p className="small">Your place in the queue: {p.queue}</p>}
      {message && (
        <p className="ok" role="status">
          {message}
        </p>
      )}

      {p.status === "offered" && p.offerDeadline && (
        <div className="offer">
          <h3>A place is waiting for you</h3>
          <p>
            Please accept by <b>{p.offerDeadline}</b>, or it will be offered to the next farm.
          </p>
          <div className="mbtns">
            <button type="button" className="big" disabled={busy} onClick={() => act({ action: "accept" })}>
              Accept my place
            </button>
            <button type="button" className="ghost big" disabled={busy} onClick={() => act({ action: "decline" })}>
              Decline
            </button>
          </div>
        </div>
      )}

      <dl className="facts">
        <dt>{waiting ? "Waiting for" : "Date"}</dt>
        <dd>{p.when}</dd>
        <dt>Time</dt>
        <dd>{p.time}</dd>
        <dt>Where</dt>
        <dd>{p.venue}</dd>
        <dt>Attending</dt>
        <dd>{p.attending}</dd>
        <dt>Email</dt>
        <dd>{p.email}</dd>
        <dt>Reference</dt>
        <dd>{p.reference}</dd>
      </dl>

      {active && (
        <>
          <h3>{waiting ? "Take a date with space" : "Move to another Saturday"}</h3>
          {p.alternatives.length ? (
            <div className="alts">
              {p.alternatives.map((d) => (
                <button key={d.id} type="button" disabled={busy} onClick={() => act({ action: "move", dayId: d.id })}>
                  <span>{d.label}</span>
                  <span className="small">{d.left} left</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="small">No other dates have space right now.</p>
          )}
          {confirmCancel ? (
            <div className="confirm">
              <p>
                <b>{waiting ? "Leave the waiting list?" : `Cancel your place on ${p.dayLabel}?`}</b>{" "}
                {waiting ? "You will be taken off the waiting list." : "Your place will be offered to the next farm on the waiting list."}
              </p>
              <div className="mbtns">
                <button type="button" className="danger big" disabled={busy} onClick={() => act({ action: "cancel" })}>
                  Yes, cancel
                </button>
                <button type="button" className="ghost big" disabled={busy} onClick={() => setConfirmCancel(false)}>
                  {waiting ? "Stay on the list" : "Keep my place"}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <button type="button" className="ghost big" onClick={() => setConfirmCancel(true)}>
                {waiting ? "Leave the waiting list" : "Cancel my booking"}
              </button>
            </div>
          )}
        </>
      )}

      {p.status === "cancelled" && (
        <p>
          This booking is cancelled. <a href={p.base || "/"}>Book another date</a>.
        </p>
      )}

      <div className="err" role="alert">
        {error}
      </div>
    </div>
  );
}
