"use client";

import { useActionState, useMemo, useState } from "react";
import { saveTransaction } from "@/app/actions";
import { CustomerPicker } from "@/components/CustomerPicker";
import { formatINR, parseMoney } from "@/lib/format";

const field =
  "mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-base outline-none focus:ring-2 focus:ring-maroon/30";

export function CollectionForm({
  type,
  names,
  today,
}: {
  type: "weekly" | "daily";
  names: string[];
  today: string;
}) {
  const [state, action, pending] = useActionState(saveTransaction, {});
  const [amount, setAmount] = useState("");
  const [periods, setPeriods] = useState(type === "weekly" ? "11" : "30");
  const [installment, setInstallment] = useState(type === "weekly" ? "1000" : "100");
  const [paymentMode, setPaymentMode] = useState("bank");
  const weekly = type === "weekly";
  const term = weekly ? "weeks" : "days";
  const each = weekly ? "Weekly collection" : "Daily collection";

  const preview = useMemo(() => {
    const given = parseMoney(amount);
    const count = Number(periods);
    const piece = parseMoney(installment);
    if (given == null || piece == null || !Number.isInteger(count) || count < 1) return "";
    const total = piece * count;
    const profit = Math.max(0, total - given);
    const purse = paymentMode === "cash" ? "Cash" : "Bank";
    return `${purse} reduces by ${formatINR(given)} now. Collect ${formatINR(piece)} each ${weekly ? "week" : "day"} for ${count} ${term}. Total collection ${formatINR(total)}. Profit ${formatINR(profit)}.`;
  }, [amount, installment, paymentMode, periods, term, weekly]);

  return (
    <form action={action} className="space-y-4 rounded-2xl border border-line bg-card p-4">
      <input type="hidden" name="kind" value={type} />
      <CustomerPicker
        id="customerName"
        name="customerName"
        label="Customer name"
        required
        names={names}
        defaultValue=""
      />
      <label className="block text-sm font-medium" htmlFor="amount">
        Amount given
        <input
          id="amount"
          name="amount"
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="10000"
          className={field}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium" htmlFor="periods">
          Total {term}
          <input
            id="periods"
            name="periods"
            required
            inputMode="numeric"
            value={periods}
            onChange={(event) => setPeriods(event.target.value)}
            className={field}
          />
        </label>
        <label className="block text-sm font-medium" htmlFor="installment">
          {each}
          <input
            id="installment"
            name="installment"
            required
            inputMode="decimal"
            value={installment}
            onChange={(event) => setInstallment(event.target.value)}
            className={field}
          />
        </label>
      </div>
      <label className="block text-sm font-medium" htmlFor="txnDate">
        Start date
        <input id="txnDate" name="txnDate" type="date" required defaultValue={today} className={field} />
      </label>
      <label className="block text-sm font-medium" htmlFor="paymentMode">
        Given through
        <select
          id="paymentMode"
          name="paymentMode"
          value={paymentMode}
          onChange={(event) => setPaymentMode(event.target.value)}
          className={field}
        >
          <option value="bank">Bank</option>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
        </select>
      </label>
      {preview ? <p className="rounded-2xl bg-white px-4 py-3 text-sm leading-6 text-ink/80">{preview}</p> : null}
      {state.error ? <p className="text-sm text-maroon">{state.error}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-gold px-4 py-3.5 text-base font-semibold text-ink disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save collection"}
      </button>
    </form>
  );
}
