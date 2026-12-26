"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { saveTransaction } from "@/app/actions";
import { CustomerPicker } from "@/components/CustomerPicker";
import {
  commissionFor,
  commissionFromReturn,
  commissionOnReceipt,
  daysCharged,
  dueAsOf,
  formatINR,
  parseMoney,
  parseRate,
  rateForReceipt,
  roundMoney,
  suggestedReturn,
} from "@/lib/format";
import type { CustomerDue, EntryInput, Kind } from "@/lib/types";

const kinds: { id: Kind; label: string; hint: string }[] = [
  {
    id: "give",
    label: "Give",
    hint: "Entry. Bank or UPI leaves the bank. Cash leaves the cash in hand. Commission is counted when the money comes back.",
  },
  {
    id: "receive",
    label: "Receive",
    hint: "Entry. Bank or UPI returns to the bank. Cash returns to the cash in hand, and the commission is added to profit.",
  },
  {
    id: "expense",
    label: "Expense",
    hint: "Reason and amount. The amount leaves the bank.",
  },
  {
    id: "adjustment",
    label: "Correction",
    hint: "Match the passbook when you know the difference. Not an expense and not profit.",
  },
  {
    id: "investment",
    label: "Investment",
    hint: "Capital brought in. It is not profit. Bank or cash increases, unless this money is already in the opening.",
  },
  {
    id: "income",
    label: "Chit",
    hint: "Chit amount. Bank or cash increases. Pending does not change the bank. This is not profit.",
  },
];

const field =
  "mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-base outline-none focus:ring-2 focus:ring-maroon/30";

function RequiredMark() {
  return (
    <span className="text-red-600" aria-hidden="true">
      {" "}
      *
    </span>
  );
}

export function EntryForm({
  initial,
  names,
  dues,
  bankBalance,
  cashInHand,
  fixedKind,
  receiveFromGiveId,
  cancelHref,
}: {
  initial: EntryInput;
  names: string[];
  dues: CustomerDue[];
  bankBalance: number;
  cashInHand: number;
  fixedKind?: Kind;
  receiveFromGiveId?: number;
  cancelHref?: string;
}) {
  const [state, action, pending] = useActionState(saveTransaction, {});
  const formRef = useRef<HTMLFormElement>(null);
  const [forceDuplicate, setForceDuplicate] = useState(false);
  const [kind, setKind] = useState<Kind>(fixedKind ?? initial.kind);
  const [customerName, setCustomerName] = useState(initial.customerName);
  const startingAmount = useMemo(() => {
    if (initial.kind !== "adjustment" || !initial.amount) return initial.amount;
    const value = parseMoney(initial.amount);
    return value != null ? String(Math.abs(value)) : initial.amount;
  }, [initial.amount, initial.kind]);
  const [amount, setAmount] = useState(startingAmount);
  const [adjustmentDirection, setAdjustmentDirection] = useState<"up" | "down">(() => {
    if (initial.kind !== "adjustment" || !initial.amount) return "up";
    const value = parseMoney(initial.amount);
    return value != null && value < 0 ? "down" : "up";
  });
  const [txnDate, setTxnDate] = useState(initial.txnDate);
  const [returnDate, setReturnDate] = useState(initial.returnDate);
  const [returnAmount, setReturnAmount] = useState(initial.returnAmount);
  const [rate, setRate] = useState(initial.commissionPerLakh || "300");
  const [paymentMode, setPaymentMode] = useState(initial.paymentMode);
  const [noProfit, setNoProfit] = useState(initial.noProfit);
  const [closed, setClosed] = useState(initial.closed);
  const returnTouched = useRef(Boolean(initial.returnAmount));
  const receiveAmountTouched = useRef(
    initial.kind === "receive" && (Boolean(initial.amount) || receiveFromGiveId != null),
  );
  const selected = kinds.find((item) => item.id === kind) ?? kinds[0];

  const preview = useMemo(() => {
    const rupees = parseMoney(amount);
    if (rupees == null) return "";
    if (kind === "expense") return `Bank reduces by ${formatINR(rupees)}.`;
    if (kind === "adjustment") {
      const signed = adjustmentDirection === "down" ? -rupees : rupees;
      return signed >= 0
        ? `Bank increases by ${formatINR(rupees)}.`
        : `Bank reduces by ${formatINR(rupees)}.`;
    }
    if (kind === "investment" || kind === "income") {
      if (paymentMode === "opening" || paymentMode === "pending") {
        return kind === "income"
          ? "Marked pending. Bank and cash stay the same until this chit is received."
          : "Added to investment. Bank and cash stay the same, because this money is already in the opening.";
      }
      const purse = paymentMode === "cash" ? "Cash" : "Bank";
      const book = kind === "income" ? "chit" : "investment";
      return `${purse} increases by ${formatINR(rupees)}. Added to ${book}, not profit.`;
    }
    const purse = paymentMode === "cash" ? "Cash" : "Bank";
    const bankLine =
      kind === "give"
        ? `${purse} reduces by ${formatINR(rupees)}.`
        : `${purse} increases by ${formatINR(rupees)}.`;
    if (kind === "give") {
      const returned = parseMoney(returnAmount);
      if (returned != null) {
        const commission = commissionFromReturn(rupees, returned);
        if (commission > 0) return `${bankLine} Commission ${formatINR(commission)}.`;
        if (commission < 0) return `${bankLine} Return amount is less than the amount given.`;
        return bankLine;
      }
    }
    if (kind === "receive") {
      if (noProfit) return `${bankLine} No profit. Any unpaid commission on this receipt is cleared.`;
      const due = dueFor(customerName);
      const commission = commissionOnReceipt(rupees, due?.principal ?? 0);
      return `${bankLine} Profit increases by ${formatINR(commission)}.`;
    }
    if (rate.trim() === "") return bankLine;
    const perLakh = parseRate(rate);
    if (perLakh == null) return bankLine;
    const commission = commissionFor(rupees, perLakh);
    return `${bankLine} Commission ${formatINR(commission)} is saved for when this money comes back.`;
  }, [adjustmentDirection, amount, customerName, dues, kind, noProfit, paymentMode, rate, returnAmount]);

  useEffect(() => {
    if (forceDuplicate) formRef.current?.requestSubmit();
  }, [forceDuplicate]);

  function dueFor(name: string) {
    const key = name.trim().toLowerCase();
    const due = dues.find((item) => item.name.toLowerCase() === key) ?? null;
    if (!due || receiveFromGiveId == null) return due;
    const loan = due.loans.find((item) => item.id === receiveFromGiveId);
    if (!loan) return due;
    return {
      name: due.name,
      principal: loan.principal,
      expected: loan.outstanding,
      loans: [loan],
    };
  }

  function dueNow(name: string, asOf: string) {
    const due = dueFor(name);
    if (!due) return 0;
    return roundMoney(due.loans.reduce((sum, loan) => sum + dueAsOf(loan, asOf), 0));
  }

  function applyReceipt(
    name: string,
    collectedRaw: string,
    manual: boolean,
    receiveDate = txnDate,
  ) {
    const due = dueFor(name);
    if (!due || due.principal <= 0) {
      if (!manual) {
        setAmount("");
        setRate("300");
      }
      return;
    }
    const expected = dueNow(name, receiveDate);
    const collected = manual ? parseMoney(collectedRaw) : expected > 0 ? expected : null;
    if (!manual && expected > 0) setAmount(String(expected));
    if (collected == null) return;
    setRate(String(rateForReceipt(collected, due.principal)));
  }

  function editCommission(next: string) {
    setRate(next);
    if (kind !== "receive") return;
    const due = dueFor(customerName);
    const perLakh = parseRate(next);
    if (!due || due.principal <= 0 || perLakh == null) return;
    setAmount(String(roundMoney(due.principal + commissionFor(due.principal, perLakh))));
  }

  useEffect(() => {
    if (kind !== "give" || returnTouched.current) return;
    const rupees = parseMoney(amount);
    const perLakh = parseRate(rate);
    if (rupees == null || perLakh == null || !txnDate || !returnDate) {
      setReturnAmount("");
      return;
    }
    const suggested = suggestedReturn(rupees, perLakh, txnDate, returnDate);
    setReturnAmount(suggested == null ? "" : String(suggested));
  }, [amount, kind, rate, returnDate, txnDate]);

  function editSource(update: () => void) {
    returnTouched.current = false;
    update();
  }

  const chargedDays =
    kind === "give" ? daysCharged(txnDate, returnDate) : null;

  const commissionField = (
    <label className="block text-sm font-medium" htmlFor="commissionPerLakh">
      Commission per lakh
      <input
        id="commissionPerLakh"
        name="commissionPerLakh"
        type="text"
        inputMode="decimal"
        value={rate}
        onChange={(event) => {
          const next = event.target.value;
          if (kind === "receive") {
            editCommission(next);
            return;
          }
          editSource(() => setRate(next));
        }}
        className={field}
      />
    </label>
  );

  const rupees = parseMoney(amount);
  const available = kind === "give" && paymentMode === "cash" ? cashInHand : bankBalance;
  const overdrawn =
    (kind === "give" || kind === "expense") && rupees != null && rupees > available;

  return (
    <form ref={formRef} action={action} className="space-y-5">
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      {forceDuplicate ? <input type="hidden" name="confirmDuplicate" value="1" /> : null}
      <input type="hidden" name="kind" value={kind} />

      {fixedKind ? (
        <p className="text-sm leading-6 text-ink/65">{selected.hint}</p>
      ) : (
      <div>
        <p className="text-sm font-medium" id="kind-label">
          Type
          <RequiredMark />
        </p>
        <div
          role="radiogroup"
          aria-labelledby="kind-label"
          className="mt-2 flex w-full max-w-full flex-nowrap gap-1"
        >
          {kinds.filter((item) => item.id !== "investment" && item.id !== "income").map((item) => {
            const on = kind === item.id;
            const label =
              item.id === "adjustment" ? "Correct" : item.id === "receive" ? "Receive" : item.label;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={item.id === "adjustment" ? "Bank correction" : item.label}
                onClick={() => {
                  setKind(item.id);
                  if (item.id !== "investment") {
                    setPaymentMode((mode) => (mode === "opening" ? "bank" : mode));
                  }
                  if (item.id === "receive") {
                    receiveAmountTouched.current = false;
                    applyReceipt(customerName, amount, false, txnDate);
                  }
                }}
                className={`min-w-0 flex-1 basis-0 rounded-lg border py-2.5 text-[10px] font-semibold leading-none sm:text-[11px] ${
                  on
                    ? "border-gold bg-gold text-ink"
                    : "border-line bg-card text-ink"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-sm leading-6 text-ink/65">{selected.hint}</p>
      </div>
      )}

      {kind === "expense" || kind === "adjustment" ? (
        <>
          <label className="block text-sm font-medium" htmlFor="reason">
            Reason
            <RequiredMark />
            <input
              id="reason"
              name="reason"
              required
              defaultValue={initial.reason}
              placeholder={
                kind === "adjustment" ? "Passbook rounding, bank charges" : "Tea, fuel, office rent"
              }
              className={field}
            />
          </label>
          {kind === "adjustment" ? (
            <label className="block text-sm font-medium" htmlFor="adjustmentDirection">
              Bank balance
              <select
                id="adjustmentDirection"
                name="adjustmentDirection"
                value={adjustmentDirection}
                onChange={(event) =>
                  setAdjustmentDirection(event.target.value === "down" ? "down" : "up")
                }
                className={field}
              >
                <option value="up">Increase bank</option>
                <option value="down">Decrease bank</option>
              </select>
            </label>
          ) : null}
        </>
      ) : (
        <>
          {receiveFromGiveId != null ? (
            <>
              <input type="hidden" name="customerName" value={customerName} />
              <label className="block text-sm font-medium" htmlFor="customerName-readonly">
                Customer name
                <input
                  id="customerName-readonly"
                  readOnly
                  value={customerName}
                  className={`${field} bg-ink/5`}
                />
              </label>
            </>
          ) : (
            <CustomerPicker
              id="customerName"
              name="customerName"
              label={kind === "investment" ? "Investor name" : kind === "income" ? "Received from" : "Customer name"}
              required
              names={names}
              defaultValue={initial.customerName}
              onValueChange={(value) => {
                setCustomerName(value);
                if (kind !== "receive") return;
                receiveAmountTouched.current = false;
                applyReceipt(value, amount, false, txnDate);
              }}
            />
          )}
        </>
      )}

      <label className="block text-sm font-medium" htmlFor="amount">
        Amount
        <RequiredMark />
        <input
          id="amount"
          name="amount"
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            const next = event.target.value;
            if (kind === "receive") {
              receiveAmountTouched.current = true;
              setAmount(next);
              applyReceipt(customerName, next, true);
              return;
            }
            editSource(() => setAmount(next));
          }}
          className={field}
        />
      </label>
      {kind === "receive" && dueFor(customerName) ? (
        <p className="-mt-3 text-xs leading-5 text-ink/55">
          Pending {formatINR(dueNow(customerName, txnDate))} as of this date. You can change the amount.
        </p>
      ) : null}

      <label className="block text-sm font-medium" htmlFor="txnDate">
        Date
        <RequiredMark />
        <input
          id="txnDate"
          name="txnDate"
          type="date"
          required
          value={txnDate}
          onChange={(event) => {
            const next = event.target.value;
            if (kind === "receive") {
              receiveAmountTouched.current = false;
              setTxnDate(next);
              applyReceipt(customerName, amount, false, next);
              return;
            }
            editSource(() => setTxnDate(next));
          }}
          className={field}
        />
      </label>

      {kind === "give" ? (
        <>
          <label className="block text-sm font-medium" htmlFor="returnDate">
            Return date
            <input
              id="returnDate"
              name="returnDate"
              type="date"
              value={returnDate}
              onChange={(event) => editSource(() => setReturnDate(event.target.value))}
              className={field}
            />
          </label>
          {commissionField}
          <label className="block text-sm font-medium" htmlFor="returnAmount">
            Return amount
            <input
              id="returnAmount"
              name="returnAmount"
              inputMode="decimal"
              value={returnAmount}
              onChange={(event) => {
                returnTouched.current = true;
                setReturnAmount(event.target.value);
              }}
              className={field}
            />
          </label>
          {chargedDays != null && returnAmount ? (
            <p className="-mt-3 text-xs leading-5 text-ink/55">
              {chargedDays} day{chargedDays === 1 ? "" : "s"} at this commission. You can change the return amount.
            </p>
          ) : null}
          <label className="flex items-start gap-3 rounded-xl border border-line bg-white px-3 py-3 text-sm font-medium">
            <input
              type="checkbox"
              name="closed"
              value="1"
              checked={closed}
              onChange={(event) => setClosed(event.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span>
              Closed
              <span className="mt-1 block font-normal leading-5 text-ink/60">
                This give is finished. It will not show as pending.
              </span>
            </span>
          </label>
        </>
      ) : null}

      {kind !== "expense" ? (
        <>
          {kind === "receive" ? commissionField : null}
          {kind === "receive" ? (
            <label className="flex items-start gap-3 rounded-xl border border-line bg-white px-3 py-3 text-sm font-medium">
              <input
                type="checkbox"
                name="noProfit"
                value="1"
                checked={noProfit}
                onChange={(event) => setNoProfit(event.target.checked)}
                className="mt-1 h-4 w-4"
              />
              <span>
                No profit
                <span className="mt-1 block font-normal leading-5 text-ink/60">
                  Commission is not collected. This receipt is not added to profit, and the unpaid commission is cleared.
                </span>
              </span>
            </label>
          ) : null}
          <label className="block text-sm font-medium" htmlFor="paymentMode">
            {kind === "give" ? "Given through" : kind === "investment" ? "Invested through" : kind === "income" ? "Chit through" : "Received through"}
            <select
              id="paymentMode"
              name="paymentMode"
              value={paymentMode}
              onChange={(event) => {
                const value = event.target.value;
                setPaymentMode(
                  value === "cash" ||
                  value === "upi" ||
                  (kind === "investment" && value === "opening") ||
                  (kind === "income" && value === "pending")
                    ? value
                    : "bank",
                );
              }}
              className={field}
            >
              <option value="bank">Bank</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              {kind === "investment" ? (
                <option value="opening">Already in opening</option>
              ) : null}
              {kind === "income" ? <option value="pending">Pending</option> : null}
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="notes">
            Notes
            <textarea
              id="notes"
              name="notes"
              rows={2}
              defaultValue={initial.notes}
              className={field}
            />
          </label>
        </>
      ) : null}

      {preview ? (
        <p className="rounded-2xl bg-white px-4 py-3 text-sm leading-6 text-ink/80">{preview}</p>
      ) : null}
      {overdrawn ? (
        <p className="text-sm text-clay" role="status">
          This is more than the current {kind === "give" && paymentMode === "cash" ? "cash in hand" : "bank balance"} of {formatINR(available)}. You can still save it.
        </p>
      ) : null}
      {state.error ? (
        <p className="text-sm text-maroon" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.duplicateWarning ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p>{state.duplicateWarning}</p>
          <button
            type="button"
            className="mt-3 rounded-lg bg-amber-900 px-3 py-2 text-sm font-semibold text-white"
            onClick={() => setForceDuplicate(true)}
          >
            Save anyway
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 scroll-mb-28">
        {initial.id || cancelHref ? (
          <Link
            href={
              cancelHref ??
              (initial.kind === "investment"
                ? "/app/investment"
                : initial.kind === "income"
                  ? "/app/income"
                  : "/app/ledger")
            }
            className="rounded-xl border border-line bg-white px-4 py-3.5 text-center text-base font-semibold text-ink"
          >
            Cancel
          </Link>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className={`rounded-xl bg-gold px-4 py-3.5 text-base font-semibold text-ink disabled:opacity-60 ${
            initial.id || cancelHref ? "" : "col-span-2"
          }`}
        >
          {pending
            ? "Saving…"
            : initial.id
              ? "Update record"
              : receiveFromGiveId
                ? "Save receipt"
                : "Save record"}
        </button>
      </div>
    </form>
  );
}
