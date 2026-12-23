import { getDb } from "@/db/client";
import { DISCOVERY } from "@/lib/discovery";
import { ndaCsv, ndaQueue } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";

/** The NDA queue in the e-signing bulk send format (spec section 10a). */
export async function GET() {
  const user = await requireZmmcUser();
  return new Response(ndaCsv(await ndaQueue(getDb(), user)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${DISCOVERY.ndaCsvFileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
