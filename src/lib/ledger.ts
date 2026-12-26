import type { Filter } from "mongodb";
import { ensureSchema, getDb } from "./db";
import {
  commissionFor,
  commissionFromReturn,
  commissionOnReceipt,
  daysBetween,
  nextCollectionDate,
  dueAsOf,
  parseMoney,
  parseRate,
  rateForReceipt,
  roundMoney,
  todayISO,
} from "./format";
import type {
  CustomerDue,
  CustomerRollup,
  Dashboard,
  Entry,
  Kind,
  PaymentMode,
} from "./types";

type EntryDoc = {
  _id: number;
  kind: Kind;
  customerName: string | null;
  accountNumber: string | null;
  mobile: string | null;
  amount: number;
  commissionPerLakh: number | null;
  commissionAmount: number;
  paymentMode: PaymentMode | null;
  reason: string | null;
  notes: string | null;
  txnDate: string;
  returnDate: string | null;
  returnAmount: number | null;
  receivedFrom: string | null;
  noProfit?: boolean;
  closed?: boolean;
  periods?: number | null;
  installment?: number | null;
  schemeId?: number | null;
};

type Totals = {
  given: number;
  received: number;
  cashGiven: number;
  cashReceived: number;
  invested: number;
  investedBank: number;
  investedCash: number;
  income: number;
  incomeBank: number;
  incomeCash: number;
  expenses: number;
  profit: number;
  adjustmentBank: number;
};

const bankMode = { $ne: ["$paymentMode", "cash"] };
const cashMode = { $eq: ["$paymentMode", "cash"] };

function bankDelta(row: Pick<EntryDoc, "kind" | "amount" | "paymentMode">) {
  const mode = row.paymentMode;
  const amt = Number(row.amount);
  if (row.kind === "adjustment") return amt;
  if (row.kind === "expense") return -amt;
  const skip = mode === "cash" || mode === "opening" || mode === "pending";
  if (skip) return 0;
  if (row.kind === "give" || row.kind === "weekly" || row.kind === "daily") return -amt;
  if (row.kind === "receive" || row.kind === "collection" || row.kind === "income") return amt;
  if (row.kind === "investment" && (mode === "bank" || mode === "upi")) return amt;
  return 0;
}

function mapEntry(doc: EntryDoc): Entry {
  return {
    id: doc._id,
    kind: doc.kind,
    customerName: doc.customerName,
    accountNumber: doc.accountNumber,
    mobile: doc.mobile,
    amount: Number(doc.amount),
    commissionPerLakh:
      doc.commissionPerLakh == null ? null : Number(doc.commissionPerLakh),
    commissionAmount: Number(doc.commissionAmount),
    paymentMode: doc.paymentMode,
    reason: doc.reason,
    notes: doc.notes,
    txnDate: String(doc.txnDate).slice(0, 10),
    returnDate: doc.returnDate ? String(doc.returnDate).slice(0, 10) : null,
    returnAmount: doc.returnAmount == null ? null : Number(doc.returnAmount),
    receivedFrom: doc.receivedFrom,
    noProfit: Boolean(doc.noProfit),
    closed: Boolean(doc.closed),
    periods: doc.periods == null ? null : Number(doc.periods),
    installment: doc.installment == null ? null : Number(doc.installment),
    schemeId: doc.schemeId == null ? null : Number(doc.schemeId),
  };
}

function cleanText(value: string, max: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

async function entries() {
  await ensureSchema();
  const db = await getDb();
  return db.collection<EntryDoc>("entries");
}

async function nextEntryId() {
  const db = await getDb();
  const counter = await db.collection<{ _id: string; seq: number }>("counters").findOneAndUpdate(
    { _id: "entries" },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  const seq = counter?.seq;
  if (!seq) throw new Error("Could not assign an entry number.");
  return seq;
}

const DEFAULT_CASH = 27500;

function readRupees(raw: string, label: string) {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Enter the ${label} in rupees.`);
  }
  const amount = Number(cleaned);
  if (amount > 999999999999) {
    throw new Error(`That ${label} is too large.`);
  }
  return amount;
}

export async function getOpeningBalances() {
  await ensureSchema();
  const db = await getDb();
  const settings = db.collection<{ _id: string; openingBalance: number; openingCash?: number }>(
    "settings",
  );
  const row = await settings.findOne({ _id: "opening" });
  const openingBalance = Number(row?.openingBalance ?? 0);
  if (row?.openingCash == null) {
    await settings.updateOne(
      { _id: "opening" },
      { $set: { openingCash: DEFAULT_CASH, updatedAt: new Date() } },
      { upsert: true },
    );
  }
  return {
    openingBalance,
    openingCash: row?.openingCash == null ? DEFAULT_CASH : Number(row.openingCash),
  };
}

export async function saveOpeningBalances(bankRaw: string, cashRaw: string) {
  const openingBalance = readRupees(bankRaw, "opening bank balance");
  const openingCash = readRupees(cashRaw, "opening cash");
  await ensureSchema();
  const db = await getDb();
  await db
    .collection<{ _id: string; openingBalance: number; openingCash: number; updatedAt: Date }>(
      "settings",
    )
    .updateOne(
      { _id: "opening" },
      { $set: { openingBalance, openingCash, updatedAt: new Date() } },
      { upsert: true },
    );
}

export type BankCheck = {
  asOfDate: string;
  actualBalance: number;
  updatedAt: Date;
};

export async function getBankCheck(): Promise<BankCheck | null> {
  await ensureSchema();
  const db = await getDb();
  const row = await db
    .collection<{ _id: string; asOfDate: string; actualBalance: number; updatedAt: Date }>("settings")
    .findOne({ _id: "bankCheck" });
  if (!row?.asOfDate) return null;
  return {
    asOfDate: String(row.asOfDate).slice(0, 10),
    actualBalance: Number(row.actualBalance),
    updatedAt: row.updatedAt,
  };
}

export async function saveBankCheck(dateRaw: string, balanceRaw: string) {
  if (!isDate(dateRaw)) throw new Error("Choose the date you checked the bank.");
  const actualBalance = readRupees(balanceRaw, "passbook balance");
  await ensureSchema();
  const db = await getDb();
  await db
    .collection<{ _id: string; asOfDate: string; actualBalance: number; updatedAt: Date }>(
      "settings",
    )
    .updateOne(
      { _id: "bankCheck" },
      { $set: { asOfDate: dateRaw, actualBalance, updatedAt: new Date() } },
      { upsert: true },
    );
}

export async function appBankThroughDate(throughDate: string) {
  const openings = await getOpeningBalances();
  const rows = await (await entries())
    .find({ txnDate: { $lte: throughDate } })
    .sort({ txnDate: 1, _id: 1 })
    .toArray();
  let balance = openings.openingBalance;
  for (const row of rows) balance = roundMoney(balance + bankDelta(row));
  return balance;
}

export type BankMovement = {
  id: number;
  txnDate: string;
  kind: Kind;
  amount: number;
  delta: number;
  label: string;
};

export async function bankMovementsSince(afterDate: string): Promise<BankMovement[]> {
  const rows = await (await entries())
    .find({ txnDate: { $gt: afterDate } })
    .sort({ txnDate: 1, _id: 1 })
    .toArray();
  const out: BankMovement[] = [];
  for (const row of rows) {
    const delta = bankDelta(row);
    if (delta === 0) continue;
    out.push({
      id: row._id,
      txnDate: String(row.txnDate).slice(0, 10),
      kind: row.kind,
      amount: Number(row.amount),
      delta,
      label: row.customerName || row.reason || kindLabel(row.kind),
    });
  }
  return out;
}

function kindLabel(kind: Kind) {
  if (kind === "adjustment") return "Bank correction";
  if (kind === "expense") return "Expense";
  return kind;
}

export async function findDuplicateGive(
  customerName: string,
  txnDate: string,
  amount: number,
  excludeId?: number,
) {
  const trimmed = customerName.trim();
  if (trimmed.length < 2) return null;
  const pattern = new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const filter: Filter<EntryDoc> = { kind: "give", customerName: pattern, txnDate, amount };
  if (excludeId) filter._id = { $ne: excludeId };
  const row = await (await entries()).findOne(filter);
  return row ? mapEntry(row) : null;
}

export async function getEntry(id: number) {
  const row = await (await entries()).findOne({ _id: id });
  return row ? mapEntry(row) : null;
}

export type GiveReceipt = { amount: number; date: string; noProfit: boolean; profit: number };

async function settleBooks(excludeId?: number) {
  const rows = await (await entries())
    .find({
      kind: { $in: ["give", "receive"] },
      customerName: { $nin: [null, ""] },
    })
    .sort({ txnDate: 1, _id: 1 })
    .toArray();
  const map = new Map<string, CustomerDue>();
  const collected = new Map<number, GiveReceipt[]>();
  const receiveAmount = new Map<number, number>();
  const applied = new Map<number, number>();
  const note = (
    giveId: number,
    amount: number,
    date: string,
    receiveId: number,
    noProfit: boolean,
    profit: number,
  ) => {
    if (amount <= 0) return;
    const list = collected.get(giveId) ?? [];
    list.push({ amount, date, noProfit, profit });
    collected.set(giveId, list);
    applied.set(receiveId, roundMoney((applied.get(receiveId) ?? 0) + amount));
  };
  for (const row of rows) {
    if (excludeId && row._id === excludeId) continue;
    const entry = mapEntry(row);
    const key = (entry.customerName || "").toLowerCase();
    if (!key) continue;
    const current = map.get(key) ?? {
      name: entry.customerName || "",
      principal: 0,
      expected: 0,
      loans: [],
    };
    current.name = entry.customerName || current.name;
    if (entry.kind === "give" && !entry.closed) {
      const planned =
        entry.returnAmount != null && entry.returnAmount > 0
          ? entry.returnAmount
          : entry.amount + entry.commissionAmount;
      current.principal += entry.amount;
      current.expected += planned;
      current.loans.push({
        id: entry.id,
        principal: entry.amount,
        original: entry.amount,
        giveDate: entry.txnDate,
        returnDate: entry.returnDate,
        perLakh: entry.commissionPerLakh,
        planned,
        outstanding: planned,
      });
    }
    if (entry.kind === "receive") {
      receiveAmount.set(entry.id, entry.amount);
      const principalBack = Math.min(
        entry.amount,
        Math.max(0, entry.amount - entry.commissionAmount),
      );
      const exact = current.loans.find(
        (loan) => loan.outstanding > 0 && Math.abs(loan.outstanding - entry.amount) < 0.01,
      );
      if (exact) {
        note(exact.id, entry.amount, entry.txnDate, entry.id, entry.noProfit, entry.commissionAmount);
        exact.outstanding = 0;
        exact.principal = 0;
      } else {
        let left = principalBack;
        let hold = entry.amount;
        const touched = new Set<number>();
        for (const loan of current.loans) {
          if (left <= 0 && hold <= 0) break;
          if (loan.principal <= 0) continue;
          if (left > 0) {
            const take = Math.min(loan.principal, left);
            if (take > 0) touched.add(loan.id);
            loan.principal = roundMoney(loan.principal - take);
            left = roundMoney(left - take);
          }
          if (hold > 0) {
            const takeHold = Math.min(loan.outstanding, hold);
            if (takeHold > 0) {
              const whole = Math.abs(takeHold - entry.amount) < 0.01;
              note(
                loan.id,
                takeHold,
                entry.txnDate,
                entry.id,
                entry.noProfit,
                whole ? entry.commissionAmount : 0,
              );
            }
            loan.outstanding = roundMoney(loan.outstanding - takeHold);
            hold = roundMoney(hold - takeHold);
          }
        }
        if (touched.size === 1) {
          const giveId = [...touched][0];
          const list = collected.get(giveId);
          const item = list?.[list.length - 1];
          if (item) {
            const short = roundMoney(entry.amount - (applied.get(entry.id) ?? 0));
            if (short > 0.01) {
              item.amount = roundMoney(item.amount + short);
              applied.set(entry.id, entry.amount);
            }
            item.profit = entry.commissionAmount;
            item.noProfit = entry.noProfit;
          }
        }
        if (entry.noProfit) {
          for (const loan of current.loans) {
            if (touched.has(loan.id)) loan.outstanding = loan.principal;
          }
        }
      }
      current.loans = current.loans.filter((loan) => loan.outstanding > 0);
      current.principal = roundMoney(
        current.loans.reduce((sum, loan) => sum + loan.principal, 0),
      );
      current.expected = roundMoney(
        current.loans.reduce((sum, loan) => sum + loan.outstanding, 0),
      );
    }
    map.set(key, current);
  }
  const dues = [...map.values()].filter((item) => item.principal > 0 || item.expected > 0);
  const asOf = todayISO();
  const pendingAmounts: Record<number, number> = {};
  for (const due of dues) {
    for (const loan of due.loans) {
      const pending = dueAsOf(loan, asOf);
      if (pending > 0) pendingAmounts[loan.id] = pending;
    }
  }
  const received: Record<number, GiveReceipt[]> = {};
  for (const [id, list] of collected) received[id] = list;
  const pairedReceiveIds = [...receiveAmount.keys()].filter(
    (id) => Math.abs((applied.get(id) ?? 0) - (receiveAmount.get(id) ?? 0)) < 0.01,
  );
  return { dues, pendingAmounts, received, pairedReceiveIds };
}

export async function customerDues(excludeId?: number): Promise<CustomerDue[]> {
  return (await settleBooks(excludeId)).dues;
}

export async function giveStanding() {
  const { pendingAmounts, received, pairedReceiveIds } = await settleBooks();
  return { pendingAmounts, received, pairedReceiveIds };
}

export async function pendingGiveAmounts() {
  return (await giveStanding()).pendingAmounts;
}

export async function pendingGiveIds() {
  return Object.keys(await pendingGiveAmounts()).map(Number);
}

export function matchesGiveStatus(
  entry: Entry,
  status: string | undefined,
  pendingAmounts: Record<number, number>,
) {
  if (status !== "given" && status !== "pending" && status !== "received") return true;
  if (entry.kind !== "give") return false;
  if (status === "given") return true;
  const pending = pendingAmounts[entry.id] != null;
  return status === "pending" ? pending : !pending;
}

export async function customerNames() {
  const names = await (await entries()).distinct("customerName", {
    customerName: { $nin: [null, ""] },
  });
  return names
    .filter((name): name is string => Boolean(name))
    .sort((a, b) => a.localeCompare(b));
}

type ListFilters = {
  kind?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
};

function isKind(value: string | undefined): value is Kind {
  return (
    value === "give" ||
    value === "receive" ||
    value === "expense" ||
    value === "adjustment" ||
    value === "investment" ||
    value === "income" ||
    value === "weekly" ||
    value === "daily" ||
    value === "collection"
  );
}

function isDate(value: string | undefined) {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

export async function listEntries(filters: ListFilters = {}) {
  const filter: Filter<EntryDoc> = {};
  if (isKind(filters.kind)) filter.kind = filters.kind;
  else filter.kind = { $nin: ["investment", "income", "weekly", "daily", "collection"] };
  if (filters.q?.trim()) {
    const pattern = filters.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const like = new RegExp(pattern, "i");
    filter.$or = [
      { customerName: like },
      { receivedFrom: like },
      { reason: like },
      { accountNumber: like },
      { notes: like },
      { mobile: like },
    ];
  }
  if (isDate(filters.from) || isDate(filters.to)) {
    filter.txnDate = {};
    if (isDate(filters.from)) filter.txnDate.$gte = filters.from;
    if (isDate(filters.to)) filter.txnDate.$lte = filters.to;
  }
  const limit = Math.min(Math.max(filters.limit ?? 300, 1), 500);
  const rows = await (await entries())
    .find(filter)
    .sort({ txnDate: -1, _id: -1 })
    .limit(limit)
    .toArray();
  return rows.map(mapEntry);
}

async function sumTotals(match: Filter<EntryDoc> = {}): Promise<Totals> {
  const [row] = await (await entries())
    .aggregate<Totals>([
      { $match: match },
      {
        $group: {
          _id: null,
          given: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $and: [{ $eq: ["$kind", "give"] }, bankMode] },
                    {
                      $and: [
                        { $in: ["$kind", ["weekly", "daily"]] },
                        { $in: ["$paymentMode", ["bank", "upi"]] },
                      ],
                    },
                  ],
                },
                "$amount",
                0,
              ],
            },
          },
          received: {
            $sum: {
              $cond: [
                { $and: [{ $in: ["$kind", ["receive", "collection"]] }, bankMode] },
                "$amount",
                0,
              ],
            },
          },
          cashGiven: {
            $sum: {
              $cond: [
                { $and: [{ $in: ["$kind", ["give", "weekly", "daily"]] }, cashMode] },
                "$amount",
                0,
              ],
            },
          },
          cashReceived: {
            $sum: {
              $cond: [
                { $and: [{ $in: ["$kind", ["receive", "collection"]] }, cashMode] },
                "$amount",
                0,
              ],
            },
          },
          invested: { $sum: { $cond: [{ $eq: ["$kind", "investment"] }, "$amount", 0] } },
          investedBank: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$kind", "investment"] },
                    { $in: ["$paymentMode", ["bank", "upi"]] },
                  ],
                },
                "$amount",
                0,
              ],
            },
          },
          investedCash: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$kind", "investment"] }, cashMode] },
                "$amount",
                0,
              ],
            },
          },
          income: { $sum: { $cond: [{ $eq: ["$kind", "income"] }, "$amount", 0] } },
          incomeBank: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$kind", "income"] },
                    { $in: ["$paymentMode", ["bank", "upi"]] },
                  ],
                },
                "$amount",
                0,
              ],
            },
          },
          incomeCash: {
            $sum: {
              $cond: [{ $and: [{ $eq: ["$kind", "income"] }, cashMode] }, "$amount", 0],
            },
          },
          expenses: { $sum: { $cond: [{ $eq: ["$kind", "expense"] }, "$amount", 0] } },
          adjustmentBank: {
            $sum: { $cond: [{ $eq: ["$kind", "adjustment"] }, "$amount", 0] },
          },
          profit: {
            $sum: {
              $cond: [{ $in: ["$kind", ["receive", "collection"]] }, "$commissionAmount", 0],
            },
          },
        },
      },
    ])
    .toArray();
  return {
    given: Number(row?.given ?? 0),
    received: Number(row?.received ?? 0),
    cashGiven: Number(row?.cashGiven ?? 0),
    cashReceived: Number(row?.cashReceived ?? 0),
    invested: Number(row?.invested ?? 0),
    investedBank: Number(row?.investedBank ?? 0),
    investedCash: Number(row?.investedCash ?? 0),
    income: Number(row?.income ?? 0),
    incomeBank: Number(row?.incomeBank ?? 0),
    incomeCash: Number(row?.incomeCash ?? 0),
    expenses: Number(row?.expenses ?? 0),
    adjustmentBank: Number(row?.adjustmentBank ?? 0),
    profit: Number(row?.profit ?? 0),
  };
}

export async function getDashboard(): Promise<Dashboard> {
  const today = todayISO();
  const [openings, totals, todayTotals, recent] = await Promise.all([
    getOpeningBalances(),
    sumTotals(),
    sumTotals({ txnDate: today }),
    listEntries({ limit: 12 }),
  ]);

  return {
    openingBalance: openings.openingBalance,
    given: totals.given,
    received: totals.received,
    expenses: totals.expenses,
    profit: totals.profit,
    bankBalance:
      openings.openingBalance -
      totals.given +
      totals.received +
      totals.investedBank +
      totals.incomeBank -
      totals.expenses +
      totals.adjustmentBank,
    openingCash: openings.openingCash,
    cashGiven: totals.cashGiven,
    cashReceived: totals.cashReceived,
    cashInHand:
      openings.openingCash - totals.cashGiven + totals.cashReceived + totals.investedCash + totals.incomeCash,
    invested: totals.invested,
    investedBank: totals.investedBank,
    investedCash: totals.investedCash,
    income: totals.income,
    incomeBank: totals.incomeBank,
    incomeCash: totals.incomeCash,
    withCustomers:
      totals.given +
      totals.cashGiven -
      (totals.received + totals.cashReceived) +
      totals.profit,
    todayGiven: todayTotals.given + todayTotals.cashGiven,
    todayReceived: todayTotals.received + todayTotals.cashReceived,
    todayExpenses: todayTotals.expenses,
    todayProfit: todayTotals.profit,
    recent,
  };
}

export async function customerRollups() {
  const rows = await (await entries())
    .find({
      kind: { $in: ["give", "receive"] },
      customerName: { $nin: [null, ""] },
    })
    .sort({ txnDate: 1, _id: 1 })
    .toArray();
  const map = new Map<string, CustomerRollup>();
  for (const row of rows) {
    const entry = mapEntry(row);
    const key = (entry.customerName || "").toLowerCase();
    if (!key) continue;
    const current = map.get(key) ?? {
      name: entry.customerName || "",
      accountNumber: null,
      mobile: null,
      given: 0,
      received: 0,
      outstanding: 0,
      commissionEarned: 0,
    };
    current.name = entry.customerName || current.name;
    if (entry.accountNumber) current.accountNumber = entry.accountNumber;
    if (entry.mobile) current.mobile = entry.mobile;
    if (entry.kind === "give") current.given += entry.amount;
    if (entry.kind === "receive") {
      current.received += entry.amount;
      current.commissionEarned += entry.commissionAmount;
    }
    current.outstanding = Math.max(
      0,
      current.given - current.received + current.commissionEarned,
    );
    map.set(key, current);
  }
  return [...map.values()].sort(
    (a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name),
  );
}

export type Draft = {
  id?: number;
  kind: Kind;
  customerName: string;
  accountNumber: string;
  mobile: string;
  amount: number;
  commissionPerLakh: number | null;
  commissionAmount: number;
  paymentMode: PaymentMode | null;
  reason: string | null;
  notes: string | null;
  txnDate: string;
  returnDate: string | null;
  returnAmount: number | null;
  receivedFrom: string | null;
  noProfit: boolean;
  closed: boolean;
  periods?: number | null;
  installment?: number | null;
  schemeId?: number | null;
};

export function draftFromForm(formData: FormData): Draft {
  const kindRaw = String(formData.get("kind") || "");
  if (!isKind(kindRaw)) throw new Error("Choose a record type.");
  const txnDate = String(formData.get("txnDate") || "");
  if (!isDate(txnDate)) throw new Error("Choose a valid date.");
  const amount = parseMoney(String(formData.get("amount") || ""));
  if (amount == null) throw new Error("Enter an amount in rupees.");

  const idRaw = String(formData.get("id") || "");
  const id = idRaw ? Number(idRaw) : undefined;
  if (idRaw && (!Number.isInteger(id) || (id ?? 0) <= 0)) {
    throw new Error("That entry could not be updated.");
  }

  const notesRaw = cleanText(String(formData.get("notes") || ""), 500);

  if (kindRaw === "adjustment") {
    const reason = cleanText(String(formData.get("reason") || ""), 255);
    if (!reason) throw new Error("Enter a reason for this bank correction.");
    const direction = String(formData.get("adjustmentDirection") || "up");
    const signed = direction === "down" ? -amount : amount;
    return {
      id,
      kind: "adjustment",
      customerName: "",
      accountNumber: "",
      mobile: "",
      amount: signed,
      commissionPerLakh: null,
      commissionAmount: 0,
      paymentMode: null,
      reason,
      notes: notesRaw || null,
      txnDate,
      returnDate: null,
      returnAmount: null,
      receivedFrom: null,
      noProfit: false,
      closed: false,
    };
  }

  if (kindRaw === "expense") {
    const reason = cleanText(String(formData.get("reason") || ""), 255);
    if (!reason) throw new Error("Enter a reason for the expense.");
    return {
      id,
      kind: "expense",
      customerName: "",
      accountNumber: "",
      mobile: "",
      amount,
      commissionPerLakh: null,
      commissionAmount: 0,
      paymentMode: null,
      reason,
      notes: null,
      txnDate,
      returnDate: null,
      returnAmount: null,
      receivedFrom: null,
      noProfit: false,
      closed: false,
    };
  }

  const customerName = cleanText(String(formData.get("customerName") || ""), 120);
  if (kindRaw === "weekly" || kindRaw === "daily") {
    if (customerName.length < 2) throw new Error("Customer name is required.");
    const periods = Number(String(formData.get("periods") || ""));
    if (!Number.isInteger(periods) || periods < 1 || periods > 1000) {
      throw new Error(kindRaw === "weekly" ? "Enter the total weeks." : "Enter the total days.");
    }
    const installment = parseMoney(String(formData.get("installment") || ""));
    if (installment == null) {
      throw new Error(kindRaw === "weekly" ? "Enter the weekly collection amount." : "Enter the daily collection amount.");
    }
    const modeRaw = String(formData.get("paymentMode") || "bank");
    const paymentMode: PaymentMode =
      modeRaw === "bank" || modeRaw === "upi" || modeRaw === "cash" ? modeRaw : "bank";
    return {
      id,
      kind: kindRaw,
      customerName,
      accountNumber: "",
      mobile: "",
      amount,
      commissionPerLakh: null,
      commissionAmount: roundMoney(Math.max(0, installment * periods - amount)),
      paymentMode,
      reason: null,
      notes: notesRaw || null,
      txnDate,
      returnDate: null,
      returnAmount: null,
      receivedFrom: null,
      noProfit: false,
      closed: false,
      periods,
      installment,
      schemeId: null,
    };
  }
  if (kindRaw === "income" || kindRaw === "investment") {
    if (customerName.length < 2) {
      throw new Error(kindRaw === "income" ? "Enter who the income came from." : "Investor name is required.");
    }
    const modeRaw = String(formData.get("paymentMode") || "bank");
    const allowed = kindRaw === "income" ? ["bank", "upi", "cash", "pending"] : ["bank", "upi", "cash", "opening"];
    const paymentMode: PaymentMode = allowed.includes(modeRaw) ? (modeRaw as PaymentMode) : "bank";
    return {
      id,
      kind: kindRaw,
      customerName,
      accountNumber: "",
      mobile: "",
      amount,
      commissionPerLakh: null,
      commissionAmount: 0,
      paymentMode,
      reason: null,
      notes: notesRaw || null,
      txnDate,
      returnDate: null,
      returnAmount: null,
      receivedFrom: null,
      noProfit: false,
      closed: false,
    };
  }

  if (customerName.length < 2) throw new Error("Customer name is required.");
  const rateRaw = String(formData.get("commissionPerLakh") || "").trim();
  const rate = rateRaw ? parseRate(rateRaw) : null;
  if (rateRaw && rate == null) throw new Error("Enter commission per lakh as a number, or leave it blank.");
  const modeRaw = String(formData.get("paymentMode") || "bank");
  const paymentMode: PaymentMode =
    modeRaw === "bank" || modeRaw === "upi" || modeRaw === "cash" ? modeRaw : "bank";
  const planned = optionalReturn(formData, kindRaw);
  return {
    id,
    kind: kindRaw,
    customerName,
    accountNumber: "",
    mobile: "",
    amount,
    commissionPerLakh: rate,
    commissionAmount:
      kindRaw === "give" && planned.returnAmount != null
        ? Math.max(0, commissionFromReturn(amount, planned.returnAmount))
        : rate == null
          ? 0
          : commissionFor(amount, rate),
    paymentMode,
    reason: null,
    notes: notesRaw || null,
    txnDate,
    returnDate: planned.returnDate,
    returnAmount: planned.returnAmount,
    receivedFrom: null,
    noProfit: kindRaw === "receive" && formData.get("noProfit") === "1",
    closed: kindRaw === "give" && formData.get("closed") === "1",
  };
}

function optionalReturn(formData: FormData, kind: Kind) {
  if (kind !== "give") return { returnDate: null, returnAmount: null };
  const dateRaw = String(formData.get("returnDate") || "").trim();
  const amountRaw = String(formData.get("returnAmount") || "").trim();
  if (dateRaw && !isDate(dateRaw)) {
    throw new Error("Enter a valid return date, or leave it blank.");
  }
  const returnAmount = amountRaw ? parseMoney(amountRaw) : null;
  if (amountRaw && returnAmount == null) {
    throw new Error("Enter the return amount in rupees, or leave it blank.");
  }
  return { returnDate: dateRaw || null, returnAmount };
}

function entryFields(draft: Draft): Omit<EntryDoc, "_id"> {
  return {
    kind: draft.kind,
    customerName: draft.customerName || null,
    accountNumber: draft.accountNumber || null,
    mobile: draft.mobile || null,
    amount: draft.amount,
    commissionPerLakh: draft.commissionPerLakh,
    commissionAmount: draft.commissionAmount,
    paymentMode: draft.paymentMode,
    reason: draft.reason,
    notes: draft.notes,
    txnDate: draft.txnDate,
    returnDate: draft.returnDate,
    returnAmount: draft.returnAmount,
    receivedFrom: draft.receivedFrom,
    noProfit: draft.noProfit,
    closed: draft.closed,
    periods: draft.periods ?? null,
    installment: draft.installment ?? null,
    schemeId: draft.schemeId ?? null,
  };
}

export async function saveEntry(draft: Draft) {
  if (draft.kind === "adjustment") {
    draft.commissionAmount = 0;
    draft.commissionPerLakh = null;
    draft.customerName = "";
  }
  if (draft.kind === "investment" || draft.kind === "income") {
    draft.commissionAmount = 0;
    draft.commissionPerLakh = null;
    draft.receivedFrom = null;
  }
  if (draft.kind === "receive") {
    const dues = await customerDues(draft.id);
    const due = dues.find(
      (item) => item.name.toLowerCase() === draft.customerName.toLowerCase(),
    );
    const principal = due?.principal ?? 0;
    draft.commissionAmount = draft.noProfit ? 0 : commissionOnReceipt(draft.amount, principal);
    draft.commissionPerLakh = draft.noProfit ? null : rateForReceipt(draft.amount, principal);
    draft.receivedFrom = null;
  } else {
    draft.noProfit = false;
  }
  if (draft.kind !== "give") draft.closed = false;
  const col = await entries();
  if (draft.id) {
    const result = await col.updateOne(
      { _id: draft.id },
      { $set: entryFields(draft) },
    );
    if (result.matchedCount === 0) throw new Error("That entry is no longer in the ledger.");
    return;
  }

  const id = await nextEntryId();
  await col.insertOne({ _id: id, ...entryFields(draft) });
}

export async function deleteEntry(id: number) {
  const col = await entries();
  const row = await col.findOne({ _id: id });
  await col.deleteOne({ _id: id });
  if (row?.kind === "weekly" || row?.kind === "daily") {
    await col.deleteMany({ kind: "collection", schemeId: id });
  }
  if (row?.kind === "collection" && row.schemeId) {
    await col.updateOne({ _id: row.schemeId }, { $set: { closed: false } });
  }
}

export async function collectionReminders(today = todayISO()) {
  const col = await entries();
  const schemes = await col
    .find({ kind: { $in: ["weekly", "daily"] }, closed: { $ne: true } })
    .toArray();
  const payments = await col.find({ kind: "collection" }).toArray();
  const paidDates = new Map<number, string[]>();
  for (const row of payments) {
    if (row.schemeId == null) continue;
    const dates = paidDates.get(row.schemeId) ?? [];
    dates.push(String(row.txnDate));
    paidDates.set(row.schemeId, dates);
  }
  const reminders: {
    id: number;
    name: string;
    kind: "weekly" | "daily";
    amount: number;
    dueDate: string;
    daysPast: number;
  }[] = [];
  for (const scheme of schemes) {
    const periods = Number(scheme.periods || 0);
    const dates = paidDates.get(scheme._id) ?? [];
    if (periods < 1 || dates.length >= periods) continue;
    const step = scheme.kind === "daily" ? 1 : 7;
    const dueDate = nextCollectionDate(String(scheme.txnDate).slice(0, 10), step, dates);
    const daysPast = daysBetween(dueDate, today);
    if (daysPast == null || daysPast < 0 || daysPast > 2) continue;
    reminders.push({
      id: scheme._id,
      name: scheme.customerName || "Customer",
      kind: scheme.kind === "daily" ? "daily" : "weekly",
      amount: Number(scheme.installment || 0),
      dueDate,
      daysPast,
    });
  }
  reminders.sort((a, b) => b.daysPast - a.daysPast || a.name.localeCompare(b.name));
  return reminders;
}

export async function collectionSchemes(kind: "weekly" | "daily") {
  const col = await entries();
  const schemes = (await col.find({ kind }).sort({ txnDate: -1, _id: -1 }).toArray()).map(mapEntry);
  const payments = await col.find({ kind: "collection" }).toArray();
  const byScheme = new Map<number, { count: number; total: number; profit: number; dates: string[] }>();
  for (const row of payments) {
    if (row.schemeId == null) continue;
    const current = byScheme.get(row.schemeId) ?? { count: 0, total: 0, profit: 0, dates: [] };
    current.count += 1;
    current.total = roundMoney(current.total + Number(row.amount));
    current.profit = roundMoney(current.profit + Number(row.commissionAmount));
    current.dates.push(String(row.txnDate));
    byScheme.set(row.schemeId, current);
  }
  const step = kind === "daily" ? 1 : 7;
  return schemes.map((scheme) => {
    const paid = byScheme.get(scheme.id) ?? { count: 0, total: 0, profit: 0, dates: [] };
    const periods = scheme.periods ?? 0;
    const installment = scheme.installment ?? 0;
    const target = roundMoney(installment * periods);
    return {
      scheme,
      count: paid.count,
      total: paid.total,
      profit: paid.profit,
      target,
      left: Math.max(0, periods - paid.count),
      expectedProfit: roundMoney(Math.max(0, target - scheme.amount)),
      nextDue: nextCollectionDate(scheme.txnDate, step, paid.dates),
    };
  });
}

export async function recordCollection(schemeId: number, txnDate: string, paymentMode: PaymentMode) {
  if (!isDate(txnDate)) throw new Error("Choose a valid date.");
  const col = await entries();
  const scheme = await col.findOne({ _id: schemeId, kind: { $in: ["weekly", "daily"] } });
  if (!scheme) throw new Error("That collection was not found.");
  const periods = Number(scheme.periods || 0);
  const installment = Number(scheme.installment || 0);
  if (periods < 1 || installment <= 0) throw new Error("This collection is missing the term or the amount.");
  const payments = await col.find({ kind: "collection", schemeId }).toArray();
  if (scheme.closed || payments.length >= periods) throw new Error("This collection is already closed.");
  const collected = payments.reduce((sum, row) => sum + Number(row.amount), 0);
  const principalLeft = Math.max(0, Number(scheme.amount) - collected);
  const profit = roundMoney(Math.max(0, installment - principalLeft));
  const mode: PaymentMode =
    paymentMode === "cash" || paymentMode === "upi" || paymentMode === "bank" ? paymentMode : "bank";
  const id = await nextEntryId();
  await col.insertOne({
    _id: id,
    kind: "collection",
    customerName: scheme.customerName,
    accountNumber: null,
    mobile: null,
    amount: installment,
    commissionPerLakh: null,
    commissionAmount: profit,
    paymentMode: mode,
    reason: null,
    notes: null,
    txnDate,
    returnDate: null,
    returnAmount: null,
    receivedFrom: null,
    noProfit: false,
    closed: false,
    periods: null,
    installment: null,
    schemeId,
  });
  if (payments.length + 1 >= periods) {
    await col.updateOne({ _id: schemeId }, { $set: { closed: true } });
  }
}

export function blankEntry(partial?: Partial<Entry>) {
  return {
    id: partial?.id,
    kind: partial?.kind ?? "give",
    customerName: partial?.customerName ?? "",
    accountNumber: partial?.accountNumber ?? "",
    mobile: partial?.mobile ?? "",
    amount: partial?.amount ? String(partial.amount) : "",
    commissionPerLakh:
      partial?.commissionPerLakh != null ? String(partial.commissionPerLakh) : "300",
    paymentMode: partial?.paymentMode ?? "bank",
    reason: partial?.reason ?? "",
    notes: partial?.notes ?? "",
    txnDate: partial?.txnDate ?? todayISO(),
    returnDate: partial?.returnDate ?? "",
    returnAmount: partial?.returnAmount != null ? String(partial.returnAmount) : "",
    receivedFrom: partial?.receivedFrom ?? "",
    noProfit: Boolean(partial?.noProfit),
    closed: Boolean(partial?.closed),
  };
}

export function receiveDraftFromGive(give: Entry, pendingAmount: number) {
  const mode =
    give.paymentMode === "cash" || give.paymentMode === "upi" ? give.paymentMode : "bank";
  return blankEntry({
    kind: "receive",
    customerName: give.customerName ?? "",
    accountNumber: give.accountNumber,
    mobile: give.mobile,
    amount: pendingAmount,
    commissionPerLakh: give.commissionPerLakh,
    paymentMode: mode,
    txnDate: todayISO(),
  });
}
