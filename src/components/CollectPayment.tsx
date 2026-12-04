"use client";

import { useActionState } from "react";
import { collectInstallment } from "@/app/actions";
import { formatINR } from "@/lib/format";

const field =
  "rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-maroon/30";

export function CollectPayment({
  schemeId,
  type,
  amount,
  today,
  mode,
  children,
}: {
  schemeId: number;
  type: "weekly" | "daily";
  amount: number;
  today: string;
  mode: string;
  children?: React.ReactNode;
}) {
  const [state, action, pending] = useActionState(collectInstallment, {});
  const formId = `collect-${schemeId}`;
  return (
    <div className="mt-3 space-y-2">
      <form id={formId} action={action} className="grid grid-cols-2 gap-2">
        <input type="hidden" name="schemeId" value={schemeId} />
        <input type="hidden" name="type" value={type} />
        <input name="txnDate" type="date" required defaultValue={today} aria-label="Collection date" className={field} />
        <select name="paymentMode" defaultValue={mode === "cash" || mode === "upi" ? mode : "bank"} aria-label="Collected through" className={field}>
          <option value="bank">Bank</option>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
        </select>
        {state.error ? <p className="col-span-2 text-sm text-maroon">{state.error}</p> : null}
      </form>
      <div className="flex items-stretch gap-2">
        <button
          type="submit"
          form={formId}
          disabled={pending}
          className="flex-1 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Saving…" : `Collect ${formatINR(amount)}`}
        </button>
        {children}
      </div>
    </div>
  );
}
