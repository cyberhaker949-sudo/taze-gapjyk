package tm.gapjyk

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Programma ýapyk wagty hem işleýän kiçi hyzmatdaş.
 *  - A telefon (serwer): serwer işlämän giden bolsa, ony gaýtadan goýberýär.
 *  - B telefon (birikýän): serwere birigip, ýazgylary alyşýar.
 * Her 15 minutda bir gezek işler; telefon öçüp-ynsa nobat öz-özünden dikeldilýär.
 */
class SyncWorker(ctx: Context, p: WorkerParameters) : CoroutineWorker(ctx, p) {

    override suspend fun doWork(): Result {
        val repo = Repo(applicationContext)
        if (repo.db.familyName() == null) return Result.success()
        return try {
            if (repo.role == "server") {
                if (repo.db.setting("server_on") == "1" && !ServerService.running.value)
                    ServerService.start(applicationContext)
            }
            repo.syncAll()
            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val NAME = "gapjyk-sync"

        /** Nobady bir gezek goýýar; gaýtadan çagyrylsa öňküsini bozmaz. */
        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}
