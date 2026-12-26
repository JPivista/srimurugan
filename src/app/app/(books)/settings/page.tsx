import Link from "next/link";
import { BankReconcileForm } from "@/components/BankReconcileForm";
import { DbConnect } from "@/components/DbConnect";
import { SettingsForm } from "@/components/SettingsForm";
import { loadOrFail } from "@/lib/db";
import { formatDate, formatINR } from "@/lib/format";
import {
  appBankThroughDate,
  bankMovementsSince,
  getBankCheck,
  getDashboard,
} from "@/lib/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const result = await loadOrFail(() => Promise.all([getDashboard(), getBankCheck()]));
  if (!result.data) {
    return <DbConnect failure={result.failure ?? { message: "The books could not be opened." }} />;
  }
  const [book, bankCheck] = result.data;
  const appAtCheck = bankCheck ? await appBankThroughDate(bankCheck.asOfDate) : null;
  const sinceMoves = bankCheck ? await bankMovementsSince(bankCheck.asOfDate) : [];
  const checkGap =
    bankCheck && appAtCheck != null ? roundDiff(bankCheck.actualBalance - appAtCheck) : null;
  const todayGap = bankCheck ? roundDiff(book.bankBalance - bankCheck.actualBalance) : null;

  function roundDiff(value: number) {
    return Math.round(value * 100) / 100;
  }

  return (
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-3xl">Bank</h1>
          <div className="flex items-center gap-4">
            <Link href="/app/customers" className="text-sm font-semibold text-maroon">
              People
            </Link>
            <Link href="/app/investment" className="text-sm font-semibold text-maroon">
              Investment
            </Link>
          </div>
        </div>
        <p className="mt-2 text-sm leading-6 text-ink/70">
          Enter the money already in the bank, and the cash already in hand, before this ledger starts.
          A give, receive, or collection marked Cash changes cash in hand. Bank and UPI change the bank.
          Expenses reduce the bank. Commission stays in profit. Investment is capital, not profit.
          Chit amounts increase the bank and are not profit. Pending chit waits.
        </p>
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm">
          Bank {formatINR(book.bankBalance)} from opening {formatINR(book.openingBalance)}. Cash in hand{" "}
          {formatINR(book.cashInHand)} from opening {formatINR(book.openingCash)}.
        </p>
        <Link
          href="/app/entry?kind=adjustment"
          className="mt-3 inline-block text-sm font-semibold text-maroon"
        >
          Record bank correction
        </Link>
        <BankReconcileForm
          asOfDate={bankCheck?.asOfDate ?? ""}
          actualBalance={bankCheck?.actualBalance ?? 0}
        />
        {bankCheck && appAtCheck != null ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-line bg-white px-4 py-4 text-sm">
            <p>
              On <strong>{formatDate(bankCheck.asOfDate)}</strong> passbook{" "}
              <strong>{formatINR(bankCheck.actualBalance)}</strong> · app bank{" "}
              <strong>{formatINR(appAtCheck)}</strong>
              {checkGap != null ? (
                <>
                  {" "}
                  · difference{" "}
                  <strong className={checkGap === 0 ? "text-leaf" : "text-clay"}>
                    {formatINR(checkGap)}
                  </strong>
                </>
              ) : null}
            </p>
            <p className="text-ink/70">
              App bank now {formatINR(book.bankBalance)}
              {sinceMoves.length > 0 && todayGap != null
                ? ` · ${sinceMoves.length} bank movement${sinceMoves.length === 1 ? "" : "s"} since that date`
                : ""}
            </p>
            {sinceMoves.length > 0 ? (
              <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-line pt-3 text-xs text-ink/80">
                {sinceMoves.map((move) => (
                  <li key={move.id}>
                    {formatDate(move.txnDate)} · {move.label} ·{" "}
                    {move.delta >= 0 ? "+" : ""}
                    {formatINR(move.delta)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <SettingsForm openingBalance={book.openingBalance} openingCash={book.openingCash} />
      </div>
  );
}
