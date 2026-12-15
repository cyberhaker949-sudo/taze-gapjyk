export const SYNC_FILE_PREFIX = "gapjyk-sync";

export interface DriveSyncFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export class DriveAuthError extends Error {
  constructor(message = "Google Drive rugsat möhleti gutardy (401).") {
    super(message);
    this.name = "DriveAuthError";
  }
}

export function makeDriveSyncFilename(date = new Date()): string {
  const stamp = date.toISOString().replace(/[:.]/g, "-");
  return `${SYNC_FILE_PREFIX}-${stamp}.json`;
}

async function assertOk(res: Response, action: string): Promise<void> {
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${action} başartmady (${res.status})${text ? `: ${text.slice(0, 140)}` : ""}`);
  }
}

export async function listDriveSyncFiles(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DriveSyncFile[]> {
  const q = encodeURIComponent(`name contains '${SYNC_FILE_PREFIX}' and trashed = false`);
  const fields = encodeURIComponent("files(id,name,modifiedTime,size)");
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=25`;

  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await assertOk(res, "Drive faýllaryny okamak");
  const data = (await res.json()) as { files?: DriveSyncFile[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function downloadDriveSyncFile(
  accessToken: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await assertOk(res, "Drive faýlyny ýüklemek");
  return res.text();
}

export async function uploadDriveSyncFile(
  accessToken: string,
  jsonContent: string,
  filename = makeDriveSyncFilename(),
  fetchImpl: typeof fetch = fetch,
): Promise<DriveSyncFile> {
  const boundary = `gapjyk_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: filename,
    mimeType: "application/json",
  });
  const body =
    `--${boundary}\r\n` +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const url =
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size";
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  await assertOk(res, "Drive-a faýl ýüklemek");
  return (await res.json()) as DriveSyncFile;
}

export async function deleteDriveSyncFile(
  accessToken: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const res = await fetchImpl(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await assertOk(res, "Drive faýlyny pozmak");
}
