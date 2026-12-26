"use client";

import { useMemo, useState } from "react";
import { formatDate, formatINR } from "@/lib/format";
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

type SortKey = "name" | "pending";
type SortDir = "asc" | "desc";

function entryName(entry: Entry) {
  if (entry.kind === "expense" || entry.kind === "adjustment") {
    return entry.reason || (entry.kind === "adjustment" ? "Bank correction" : "Expense");
  }
  return entry.customerName || "";
}

function pendingOf(entry: Entry, pendingAmounts: Record<number, number>) {
  return entry.kind === "give" ? pendingAmounts[entry.id] || 0 : 0;
}

export function RecordsTable({
  entries,
  pendingAmounts = {},
}: {
  entries: Entry[];
  pendingAmounts?: Record<number, number>;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);

  function toggle(key: SortKey) {
    setSort((current) => {
      const first: SortDir = key === "pending" ? "desc" : "asc";
      const second: SortDir = first === "asc" ? "desc" : "asc";
      if (current?.key !== key) return { key, dir: first };
      if (current.dir === first) return { key, dir: second };
      return null;
    });
  }

  const rows = useMemo(() => {
    if (!sort) return entries;
    const copy = [...entries];
    copy.sort((a, b) => {
      const cmp =
        sort.key === "name"
          ? entryName(a).localeCompare(entryName(b), "en", { sensitivity: "base" })
          : pendingOf(a, pendingAmounts) - pendingOf(b, pendingAmounts);
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [entries, pendingAmounts, sort]);

  function mark(key: SortKey) {
    if (sort?.key !== key) return "";
    return sort.dir === "asc" ? " ↑" : " ↓";
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-card">
      <table className="w-full min-w-[60rem] table-fixed border-collapse text-left text-sm">
        <thead className="border-b border-line bg-paper text-[10px] uppercase tracking-wide text-ink/55">
          <tr>
            <th className="w-24 px-2 py-2 font-semibold">Date</th>
            <th className="w-32 px-2 py-2 font-semibold">
              <button type="button" onClick={() => toggle("name")} className="font-semibold">
                Name{mark("name")}
              </button>
            </th>
            <th className="w-20 px-2 py-2 font-semibold">Type</th>
            <th className="w-24 px-2 py-2 font-semibold">Amount</th>
            <th className="w-24 px-2 py-2 font-semibold">Commission</th>
            <th className="w-24 px-2 py-2 font-semibold">Return</th>
            <th className="w-24 px-2 py-2 font-semibold">Return date</th>
            <th className="w-24 px-2 py-2 font-semibold">
              <button type="button" onClick={() => toggle("pending")} className="font-semibold">
                Pending{mark("pending")}
              </button>
            </th>
            <th className="w-20 px-2 py-2 font-semibold">Profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((entry) => {
            const name = entryName(entry);
            const pending = pendingOf(entry, pendingAmounts);
            return (
              <tr key={entry.id} className="border-b border-line/80 last:border-0">
                <td className="whitespace-nowrap px-2 py-2.5">{formatDate(entry.txnDate)}</td>
                <td className="px-2 py-2.5">
                  <span
                    className="block truncate font-medium"
                    onMouseEnter={(event) => {
                      if (name.length <= 18) return;
                      const box = event.currentTarget.getBoundingClientRect();
                      setTip({ text: name, x: box.left, y: box.bottom + 4 });
                    }}
                    onMouseLeave={() => setTip(null)}
                  >
                    {name}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${kindClass[entry.kind]}`}
                  >
                    {kindLabel[entry.kind]}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5 font-medium">{formatINR(entry.amount)}</td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {entry.kind !== "expense" && entry.commissionAmount > 0
                    ? formatINR(entry.commissionAmount)
                    : ""}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {entry.returnAmount != null ? formatINR(entry.returnAmount) : ""}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {entry.returnDate ? formatDate(entry.returnDate) : ""}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5 font-semibold text-amber-900">
                  {entry.kind === "give" && entry.closed ? "Closed" : pending > 0 ? formatINR(pending) : ""}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {entry.kind === "receive" && entry.commissionAmount > 0
                    ? formatINR(entry.commissionAmount)
                    : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tip ? (
        <span
          className="pointer-events-none fixed z-50 max-w-xs whitespace-normal rounded-lg bg-ink px-2 py-1 text-xs font-normal text-white shadow"
          style={{ left: tip.x, top: tip.y }}
        >
          {tip.text}
        </span>
      ) : null}
    </div>
  );
}
