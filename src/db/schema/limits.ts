import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Request counters for rate limits (src/server/rate-limit.ts). One row per key per time window. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(1),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
