import { useRef, useState } from "react";
import {
  Check,
  Cloud,
  Copy,
  Download,
  FileJson,
  FolderSync,
  LogOut,
  RefreshCw,
  Send,
  Smartphone,
  Upload,
  Users,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { type DriveSyncFile } from "@/lib/drive-sync";
import { type Family, type Member } from "@/lib/finance";
import { type OfflineState } from "@/lib/offline-sync";

const field =
  "mt-1 w-full rounded-xl border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring";

type SyncSubTab = "drive" | "lan" | "file";

export interface SyncPanelProps {
  state: OfflineState;
  onUpdateState: (updater: (prev: OfflineState) => OfflineState) => void;
  onSyncNow: () => Promise<void>;
  syncing: boolean;
  syncStatus: { kind: "ok" | "err" | "info"; text: string } | null;
  cloudUserEmail?: string | null;
  cloudFamily?: { family: Family; members: Member[] } | null;
  cloudFamilyLoading?: boolean;
  onCloudSignOut?: () => Promise<void>;
  onCloudFamilySync?: () => Promise<void>;
  onCreateCloudFamily?: (familyName: string, memberName: string) => Promise<void>;
  onJoinCloudFamily?: (code: string, memberName: string) => Promise<void>;
  driveConnected: boolean;
  driveFiles: DriveSyncFile[];
  driveLoading: boolean;
  driveNeedsReauth: boolean;
  onDriveConnect: () => Promise<void>;
  onDriveRefreshFiles: () => Promise<void>;
  onDriveSyncStart: () => Promise<void>;
  onDriveUploadStart: () => void;
  onExportShare: () => Promise<void>;
  onExportDownload: () => void;
  onImportFile: (file: File) => Promise<void>;
  lanConnected?: boolean;
  lanConnectedAddr?: string | null;
  lanConnectGuide?: "hotspot" | "router" | null;
  onConnectLanNetwork?: (kind: "hotspot" | "router") => void;
}

function fmtTime(ms: number | string | null | undefined): string {
  if (!ms) return "ýok";
  const d = typeof ms === "number" ? new Date(ms) : new Date(ms);
  if (Number.isNaN(d.getTime())) return "ýok";
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ApkSyncPreview({
  state,
  onUpdateState,
  onSyncNow,
  syncing,
  syncStatus,
  cloudUserEmail,
  cloudFamily,
  cloudFamilyLoading,
  onCloudSignOut,
  onCloudFamilySync,
  onCreateCloudFamily,
  onJoinCloudFamily,
  driveConnected,
  driveFiles,
  driveLoading,
  driveNeedsReauth,
  onDriveConnect,
  onDriveRefreshFiles,
  onDriveSyncStart,
  onDriveUploadStart,
  onExportShare,
  onExportDownload,
  onImportFile,
  lanConnected = false,
  lanConnectedAddr,
  lanConnectGuide,
  onConnectLanNetwork,
}: SyncPanelProps) {
  const [subTab, setSubTab] = useState<SyncSubTab>("drive");
  const [hidden, setHidden] = useState(false);
  const [showFamilySetup, setShowFamilySetup] = useState(false);
  const [famName, setFamName] = useState(state.familyName);
  const [memName, setMemName] = useState(state.memberName);
  const [joinCode, setJoinCode] = useState("");
  const [familyBusy, setFamilyBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const runFamilyAction = async (fn: () => Promise<void>) => {
    setFamilyBusy(true);
    try {
      await fn();
      setShowFamilySetup(false);
    } finally {
      setFamilyBusy(false);
    }
  };

  return (
    <section aria-label="Sinhronlaşdyrma" className="space-y-4">
      <div className="rounded-2xl bg-card p-4 shadow-card space-y-4">
        <div>
          <h2 className="text-base font-bold">Enjamlar arasynda sinhron</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Ähli ýazgylar enjamda saklanýar. Beýleki enjamlar bilen deňleşdirmek üçin usul saýlaň.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1" role="tablist">
          {(
            [
              ["drive", "Drive", Cloud],
              ["lan", "Wi-Fi / Hotspot", Wifi],
              ["file", "Faýl", FolderSync],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {subTab === "drive" && (
          <div className="space-y-4">
            <div className="border-b pb-3">
              <div className="text-sm font-semibold">Google Drive sinhrony</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Soňky sinhron: {fmtTime(state.lastCloudSync)}
                {cloudUserEmail ? ` · ${cloudUserEmail}` : ""}
              </div>
            </div>

            {!driveConnected || driveNeedsReauth ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {driveNeedsReauth
                    ? "Google Drive rugsat möhleti gutardy. Dowam etmek üçin täzeden birikdiriň."
                    : "Drive bilen sinhronlamak üçin 1-nji we 2-nji telefonda şol bir Google hasaby açyk bolmaly. Dürli hasaplarda bolsa aşakdaky 6 sanly Maşgala bulutyny ýa-da Hotspot ulanyň."}
                </p>
                <GoogleSignInButton
                  label="Google Drive bilen birik"
                  disabled={driveLoading || syncing}
                  onClick={() => void onDriveConnect()}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Drive bilen işlemek üçin beýleki telefonda hem şol bir Google hasabyny (
                  <span className="font-semibold text-foreground">{cloudUserEmail}</span>) açyň.
                </p>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Drive-daky sinhron faýllary
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-xs"
                    disabled={driveLoading}
                    onClick={() => void onDriveRefreshFiles()}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${driveLoading ? "animate-spin" : ""}`} />{" "}
                    Täzele
                  </Button>
                </div>

                {driveLoading ? (
                  <div className="space-y-2">
                    <div className="h-10 animate-pulse rounded-xl bg-secondary" />
                    <div className="h-10 animate-pulse rounded-xl bg-secondary" />
                  </div>
                ) : driveFiles.length === 0 ? (
                  <p className="rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground">
                    Google Drive-da häzir sinhron faýly ýok.
                  </p>
                ) : (
                  <ul className="divide-y rounded-xl border">
                    {driveFiles.map((f) => (
                      <li
                        key={f.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                      >
                        <span className="flex min-w-0 items-center gap-2 font-medium">
                          <FileJson className="h-4 w-4 shrink-0 text-primary" />
                          <span className="truncate">{f.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {fmtTime(f.modifiedTime)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="grid grid-cols-1 gap-2">
                  <Button
                    className="min-h-[44px] w-full"
                    disabled={syncing || driveLoading}
                    onClick={() => void onDriveSyncStart()}
                  >
                    <Cloud className="h-4 w-4" />{" "}
                    {driveFiles.length > 0
                      ? "Drive-dan al · birleşdir · poz"
                      : "Google Drive sinhrony"}
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-[44px] w-full"
                    disabled={syncing || driveLoading}
                    onClick={onDriveUploadStart}
                  >
                    <Upload className="h-4 w-4" /> Drive-a täze sinhron faýlyny goý
                  </Button>
                </div>
              </div>
            )}

            {cloudUserEmail && (
              <div className="space-y-3 border-t pt-3">
                {cloudFamilyLoading ? (
                  <div className="h-10 animate-pulse rounded-xl bg-secondary" />
                ) : cloudFamily ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground">
                        Maşgala buluty · {cloudFamily.family.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(cloudFamily.family.joinCode)
                            .then(() => {
                              setCopiedCode(true);
                              setTimeout(() => setCopiedCode(false), 2000);
                            })
                            .catch(() => {});
                        }}
                        className="inline-flex items-center gap-1 font-bold tabular-nums text-primary"
                      >
                        Kod: {cloudFamily.family.joinCode}
                        {copiedCode ? (
                          <Check className="h-3.5 w-3.5 text-income" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Agzalar ({cloudFamily.members.length}):{" "}
                      {cloudFamily.members.map((m) => m.name).join(" · ")}
                    </p>
                    {onCloudFamilySync && (
                      <Button
                        variant="outline"
                        className="min-h-[44px] w-full"
                        disabled={syncing || familyBusy}
                        onClick={() => void runFamilyAction(onCloudFamilySync)}
                      >
                        <RefreshCw className={familyBusy ? "animate-spin" : ""} /> Maşgala buluty
                        bilen deňleşdir
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-between px-2 text-xs font-semibold"
                      onClick={() => setShowFamilySetup((v) => !v)}
                    >
                      <span className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-primary" /> Maşgala buluty (6 sanly kod
                        bilen)
                      </span>
                      <span className="text-muted-foreground">
                        {showFamilySetup ? "Ýap" : "Aç"}
                      </span>
                    </Button>
                    {showFamilySetup && (
                      <div className="space-y-3 rounded-xl bg-secondary/50 p-3">
                        {onCreateCloudFamily && (
                          <div className="space-y-2">
                            <div className="text-xs font-semibold">Täze maşgala döretmek</div>
                            <input
                              className={field}
                              placeholder="Maşgala ady"
                              value={famName}
                              onChange={(e) => setFamName(e.target.value)}
                            />
                            <input
                              className={field}
                              placeholder="Siziň adyňyz"
                              value={memName}
                              onChange={(e) => setMemName(e.target.value)}
                            />
                            <Button
                              size="sm"
                              className="min-h-[40px] w-full"
                              disabled={familyBusy || !famName.trim() || !memName.trim()}
                              onClick={() =>
                                void runFamilyAction(() =>
                                  onCreateCloudFamily(famName.trim(), memName.trim()),
                                )
                              }
                            >
                              Döretmek
                            </Button>
                          </div>
                        )}
                        {onJoinCloudFamily && (
                          <div className="space-y-2 border-t pt-2.5">
                            <div className="text-xs font-semibold">6 sanly kod bilen goşulmak</div>
                            <input
                              className={field}
                              placeholder="6 sanly kod"
                              inputMode="numeric"
                              maxLength={6}
                              value={joinCode}
                              onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ""))}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-[40px] w-full"
                              disabled={familyBusy || joinCode.length !== 6 || !memName.trim()}
                              onClick={() =>
                                void runFamilyAction(() =>
                                  onJoinCloudFamily(joinCode, memName.trim()),
                                )
                              }
                            >
                              Goşulmak
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {onCloudSignOut && (
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-expense"
                      onClick={() => void onCloudSignOut()}
                    >
                      <LogOut className="h-3.5 w-3.5" /> Hasapdan çykmak
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === "lan" && (
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-semibold text-muted-foreground">
                1. Bu enjamyň wezipesi
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={state.role === "server" ? "default" : "outline"}
                  aria-pressed={state.role === "server"}
                  className="min-h-[44px] text-xs"
                  onClick={() => onUpdateState((prev) => ({ ...prev, role: "server" }))}
                >
                  1-nji telefon (Serwer)
                </Button>
                <Button
                  variant={state.role === "client" ? "default" : "outline"}
                  aria-pressed={state.role === "client"}
                  className="min-h-[44px] text-xs"
                  onClick={() => onUpdateState((prev) => ({ ...prev, role: "client" }))}
                >
                  2-nji telefon (Birikýän)
                </Button>
              </div>
            </div>

            <div className="divide-y border-t border-b">
              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 py-2.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-primary" /> Router Wi-Fi
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Router Wi-Fi"
                  checked={state.wifiOn}
                  onChange={(e) => onUpdateState((prev) => ({ ...prev, wifiOn: e.target.checked }))}
                  className="h-5 w-5 accent-primary"
                />
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 py-2.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-primary" /> Hotspot (internetsiz)
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Hotspot"
                  checked={state.hotspotOn}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      hotspotOn: e.target.checked,
                      serverRunning:
                        e.target.checked && prev.role === "server" ? true : prev.serverRunning,
                    }))
                  }
                  className="h-5 w-5 accent-primary"
                />
              </label>
            </div>

            {onConnectLanNetwork && (
              <div className="space-y-2.5">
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
                      ? "Telefonyň Sazlamalar → Wi-Fi bölüminden beýleki telefonyň Hotspotyna baglanyň. Baglananyňyzdan soň bu ýere dolanyň — «Baglandy» diýlip awtomat sinhron ediler."
                      : "Telefonyň Sazlamalar → Wi-Fi bölüminden routeriňize baglanyň. Baglananyňyzdan soň bu ýere dolanyň — «Baglandy» diýlip awtomat sinhron ediler."}
                  </p>
                )}
              </div>
            )}

            {state.role === "server" ? (
              <div className="space-y-3">
                <label className="flex min-h-[44px] items-center justify-between text-sm font-medium">
                  <span>{state.serverRunning ? "Ýerli serwer: açyk" : "Ýerli serwer: ýapyk"}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label="Ýerli serwer"
                    checked={state.serverRunning}
                    onChange={(e) =>
                      onUpdateState((prev) => ({ ...prev, serverRunning: e.target.checked }))
                    }
                    className="h-5 w-5 accent-primary"
                  />
                </label>
                <div className="rounded-xl bg-secondary p-3">
                  <div className="text-xs text-muted-foreground">Jübütleme kody (islege görä)</div>
                  <div className="mt-0.5 text-xl font-extrabold tracking-widest tabular-nums">
                    {hidden ? "••••••" : state.serverPairCode}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      const nextCode = String(Math.floor(100000 + Math.random() * 900000));
                      onUpdateState((prev) => ({ ...prev, serverPairCode: nextCode }));
                      setHidden(false);
                    }}
                  >
                    Täze kod
                  </Button>
                  <Button variant="ghost" className="flex-1" onClick={() => setHidden(!hidden)}>
                    {hidden ? "Görkez" : "Gizle"}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Brauzerden internetsiz geçirmek üçin «Faýl» bölüminden JSON faýlyny ulanyň.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-muted-foreground">
                  Serwer salgysy (islege görä)
                  <input
                    className={field}
                    placeholder="Hotspot üçin boş goýuň ýa-da 192.168.1.20"
                    value={state.serverAddress}
                    onChange={(e) =>
                      onUpdateState((prev) => ({ ...prev, serverAddress: e.target.value }))
                    }
                  />
                </label>
                <p className="text-xs text-muted-foreground">
                  Hotspot ýa-da Routere baglanan bolsaňyz, täzeden kod ýazmak gerek däl — göni
                  sinhronlaşýar.
                </p>
                <div className="text-xs text-muted-foreground">
                  Soňky Wi-Fi / Hotspot sinhrony: {fmtTime(state.lastSync)}
                </div>
                <Button
                  className="min-h-[44px] w-full"
                  disabled={syncing}
                  onClick={() => void onSyncNow()}
                >
                  <RefreshCw className={syncing ? "animate-spin" : ""} />{" "}
                  {syncing ? "Sinhronlaşýar…" : "Sinhronla"}
                </Button>
              </div>
            )}
          </div>
        )}

        {subTab === "file" && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Quick Share, Bluetooth, Telegram ýa-da kabel arkaly beýleki telefonyňyza sinhron
              faýlyny iberiň we birleşdiriň. Soňky birleşdirme: {fmtTime(state.lastFileSync)}.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void onImportFile(file);
              }}
            />
            <Button
              variant="outline"
              className="min-h-[44px] w-full"
              onClick={() => void onExportShare()}
            >
              <Send className="h-4 w-4" /> Paýlaş (Quick Share, Telegram...)
            </Button>
            <Button variant="outline" className="min-h-[44px] w-full" onClick={onExportDownload}>
              <Download className="h-4 w-4" /> Telefona ýükle
            </Button>
            <Button className="min-h-[44px] w-full" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-4 w-4" /> Faýldan birleşdir
            </Button>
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
      </div>
    </section>
  );
}
