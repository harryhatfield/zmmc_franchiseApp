import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { env } from "@/lib/env";
import packageJson from "../../../../package.json";

export const dynamic = "force-dynamic";

export async function GET() {
  const base = { env: env().APP_ENV, version: packageJson.version };
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ ok: true, ...base, db: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Health check database query failed", error);
    return NextResponse.json(
      { ok: false, ...base, db: "error" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
