import Link from "next/link";
import { DeleteEntry } from "./DeleteEntry";
import { formatDate, formatINR } from "@/lib/format";
import type { GiveReceipt } from "@/lib/ledger";
import type { Entry } from "@/lib/types";

const kindLabel = {
  give: "Given",
  receive: "Received",
  expense: "Expense",
  adjustment: "Correction",
  investment: "Investment",
  income: "Chit",
  weekly: "Weekly",
  daily: "Daily",
  collection: "Collection",
} as const;

const kindClass = {
  give: "bg-maroon/25 text-maroon",
  receive: "bg-emerald-600 text-white",
  expense: "bg-red-800 text-white",
  adjustment: "bg-violet-800 text-white",
  investment: "bg-sky-800 text-white",
  income: "bg-teal-700 text-white",
  weekly: "bg-gold text-ink",
  daily: "bg-maroon text-white",
  collection: "bg-gold/40 text-ink",
} as const;

const modeLabel = {
  cash: "Cash",
  bank: "Bank",
  upi: "UPI",
  opening: "Already in opening",
  pending: "Pending",
} as const;

export function EntryList({
  entries,
  empty,
  pendingIds = [],
  pendingAmounts = {},
  received = {},
}: {
  entries: Entry[];
  empty: string;
  pendingIds?: number[];
  pendingAmounts?: Record<number, number>;
  received?: Record<number, GiveReceipt[]>;
}) {
  const pending = new Set(pendingIds);
  if (entries.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line bg-card px-4 py-8 text-center text-sm text-ink/60">
        {empty}
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {entries.map((entry) => {
        const title =
          entry.kind === "expense" || entry.kind === "adjustment"
            ? entry.reason || (entry.kind === "adjustment" ? "Bank correction" : "Expense")
            : entry.customerName;
        const meta = [
          entry.accountNumber ? `A/c ${entry.accountNumber}` : "",
          entry.mobile || "",
          entry.paymentMode === "opening"
            ? "Already in opening"
            : entry.paymentMode === "pending"
              ? "Pending"
              : entry.paymentMode
                ? `${entry.kind === "give" ? "Given through" : entry.kind === "investment" ? "Invested through" : entry.kind === "income" ? "Chit through" : "Received through"} ${modeLabel[entry.paymentMode]}`
                : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={entry.id} className="rounded-2xl border border-line bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-ink/50">{formatDate(entry.txnDate)}</p>
                <p className="mt-1 truncate font-medium">{title}</p>
                {entry.kind === "receive" && entry.receivedFrom ? (
                  <p className="mt-1 text-xs text-ink/70">Received from {entry.receivedFrom}</p>
                ) : null}
                {meta ? <p className="mt-1 text-xs text-ink/55">{meta}</p> : null}
              </div>
              <span className="flex shrink-0 items-center gap-1">
                {entry.kind === "give" && entry.closed ? (
                  <span className="rounded-full bg-slate-700 px-2 py-1 text-[11px] font-semibold text-white">
                    Closed
                  </span>
                ) : null}
                {entry.kind === "give" && !entry.closed && !pending.has(entry.id) ? (
                  <span className="rounded-full bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white">
                    Received
                  </span>
                ) : null}
                {entry.paymentMode === "pending" || (entry.kind === "give" && !entry.closed && pending.has(entry.id)) ? (
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
                    Pending
                  </span>
                ) : null}
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${kindClass[entry.kind]}`}>
                  {kindLabel[entry.kind]}
                </span>
              </span>
            </div>
            <p className="mt-3 font-display text-xl sm:text-2xl">
              {entry.kind === "adjustment"
                ? `${entry.amount >= 0 ? "+" : ""}${formatINR(entry.amount)} bank`
                : formatINR(entry.amount)}
            </p>
            {entry.kind === "receive" && entry.noProfit ? (
              <p className="mt-1 text-sm text-ink/70">No profit</p>
            ) : null}
            {entry.kind === "give" && (received[entry.id] ?? []).some((item) => item.noProfit) ? (
              <p className="mt-1 text-sm text-ink/70">No profit</p>
            ) : entry.kind !== "expense" && entry.commissionAmount > 0 ? (
              <p className="mt-1 text-sm text-ink/70">
                Commission{" "}
                {formatINR(
                  entry.kind === "give"
                    ? (received[entry.id] ?? []).reduce((sum, item) => sum + item.profit, 0) ||
                      entry.commissionAmount
                    : entry.commissionAmount,
                )}
                {entry.commissionPerLakh != null
                  ? ` · ₹${entry.commissionPerLakh} per lakh`
                  : ""}
                {entry.kind === "give"
                  ? pending.has(entry.id)
                    ? " · counted when received"
                    : " · in profit"
                  : " · in profit"}
              </p>
            ) : null}
            {entry.kind === "give" && (entry.returnDate || entry.returnAmount != null) ? (
              <p className="mt-1 text-sm text-ink/70">
                {entry.returnAmount != null ? `Return ${formatINR(entry.returnAmount)}` : "Return"}
                {entry.returnDate ? ` on ${formatDate(entry.returnDate)}` : ""}
              </p>
            ) : null}
            {entry.kind === "give"
              ? (received[entry.id] ?? []).map((item, index) => (
                  <p key={`${item.date}-${item.amount}-${index}`} className="mt-1 text-sm text-emerald-800">
                    Received {formatINR(item.amount)} on {formatDate(item.date)}
                  </p>
                ))
              : null}
            {entry.kind === "give" && pendingAmounts[entry.id] ? (
              <p className="mt-1 text-sm font-semibold text-amber-900">
                Pending {formatINR(pendingAmounts[entry.id])}
              </p>
            ) : null}
            {entry.notes ? <p className="mt-2 text-sm text-ink/70">{entry.notes}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {entry.kind === "give" && !entry.closed && pending.has(entry.id) ? (
                <Link
                  href={`/app/entry?receiveFrom=${entry.id}`}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white"
                >
                  Receive
                </Link>
              ) : null}
              <Link
                href={
                  entry.kind === "investment"
                    ? `/app/investment?id=${entry.id}`
                    : entry.kind === "income"
                      ? `/app/income?id=${entry.id}`
                      : `/app/entry?id=${entry.id}`
                }
                className="rounded-lg bg-gold px-3 py-1.5 text-sm font-semibold text-ink"
              >
                Edit
              </Link>
              <DeleteEntry id={entry.id} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
