import { sql } from "drizzle-orm";
import { boolean, check, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth";

// Food safety records: never hard deleted. An entry made in error is marked not current,
// with who, when and why. Ids are made on the phone, so a resend is stored once.
export const correction = () => ({
  isCurrent: boolean("is_current").notNull().default(true),
  correctedBy: text("corrected_by").references(() => users.id),
  correctedAt: timestamp("corrected_at", { withTimezone: true }),
  correctionReason: text("correction_reason"),
});
export const correctionComplete = (name: string, t: { isCurrent: unknown; correctedBy: unknown; correctedAt: unknown; correctionReason: unknown }) =>
  check(name, sql`${t.isCurrent} or (${t.correctedBy} is not null and ${t.correctedAt} is not null and ${t.correctionReason} is not null)`);
