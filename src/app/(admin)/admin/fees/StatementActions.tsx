import { ActionForm, Field, TextAreaField } from "@/components/forms";
import { secondaryButtonClass } from "@/components/ui";
import { todayInLondon } from "@/lib/dates";
import type { FeeStatementSummary } from "@/server/data";
import { recordFeePaymentAction, replaceFeeStatementAction } from "../../actions";

/** ZMMC's row actions on a fee statement: record or clear the payment; an admin can reissue an unpaid one. */
export function StatementActions({ s, admin, returnTo }: { s: FeeStatementSummary; admin: boolean; returnTo: string }) {
  if (s.paidOn) {
    return (
      <details className="text-sm">
        <summary className="cursor-pointer text-teal">Change</summary>
        <ActionForm action={recordFeePaymentAction} submitLabel="Clear the payment" pendingLabel="Clearing" submitClassName={secondaryButtonClass} className="mt-2 space-y-2">
          <input type="hidden" name="statementId" value={s.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="clear" value="1" />
          <p className="text-muted">Only if it was recorded by mistake.</p>
        </ActionForm>
      </details>
    );
  }
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium text-teal">Mark paid{admin ? " or reissue" : ""}</summary>
      <div className="mt-2 w-64 space-y-4">
        <ActionForm action={recordFeePaymentAction} submitLabel="Record payment" pendingLabel="Saving" submitClassName={secondaryButtonClass} className="space-y-2">
          <input type="hidden" name="statementId" value={s.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <Field label="Paid on" name="paidOn" type="date" required defaultValue={todayInLondon()} max={todayInLondon()} />
        </ActionForm>
        {admin ? (
          <ActionForm action={replaceFeeStatementAction} submitLabel="Reissue at today's figures" pendingLabel="Reissuing" submitClassName={secondaryButtonClass} className="space-y-2 border-t border-teal/15 pt-3">
            <input type="hidden" name="statementId" value={s.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
            <TextAreaField
              label="Why reissue"
              name="reason"
              rows={2}
              maxLength={500}
              required
              hint="Uses the month's invoices and rates now, dated today, due in 30 days. The old statement is kept, marked as replaced."
            />
          </ActionForm>
        ) : null}
      </div>
    </details>
  );
}

const DONE = { paid: "Payment recorded.", cleared: "Payment cleared.", reissued: "Statement reissued." } as const;

/** The notice after a statement action, from ?done=. */
export function FeeNotice({ done }: { done?: string }) {
  if (!done || !(done in DONE)) return null;
  return (
    <p role="status" className="rounded-md border border-teal/30 bg-cream-50 px-3 py-2">
      {DONE[done as keyof typeof DONE]}
    </p>
  );
}
