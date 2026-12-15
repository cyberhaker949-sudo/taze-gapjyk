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
  Cloud,
  Copy,
  Download,
  FileJson,
  FolderSync,
  HandCoins,
  Home,
  List,
  LogOut,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  Send,
  Settings,
  ShoppingCart,
  Trash2,
  Upload,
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
  addDebt,
  addItem,
  addTx,
  clearBought,
  createFamily,
  deleteDebt,
  deleteItem,
  deleteTx,
  joinFamily,
  mergeSnapshotToCloud,
  removeBudget,
  removeCategory,
  setBudget,
  settleDebt,
  signInWithGoogle,
  signOutCloud,
  syncOfflineSnapshotWithCloud,
  toggleItem,
  updateTx,
  useBudgets,
  useCategories,
  useDebts,
  useFamily,
  useSession,
  useShopping,
  useTx,
} from "@/lib/data";
import {
  type OfflineState,
  buildExportJson,
  downloadJsonFile,
  loadOfflineState,
  mergeCategories,
  mergeTransactions,
  parseImportPayload,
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

type Tab = "home" | "list" | "add" | "debts" | "shopping" | "reports" | "settings";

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

const MODE_KEY = "gapjyk_active_mode";

function AppRoot() {
  return (
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}

function App() {
  const { authReady, user } = useSession();
  const [mode, setMode] = useState<"local" | "cloud">("local");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(MODE_KEY);
      if (saved === "cloud") setMode("cloud");
    } catch {
      // ignore storage errors
    }
  }, []);

  const switchMode = useCallback((next: "local" | "cloud") => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  if (mode === "local") {
    return (
      <LocalApp authReady={authReady} cloudUser={user} onOpenCloud={() => switchMode("cloud")} />
    );
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background font-sans text-muted-foreground">
        Ýüklenýär…
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onBackLocal={() => switchMode("local")} />;
  }

  return (
    <FamilyGate userId={user.uid} authReady={authReady} onBackLocal={() => switchMode("local")} />
  );
}

// ---------- Ýerli (internetsiz + bulut + Wi-Fi/Hotspot + faýl) iş görnüşi ----------
function LocalApp({
  authReady,
  cloudUser,
  onOpenCloud,
}: {
  authReady: boolean;
  cloudUser: { uid: string; email: string | null; displayName: string | null } | null;
  onOpenCloud: () => void;
}) {
  const online = useOnlineStatus();
  const [state, setState] = useState<OfflineState>(() => loadOfflineState());
  const [tab, setTab] = useState<Tab>("home");
  const [editing, setEditing] = useState<Tx | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    kind: "ok" | "err" | "info";
    text: string;
  } | null>(null);
  const driveSync = useGoogleDriveSync(Boolean(cloudUser));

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

  const family: Family = useMemo(
    () => ({ id: "local", name: state.familyName, joinCode: state.serverPairCode }),
    [state.familyName, state.serverPairCode],
  );
  const member: Member = useMemo(
    () => ({ id: "local-me", userId: state.deviceId, name: state.memberName }),
    [state.deviceId, state.memberName],
  );

  const visibleTxs = useMemo(() => state.txs.filter((t) => !t.deleted), [state.txs]);

  const addCat = (kind: TxType, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const id = `${kind}-${clean}`;
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      cats: [
        ...prev.cats.filter(
          (c) => !(c.kind === kind && c.name.toLowerCase() === clean.toLowerCase()),
        ),
        { id, kind, name: clean, deleted: false, updatedAt: nowIso },
      ],
    }));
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

  const handleCloudSignOut = async () => {
    await signOutCloud();
    setSyncStatus({ kind: "info", text: "Bulut hasabyndan çykyldy." });
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncStatus({ kind: "info", text: "Sinhronlaşýar…" });
    try {
      const notes: string[] = [];
      let hasError = false;
      let workingState = state;

      if (workingState.cloudOn) {
        if (!online) {
          hasError = true;
          notes.push("Bulut: internet birikmesi ýok.");
        } else {
          const prep = await driveSync.prepareDriveSync();
          if (!prep.ok) {
            hasError = true;
            notes.push(prep.message);
          } else {
            notes.push("Google Drive sinhrony üçin tassyklama açyldy.");
          }
          if (cloudUser) {
            const cloudRes = await syncOfflineSnapshotWithCloud(
              workingState.txs,
              workingState.cats,
              workingState.memberName,
            );
            if (cloudRes.ok) {
              const txMerged = mergeTransactions(workingState.txs, cloudRes.cloudTxs);
              const catMerged = mergeCategories(workingState.cats, cloudRes.cloudCats);
              workingState = {
                ...workingState,
                familyName: cloudRes.familyName || workingState.familyName,
                txs: txMerged.merged,
                cats: catMerged.merged,
                lastCloudSync: Date.now(),
              };
              saveOfflineState(workingState);
              setState(workingState);
            }
          }
        }
      }

      if (workingState.wifiOn || workingState.hotspotOn) {
        if (workingState.role === "client") {
          const lanRes = await syncOverLan(workingState);
          if (lanRes.ok && lanRes.nextState) {
            workingState = lanRes.nextState;
            setState(workingState);
            notes.push(lanRes.message);
          } else {
            hasError = true;
            notes.push(lanRes.message);
          }
        } else if (!workingState.cloudOn) {
          notes.push(
            workingState.serverRunning
              ? "A — Serwer: Android APK-da ýerli serwer açyk bolmaly. Brauzerden geçirmek üçin «Faýl arkaly sinhron» ulanyň."
              : "Ýerli serwer ýapyk.",
          );
        }
      }

      if (notes.length === 0) {
        hasError = true;
        notes.push("Sinhron usuly saýlanmadyk.");
      }

      setSyncStatus({
        kind: hasError ? "err" : "ok",
        text: notes.join(" · "),
      });
    } finally {
      setSyncing(false);
    }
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
      setSyncStatus({
        kind: "ok",
        text:
          modeRes === "shared" ? "Sinhron faýly paýlaşyldy." : "Sinhron faýly telefona ýüklenildi.",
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
          variant="outline"
          size="sm"
          className="shrink-0 whitespace-nowrap"
          onClick={onOpenCloud}
        >
          <Cloud className="h-4 w-4" /> {authReady && cloudUser ? "Bulut" : "Buluta gir"}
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
            members={[member]}
            onEdit={(t) => {
              setEditing(t);
              setTab("add");
            }}
            onDelete={(t) => {
              const nowIso = new Date().toISOString();
              updateState((prev) => ({
                ...prev,
                txs: prev.txs.map((r) =>
                  r.id === t.id ? { ...r, deleted: true, updatedAt: nowIso } : r,
                ),
              }));
            }}
          />
        )}
        {tab === "add" && (
          <AddView
            editing={editing}
            cats={state.cats}
            onSave={(t) => {
              const nowIso = new Date().toISOString();
              const saved: Tx = {
                ...t,
                id: editing?.id ?? crypto.randomUUID(),
                member: editing?.member ?? state.memberName,
                updatedAt: nowIso,
                deleted: false,
              };
              updateState((prev) => ({
                ...prev,
                txs: [saved, ...prev.txs.filter((r) => r.id !== saved.id)],
              }));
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
              members={[member]}
              budgets={state.budgets}
              txs={visibleTxs}
              cats={state.cats}
              localMode
              syncPanel={
                <ApkSyncPreview
                  state={state}
                  onUpdateState={updateState}
                  onSyncNow={handleSyncNow}
                  syncing={syncing}
                  syncStatus={syncStatus}
                  cloudUserEmail={cloudUser?.email ?? null}
                  onCloudSignOut={handleCloudSignOut}
                  onOpenCloudWorkspace={onOpenCloud}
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
              }}
            />
          </div>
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

// ---------- Giriş (Google bilen bulut) ----------
function AuthScreen({ onBackLocal }: { onBackLocal: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      await signInWithGoogle();
    } catch {
      setErr("Google bilen girip bolmady. Penjire ýapylan ýa-da internet ýok bolup biler.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-hero p-6 font-sans">
      <div className="w-full max-w-sm space-y-5 rounded-3xl bg-card p-6 shadow-card">
        <div>
          <h1 className="text-3xl font-extrabold text-primary">Gapjyk</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Maşgala pulunyň hasaby — bulut arkaly sinhron (internetsiz hem saklanýar)
          </p>
        </div>
        {err && (
          <p className="rounded-xl bg-expense/15 p-3 text-sm font-semibold text-expense">{err}</p>
        )}
        <GoogleSignInButton
          label={busy ? "Girýär…" : "Google bilen girmek"}
          disabled={busy}
          onClick={() => void submit()}
        />
        <Button
          variant="outline"
          className="h-auto w-full rounded-xl py-3 text-sm font-semibold"
          onClick={onBackLocal}
        >
          Internetsiz (ýerli) režime geç
        </Button>
      </div>
    </div>
  );
}

// ---------- Maşgala döretmek / goşulmak ----------
function FamilyGate({
  userId,
  authReady,
  onBackLocal,
}: {
  userId: string;
  authReady: boolean;
  onBackLocal: () => void;
}) {
  const { data, isLoading, error } = useFamily(userId, authReady);
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background font-sans text-muted-foreground">
        Ýüklenýär…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center font-sans">
        <p className="font-semibold text-expense">
          Maglumaty ýükläp bolmady. Interneti barlaň ýa-da ýerli režimi açyň.
        </p>
        <Button variant="outline" onClick={onBackLocal}>
          Ýerli režime geç
        </Button>
      </div>
    );
  }
  if (!data) {
    return <CreateOrJoin onBackLocal={onBackLocal} />;
  }
  return (
    <Main
      userId={userId}
      family={data.family}
      members={data.members}
      me={data.me}
      onBackLocal={onBackLocal}
    />
  );
}

function CreateOrJoin({ onBackLocal }: { onBackLocal: () => void }) {
  const [famName, setFamName] = useState("");
  const [myName1, setMyName1] = useState("");
  const [code, setCode] = useState("");
  const [myName2, setMyName2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "bad_code") {
        setErr("Kod nädogry. Maşgalany döredenden dogry 6 sanly kody soraň.");
      } else if (msg === "not_authenticated") {
        setErr("Hasaba giriş täzelenmeli. Google bilen täzeden giriň.");
      } else if (msg.includes("offline") || msg.includes("unavailable")) {
        setErr("Internet birikmesi ýok ýa-da bulut hyzmaty elýeterli däl.");
      } else if (msg.includes("permission") || msg.includes("PERMISSION_DENIED")) {
        setErr("Maglumat bazasynda rugsat ýalňyşlygy. Täzeden girip synanyşyň.");
      } else {
        setErr("Ýalňyşlyk ýüze çykdy, gaýtadan synanyşyň.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-hero p-6 font-sans">
      <div className="mx-auto mt-8 max-w-sm space-y-4">
        <div className="text-center text-primary-foreground">
          <h1 className="text-3xl font-extrabold">Gapjyk</h1>
          <p className="mt-1 text-sm opacity-80">Maşgalaňyzy dörediň ýa-da bar maşgala goşulyň</p>
        </div>
        {err && (
          <p className="rounded-xl bg-expense/15 p-3 text-sm font-semibold text-expense">{err}</p>
        )}
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <h2 className="font-bold">Täze maşgala döretmek</h2>
          <div className="mt-3 space-y-3">
            <input
              className={input}
              placeholder="Maşgala ady (mysal: Amanowlar)"
              value={famName}
              onChange={(e) => setFamName(e.target.value)}
            />
            <input
              className={input}
              placeholder="Siziň adyňyz"
              value={myName1}
              onChange={(e) => setMyName1(e.target.value)}
            />
            <Button
              variant="ghost"
              className={btn}
              disabled={busy || !famName.trim() || !myName1.trim()}
              onClick={() => void run(() => createFamily(famName.trim(), myName1.trim()))}
            >
              Döretmek
            </Button>
          </div>
        </div>
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <h2 className="font-bold">Kod bilen goşulmak</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Maşgalany döreden adam size 6 sanly kody berýär
          </p>
          <div className="mt-3 space-y-3">
            <input
              className={input}
              placeholder="6 sanly kod"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
            <input
              className={input}
              placeholder="Siziň adyňyz"
              value={myName2}
              onChange={(e) => setMyName2(e.target.value)}
            />
            <Button
              variant="ghost"
              className={btnGhost}
              disabled={busy || code.length !== 6 || !myName2.trim()}
              onClick={() => void run(() => joinFamily(code, myName2.trim()))}
            >
              Goşulmak
            </Button>
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <Button
            variant="ghost"
            className="flex items-center gap-1 text-sm font-semibold text-primary-foreground/90"
            onClick={onBackLocal}
          >
            Internetsiz (ýerli) režime geç
          </Button>
          <Button
            variant="ghost"
            className="flex items-center gap-1 text-sm font-semibold text-primary-foreground/80"
            onClick={() => void signOutCloud()}
          >
            <LogOut className="h-4 w-4" /> Başga hasap bilen girmek
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------- Esasy Bulut programmasy ----------
function Main({
  userId,
  family,
  members,
  me,
  onBackLocal,
}: {
  userId: string;
  family: Family;
  members: Member[];
  me: Member;
  onBackLocal: () => void;
}) {
  const online = useOnlineStatus();
  const [tab, setTab] = useState<Tab>("home");
  const [editing, setEditing] = useState<Tx | null>(null);
  const [driveStatus, setDriveStatus] = useState<{
    kind: "ok" | "err" | "info";
    text: string;
  } | null>(null);
  const tx = useTx(family.id);
  const budgets = useBudgets(family.id);
  const debts = useDebts(family.id);
  const shopping = useShopping(family.id);
  const cats = useCategories(family.id);
  const driveSync = useGoogleDriveSync(true);

  const txs = tx.data;
  const bgs = budgets.data;
  const dbs = debts.data;
  const items = shopping.data;
  const catRows = cats.data;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col bg-background font-sans text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-lg font-extrabold text-primary whitespace-nowrap">Gapjyk</span>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            · {online ? "Bulut açyk" : "Internetsiz"}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 whitespace-nowrap"
          onClick={onBackLocal}
        >
          Ýerli režim
        </Button>
      </header>

      <main className="flex-1 px-4 pb-28 pt-4">
        {tab === "home" && (
          <HomeView
            txs={txs}
            budgets={bgs}
            family={family}
            me={me}
            goSettings={() => setTab("settings")}
          />
        )}
        {tab === "list" && (
          <ListView
            txs={txs}
            members={members}
            onEdit={(t) => {
              setEditing(t);
              setTab("add");
            }}
            onDelete={async (t) => {
              await deleteTx(family.id, t.id);
            }}
          />
        )}
        {tab === "add" && (
          <AddView
            editing={editing}
            cats={catRows}
            onSave={async (t) => {
              if (editing) await updateTx(family.id, editing.id, t);
              else await addTx(family.id, userId, me.name, t);
              if (!editing && !hasCategory(activeCategories(catRows, t.type), t.category)) {
                await addCategory(family.id, t.type, t.category);
              }
              setEditing(null);
              setTab("list");
            }}
          />
        )}
        {tab === "debts" && (
          <DebtsView
            debts={dbs}
            onAdd={async (d) => {
              await addDebt(family.id, userId, me.name, d);
            }}
            onSettle={async (id, s) => {
              await settleDebt(family.id, id, s);
            }}
            onDelete={async (id) => {
              await deleteDebt(family.id, id);
            }}
          />
        )}
        {tab === "shopping" && (
          <ShoppingView
            items={items}
            onAdd={async (name, note) => {
              await addItem(family.id, userId, me.name, name, note);
            }}
            onToggle={async (id, b) => {
              await toggleItem(family.id, id, b);
            }}
            onDelete={async (id) => {
              await deleteItem(family.id, id);
            }}
            onClear={async () => {
              await clearBought(family.id);
            }}
          />
        )}
        {tab === "reports" && <ReportsView txs={txs} budgets={bgs} familyName={family.name} />}
        {tab === "settings" && (
          <SettingsView
            family={family}
            members={members}
            budgets={bgs}
            txs={txs}
            cats={catRows}
            onSetBudget={async (c, v) => {
              await setBudget(family.id, c, v);
            }}
            onRemoveBudget={async (id) => {
              await removeBudget(family.id, id);
            }}
            onAddCat={async (k, n) => {
              await addCategory(family.id, k, n);
            }}
            onRemoveCat={async (id) => {
              await removeCategory(family.id, id);
            }}
            cloudFileSync={{
              onExportShare: async () => {
                const json = buildExportJson({
                  familyName: family.name,
                  memberName: me.name,
                  txs,
                  cats: catRows,
                  budgets: bgs,
                  debts: dbs,
                  shopping: items,
                });
                return shareJsonFile(
                  `gapjyk-${family.name}-${new Date().toISOString().slice(0, 10)}.json`,
                  json,
                );
              },
              onExportDownload: () => {
                const json = buildExportJson({
                  familyName: family.name,
                  memberName: me.name,
                  txs,
                  cats: catRows,
                  budgets: bgs,
                  debts: dbs,
                  shopping: items,
                });
                downloadJsonFile(
                  `gapjyk-${family.name}-${new Date().toISOString().slice(0, 10)}.json`,
                  json,
                );
              },
              onImportFile: async (file) => {
                const text = await file.text();
                const parsed = parseImportPayload(text);
                const res = await mergeSnapshotToCloud(
                  family.id,
                  userId,
                  me.name,
                  parsed.txs,
                  parsed.cats,
                );
                return `Buluta birleşdirildi: ${res.sentTx} amal, ${res.sentCats} kategoriýa goşuldy.`;
              },
            }}
            cloudDriveSync={{
              connected: driveSync.driveConnected,
              files: driveSync.driveFiles,
              loading: driveSync.driveLoading,
              needsReauth: driveSync.driveNeedsReauth,
              status: driveStatus,
              onConnect: async () => {
                const res = await driveSync.connectDrive();
                setDriveStatus({ kind: res.ok ? "ok" : "err", text: res.message });
              },
              onRefresh: async () => {
                await driveSync.refreshDriveFiles();
              },
              onStartSync: async () => {
                const prep = await driveSync.prepareDriveSync();
                if (!prep.ok) {
                  setDriveStatus({ kind: "err", text: prep.message });
                }
              },
              onStartUpload: () => {
                const prep = driveSync.prepareDriveUpload();
                if (!prep.ok && prep.message) {
                  setDriveStatus({ kind: "err", text: prep.message });
                }
              },
            }}
            onBackLocal={onBackLocal}
          />
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-lg border-t bg-card/95 backdrop-blur">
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
          ).map(([k, Icon, label]) => (
            <Button
              variant="ghost"
              key={k}
              onClick={() => {
                if (k === "add") setEditing(null);
                setTab(k);
              }}
              className={`h-auto flex flex-col items-center gap-1 px-0 py-3 text-[10px] font-semibold transition-colors ${
                tab === k ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Icon className={k === "add" ? "h-7 w-7" : "h-5 w-5"} />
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
              getExportJson: () =>
                buildExportJson({
                  familyName: family.name,
                  memberName: me.name,
                  txs,
                  cats: catRows,
                  budgets: bgs,
                  debts: dbs,
                  shopping: items,
                }),
              onMergePayloads: async (payloads) => {
                let totalSent = 0;
                for (const p of payloads) {
                  const res = await mergeSnapshotToCloud(family.id, userId, me.name, p.txs, p.cats);
                  totalSent += res.sentTx;
                  for (const b of p.budgets) {
                    if (b && b.category && b.monthlyLimit > 0) {
                      await setBudget(family.id, b.category, b.monthlyLimit);
                    }
                  }
                }
                return { mergedTxCount: totalSent };
              },
            })
            .then((res) => {
              setDriveStatus({ kind: res.ok ? "ok" : "err", text: res.message });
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
  localMode = false,
  syncPanel,
  onUpdateLocalProfile,
  cloudFileSync,
  cloudDriveSync,
  onBackLocal,
}: {
  family: Family;
  members: Member[];
  budgets: Budget[];
  txs: Tx[];
  cats: Cat[];
  localMode?: boolean;
  syncPanel?: ReactNode;
  onUpdateLocalProfile?: (familyName: string, memberName: string) => void;
  cloudFileSync?: {
    onExportShare: () => Promise<"shared" | "downloaded">;
    onExportDownload: () => void;
    onImportFile: (file: File) => Promise<string>;
  };
  cloudDriveSync?: {
    connected: boolean;
    files: Array<{ id: string; name: string; modifiedTime?: string }>;
    loading: boolean;
    needsReauth: boolean;
    status: { kind: "ok" | "err" | "info"; text: string } | null;
    onConnect: () => Promise<void>;
    onRefresh: () => Promise<void>;
    onStartSync: () => Promise<void>;
    onStartUpload: () => void;
  };
  onBackLocal?: () => void;
  onSetBudget: (category: string, limit: number) => void;
  onRemoveBudget: (id: string) => void;
  onAddCat: (kind: TxType, name: string) => void;
  onRemoveCat: (id: string) => void;
}) {
  const [settingsTab, setSettingsTab] = useState<"general" | "categories" | "sync">("general");
  const [cloudSyncSubTab, setCloudSyncSubTab] = useState<"drive" | "file">("drive");
  const [copied, setCopied] = useState(false);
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
  const [cloudFileMsg, setCloudFileMsg] = useState<string | null>(null);
  const cloudFileRef = useRef<HTMLInputElement | null>(null);

  const catList = activeCategories(cats, catKind);
  const expCats = activeCategories(cats, "expense");
  const bCatSafe = hasCategory(expCats, bCat) ? bCat : expCats[0];

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(family.joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard ýok */
    }
  };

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
          {localMode && onUpdateLocalProfile && (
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
          )}

          {!localMode && (
            <div className={`${card} space-y-3`}>
              <div>
                <h2 className="font-bold">{family.name} maşgalasy</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Goşulmak kody · Agzalar ({members.length}):{" "}
                  {members.map((m) => m.name).join(" · ")}
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => void copyCode()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-secondary py-3 text-2xl font-extrabold tracking-[0.3em] text-secondary-foreground tabular-nums"
              >
                {family.joinCode}{" "}
                {copied ? <Check className="h-5 w-5 text-income" /> : <Copy className="h-5 w-5" />}
              </Button>
              {copied && <p className="text-center text-xs font-semibold text-income">Göçürildi</p>}
            </div>
          )}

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
              Jemi ýazgy: {txs.length} sany ·{" "}
              {localMode ? "Şu enjamyň ýadynda saklanýar." : "Bulutda we enjam ýadynda saklanýar."}
            </p>
            <div className="flex flex-col gap-2">
              {!localMode && onBackLocal && (
                <Button variant="outline" className="min-h-[44px] w-full" onClick={onBackLocal}>
                  <RefreshCw className="h-4 w-4" /> Ýerli režime geç
                </Button>
              )}
              {!localMode && (
                <Button
                  variant="ghost"
                  className={`${btnGhost} min-h-[44px]`}
                  onClick={() => void signOutCloud()}
                >
                  <span className="flex items-center justify-center gap-2 text-expense">
                    <LogOut className="h-4 w-4" /> Hasapdan çykmak
                  </span>
                </Button>
              )}
              <Button asChild variant="ghost" className="min-h-[40px] w-full text-xs">
                <Link to="/yukle">Android gurnama gollanmasy</Link>
              </Button>
            </div>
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

      {settingsTab === "sync" && (
        <div className="space-y-4">
          {syncPanel}

          {!localMode && (cloudDriveSync || cloudFileSync) && (
            <div className={`${card} space-y-4`}>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={cloudSyncSubTab === "drive"}
                  onClick={() => setCloudSyncSubTab("drive")}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                    cloudSyncSubTab === "drive"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Cloud className="h-3.5 w-3.5" /> Google Drive
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cloudSyncSubTab === "file"}
                  onClick={() => setCloudSyncSubTab("file")}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                    cloudSyncSubTab === "file"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <FolderSync className="h-3.5 w-3.5" /> Faýl (JSON)
                </button>
              </div>

              {cloudSyncSubTab === "drive" && cloudDriveSync && (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Sinhron faýlyny Drive-a ýükläň, okap birleşdiriň we sinhron geçenden soň awtomat
                    pozdyryň.
                  </p>
                  {!cloudDriveSync.connected || cloudDriveSync.needsReauth ? (
                    <GoogleSignInButton
                      label="Google Drive bilen birik"
                      disabled={cloudDriveSync.loading}
                      onClick={() => void cloudDriveSync.onConnect()}
                    />
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-muted-foreground">
                          Drive-daky sinhron faýllary
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 text-xs"
                          disabled={cloudDriveSync.loading}
                          onClick={() => void cloudDriveSync.onRefresh()}
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${cloudDriveSync.loading ? "animate-spin" : ""}`}
                          />{" "}
                          Täzele
                        </Button>
                      </div>
                      {cloudDriveSync.loading ? (
                        <div className="h-10 animate-pulse rounded-xl bg-secondary" />
                      ) : cloudDriveSync.files.length === 0 ? (
                        <p className="rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground">
                          Google Drive-da häzir sinhron faýly ýok.
                        </p>
                      ) : (
                        <ul className="divide-y rounded-xl border text-xs">
                          {cloudDriveSync.files.map((f) => (
                            <li
                              key={f.id}
                              className="flex items-center gap-2 px-3 py-2.5 font-medium"
                            >
                              <FileJson className="h-4 w-4 shrink-0 text-primary" />
                              <span className="truncate">{f.name}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Button
                        className="min-h-[44px] w-full"
                        disabled={cloudDriveSync.loading}
                        onClick={() => void cloudDriveSync.onStartSync()}
                      >
                        <Cloud className="h-4 w-4" />{" "}
                        {cloudDriveSync.files.length > 0
                          ? "Drive-dan al · birleşdir · poz"
                          : "Google Drive sinhrony"}
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-[44px] w-full"
                        disabled={cloudDriveSync.loading}
                        onClick={cloudDriveSync.onStartUpload}
                      >
                        <Upload className="h-4 w-4" /> Drive-a täze sinhron faýlyny goý
                      </Button>
                    </div>
                  )}
                  {cloudDriveSync.status && (
                    <p
                      role="status"
                      className={`rounded-xl p-3 text-xs font-semibold ${
                        cloudDriveSync.status.kind === "err"
                          ? "bg-expense/15 text-expense"
                          : cloudDriveSync.status.kind === "ok"
                            ? "bg-income/15 text-income"
                            : "bg-secondary text-secondary-foreground"
                      }`}
                    >
                      {cloudDriveSync.status.text}
                    </p>
                  )}
                </div>
              )}

              {cloudSyncSubTab === "file" && cloudFileSync && (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Internetsiz telefonlardan gelen JSON faýly buluda birleşdiriň ýa-da nusga alyň.
                  </p>
                  <input
                    ref={cloudFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      void cloudFileSync
                        .onImportFile(f)
                        .then((msg) => setCloudFileMsg(msg))
                        .catch(() => setCloudFileMsg("Faýl nädogry ýa-da buluda birleşdirilmedi."));
                    }}
                  />
                  <Button
                    variant="outline"
                    className="min-h-[44px] w-full"
                    onClick={() =>
                      void cloudFileSync
                        .onExportShare()
                        .then((m) =>
                          setCloudFileMsg(
                            m === "shared" ? "Faýl paýlaşyldy." : "Faýl telefona ýüklenildi.",
                          ),
                        )
                    }
                  >
                    <Send className="h-4 w-4" /> Faýl hökmünde iber
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-[44px] w-full"
                    onClick={cloudFileSync.onExportDownload}
                  >
                    <Download className="h-4 w-4" /> Telefona ýükle
                  </Button>
                  <Button
                    className="min-h-[44px] w-full"
                    onClick={() => cloudFileRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" /> Faýly buluda birleşdir
                  </Button>
                  {cloudFileMsg && (
                    <p className="text-xs font-semibold text-primary">{cloudFileMsg}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
