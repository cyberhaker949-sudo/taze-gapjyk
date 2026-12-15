import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Home, List, PlusCircle, BarChart3, Settings, ArrowDownLeft, ArrowUpRight,
  Wifi, WifiOff, Trash2, Pencil, Download, HandCoins, ShoppingCart, Check,
  LogOut, Copy, Plus, X,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  type Budget, type Cat, type Debt, type Family, type Member, type ShoppingItem, type Tx, type TxType,
  EXPENSE_CATS, INCOME_CATS, activeCategories, budgetWarnings, hasCategory, shoppingSections, formatAmount, groupBy, inPeriod, parseAmount, totals,
} from "@/lib/finance";
import {
  addCategory, addDebt, addItem, addTx, clearBought, createFamily, deleteDebt, deleteItem, deleteTx,
  joinFamily, removeBudget, removeCategory, setBudget, settleDebt, toggleItem, updateTx,
  useBudgets, useCategories, useDebts, useFamily, useRealtime, useSession, useShopping, useTx,
} from "@/lib/data";
import { Button } from "@/components/ui/button";
import { ApkSyncPreview } from "@/components/apk-sync-preview";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Gapjyk — Maşgala maliýe programmasy" },
      { name: "description", content: "Maşgalaňyzyň girdejilerini, çykdajylaryny, býujetini we söwda sanawyny bir ýerde ýörediň." },
      { property: "og:title", content: "Gapjyk — Maşgala maliýe programmasy" },
      { property: "og:description", content: "Girdeji, çykdajy, býujet, karz-daňys we söwda sanawy — internet arkaly sinhron." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: App,
});

const card = "rounded-2xl bg-card p-4 shadow-card";
const input = "w-full rounded-xl border bg-card px-3 py-3 text-base outline-none focus:ring-2 focus:ring-ring";
const btn = "w-full rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground active:scale-[.98] transition disabled:opacity-50";
const btnGhost = "w-full rounded-xl border bg-card px-4 py-3 font-semibold active:scale-[.98] transition";

type Tab = "home" | "list" | "add" | "debts" | "shopping" | "reports" | "settings";

function App() {
  const session = useSession();
  const [live, setLive] = useState(false);
  if (!live) return <ApkPreview onOpenAccount={() => setLive(true)} />;
  if (session === undefined) return <div className="min-h-screen bg-background" />;
  if (!session) return <AuthScreen />;
  return <FamilyGate userId={session.user.id} />;
}

// APK görnüşiniň aýratyn, diňe şu sahypada saklanýan synagy.
function ApkPreview({ onOpenAccount }: { onOpenAccount: () => void }) {
  const [tab, setTab] = useState<Tab>("home");
  const [editing, setEditing] = useState<Tx | null>(null);
  const family: Family = { id: "preview", name: "Gapjyk", joinCode: "000000" };
  const member: Member = { id: "preview", userId: "preview", name: "Merdan" };
  const [txs, setTxs] = useState<Tx[]>([
    { id: "salary", type: "income", amount: 500000, category: "Aýlyk", note: "Dekabr", date: "2026-12-10T08:00:00Z", member: "Merdan", updatedAt: "2026-12-10T08:00:00Z", deleted: false },
    { id: "food", type: "expense", amount: 12550, category: "Azyk", note: "Öý üçin", date: "2026-12-10T09:00:00Z", member: "Merdan", updatedAt: "2026-12-10T09:00:00Z", deleted: false },
    { id: "car", type: "expense", amount: 8000, category: "Ulag", note: "Ýangyç", date: "2026-12-09T09:00:00Z", member: "Merdan", updatedAt: "2026-12-09T09:00:00Z", deleted: false },
  ]);
  const [cats, setCats] = useState<Cat[]>(() => ([
    ...EXPENSE_CATS.map((name) => ({ id: `expense-${name}`, kind: "expense" as const, name, deleted: false, updatedAt: "2026-12-10T00:00:00Z" })),
    ...INCOME_CATS.map((name) => ({ id: `income-${name}`, kind: "income" as const, name, deleted: false, updatedAt: "2026-12-10T00:00:00Z" })),
  ]));
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const addCat = (kind: TxType, name: string) => {
    const id = `${kind}-${name}`;
    setCats((rows) => [...rows.filter((c) => c.id !== id), { id, kind, name, deleted: false, updatedAt: new Date().toISOString() }]);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background font-sans text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div><span className="font-extrabold text-primary">Gapjyk · Android</span><p className="text-xs text-muted-foreground">Synag görnüşi · Nusga maglumatlar</p></div>
        <Button variant="outline" size="sm" onClick={onOpenAccount}>Hasabyma girmek</Button>
      </header>
      <main className="flex-1 px-4 pb-28 pt-5">
        {tab === "home" && <HomeView txs={txs} budgets={budgets} family={family} me={member} goSettings={() => setTab("settings")} />}
        {tab === "list" && <ListView txs={txs} members={[member]} onEdit={(t) => { setEditing(t); setTab("add"); }} onDelete={(t) => setTxs((rows) => rows.filter((r) => r.id !== t.id))} />}
        {tab === "add" && <AddView editing={editing} cats={cats} onSave={(t) => {
          const saved: Tx = { ...t, id: editing?.id ?? crypto.randomUUID(), member: member.name, updatedAt: new Date().toISOString(), deleted: false };
          setTxs((rows) => [saved, ...rows.filter((r) => r.id !== saved.id)]);
          if (!hasCategory(activeCategories(cats, t.type), t.category)) addCat(t.type, t.category);
          setEditing(null); setTab("list");
        }} />}
        {tab === "reports" && <ReportsView txs={txs} budgets={budgets} familyName={family.name} />}
        {tab === "settings" && <SettingsView family={family} members={[member]} budgets={budgets} txs={txs} cats={cats} preview
          onSetBudget={(category, monthlyLimit) => setBudgets((rows) => [...rows.filter((b) => b.category !== category), { id: category, category, monthlyLimit }])}
          onRemoveBudget={(id) => setBudgets((rows) => rows.filter((b) => b.id !== id))}
          onAddCat={addCat} onRemoveCat={(id) => setCats((rows) => rows.map((c) => c.id === id ? { ...c, deleted: true } : c))} />}
        <Button asChild variant="outline" className="mt-5 w-full"><Link to="/yukle"><Download /> Gapjyk.apk ýükle</Link></Button>
      </main>
      <nav aria-label="Programma bölümleri" className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md border-t bg-card/95 backdrop-blur">
        <div className="grid grid-cols-5">
          {([
            ["home", Home, "Baş"], ["list", List, "Amallar"], ["add", PlusCircle, "Goşmak"],
            ["reports", BarChart3, "Hasabat"], ["settings", Settings, "Sazlama"],
          ] as const).map(([key, Icon, label]) => <Button key={key} variant="ghost" aria-current={tab === key ? "page" : undefined}
            className={`h-auto flex-col gap-1 px-0 py-3 text-[11px] ${tab === key ? "text-primary" : "text-muted-foreground"}`}
            onClick={() => { if (key === "add") setEditing(null); setTab(key); }}><Icon />{label}</Button>)}
        </div>
      </nav>
    </div>
  );
}

// ---------- Giriş ----------
function AuthScreen() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "err" | "ok"; text: string } | null>(null);

  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: pass });
        if (error) throw error;
        if (!data.session) setMsg({ kind: "ok", text: "E-poçtaňyza tassyklaýjy hat iberdik. Hatdaky baglanyşyga basyp, soň giriň." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pass });
        if (error) throw error;
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setMsg({ kind: "err", text: m.includes("Invalid login") ? "E-poçta ýa-da parol nädogry" : m.includes("already registered") ? "Bu e-poçta eýýäm hasaba alnan" : "Ýalňyşlyk ýüze çykdy, gaýtadan synanyşyň" });
    } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-hero p-6 font-sans">
      <div className="w-full max-w-sm rounded-3xl bg-card p-6 shadow-card">
        <h1 className="text-3xl font-extrabold text-primary">Gapjyk</h1>
        <p className="mt-1 text-sm text-muted-foreground">Maşgala pulunyň hasaby — internet arkaly sinhron</p>
        <div className="mt-6 space-y-3">
          <input className={input} type="email" placeholder="E-poçta" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <input className={input} type="password" placeholder="Parol (azyndan 6 nyşan)" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          {msg && <p className={`rounded-xl p-3 text-sm font-semibold ${msg.kind === "err" ? "bg-expense/15 text-expense" : "bg-income/15 text-income"}`}>{msg.text}</p>}
          <Button variant="ghost" className={btn} disabled={busy || !email.includes("@") || pass.length < 6} onClick={submit}>
            {mode === "login" ? "Girmek" : "Hasap açmak"}
          </Button>
          <Button variant="ghost" className="w-full text-center text-sm font-semibold text-primary" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMsg(null); }}>
            {mode === "login" ? "Hasabyňyz ýokmy? Hasap açyň" : "Hasabyňyz barmy? Giriň"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------- Maşgala döretmek / goşulmak ----------
function FamilyGate({ userId }: { userId: string }) {
  const { data, isLoading, error } = useFamily(userId);
  if (isLoading) return <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">Ýüklenýär…</div>;
  if (error) return <div className="flex min-h-screen items-center justify-center bg-background p-6 text-center text-expense">Maglumaty ýükläp bolmady. Sahypany täzeläň.</div>;
  if (!data) return <CreateOrJoin userId={userId} />;
  return <Main userId={userId} family={data.family} members={data.members} me={data.me} />;
}

function CreateOrJoin({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [famName, setFamName] = useState("");
  const [myName1, setMyName1] = useState("");
  const [code, setCode] = useState("");
  const [myName2, setMyName2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const done = () => qc.invalidateQueries({ queryKey: ["family", userId] });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await fn(); await done(); } catch (e) {
      setErr(e instanceof Error && e.message === "bad_code" ? "Kod nädogry. Maşgalany döredenden dogry kody sorang." : "Ýalňyşlyk ýüze çykdy, gaýtadan synanyşyň");
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-hero p-6 font-sans">
      <div className="mx-auto mt-8 max-w-sm space-y-4">
        <div className="text-center text-primary-foreground">
          <h1 className="text-3xl font-extrabold">Gapjyk</h1>
          <p className="mt-1 text-sm opacity-80">Maşgalaňyzy dörediň ýa-da bar maşgala goşulyň</p>
        </div>
        {err && <p className="rounded-xl bg-expense/15 p-3 text-sm font-semibold text-expense">{err}</p>}
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <h2 className="font-bold">Täze maşgala döretmek</h2>
          <div className="mt-3 space-y-3">
            <input className={input} placeholder="Maşgala ady (mysal: Amanowlar)" value={famName} onChange={(e) => setFamName(e.target.value)} />
            <input className={input} placeholder="Siziň adyňyz" value={myName1} onChange={(e) => setMyName1(e.target.value)} />
            <Button variant="ghost" className={btn} disabled={busy || !famName.trim() || !myName1.trim()}
              onClick={() => run(() => createFamily(famName.trim(), myName1.trim()))}>Döretmek</Button>
          </div>
        </div>
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <h2 className="font-bold">Kod bilen goşulmak</h2>
          <p className="mt-1 text-xs text-muted-foreground">Maşgalany döreden adam size 6 sanly kody berýär</p>
          <div className="mt-3 space-y-3">
            <input className={input} placeholder="6 sanly kod" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <input className={input} placeholder="Siziň adyňyz" value={myName2} onChange={(e) => setMyName2(e.target.value)} />
            <Button variant="ghost" className={btnGhost} disabled={busy || code.length !== 6 || !myName2.trim()}
              onClick={() => run(() => joinFamily(code, myName2.trim()))}>Goşulmak</Button>
          </div>
        </div>
        <Button variant="ghost" className="mx-auto flex items-center gap-1 text-sm font-semibold text-primary-foreground/80" onClick={() => supabase.auth.signOut()}>
          <LogOut className="h-4 w-4" /> Başga hasap bilen girmek
        </Button>
      </div>
    </div>
  );
}

// ---------- Esasy programma ----------
function Main({ userId, family, members, me }: { userId: string; family: Family; members: Member[]; me: Member }) {
  const [tab, setTab] = useState<Tab>("home");
  const [editing, setEditing] = useState<Tx | null>(null);
  const qc = useQueryClient();
  const tx = useTx(family.id);
  const budgets = useBudgets(family.id);
  const debts = useDebts(family.id);
  const shopping = useShopping(family.id);
  const cats = useCategories(family.id);
  useRealtime(family.id);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["tx", family.id] });
    qc.invalidateQueries({ queryKey: ["budgets", family.id] });
    qc.invalidateQueries({ queryKey: ["debts", family.id] });
    qc.invalidateQueries({ queryKey: ["shopping", family.id] });
    qc.invalidateQueries({ queryKey: ["categories", family.id] });
  };

  const txs = tx.data ?? [];
  const bgs = budgets.data ?? [];
  const dbs = debts.data ?? [];
  const items = shopping.data ?? [];
  const catRows = cats.data ?? [];

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background font-sans text-foreground">
      <main className="flex-1 px-4 pb-28 pt-5">
        {tab === "home" && <HomeView txs={txs} budgets={bgs} family={family} me={me} goSettings={() => setTab("settings")} />}
        {tab === "list" && (
          <ListView txs={txs} members={members}
            onEdit={(t) => { setEditing(t); setTab("add"); }}
            onDelete={async (t) => { await deleteTx(t.id); refresh(); }} />
        )}
        {tab === "add" && (
          <AddView editing={editing} cats={catRows}
            onSave={async (t) => {
              if (editing) await updateTx(editing.id, t);
              else await addTx(family.id, userId, me.name, t);
              if (!editing && !hasCategory(activeCategories(catRows, t.type), t.category)) await addCategory(family.id, t.type, t.category);
              setEditing(null); setTab("list"); refresh();
            }} />
        )}
        {tab === "debts" && (
          <DebtsView debts={dbs}
            onAdd={async (d) => { await addDebt(family.id, userId, me.name, d); refresh(); }}
            onSettle={async (id, s) => { await settleDebt(id, s); refresh(); }}
            onDelete={async (id) => { await deleteDebt(id); refresh(); }} />
        )}
        {tab === "shopping" && (
          <ShoppingView items={items}
            onAdd={async (name, note) => { await addItem(family.id, userId, me.name, name, note); refresh(); }}
            onToggle={async (id, b) => { await toggleItem(id, b); refresh(); }}
            onDelete={async (id) => { await deleteItem(id); refresh(); }}
            onClear={async () => { await clearBought(family.id); refresh(); }} />
        )}
        {tab === "reports" && <ReportsView txs={txs} budgets={bgs} familyName={family.name} />}
        {tab === "settings" && (
          <SettingsView family={family} members={members} budgets={bgs} txs={txs} cats={catRows}
            onSetBudget={async (c, v) => { await setBudget(family.id, c, v); refresh(); }}
            onRemoveBudget={async (id) => { await removeBudget(id); refresh(); }}
            onAddCat={async (k, n) => { await addCategory(family.id, k, n); refresh(); }}
            onRemoveCat={async (id) => { await removeCategory(id); refresh(); }} />
        )}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md border-t bg-card/95 backdrop-blur">
        <div className="grid grid-cols-6">
          {([
            ["home", Home, "Baş"], ["list", List, "Amallar"], ["add", PlusCircle, "Goşmak"],
            ["debts", HandCoins, "Karz"], ["shopping", ShoppingCart, "Söwda"], ["reports", BarChart3, "Hasabat"],
          ] as const).map(([k, Icon, label]) => (
            <Button variant="ghost" key={k} onClick={() => { if (k === "add") setEditing(null); setTab(k); }}
              className={`h-auto flex flex-col items-center gap-1 px-0 py-3 text-[10px] font-semibold transition-colors ${tab === k ? "text-primary" : "text-muted-foreground"}`}>
              <Icon className={k === "add" ? "h-7 w-7" : "h-5 w-5"} />
              {label}
            </Button>
          ))}
        </div>
      </nav>
    </div>
  );
}

// ---------- Baş sahypa ----------
function TxRow({ t, children }: { t: Tx; children?: React.ReactNode }) {
  const inc = t.type === "income";
  return (
    <div className="flex items-center gap-3 py-3">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${inc ? "bg-income/15 text-income" : "bg-expense/15 text-expense"}`}>
        {inc ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{t.category}</div>
        <div className="truncate text-xs text-muted-foreground">
          {new Date(t.date).toLocaleDateString("ru-RU")} · {t.member}{t.note ? ` · ${t.note}` : ""}
        </div>
      </div>
      <div className={`font-bold tabular-nums ${inc ? "text-income" : "text-expense"}`}>{inc ? "+" : "−"}{formatAmount(t.amount)}</div>
      {children}
    </div>
  );
}

function HomeView({ txs, budgets, family, me, goSettings }: {
  txs: Tx[]; budgets: Budget[]; family: Family; me: Member; goSettings: () => void;
}) {
  const all = totals(txs), today = totals(inPeriod(txs, "day")), month = totals(inPeriod(txs, "month"));
  const recent = txs.slice(0, 5);
  const warns = budgetWarnings(txs, budgets);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div><div className="text-xs text-muted-foreground">Salam, {me.name}</div><h1 className="text-xl font-extrabold">{family.name} maşgalasy</h1></div>
        <Button variant="ghost" aria-label="Sazlamalar" onClick={goSettings} className="rounded-full bg-card p-2.5 shadow-card"><Settings className="h-5 w-5 text-muted-foreground" /></Button>
      </div>
      <div className="rounded-3xl bg-hero p-5 text-primary-foreground shadow-card">
        <div className="text-sm opacity-80">Umumy balans</div>
        <div className="mt-1 text-3xl font-extrabold tabular-nums">{formatAmount(all.balance)}</div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><div className="opacity-70">Jemi girdeji</div><div className="font-bold">{formatAmount(all.income)}</div></div>
          <div><div className="opacity-70">Jemi çykdajy</div><div className="font-bold">{formatAmount(all.expense)}</div></div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className={card}><div className="text-[11px] text-muted-foreground">Şu gün çykdajy</div><div className="mt-1 text-sm font-bold text-expense">{formatAmount(today.expense)}</div></div>
        <div className={card}><div className="text-[11px] text-muted-foreground">Aýyň girdejisi</div><div className="mt-1 text-sm font-bold text-income">{formatAmount(month.income)}</div></div>
        <div className={card}><div className="text-[11px] text-muted-foreground">Aýyň çykdajysy</div><div className="mt-1 text-sm font-bold text-expense">{formatAmount(month.expense)}</div></div>
      </div>
      {warns.map(({ b, used }) => {
        const over = used > b.monthlyLimit;
        return (
          <div key={b.id} className={`rounded-2xl p-3 text-sm font-semibold ${over ? "bg-expense/15 text-expense" : "bg-warning/15 text-warning"}`}>
            {over
              ? `“${b.category}” býujeti aşdy: ${formatAmount(used)} / ${formatAmount(b.monthlyLimit)}`
              : `“${b.category}” býujetiniň 80%-den geçdiňiz: ${formatAmount(used)} / ${formatAmount(b.monthlyLimit)}`}
          </div>
        );
      })}
      <div className={card}>
        <h2 className="font-bold">Soňky amallar</h2>
        {recent.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Heniz amal ýok. “Goşmak” düwmesine basyň.</p>
          : <div className="divide-y">{recent.map((t) => <TxRow key={t.id} t={t} />)}</div>}
      </div>
    </div>
  );
}

// ---------- Amallar ----------
function ListView({ txs, members, onEdit, onDelete }: {
  txs: Tx[]; members: Member[]; onEdit: (t: Tx) => void; onDelete: (t: Tx) => void;
}) {
  const [type, setType] = useState<"all" | TxType>("all");
  const [cat, setCat] = useState(""); const [member, setMember] = useState(""); const [date, setDate] = useState("");
  const list = txs.filter((t) => (type === "all" || t.type === type) && (!cat || t.category === cat)
    && (!member || t.member === member) && (!date || t.date.slice(0, 10) === date));
  const cats = [...new Set(txs.map((t) => t.category))];
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-extrabold">Amallar</h1>
      <div className="flex gap-2">
        {(["all", "income", "expense"] as const).map((k) => (
          <Button variant="ghost" key={k} onClick={() => setType(k)} className={`flex-1 rounded-xl py-2 text-sm font-semibold ${type === k ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
            {k === "all" ? "Hemmesi" : k === "income" ? "Girdeji" : "Çykdajy"}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <input type="date" className={`${input} py-2 text-sm`} value={date} onChange={(e) => setDate(e.target.value)} />
        <select className={`${input} py-2 text-sm`} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Kategoriýa</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select className={`${input} py-2 text-sm`} value={member} onChange={(e) => setMember(e.target.value)}><option value="">Agza</option>{members.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select>
      </div>
      <div className={`${card} divide-y`}>
        {list.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Amal tapylmady</p> : list.map((t) => (
          <TxRow key={t.id} t={t}>
            <div className="flex flex-col gap-1">
              <Button variant="ghost" aria-label="Üýtget" onClick={() => onEdit(t)} className="text-muted-foreground"><Pencil className="h-4 w-4" /></Button>
              <Button variant="ghost" aria-label="Poz" onClick={() => confirm("Bu amaly pozmalymy?") && onDelete(t)} className="text-expense"><Trash2 className="h-4 w-4" /></Button>
            </div>
          </TxRow>
        ))}
      </div>
    </div>
  );
}

// ---------- Amal goşmak ----------
function AddView({ editing, cats, onSave }: {
  editing: Tx | null;
  cats: Cat[];
  onSave: (t: { type: TxType; amount: number; category: string; note: string; date: string }) => void;
}) {
  const [type, setType] = useState<TxType>(editing?.type ?? "expense");
  const [amount, setAmount] = useState(editing ? (editing.amount / 100).toFixed(2).replace(".", ",") : "");
  const [category, setCategory] = useState(editing?.category ?? "");
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState(editing?.note ?? "");
  const [date, setDate] = useState(editing ? editing.date.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const stored = activeCategories(cats, type);
  // Redaktirlenýän amal pozulan kategoriýada hem dogry görünmeli.
  const catsForType = stored;
  const chips = editing?.type === type && editing.category && !hasCategory(catsForType, editing.category) ? [editing.category, ...catsForType] : catsForType;
  const chosen = category || custom.trim();

  const save = () => {
    const a = parseAmount(amount);
    if (!a) return setErr("Möçberi dogry ýazyň (mysal: 125,50)");
    if (!chosen) return setErr("Kategoriýa saýlaň ýa-da ýazyň");
    if (!date) return setErr("Sene saýlaň");
    onSave({ type, amount: a, category: chosen, note: note.trim(), date: new Date(date + "T12:00:00").toISOString() });
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">{editing ? "Amaly üýtgetmek" : "Täze amal"}</h1>
      <div className="flex gap-2">
        {(["expense", "income"] as const).map((k) => (
          <Button variant="ghost" key={k} onClick={() => { setType(k); setCategory(""); }}
            className={`flex-1 rounded-xl py-3 font-bold ${type === k
              ? k === "expense" ? "bg-expense text-primary-foreground" : "bg-income text-primary-foreground"
              : "bg-secondary text-secondary-foreground"}`}>
            {k === "expense" ? "Çykdajy" : "Girdeji"}
          </Button>
        ))}
      </div>
      <div className={card}>
        <label className="text-xs font-semibold text-muted-foreground">Möçber (TMT)</label>
        <input className="mt-1 w-full bg-transparent text-3xl font-extrabold tabular-nums outline-none" placeholder="0,00"
          inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className={card}>
        <label className="text-xs font-semibold text-muted-foreground">Kategoriýa</label>
        <div className="mt-2 flex flex-wrap gap-2">
          {chips.map((c) => (
            <Button variant="ghost" key={c} onClick={() => { setCategory(c); setCustom(""); }}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${category === c ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
              {c}
            </Button>
          ))}
        </div>
        <input className={`${input} mt-3 py-2 text-sm`} placeholder="Ýa-da öz kategoriýaňyzy ýazyň" value={custom}
          onChange={(e) => { setCustom(e.target.value); setCategory(""); }} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className={card}><label className="text-xs font-semibold text-muted-foreground">Sene</label>
          <input type="date" className="mt-1 w-full bg-transparent outline-none" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className={card}><label className="text-xs font-semibold text-muted-foreground">Bellik</label>
          <input className="mt-1 w-full bg-transparent outline-none" placeholder="Islege görä" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      {err && <p className="rounded-xl bg-expense/15 p-3 text-sm font-semibold text-expense">{err}</p>}
      <Button variant="ghost" className={btn} onClick={save}>{editing ? "Saklamak" : "Goşmak"}</Button>
    </div>
  );
}

// ---------- Karz-daňys ----------
function DebtsView({ debts, onAdd, onSettle, onDelete }: {
  debts: Debt[];
  onAdd: (d: { direction: Debt["direction"]; person: string; amount: number; note: string }) => void;
  onSettle: (id: string, settled: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [direction, setDirection] = useState<Debt["direction"]>("borrowed");
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const open = debts.filter((d) => !d.settled);
  const done = debts.filter((d) => d.settled);
  const owed = open.filter((d) => d.direction === "lent").reduce((s, d) => s + d.amount, 0);
  const owe = open.filter((d) => d.direction === "borrowed").reduce((s, d) => s + d.amount, 0);

  const save = () => {
    const a = parseAmount(amount);
    if (!person.trim()) return setErr("Adyny ýazyň");
    if (!a) return setErr("Möçberi dogry ýazyň");
    onAdd({ direction, person: person.trim(), amount: a, note: note.trim() });
    setPerson(""); setAmount(""); setNote(""); setErr(""); setShowForm(false);
  };

  const Row = ({ d }: { d: Debt }) => (
    <div className="flex items-center gap-3 py-3">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${d.direction === "lent" ? "bg-income/15 text-income" : "bg-expense/15 text-expense"}`}>
        <HandCoins className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{d.person}</div>
        <div className="truncate text-xs text-muted-foreground">
          {d.direction === "lent" ? "Biz berdik" : "Biz aldyk"} · {d.member}{d.note ? ` · ${d.note}` : ""}
        </div>
      </div>
      <div className="font-bold tabular-nums">{formatAmount(d.amount)}</div>
      <Button variant="ghost" aria-label="Berildi" onClick={() => onSettle(d.id, !d.settled)}
        className={`rounded-full p-1.5 ${d.settled ? "bg-income text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
        <Check className="h-4 w-4" />
      </Button>
      <Button variant="ghost" aria-label="Poz" onClick={() => confirm("Pozmalymy?") && onDelete(d.id)} className="text-expense"><Trash2 className="h-4 w-4" /></Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold">Karz-daňys</h1>
        <Button variant="ghost" onClick={() => setShowForm(!showForm)} className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />} Goşmak
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className={card}><div className="text-[11px] text-muted-foreground">Bize bergiler</div><div className="mt-1 text-sm font-bold text-income">{formatAmount(owed)}</div></div>
        <div className={card}><div className="text-[11px] text-muted-foreground">Biziň bergimiz</div><div className="mt-1 text-sm font-bold text-expense">{formatAmount(owe)}</div></div>
      </div>
      {showForm && (
        <div className={`${card} space-y-3`}>
          <div className="flex gap-2">
            {(["borrowed", "lent"] as const).map((k) => (
              <Button variant="ghost" key={k} onClick={() => setDirection(k)}
                className={`flex-1 rounded-xl py-2 text-sm font-bold ${direction === k ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
                {k === "borrowed" ? "Biz aldyk" : "Biz berdik"}
              </Button>
            ))}
          </div>
          <input className={input} placeholder="Kim? (mysal: Merdan)" value={person} onChange={(e) => setPerson(e.target.value)} />
          <input className={input} placeholder="Möçber (TMT)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className={input} placeholder="Bellik (islege görä)" value={note} onChange={(e) => setNote(e.target.value)} />
          {err && <p className="text-sm font-semibold text-expense">{err}</p>}
          <Button variant="ghost" className={btn} onClick={save}>Saklamak</Button>
        </div>
      )}
      <div className={card}>
        <h2 className="font-bold">Açyk karzlar</h2>
        {open.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Açyk karz ýok</p>
          : <div className="divide-y">{open.map((d) => <Row key={d.id} d={d} />)}</div>}
      </div>
      {done.length > 0 && (
        <div className={card}>
          <h2 className="font-bold text-muted-foreground">Ýapyldy</h2>
          <div className="divide-y opacity-60">{done.map((d) => <Row key={d.id} d={d} />)}</div>
        </div>
      )}
    </div>
  );
}

// ---------- Söwda sanawy ----------
function ShoppingView({ items, onAdd, onToggle, onDelete, onClear }: {
  items: ShoppingItem[];
  onAdd: (name: string, note: string) => void;
  onToggle: (id: string, bought: boolean) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const { toBuy, bought } = shoppingSections(items);

  const add = () => {
    if (!name.trim()) return;
    onAdd(name.trim(), note.trim());
    setName(""); setNote("");
  };

  const Row = ({ i }: { i: ShoppingItem }) => (
    <div className="flex items-center gap-3 py-3">
      <Button variant="ghost" aria-label={i.bought ? "Almaly sanawyna gaýtar" : "Alyndy"} aria-pressed={i.bought} onClick={() => onToggle(i.id, !i.bought)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${i.bought ? "border-income bg-income text-primary-foreground" : "border-muted-foreground"}`}>
        {i.bought && <Check className="h-4 w-4" />}
      </Button>
      <div className={`min-w-0 flex-1 ${i.bought ? "opacity-50 line-through" : ""}`}>
        <div className="truncate font-semibold">{i.name}</div>
        <div className="truncate text-xs text-muted-foreground">{i.member}{i.note ? ` · ${i.note}` : ""}</div>
      </div>
      <Button variant="ghost" aria-label="Poz" onClick={() => onDelete(i.id)} className="text-expense"><Trash2 className="h-4 w-4" /></Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Söwda sanawy</h1>
      <div className={`${card} space-y-2`}>
        <input className={input} placeholder="Näme almaly? (mysal: un 5 kg)" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()} />
        <div className="flex gap-2">
          <input className={`${input} py-2 text-sm`} placeholder="Bellik (islege görä)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="ghost" aria-label="Söwda sanawyna goş" onClick={add} disabled={!name.trim()} className="shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50">
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
      <div className={card}>
        <h2 className="font-bold">Almaly ({toBuy.length})</h2>
        {toBuy.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Sanaw boş. Öýe gerek zatlary ýazyň.</p>
          : <div className="divide-y">{toBuy.map((i) => <Row key={i.id} i={i} />)}</div>}
      </div>
      {bought.length > 0 && (
        <div className={card}>
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-muted-foreground">Alyndy ({bought.length})</h2>
            <Button variant="ghost" onClick={() => confirm("Alynanlaryň hemmesi pozulsynmy?") && onClear()} className="text-xs font-semibold text-expense">Hemmesini poz</Button>
          </div>
          <div className="divide-y">{bought.map((i) => <Row key={i.id} i={i} />)}</div>
        </div>
      )}
    </div>
  );
}

// ---------- Hasabatlar ----------
const DONUT_COLORS = Array.from({ length: 9 }, (_, i) => `var(--chart-${i + 1})`);

function Donut({ data }: { data: [string, number][] }) {
  const total = data.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return null;
  const R = 15.9; let acc = 0;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0 -rotate-90">
        <circle cx="21" cy="21" r={R} fill="none" stroke="var(--secondary)" strokeWidth="6" />
        {data.map(([label, v], i) => {
          const frac = v / total;
          const el = (
            <circle key={label} cx="21" cy="21" r={R} fill="none"
              stroke={DONUT_COLORS[i % DONUT_COLORS.length]} strokeWidth="6"
              strokeDasharray={`${frac * 100} ${100 - frac * 100}`} strokeDashoffset={25 - acc * 100} />
          );
          acc += frac;
          return el;
        })}
      </svg>
      <div className="min-w-0 flex-1 space-y-1">
        {data.slice(0, 6).map(([label, v], i) => (
          <div key={label} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }} />
            <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
            <span className="tabular-nums text-muted-foreground">{Math.round((v / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function exportExcel(txs: Tx[], familyName: string) {
  const wb = XLSX.utils.book_new();
  const rows = txs.map((t) => ({
    "Sene": t.date.slice(0, 10),
    "Görnüş": t.type === "income" ? "Girdeji" : "Çykdajy",
    "Kategoriýa": t.category,
    "Möçber (TMT)": t.amount / 100,
    "Agza": t.member,
    "Bellik": t.note,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ws, "Amallar");
  XLSX.writeFile(wb, `gapjyk-${familyName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function ReportsView({ txs, budgets, familyName }: { txs: Tx[]; budgets: Budget[]; familyName: string }) {
  const [period, setPeriod] = useState<"week" | "month" | "year">("month");
  const list = inPeriod(txs, period);
  const byCat = groupBy(list, "category", "expense");
  const byMember = groupBy(list, "member");
  const maxCat = byCat[0]?.[1] ?? 1;
  const maxMem = Math.max(1, ...byMember.map(([, v]) => Math.abs(v)));

  const thisMonth = totals(inPeriod(txs, "month"));
  const prevMonth = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    return totals(txs.filter((t) => { const d = new Date(t.date).getTime(); return d >= start.getTime() && d <= end.getTime(); }));
  }, [txs]);
  const diff = prevMonth.expense > 0 ? Math.round(((thisMonth.expense - prevMonth.expense) / prevMonth.expense) * 100) : null;

  const monthSpent = new Map<string, number>();
  for (const t of inPeriod(txs, "month")) if (t.type === "expense") monthSpent.set(t.category, (monthSpent.get(t.category) ?? 0) + t.amount);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold">Hasabatlar</h1>
        <Button variant="ghost" onClick={() => exportExcel(txs, familyName)} disabled={txs.length === 0}
          className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">
          <Download className="h-4 w-4" /> Excel
        </Button>
      </div>
      <div className="flex gap-2">
        {(["week", "month", "year"] as const).map((k) => (
          <Button variant="ghost" key={k} onClick={() => setPeriod(k)} className={`flex-1 rounded-xl py-2 text-sm font-semibold ${period === k ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
            {k === "week" ? "Hepde" : k === "month" ? "Aý" : "Ýyl"}
          </Button>
        ))}
      </div>
      {diff !== null && (
        <div className={`rounded-2xl p-3 text-sm font-semibold ${diff > 0 ? "bg-expense/15 text-expense" : "bg-income/15 text-income"}`}>
          Bu aý geçen aýdan {diff > 0 ? `${diff}% köp` : `${-diff}% az`} çykdajy edildi
        </div>
      )}
      <div className={card}>
        <h2 className="font-bold">Çykdajylaryň paýy</h2>
        {byCat.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Bu döwürde çykdajy ýok</p> : <div className="mt-3"><Donut data={byCat} /></div>}
      </div>
      <div className={card}>
        <h2 className="font-bold">Kategoriýa boýunça</h2>
        <div className="mt-2 space-y-2">
          {byCat.map(([c, v]) => (
            <div key={c}>
              <div className="flex justify-between text-sm"><span className="font-semibold">{c}</span><span className="tabular-nums">{formatAmount(v)}</span></div>
              <div className="mt-1 h-2 rounded-full bg-secondary"><div className="h-2 rounded-full bg-expense" style={{ width: `${(v / maxCat) * 100}%` }} /></div>
            </div>
          ))}
          {byCat.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Maglumat ýok</p>}
        </div>
      </div>
      <div className={card}>
        <h2 className="font-bold">Agza boýunça</h2>
        <div className="mt-2 space-y-2">
          {byMember.map(([m, v]) => (
            <div key={m}>
              <div className="flex justify-between text-sm"><span className="font-semibold">{m}</span><span className={`tabular-nums ${v >= 0 ? "text-income" : "text-expense"}`}>{formatAmount(v)}</span></div>
              <div className="mt-1 h-2 rounded-full bg-secondary"><div className={`h-2 rounded-full ${v >= 0 ? "bg-income" : "bg-expense"}`} style={{ width: `${(Math.abs(v) / maxMem) * 100}%` }} /></div>
            </div>
          ))}
          {byMember.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Maglumat ýok</p>}
        </div>
      </div>
      {budgets.length > 0 && (
        <div className={card}>
          <h2 className="font-bold">Býujet ýagdaýy (şu aý)</h2>
          <div className="mt-2 space-y-2">
            {budgets.map((b) => {
              const used = monthSpent.get(b.category) ?? 0;
              const pct = Math.min(100, Math.round((used / b.monthlyLimit) * 100));
              return (
                <div key={b.id}>
                  <div className="flex justify-between text-sm">
                    <span className="font-semibold">{b.category}</span>
                    <span className="tabular-nums">{formatAmount(used)} / {formatAmount(b.monthlyLimit)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-secondary">
                    <div className={`h-2 rounded-full ${used > b.monthlyLimit ? "bg-expense" : pct >= 80 ? "bg-warning" : "bg-income"}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Sazlamalar ----------
function SettingsView({ family, members, budgets, txs, cats, onSetBudget, onRemoveBudget, onAddCat, onRemoveCat, preview = false }: {
  family: Family; members: Member[]; budgets: Budget[]; txs: Tx[]; cats: Cat[];
  preview?: boolean;
  onSetBudget: (category: string, limit: number) => void;
  onRemoveBudget: (id: string) => void;
  onAddCat: (kind: TxType, name: string) => void;
  onRemoveCat: (id: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [catKind, setCatKind] = useState<TxType>("expense");
  const [catName, setCatName] = useState("");
  const [catErr, setCatErr] = useState("");
  const [bCat, setBCat] = useState<string>(EXPENSE_CATS[0] ?? "Azyk");
  const [bAmount, setBAmount] = useState("");
  const [bErr, setBErr] = useState("");

  const catList = activeCategories(cats, catKind);
  const expCats = activeCategories(cats, "expense");
  const budgetCats = expCats;
  const bCatSafe = hasCategory(budgetCats, bCat) ? bCat : budgetCats[0];

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(family.joinCode); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard ýok */ }
  };

  const addBudget = () => {
    const a = parseAmount(bAmount);
    if (!a) return setBErr("Möçberi dogry ýazyň");
    if (!bCatSafe) return setBErr("Kategoriýa goşuň");
    onSetBudget(bCatSafe, a);
    setBAmount(""); setBErr("");
  };

  const addCat = () => {
    const n = catName.trim();
    if (!n) return setCatErr("Kategoriýa adyny ýazyň");
    if (hasCategory(catList, n)) return setCatErr("Bu kategoriýa eýýäm bar");
    onAddCat(catKind, n);
    setCatName(""); setCatErr("");
  };

  const dropCat = (name: string) => {
    const row = cats.find((c) => c.kind === catKind && !c.deleted && c.name === name);
    if (row && confirm(`“${name}” kategoriýasyny pozmaly? Köne amallar üýtgemeýär.`)) onRemoveCat(row.id);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Sazlamalar</h1>
      {preview && <ApkSyncPreview />}
      {!preview && <div className={card}>
        <h2 className="font-bold">{family.name} maşgalasy</h2>
        <p className="mt-1 text-sm text-muted-foreground">Bu kody maşgala agzalaryna beriň — olar şol kod bilen goşulýar:</p>
        <Button variant="ghost" onClick={copyCode} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-3 text-2xl font-extrabold tracking-[0.3em] text-secondary-foreground">
          {family.joinCode} {copied ? <Check className="h-5 w-5 text-income" /> : <Copy className="h-5 w-5" />}
        </Button>
        {copied && <p className="mt-1 text-center text-xs font-semibold text-income">Göçürildi</p>}
      </div>}
      <div className={card}>
        <h2 className="font-bold">Agzalar ({members.length})</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {members.map((m) => <span key={m.id} className="rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold text-secondary-foreground">{m.name}</span>)}
        </div>
      </div>
      <div className={card}>
        <h2 className="font-bold">Kategoriýalar</h2>
        <div className="mt-3 flex gap-2">
          {(["expense", "income"] as const).map((k) => (
            <Button variant="ghost" key={k} onClick={() => setCatKind(k)}
              className={`flex-1 rounded-xl py-2 text-sm font-semibold ${catKind === k ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
              {k === "expense" ? "Çykdajy" : "Girdeji"}
            </Button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {catList.length === 0 ? <p className="text-sm text-muted-foreground">Bu görnüşde kategoriýa ýok. Aşakdan goşuň.</p>
            : catList.map((name) => (
              <span key={name} className="flex items-center gap-1 rounded-full bg-secondary py-1.5 pl-3 pr-1.5 text-sm font-semibold text-secondary-foreground">
                {name}
                <Button variant="ghost" aria-label={`${name} kategoriýasyny pozmak`} onClick={() => dropCat(name)} className="text-expense"><X className="h-3.5 w-3.5" /></Button>
              </span>
            ))}
        </div>
        <div className="mt-3 flex gap-2">
          <input className={`${input} py-2 text-sm`} placeholder="Täze kategoriýa (mysal: Esasy maşyn)" value={catName}
            onChange={(e) => setCatName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCat()} />
          <Button variant="ghost" aria-label="Kategoriýa goşmak" onClick={addCat} className="shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground"><Plus className="h-5 w-5" /></Button>
        </div>
        {catErr && <p className="mt-1 text-sm font-semibold text-expense">{catErr}</p>}
      </div>
      <div className={card}>
        <h2 className="font-bold">Býujet çäkleri</h2>
        <p className="mt-1 text-xs text-muted-foreground">Kategoriýa boýunça aýlyk çykdajy çägi. 80%-ine ýetende duýduryş görkeziler.</p>
        <div className="mt-3 space-y-2">
          {budgets.map((b) => (
            <div key={b.id} className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2">
              <span className="text-sm font-semibold text-secondary-foreground">{b.category}</span>
              <span className="flex items-center gap-2 text-sm font-bold tabular-nums text-secondary-foreground">
                {formatAmount(b.monthlyLimit)}
                <Button variant="ghost" aria-label="Poz" onClick={() => onRemoveBudget(b.id)} className="text-expense"><Trash2 className="h-4 w-4" /></Button>
              </span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <select className={`${input} py-2 text-sm`} value={bCatSafe} onChange={(e) => setBCat(e.target.value)}>
            {budgetCats.map((c) => <option key={c}>{c}</option>)}
          </select>
          <input className={`${input} py-2 text-sm`} placeholder="Çäk (TMT)" inputMode="decimal" value={bAmount} onChange={(e) => setBAmount(e.target.value)} />
          <Button variant="ghost" aria-label="Býujet çägini sakla" onClick={addBudget} className="shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground"><Plus className="h-5 w-5" /></Button>
        </div>
        {bErr && <p className="mt-1 text-sm font-semibold text-expense">{bErr}</p>}
      </div>
      <div className={card}>
        <h2 className="font-bold">Maglumatlar</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Amallar: {txs.length} sany. {preview ? "Bu nusga maglumatlar. Üýtgeşmeler diňe şu synagda görkezilýär; telefonyňyzdaky maglumatlar üýtgemeýär." : "Maglumatlar bulutda saklanýar we maşgalanyň ähli telefonlarynda internet arkaly öz-özünden deňleşýär."}
        </p>
      </div>
      {!preview && <Button variant="ghost" className={btnGhost} onClick={() => supabase.auth.signOut()}>
        <span className="flex items-center justify-center gap-2 text-expense"><LogOut className="h-4 w-4" /> Hasapdan çykmak</span>
      </Button>}
    </div>
  );
}
