"use client";

import { useActionState } from "react";
import { saveBankCheckAction } from "@/app/actions";

const field =
  "mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-base outline-none focus:ring-2 focus:ring-maroon/30";

export function BankReconcileForm({
  asOfDate,
  actualBalance,
}: {
  asOfDate: string;
  actualBalance: number;
}) {
  const [state, action, pending] = useActionState(saveBankCheckAction, {});

  return (
    <form action={action} className="mt-4 space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 className="font-display text-lg">City Union check</h2>
      <p className="text-sm leading-6 text-ink/65">
        Enter the balance from your passbook on the date you checked. The app compares it to the
        ledger bank total on that date.
      </p>
      <label className="block text-sm font-medium" htmlFor="checkDate">
        Passbook date
        <input
          id="checkDate"
          name="checkDate"
          type="date"
          required
          defaultValue={asOfDate}
          className={field}
        />
      </label>
      <label className="block text-sm font-medium" htmlFor="actualBalance">
        Passbook balance
        <input
          id="actualBalance"
          name="actualBalance"
          inputMode="decimal"
          required
          defaultValue={actualBalance ? String(actualBalance) : ""}
          placeholder="From City Union Bank"
          className={field}
        />
      </label>
      {state.error ? (
        <p className="text-sm text-maroon" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-leaf" role="status">
          Passbook figures saved.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl border border-gold bg-gold/20 px-4 py-3 text-sm font-semibold text-ink disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save passbook check"}
      </button>
    </form>
  );
}