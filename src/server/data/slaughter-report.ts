import { type Column, and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { type PgTable, alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db/connect";
import {
  birdProbes,
  chillEntries,
  coneFills,
  customers,
  evisceratedBirds,
  farms,
  fridgeReadings,
  knifeChanges,
  orders,
  packagingDays,
  packagingWeights,
  products,
  rackedBirds,
  roomReadings,
  scaldChecks,
  slaughterBirds,
  slaughterChecks,
  slaughterPeople,
  slaughterSources,
  users,
} from "@/db/schema";
import { BLEED_SECONDS, CUT_KNIFE_EVERY, KNIFE_CAUSE_TEXT, KNIFE_EVERY, SCALD_HIGH_C, SCALD_LOW_C, SCALD_MINUTES, isCutKnife, scaldOk } from "@/lib/assist";
import { formatDate, formatDateWithDay, formatPercent, formatTime } from "@/lib/format";
import { BREED_LABELS } from "@/lib/flock";
import { FRIDGE_LIMIT_C, UNFIT_REASON_LABELS, type UnfitReason, formatCelsius, formatMinutes, fridgeStatus } from "@/lib/slaughter";
import { type LogEntry, type LogStage, isLate, knifeRecord } from "@/lib/slaughter-report";
import type { Actor } from "../permissions";
import { getSlaughterDay } from "./slaughter";
import { vanRecords } from "./van";

type Recorded = PgTable & Record<"slaughterDayId" | "personId" | "createdBy" | "correctedBy", Column>;

/** Every row of a food safety table for the day, corrected ones too, with who made it and who corrected it. */
async function rows<T extends Recorded>(db: Db, table: T, dayId: string) {
  const corrector = alias(users, "corrector");
  const found = await db
    .select({
      row: table as PgTable,
      who: sql<string>`coalesce(${slaughterPeople.name}, ${users.name}, ${users.email})`,
      correctedByName: sql<string | null>`coalesce(${corrector.name}, ${corrector.email})`,
    })
    .from(table as PgTable)
    .innerJoin(users, eq(users.id, table.createdBy))
    .leftJoin(slaughterPeople, eq(slaughterPeople.id, table.personId))
    .leftJoin(corrector, eq(corrector.id, table.correctedBy))
    .where(eq(table.slaughterDayId, dayId));
  return found as unknown as { row: T["$inferSelect"]; who: string; correctedByName: string | null }[];
}

export type ReportCheck = { check: string; must: string; result: string; at: Date | null; by: string; ok: boolean };
export type ReportIssue = { at: Date; what: string; done: string };
export type ReportReading = { id: string; at: Date; where: "Scald tank" | "Pre-chill room" | "Chiller" | "Bird" | "Van" | "Bird on the van"; temperatureC: number; who: string; over: boolean };

const dayTime = (d: Date) => `${formatDateWithDay(d).slice(0, 3)} ${formatTime(d)}`;
const names = (list: { who: string }[]) => [...new Set(list.map((x) => x.who))].join(", ");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const reasonText = (reason: UnfitReason | null) => (reason ? UNFIT_REASON_LABELS[reason].toLowerCase() : "no reason given");
const classText = (c: number | null, vet: boolean | null) => (c === null ? "class not recorded" : `class ${c}${vet ? " on the vet's instruction" : ""}${c === 2 ? ", slashed and stained blue" : ""}`);

/**
 * Everything recorded about a slaughter day, from the FCI to packing, for the report an FSA inspector
 * sees. Entries that were corrected are included and say so. The same people who can open the
 * slaughter day can open this.
 */
export async function getSlaughterReport(db: Db, actor: Actor, dayId: string, farmId?: string) {
  const { day, season, batch } = await getSlaughterDay(db, actor, dayId, farmId);
  const [farm] = await db.select({ name: farms.name, cph: farms.cph, fsaApprovalNumber: farms.fsaApprovalNumber }).from(farms).where(eq(farms.id, day.farmId));
  const [checks, sources, fills, birds, gutted, allKnives, racked, room, chills, readings, probes, scalds] = await Promise.all([
    rows(db, slaughterChecks, day.id),
    rows(db, slaughterSources, day.id),
    rows(db, coneFills, day.id),
    rows(db, slaughterBirds, day.id),
    rows(db, evisceratedBirds, day.id),
    rows(db, knifeChanges, day.id),
    rows(db, rackedBirds, day.id),
    rows(db, roomReadings, day.id),
    rows(db, chillEntries, day.id),
    rows(db, fridgeReadings, day.id),
    rows(db, birdProbes, day.id),
    rows(db, scaldChecks, day.id),
  ]);
  const knives = allKnives.filter((k) => !isCutKnife(k.row.cause));
  const cutKnives = allKnives.filter((k) => isCutKnife(k.row.cause));
  const people = new Map((await db.select({ id: slaughterPeople.id, name: slaughterPeople.name }).from(slaughterPeople).where(eq(slaughterPeople.farmId, day.farmId))).map((p) => [p.id, p.name]));
  const packing = await packedFrom(db, day.id);
  const van = await vanRecords(db, packing.map((p) => p.id));

  const source = sources.find((s) => s.row.isCurrent)?.row ?? null;
  const live = <T extends { row: { isCurrent: boolean } }>(list: T[]) => list.filter((x) => x.row.isCurrent);
  const byTime = <T>(list: T[], at: (x: T) => Date) => [...list].sort((a, b) => at(a).getTime() - at(b).getTime());

  const chiller = byTime(live(readings), (r) => r.row.readAt);
  const fridge = fridgeStatus(chiller.map((r) => ({ id: r.row.id, readAt: r.row.readAt, temperatureC: r.row.temperatureC })));
  const alerts = new Set(fridge.alertIds);
  const birdProbesNow = byTime(live(probes), (p) => p.row.probedAt);

  // ---- The log
  const log: LogEntry[] = [];
  type Row = { row: { id: string; createdAt: Date; isCurrent: boolean; correctedAt: Date | null; correctionReason: string | null }; who: string; correctedByName: string | null };
  const add = (stage: LogStage, r: Row, at: Date, what: string, opts: { temperature?: string; problem?: boolean } = {}) => {
    // An undo on an iPad already says who. Any other correction was made by someone signed in.
    const { isCurrent, correctedAt, correctionReason: reason } = r.row;
    const taken = isCurrent ? "" : ` Taken off ${dayTime(correctedAt!)}: ${reason}${reason?.startsWith("Undone by") ? "" : `, by ${r.correctedByName}`}.`;
    log.push({ id: r.row.id, at: at.toISOString(), saved: r.row.createdAt.toISOString(), stage, what: `${what}.${taken}`, temperature: opts.temperature ?? null, who: r.who, flag: !isCurrent ? "corrected" : opts.problem ? "problem" : null });
  };
  for (const s of sources) add("Slaughter", s, s.row.createdAt, `FCI details typed in: ${s.row.ownBirds ? "birds from this farm" : `birds from ${s.row.farmName}`}, batch or house ${s.row.batchRef}`);
  for (const c of checks) {
    const { kind, unit, checkedAt, birdsReceived, deadOnArrival } = c.row;
    const name = unit === "backup" ? "Back-up stunner" : "Stunner";
    if (kind === "fci") add("Slaughter", c, checkedAt, `FCI confirmed: ${plural(birdsReceived ?? 0, "bird")} received, ${deadOnArrival} dead on arrival`);
    else add("Slaughter", c, checkedAt, kind === "stunner_ok" ? `${name} checked, working` : `${name} not working. Slaughter held`, { problem: kind === "stunner_fault" });
  }
  const cones = new Map(fills.map((f) => [f.row.id, f.row.cone]));
  for (const f of fills) add("Slaughter", f, f.row.startedAt, `Neck cut, cone ${f.row.cone}`);
  for (const b of birds) {
    const { fit, unfitReason, wasteClass, vetInstructed, bledOutAt, slaughteredAt, coneFillId } = b.row;
    const seconds = bledOutAt ? Math.floor((bledOutAt.getTime() - slaughteredAt.getTime()) / 1000) : null;
    const from = seconds === null ? "Bird slaughtered" : `Out of cone ${cones.get(coneFillId ?? "") ?? ""} after ${seconds} seconds`;
    add("Slaughter", b, bledOutAt ?? slaughteredAt, fit ? from : `${from}. Rejected: ${reasonText(unfitReason)}, ${classText(wasteClass, vetInstructed)}`);
  }
  for (const g of gutted) {
    const { outcome, parts, unfitReason, wasteClass, vetInstructed } = g.row;
    add("Evisceration", g, g.row.doneAt, outcome === "complete" ? "Bird done" : `${outcome === "partial" ? `Part rejected (${parts?.join(", ")})` : "Whole bird rejected"}: ${reasonText(unfitReason)}, ${classText(wasteClass, vetInstructed)}`);
  }
  for (const k of allKnives) add(isCutKnife(k.row.cause) ? "Slaughter" : "Evisceration", k, k.row.changedAt, `Knife changed ${KNIFE_CAUSE_TEXT[k.row.cause]}`);
  for (const s of scalds)
    add("Slaughter", s, s.row.checkedAt, `Scald tank probed${scaldOk(s.row.temperatureC) ? "" : `. Not ${SCALD_LOW_C} to ${SCALD_HIGH_C} °C`}`, { temperature: `Scald ${formatCelsius(s.row.temperatureC)}`, problem: !scaldOk(s.row.temperatureC) });
  for (const r of racked) add("Pre-chill", r, r.row.rackedAt, `Bird onto rack ${r.row.rack}`);
  for (const r of room) add("Pre-chill", r, r.row.readAt, "Room read", { temperature: `Room ${formatCelsius(r.row.temperatureC)}` });
  for (const c of chills) add("Chiller", c, c.row.chilledAt, c.row.rack === null ? `${plural(c.row.birds, "bird")} into the chiller` : `Rack ${c.row.rack} into the chiller, ${plural(c.row.birds, "bird")}`);
  for (const r of readings)
    add("Chiller", r, r.row.readAt, `Chiller read${r.row.note ? `: ${r.row.note}` : ""}${alerts.has(r.row.id) ? `. Above ${FRIDGE_LIMIT_C} °C after it had cooled` : ""}`, { temperature: `Chiller ${formatCelsius(r.row.temperatureC)}`, problem: alerts.has(r.row.id) });
  for (const p of probes)
    add("Chiller", p, p.row.probedAt, "Bird probed because the chiller was warm", { temperature: `Bird ${formatCelsius(p.row.temperatureC)}`, problem: p.row.temperatureC > FRIDGE_LIMIT_C });
  const mark = (stage: LogStage, id: string, at: Date, what: string, who: string) => log.push({ id, at: at.toISOString(), saved: at.toISOString(), stage, what, temperature: null, who, flag: null });
  const finisher = (day.finishedPersonId && people.get(day.finishedPersonId)) || "";
  const closer = (day.closedPersonId && people.get(day.closedPersonId)) || "";
  if (day.finishedAt) mark("Slaughter", "finished", day.finishedAt, `Slaughter finished.${day.finishNote ? ` Count did not add up: ${day.finishNote}.` : ""}`, finisher);
  if (day.closedAt) mark("Chiller", "closed", day.closedAt, `Day closed.${day.closeNote ? ` Counts did not agree: ${day.closeNote}.` : ""}`, closer);
  for (const p of packing) if (p.firstAt) mark("Packing", `packing-${p.id}`, p.firstAt, `Packing started, ${formatDate(p.date)}`, p.who);
  for (const p of packing) if (p.lastAt) mark("Packing", `packed-${p.id}`, p.lastAt, `Last weight taken: ${plural(p.birds, "bird")}, ${(p.grams / 1000).toFixed(1)} kg in ${plural(p.orders.length, "order")}`, p.who);
  type VanRow = { row: { id: string; createdAt: Date }; who: string };
  const drove = (r: VanRow, at: Date, what: string, temperature: string | null, problem = false) => log.push({ id: r.row.id, at: at.toISOString(), saved: r.row.createdAt.toISOString(), stage: "Van", what, temperature, who: r.who, flag: problem ? "problem" : null });
  const bothTemps = (vanC: number | null, birdC: number | null) => [vanC === null ? "" : `Van ${formatCelsius(vanC)}`, birdC === null ? "" : `Bird ${formatCelsius(birdC)}`].filter(Boolean).join(", ") || null;
  const onVan = (loadId: string) => van.loaded.filter((l) => l.row.loadId === loadId);
  for (const l of van.loads) {
    const items = onVan(l.row.id);
    drove(l, l.row.loadedAt, items.length ? `Van loaded: ${items.map((i) => `${i.customer}, ${plural(i.row.birds, "bird")}`).join("; ")}. Labels and seals checked.` : "Birds too warm to load. Van held.", bothTemps(l.row.vanTemperatureC, l.row.birdTemperatureC), !items.length);
  }
  for (const c of van.checks) {
    const { outcome, receivedBy, reason, vanTemperatureC, birdTemperatureC } = c.row;
    drove(c, c.row.checkedAt, outcome === "delivered" ? `Delivered to ${c.customer}, received by ${receivedBy}. Labels and seals whole.` : outcome === "held" ? `Not handed over to ${c.customer}: bird too warm.` : `Not delivered to ${c.customer}: ${reason!.toLowerCase()}. Taken back.`, bothTemps(vanTemperatureC, birdTemperatureC), outcome !== "delivered");
  }
  log.sort((a, b) => a.at.localeCompare(b.at));

  // ---- Birds
  const fciRow = byTime(live(checks).filter((c) => c.row.kind === "fci"), (c) => c.row.checkedAt).at(-1);
  const currentBirds = byTime(live(birds), (b) => b.row.slaughteredAt);
  const rejects = currentBirds.filter((b) => !b.row.fit);
  const laterRejects = live(gutted).filter((g) => g.row.outcome === "rejected");
  const partials = live(gutted).filter((g) => g.row.outcome === "partial").length;
  const inChiller = live(chills).reduce((n, c) => n + c.row.birds, 0);
  const dead = fciRow?.row.deadOnArrival ?? 0;
  const received = fciRow?.row.birdsReceived ?? currentBirds.length;
  const byClass = (list: { row: { wasteClass: number | null } }[], where: string) =>
    [2, 3, null].map((c) => ({ label: where, birds: list.filter((x) => x.row.wasteClass === c).length, went: c === null ? "Class not recorded" : `Class ${c}` })).filter((x) => x.birds > 0);
  const counts = [
    ...(fciRow ? [{ label: "Dead on arrival", birds: dead, went: "Class 2" }] : []),
    ...byClass(rejects, "Rejected at slaughter"),
    ...byClass(laterRejects, "Rejected at evisceration"),
    { label: "Into the chiller", birds: inChiller, went: `${live(chills).length} ${live(chills).some((c) => c.row.rack !== null) ? "rack" : "load"}${live(chills).length === 1 ? "" : "s"}` },
  ];
  const unaccounted = received - counts.reduce((n, c) => n + c.birds, 0);
  const birdsSet = fciRow?.row.birdsSet ?? source?.birdsSet ?? batch?.chicksPlaced ?? null;

  // ---- Checks
  const list: ReportCheck[] = [];
  const check = (name: string, must: string, result: string, at: Date | null, by: string, ok = true) => list.push({ check: name, must, result, at, by, ok });
  const missing = (name: string, must: string) => check(name, must, "Not recorded", null, "", false);
  if (fciRow) check("Food chain information", "Confirmed before start", "Confirmed", fciRow.row.checkedAt, fciRow.who, !currentBirds[0] || fciRow.row.checkedAt <= currentBirds[0].row.slaughteredAt);
  else missing("Food chain information", "Confirmed before start");
  const stunner = byTime(live(checks).filter((c) => c.row.kind !== "fci"), (c) => c.row.checkedAt);
  const lastStunner = stunner.at(-1);
  if (lastStunner) check("Stunner check", "Working", lastStunner.row.kind === "stunner_ok" ? "Working" : "Not working", lastStunner.row.checkedAt, lastStunner.who, lastStunner.row.kind === "stunner_ok");
  else missing("Stunner check", "Working");
  const bleeds = currentBirds.filter((b) => b.row.bledOutAt).map((b) => ({ b, seconds: Math.floor((b.row.bledOutAt!.getTime() - b.row.slaughteredAt.getTime()) / 1000) }));
  if (bleeds.length) {
    const shortest = bleeds.reduce((a, x) => (x.seconds < a.seconds ? x : a));
    check("Shortest bleed", `${BLEED_SECONDS} seconds or more`, `${shortest.seconds} seconds`, shortest.b.row.bledOutAt, shortest.b.who, shortest.seconds >= BLEED_SECONDS);
  } else missing("Shortest bleed", `${BLEED_SECONDS} seconds or more`);
  const cuts = byTime(live(cutKnives), (k) => k.row.changedAt);
  const cutKnife = knifeRecord(live(fills).map((f) => ({ at: f.row.startedAt, rejected: false })), cuts.map((k) => k.row.changedAt), CUT_KNIFE_EVERY);
  const cutter = names([...live(fills), ...cuts]);
  if (cutKnife.birds) {
    const early = cuts.filter((k) => k.row.cause === "contaminated").length;
    check("Slaughter knife", `Every ${CUT_KNIFE_EVERY} birds, and after a contaminated bird`, `${cutKnife.changes} in ${plural(cutKnife.birds, "bird")}: ${cutKnife.changes - early} after ${CUT_KNIFE_EVERY} birds${early ? `, ${early} sooner` : ""}`, cuts.at(-1)?.row.changedAt ?? null, cutter, cutKnife.ok);
  }
  const knifeRecords = [...new Set([...live(gutted), ...live(knives)].map((x) => x.who))].sort().map((who) => {
    const mine = live(knives).filter((k) => k.row && k.who === who);
    const record = knifeRecord(live(gutted).filter((g) => g.who === who).map((g) => ({ at: g.row.doneAt, rejected: g.row.outcome !== "complete" })), mine.map((k) => k.row.changedAt));
    return { who, ...record, after: { fiveBirds: mine.filter((k) => k.row.cause === "five_birds").length, reject: mine.filter((k) => k.row.cause === "reject").length, early: mine.filter((k) => k.row.cause === "early").length }, last: byTime(mine, (k) => k.row.changedAt).at(-1)?.row.changedAt ?? null };
  });
  for (const k of knifeRecords)
    check(`Knife changes, ${k.who}`, `Every ${KNIFE_EVERY} birds and after a reject`, `${k.changes} in ${plural(k.birds, "bird")}: ${k.after.fiveBirds} after ${KNIFE_EVERY} birds, ${k.after.reject} after a reject${k.after.early ? `, ${k.after.early} early` : ""}`, k.last, k.who, k.ok);
  const scaldNow = byTime(live(scalds), (s) => s.row.checkedAt);
  const roomNow = byTime(live(room), (r) => r.row.readAt);
  const range = (list: { row: { temperatureC: number } }[]) => {
    const all = list.map((x) => x.row.temperatureC);
    const [low, high] = [Math.min(...all), Math.max(...all)];
    return low === high ? formatCelsius(low) : `${low.toFixed(1)} to ${formatCelsius(high)}`;
  };
  const scaldMust = `${SCALD_LOW_C} to ${SCALD_HIGH_C} °C, at the start and every ${SCALD_MINUTES} minutes`;
  if (scaldNow.length) {
    // The time between checks is shown, not judged: slaughter stops for breaks.
    const gap = Math.max(0, ...scaldNow.slice(1).map((s, i) => Math.round((s.row.checkedAt.getTime() - scaldNow[i].row.checkedAt.getTime()) / 60_000)));
    check("Scald tank", scaldMust, `${range(scaldNow)}, ${plural(scaldNow.length, "check")}${gap ? `, at most ${formatMinutes(gap)} apart` : ""}`, scaldNow.at(-1)!.row.checkedAt, scaldNow.at(-1)!.who, scaldNow.every((s) => scaldOk(s.row.temperatureC)));
  } else missing("Scald tank", scaldMust);
  if (roomNow.length) check("Pre-chill room", "Monitored only", range(roomNow), roomNow.at(-1)!.row.readAt, roomNow.at(-1)!.who);
  const racks = byTime(live(chills).filter((c) => c.row.rack !== null), (c) => c.row.chilledAt).map((c) => {
    const on = byTime(live(racked).filter((r) => r.row.rack === c.row.rack), (r) => r.row.rackedAt);
    const firstAt = on[0]?.row.rackedAt ?? null;
    return { rack: c.row.rack!, birds: c.row.birds, tapped: on.length, firstAt, chilledAt: c.row.chilledAt, minutes: firstAt ? Math.round((c.row.chilledAt.getTime() - firstAt.getTime()) / 60_000) : null, who: c.who };
  });
  const longest = racks.filter((r) => r.minutes !== null).sort((a, b) => b.minutes! - a.minutes!)[0];
  if (longest) check("Longest in pre-chill", "Until the rack is full", `${formatMinutes(longest.minutes!)}, rack ${longest.rack}`, longest.chilledAt, longest.who);
  const cooled = chiller.find((r) => r.row.temperatureC <= FRIDGE_LIMIT_C);
  if (!chiller.length) missing("Chiller", `${FRIDGE_LIMIT_C} °C or below`);
  else {
    check(`Chiller cooled`, `Down to ${FRIDGE_LIMIT_C} °C or below`, cooled ? `At ${formatCelsius(cooled.row.temperatureC)}` : `Still cooling, ${formatCelsius(chiller.at(-1)!.row.temperatureC)}`, (cooled ?? chiller.at(-1)!).row.readAt, (cooled ?? chiller.at(-1)!).who, Boolean(cooled));
    if (cooled) {
      const since = chiller.filter((r) => r.row.readAt >= cooled.row.readAt);
      check("Chiller since", `${FRIDGE_LIMIT_C} °C or below`, alerts.size ? `Above ${alerts.size === 1 ? "once" : `${alerts.size} times`}, highest ${formatCelsius(Math.max(...since.map((r) => r.row.temperatureC)))}` : `Highest ${formatCelsius(Math.max(...since.map((r) => r.row.temperatureC)))}`, since.at(-1)!.row.readAt, since.at(-1)!.who, alerts.size === 0);
    }
  }
  if (birdProbesNow.length) check("Birds probed", `${FRIDGE_LIMIT_C} °C or below`, range(birdProbesNow), birdProbesNow.at(-1)!.row.probedAt, birdProbesNow.at(-1)!.who, birdProbesNow.every((p) => p.row.temperatureC <= FRIDGE_LIMIT_C));

  const sent = van.loads.filter((l) => onVan(l.row.id).length);
  const deliveries = van.checks.filter((c) => c.row.outcome === "delivered");
  if (van.loads.length) {
    const last = van.loads.at(-1)!;
    check("Birds at loading", `${FRIDGE_LIMIT_C} °C or below`, range(van.loads.map((l) => ({ row: { temperatureC: l.row.birdTemperatureC } }))), last.row.loadedAt, last.who, van.loads.every((l) => l.row.birdTemperatureC <= FRIDGE_LIMIT_C));
  }
  if (deliveries.length) {
    const last = deliveries.at(-1)!;
    const warm = deliveries.filter((d) => d.row.vanTemperatureC! > FRIDGE_LIMIT_C);
    // A van above the limit is met by a cold bird, so it is not a failure on its own.
    check("Van at hand over", `${FRIDGE_LIMIT_C} °C or below, or a bird probed`, `${range(deliveries.map((d) => ({ row: { temperatureC: d.row.vanTemperatureC! } })))}${warm.length ? `, ${plural(warm.length, "bird")} probed` : ""}`, last.row.checkedAt, last.who);
  }

  // ---- What an inspector would ask about
  const issues: ReportIssue[] = [];
  for (const f of stunner.filter((c) => c.row.kind === "stunner_fault")) {
    const next = stunner.find((c) => c.row.kind === "stunner_ok" && c.row.checkedAt > f.row.checkedAt);
    issues.push({ at: f.row.checkedAt, what: `${f.row.unit === "backup" ? "Back-up stunner" : "Stunner"} not working. ${f.who}`, done: next ? `${next.row.unit === "backup" ? "Back-up stunner" : "Stunner"} checked and working ${dayTime(next.row.checkedAt)}. ${next.who}` : "No working check recorded after it" });
  }
  for (const r of chiller.filter((x) => alerts.has(x.row.id))) {
    const probe = birdProbesNow.find((p) => p.row.probedAt >= r.row.readAt);
    const back = chiller.find((x) => x.row.readAt > r.row.readAt && x.row.temperatureC <= FRIDGE_LIMIT_C);
    const done = [r.row.note, probe && `Bird probed at ${formatCelsius(probe.row.temperatureC)}, ${dayTime(probe.row.probedAt)}`, back && `Chiller back to ${formatCelsius(back.row.temperatureC)} by ${dayTime(back.row.readAt)}`].filter(Boolean);
    issues.push({ at: r.row.readAt, what: `Chiller at ${formatCelsius(r.row.temperatureC)} after it had cooled. ${r.who}`, done: done.length ? `${done.join(". ")}.` : "Nothing recorded after it" });
  }
  for (const s of scaldNow.filter((x) => !scaldOk(x.row.temperatureC))) {
    const next = scaldNow.find((x) => x.row.checkedAt > s.row.checkedAt && scaldOk(x.row.temperatureC));
    issues.push({ at: s.row.checkedAt, what: `Scald tank at ${formatCelsius(s.row.temperatureC)}. ${s.who}`, done: next ? `Back to ${formatCelsius(next.row.temperatureC)} by ${dayTime(next.row.checkedAt)}` : "No check in range recorded after it" });
  }
  if (cutKnife.birds && !cutKnife.ok) issues.push({ at: cuts.at(-1)?.row.changedAt ?? currentBirds.at(-1)?.row.slaughteredAt ?? day.createdAt, what: `Slaughter knife not changed on time. ${cutter}`, done: cuts.length ? `Up to ${cutKnife.longestRun} birds on one knife` : `No knife change recorded in ${plural(cutKnife.birds, "bird")}` });
  for (const k of knifeRecords.filter((x) => !x.ok))
    issues.push({ at: k.last ?? currentBirds.at(-1)?.row.slaughteredAt ?? day.createdAt, what: `Knife not changed on time. ${k.who}`, done: [k.longestRun > KNIFE_EVERY ? `Up to ${k.longestRun} birds on one knife` : "", k.missedAfterReject ? `${plural(k.missedAfterReject, "bird")} done after a reject before the knife was changed` : ""].filter(Boolean).join(". ") });
  for (const l of van.loads.filter((x) => !onVan(x.row.id).length)) {
    const next = sent.find((x) => x.row.loadedAt > l.row.loadedAt);
    issues.push({ at: l.row.loadedAt, what: `Bird at ${formatCelsius(l.row.birdTemperatureC)} when loading the van. ${l.who}`, done: next ? `Van held. Left ${dayTime(next.row.loadedAt)} with a bird at ${formatCelsius(next.row.birdTemperatureC)}` : "Van held. No later load recorded" });
  }
  for (const c of van.checks.filter((x) => x.row.outcome !== "delivered")) {
    const end = van.checks.find((x) => x.row.loadId === c.row.loadId && x.row.orderId === c.row.orderId && x.row.outcome !== "held");
    if (c.row.outcome === "held")
      issues.push({ at: c.row.checkedAt, what: `Bird at ${formatCelsius(c.row.birdTemperatureC!)} at ${c.customer}, van ${formatCelsius(c.row.vanTemperatureC!)}. ${c.who}`, done: !end ? "Not handed over. Nothing recorded after it" : end.row.outcome === "delivered" ? `Second bird probed at ${formatCelsius(end.row.birdTemperatureC!)}, handed over ${dayTime(end.row.checkedAt)}` : `Not handed over. Taken back, ${dayTime(end.row.checkedAt)}` });
    else issues.push({ at: c.row.checkedAt, what: `Not delivered to ${c.customer}. ${c.who}`, done: `${c.row.reason}. Taken back to the farm` });
  }
  if (day.finishNote) issues.push({ at: day.finishedAt!, what: `Count did not add up when slaughter finished. ${finisher}`, done: day.finishNote });
  if (day.closeNote) issues.push({ at: day.closedAt!, what: `Counts did not agree when the day was closed. ${closer}`, done: day.closeNote });
  for (const e of log.filter((x) => x.flag === "corrected")) {
    const [what, how] = e.what.split(/\. (?=Taken off )/);
    issues.push({ at: new Date(e.at), what: `${what}. ${e.who}`, done: `${how} The first entry is kept.` });
  }
  const late = log.filter(isLate);
  if (late.length) {
    const longestGap = Math.max(...late.map((e) => Date.parse(e.saved) - Date.parse(e.at)));
    issues.push({ at: new Date(late[0].at), what: `${plural(late.length, "entry").replace("entrys", "entries")} made without signal`, done: `Kept on the iPad or phone with the time of the tap and sent later, at most ${formatMinutes(Math.max(1, Math.round(longestGap / 60_000)))} after` });
  }
  issues.sort((a, b) => a.at.getTime() - b.at.getTime());

  const temperatures: ReportReading[] = byTime(
    [
      ...scaldNow.map((s) => ({ id: s.row.id, at: s.row.checkedAt, where: "Scald tank" as const, temperatureC: s.row.temperatureC, who: s.who, over: !scaldOk(s.row.temperatureC) })),
      ...roomNow.map((r) => ({ id: r.row.id, at: r.row.readAt, where: "Pre-chill room" as const, temperatureC: r.row.temperatureC, who: r.who, over: false })),
      ...chiller.map((r) => ({ id: r.row.id, at: r.row.readAt, where: "Chiller" as const, temperatureC: r.row.temperatureC, who: r.who, over: alerts.has(r.row.id) })),
      ...birdProbesNow.map((p) => ({ id: p.row.id, at: p.row.probedAt, where: "Bird" as const, temperatureC: p.row.temperatureC, who: p.who, over: p.row.temperatureC > FRIDGE_LIMIT_C })),
      ...[...van.loads.map((l) => ({ ...l, at: l.row.loadedAt })), ...van.checks.map((c) => ({ ...c, at: c.row.checkedAt }))].flatMap(({ row, who, at }) =>
        ([["Van", row.vanTemperatureC], ["Bird on the van", row.birdTemperatureC]] as const).flatMap(([where, c]) => (c === null ? [] : [{ id: `${row.id}-${where}`, at, where, temperatureC: c, who, over: c > FRIDGE_LIMIT_C }])),
      ),
    ],
    (r) => r.at,
  );

  return {
    day,
    seasonName: season.name,
    farm,
    source,
    facts: {
      batch: batch?.code ?? source?.batchRef ?? null,
      breed: batch ? BREED_LABELS[batch.breed] : (source?.breed ?? null),
      arrived: batch?.arrivalDate ?? null,
      rearedAt: source && !source.ownBirds ? source.farmName : farm.name,
      cph: source ? source.cph : farm.cph,
      birdsSet,
      received: fciRow ? received : null,
      mortality: fciRow && birdsSet ? formatPercent(Math.max(0, birdsSet - received), birdsSet) : null,
    },
    slaughter: { from: currentBirds[0]?.row.slaughteredAt ?? null, to: currentBirds.at(-1)?.row.slaughteredAt ?? null, birds: currentBirds.length, rejected: rejects.length, shortest: bleeds.length ? Math.min(...bleeds.map((b) => b.seconds)) : null, who: names(currentBirds) },
    evisceration: { birds: live(gutted).length - laterRejects.length, partials, rejected: laterRejects.length, who: names(live(gutted)), ...ends(live(gutted).map((g) => g.row.doneAt)) },
    prechill: { racks, range: roomNow.length ? range(roomNow) : null, who: names(live(racked)), ...ends(live(racked).map((r) => r.row.rackedAt)) },
    chill: { birds: inChiller, who: names(live(chills)), cooledAt: fridge.belowLimitAt, alerts: alerts.size, latest: chiller.at(-1)?.row.temperatureC ?? null, ...ends(live(chills).map((c) => c.row.chilledAt)) },
    packing,
    van: {
      orders: sent.reduce((n, l) => n + onVan(l.row.id).length, 0),
      birds: deliveries.reduce((n, d) => n + (onVan(d.row.loadId).find((i) => i.row.orderId === d.row.orderId)?.row.birds ?? 0), 0),
      highest: van.loads.length ? Math.max(...van.loads.map((l) => l.row.vanTemperatureC), ...van.checks.flatMap((c) => c.row.vanTemperatureC ?? [])) : null,
      who: names([...sent, ...deliveries]),
      ...ends([...sent.map((l) => l.row.loadedAt), ...deliveries.map((d) => d.row.checkedAt)]),
      deliveries: deliveries.map((d) => ({ orderId: d.row.orderId, at: d.row.checkedAt, receivedBy: d.row.receivedBy!, vanC: d.row.vanTemperatureC!, birdC: d.row.birdTemperatureC, driver: d.who })),
    },
    received,
    counts,
    unaccounted,
    partials,
    checks: list,
    issues,
    temperatures,
    log,
  };
}

export type SlaughterReport = Awaited<ReturnType<typeof getSlaughterReport>>;

function ends(times: Date[]): { from: Date | null; to: Date | null } {
  const sorted = times.map((t) => t.getTime()).sort((a, b) => a - b);
  return { from: sorted.length ? new Date(sorted[0]) : null, to: sorted.length ? new Date(sorted.at(-1)!) : null };
}

/** The packaging days these birds went on to, and what each customer had. No prices. */
async function packedFrom(db: Db, slaughterDayId: string) {
  const days = await db.select({ id: packagingDays.id, date: packagingDays.date }).from(packagingDays).where(eq(packagingDays.slaughterDayId, slaughterDayId)).orderBy(asc(packagingDays.date));
  if (!days.length) return [];
  const weighed = await db
    .select({
      dayId: orders.packagingDayId,
      orderId: orders.id,
      customer: customers.name,
      status: orders.status,
      birds: sql<number>`count(*) filter (where ${products.kind} <> 'extra')::int`,
      grams: sql<number>`coalesce(sum(${packagingWeights.weightGrams}), 0)::int`,
      firstAt: sql<string>`min(${packagingWeights.weighedAt})`,
      lastAt: sql<string>`max(${packagingWeights.weighedAt})`,
      who: sql<string>`string_agg(distinct coalesce(${users.name}, ${users.email}), ', ')`,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(packagingWeights, and(eq(packagingWeights.orderId, orders.id), eq(packagingWeights.isCurrent, true)))
    .innerJoin(products, eq(products.id, packagingWeights.productId))
    .innerJoin(users, eq(users.id, packagingWeights.createdBy))
    .where(and(inArray(orders.packagingDayId, days.map((d) => d.id)), ne(orders.status, "cancelled")))
    .groupBy(orders.id, customers.name)
    .orderBy(asc(customers.name));
  return days.map((d) => {
    const mine = weighed.filter((w) => w.dayId === d.id);
    const { from, to } = ends(mine.flatMap((w) => [new Date(w.firstAt), new Date(w.lastAt)]));
    return { ...d, orders: mine, birds: mine.reduce((n, o) => n + o.birds, 0), grams: mine.reduce((n, o) => n + o.grams, 0), firstAt: from, lastAt: to, who: [...new Set(mine.flatMap((o) => o.who.split(", ")))].join(", ") };
  });
}
