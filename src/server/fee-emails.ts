import "server-only";
import { createElement } from "react";
import { after } from "next/server";
import { getDb } from "@/db/client";
import FeeStatementEmail from "@/emails/FeeStatement";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { FEE_TERMS_DAYS, formatBps, monthLabel, statementNumber } from "@/lib/fees";
import { formatDate, formatPence } from "@/lib/format";
import { claimStatementsToEmail, getZmmcDetails, releaseStatementEmail } from "@/server/data";

/**
 * Email any new fee statements to their farms' owners, after the response is sent. Statements
 * are made when someone looks at fees (there are no background jobs), and this runs on every page
 * of the farm portal and the admin panel, so a new statement goes out on the next page load.
 */
export function emailNewFeeStatements() {
  after(async () => {
    const db = getDb();
    try {
      const due = await claimStatementsToEmail(db);
      if (!due.length) return;
      const zmmc = await getZmmcDetails(db);
      const bank =
        zmmc.bankAccountName && zmmc.bankSortCode && zmmc.bankAccountNumber
          ? { accountName: zmmc.bankAccountName, sortCode: zmmc.bankSortCode, accountNumber: zmmc.bankAccountNumber }
          : null;
      const base = env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
      for (const s of due) {
        const number = statementNumber(s.number);
        try {
          await sendEmail({
            to: s.to,
            subject: `ZMMC fee statement ${number} for ${monthLabel(s.month)}: ${formatPence(s.totalPence)} due by ${formatDate(s.dueDate)}`,
            react: createElement(FeeStatementEmail, {
              farmName: s.farmName,
              number,
              month: monthLabel(s.month),
              lines: [
                { label: `Management Service Fee (${formatBps(s.msfRateBps)})`, amount: formatPence(s.msfPence) },
                { label: `Marketing Levy (${formatBps(s.marketingLevyBps)})`, amount: formatPence(s.levyPence) },
                { label: `VAT (${formatBps(s.vatRateBps)})`, amount: formatPence(s.vatPence) },
              ],
              total: formatPence(s.totalPence),
              dueDate: formatDate(s.dueDate),
              termsDays: FEE_TERMS_DAYS,
              bank,
              url: `${base}/fee-statement/${s.id}`,
            }),
          });
        } catch (error) {
          console.error(error);
          await releaseStatementEmail(db, s.id);
        }
      }
    } catch (error) {
      console.error(error);
    }
  });
}
