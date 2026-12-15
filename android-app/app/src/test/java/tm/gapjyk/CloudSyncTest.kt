package tm.gapjyk

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.util.UUID

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class CloudSyncTest {
    @Test fun sameAccountTwoDevicesExchangeCreateEditAndDeleteAgainstLiveCloud() {
        // Opt-in integration test: session belongs only to a temporary agent test account.
        val path = System.getenv("GAPJYK_TEST_SESSION")
        assumeTrue("A temporary test-account session is required", path != null)
        val session = JSONObject(File(path ?: return).readText())
        val ctx = RuntimeEnvironment.getApplication()
        fun repo() = Repo(ctx, Db(ctx, "cloud-${UUID.randomUUID()}.db")).apply {
            role = "client"; member = "Synag"; wifiOn = false; hotspotOn = false; cloudOn = true
            db.createFamily("Sinhron synagy", member)
            db.setSetting("cloud_uid", session.getString("user_id"))
            db.setSetting("cloud_access", session.getString("access_token"))
            db.setSetting("cloud_refresh", "temporary-test-session")
        }
        val a = repo(); val b = repo()
        try {
            val now = System.currentTimeMillis()
            val t = Tx(type = "expense", amount = 2500, category = "Ulag", note = "Iki enjam synagy",
                date = now, member = "Synag", device = a.deviceId, createdAt = now, updatedAt = now)
            a.save(t)
            val first = CloudSync.sync(a)
            assertTrue(first.toString(), first is SyncClient.Result.Ok)
            val second = CloudSync.sync(b)
            assertTrue(second.toString(), second is SyncClient.Result.Ok)
            assertEquals(2500L, b.db.find(t.id)?.amount)
            assertEquals(a.db.setting("cloud_family"), b.db.setting("cloud_family"))
            assertTrue(a.db.pending().isEmpty())
            val edited = b.db.find(t.id) ?: error("Missing record")
            b.save(edited.copy(amount = 4500))
            assertTrue(CloudSync.sync(b) is SyncClient.Result.Ok)
            assertTrue(CloudSync.sync(a) is SyncClient.Result.Ok)
            assertEquals(4500L, a.db.find(t.id)?.amount)
            a.save(a.db.find(t.id)?.copy(deleted = true) ?: error("Missing record"))
            a.db.removeCategory("Ulag", "expense")
            assertTrue(CloudSync.sync(a) is SyncClient.Result.Ok)
            assertTrue(CloudSync.sync(b) is SyncClient.Result.Ok)
            assertEquals(true, b.db.find(t.id)?.deleted)
            assertFalse(b.db.categories("expense").contains("Ulag"))
            assertTrue(CloudSync.sync(b) is SyncClient.Result.Ok)
            assertEquals(1, b.db.allTx(includeDeleted = true).size)
        } finally { a.db.close(); b.db.close() }
    }
}