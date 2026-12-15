import { useCallback, useEffect, useState } from "react";
import { type DriveConfirmAction } from "@/components/drive-sync-confirm-dialog";
import {
  deleteDriveSyncFile,
  downloadDriveSyncFile,
  DriveAuthError,
  type DriveSyncFile,
  listDriveSyncFiles,
  makeDriveSyncFilename,
  uploadDriveSyncFile,
} from "@/lib/drive-sync";
import { connectDriveWithGoogle, getDriveAccessToken, setDriveAccessToken } from "@/lib/firebase";
import { parseImportPayload } from "@/lib/offline-sync";

export type ParsedSyncPayload = ReturnType<typeof parseImportPayload>;

export function useGoogleDriveSync(cloudUserPresent: boolean) {
  const [driveToken, setDriveTokenState] = useState<string | null>(() => getDriveAccessToken());
  const [driveFiles, setDriveFiles] = useState<DriveSyncFile[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveNeedsReauth, setDriveNeedsReauth] = useState(false);
  const [confirmPending, setConfirmPending] = useState<DriveConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const syncTokenFromMemory = useCallback(() => {
    const tok = getDriveAccessToken();
    setDriveTokenState(tok);
    return tok;
  }, []);

  const refreshDriveFiles = useCallback(
    async (tokenOverride?: string): Promise<DriveSyncFile[] | null> => {
      const tok = tokenOverride ?? getDriveAccessToken();
      if (!tok) {
        setDriveTokenState(null);
        setDriveFiles([]);
        return null;
      }
      setDriveLoading(true);
      try {
        const files = await listDriveSyncFiles(tok);
        setDriveFiles(files);
        setDriveNeedsReauth(false);
        setDriveTokenState(tok);
        return files;
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setDriveAccessToken(null);
          setDriveTokenState(null);
          setDriveNeedsReauth(true);
          setDriveFiles([]);
        }
        return null;
      } finally {
        setDriveLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!cloudUserPresent) {
      setDriveTokenState(null);
      setDriveFiles([]);
      setDriveNeedsReauth(false);
      return;
    }
    const tok = getDriveAccessToken();
    if (tok) {
      setDriveTokenState(tok);
      void refreshDriveFiles(tok);
    }
  }, [cloudUserPresent, refreshDriveFiles]);

  const connectDrive = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    setDriveLoading(true);
    try {
      const { accessToken } = await connectDriveWithGoogle();
      setDriveTokenState(accessToken);
      setDriveNeedsReauth(false);
      const files = await listDriveSyncFiles(accessToken);
      setDriveFiles(files);
      return {
        ok: true,
        message:
          files.length > 0
            ? `Google Drive birikdi: ${files.length} sany sinhron faýly tapyldy.`
            : "Google Drive birikdi (hazir sinhron faýly ýok).",
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? `Google Drive birikdirilmedi: ${err.message}`
            : "Google Drive bilen birigip bolmady.",
      };
    } finally {
      setDriveLoading(false);
    }
  }, []);

  const prepareDriveSync = useCallback(async (): Promise<
    { ok: true; openedDialog: true } | { ok: false; message: string }
  > => {
    const tok = syncTokenFromMemory();
    if (!tok) {
      setDriveNeedsReauth(true);
      return {
        ok: false,
        message: "Google Drive bilen birikdirilmedik. «Google Drive bilen birik» düwmesine basyň.",
      };
    }
    setDriveLoading(true);
    try {
      const files = await listDriveSyncFiles(tok);
      setDriveFiles(files);
      setDriveNeedsReauth(false);
      if (files.length > 0) {
        setConfirmPending({
          kind: "sync-and-delete",
          files,
          alsoUploadNew: false,
        });
      } else {
        setConfirmPending({
          kind: "upload",
          filename: makeDriveSyncFilename(),
          deleteAfterTestSync: false,
        });
      }
      return { ok: true, openedDialog: true };
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveAccessToken(null);
        setDriveTokenState(null);
        setDriveNeedsReauth(true);
        return {
          ok: false,
          message: "Google Drive rugsat möhleti gutardy. Täzeden «Google Drive bilen birik» basyň.",
        };
      }
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Google Drive faýllaryny barlap bolmady.",
      };
    } finally {
      setDriveLoading(false);
    }
  }, [syncTokenFromMemory]);

  const prepareDriveUpload = useCallback((): {
    ok: boolean;
    message?: string;
  } => {
    const tok = syncTokenFromMemory();
    if (!tok) {
      setDriveNeedsReauth(true);
      return {
        ok: false,
        message: "Google Drive bilen birikdirilmedik. «Google Drive bilen birik» düwmesine basyň.",
      };
    }
    setConfirmPending({
      kind: "upload",
      filename: makeDriveSyncFilename(),
      deleteAfterTestSync: false,
    });
    return { ok: true };
  }, [syncTokenFromMemory]);

  const executeConfirmedDriveAction = useCallback(
    async ({
      getExportJson,
      onMergePayloads,
    }: {
      getExportJson: () => string;
      onMergePayloads: (
        payloads: ParsedSyncPayload[],
      ) => Promise<{ mergedTxCount: number; summaryExtra?: string }>;
    }): Promise<{ ok: boolean; message: string }> => {
      if (!confirmPending) {
        return { ok: false, message: "Tassyklanan amal tapylmady." };
      }
      const tok = getDriveAccessToken();
      if (!tok) {
        setConfirmPending(null);
        setDriveTokenState(null);
        setDriveNeedsReauth(true);
        return {
          ok: false,
          message: "Google Drive rugsady ýok. Täzeden birikdiriň.",
        };
      }

      setConfirmBusy(true);
      try {
        if (confirmPending.kind === "sync-and-delete") {
          const parsedList: ParsedSyncPayload[] = [];
          for (const file of confirmPending.files) {
            const raw = await downloadDriveSyncFile(tok, file.id);
            parsedList.push(parseImportPayload(raw));
          }
          const mergeRes = await onMergePayloads(parsedList);

          for (const file of confirmPending.files) {
            await deleteDriveSyncFile(tok, file.id);
          }

          let extraMsg = "";
          if (confirmPending.alsoUploadNew) {
            const uploaded = await uploadDriveSyncFile(tok, getExportJson());
            extraMsg = ` Täze sinhron faýly hem Drive-a goýuldy (${uploaded.name}).`;
          }

          setConfirmPending(null);
          await refreshDriveFiles(tok);
          return {
            ok: true,
            message: `Google Drive sinhrony tamamlandy: ${mergeRes.mergedTxCount} amal birleşdirildi we Drive-daky ${confirmPending.files.length} sinhron faýly pozuldy.${extraMsg}`,
          };
        }

        // confirmPending.kind === "upload"
        const uploaded = await uploadDriveSyncFile(tok, getExportJson(), confirmPending.filename);

        if (confirmPending.deleteAfterTestSync) {
          const downloadedRaw = await downloadDriveSyncFile(tok, uploaded.id);
          const parsed = parseImportPayload(downloadedRaw);
          await onMergePayloads([parsed]);
          await deleteDriveSyncFile(tok, uploaded.id);
          setConfirmPending(null);
          await refreshDriveFiles(tok);
          return {
            ok: true,
            message: `Google Drive doly sikl tamamlandy: «${uploaded.name}» goýuldy, okalyp birleşdirildi we Drive-dan pozuldy.`,
          };
        }

        setConfirmPending(null);
        await refreshDriveFiles(tok);
        return {
          ok: true,
          message: `Sinhron faýly Google Drive-a goýuldy: «${uploaded.name}». Beýleki enjamda bulut sinhrony geçirilenden soň pozular.`,
        };
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setDriveAccessToken(null);
          setDriveTokenState(null);
          setDriveNeedsReauth(true);
          setConfirmPending(null);
          return {
            ok: false,
            message:
              "Google Drive rugsat möhleti gutardy. Täzeden «Google Drive bilen birik» basyň.",
          };
        }
        setConfirmPending(null);
        return {
          ok: false,
          message:
            err instanceof Error
              ? `Google Drive sinhrony ýalňyşlygy: ${err.message}`
              : "Google Drive sinhrony başartmady.",
        };
      } finally {
        setConfirmBusy(false);
      }
    },
    [confirmPending, refreshDriveFiles],
  );

  return {
    driveConnected: Boolean(driveToken) && !driveNeedsReauth,
    driveFiles,
    driveLoading,
    driveNeedsReauth,
    confirmPending,
    confirmBusy,
    setConfirmPending,
    connectDrive,
    refreshDriveFiles,
    prepareDriveSync,
    prepareDriveUpload,
    executeConfirmedDriveAction,
  };
}
