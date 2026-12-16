"use client";

import Script from "next/script";
import { useRef, useState } from "react";
import {
  ATTENDING,
  CHECKS,
  DISCOVERY,
  ENTERPRISE,
  FUNDING,
  HEARD_VIA,
  LAND,
  RULES,
  SALES_ROUTES,
  SITE,
  dateList,
  dateLong,
  dateShort,
  timeRange,
} from "@/lib/discovery";
import type { BookingRequest, BookingResponse } from "@/lib/discovery-form";

/** Mirrors PublicDay from the server. */
type Day = {
  id: string;
  dayDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  taken: number;
  left: number;
  bookable: boolean;
};

type Group = "attending" | "land" | "enterprise" | "salesRoutes" | "site" | "funding";
const GROUPS: Record<Group, { multi: boolean; opts: readonly string[] }> = {
  attending: { multi: false, opts: ATTENDING },
  land: { multi: false, opts: LAND },
  enterprise: { multi: true, opts: ENTERPRISE },
  salesRoutes: { multi: true, opts: SALES_ROUTES },
  site: { multi: true, opts: SITE },
  funding: { multi: false, opts: FUNDING },
};
type CheckKey = (typeof CHECKS)[number]["key"];

declare global {
  interface Window {
    turnstile?: { reset: (el?: string | HTMLElement) => void };
  }
}

const monthShort = (iso: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

export function BookingForm(props: { initialDays: Day[]; formToken: string; turnstileSiteKey: string | null; infoLine: string }) {
  const [days, setDays] = useState(props.initialDays);
  const [chosen, setChosen] = useState<string | null>(null);
  const [waitFor, setWaitFor] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [fields, setFields] = useState({ fullName: "", email: "", phone: "", farmName: "", location: "", postcode: "", needs: "", heardVia: "", website: "" });
  const [sel, setSel] = useState<Partial<Record<Group, string[]>>>({});
  const [checks, setChecks] = useState<Partial<Record<CheckKey, "yes" | "no">>>({});
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Extract<BookingResponse, { outcome: "confirmed" | "waitlist" }> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const byId = new Map(days.map((d) => [d.id, d]));
  const waiting = waitFor.length > 0;
  const one = (g: Group) => sel[g]?.[0] ?? "";
  const many = (g: Group) => sel[g] ?? [];
  const set = (k: keyof typeof fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFields((f) => ({ ...f, [k]: e.target.value }));
    setError("");
  };

  function pickDay(d: Day) {
    if (!d.bookable) return;
    if (d.left > 0) {
      setWaitFor([]);
      setChosen(d.id);
    } else {
      const next = waitFor.includes(d.id) ? waitFor.filter((x) => x !== d.id) : [...waitFor, d.id];
      next.sort((a, b) => (byId.get(a)?.dayDate ?? "").localeCompare(byId.get(b)?.dayDate ?? ""));
      setWaitFor(next);
      setChosen(next[0] ?? null);
    }
    setError("");
  }

  function toggle(g: Group, v: string) {
    setSel((s) => {
      const cur = s[g] ?? [];
      return { ...s, [g]: GROUPS[g].multi ? (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]) : [v] };
    });
    setError("");
  }

  function check(p: number): string {
    const f = fields;
    if (p === 0) {
      if (!chosen) return "Please choose a Saturday first.";
      if (!f.fullName.trim()) return "Please add your name.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return "Please check your email address.";
      if (f.phone.replace(/\D/g, "").length < 10) return "Please add a phone number.";
      if (!f.location.trim() || !f.postcode.trim()) return "Please add your farm location and postcode.";
      if (!one("attending")) return "Please tell us how many people are coming.";
    }
    if (p === 1) {
      if (!one("land")) return "Please pick how much land you could use.";
      if (!many("enterprise").length) return "Please tap what you farm now.";
      if (!many("salesRoutes").length) return "Please tap where you sell now, or None yet.";
      if (!many("site").length) return "Please tap what's on site, or Not sure.";
    }
    if (p === 2) {
      if (!one("funding")) return "Please tell us how you would fund a container.";
      if (!f.heardVia) return "Please tell us how you heard about us.";
      for (const c of CHECKS) if (!checks[c.key]) return `Please answer: ${c.q}`;
      if (!consent) return "Please tick the consent box so we can manage your booking.";
    }
    return "";
  }

  function go(p: number) {
    setPage(p);
    setError("");
    formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function next() {
    const m = check(page);
    if (m) setError(m);
    else go(page + 1);
  }

  async function refreshDays() {
    try {
      const res = await fetch("/api/book", { cache: "no-store" });
      if (res.ok) setDays(((await res.json()) as { days: Day[] }).days);
    } catch {
      // Keep the list we have.
    }
  }

  function reset() {
    setChosen(null);
    setWaitFor([]);
    setPage(0);
    setFields({ fullName: "", email: "", phone: "", farmName: "", location: "", postcode: "", needs: "", heardVia: "", website: "" });
    setSel({});
    setChecks({});
    setConsent(false);
    setMarketing(false);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (page < 2) return next();
    for (let p = 0; p < 3; p++) {
      const m = check(p);
      if (m) {
        setPage(p);
        setError(m);
        return;
      }
    }
    const turnstileToken = props.turnstileSiteKey ? String(new FormData(e.currentTarget).get("cf-turnstile-response") ?? "") : undefined;
    if (props.turnstileSiteKey && !turnstileToken) return setError("Please complete the security check and try again.");
    const body: BookingRequest = {
      dayIds: waiting ? waitFor : [chosen!],
      ...fields,
      attending: one("attending") as BookingRequest["attending"],
      land: one("land") as BookingRequest["land"],
      enterprise: many("enterprise") as BookingRequest["enterprise"],
      salesRoutes: many("salesRoutes") as BookingRequest["salesRoutes"],
      site: many("site") as BookingRequest["site"],
      funding: one("funding") as BookingRequest["funding"],
      heardVia: fields.heardVia as BookingRequest["heardVia"],
      readProspectus: checks.readProspectus!,
      watchedWebinar: checks.watchedWebinar!,
      ndaWilling: checks.ndaWilling!,
      consent: true,
      marketingOptIn: marketing,
      formToken: props.formToken,
      turnstileToken,
    };
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json()) as BookingResponse;
      if (!data.ok) {
        setError(data.error);
        window.turnstile?.reset();
        void refreshDays();
      } else if (data.outcome === "ignored") {
        reset();
      } else {
        setDone(data);
        reset();
        void refreshDays();
        formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    } catch {
      setError("Could not save your booking just now. Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const chosenDay = chosen ? byId.get(chosen) : undefined;
  const waitDates = waitFor.map((id) => byId.get(id)?.dayDate).filter((d): d is string => !!d);

  return (
    <div className="grid">
      <div>
        <div className="step">Step 1</div>
        <h2>Choose your Saturday</h2>
        <div className="dates">
          {days.length === 0 && <p>New dates will be announced soon.</p>}
          {days.map((d) => {
            const closed = !d.bookable;
            const full = d.left === 0;
            const pressed = chosen === d.id || waitFor.includes(d.id);
            return (
              <button key={d.id} type="button" className="date" aria-pressed={pressed} disabled={closed} onClick={() => pickDay(d)}>
                <span className="day">
                  <b>{Number(d.dayDate.slice(8))}</b>
                  <span>{monthShort(d.dayDate)}</span>
                </span>
                <span>
                  <span className="dname">{dateLong(d.dayDate)}</span>
                  <span className="bar">
                    <i style={{ width: `${full ? 100 : Math.min(100, Math.round((d.taken / Math.max(1, d.capacity)) * 100))}%` }} />
                  </span>
                </span>
                <span className={`left${closed || full ? " full" : ""}`}>
                  {closed ? (
                    "Closed"
                  ) : full ? (
                    <>
                      Full<span className="small">Join waiting list</span>
                    </>
                  ) : (
                    `${d.left} of ${d.capacity} left`
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <p className="small" style={{ marginTop: 10 }}>
          {props.infoLine} Bookings close {RULES.cutoffDays} days before each date.
        </p>
        <div className="bio">
          <h3>Biosecurity</h3>
          <p>{DISCOVERY.biosecurity}</p>
        </div>
        <div className="bio">
          <h3>Working farm</h3>
          <p>{DISCOVERY.workingFarm}</p>
        </div>
      </div>

      <form ref={formRef} noValidate onSubmit={submit} aria-labelledby="details-title" style={{ scrollMarginTop: 90 }}>
        {done ? (
          <div className="booked" role="status">
            <div className="step">{done.outcome === "confirmed" ? "Booked" : "Waiting list"}</div>
            <h2 id="details-title">{done.outcome === "confirmed" ? "Your place is confirmed" : "You're on the waiting list"}</h2>
            {done.outcome === "confirmed" ? (
              <p>
                See you on <b>{dateLong(done.dayDates[0] ?? "")}</b>. We&apos;ve emailed <b>{done.email}</b> with your details, a calendar invite and a
                link to change or cancel your booking.
              </p>
            ) : (
              <p>
                We&apos;ve added you to the waiting list for <b>{dateList(done.dayDates)}</b> and emailed <b>{done.email}</b>. If a place opens up
                we&apos;ll email you and hold it while you accept.
              </p>
            )}
            <p className="small">
              Can&apos;t see the email? Check your junk folder, or contact <a href={`mailto:${DISCOVERY.contact}`}>{DISCOVERY.contact}</a>.
            </p>
          </div>
        ) : (
          <>
            <div className="step">Step 2</div>
            <h2 id="details-title">Your details</h2>
            <div className="chosen" aria-live="polite">
              {waiting ? (
                <>
                  <b>Waiting list for {waitDates.length > 1 ? waitDates.map(dateShort).join(", ") : dateLong(waitDates[0])}</b>
                  <br />
                  <span className="small">
                    {waitDates.length > 1
                      ? "You'll be offered the first of these dates where a place opens up."
                      : "This date is full. Tap any other full dates you could also make, and you'll be offered the first place that opens up."}
                  </span>
                </>
              ) : chosenDay ? (
                <>
                  <b>{dateLong(chosenDay.dayDate)}</b>, {timeRange(chosenDay.startTime, chosenDay.endTime)}
                </>
              ) : (
                "No date selected yet."
              )}
            </div>
            <ol className="prog">
              {["You", "Your farm", "Finish"].map((t, i) => (
                <li key={t} className={i === page ? "on" : i < page ? "done" : ""} aria-current={i === page ? "step" : undefined}>
                  {t}
                </li>
              ))}
            </ol>

            <fieldset hidden={page !== 0}>
              <legend className="sr">About you</legend>
              <label htmlFor="dd-name">Full name</label>
              <input type="text" id="dd-name" autoComplete="name" value={fields.fullName} onChange={set("fullName")} />
              <div className="row2">
                <div>
                  <label htmlFor="dd-email">Email</label>
                  <input type="email" id="dd-email" autoComplete="email" value={fields.email} onChange={set("email")} />
                </div>
                <div>
                  <label htmlFor="dd-phone">Phone</label>
                  <input type="tel" id="dd-phone" autoComplete="tel" value={fields.phone} onChange={set("phone")} />
                </div>
              </div>
              <label htmlFor="dd-farm">
                Farm name <span className="opt">optional</span>
              </label>
              <input type="text" id="dd-farm" autoComplete="organization" value={fields.farmName} onChange={set("farmName")} />
              <div className="row2">
                <div>
                  <label htmlFor="dd-loc">Farm location (town or county)</label>
                  <input type="text" id="dd-loc" value={fields.location} onChange={set("location")} />
                </div>
                <div>
                  <label htmlFor="dd-pc">Postcode</label>
                  <input type="text" id="dd-pc" autoComplete="postal-code" value={fields.postcode} onChange={set("postcode")} />
                </div>
              </div>
              <Chips label="How many people are coming?" group="attending" sel={sel} toggle={toggle} />
            </fieldset>

            <fieldset hidden={page !== 1}>
              <legend className="sr">Your farm</legend>
              <Chips label="Land you could put to pasture" group="land" sel={sel} toggle={toggle} />
              <Chips label="What do you farm now?" group="enterprise" sel={sel} toggle={toggle} />
              <Chips label="Where do you sell now?" group="salesRoutes" sel={sel} toggle={toggle} />
              <Chips label="Already on site?" group="site" sel={sel} toggle={toggle} />
            </fieldset>

            <fieldset hidden={page !== 2}>
              <legend className="sr">Finish</legend>
              <Chips label="How would you fund a container?" group="funding" sel={sel} toggle={toggle} />
              <label htmlFor="dd-heard">How did you hear about us?</label>
              <select id="dd-heard" value={fields.heardVia} onChange={set("heardVia")}>
                <option value="">Choose one</option>
                {HEARD_VIA.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
              <div className="lbl">Before you come</div>
              <div className="checks">
                {CHECKS.map((c) => (
                  <fieldset key={c.key} className="chk">
                    <legend>{c.q}</legend>
                    <div className="yn">
                      {(["yes", "no"] as const).map((v) => (
                        <label key={v}>
                          <input
                            type="radio"
                            name={`ck-${c.key}`}
                            value={v}
                            checked={checks[c.key] === v}
                            onChange={() => {
                              setChecks((s) => ({ ...s, [c.key]: v }));
                              setError("");
                            }}
                          />{" "}
                          {v === "yes" ? "Yes" : "No"}
                        </label>
                      ))}
                    </div>
                    {checks[c.key] === c.hintOn && <div className="hint">{c.hint}</div>}
                  </fieldset>
                ))}
              </div>
              <label htmlFor="dd-needs">
                Dietary or access needs <span className="opt">optional</span>
              </label>
              <input type="text" id="dd-needs" value={fields.needs} onChange={set("needs")} />
              <label className="tick">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>I&apos;m happy for ZMMC to store these details to manage my booking and to contact me about the franchise.</span>
              </label>
              <p className="small" style={{ marginLeft: 30 }}>
                Read our{" "}
                <a className="lnk" href={DISCOVERY.privacyUrl} target="_blank" rel="noopener noreferrer">
                  privacy notice
                </a>
                .
              </p>
              <label className="tick">
                <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
                <span>
                  Keep me updated with ZMMC news and future events. <span className="opt">optional</span>
                </span>
              </label>
              {props.turnstileSiteKey && (
                <>
                  <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
                  <div className="cf-turnstile" data-sitekey={props.turnstileSiteKey} data-theme="dark" style={{ marginTop: 16 }} />
                </>
              )}
            </fieldset>

            <div className="hp" aria-hidden="true">
              <label htmlFor="dd-website">Website</label>
              <input type="text" id="dd-website" tabIndex={-1} autoComplete="off" value={fields.website} onChange={set("website")} />
            </div>
            <div className="nav2">
              {page > 0 && (
                <button type="button" className="ghost big" onClick={() => go(page - 1)}>
                  Back
                </button>
              )}
              {page < 2 ? (
                // Separate keys: if React reused this node, the click that turns it into the
                // submit button would also submit the form.
                <button key="next" type="button" className="big" onClick={next}>
                  Next
                </button>
              ) : (
                <button key="submit" type="submit" className="big" disabled={busy}>
                  {busy ? "Saving" : waiting ? "Join the waiting list" : "Confirm my place"}
                </button>
              )}
            </div>
            <div className="err" role="alert">
              {error}
            </div>
          </>
        )}
      </form>
    </div>
  );
}

function Chips(props: {
  label: string;
  group: Group;
  sel: Partial<Record<Group, string[]>>;
  toggle: (g: Group, v: string) => void;
}) {
  const { multi, opts } = GROUPS[props.group];
  const id = `dd-${props.group}`;
  return (
    <>
      <div className="lbl" id={id}>
        {props.label} {multi && <span className="opt">tap all that apply</span>}
      </div>
      <div className="chips" role="group" aria-labelledby={id}>
        {opts.map((o) => (
          <button key={o} type="button" className="chip" aria-pressed={(props.sel[props.group] ?? []).includes(o)} onClick={() => props.toggle(props.group, o)}>
            {o}
          </button>
        ))}
      </div>
    </>
  );
}
