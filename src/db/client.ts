import { env } from "@/lib/env";
import { connect, type Connection, type Db } from "./connect";
import * as schema from "./schema";

export type { Db } from "./connect";

const globalForDb = globalThis as unknown as { zmmcDb?: Connection };

/**
 * The app's database, created on first use (not at import) so `next build`
 * works without credentials. One pool per process.
 */
export function getDb(): Db {
  if (!globalForDb.zmmcDb) {
    const config = env();
    globalForDb.zmmcDb = connect(config.DATABASE_URL, config.DATABASE_DRIVER);
  }
  return globalForDb.zmmcDb.db;
}

export { schema };
