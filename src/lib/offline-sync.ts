import {
  type Budget,
  type Cat,
  type Debt,
  EXPENSE_CATS,
  INCOME_CATS,
  type ShoppingItem,
  type Tx,
  type TxType,
} from "@/lib/finance";

export type SyncRole = "server" | "client";

export interface OfflineState {
  setupDone: boolean;
  familyName: string;
  memberName: string;
  role: SyncRole;
  serverAddress: string;
  pairCode: string;
  serverPairCode: string;
  serverRunning: boolean;
  cloudOn: boolean;
  wifiOn: boolean;
  hotspotOn: boolean;
  lastSync: number | null;
  lastCloudSync: number | null;
  lastFileSync: number | null;
  deviceId: string;
  txs: Tx[];
  cats: Cat[];
  budgets: Budget[];
  debts: Debt[];
  shopping: ShoppingItem[];
}

const STORAGE_KEY = "gapjyk_offline_state_v1";
const CHANNEL_NAME = "gapjyk_offline_sync";

function defaultCats(): Cat[] {
  const stamp = "2026-12-10T00:00:00.000Z";
  return [
    ...EXPENSE_CATS.map((name) => ({
      id: `expense-${name}`,
      kind: "expense" as const,
      name,
      deleted: false,
      updatedAt: stamp,
    })),
    ...INCOME_CATS.map((name) => ({
      id: `income-${name}`,
      kind: "income" as const,
      name,
      deleted: false,
      updatedAt: stamp,
    })),
  ];
}

function createInitialState(): OfflineState {
  const randomCode = String(Math.floor(100000 + Math.random() * 900000));
  return {
    setupDone: false,
    familyName: "Gapjyk",
    memberName: "Merdan",
    role: "server",
    serverAddress: "",
    pairCode: "",
    serverPairCode: randomCode,
    serverRunning: true,
    cloudOn: false,
    wifiOn: true,
    hotspotOn: false,
    lastSync: null,
    lastCloudSync: null,
    lastFileSync: null,
    deviceId: typeof crypto !== "undefined" ? crypto.randomUUID() : `web-${Date.now()}`,
    txs: [
      {
        id: "salary",
        type: "income",
        amount: 500000,
        category: "Aýlyk",
        note: "Dekabr",
        date: "2026-12-10T08:00:00.000Z",
        member: "Merdan",
        updatedAt: "2026-12-10T08:00:00.000Z",
        deleted: false,
      },
      {
        id: "food",
        type: "expense",
        amount: 12550,
        category: "Azyk",
        note: "Öý üçin",
        date: "2026-12-10T09:00:00.000Z",
        member: "Merdan",
        updatedAt: "2026-12-10T09:00:00.000Z",
        deleted: false,
      },
      {
        id: "car",
        type: "expense",
        amount: 8000,
        category: "Ulag",
        note: "Ýangyç",
        date: "2026-12-09T09:00:00.000Z",
        member: "Merdan",
        updatedAt: "2026-12-09T09:00:00.000Z",
        deleted: false,
      },
    ],
    cats: defaultCats(),
    budgets: [],
    debts: [],
    shopping: [],
  };
}

export function loadOfflineState(): OfflineState {
  if (typeof window === "undefined") return createInitialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const init = createInitialState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw) as Partial<OfflineState>;
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      setupDone: parsed.setupDone === true,
      txs: Array.isArray(parsed.txs) ? parsed.txs : base.txs,
      cats: Array.isArray(parsed.cats) && parsed.cats.length > 0 ? parsed.cats : base.cats,
      budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
      shopping: Array.isArray(parsed.shopping) ? parsed.shopping : [],
    };
  } catch {
    return createInitialState();
  }
}

export function saveOfflineState(state: OfflineState, broadcast = true): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (broadcast && "BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: "state-updated", updatedAt: Date.now() });
      ch.close();
    }
  } catch {
    // storage quota ignored
  }
}

export function subscribeOfflineTabs(onExternalUpdate: (state: OfflineState) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onExternalUpdate(loadOfflineState());
  };
  window.addEventListener("storage", onStorage);
  let ch: BroadcastChannel | null = null;
  if ("BroadcastChannel" in window) {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = () => onExternalUpdate(loadOfflineState());
  }
  return () => {
    window.removeEventListener("storage", onStorage);
    ch?.close();
  };
}

function toMs(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const num = Number(val);
    if (!Number.isNaN(num) && /^\d+$/.test(val.trim())) return num;
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function toIso(val: unknown): string {
  const ms = toMs(val);
  return new Date(ms > 0 ? ms : Date.now()).toISOString();
}

export function mergeTransactions(local: Tx[], incoming: Tx[]): { merged: Tx[]; changed: number } {
  const byId = new Map<string, Tx>();
  for (const t of local) byId.set(t.id, t);
  let changed = 0;
  for (const r of incoming) {
    const cur = byId.get(r.id);
    const curMs = cur ? toMs(cur.updatedAt) : -1;
    const remMs = toMs(r.updatedAt);
    if (!cur || remMs > curMs || (remMs === curMs && r.deleted && !cur.deleted)) {
      byId.set(r.id, r);
      changed++;
    }
  }
  const merged = [...byId.values()].sort((a, b) => toMs(b.date) - toMs(a.date));
  return { merged, changed };
}

export function mergeCategories(local: Cat[], incoming: Cat[]): { merged: Cat[]; changed: number } {
  const key = (c: Cat) => `${c.kind}::${c.name.trim().toLowerCase()}`;
  const byKey = new Map<string, Cat>();
  for (const c of local) byKey.set(key(c), c);
  let changed = 0;
  for (const r of incoming) {
    if (!r.name.trim() || (r.kind !== "income" && r.kind !== "expense")) continue;
    const k = key(r);
    const cur = byKey.get(k);
    const curMs = cur ? toMs(cur.updatedAt) : -1;
    const remMs = toMs(r.updatedAt);
    if (!cur || remMs > curMs || (remMs === curMs && r.deleted && !cur.deleted)) {
      byKey.set(k, {
        id: cur?.id ?? r.id ?? `${r.kind}-${r.name.trim()}`,
        kind: r.kind,
        name: r.name.trim(),
        deleted: r.deleted,
        updatedAt: toIso(remMs || Date.now()),
      });
      changed++;
    }
  }
  return { merged: [...byKey.values()], changed };
}

export function normalizeLanAddress(address: string): string {
  const clean = address
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  if (!clean) return "";
  return clean.includes(":") ? clean : `${clean}:8765`;
}

export function lanCandidates(state: OfflineState): string[] {
  const out = new Set<string>();
  const normalized = normalizeLanAddress(state.serverAddress);
  if ((state.wifiOn || state.hotspotOn) && normalized) out.add(normalized);
  if (state.hotspotOn) {
    out.add("192.168.43.1:8765");
    out.add("192.168.137.1:8765");
    out.add("192.168.1.1:8765");
  } else if (state.wifiOn && !normalized) {
    out.add("192.168.1.1:8765");
    out.add("192.168.0.1:8765");
    out.add("192.168.43.1:8765");
  }
  return [...out];
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseIncomingTx(raw: Record<string, unknown>): Tx | null {
  const id = typeof raw["id"] === "string" ? raw["id"] : "";
  const type = raw["type"] === "income" || raw["type"] === "expense" ? raw["type"] : null;
  const amount = Number(raw["amount"]);
  const category = typeof raw["category"] === "string" ? raw["category"] : "";
  if (!id || !type || !Number.isFinite(amount) || amount <= 0 || !category) return null;
  return {
    id,
    type,
    amount: Math.round(amount),
    category,
    note: typeof raw["note"] === "string" ? raw["note"] : "",
    date: toIso(raw["date"]),
    member:
      typeof raw["member"] === "string"
        ? raw["member"]
        : typeof raw["member_name"] === "string"
          ? raw["member_name"]
          : "Agza",
    updatedAt: toIso(raw["updatedAt"] ?? raw["updated_at"]),
    deleted: Boolean(raw["deleted"]),
  };
}

function parseIncomingCat(raw: Record<string, unknown>): Cat | null {
  const kindRaw = raw["kind"] ?? raw["type"];
  const kind: TxType | null = kindRaw === "income" || kindRaw === "expense" ? kindRaw : null;
  const name = typeof raw["name"] === "string" ? raw["name"].trim() : "";
  if (!kind || !name) return null;
  return {
    id: typeof raw["id"] === "string" ? raw["id"] : `${kind}-${name}`,
    kind,
    name,
    deleted: Boolean(raw["deleted"]),
    updatedAt: toIso(raw["updatedAt"] ?? raw["updated_at"]),
  };
}

export interface LanSyncResult {
  ok: boolean;
  received: number;
  sent: number;
  message: string;
  nextState?: OfflineState;
}

export async function probeLanServer(
  state: OfflineState,
): Promise<{ connected: boolean; addr?: string }> {
  const candidates = lanCandidates(state);
  for (const addr of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1400);
    try {
      const res = await fetch(`http://${addr}/ping`, {
        method: "GET",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return { connected: true, addr };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return { connected: false };
}

export async function syncOverLan(
  state: OfflineState,
  fallbackJoinCode?: string,
): Promise<LanSyncResult> {
  const candidates = lanCandidates(state);
  if (candidates.length === 0) {
    return {
      ok: false,
      received: 0,
      sent: 0,
      message: "Hotspot ýa-da Wi-Fi açylmadyk.",
    };
  }

  const effectiveCode = (state.pairCode || fallbackJoinCode || state.serverPairCode || "").trim();
  const token = effectiveCode ? await sha256Hex(`gapjyk:${effectiveCode}`) : "";
  const payload = JSON.stringify({
    since: 0,
    changes: state.txs.map((t) => ({
      id: t.id,
      type: t.type,
      amount: t.amount,
      currency: "TMT",
      category: t.category,
      note: t.note,
      date: toMs(t.date),
      member: t.member,
      device: state.deviceId,
      createdAt: toMs(t.date),
      updatedAt: toMs(t.updatedAt),
      deleted: t.deleted,
      version: 0,
    })),
    cat: state.cats.map((c) => ({
      name: c.name,
      type: c.kind,
      updatedAt: toMs(c.updatedAt),
      deleted: c.deleted,
    })),
  });

  const isHttpsPage = typeof window !== "undefined" && window.location.protocol === "https:";
  let lastMessage = "Serwere baglanyp bolmady.";

  for (const addr of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=utf-8",
      };
      if (token) headers["X-Gapjyk-Token"] = token;
      const res = await fetch(`http://${addr}/sync`, {
        method: "POST",
        headers,
        body: payload,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 401) {
        return {
          ok: false,
          received: 0,
          sent: 0,
          message: "Serwer baglanyşyk rugsadyny ret etdi (401).",
        };
      }
      if (!res.ok) {
        lastMessage = `Serwer ýalňyşlygy: ${res.status}`;
        continue;
      }
      const data = (await res.json()) as {
        accepted?: unknown[];
        changes?: Array<Record<string, unknown>>;
        cat?: Array<Record<string, unknown>>;
        family?: string;
      };
      const incomingTxs = (data.changes ?? [])
        .map(parseIncomingTx)
        .filter((x): x is Tx => x !== null);
      const incomingCats = (data.cat ?? [])
        .map(parseIncomingCat)
        .filter((x): x is Cat => x !== null);

      const txMerged = mergeTransactions(state.txs, incomingTxs);
      const catMerged = mergeCategories(state.cats, incomingCats);
      const nextState: OfflineState = {
        ...state,
        familyName: data.family?.trim() || state.familyName,
        txs: txMerged.merged,
        cats: catMerged.merged,
        lastSync: Date.now(),
      };
      saveOfflineState(nextState);
      const sent = Array.isArray(data.accepted) ? data.accepted.length : 0;
      return {
        ok: true,
        received: txMerged.changed,
        sent,
        nextState,
        message: `Baglandy (${addr}): ${txMerged.changed} alyndy, ${sent} iberildi.`,
      };
    } catch {
      clearTimeout(timer);
      lastMessage = isHttpsPage
        ? `Brauzer HTTPS sahypadan ýerli HTTP (${addr}) salgysyna rugsat bermeýär. Telefonlar arasynda internetsiz geçirmek üçin Android APK-ny gurnaň ýa-da «Faýl» bölüminden Paýlaş ulanyň.`
        : `${addr} salgysyna baglanyp bolmady — iki telefonyň hem şol bir Wi-Fi ýa-da Hotspotdadygyny barlaň.`;
    }
  }

  return { ok: false, received: 0, sent: 0, message: lastMessage };
}

export function buildExportJson(state: {
  familyName: string;
  memberName: string;
  txs: Tx[];
  cats: Cat[];
  budgets?: Budget[];
  debts?: Debt[];
  shopping?: ShoppingItem[];
}): string {
  return JSON.stringify(
    {
      app: "gapjyk",
      schema: 2,
      family: state.familyName,
      exportedAt: Date.now(),
      from: state.memberName,
      tx: state.txs.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        currency: "TMT",
        category: t.category,
        note: t.note,
        date: toMs(t.date),
        member: t.member,
        device: "web",
        createdAt: toMs(t.date),
        updatedAt: toMs(t.updatedAt),
        deleted: t.deleted,
        version: 0,
      })),
      cat: state.cats.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.kind,
        kind: c.kind,
        updatedAt: toMs(c.updatedAt),
        deleted: c.deleted,
      })),
      budgets: state.budgets ?? [],
      debts: state.debts ?? [],
      shopping: state.shopping ?? [],
    },
    null,
    2,
  );
}

export function parseImportPayload(jsonText: string): {
  familyName?: string;
  txs: Tx[];
  cats: Cat[];
  budgets: Budget[];
  debts: Debt[];
  shopping: ShoppingItem[];
} {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (parsed["app"] !== "gapjyk") {
    throw new Error("Nädogry Gapjyk sinhron faýly");
  }
  const rawTx = Array.isArray(parsed["tx"]) ? (parsed["tx"] as Array<Record<string, unknown>>) : [];
  const rawCat = Array.isArray(parsed["cat"])
    ? (parsed["cat"] as Array<Record<string, unknown>>)
    : [];
  const txs = rawTx.map(parseIncomingTx).filter((x): x is Tx => x !== null);
  const cats = rawCat.map(parseIncomingCat).filter((x): x is Cat => x !== null);
  const budgets = Array.isArray(parsed["budgets"]) ? (parsed["budgets"] as Budget[]) : [];
  const debts = Array.isArray(parsed["debts"]) ? (parsed["debts"] as Debt[]) : [];
  const shopping = Array.isArray(parsed["shopping"]) ? (parsed["shopping"] as ShoppingItem[]) : [];
  const familyName =
    typeof parsed["family"] === "string" && parsed["family"].trim()
      ? parsed["family"].trim()
      : undefined;
  return {
    ...(familyName !== undefined ? { familyName } : {}),
    txs,
    cats,
    budgets,
    debts,
    shopping,
  };
}

export function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function shareJsonFile(
  filename: string,
  content: string,
): Promise<"shared" | "downloaded" | "cancelled"> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    const txtName = filename.replace(/\.json$/i, ".txt");
    const candidates = [
      new File([content], txtName, { type: "text/plain" }),
      new File([content], filename, { type: "application/json" }),
    ];
    for (const file of candidates) {
      const canShareFiles =
        typeof navigator.canShare !== "function" || navigator.canShare({ files: [file] });
      if (!canShareFiles) continue;
      try {
        await navigator.share({
          title: "Gapjyk sinhron faýly",
          text: "Beýleki telefonda Gapjyk → Sazlamalar → Sinhron → Faýl → Faýldan birleşdir arkaly açyň.",
          files: [file],
        });
        return "shared";
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return "cancelled";
        }
        // Try next MIME candidate or download fallback
      }
    }
  }
  downloadJsonFile(filename, content);
  return "downloaded";
}
