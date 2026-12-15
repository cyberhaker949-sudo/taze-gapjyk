import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { type DriveSyncFile } from "@/lib/drive-sync";

export type DriveConfirmAction =
  | {
      kind: "sync-and-delete";
      files: DriveSyncFile[];
      alsoUploadNew: boolean;
    }
  | {
      kind: "upload";
      filename: string;
      deleteAfterTestSync: boolean;
    };

export function DriveSyncConfirmDialog({
  open,
  pending,
  busy,
  onChangePending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  pending: DriveConfirmAction | null;
  busy: boolean;
  onChangePending: (next: DriveConfirmAction) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!pending) return null;

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <AlertDialogContent className="max-w-sm rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pending.kind === "sync-and-delete"
              ? "Google Drive-dan alyp sinhronlamak we faýly pozmak"
              : "Google Drive-a sinhron faýlyny goýmak"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-left text-sm text-muted-foreground">
              {pending.kind === "sync-and-delete" ? (
                <>
                  <p>
                    Google Drive-da tapylan{" "}
                    <strong className="text-foreground">{pending.files.length} sany</strong> sinhron
                    faýly okalar, maglumatlaryňyz bilen birleşdiriler we{" "}
                    <strong className="text-expense">
                      sinhron tamamlanandan soň Google Drive-dan hemişelik pozular
                    </strong>
                    :
                  </p>
                  <ul className="max-h-28 space-y-1 overflow-y-auto rounded-xl bg-secondary p-2 text-xs font-medium text-secondary-foreground">
                    {pending.files.map((f) => (
                      <li key={f.id} className="truncate">
                        • {f.name}
                      </li>
                    ))}
                  </ul>
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={pending.alsoUploadNew}
                      onChange={(e) =>
                        onChangePending({
                          ...pending,
                          alsoUploadNew: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span>
                      Birleşdirilen täze ýagdaýy beýleki telefon üçin täze faýl hökmünde Drive-a goý
                      (kän wagt geçmän beýleki enjam ony alyp pozar).
                    </span>
                  </label>
                </>
              ) : (
                <>
                  <p>
                    Häzirki ähli maglumatlaryňyz{" "}
                    <strong className="text-foreground">{pending.filename}</strong> ady bilen Google
                    Drive-a ýüklener. Beýleki enjamda bulut sinhrony geçirilende bu faýl okalar we
                    Drive-dan pozular.
                  </p>
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={pending.deleteAfterTestSync}
                      onChange={(e) =>
                        onChangePending({
                          ...pending,
                          deleteAfterTestSync: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span>
                      Doly sikli häzir geçir: faýly Drive-a goý, şondan oka, birleşdir we soňunda
                      Drive-daky şol faýly şol bada poz.
                    </span>
                  </label>
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={busy} onClick={onCancel}>
            Ýatyr
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
          >
            {busy ? "Ýerine ýetirilýär…" : "Tassykla"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
