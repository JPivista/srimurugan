import Link from "next/link";
import { CollectPayment } from "@/components/CollectPayment";
import { CollectionForm } from "@/components/CollectionForm";
import { DbConnect } from "@/components/DbConnect";
import { DeleteEntry } from "@/components/DeleteEntry";
import { loadOrFail } from "@/lib/db";
import { formatDate, formatINR, todayISO } from "@/lib/format";
import { collectionSchemes, customerNames } from "@/lib/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CollectPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const type = (await searchParams).type === "daily" ? "daily" : "weekly";
  const result = await loadOrFail(() => Promise.all([customerNames(), collectionSchemes(type)]));
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [names, schemes] = result.data;
  const today = todayISO();
  const open = schemes.filter((item) => item.left > 0 && !item.scheme.closed);
  const closed = schemes.filter((item) => item.left === 0 || item.scheme.closed);
  const term = type === "weekly" ? "week" : "day";

  return (
    <div>
      <h1 className="font-display text-3xl">Collection</h1>
      <p className="mt-1 text-sm leading-6 text-ink/60">
        Give an amount through bank or cash, then collect a fixed sum each {term} until it closes.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href="/app/collect?type=weekly"
          className={`rounded-xl px-3 py-3 text-center text-sm font-semibold ${
            type === "weekly" ? "bg-gold text-ink" : "border border-line bg-card"
          }`}
        >
          Weekly
        </Link>
        <Link
          href="/app/collect?type=daily"
          className={`rounded-xl px-3 py-3 text-center text-sm font-semibold ${
            type === "daily" ? "bg-gold text-ink" : "border border-line bg-card"
          }`}
        >
          Daily
        </Link>
      </div>
      <div className="mt-4">
        <CollectionForm type={type} names={names} today={today} />
      </div>
      <div className="mt-6 space-y-3">
        {open.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line bg-card px-4 py-8 text-center text-sm text-ink/60">
            No open {type} collections.
          </p>
        ) : (
          open.map((item) => (
            <article key={item.scheme.id} className="rounded-2xl border border-line bg-card p-4">
              <p className="text-xs text-ink/50">{formatDate(item.scheme.txnDate)}</p>
              <p className="mt-1 font-medium">{item.scheme.customerName}</p>
              <p className="mt-2 font-display text-2xl">{formatINR(item.scheme.amount)}</p>
              <p className="mt-1 text-sm text-ink/70">
                {formatINR(item.scheme.installment ?? 0)} each {term} · {item.count} of {item.scheme.periods}{" "}
                collected
              </p>
              <p className="mt-1 text-sm text-ink/70">
                Collected {formatINR(item.total)} of {formatINR(item.target)}. Profit so far{" "}
                {formatINR(item.profit)} of {formatINR(item.expectedProfit)}.
              </p>
              <p className="mt-1 text-sm text-ink/55">
                {`Given through ${item.scheme.paymentMode === "cash" ? "cash" : item.scheme.paymentMode === "upi" ? "UPI" : "bank"}.`}
              </p>
              {item.nextDue <= today ? (
                <CollectPayment
                  schemeId={item.scheme.id}
                  type={type}
                  amount={item.scheme.installment ?? 0}
                  today={today}
                  mode={item.scheme.paymentMode ?? "bank"}
                >
                  <DeleteEntry
                    id={item.scheme.id}
                    className="h-full rounded-xl bg-red-700 px-4 py-3 text-sm font-semibold text-white"
                  />
                </CollectPayment>
              ) : (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-ink/70">Next collection on {formatDate(item.nextDue)}.</p>
                  <DeleteEntry
                    id={item.scheme.id}
                    className="rounded-xl bg-red-700 px-4 py-3 text-sm font-semibold text-white"
                  />
                </div>
              )}
            </article>
          ))
        )}
      </div>
      {closed.length > 0 ? (
        <div className="mt-6">
          <h2 className="font-display text-xl">Closed</h2>
          <div className="mt-3 space-y-3">
            {closed.map((item) => (
              <article key={item.scheme.id} className="rounded-2xl border border-line bg-card p-4">
                <p className="text-xs text-ink/50">{formatDate(item.scheme.txnDate)}</p>
                <p className="mt-1 font-medium">{item.scheme.customerName}</p>
                <p className="mt-2 text-sm text-ink/70">
                  Given {formatINR(item.scheme.amount)}. Collected {formatINR(item.total)}. Profit{" "}
                  {formatINR(item.profit)}.
                </p>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
