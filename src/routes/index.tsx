import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Download,
  HandCoins,
  Home,
  List,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  Settings,
  ShoppingCart,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  type Budget,
  type Cat,
  type Debt,
  type Family,
  type Member,
  type ShoppingItem,
  type Tx,
  type TxType,
  EXPENSE_CATS,
  activeCategories,
  budgetWarnings,
  formatAmount,
  groupBy,
  hasCategory,
  inPeriod,
  parseAmount,
  shoppingSections,
  totals,
} from "@/lib/finance";
import {
  addCategory,
  addTx,
  createFamily,
  deleteTx,
  joinFamily,
  removeCategory,
  signOutCloud,
  syncOfflineSnapshotWithCloud,
  updateTx,
  useFamily,
  useSession,
} from "@/lib/data";
import {
  type OfflineState,
  buildExportJson,
  downloadJsonFile,
  loadOfflineState,
  mergeCategories,
  mergeTransactions,
  parseImportPayload,
  probeLanServer,
  saveOfflineState,
  shareJsonFile,
  subscribeOfflineTabs,
  syncOverLan,
} from "@/lib/offline-sync";
import { Button } from "@/components/ui/button";
import { ApkSyncPreview } from "@/components/apk-sync-preview";
import { DriveSyncConfirmDialog } from "@/components/drive-sync-confirm-dialog";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { type ParsedSyncPayload, useGoogleDriveSync } from "@/hooks/use-drive-sync";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Gapjyk — Maşgala maliýe programmasy" },
      {
        name: "description",
        content:
          "Maşgalaňyzyň girdejilerini, çykdajylaryny, býujetini we söwda sanawyny bir ýerde ýörediň.",
      },
      { property: "og:title", content: "Gapjyk — Maşgala maliýe programmasy" },
      {
        property: "og:description",
        content:
          "Girdeji, çykdajy, býujet, karz-daňys we söwda sanawy — internet we internetsiz sinhron.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AppRoot,
});

const card = "rounded-2xl bg-card p-4 shadow-card";
const input =
  "w-full rounded-xl border bg-card px-3 py-3 text-base outline-none focus:ring-2 focus:ring-ring";
const btn =
  "w-full rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground active:scale-[.98] transition disabled:opacity-50";
const btnGhost =
  "w-full rounded-xl border bg-card px-4 py-3 font-semibold active:scale-[.98] transition";

type Tab = "home" | "list" | "add" | "debts" | "shopping" | "reports" | "settings" | "phone";

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AppErrorBoundary:", error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6 font-sans">
          <div className="w-full max-w-sm space-y-4 rounded-3xl bg-card p-6 text-center shadow-card">
            <h1 className="text-xl font-extrabold text-expense">Ýalňyşlyk ýüze çykdy</h1>
            <p className="text-sm text-muted-foreground">
              Programma garaşylmadyk ýalňyşlyk bilen gabatlaşdy. Täzeden synanyşyň.
            </p>
            <Button
              className="w-full"
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              Täzeden açmak
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

function AppRoot() {
  return (
    <AppErrorBoundary>
      <GapjykApp />
    </AppErrorBoundary>
  );
}

// ---------- Bitewi Gapjyk programmasy (offline-ilki + Drive / Bulut / Wi-Fi / Faýl) ----------
function GapjykApp() {
  const { authReady, user: cloudUser } = useSession();
  const online = useOnlineStatus();
  const [state, setState] = useState<OfflineState>(() => loadOfflineState());
  const [tab, setTab] = useState<Tab>("home");
  const [editing, setEditing] = useState<Tx | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    kind: "ok" | "err" | "info";
    text: string;
  } | null>(null);
  const [lanConnected, setLanConnected] = useState(false);
  const [lanConnectedAddr, setLanConnectedAddr] = useState<string | null>(null);
  const [lanConnectGuide, setLanConnectGuide] = useState<"hotspot" | "router" | null>(null);
  const driveSync = useGoogleDriveSync(Boolean(cloudUser));
  const familyQuery = useFamily(cloudUser?.uid ?? "", Boolean(authReady && cloudUser));
  const syncedFamilyRef = useRef<string | null>(null);
  const autoCloudJoinedRef = useRef(false);
  const autoLanSyncedRef = useRef(false);

  useEffect(() => {
    setState(loadOfflineState());
    return subscribeOfflineTabs((external) => {
      setState(external);
    });
  }, []);

  const updateState = useCallback((updater: (prev: OfflineState) => OfflineState) => {
    setState((prev) => {
      const next = updater(prev);
      saveOfflineState(next);
      return next;
    });
  }, []);

  const activeCloudFamily = familyQuery.data ?? null;

  const family: Family = useMemo(
    () => ({
      id: activeCloudFamily?.family.id ?? "local",
      name: activeCloudFamily?.family.name ?? state.familyName,
      joinCode: activeCloudFamily?.family.joinCode ?? state.serverPairCode,
    }),
    [activeCloudFamily, state.familyName, state.serverPairCode],
  );
  const member: Member = useMemo(
    () => ({
      id: activeCloudFamily?.me.id ?? "local-me",
      userId: cloudUser?.uid ?? state.deviceId,
      name: activeCloudFamily?.me.name ?? state.memberName,
    }),
    [activeCloudFamily, cloudUser?.uid, state.deviceId, state.memberName],
  );

  const visibleTxs = useMemo(() => state.txs.filter((t) => !t.deleted), [state.txs]);

  const allMembers: Member[] = useMemo(() => {
    const map = new Map<string, Member>();
    map.set(member.name, member);
    for (const m of activeCloudFamily?.members ?? []) {
      map.set(m.name, m);
    }
    for (const t of visibleTxs) {
      if (t.member && !map.has(t.member)) {
        map.set(t.member, { id: `m-${t.member}`, userId: t.member, name: t.member });
      }
    }
    return [...map.values()];
  }, [activeCloudFamily?.members, member, visibleTxs]);

  useEffect(() => {
    const fam = activeCloudFamily?.family;
    if (!fam) {
      if (
        authReady &&
        cloudUser &&
        online &&
        !familyQuery.isLoading &&
        state.setupDone &&
        !autoCloudJoinedRef.current
      ) {
        autoCloudJoinedRef.current = true;
        if (state.role === "client" && /^\d{6}$/.test(state.pairCode)) {
          void joinFamily(state.pairCode, state.memberName || "2-nji telefon").catch(() => {});
        } else if (state.role === "server" && state.familyName.trim()) {
          void createFamily(
            state.familyName,
            state.memberName || "1-nji telefon",
            state.serverPairCode,
          ).catch(() => {});
        }
      }
      return;
    }
    if (
      fam.joinCode &&
      (state.pairCode !== fam.joinCode || state.serverPairCode !== fam.joinCode)
    ) {
      updateState((prev) => ({
        ...prev,
        pairCode: prev.pairCode || fam.joinCode,
        serverPairCode: fam.joinCode,
      }));
    }
    if (!online || syncedFamilyRef.current === fam.id) return;
    syncedFamilyRef.current = fam.id;
    const snap = loadOfflineState();
    void syncOfflineSnapshotWithCloud(snap.txs, snap.cats, snap.memberName).then((res) => {
      if (!res.ok) return;
      updateState((prev) => ({
        ...prev,
        familyName: res.familyName || prev.familyName,
        txs: mergeTransactions(prev.txs, res.cloudTxs).merged,
        cats: mergeCategories(prev.cats, res.cloudCats).merged,
        lastCloudSync: Date.now(),
      }));
    });
  }, [
    activeCloudFamily?.family,
    authReady,
    cloudUser,
    familyQuery.isLoading,
    online,
    state.familyName,
    state.memberName,
    state.pairCode,
    state.role,
    state.serverPairCode,
    state.setupDone,
    updateState,
  ]);

  const addCat = (kind: TxType, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const id = `${kind}-${clean}`;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    updateState((prev) => ({
      ...prev,
      cats: [
        ...prev.cats.filter(
          (c) => !(c.kind === kind && c.name.toLowerCase() === clean.toLowerCase()),
        ),
        { id, kind, name: clean, deleted: false, updatedAt: nowIso },
      ],
    }));
    if (activeCloudFamily && online) {
      void addCategory(activeCloudFamily.family.id, kind, clean, nowMs, false).catch(() => {});
    }
  };

  const mergeLocalPayloads = useCallback(
    (payloads: ParsedSyncPayload[], stampField: "lastFileSync" | "lastCloudSync") => {
      let txChanged = 0;
      let catChanged = 0;
      updateState((prev) => {
        let nextTxs = prev.txs;
        let nextCats = prev.cats;
        let nextFam = prev.familyName;
        const budgetMap = new Map(prev.budgets.map((b) => [b.id, b]));
        const debtMap = new Map(prev.debts.map((d) => [d.id, d]));
        const shopMap = new Map(prev.shopping.map((i) => [i.id, i]));

        for (const parsed of payloads) {
          const txM = mergeTransactions(nextTxs, parsed.txs);
          const catM = mergeCategories(nextCats, parsed.cats);
          nextTxs = txM.merged;
          nextCats = catM.merged;
          txChanged += txM.changed;
          catChanged += catM.changed;
          if (parsed.familyName) nextFam = parsed.familyName;
          for (const b of parsed.budgets) {
            if (b && b.id && b.category && b.monthlyLimit > 0) budgetMap.set(b.id, b);
          }
          for (const d of parsed.debts) {
            if (d && d.id && d.person && d.amount > 0) debtMap.set(d.id, d);
          }
          for (const i of parsed.shopping) {
            if (i && i.id && i.name) shopMap.set(i.id, i);
          }
        }

        return {
          ...prev,
          familyName: nextFam,
          txs: nextTxs,
          cats: nextCats,
          budgets: [...budgetMap.values()],
          debts: [...debtMap.values()],
          shopping: [...shopMap.values()],
          [stampField]: Date.now(),
        };
      });
      return { txChanged, catChanged };
    },
    [updateState],
  );

  const handleDriveConnect = async () => {
    const res = await driveSync.connectDrive();
    setSyncStatus({ kind: res.ok ? "ok" : "err", text: res.message });
  };

  const handleCloudFamilySync = async () => {
    if (!online) {
      setSyncStatus({ kind: "err", text: "Bulut sinhrony üçin internet gerek." });
      return;
    }
    setSyncing(true);
    try {
      const res = await syncOfflineSnapshotWithCloud(state.txs, state.cats, member.name);
      if (!res.ok) {
        setSyncStatus({ kind: "err", text: res.message });
        return;
      }
      const txM = mergeTransactions(state.txs, res.cloudTxs);
      const catM = mergeCategories(state.cats, res.cloudCats);
      updateState((prev) => ({
        ...prev,
        familyName: res.familyName || prev.familyName,
        txs: txM.merged,
        cats: catM.merged,
        lastCloudSync: Date.now(),
      }));
      setSyncStatus({
        kind: "ok",
        text: `Maşgala buluty deňleşdirildi: ${res.sentTx} iberildi, ${txM.changed} täzelendi.`,
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateCloudFamily = async (familyName: string, memberName: string) => {
    try {
      await createFamily(familyName, memberName, state.serverPairCode);
      const res = await syncOfflineSnapshotWithCloud(state.txs, state.cats, memberName);
      if (res.ok) {
        updateState((prev) => ({
          ...prev,
          familyName: res.familyName || familyName,
          memberName,
          txs: mergeTransactions(prev.txs, res.cloudTxs).merged,
          cats: mergeCategories(prev.cats, res.cloudCats).merged,
          lastCloudSync: Date.now(),
        }));
      }
      setSyncStatus({ kind: "ok", text: "Maşgala buluty döredildi we ýazgylar deňleşdirildi." });
    } catch {
      setSyncStatus({ kind: "err", text: "Maşgala döredip bolmady, gaýtadan synanyşyň." });
    }
  };

  const handleJoinCloudFamily = async (code: string, memberName: string) => {
    try {
      await joinFamily(code, memberName);
      const res = await syncOfflineSnapshotWithCloud(state.txs, state.cats, memberName);
      if (res.ok) {
        updateState((prev) => ({
          ...prev,
          familyName: res.familyName || prev.familyName,
          memberName,
          txs: mergeTransactions(prev.txs, res.cloudTxs).merged,
          cats: mergeCategories(prev.cats, res.cloudCats).merged,
          lastCloudSync: Date.now(),
        }));
      }
      setSyncStatus({ kind: "ok", text: "Maşgala bulutyna goşuldyňyz we ýazgylar birleşdirildi." });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setSyncStatus({
        kind: "err",
        text:
          msg === "bad_code"
            ? "Kod nädogry. Maşgalany döredenden dogry 6 sanly kody soraň."
            : "Maşgala goşulyp bolmady, gaýtadan synanyşyň.",
      });
    }
  };

  const handleCloudSignOut = async () => {
    syncedFamilyRef.current = null;
    await signOutCloud();
    setSyncStatus({ kind: "info", text: "Google hasabyndan çykyldy." });
  };

  const handleSyncNow = useCallback(
    async (overrideState?: OfflineState) => {
      if (syncing) return;
      const cur = overrideState ?? state;
      setSyncing(true);
      setSyncStatus({ kind: "info", text: "Sinhronlaşýar…" });
      try {
        const notes: string[] = [];
        let hasError = false;

        if (cur.wifiOn || cur.hotspotOn) {
          if (cur.role === "client") {
            const lanRes = await syncOverLan(cur, activeCloudFamily?.family.joinCode);
            if (lanRes.ok && lanRes.nextState) {
              setState(lanRes.nextState);
              setLanConnected(true);
              setLanConnectGuide(null);
              notes.push(lanRes.message);
            } else {
              hasError = true;
              setLanConnected(false);
              notes.push(lanRes.message);
            }
          } else {
            notes.push(
              cur.serverRunning
                ? "A — Serwer: Android APK-da ýerli serwer açyk bolmaly. Brauzerden geçirmek üçin «Faýl» bölümini ulanyň."
                : "Ýerli serwer ýapyk.",
            );
          }
        } else {
          hasError = true;
          notes.push("Wi-Fi ýa-da Hotspot usulyny açyň.");
        }

        setSyncStatus({
          kind: hasError ? "err" : "ok",
          text: notes.join(" · "),
        });
      } finally {
        setSyncing(false);
      }
    },
    [activeCloudFamily?.family.joinCode, state, syncing],
  );

  const checkLanAndAutoSync = useCallback(
    async (targetState?: OfflineState, forceAutoSync = false) => {
      const cur = targetState ?? state;
      if (!cur.wifiOn && !cur.hotspotOn) {
        setLanConnected(false);
        setLanConnectedAddr(null);
        return false;
      }
      const probe = await probeLanServer(cur);
      setLanConnected(probe.connected);
      setLanConnectedAddr(probe.addr ?? null);
      if (probe.connected) {
        setLanConnectGuide(null);
        if (cur.role === "client" && (forceAutoSync || !autoLanSyncedRef.current)) {
          autoLanSyncedRef.current = true;
          await handleSyncNow(cur);
        }
      }
      return probe.connected;
    },
    [handleSyncNow, state],
  );

  useEffect(() => {
    if ((tab !== "settings" && tab !== "phone") || (!state.wifiOn && !state.hotspotOn)) return;
    void checkLanAndAutoSync();
    const onReturn = () => {
      if (document.visibilityState === "visible") {
        void checkLanAndAutoSync(undefined, Boolean(lanConnectGuide));
      }
    };
    const onNetChange = () => {
      void checkLanAndAutoSync(undefined, true);
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onNetChange);
    const navConn = (navigator as Navigator & { connection?: EventTarget }).connection;
    navConn?.addEventListener?.("change", onNetChange);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onNetChange);
      navConn?.removeEventListener?.("change", onNetChange);
    };
  }, [checkLanAndAutoSync, lanConnectGuide, state.hotspotOn, state.wifiOn, tab]);

  const handleConnectLanNetwork = (kind: "hotspot" | "router") => {
    const nextState: OfflineState = {
      ...state,
      role: "client",
      hotspotOn: kind === "hotspot" ? true : state.hotspotOn,
      wifiOn: kind === "router" ? true : state.wifiOn,
    };
    saveOfflineState(nextState);
    setState(nextState);
    setLanConnectGuide(kind);
    void checkLanAndAutoSync(nextState, true).then((connected) => {
      if (!connected) {
        setSyncStatus({
          kind: "info",
          text:
            kind === "hotspot"
              ? "Telefonyň Wi-Fi bölüminden Hotspoty saýlaň — baglananyňyzdan soň awtomat sinhron ediler."
              : "Telefonyň Wi-Fi bölüminden routeri saýlaň — baglananyňyzdan soň awtomat sinhron ediler.",
        });
      }
    });
  };

  const makeExportName = () =>
    `gapjyk-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;

  const exportPayload = useCallback(
    () =>
      buildExportJson({
        familyName: state.familyName,
        memberName: state.memberName,
        txs: state.txs,
        cats: state.cats,
        budgets: state.budgets,
        debts: state.debts,
        shopping: state.shopping,
      }),
    [state],
  );

  const handleExportShare = async () => {
    try {
      const modeRes = await shareJsonFile(makeExportName(), exportPayload());
      if (modeRes === "cancelled") {
        setSyncStatus({ kind: "info", text: "Paýlaşmak ýatyryldy." });
        return;
      }
      setSyncStatus({
        kind: "ok",
        text:
          modeRes === "shared"
            ? "Sinhron faýly paýlaşyldy."
            : "Faýl telefona ýüklenildi — ony Quick Share, Bluetooth ýa-da Telegram bilen iberiň.",
      });
    } catch {
      setSyncStatus({ kind: "err", text: "Faýly iberip bolmady." });
    }
  };

  const handleExportDownload = () => {
    downloadJsonFile(makeExportName(), exportPayload());
    setSyncStatus({
      kind: "ok",
      text: "Sinhron faýly telefona saklandy.",
    });
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseImportPayload(text);
      const { txChanged, catChanged } = mergeLocalPayloads([parsed], "lastFileSync");
      setSyncStatus({
        kind: "ok",
        text: `Faýl birleşdirildi: ${txChanged} amal, ${catChanged} kategoriýa täzelendi.`,
      });
    } catch {
      setSyncStatus({
        kind: "err",
        text: "Faýl nädogry. Diňe Gapjyk JSON faýlyny saýlaň.",
      });
    }
  };

  const handleConfirmFirstPhone = async (familyName: string, memberName: string) => {
    const cleanFam = familyName.trim() || "Gapjyk";
    const cleanMem = memberName.trim() || "1-nji telefon";
    const pair = /^\d{6}$/.test(state.serverPairCode)
      ? state.serverPairCode
      : String(Math.floor(100000 + Math.random() * 900000));
    updateState((prev) => ({
      ...prev,
      setupDone: true,
      role: "server",
      familyName: cleanFam,
      memberName: cleanMem,
      serverPairCode: pair,
      pairCode: pair,
      serverRunning: true,
      wifiOn: true,
      hotspotOn: true,
    }));
    if (cloudUser && online && !activeCloudFamily) {
      await createFamily(cleanFam, cleanMem, pair).catch(() => {});
    }
    setTab("home");
  };

  const handleConfirmSecondPhone = async (code: string) => {
    const cleanCode = code.replace(/\D/g, "").slice(0, 6);
    const demoIds = new Set(["salary", "food", "car"]);
    const nextMember =
      state.memberName && state.memberName !== "Merdan" ? state.memberName : "2-nji telefon";
    updateState((prev) => ({
      ...prev,
      setupDone: true,
      role: "client",
      pairCode: cleanCode,
      serverPairCode: cleanCode,
      memberName:
        prev.memberName && prev.memberName !== "Merdan" ? prev.memberName : "2-nji telefon",
      wifiOn: true,
      hotspotOn: true,
      txs: prev.txs.every((t) => demoIds.has(t.id)) ? [] : prev.txs,
    }));
    if (cloudUser && online && !activeCloudFamily) {
      await joinFamily(cleanCode, nextMember).catch(() => {});
    }
    setTab("home");
  };

  if (!state.setupDone) {
    return (
      <PhoneSetupGate
        initialFamilyName={state.familyName}
        initialMemberName={state.memberName === "Merdan" ? "" : state.memberName}
        initialPairCode={state.pairCode}
        onConfirmFirstPhone={handleConfirmFirstPhone}
        onConfirmSecondPhone={handleConfirmSecondPhone}
      />
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col bg-background font-sans text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-lg font-extrabold text-primary whitespace-nowrap">Gapjyk</span>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            · {online ? "Onlaýn" : "Internetsiz"}
          </span>
        </div>
        <Button
          variant={tab === "phone" ? "secondary" : "ghost"}
          size="sm"
          className="shrink-0 whitespace-nowrap"
          onClick={() => setTab("phone")}
        >
          <Smartphone className="h-4 w-4" />{" "}
          {state.role === "server" ? "1-nji telefon" : "2-nji telefon"}
        </Button>
      </header>

      <main className="flex-1 px-4 pb-28 pt-5">
        {tab === "home" && (
          <HomeView
            txs={visibleTxs}
            budgets={state.budgets}
            family={family}
            me={member}
            goSettings={() => setTab("settings")}
          />
        )}
        {tab === "list" && (
          <ListView
            txs={visibleTxs}
            members={allMembers}
            onEdit={(t) => {
              setEditing(t);
              setTab("add");
            }}
            onDelete={(t) => {
              const nowMs = Date.now();
              const nowIso = new Date(nowMs).toISOString();
              updateState((prev) => ({
                ...prev,
                txs: prev.txs.map((r) =>
                  r.id === t.id ? { ...r, deleted: true, updatedAt: nowIso } : r,
                ),
              }));
              if (activeCloudFamily && online) {
                void deleteTx(activeCloudFamily.family.id, t.id).catch(() => {});
              }
            }}
          />
        )}
        {tab === "add" && (
          <AddView
            editing={editing}
            cats={state.cats}
            onSave={(t) => {
              const nowMs = Date.now();
              const nowIso = new Date(nowMs).toISOString();
              const saved: Tx = {
                ...t,
                id: editing?.id ?? crypto.randomUUID(),
                member: editing?.member ?? member.name,
                updatedAt: nowIso,
                deleted: false,
              };
              updateState((prev) => ({
                ...prev,
                txs: [saved, ...prev.txs.filter((r) => r.id !== saved.id)],
              }));
              if (activeCloudFamily && cloudUser && online) {
                if (editing) {
                  void updateTx(activeCloudFamily.family.id, editing.id, t).catch(() => {});
                } else {
                  void addTx(activeCloudFamily.family.id, cloudUser.uid, saved.member, {
                    ...t,
                    id: saved.id,
                    updatedAtMs: nowMs,
                  }).catch(() => {});
                }
              }
              if (!hasCategory(activeCategories(state.cats, t.type), t.category)) {
                addCat(t.type, t.category);
              }
              setEditing(null);
              setTab("list");
            }}
          />
        )}
        {tab === "debts" && (
          <DebtsView
            debts={state.debts}
            onAdd={(d) => {
              const item: Debt = {
                id: crypto.randomUUID(),
                direction: d.direction,
                person: d.person,
                amount: d.amount,
                note: d.note,
                member: state.memberName,
                settled: false,
                createdAt: new Date().toISOString(),
              };
              updateState((prev) => ({ ...prev, debts: [item, ...prev.debts] }));
            }}
            onSettle={(id, settled) =>
              updateState((prev) => ({
                ...prev,
                debts: prev.debts.map((d) => (d.id === id ? { ...d, settled } : d)),
              }))
            }
            onDelete={(id) =>
              updateState((prev) => ({
                ...prev,
                debts: prev.debts.filter((d) => d.id !== id),
              }))
            }
          />
        )}
        {tab === "shopping" && (
          <ShoppingView
            items={state.shopping}
            onAdd={(name, note) => {
              const item: ShoppingItem = {
                id: crypto.randomUUID(),
                name,
                note,
                member: state.memberName,
                bought: false,
                createdAt: new Date().toISOString(),
                boughtAt: null,
              };
              updateState((prev) => ({
                ...prev,
                shopping: [item, ...prev.shopping],
              }));
            }}
            onToggle={(id, bought) =>
              updateState((prev) => ({
                ...prev,
                shopping: prev.shopping.map((i) =>
                  i.id === id
                    ? {
                        ...i,
                        bought,
                        boughtAt: bought ? new Date().toISOString() : null,
                      }
                    : i,
                ),
              }))
            }
            onDelete={(id) =>
              updateState((prev) => ({
                ...prev,
                shopping: prev.shopping.filter((i) => i.id !== id),
              }))
            }
            onClear={() =>
              updateState((prev) => ({
                ...prev,
                shopping: prev.shopping.filter((i) => !i.bought),
              }))
            }
          />
        )}
        {tab === "reports" && (
          <ReportsView txs={visibleTxs} budgets={state.budgets} familyName={family.name} />
        )}
        {tab === "settings" && (
          <div className="space-y-4">
            <SettingsView
              family={family}
              members={allMembers}
              budgets={state.budgets}
              txs={visibleTxs}
              cats={state.cats}
              syncPanel={
                <ApkSyncPreview
                  state={state}
                  onUpdateState={updateState}
                  onSyncNow={handleSyncNow}
                  syncing={syncing}
                  syncStatus={syncStatus}
                  cloudUserEmail={cloudUser?.email ?? null}
                  cloudFamily={
                    activeCloudFamily
                      ? {
                          family: activeCloudFamily.family,
                          members: activeCloudFamily.members,
                        }
                      : null
                  }
                  cloudFamilyLoading={Boolean(cloudUser && familyQuery.isLoading)}
                  onCloudSignOut={handleCloudSignOut}
                  onCloudFamilySync={handleCloudFamilySync}
                  onCreateCloudFamily={handleCreateCloudFamily}
                  onJoinCloudFamily={handleJoinCloudFamily}
                  driveConnected={driveSync.driveConnected}
                  driveFiles={driveSync.driveFiles}
                  driveLoading={driveSync.driveLoading}
                  driveNeedsReauth={driveSync.driveNeedsReauth}
                  onDriveConnect={handleDriveConnect}
                  onDriveRefreshFiles={async () => {
                    await driveSync.refreshDriveFiles();
                  }}
                  onDriveSyncStart={async () => {
                    const prep = await driveSync.prepareDriveSync();
                    if (!prep.ok) {
                      setSyncStatus({ kind: "err", text: prep.message });
                    }
                  }}
                  onDriveUploadStart={() => {
                    const prep = driveSync.prepareDriveUpload();
                    if (!prep.ok && prep.message) {
                      setSyncStatus({ kind: "err", text: prep.message });
                    }
                  }}
                  onExportShare={handleExportShare}
                  onExportDownload={handleExportDownload}
                  onImportFile={handleImportFile}
                  lanConnected={lanConnected}
                  lanConnectedAddr={lanConnectedAddr}
                  lanConnectGuide={lanConnectGuide}
                  onConnectLanNetwork={handleConnectLanNetwork}
                />
              }
              onUpdateLocalProfile={(familyName, memberName) =>
                updateState((prev) => ({
                  ...prev,
                  familyName: familyName.trim() || prev.familyName,
                  memberName: memberName.trim() || prev.memberName,
                }))
              }
              onSetBudget={(category, monthlyLimit) =>
                updateState((prev) => ({
                  ...prev,
                  budgets: [
                    ...prev.budgets.filter((b) => b.category !== category),
                    { id: category, category, monthlyLimit },
                  ],
                }))
              }
              onRemoveBudget={(id) =>
                updateState((prev) => ({
                  ...prev,
                  budgets: prev.budgets.filter((b) => b.id !== id),
                }))
              }
              onAddCat={addCat}
              onRemoveCat={(id) => {
                const nowIso = new Date().toISOString();
                updateState((prev) => ({
                  ...prev,
                  cats: prev.cats.map((c) =>
                    c.id === id ? { ...c, deleted: true, updatedAt: nowIso } : c,
                  ),
                }));
                if (activeCloudFamily && online) {
                  void removeCategory(activeCloudFamily.family.id, id).catch(() => {});
                }
              }}
            />
          </div>
        )}
        {tab === "phone" && (
          <PhoneRoleView
            state={state}
            syncing={syncing}
            syncStatus={syncStatus}
            cloudSignedIn={Boolean(cloudUser)}
            cloudFamily={activeCloudFamily}
            cloudFamilyLoading={Boolean(cloudUser && familyQuery.isLoading)}
            driveLoading={driveSync.driveLoading}
            lanConnected={lanConnected}
            lanConnectedAddr={lanConnectedAddr}
            lanConnectGuide={lanConnectGuide}
            onUpdateState={updateState}
            onDriveConnect={handleDriveConnect}
            onCreateCloudFamily={handleCreateCloudFamily}
            onJoinCloudFamily={handleJoinCloudFamily}
            onConnectLanNetwork={handleConnectLanNetwork}
            onSyncNow={handleSyncNow}
            onGoHome={() => setTab("home")}
            onGoSettings={() => setTab("settings")}
          />
        )}
      </main>

      <nav
        aria-label="Programma bölümleri"
        className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-lg border-t bg-card/95 backdrop-blur"
      >
        <div className="grid grid-cols-6">
          {(
            [
              ["home", Home, "Baş"],
              ["list", List, "Amallar"],
              ["add", PlusCircle, "Goşmak"],
              ["debts", HandCoins, "Karz"],
              ["shopping", ShoppingCart, "Söwda"],
              ["reports", BarChart3, "Hasabat"],
            ] as const
          ).map(([key, Icon, label]) => (
            <Button
              key={key}
              variant="ghost"
              aria-current={tab === key ? "page" : undefined}
              className={`h-auto flex-col gap-1 px-0 py-3 text-[10px] font-semibold ${
                tab === key ? "text-primary" : "text-muted-foreground"
              }`}
              onClick={() => {
                if (key === "add") setEditing(null);
                setTab(key);
              }}
            >
              <Icon className={key === "add" ? "h-6 w-6" : "h-5 w-5"} />
              {label}
            </Button>
          ))}
        </div>
      </nav>

      <DriveSyncConfirmDialog
        open={Boolean(driveSync.confirmPending)}
        pending={driveSync.confirmPending}
        busy={driveSync.confirmBusy}
        onChangePending={(next) => driveSync.setConfirmPending(next)}
        onCancel={() => driveSync.setConfirmPending(null)}
        onConfirm={() => {
          void driveSync
            .executeConfirmedDriveAction({
              getExportJson: exportPayload,
              onMergePayloads: async (payloads) => {
                const { txChanged } = mergeLocalPayloads(payloads, "lastCloudSync");
                return { mergedTxCount: txChanged };
              },
            })
            .then((res) => {
              setSyncStatus({
                kind: res.ok ? "ok" : "err",
                text: res.message,
              });
            });
        }}
      />
    </div>
  );
}

// ---------- Baş sahypa ----------
function TxRow({ t, children }: { t: Tx; children?: ReactNode }) {
  const inc = t.type === "income";
  return (
    <div className="flex items-center gap-3 py-3">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
          inc ? "bg-income/15 text-income" : "bg-expense/15 text-expense"
        }`}
      >
        {inc ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{t.category}</div>
        <div className="truncate text-xs text-muted-foreground">
          {new Date(t.date).toLocaleDateString("ru-RU")} · {t.member}
          {t.note ? ` · ${t.note}` : ""}
        </div>
      </div>
      <div className={`font-bold tabular-nums ${inc ? "text-income" : "text-expense"}`}>
        {inc ? "+" : "−"}
        {formatAmount(t.amount)}
      </div>
      {children}
    </div>
  );
}

function HomeView({
  txs,
  budgets,
  family,
  me,
  goSettings,
}: {
  txs: Tx[];
  budgets: Budget[];
  family: Family;
  me: Member;
  goSettings: () => void;
}) {
  const all = totals(txs),
    today = totals(inPeriod(txs, "day")),
    month = totals(inPeriod(txs, "month"));
  const recent = txs.slice(0, 5);
  const warns = budgetWarnings(txs, budgets);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-muted-foreground">Salam, {me.name}</div>
          <h1 className="text-xl font-extrabold">{family.name} maşgalasy</h1>
        </div>
        <Button
          variant="ghost"
          aria-label="Sazlamalar"
          onClick={goSettings}
          className="h-11 w-11 rounded-full bg-card p-0 shadow-card"
        >
          <Settings className="h-5 w-5 text-muted-foreground" />
        </Button>
      </div>
      <div className="rounded-3xl bg-hero p-5 text-primary-foreground shadow-card">
        <div className="text-sm opacity-80">Umumy balans</div>
        <div className="mt-1 text-3xl font-extrabold tabular-nums">{formatAmount(all.balance)}</div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="opacity-70">Jemi girdeji</div>
            <div className="font-bold tabular-nums">{formatAmount(all.income)}</div>
          </div>
          <div>
            <div className="opacity-70">Jemi çykdajy</div>
            <div className="font-bold tabular-nums">{formatAmount(all.expense)}</div>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className={card}>
          <div className="text-[11px] text-muted-foreground">Şu gün çykdajy</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-expense">
            {formatAmount(today.expense)}
          </div>
        </div>
        <div className={card}>
          <div className="text-[11px] text-muted-foreground">Aýyň girdejisi</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-income">
            {formatAmount(month.income)}
          </div>
        </div>
        <div className={card}>
          <div className="text-[11px] text-muted-foreground">Aýyň çykdajysy</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-expense">
            {formatAmount(month.expense)}
          </div>
        </div>
      </div>
      {warns.map(({ b, used }) => {
        const over = used > b.monthlyLimit;
        return (
          <div
            key={b.id}
            className={`rounded-2xl p-3 text-sm font-semibold ${
              over ? "bg-expense/15 text-expense" : "bg-warning/15 text-warning"
            }`}
          >
            {over
              ? `“${b.category}” býujeti aşdy: ${formatAmount(used)} / ${formatAmount(b.monthlyLimit)}`
              : `“${b.category}” býujetiniň 80%-den geçdiňiz: ${formatAmount(used)} / ${formatAmount(b.monthlyLimit)}`}
          </div>
        );
      })}
      <div className={card}>
        <h2 className="font-bold">Soňky amallar</h2>
        {recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Heniz amal ýok. “Goşmak” düwmesine basyň.
          </p>
        ) : (
          <div className="divide-y">
            {recent.map((t) => (
              <TxRow key={t.id} t={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Amallar ----------
function ListView({
  txs,
  members,
  onEdit,
  onDelete,
}: {
  txs: Tx[];
  members: Member[];
  onEdit: (t: Tx) => void;
  onDelete: (t: Tx) => void;
}) {
  const [type, setType] = useState<"all" | TxType>("all");
  const [cat, setCat] = useState("");
  const [member, setMember] = useState("");
  const [date, setDate] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const list = txs.filter(
    (t) =>
      (type === "all" || t.type === type) &&
      (!cat || t.category === cat) &&
      (!member || t.member === member) &&
      (!date || t.date.slice(0, 10) === date),
  );
  const cats = [...new Set(txs.map((t) => t.category))];
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-extrabold">Amallar</h1>
      <div className="flex gap-2">
        {(["all", "income", "expense"] as const).map((k) => (
          <Button
            variant="ghost"
            key={k}
            onClick={() => setType(k)}
            className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
              type === k
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground"
            }`}
          >
            {k === "all" ? "Hemmesi" : k === "income" ? "Girdeji" : "Çykdajy"}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <input
          type="date"
          className={`${input} py-2 text-sm`}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <select
          className={`${input} py-2 text-sm`}
          value={cat}
          onChange={(e) => setCat(e.target.value)}
        >
          <option value="">Kategoriýa</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          className={`${input} py-2 text-sm`}
          value={member}
          onChange={(e) => setMember(e.target.value)}
        >
          <option value="">Agza</option>
          {members.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className={`${card} divide-y`}>
        {list.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Amal tapylmady</p>
        ) : (
          list.map((t) => (
            <TxRow key={t.id} t={t}>
              <div className="flex flex-col gap-1">
                <Button
                  variant="ghost"
                  aria-label="Üýtget"
                  onClick={() => onEdit(t)}
                  className="text-muted-foreground"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                {confirmId === t.id ? (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setConfirmId(null);
                        onDelete(t);
                      }}
                    >
                      Poz
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                      Ýatyr
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    aria-label="Poz"
                    onClick={() => setConfirmId(t.id)}
                    className="text-expense"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </TxRow>
          ))
        )}
      </div>
    </div>
  );
}

// ---------- Amal goşmak ----------
function AddView({
  editing,
  cats,
  onSave,
}: {
  editing: Tx | null;
  cats: Cat[];
  onSave: (t: {
    type: TxType;
    amount: number;
    category: string;
    note: string;
    date: string;
  }) => void;
}) {
  const [type, setType] = useState<TxType>(editing?.type ?? "expense");
  const [amount, setAmount] = useState(
    editing ? (editing.amount / 100).toFixed(2).replace(".", ",") : "",
  );
  const [category, setCategory] = useState(editing?.category ?? "");
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState(editing?.note ?? "");
  const [date, setDate] = useState(
    editing ? editing.date.slice(0, 10) : new Date().toISOString().slice(0, 10),
  );
  const [err, setErr] = useState("");
  const catsForType = activeCategories(cats, type);
  const chips =
    editing?.type === type && editing.category && !hasCategory(catsForType, editing.category)
      ? [editing.category, ...catsForType]
      : catsForType;
  const chosen = category || custom.trim();

  const save = () => {
    const a = parseAmount(amount);
    if (!a) return setErr("Möçberi dogry ýazyň (mysal: 125,50)");
    if (!chosen) return setErr("Kategoriýa saýlaň ýa-da ýazyň");
    if (!date) return setErr("Sene saýlaň");
    onSave({
      type,
      amount: a,
      category: chosen,
      note: note.trim(),
      date: new Date(date + "T12:00:00").toISOString(),
    });
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">{editing ? "Amaly üýtgetmek" : "Täze amal"}</h1>
      <div className="flex gap-2">
        {(["expense", "income"] as const).map((k) => (
          <Button
            variant="ghost"
            key={k}
            onClick={() => {
              setType(k);
              setCategory("");
            }}
            className={`flex-1 rounded-xl py-3 font-bold ${
              type === k
                ? k === "expense"
                  ? "bg-expense text-primary-foreground"
                  : "bg-income text-primary-foreground"
                : "bg-secondary text-secondary-foreground"
            }`}
          >
            {k === "expense" ? "Çykdajy" : "Girdeji"}
          </Button>
        ))}
      </div>
      <div className={card}>
        <label className="text-xs font-semibold text-muted-foreground">Möçber (TMT)</label>
        <input
          className="mt-1 w-full bg-transparent text-3xl font-extrabold tabular-nums outline-none"
          placeholder="0,00"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className={card}>
        <label className="text-xs font-semibold text-muted-foreground">Kategoriýa</label>
        <div className="mt-2 flex flex-wrap gap-2">
          {chips.map((c) => (
            <Button
              variant="ghost"
              key={c}
              onClick={() => {
                setCategory(c);
                setCustom("");
              }}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                category === c
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              {c}
            </Button>
          ))}
        </div>
        <input
          className={`${input} mt-3 py-2 text-sm`}
          placeholder="Ýa-da öz kategoriýaňyzy ýazyň"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            setCategory("");
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className={card}>
          <label className="text-xs font-semibold text-muted-foreground">Sene</label>
          <input
            type="date"
            className="mt-1 w-full bg-transparent outline-none"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className={card}>
          <label className="text-xs font-semibold text-muted-foreground">Bellik</label>
          <input
            className="mt-1 w-full bg-transparent outline-none"
            placeholder="Islege görä"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {err && (
        <p className="rounded-xl bg-expense/15 p-3 text-sm font-semibold text-expense">{err}</p>
      )}
      <Button variant="ghost" className={btn} onClick={save}>
        {editing ? "Saklamak" : "Goşmak"}
      </Button>
    </div>
  );
}

// ---------- Karz-daňys ----------
function DebtsView({
  debts,
  onAdd,
  onSettle,
  onDelete,
}: {
  debts: Debt[];
  onAdd: (d: {
    direction: Debt["direction"];
    person: string;
    amount: number;
    note: string;
  }) => void;
  onSettle: (id: string, settled: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [direction, setDirection] = useState<Debt["direction"]>("borrowed");
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const open = debts.filter((d) => !d.settled);
  const done = debts.filter((d) => d.settled);
  const owed = open.filter((d) => d.direction === "lent").reduce((s, d) => s + d.amount, 0);
  const owe = open.filter((d) => d.direction === "borrowed").reduce((s, d) => s + d.amount, 0);

  const save = () => {
    const a = parseAmount(amount);
    if (!person.trim()) return setErr("Adyny ýazyň");
    if (!a) return setErr("Möçberi dogry ýazyň");
    onAdd({ direction, person: person.trim(), amount: a, note: note.trim() });
    setPerson("");
    setAmount("");
    setNote("");
    setErr("");
    setShowForm(false);
  };

  const Row = ({ d }: { d: Debt }) => (
    <div className="flex items-center gap-3 py-3">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
          d.direction === "lent" ? "bg-income/15 text-income" : "bg-expense/15 text-expense"
        }`}
      >
        <HandCoins className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{d.person}</div>
        <div className="truncate text-xs text-muted-foreground">
          {d.direction === "lent" ? "Biz berdik" : "Biz aldyk"} · {d.member}
          {d.note ? ` · ${d.note}` : ""}
        </div>
      </div>
      <div className="font-bold tabular-nums">{formatAmount(d.amount)}</div>
      <Button
        variant="ghost"
        aria-label="Berildi"
        onClick={() => onSettle(d.id, !d.settled)}
        className={`rounded-full p-1.5 ${
          d.settled ? "bg-income text-primary-foreground" : "bg-secondary text-secondary-foreground"
        }`}
      >
        <Check className="h-4 w-4" />
      </Button>
      {confirmId === d.id ? (
        <Button
          size="sm"
          variant="destructive"
          onClick={() => {
            setConfirmId(null);
            onDelete(d.id);
          }}
        >
          Poz
        </Button>
      ) : (
        <Button
          variant="ghost"
          aria-label="Poz"
          onClick={() => setConfirmId(d.id)}
          className="text-expense"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold">Karz-daňys</h1>
        <Button
          variant="ghost"
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground"
        >
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />} Goşmak
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className={card}>
          <div className="text-[11px] text-muted-foreground">Bize bergiler</div>
          <div className="mt-1 text-sm font-bold text-income">{formatAmount(owed)}</div>
        </div>
        <div className={card}>
          <div className="text-[11px] text-muted-foreground">Biziň bergimiz</div>
          <div className="mt-1 text-sm font-bold text-expense">{formatAmount(owe)}</div>
        </div>
      </div>
      {showForm && (
        <div className={`${card} space-y-3`}>
          <div className="flex gap-2">
            {(["borrowed", "lent"] as const).map((k) => (
              <Button
                variant="ghost"
                key={k}
                onClick={() => setDirection(k)}
                className={`flex-1 rounded-xl py-2 text-sm font-bold ${
                  direction === k
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                {k === "borrowed" ? "Biz aldyk" : "Biz berdik"}
              </Button>
            ))}
          </div>
          <input
            className={input}
            placeholder="Kim? (mysal: Merdan)"
            value={person}
            onChange={(e) => setPerson(e.target.value)}
          />
          <input
            className={input}
            placeholder="Möçber (TMT)"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <input
            className={input}
            placeholder="Bellik (islege görä)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {err && <p className="text-sm font-semibold text-expense">{err}</p>}
          <Button variant="ghost" className={btn} onClick={save}>
            Saklamak
          </Button>
        </div>
      )}
      <div className={card}>
        <h2 className="font-bold">Açyk karzlar</h2>
        {open.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Açyk karz ýok</p>
        ) : (
          <div className="divide-y">
            {open.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </div>
        )}
      </div>
      {done.length > 0 && (
        <div className={card}>
          <h2 className="font-bold text-muted-foreground">Ýapyldy</h2>
          <div className="divide-y opacity-60">
            {done.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Söwda sanawy ----------
function ShoppingView({
  items,
  onAdd,
  onToggle,
  onDelete,
  onClear,
}: {
  items: ShoppingItem[];
  onAdd: (name: string, note: string) => void;
  onToggle: (id: string, bought: boolean) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const { toBuy, bought } = shoppingSections(items);

  const add = () => {
    if (!name.trim()) return;
    onAdd(name.trim(), note.trim());
    setName("");
    setNote("");
  };

  const Row = ({ i }: { i: ShoppingItem }) => (
    <div className="flex items-center gap-3 py-3">
      <Button
        variant="ghost"
        aria-label={i.bought ? "Almaly sanawyna gaýtar" : "Alyndy"}
        aria-pressed={i.bought}
        onClick={() => onToggle(i.id, !i.bought)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${
          i.bought ? "border-income bg-income text-primary-foreground" : "border-muted-foreground"
        }`}
      >
        {i.bought && <Check className="h-4 w-4" />}
      </Button>
      <div className={`min-w-0 flex-1 ${i.bought ? "opacity-50 line-through" : ""}`}>
        <div className="truncate font-semibold">{i.name}</div>
        <div className="truncate text-xs text-muted-foreground">
          {i.member}
          {i.note ? ` · ${i.note}` : ""}
        </div>
      </div>
      <Button
        variant="ghost"
        aria-label="Poz"
        onClick={() => onDelete(i.id)}
        className="text-expense"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Söwda sanawy</h1>
      <div className={`${card} space-y-2`}>
        <input
          className={input}
          placeholder="Näme almaly? (mysal: un 5 kg)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <div className="flex gap-2">
          <input
            className={`${input} py-2 text-sm`}
            placeholder="Bellik (islege görä)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            variant="ghost"
            aria-label="Söwda sanawyna goş"
            onClick={add}
            disabled={!name.trim()}
            className="shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
      <div className={card}>
        <h2 className="font-bold">Almaly ({toBuy.length})</h2>
        {toBuy.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Sanaw boş. Öýe gerek zatlary ýazyň.
          </p>
        ) : (
          <div className="divide-y">
            {toBuy.map((i) => (
              <Row key={i.id} i={i} />
            ))}
          </div>
        )}
      </div>
      {bought.length > 0 && (
        <div className={card}>
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-muted-foreground">Alyndy ({bought.length})</h2>
            {confirmClear ? (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setConfirmClear(false);
                    onClear();
                  }}
                >
                  Tassykla
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
                  Ýatyr
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmClear(true)}
                className="text-xs font-semibold text-expense"
              >
                Hemmesini poz
              </Button>
            )}
          </div>
          <div className="divide-y">
            {bought.map((i) => (
              <Row key={i.id} i={i} />
            ))}
          </div>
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
  const R = 15.9;
  let acc = 0;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0 -rotate-90">
        <circle cx="21" cy="21" r={R} fill="none" stroke="var(--secondary)" strokeWidth="6" />
        {data.map(([label, v], i) => {
          const frac = v / total;
          const el = (
            <circle
              key={label}
              cx="21"
              cy="21"
              r={R}
              fill="none"
              stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
              strokeWidth="6"
              strokeDasharray={`${frac * 100} ${100 - frac * 100}`}
              strokeDashoffset={25 - acc * 100}
            />
          );
          acc += frac;
          return el;
        })}
      </svg>
      <div className="min-w-0 flex-1 space-y-1">
        {data.slice(0, 6).map(([label, v], i) => (
          <div key={label} className="flex items-center gap-2 text-xs">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }}
            />
            <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
            <span className="tabular-nums text-muted-foreground">
              {Math.round((v / total) * 100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function exportExcel(txs: Tx[], familyName: string) {
  const wb = XLSX.utils.book_new();
  const rows = txs.map((t) => ({
    Sene: t.date.slice(0, 10),
    Görnüş: t.type === "income" ? "Girdeji" : "Çykdajy",
    Kategoriýa: t.category,
    "Möçber (TMT)": t.amount / 100,
    Agza: t.member,
    Bellik: t.note,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ws, "Amallar");
  XLSX.writeFile(wb, `gapjyk-${familyName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function ReportsView({
  txs,
  budgets,
  familyName,
}: {
  txs: Tx[];
  budgets: Budget[];
  familyName: string;
}) {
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
    return totals(
      txs.filter((t) => {
        const d = new Date(t.date).getTime();
        return d >= start.getTime() && d <= end.getTime();
      }),
    );
  }, [txs]);
  const diff =
    prevMonth.expense > 0
      ? Math.round(((thisMonth.expense - prevMonth.expense) / prevMonth.expense) * 100)
      : null;

  const monthSpent = new Map<string, number>();
  for (const t of inPeriod(txs, "month")) {
    if (t.type === "expense") {
      monthSpent.set(t.category, (monthSpent.get(t.category) ?? 0) + t.amount);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold">Hasabatlar</h1>
        <Button
          variant="ghost"
          onClick={() => exportExcel(txs, familyName)}
          disabled={txs.length === 0}
          className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          <Download className="h-4 w-4" /> Excel
        </Button>
      </div>
      <div className="flex gap-2">
        {(["week", "month", "year"] as const).map((k) => (
          <Button
            variant="ghost"
            key={k}
            onClick={() => setPeriod(k)}
            className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
              period === k
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-secondary-foreground"
            }`}
          >
            {k === "week" ? "Hepde" : k === "month" ? "Aý" : "Ýyl"}
          </Button>
        ))}
      </div>
      {diff !== null && (
        <div
          className={`rounded-2xl p-3 text-sm font-semibold ${
            diff > 0 ? "bg-expense/15 text-expense" : "bg-income/15 text-income"
          }`}
        >
          Bu aý geçen aýdan {diff > 0 ? `${diff}% köp` : `${-diff}% az`} çykdajy edildi
        </div>
      )}
      <div className={card}>
        <h2 className="font-bold">Çykdajylaryň paýy</h2>
        {byCat.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Bu döwürde çykdajy ýok</p>
        ) : (
          <div className="mt-3">
            <Donut data={byCat} />
          </div>
        )}
      </div>
      <div className={card}>
        <h2 className="font-bold">Kategoriýa boýunça</h2>
        <div className="mt-2 space-y-2">
          {byCat.map(([c, v]) => (
            <div key={c}>
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{c}</span>
                <span className="tabular-nums">{formatAmount(v)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-secondary">
                <div
                  className="h-2 rounded-full bg-expense"
                  style={{ width: `${(v / maxCat) * 100}%` }}
                />
              </div>
            </div>
          ))}
          {byCat.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">Maglumat ýok</p>
          )}
        </div>
      </div>
      <div className={card}>
        <h2 className="font-bold">Agza boýunça</h2>
        <div className="mt-2 space-y-2">
          {byMember.map(([m, v]) => (
            <div key={m}>
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{m}</span>
                <span className={`tabular-nums ${v >= 0 ? "text-income" : "text-expense"}`}>
                  {formatAmount(v)}
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-secondary">
                <div
                  className={`h-2 rounded-full ${v >= 0 ? "bg-income" : "bg-expense"}`}
                  style={{ width: `${(Math.abs(v) / maxMem) * 100}%` }}
                />
              </div>
            </div>
          ))}
          {byMember.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">Maglumat ýok</p>
          )}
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
                    <span className="tabular-nums">
                      {formatAmount(used)} / {formatAmount(b.monthlyLimit)}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-secondary">
                    <div
                      className={`h-2 rounded-full ${
                        used > b.monthlyLimit
                          ? "bg-expense"
                          : pct >= 80
                            ? "bg-warning"
                            : "bg-income"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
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
function SettingsView({
  family,
  members,
  budgets,
  txs,
  cats,
  onSetBudget,
  onRemoveBudget,
  onAddCat,
  onRemoveCat,
  syncPanel,
  onUpdateLocalProfile,
}: {
  family: Family;
  members: Member[];
  budgets: Budget[];
  txs: Tx[];
  cats: Cat[];
  syncPanel: ReactNode;
  onUpdateLocalProfile: (familyName: string, memberName: string) => void;
  onSetBudget: (category: string, limit: number) => void;
  onRemoveBudget: (id: string) => void;
  onAddCat: (kind: TxType, name: string) => void;
  onRemoveCat: (id: string) => void;
}) {
  const [settingsTab, setSettingsTab] = useState<"general" | "categories" | "sync">("general");
  const [catKind, setCatKind] = useState<TxType>("expense");
  const [catName, setCatName] = useState("");
  const [catErr, setCatErr] = useState("");
  const [confirmCatName, setConfirmCatName] = useState<string | null>(null);
  const [bCat, setBCat] = useState<string>(EXPENSE_CATS[0] ?? "Azyk");
  const [bAmount, setBAmount] = useState("");
  const [bErr, setBErr] = useState("");
  const [localFam, setLocalFam] = useState(family.name);
  const [localMem, setLocalMem] = useState(members[0]?.name ?? "Agza");
  const [profileSaved, setProfileSaved] = useState(false);

  const catList = activeCategories(cats, catKind);
  const expCats = activeCategories(cats, "expense");
  const bCatSafe = hasCategory(expCats, bCat) ? bCat : expCats[0];

  const addBudget = () => {
    const a = parseAmount(bAmount);
    if (!a) return setBErr("Möçberi dogry ýazyň");
    if (!bCatSafe) return setBErr("Kategoriýa goşuň");
    onSetBudget(bCatSafe, a);
    setBAmount("");
    setBErr("");
  };

  const addCat = () => {
    const n = catName.trim();
    if (!n) return setCatErr("Kategoriýa adyny ýazyň");
    if (hasCategory(catList, n)) return setCatErr("Bu kategoriýa eýýäm bar");
    onAddCat(catKind, n);
    setCatName("");
    setCatErr("");
  };

  const dropCat = (name: string) => {
    const row = cats.find((c) => c.kind === catKind && !c.deleted && c.name === name);
    if (row) onRemoveCat(row.id);
    setConfirmCatName(null);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Sazlamalar</h1>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1" role="tablist">
        {(
          [
            ["general", "Umumy"],
            ["categories", "Kategoriýalar"],
            ["sync", "Sinhron"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={settingsTab === id}
            onClick={() => setSettingsTab(id)}
            className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              settingsTab === id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {settingsTab === "general" && (
        <div className="space-y-4">
          <div className={`${card} space-y-3`}>
            <h2 className="font-bold">Maşgala we adyňyz</h2>
            <input
              className={`${input} py-2 text-sm`}
              placeholder="Maşgala ady"
              value={localFam}
              onChange={(e) => setLocalFam(e.target.value)}
            />
            <input
              className={`${input} py-2 text-sm`}
              placeholder="Siziň adyňyz"
              value={localMem}
              onChange={(e) => setLocalMem(e.target.value)}
            />
            <Button
              variant="outline"
              className="min-h-[44px] w-full"
              onClick={() => {
                onUpdateLocalProfile(localFam, localMem);
                setProfileSaved(true);
                setTimeout(() => setProfileSaved(false), 2000);
              }}
            >
              {profileSaved ? "Ýatda saklandy" : "Ýatda sakla"}
            </Button>
          </div>

          <div className={`${card} space-y-3`}>
            <div>
              <h2 className="font-bold">Býujet çäkleri</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Aýlyk çykdajy çägi (80%-ine ýetende duýduryş berilýär).
              </p>
            </div>
            {budgets.length > 0 && (
              <div className="divide-y">
                {budgets.map((b) => (
                  <div key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="font-semibold">{b.category}</span>
                    <span className="flex items-center gap-2 font-bold tabular-nums">
                      {formatAmount(b.monthlyLimit)}
                      <Button
                        variant="ghost"
                        aria-label="Poz"
                        onClick={() => onRemoveBudget(b.id)}
                        className="h-9 w-9 p-0 text-expense"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <select
                className={`${input} py-2 text-sm`}
                value={bCatSafe}
                onChange={(e) => setBCat(e.target.value)}
              >
                {expCats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input
                className={`${input} py-2 text-sm`}
                placeholder="Çäk (TMT)"
                inputMode="decimal"
                value={bAmount}
                onChange={(e) => setBAmount(e.target.value)}
              />
              <Button
                variant="ghost"
                aria-label="Býujet çägini sakla"
                onClick={addBudget}
                className="min-h-[44px] shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground"
              >
                <Plus className="h-5 w-5" />
              </Button>
            </div>
            {bErr && <p className="text-xs font-semibold text-expense">{bErr}</p>}
          </div>

          <div className={`${card} space-y-3`}>
            <h2 className="font-bold">Maglumatlar</h2>
            <p className="text-xs text-muted-foreground">
              Jemi ýazgy: {txs.length} sany · Enjamda saklanýar, «Sinhron» arkaly Drive ýa-da
              beýleki enjamlar bilen deňleşdirilýär.
            </p>
            <Button asChild variant="ghost" className="min-h-[40px] w-full text-xs">
              <Link to="/yukle">Android gurnama gollanmasy</Link>
            </Button>
          </div>
        </div>
      )}

      {settingsTab === "categories" && (
        <div className={`${card} space-y-4`}>
          <div className="grid grid-cols-2 gap-2">
            {(["expense", "income"] as const).map((k) => (
              <Button
                variant="ghost"
                key={k}
                onClick={() => setCatKind(k)}
                className={`min-h-[44px] rounded-xl text-sm font-semibold ${
                  catKind === k
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                {k === "expense" ? "Çykdajy" : "Girdeji"}
              </Button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              className={`${input} py-2 text-sm`}
              placeholder="Täze kategoriýa ady"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCat()}
            />
            <Button
              variant="ghost"
              aria-label="Kategoriýa goşmak"
              onClick={addCat}
              className="min-h-[44px] shrink-0 rounded-xl bg-primary px-4 font-bold text-primary-foreground"
            >
              <Plus className="h-5 w-5" />
            </Button>
          </div>
          {catErr && <p className="text-xs font-semibold text-expense">{catErr}</p>}

          {catList.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Bu görnüşde kategoriýa ýok. Ýokardan goşuň.
            </p>
          ) : (
            <div className="divide-y">
              {catList.map((name) => (
                <div key={name} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-medium">{name}</span>
                  {confirmCatName === name ? (
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="destructive" onClick={() => dropCat(name)}>
                        Poz
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmCatName(null)}>
                        Ýatyr
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      aria-label={`${name} kategoriýasyny pozmak`}
                      onClick={() => setConfirmCatName(name)}
                      className="h-9 w-9 p-0 text-expense"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {settingsTab === "sync" && <div className="space-y-4">{syncPanel}</div>}
    </div>
  );
}

// ---------- Ilkinji saýlaw ekrany (1-nji ýa-da 2-nji telefon) ----------
function PhoneSetupGate({
  initialFamilyName,
  initialMemberName,
  initialPairCode,
  onConfirmFirstPhone,
  onConfirmSecondPhone,
}: {
  initialFamilyName: string;
  initialMemberName: string;
  initialPairCode: string;
  onConfirmFirstPhone: (familyName: string, memberName: string) => Promise<void>;
  onConfirmSecondPhone: (code: string) => Promise<void>;
}) {
  const [role, setRole] = useState<"server" | "client" | null>(null);
  const [famName, setFamName] = useState(
    initialFamilyName && initialFamilyName !== "Gapjyk" ? initialFamilyName : "",
  );
  const [memName, setMemName] = useState(initialMemberName);
  const [code, setCode] = useState(initialPairCode);
  const [busy, setBusy] = useState(false);

  const submitFirst = async () => {
    setBusy(true);
    try {
      await onConfirmFirstPhone(famName, memName);
    } finally {
      setBusy(false);
    }
  };

  const submitSecond = async () => {
    if (code.length !== 6) return;
    setBusy(true);
    try {
      await onConfirmSecondPhone(code);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center bg-background px-5 py-8 font-sans text-foreground">
      <div className="space-y-5">
        <div>
          <div className="text-sm font-bold text-primary">Gapjyk</div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Bu telefon haýsy?</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Başlamazdan öň 1-nji ýa-da 2-nji telefon hökmünde saýlap makullaň.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => setRole("server")}
            className={`rounded-2xl border p-4 text-left transition ${
              role === "server"
                ? "border-primary bg-primary/5 ring-2 ring-primary"
                : "bg-card shadow-card hover:border-primary/40"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-extrabold">1-nji telefon</span>
              <span className="text-xs font-semibold text-primary">Maşgala döredýän</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Täze maşgala açýar we 2-nji telefon üçin 6 sanly jübütleme kody berýär.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setRole("client")}
            className={`rounded-2xl border p-4 text-left transition ${
              role === "client"
                ? "border-primary bg-primary/5 ring-2 ring-primary"
                : "bg-card shadow-card hover:border-primary/40"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-extrabold">2-nji telefon</span>
              <span className="text-xs font-semibold text-primary">Goşulýan</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Diňe 1-nji telefonyň 6 sanly jübütleme kody bilen girýär — başga hiç zat gerek däl.
            </p>
          </button>
        </div>

        {role === "server" && (
          <div className={`${card} space-y-3`}>
            <label className="block text-xs font-semibold text-muted-foreground">
              Maşgala ady
              <input
                className={`${input} mt-1 py-2.5 text-sm`}
                placeholder="Mysal: Amanowlar"
                value={famName}
                onChange={(e) => setFamName(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-muted-foreground">
              Siziň adyňyz
              <input
                className={`${input} mt-1 py-2.5 text-sm`}
                placeholder="Mysal: Merdan"
                value={memName}
                onChange={(e) => setMemName(e.target.value)}
              />
            </label>
            <Button
              className="min-h-[48px] w-full text-sm font-bold"
              disabled={busy || !famName.trim() || !memName.trim()}
              onClick={() => void submitFirst()}
            >
              {busy ? "Açylýar…" : "Makulla we içine gir"}
            </Button>
          </div>
        )}

        {role === "client" && (
          <div className={`${card} space-y-3`}>
            <label className="block text-xs font-semibold text-muted-foreground">
              1-nji telefonyň 6 sanly jübütleme kody
              <input
                className={`${input} mt-1 py-3 text-center text-xl font-extrabold tracking-widest tabular-nums`}
                placeholder="000000"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </label>
            <Button
              className="min-h-[48px] w-full text-sm font-bold"
              disabled={busy || code.length !== 6}
              onClick={() => void submitSecond()}
            >
              {busy ? "Girilýär…" : "Makulla we içine gir"}
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Içine girenden soň Drive bilen sinhron etjek bolsaňyz, iki ulanyjy hem şol bir Google
              hasabyny ulanmaly. Internetsiz üçin Hotspot ýa-da Router awtomat işleýär.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- 1-nji ýa-da 2-nji telefon ----------
function PhoneRoleView({
  state,
  syncing,
  syncStatus,
  cloudSignedIn,
  cloudFamily,
  cloudFamilyLoading,
  driveLoading,
  lanConnected,
  lanConnectedAddr,
  lanConnectGuide,
  onUpdateState,
  onDriveConnect,
  onCreateCloudFamily,
  onJoinCloudFamily,
  onConnectLanNetwork,
  onSyncNow,
  onGoHome,
  onGoSettings,
}: {
  state: OfflineState;
  syncing: boolean;
  syncStatus: { kind: "ok" | "err" | "info"; text: string } | null;
  cloudSignedIn: boolean;
  cloudFamily: { family: Family; members: Member[] } | null;
  cloudFamilyLoading: boolean;
  driveLoading: boolean;
  lanConnected: boolean;
  lanConnectedAddr: string | null;
  lanConnectGuide: "hotspot" | "router" | null;
  onUpdateState: (updater: (prev: OfflineState) => OfflineState) => void;
  onDriveConnect: () => Promise<void>;
  onCreateCloudFamily: (familyName: string, memberName: string) => Promise<void>;
  onJoinCloudFamily: (code: string, memberName: string) => Promise<void>;
  onConnectLanNetwork: (kind: "hotspot" | "router") => void;
  onSyncNow: () => Promise<void>;
  onGoHome: () => void;
  onGoSettings: () => void;
}) {
  const [famName, setFamName] = useState(state.familyName);
  const [memName, setMemName] = useState(state.memberName);
  const [joinCode, setJoinCode] = useState(state.pairCode);
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const activeCode = cloudFamily?.family.joinCode || state.serverPairCode;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold">1-nji ýa-da 2-nji telefon</h1>
        <Button variant="ghost" size="sm" onClick={onGoSettings} className="text-xs">
          Sazlamalar
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant={state.role === "server" ? "default" : "outline"}
          aria-pressed={state.role === "server"}
          className="min-h-[48px] flex-col gap-0.5 py-2 text-xs font-bold"
          onClick={() => onUpdateState((prev) => ({ ...prev, role: "server" }))}
        >
          <span>1-nji telefon</span>
          <span className="text-[11px] font-normal opacity-80">Maşgala döredýän</span>
        </Button>
        <Button
          variant={state.role === "client" ? "default" : "outline"}
          aria-pressed={state.role === "client"}
          className="min-h-[48px] flex-col gap-0.5 py-2 text-xs font-bold"
          onClick={() => onUpdateState((prev) => ({ ...prev, role: "client" }))}
        >
          <span>2-nji telefon</span>
          <span className="text-[11px] font-normal opacity-80">Goşulýan</span>
        </Button>
      </div>

      <div className={`${card} space-y-3`}>
        <label className="block text-xs font-semibold text-muted-foreground">
          Siziň adyňyz
          <input
            className={`${input} mt-1 py-2 text-sm`}
            placeholder="Mysal: Merdan"
            value={memName}
            onChange={(e) => {
              const v = e.target.value;
              setMemName(v);
              if (v.trim()) {
                onUpdateState((prev) => ({ ...prev, memberName: v.trim() }));
              }
            }}
          />
        </label>

        {state.role === "server" && (
          <label className="block text-xs font-semibold text-muted-foreground">
            Maşgala ady
            <input
              className={`${input} mt-1 py-2 text-sm`}
              placeholder="Mysal: Amanowlar"
              value={famName}
              onChange={(e) => {
                const v = e.target.value;
                setFamName(v);
                if (v.trim()) {
                  onUpdateState((prev) => ({ ...prev, familyName: v.trim() }));
                }
              }}
            />
          </label>
        )}
      </div>

      {state.role === "server" ? (
        <div className={`${card} space-y-3`}>
          <h2 className="font-bold">6 sanly jübütleme kody</h2>
          <div className="flex items-center justify-between rounded-xl bg-secondary p-3">
            <span className="text-xl font-extrabold tracking-widest tabular-nums text-primary">
              {activeCode}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(activeCode)
                  .then(() => {
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  })
                  .catch(() => {});
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-primary"
            >
              {copiedCode ? (
                <>
                  <Check className="h-4 w-4 text-income" /> Göçürildi
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Göçür
                </>
              )}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            2-nji telefon şu 6 sanly kody ýazyp göni girip biler. Google Drive bilen sinhron etjek
            bolsaňyz iki telefonda hem şol bir Google hasabyny açyň.
          </p>

          {cloudFamilyLoading ? (
            <div className="h-10 animate-pulse rounded-xl bg-secondary" />
          ) : cloudFamily ? (
            <div className="rounded-xl bg-income/10 p-3 text-xs font-semibold text-income">
              Bulut maşgalasy işjeň: {cloudFamily.family.name}
            </div>
          ) : cloudSignedIn ? (
            <Button
              className="min-h-[44px] w-full"
              disabled={busy || !famName.trim() || !memName.trim()}
              onClick={() =>
                void runAction(() => onCreateCloudFamily(famName.trim(), memName.trim()))
              }
            >
              {busy ? "Döredilýär…" : "Bulutda hem döretmek"}
            </Button>
          ) : (
            <GoogleSignInButton
              label="Google bilen birik (Drive / Bulut üçin)"
              disabled={driveLoading || syncing}
              onClick={() => void onDriveConnect()}
            />
          )}

          <label className="flex min-h-[44px] cursor-pointer items-center justify-between border-t pt-2 text-sm font-medium">
            <span>
              {state.serverRunning ? "Ýerli serwer (Hotspot/Wi-Fi): açyk" : "Ýerli serwer: ýapyk"}
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Ýerli serwer"
              checked={state.serverRunning}
              onChange={(e) =>
                onUpdateState((prev) => ({
                  ...prev,
                  serverRunning: e.target.checked,
                  hotspotOn: e.target.checked ? true : prev.hotspotOn,
                }))
              }
              className="h-5 w-5 accent-primary"
            />
          </label>
        </div>
      ) : (
        <div className="space-y-4">
          <div className={`${card} space-y-3`}>
            <h2 className="font-bold">1-nji telefonyň 6 sanly kody</h2>
            <input
              className={`${input} py-2.5 text-center text-lg font-extrabold tracking-widest tabular-nums`}
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
              value={joinCode}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                setJoinCode(v);
                onUpdateState((prev) => ({ ...prev, pairCode: v, serverPairCode: v }));
              }}
            />

            {cloudFamilyLoading ? (
              <div className="h-10 animate-pulse rounded-xl bg-secondary" />
            ) : cloudFamily ? (
              <div className="rounded-xl bg-income/10 p-3 text-xs font-semibold text-income">
                «{cloudFamily.family.name}» maşgalasyna goşuldyňyz.
              </div>
            ) : cloudSignedIn ? (
              <Button
                className="min-h-[44px] w-full"
                disabled={busy || joinCode.length !== 6}
                onClick={() =>
                  void runAction(() =>
                    onJoinCloudFamily(joinCode, memName.trim() || "2-nji telefon"),
                  )
                }
              >
                {busy ? "Goşulýar…" : "6 sanly kod bilen buluta birik"}
              </Button>
            ) : (
              <GoogleSignInButton
                label="Google bilen birik (Drive / Bulut üçin)"
                disabled={driveLoading || syncing}
                onClick={() => void onDriveConnect()}
              />
            )}

            <p className="text-xs leading-relaxed text-muted-foreground">
              Google Drive arkaly sinhronlamak üçin 1-nji telefon bilen şol bir Google hasabyna
              giriň.
            </p>
          </div>

          <div className={`${card} space-y-3`}>
            <div>
              <h2 className="font-bold">Hotspot ýa-da Router (internetsiz)</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Baglananyňyzdan soň «Baglandy» görkezilip awtomat sinhron ediler.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px] text-xs"
                onClick={() => onConnectLanNetwork("hotspot")}
              >
                <Smartphone className="h-4 w-4 text-primary" /> Hotspota baglan
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px] text-xs"
                onClick={() => onConnectLanNetwork("router")}
              >
                <Wifi className="h-4 w-4 text-primary" /> Routere baglan
              </Button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Baglanyşyk ýagdaýy:</span>
              {lanConnected ? (
                <span className="inline-flex items-center gap-1 font-bold text-income">
                  <Check className="h-3.5 w-3.5" /> Baglandy
                  {lanConnectedAddr ? ` · ${lanConnectedAddr}` : ""}
                </span>
              ) : (
                <span className="font-semibold text-muted-foreground">
                  {state.wifiOn || state.hotspotOn ? "Garaşylýar" : "Saýlanmadyk"}
                </span>
              )}
            </div>

            {lanConnectGuide && !lanConnected && (
              <p className="rounded-xl bg-secondary p-3 text-xs leading-relaxed text-secondary-foreground">
                {lanConnectGuide === "hotspot"
                  ? "Telefonyň Sazlamalar → Wi-Fi bölüminden 1-nji telefonyň Hotspotyna baglanyň. Baglananyňyzdan soň bu ýere dolanyň — «Baglandy» diýlip awtomat sinhron ediler."
                  : "Telefonyň Sazlamalar → Wi-Fi bölüminden routeriňize baglanyň. Baglananyňyzdan soň bu ýere dolanyň — «Baglandy» diýlip awtomat sinhron ediler."}
              </p>
            )}

            <Button
              className="min-h-[44px] w-full"
              disabled={syncing}
              onClick={() => void onSyncNow()}
            >
              <RefreshCw className={syncing ? "animate-spin" : ""} />{" "}
              {syncing ? "Sinhronlaşýar…" : "Sinhronla"}
            </Button>
          </div>
        </div>
      )}

      {syncStatus && (
        <p
          role="status"
          className={`rounded-xl p-3 text-xs font-semibold ${
            syncStatus.kind === "err"
              ? "bg-expense/15 text-expense"
              : syncStatus.kind === "ok"
                ? "bg-income/15 text-income"
                : "bg-secondary text-secondary-foreground"
          }`}
        >
          {syncStatus.text}
        </p>
      )}

      <Button variant="outline" className="min-h-[44px] w-full" onClick={onGoHome}>
        Baş sahypa geç
      </Button>
    </div>
  );
}
