package tm.gapjyk

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Telefon açylanda: A bolsa serweri awtomat goýberýär,
 * fonda sinhron nobatyny dikeldýär.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val repo = Repo(ctx)
        if (repo.db.familyName() == null) return
        if (repo.role == "server" && repo.db.setting("server_on") == "1") ServerService.start(ctx)
        SyncWorker.schedule(ctx)
    }
}
