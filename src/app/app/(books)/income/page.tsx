import { redirect } from "next/navigation";
import { DbConnect } from "@/components/DbConnect";
import { EntryForm } from "@/components/EntryForm";
import { EntryList } from "@/components/EntryList";
import { loadOrFail } from "@/lib/db";
import { formatINR } from "@/lib/format";
import { blankEntry, customerNames, getDashboard, getEntry, listEntries } from "@/lib/ledger";
import type { Entry } from "@/lib/types";

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function monthGroups(entries: Entry[]) {
  const groups: { key: string; title: string; total: number; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const key = entry.txnDate.slice(0, 7);
    const [year, month] = key.split("-");
    const title = `${monthNames[Number(month) - 1] || month} ${year}`;
    const last = groups[groups.length - 1];
    if (!last || last.key !== key) {
      groups.push({ key, title, total: entry.amount, entries: [entry] });
    } else {
      last.total += entry.amount;
      last.entries.push(entry);
    }
  }
  return groups;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function IncomePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id: idRaw } = await searchParams;
  const id = idRaw ? Number(idRaw) : undefined;
  const result = await loadOrFail(() =>
    Promise.all([
      customerNames(),
      getDashboard(),
      listEntries({ kind: "income" }),
      id && Number.isInteger(id) ? getEntry(id) : Promise.resolve(null),
    ]),
  );
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [names, book, incomes, existing] = result.data;
  if (id && existing && existing.kind !== "income") redirect(`/app/entry?id=${existing.id}`);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl">{existing ? "Edit chit" : "Chit"}</h1>
        <p className="mt-1 text-sm text-ink/60">
          Chit amounts, grouped by month. Received amounts are added to the bank. This is not profit.
        </p>
      </div>

      <section className="rounded-3xl border border-line bg-card px-4 py-5 shadow-sm sm:px-5 sm:py-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/50">
          Chit in the bank
        </p>
        <p className="mt-2 font-display text-[1.85rem] leading-none sm:text-5xl">
          {formatINR(book.incomeBank)}
        </p>
        <p className="mt-3 text-sm text-ink/70">
          All chit {formatINR(book.income)}. Bank balance {formatINR(book.bankBalance)}.
        </p>
      </section>

      {id && !existing ? (
        <p className="text-sm text-maroon">That chit entry was not found. You can add a new one.</p>
      ) : null}

      <EntryForm
        fixedKind="income"
        initial={blankEntry(existing ? existing : { kind: "income", notes: "November month chit amount" })}
        names={names}
        dues={[]}
        bankBalance={book.bankBalance}
        cashInHand={book.cashInHand}
      />

      <section className="space-y-6">
        <h2 className="font-display text-xl">Month wise</h2>
        {incomes.length === 0 ? <EntryList entries={[]} empty="No chit amounts yet." /> : null}
        {monthGroups(incomes).map((group) => (
          <div key={group.key}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h3 className="font-display text-lg">{group.title}</h3>
              <p className="text-sm font-semibold text-ink/70">{formatINR(group.total)}</p>
            </div>
            <EntryList entries={group.entries} empty="No chit amounts yet." />
          </div>
        ))}
      </section>
    </div>
  );
}
