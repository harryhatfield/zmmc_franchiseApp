import { z } from "zod";
import { getDb } from "@/db/client";
import { xeroInvoiceCsv } from "@/lib/packaging";
import { exportDayToXero } from "@/server/data";
import { ForbiddenError, NotFoundError } from "@/server/data/errors";
import { requireFarmUser } from "@/server/session";

/** The day's invoices as a Xero sales invoice import file. ?new=1 for only those not yet exported. */
export async function GET(request: Request, { params }: { params: Promise<{ dayId: string }> }) {
  const user = await requireFarmUser();
  const dayId = z.uuid().safeParse((await params).dayId);
  if (!dayId.success) return new Response("Not found", { status: 404 });
  const onlyNew = new URL(request.url).searchParams.get("new") === "1";
  try {
    const { day, invoices, accountCode } = await exportDayToXero(getDb(), { ...user, farmId: user.farmId }, dayId.data, { onlyNew });
    return new Response(xeroInvoiceCsv(invoices, accountCode), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="xero-invoices-${day.date}${onlyNew ? "" : "-all"}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    if (error instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    throw error;
  }
}
