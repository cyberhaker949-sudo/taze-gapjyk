// Ähli pul möçberleri teňňede (1 TMT = 100 teňňe) bitin san görnüşinde saklanýar.
export type TxType = "income" | "expense";

export interface Tx {
  id: string;
  type: TxType;
  amount: number; // teňňe
  category: string;
  note: string;
  date: string; // ISO
  member: string;
  updatedAt: string;
  deleted: boolean;
}

export interface Member {
  id: string;
  userId: string;
  name: string;
}

export interface Family {
  id: string;
  name: string;
  joinCode: string;
}

export interface Budget {
  id: string;
  category: string;
  monthlyLimit: number; // teňňe
}

export interface Debt {
  id: string;
  direction: "borrowed" | "lent"; // borrowed = biz aldyk, lent = biz berdik
  person: string;
  amount: number; // teňňe
  note: string;
  member: string;
  settled: boolean;
  createdAt: string;
}

export interface ShoppingItem {
  id: string;
  name: string;
  note: string;
  member: string;
  bought: boolean;
  createdAt: string;
  boughtAt: string | null;
}

/** Maşgalanyň öz kategoriýa sanawy. `deleted` = ulanyjy pozdy (köne amallar üýtgemeýär). */
export interface Cat {
  id: string;
  kind: TxType;
  name: string;
  deleted: boolean;
  updatedAt: string;
}

export const INCOME_CATS = ["Aýlyk", "Söwda girdejisi", "Goşmaça girdeji", "Sowgat", "Beýleki girdeji"];
export const EXPENSE_CATS = [
  "Azyk", "Ulag", "Jaý we kommunal tölegler", "Saglyk", "Geýim",
  "Çaga çykdajylary", "Bilim", "Dynç alyş", "Beýleki çykdajylar",
];

/** "12,50" ýa-da "12.5" -> 1250 teňňe. Nädogry ýa-da ≤0 bolsa null. */
export function parseAmount(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const v = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return Number.isSafeInteger(v) && v > 0 && v <= 2147483647 ? v : null;
}

export function formatAmount(t: number): string {
  const sign = t < 0 ? "-" : "";
  const a = Math.abs(t);
  const whole = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${whole},${String(a % 100).padStart(2, "0")} TMT`;
}

export function totals(list: Tx[]) {
  let income = 0, expense = 0;
  for (const t of list) {
    if (t.deleted) continue;
    if (t.type === "income") income += t.amount; else expense += t.amount;
  }
  return { income, expense, balance: income - expense };
}

export function startOf(period: "day" | "week" | "month" | "year", now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (period === "month") d.setDate(1);
  if (period === "year") { d.setMonth(0); d.setDate(1); }
  return d;
}

export function inPeriod(list: Tx[], period: "day" | "week" | "month" | "year", now = new Date()) {
  const s = startOf(period, now).getTime();
  return list.filter((t) => !t.deleted && new Date(t.date).getTime() >= s && new Date(t.date).getTime() <= new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - 1);
}

export function groupBy(list: Tx[], key: "category" | "member", type?: TxType) {
  const m = new Map<string, number>();
  for (const t of list) {
    if (t.deleted || (type && t.type !== type)) continue;
    m.set(t[key], (m.get(t[key]) ?? 0) + (type ? t.amount : t.type === "income" ? t.amount : -t.amount));
  }
  return [...m.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
}

export const uid = () => crypto.randomUUID();

export function budgetWarnings(txs: Tx[], budgets: Budget[], now = new Date()) {
  const spent = new Map<string, number>();
  for (const t of inPeriod(txs, "month", now)) {
    if (t.type === "expense") spent.set(t.category, (spent.get(t.category) ?? 0) + t.amount);
  }
  return budgets.map((b) => ({ b, used: spent.get(b.category) ?? 0 }))
    .filter(({ b, used }) => used >= b.monthlyLimit * 0.8)
    .sort((a, z) => z.used / z.b.monthlyLimit - a.used / a.b.monthlyLimit);
}

export function shoppingSections(items: ShoppingItem[]) {
  return { toBuy: items.filter((i) => !i.bought), bought: items.filter((i) => i.bought) };
}

/** Maşgalanyň kategoriýa sanawy: pozulmadyklar, görnüş boýunça. */
export function activeCategories(cats: Cat[], kind: TxType): string[] {
  return cats.filter((c) => c.kind === kind && !c.deleted).map((c) => c.name);
}

/** Kategoriýa sanawinda bar (köp harpa duýgur däl). */
export function hasCategory(list: string[], name: string): boolean {
  const n = name.trim().toLowerCase();
  return list.some((c) => c.trim().toLowerCase() === n);
}
