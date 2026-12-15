import { describe, expect, it, vi } from "vitest";
import {
  DriveAuthError,
  SYNC_FILE_PREFIX,
  deleteDriveSyncFile,
  downloadDriveSyncFile,
  listDriveSyncFiles,
  makeDriveSyncFilename,
  uploadDriveSyncFile,
} from "./drive-sync";

function getFirstCall(mock: ReturnType<typeof vi.fn>): [string, RequestInit] {
  const first = mock.mock.calls[0];
  expect(first).toBeDefined();
  return [String(first?.[0] ?? ""), (first?.[1] ?? {}) as RequestInit];
}

describe("Google Drive sinhron kömekçileri", () => {
  it("dogry sinhron faýl adyny döredýär", () => {
    const fixedDate = new Date("2026-12-15T04:10:47.123Z");
    const name = makeDriveSyncFilename(fixedDate);
    expect(name).toBe(`${SYNC_FILE_PREFIX}-2026-12-15T04-10-47-123Z.json`);
  });

  it("Drive-daky gapjyk-sync faýllaryny sanawa alýar", async () => {
    const files = [
      { id: "f-1", name: "gapjyk-sync-2026-12-15.json", modifiedTime: "2026-12-15T04:00:00Z" },
    ];
    const spy = vi.fn(async () => {
      return new Response(JSON.stringify({ files }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const result = await listDriveSyncFiles("tok-123", spy as unknown as typeof fetch);
    expect(result).toEqual(files);
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = getFirstCall(spy);
    expect(url).toContain("https://www.googleapis.com/drive/v3/files");
    expect(url).toContain(encodeURIComponent(`name contains '${SYNC_FILE_PREFIX}'`));
    expect(init.headers).toEqual({ Authorization: "Bearer tok-123" });
  });

  it("Drive faýlynyň mazmunyny okaýar", async () => {
    const spy = vi.fn(async () => {
      return new Response('{"app":"gapjyk"}', { status: 200 });
    });

    const text = await downloadDriveSyncFile("tok-abc", "file/id", spy as unknown as typeof fetch);
    expect(text).toBe('{"app":"gapjyk"}');
    const [url, init] = getFirstCall(spy);
    expect(url).toBe("https://www.googleapis.com/drive/v3/files/file%2Fid?alt=media");
    expect(init.headers).toEqual({ Authorization: "Bearer tok-abc" });
  });

  it("Drive-a multipart arkaly JSON sinhron faýlyny ýükleýär", async () => {
    const uploaded = { id: "new-id", name: "gapjyk-sync-test.json" };
    const spy = vi.fn(async () => {
      return new Response(JSON.stringify(uploaded), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const res = await uploadDriveSyncFile(
      "tok-up",
      '{"tx":[]}',
      "gapjyk-sync-test.json",
      spy as unknown as typeof fetch,
    );
    expect(res).toEqual(uploaded);

    const [url, init] = getFirstCall(spy);
    expect(url).toBe(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size",
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer tok-up");
    expect(headers["Content-Type"]).toMatch(/^multipart\/related; boundary=gapjyk_boundary_/);
    expect(String(init.body)).toContain('"name":"gapjyk-sync-test.json"');
    expect(String(init.body)).toContain('{"tx":[]}');
  });

  it("sinhron tamamlanandan soň Drive faýlyny pozýar", async () => {
    const spy = vi.fn(async () => {
      return new Response(null, { status: 204 });
    });

    await deleteDriveSyncFile("tok-del", "file-99", spy as unknown as typeof fetch);
    const [url, init] = getFirstCall(spy);
    expect(url).toBe("https://www.googleapis.com/drive/v3/files/file-99");
    expect(init.method).toBe("DELETE");
    expect(init.headers).toEqual({ Authorization: "Bearer tok-del" });
  });

  it("401 jogap gelende DriveAuthError zyňýar", async () => {
    const spy = vi.fn(async () => {
      return new Response("Unauthorized", { status: 401 });
    });
    const fetchImpl = spy as unknown as typeof fetch;

    await expect(listDriveSyncFiles("expired-tok", fetchImpl)).rejects.toBeInstanceOf(
      DriveAuthError,
    );
    await expect(downloadDriveSyncFile("expired-tok", "f-1", fetchImpl)).rejects.toBeInstanceOf(
      DriveAuthError,
    );
    await expect(deleteDriveSyncFile("expired-tok", "f-1", fetchImpl)).rejects.toBeInstanceOf(
      DriveAuthError,
    );
  });

  it("401-den başga HTTP näsazlyklarynda düşnükli ýalňyşlyk zyňýar", async () => {
    const spy = vi.fn(async () => {
      return new Response("Quota exceeded", { status: 403 });
    });

    await expect(deleteDriveSyncFile("tok", "f-1", spy as unknown as typeof fetch)).rejects.toThrow(
      "Drive faýlyny pozmak başartmady (403): Quota exceeded",
    );
  });
});
