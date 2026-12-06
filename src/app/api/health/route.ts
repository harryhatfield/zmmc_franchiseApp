import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { env } from "@/lib/env";
import { getUploads, isStorageConfigured } from "@/lib/storage";
import packageJson from "../../../../package.json";

export const dynamic = "force-dynamic";

type Check = "ok" | "error" | "not_configured";

async function checkDb(): Promise<Check> {
  try {
    await getDb().execute(sql`select 1`);
    return "ok";
  } catch (error) {
    console.error("Health check: database query failed", error);
    return "error";
  }
}

/** Writes, reads back and deletes a tiny object in the private uploads bucket. */
async function checkStorage(): Promise<Check> {
  if (!isStorageConfigured()) return "not_configured";
  const key = `health/${crypto.randomUUID()}.txt`;
  try {
    const files = getUploads();
    const body = `health ${new Date().toISOString()}`;
    await files.upload(key, body, { contentType: "text/plain" });
    const read = await (await files.download(key)).text();
    await files.delete(key);
    return read === body ? "ok" : "error";
  } catch (error) {
    console.error("Health check: object storage failed", error);
    return "error";
  }
}

export async function GET() {
  const [db, storage] = await Promise.all([checkDb(), checkStorage()]);
  // Storage counts once it is configured; until then only the database decides.
  const ok = db === "ok" && storage !== "error";
  return NextResponse.json(
    { ok, env: env().APP_ENV, version: packageJson.version, db, storage },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
