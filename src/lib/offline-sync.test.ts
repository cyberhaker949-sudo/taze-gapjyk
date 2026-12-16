import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildExportJson,
  lanCandidates,
  loadOfflineState,
  mergeCategories,
  mergeTransactions,
  normalizeLanAddress,
  parseImportPayload,
  probeLanServer,
  shareJsonFile,
  syncOverLan,
} from "./offline-sync";
import type { Cat, Tx } from "./finance";

const makeTx = (overrides: Partial<Tx> = {}): Tx => ({
  id: "tx-1",
  type: "expense",
  amount: 2500,
  category: "Azyk",
  note: "Çörek",
  date: "2026-12-10T10:00:00.000Z",
  member: "Merdan",
  updatedAt: "2026-12-10T10:00:00.000Z",
  deleted: false,
  ...overrides,
});

const makeCat = (overrides: Partial<Cat> = {}): Cat => ({
  id: "expense-Azyk",
  kind: "expense",
  name: "Azyk",
  deleted: false,
  updatedAt: "2026-12-10T10:00:00.000Z",
  ...overrides,
});

describe("internetsiz we LAN/Faýl sinhron düzgünleri", () => {
  it("amallary iň täze updatedAt boýunça birleşdirýär we pozulmalary saklaýar", () => {
    const local = [
      makeTx({ id: "a", amount: 1000, updatedAt: "2026-12-10T10:00:00.000Z" }),
      makeTx({ id: "b", amount: 2000, updatedAt: "2026-12-10T12:00:00.000Z" }),
    ];
    const incoming = [
      makeTx({ id: "a", amount: 1500, updatedAt: "2026-12-10T11:00:00.000Z" }),
      makeTx({ id: "b", amount: 500, updatedAt: "2026-12-10T11:00:00.000Z" }),
      makeTx({
        id: "c",
        amount: 3000,
        deleted: true,
        updatedAt: "2026-12-10T13:00:00.000Z",
      }),
    ];
    const { merged, changed } = mergeTransactions(local, incoming);
    expect(changed).toBe(2);
    expect(merged.find((t) => t.id === "a")?.amount).toBe(1500);
    expect(merged.find((t) => t.id === "b")?.amount).toBe(2000);
    expect(merged.find((t) => t.id === "c")?.deleted).toBe(true);
  });

  it("deň wagtda pozulan kategoriýany saklaýar we ady boýunça birleşdirýär", () => {
    const local = [makeCat({ name: "Azyk", updatedAt: "2026-12-10T10:00:00.000Z" })];
    const incoming = [
      makeCat({
        id: "remote-azyk",
        name: " azyk ",
        deleted: true,
        updatedAt: "2026-12-10T10:00:00.000Z",
      }),
      makeCat({
        id: "income-Aýlyk",
        kind: "income",
        name: "Aýlyk",
        updatedAt: "2026-12-10T11:00:00.000Z",
      }),
    ];
    const { merged, changed } = mergeCategories(local, incoming);
    expect(changed).toBe(2);
    expect(merged.find((c) => c.kind === "expense")?.deleted).toBe(true);
    expect(merged.some((c) => c.kind === "income" && c.name === "Aýlyk")).toBe(true);
  });

  it("Android JSON eksport/import görnüşini dogry okaýar", () => {
    const json = buildExportJson({
      familyName: "Amanowlar",
      memberName: "Merdan",
      txs: [makeTx({ id: "t-android", amount: 4200 })],
      cats: [makeCat()],
    });
    const parsed = parseImportPayload(json);
    expect(parsed.familyName).toBe("Amanowlar");
    expect(parsed.txs).toHaveLength(1);
    expect(parsed.txs[0]?.amount).toBe(4200);
    expect(parsed.cats).toHaveLength(1);

    const androidNative = JSON.stringify({
      app: "gapjyk",
      schema: 2,
      family: "Öý",
      tx: [
        {
          id: "apk-1",
          type: "income",
          amount: 90000,
          category: "Aýlyk",
          note: "",
          date: 1733824800000,
          member: "Kemal",
          updatedAt: 1733824900000,
          deleted: false,
        },
      ],
      cat: [
        {
          name: "Premiýa",
          type: "income",
          updatedAt: 1733824900000,
          deleted: false,
        },
      ],
    });
    const parsedApk = parseImportPayload(androidNative);
    expect(parsedApk.familyName).toBe("Öý");
    expect(parsedApk.txs[0]?.id).toBe("apk-1");
    expect(parsedApk.cats[0]?.kind).toBe("income");
  });

  it("nädogry sinhron faýlyny ret edýär", () => {
    expect(() => parseImportPayload(JSON.stringify({ app: "other" }))).toThrow();
  });

  it("Router Wi-Fi we Hotspot salgylaryny dogry taýýarlaýar", () => {
    expect(normalizeLanAddress("http://192.168.1.25/")).toBe("192.168.1.25:8765");
    expect(normalizeLanAddress("192.168.1.25:9000")).toBe("192.168.1.25:9000");

    const base = loadOfflineState();
    const hotCands = lanCandidates({
      ...base,
      serverAddress: "192.168.1.20",
      wifiOn: true,
      hotspotOn: true,
    });
    expect(hotCands[0]).toBe("192.168.1.20:8765");
    expect(hotCands).toContain("192.168.43.1:8765");
    expect(hotCands).toContain("192.168.137.1:8765");

    const routerDefaultCands = lanCandidates({
      ...base,
      serverAddress: "",
      wifiOn: true,
      hotspotOn: false,
    });
    expect(routerDefaultCands).toContain("192.168.1.1:8765");
    expect(routerDefaultCands).toContain("192.168.0.1:8765");
    expect(routerDefaultCands).toContain("192.168.43.1:8765");
  });

  describe("LAN auto-sync we probeLanServer", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it("ikilenji 6 sanly jübütleme kody bolmazdan Hotspot/Router arkaly sinhronlaýar", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            accepted: ["salary"],
            changes: [],
            cat: [],
            family: "Öý",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const base = loadOfflineState();
      const res = await syncOverLan({
        ...base,
        role: "client",
        wifiOn: true,
        hotspotOn: true,
        pairCode: "",
        serverPairCode: "",
        serverAddress: "192.168.43.1",
      });

      expect(res.ok).toBe(true);
      expect(res.sent).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const reqInit = fetchMock.mock.calls[0]?.[1] as { headers?: Record<string, string> };
      expect(reqInit.headers?.["X-Gapjyk-Token"]).toBeUndefined();
    });

    it("maşgala goşulma kody bar bolsa ony X-Gapjyk-Token hökmünde iberýär", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            accepted: [],
            changes: [],
            cat: [],
            family: "Öý",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const base = loadOfflineState();
      const res = await syncOverLan(
        {
          ...base,
          role: "client",
          wifiOn: false,
          hotspotOn: true,
          pairCode: "",
          serverPairCode: "",
          serverAddress: "192.168.43.1",
        },
        "123456",
      );

      expect(res.ok).toBe(true);
      const reqInit = fetchMock.mock.calls[0]?.[1] as { headers?: Record<string, string> };
      expect(reqInit.headers?.["X-Gapjyk-Token"]).toMatch(/^[a-f0-9]{64}$/);
    });

    it("probeLanServer /ping jogap berende Baglandy salgysyny gaýtarýar", async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const base = loadOfflineState();
      const probeOk = await probeLanServer({
        ...base,
        wifiOn: true,
        hotspotOn: true,
        serverAddress: "192.168.1.50",
      });
      expect(probeOk).toEqual({ connected: true, addr: "192.168.1.50:8765" });

      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
      const probeFail = await probeLanServer({
        ...base,
        wifiOn: true,
        hotspotOn: false,
        serverAddress: "192.168.1.50",
      });
      expect(probeFail).toEqual({ connected: false });
    });
  });

  describe("shareJsonFile", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it("Quick Share we Telegram üçin ilki text/plain faýly paýlaşýar", async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      const canShare = vi.fn(({ files }: { files?: File[] }) => files?.[0]?.type === "text/plain");
      vi.stubGlobal("navigator", { share, canShare });

      const res = await shareJsonFile("gapjyk-sync.json", '{"app":"gapjyk"}');
      expect(res).toBe("shared");
      expect(share).toHaveBeenCalledTimes(1);
      const arg = share.mock.calls[0]?.[0] as { files: File[] };
      expect(arg.files[0]?.name).toBe("gapjyk-sync.txt");
      expect(arg.files[0]?.type).toBe("text/plain");
    });

    it("ulanyjy paýlaşmagy ýatyrsa cancelled gaýtarýar", async () => {
      const abortErr = new DOMException("Cancelled", "AbortError");
      const share = vi.fn().mockRejectedValue(abortErr);
      vi.stubGlobal("navigator", { share, canShare: () => true });

      const res = await shareJsonFile("gapjyk-sync.json", '{"app":"gapjyk"}');
      expect(res).toBe("cancelled");
    });

    it("paýlaşmak petiklenen bolsa awtomat telefona ýükleýär", async () => {
      const share = vi.fn().mockRejectedValue(new DOMException("Blocked", "NotAllowedError"));
      vi.stubGlobal("navigator", { share, canShare: () => true });
      const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:gapjyk-test");
      const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
      const clickSpy = vi.fn();
      const origCreate = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
        const el = origCreate(tag);
        if (tag === "a") {
          el.click = clickSpy;
        }
        return el;
      });

      const res = await shareJsonFile("gapjyk-sync.json", '{"app":"gapjyk"}');
      expect(res).toBe("downloaded");
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledWith("blob:gapjyk-test");
    });
  });
});
