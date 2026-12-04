import Link from "next/link";
import { loadOrFail } from "@/lib/db";
import { formatDate, formatINR } from "@/lib/format";
import { collectionReminders } from "@/lib/ledger";

function when(daysPast: number, dueDate: string) {
  if (daysPast <= 0) return `due today, ${formatDate(dueDate)}`;
  if (daysPast === 1) return `due yesterday, ${formatDate(dueDate)}`;
  return `due ${daysPast} days ago, ${formatDate(dueDate)}`;
}

export async function CollectionReminders() {
  const result = await loadOrFail(() => collectionReminders());
  const items = result.data ?? [];
  if (items.length === 0) return null;

  return (
    <section className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3">
      <p className="text-sm font-semibold text-amber-950">Collection to collect</p>
      <ul className="mt-2 space-y-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={`/app/collect?type=${item.kind}`}
              className="block rounded-xl bg-white px-3 py-2 text-sm text-ink"
            >
              <span className="font-medium">{item.name}</span>
              {` · ${formatINR(item.amount)} · ${when(item.daysPast, item.dueDate)}`}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
