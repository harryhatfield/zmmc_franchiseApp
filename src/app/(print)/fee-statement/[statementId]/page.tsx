import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/PrintButton";
import { StatusBadge } from "@/components/fees/StatementList";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { FEE_TERMS_DAYS, formatBps, monthLabel, statementNumber } from "@/lib/fees";
import { formatDate, formatPence } from "@/lib/format";
import { getFeeStatement, getZmmcDetails } from "@/server/data";
import { orNotFound, routeId } from "@/server/pages";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Fee statement" };

/** A monthly fee statement from ZMMC to a farm, ready to print or save as PDF. Owner and ZMMC only. */
export default async function FeeStatementPage({ params }: { params: Promise<{ statementId: string }> }) {
  const user = await requireUser();
  const id = routeId((await params).statementId);
  const db = getDb();
  const { statement: s, farm, invoices, replacement } = await orNotFound(getFeeStatement(db, user, id));
  const zmmc = await getZmmcDetails(db);
  const bank = zmmc.bankAccountName && zmmc.bankSortCode && zmmc.bankAccountNumber;
  const back = user.role === "zmmc_admin" || user.role === "zmmc_ops" ? `/admin/fees/${farm.id}` : "/fees";

  return (
    <div className="space-y-6 text-base">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className={linkClass}>
          Franchise fees
        </Link>
        <PrintButton label="Print or save as PDF" />
      </div>

      {!s.isCurrent ? (
        <p className="rounded-md border border-red-900/30 bg-red-50 p-3 text-red-900">
          Replaced{s.replacedAt ? ` on ${formatDate(s.replacedAt)}` : ""}: {s.replaceReason}.{" "}
          {replacement ? (
            <Link href={`/fee-statement/${replacement.id}`} className="underline">
              See {statementNumber(replacement.number)}
            </Link>
          ) : null}
        </p>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-teal pb-4">
        <div>
          <p className="font-serif text-3xl font-semibold text-teal">{zmmc.zmmcName ?? "The Zero Miles Meat Company®"}</p>
          {zmmc.zmmcAddress ? <p className="whitespace-pre-line text-sm text-muted">{zmmc.zmmcAddress}</p> : null}
          {zmmc.zmmcEmail || zmmc.zmmcPhone ? <p className="text-sm text-muted">{[zmmc.zmmcEmail, zmmc.zmmcPhone].filter(Boolean).join(" · ")}</p> : null}
          {zmmc.zmmcVatNumber ? <p className="text-sm text-muted">VAT number {zmmc.zmmcVatNumber}</p> : null}
          {zmmc.zmmcCompanyNumber ? <p className="text-sm text-muted">Company number {zmmc.zmmcCompanyNumber}</p> : null}
        </div>
        <div className="text-right">
          <h1 className="font-serif text-2xl font-semibold">Fee statement {statementNumber(s.number)}</h1>
          {zmmc.zmmcVatNumber ? <p className="text-sm text-muted">VAT invoice for franchise fees</p> : null}
          <p>For {monthLabel(s.month)}</p>
          <p>Dated {formatDate(s.statementDate)}</p>
          <p className="print:hidden">
            <StatusBadge status={s.status} />
          </p>
        </div>
      </header>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">To</h2>
        <p className="font-semibold">{farm.name}</p>
        {farm.contactName ? <p>{farm.contactName}</p> : null}
        {farm.address.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </section>

      <table className="w-full text-left tabular-nums">
        <thead className="border-b border-ink/40 text-sm">
          <tr>
            <th scope="col" className="py-2 pr-3">Item</th>
            <th scope="col" className="py-2 pr-3 text-right">Rate</th>
            <th scope="col" className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-ink/15">
            <td className="py-2 pr-3">
              Management Service Fee
              <span className="block text-sm text-muted">On revenue of {formatPence(s.revenuePence)}</span>
            </td>
            <td className="py-2 pr-3 text-right">{formatBps(s.msfRateBps)}</td>
            <td className="py-2 text-right">{formatPence(s.msfPence)}</td>
          </tr>
          <tr className="border-b border-ink/15">
            <td className="py-2 pr-3">
              Marketing Levy
              <span className="block text-sm text-muted">On revenue of {formatPence(s.revenuePence)}</span>
            </td>
            <td className="py-2 pr-3 text-right">{formatBps(s.marketingLevyBps)}</td>
            <td className="py-2 text-right">{formatPence(s.levyPence)}</td>
          </tr>
          <tr className="border-b border-ink/15">
            <td className="py-2 pr-3" colSpan={2}>
              Total before VAT
            </td>
            <td className="py-2 text-right">{formatPence(s.msfPence + s.levyPence)}</td>
          </tr>
          <tr className="border-b border-ink/15">
            <td className="py-2 pr-3">VAT</td>
            <td className="py-2 pr-3 text-right">{formatBps(s.vatRateBps)}</td>
            <td className="py-2 text-right">{formatPence(s.vatPence)}</td>
          </tr>
          <tr className="font-semibold">
            <td className="py-2 pr-3" colSpan={2}>
              Total owed, including VAT
            </td>
            <td className="py-2 text-right text-lg">{formatPence(s.totalPence)}</td>
          </tr>
        </tbody>
      </table>

      <p className="rounded-md border border-teal/20 bg-cream-50 p-3">
        {s.paidOn
          ? `Paid ${formatDate(s.paidOn)}. Thank you.`
          : `Payment due within ${FEE_TERMS_DAYS} days, by ${formatDate(s.dueDate)}.`}
        {!s.paidOn && bank ? (
          <span className="mt-1 block">
            Pay {zmmc.bankAccountName}, sort code {zmmc.bankSortCode}, account {zmmc.bankAccountNumber}, quoting {statementNumber(s.number)}.
          </span>
        ) : null}
      </p>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Revenue for {monthLabel(s.month)}: {s.invoiceCount} {s.invoiceCount === 1 ? "invoice" : "invoices"}
        </h2>
        {s.revenueNow !== null ? (
          <p className="text-sm text-red-900 print:hidden">
            Invoices for this month have changed since the statement was made: revenue is now {formatPence(s.revenueNow)}. ZMMC can reissue it.
          </p>
        ) : null}
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="border-b border-ink/40">
            <tr>
              <th scope="col" className="py-1 pr-3">Invoice</th>
              <th scope="col" className="py-1 pr-3">Date</th>
              <th scope="col" className="py-1 pr-3">Customer</th>
              <th scope="col" className="py-1 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id} className="border-b border-ink/10">
                <td className="py-1 pr-3">{i.number}</td>
                <td className="py-1 pr-3">{formatDate(i.invoiceDate)}</td>
                <td className="py-1 pr-3">{i.customerName}</td>
                <td className="py-1 text-right">{formatPence(i.totalPence)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
