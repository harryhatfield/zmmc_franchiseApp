import type { Metadata } from "next";
import { ActionForm } from "@/components/forms";
import { primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { DISCOVERY, dateShort } from "@/lib/discovery";
import { ndaCsv, ndaQueue } from "@/server/discovery/admin";
import { requireZmmcUser } from "@/server/session";
import { markNdasSentAction } from "../actions";
import { CopyButton } from "../CopyButton";
import { DiscoveryTabs, Notice, PageHead, StatusPill } from "../parts";

export const metadata: Metadata = { title: "NDA queue" };

export default async function NdaQueuePage({ searchParams }: { searchParams: Promise<{ marked?: string }> }) {
  const user = await requireZmmcUser();
  const marked = Number((await searchParams).marked);
  const rows = await ndaQueue(getDb(), user);
  const csv = ndaCsv(rows);
  return (
    <div className="space-y-6">
      <PageHead
        title="NDA queue"
        intro="Farmers with a place who agreed to sign an NDA and haven't been sent one. Download the CSV for the e-signing bulk send, send the NDAs, then mark them as sent."
      />
      <DiscoveryTabs current="/admin/discovery/nda" ndaCount={rows.length} />
      {Number.isInteger(marked) && marked >= 0 ? (
        <Notice>
          {marked} NDA{marked === 1 ? "" : "s"} marked as sent.
        </Notice>
      ) : null}
      {rows.length ? (
        <>
          <ul className="divide-y divide-teal/10 rounded-lg border border-teal/15 bg-white">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="font-medium">{r.fullName}</span> <span className="text-muted">{r.email}</span>
                </span>
                <span className="flex items-center gap-3 text-sm">
                  {dateShort(r.dayDate)} <StatusPill status={r.status} />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Discloser on every row: {DISCOVERY.ndaDiscloser.name}, {DISCOVERY.ndaDiscloser.email}.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/admin/discovery/nda/csv" className={primaryButtonClass} download={DISCOVERY.ndaCsvFileName}>
              Download CSV
            </a>
            <CopyButton text={csv} label="Copy CSV" />
          </div>
          <ActionForm action={markNdasSentAction} submitLabel={`Mark these ${rows.length} as sent`} pendingLabel="Marking" submitClassName={secondaryButtonClass}>
            <input type="hidden" name="ids" value={rows.map((r) => r.id).join(",")} />
            <p className="text-sm text-muted">Only the farmers listed above are marked. Anyone who books after you load this page stays in the queue.</p>
          </ActionForm>
        </>
      ) : (
        <p className="text-muted">No NDAs waiting to be sent.</p>
      )}
    </div>
  );
}
