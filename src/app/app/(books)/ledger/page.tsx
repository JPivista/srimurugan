import Link from "next/link";
import { DbConnect } from "@/components/DbConnect";
import { EntryList } from "@/components/EntryList";
import { loadOrFail } from "@/lib/db";
import { giveStanding, listEntries, matchesGiveStatus } from "@/lib/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; status?: string; from?: string; to?: string }>;
}) {
  const filters = await searchParams;
  const result = await loadOrFail(() => Promise.all([listEntries(filters), giveStanding()]));
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [listed, standing] = result.data;
  const pendingAmounts = standing.pendingAmounts;
  const pendingIds = Object.keys(pendingAmounts).map(Number);
  const paired = new Set(standing.pairedReceiveIds);
  const entries = listed.filter((entry) => {
    if (!matchesGiveStatus(entry, filters.status, pendingAmounts)) return false;
    if (filters.kind === "receive") return true;
    return !(entry.kind === "receive" && paired.has(entry.id));
  });
  return (
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-3xl">Ledger</h1>
          <Link href="/app/records" className="text-sm font-semibold text-maroon">
            Records
          </Link>
        </div>
        <form className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" action="/app/ledger">
          <select
            name="kind"
            defaultValue={filters.kind || ""}
            aria-label="Type"
            className="rounded-xl border border-line bg-card px-3 py-3 text-sm"
          >
            <option value="">All types</option>
            <option value="give">Give</option>
            <option value="receive">Receive</option>
            <option value="expense">Expense</option>
          </select>
          <select
            name="status"
            defaultValue={filters.status || ""}
            aria-label="Given status"
            className="rounded-xl border border-line bg-card px-3 py-3 text-sm"
          >
            <option value="">Given, pending, or received</option>
            <option value="given">Given</option>
            <option value="pending">Pending</option>
            <option value="received">Received</option>
          </select>
          <input
            name="from"
            type="date"
            defaultValue={filters.from || ""}
            aria-label="From date"
            className="rounded-xl border border-line bg-card px-3 py-3 text-sm"
          />
          <input
            name="to"
            type="date"
            defaultValue={filters.to || ""}
            aria-label="To date"
            className="rounded-xl border border-line bg-card px-3 py-3 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl bg-gold px-4 py-3 text-sm font-semibold text-ink sm:col-span-2"
          >
            Apply filter
          </button>
        </form>
        <div className="mt-5">
          <EntryList
            entries={entries}
            empty="Nothing matches this filter."
            pendingIds={pendingIds}
            pendingAmounts={pendingAmounts}
            received={standing.received}
          />
        </div>
      </div>
  );
}
