import type { Metadata } from "next";
import Link from "next/link";
import { FeeStatement } from "@/components/fees/FeeStatement";
import { OwedSummary, StatementList } from "@/components/fees/StatementList";
import { FeeNotice, StatementActions } from "../StatementActions";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/forms";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { todayInLondon } from "@/lib/dates";
import { addMonths, describeRates, formatBps, monthLabel } from "@/lib/fees";
import { formatDate } from "@/lib/format";
import { canManageFeeSettings } from "@/server/permissions";
import { setFeeRatesAction } from "../../../actions";
import { getDb } from "@/db/client";
import { farmFeeStatement, feeRateHistory, listFeeStatements } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Franchise fees" };

export default async function AdminFarmFeesPage({
  params,
  searchParams,
}: {
  params: Promise<{ farmId: string }>;
  searchParams: Promise<{ year?: string; month?: string; done?: string }>;
}) {
  const user = await requireZmmcUser();
  const farmId = routeId((await params).farmId);
  const q = await searchParams;
  const db = getDb();
  const owed = await orNotFound(listFeeStatements(db, user, { farmId }));
  const s = await orNotFound(farmFeeStatement(db, user, { farmId, year: q.year ? Number(q.year) : undefined, month: q.month }));
  const history = await feeRateHistory(db, user, farmId);
  const nextMonth = addMonths(todayInLondon().slice(0, 7), 1);
  return (
    <div className="space-y-6">
      <div>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href="/admin#fees" className={linkClass}>
            Dashboard
          </Link>
          <Link href="/admin/fees" className={linkClass}>
            All statements
          </Link>
          <Link href={`/admin/farms/${farmId}`} className={linkClass}>
            {s.farm.name}
          </Link>
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-teal">Franchise fees: {s.farm.name}</h1>
      </div>
      <section aria-labelledby="statements" className="space-y-3">
        <h2 id="statements" className="font-serif text-2xl font-semibold text-teal">
          Statements
        </h2>
        <FeeNotice done={q.done} />
        <OwedSummary {...owed} />
        {owed.statements.length ? <StatementList statements={owed.statements} actions={(st) => <StatementActions s={st} admin={canManageFeeSettings(user)} returnTo={`/admin/fees/${farmId}`} />} /> : null}
      </section>
      <FeeStatement s={s} basePath={`/admin/fees/${farmId}`} linkInvoices={false} />

      <section aria-labelledby="rates" className={`${cardClass} space-y-4`}>
        <h2 id="rates" className="font-serif text-2xl font-semibold text-teal">
          Fee rates
        </h2>
        <ul className="space-y-2">
          <li>
            <strong className="font-semibold">Starting rates:</strong> {describeRates(history.starting)}
          </li>
          {history.changes.map((c) => (
            <li key={c.id}>
              <strong className="font-semibold">From {monthLabel(c.effectiveFrom.slice(0, 7))}:</strong> {describeRates(c)}
              <span className="block text-sm text-muted">
                Set by {c.createdBy} on {formatDate(c.createdAt)}
                {c.note ? `. ${c.note}` : ""}
              </span>
            </li>
          ))}
        </ul>
        {canManageFeeSettings(user) ? (
          <details className="rounded-md border border-teal/15 p-3">
            <summary className="cursor-pointer font-medium text-teal">Change the rates</summary>
            <ActionForm action={setFeeRatesAction} submitLabel="Save rates" pendingLabel="Saving" submitClassName={secondaryButtonClass} className="mt-3 space-y-4">
              <input type="hidden" name="farmId" value={farmId} />
              <Field
                label="From the start of"
                name="from"
                type="month"
                required
                defaultValue={nextMonth}
                hint="Months before keep their rates. Choosing a month that has already passed changes its fees. A second change for the same month replaces the first."
              />
              <SelectField
                label="How the farm pays"
                name="feeModel"
                defaultValue={s.current.feeModel}
                options={[
                  { value: "msf", label: "Management Service Fee and Marketing Levy" },
                  { value: "set_fee", label: "Set fee, by agreement (no MSF or levy)" },
                ]}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Management Service Fee (%)" name="msf" inputMode="decimal" defaultValue={String(s.current.msfRateBps / 100)} hint={`Now ${formatBps(s.current.msfRateBps)}`} />
                <Field label="Marketing Levy (%)" name="levy" inputMode="decimal" defaultValue={String(s.current.marketingLevyBps / 100)} hint={`Now ${formatBps(s.current.marketingLevyBps)}`} />
              </div>
              <TextAreaField label="Note (optional)" name="note" maxLength={500} rows={2} hint="For example: reduced rate agreed for the first season." />
            </ActionForm>
          </details>
        ) : (
          <p className="text-sm text-muted">Only a ZMMC admin can change fee rates.</p>
        )}
      </section>
    </div>
  );
}
