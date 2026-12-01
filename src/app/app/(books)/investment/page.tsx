import { redirect } from "next/navigation";
import { DbConnect } from "@/components/DbConnect";
import { EntryForm } from "@/components/EntryForm";
import { EntryList } from "@/components/EntryList";
import { loadOrFail } from "@/lib/db";
import { formatINR } from "@/lib/format";
import { blankEntry, customerNames, getDashboard, getEntry, listEntries } from "@/lib/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function InvestmentPage({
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
      listEntries({ kind: "investment" }),
      id && Number.isInteger(id) ? getEntry(id) : Promise.resolve(null),
    ]),
  );
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [names, book, investments, existing] = result.data;
  if (id && existing && existing.kind !== "investment") redirect(`/app/entry?id=${existing.id}`);

  const onHand = book.bankBalance + book.cashInHand;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl">{existing ? "Edit investment" : "Investment"}</h1>
        <p className="mt-1 text-sm text-ink/60">Capital brought in. This is not profit.</p>
      </div>

      <section className="rounded-3xl border border-line bg-card px-4 py-5 shadow-sm sm:px-5 sm:py-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/50">
          Total investment
        </p>
        <p className="mt-2 font-display text-[1.85rem] leading-none sm:text-5xl">
          {formatINR(book.invested)}
        </p>
        <p className="mt-3 text-sm text-ink/70">Bank + cash {formatINR(onHand)}</p>
      </section>

      {id && !existing ? (
        <p className="text-sm text-maroon">That investment was not found. You can add a new one.</p>
      ) : null}

      <EntryForm
        fixedKind="investment"
        initial={blankEntry(existing ? existing : { kind: "investment" })}
        names={names}
        dues={[]}
        bankBalance={book.bankBalance}
        cashInHand={book.cashInHand}
      />

      <section>
        <h2 className="mb-3 font-display text-xl">Investments</h2>
        <EntryList entries={investments} empty="No investments yet." />
      </section>
    </div>
  );
}
