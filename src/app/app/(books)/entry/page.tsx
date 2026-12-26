import { redirect } from "next/navigation";
import { DbConnect } from "@/components/DbConnect";
import { EntryForm } from "@/components/EntryForm";
import { loadOrFail } from "@/lib/db";
import {
  blankEntry,
  customerDues,
  customerNames,
  getDashboard,
  getEntry,
  giveStanding,
  receiveDraftFromGive,
} from "@/lib/ledger";
import { formatINR } from "@/lib/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function EntryPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; receiveFrom?: string; kind?: string }>;
}) {
  const { id: idRaw, receiveFrom: receiveFromRaw, kind: kindRaw } = await searchParams;
  const id = idRaw ? Number(idRaw) : undefined;
  const receiveFrom = receiveFromRaw ? Number(receiveFromRaw) : undefined;

  const result = await loadOrFail(() =>
    Promise.all([
      customerNames(),
      getDashboard(),
      id && Number.isInteger(id) ? getEntry(id) : Promise.resolve(null),
      receiveFrom && Number.isInteger(receiveFrom) ? getEntry(receiveFrom) : Promise.resolve(null),
      giveStanding(),
      customerDues(),
    ]),
  );
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [names, book, existing, sourceGive, standing, dues] = result.data;
  if (existing?.kind === "investment") redirect(`/app/investment?id=${existing.id}`);
  if (existing?.kind === "income") redirect(`/app/income?id=${existing.id}`);

  let receiveFromGiveId: number | undefined;
  let fixedKind: "receive" | "adjustment" | undefined;
  let initial = blankEntry(existing ?? undefined);
  let heading = existing ? "Edit record" : "New record";
  let intro = existing
    ? "Update this line. Balances recalculate from the full ledger."
    : "Give, receive, or record an expense.";

  if (!existing && kindRaw === "adjustment") {
    initial = blankEntry({ kind: "adjustment" });
    fixedKind = "adjustment";
    heading = "Bank correction";
    intro =
      "Small passbook differences only. This changes the bank balance, not expenses or profit.";
  }

  if (receiveFrom && Number.isInteger(receiveFrom)) {
    const pending = standing.pendingAmounts[receiveFrom];
    if (sourceGive?.kind === "give" && pending != null && pending > 0) {
      receiveFromGiveId = receiveFrom;
      initial = receiveDraftFromGive(sourceGive, pending);
      heading = "Receive payment";
      intro = `${sourceGive.customerName ?? "Customer"} · pending ${formatINR(pending)}. Amount and commission are filled from the give. You can change them before saving.`;
    }
  }

  return (
      <div>
        <h1 className="font-display text-3xl">{heading}</h1>
        <p className="mt-1 mb-5 text-sm text-ink/60">{intro}</p>
        {id && !existing ? (
          <p className="mb-4 text-sm text-maroon">That record was not found. You can add a new one.</p>
        ) : null}
        {receiveFrom && !receiveFromGiveId ? (
          <p className="mb-4 text-sm text-maroon">
            That give is not pending anymore. Open it from the ledger to edit, or pick another customer to receive.
          </p>
        ) : null}
        <EntryForm
          initial={initial}
          names={names}
          dues={dues}
          bankBalance={book.bankBalance}
          cashInHand={book.cashInHand}
          fixedKind={fixedKind ?? (receiveFromGiveId ? "receive" : undefined)}
          receiveFromGiveId={receiveFromGiveId}
          cancelHref={receiveFromGiveId ? "/app/ledger" : undefined}
        />
      </div>
  );
}
