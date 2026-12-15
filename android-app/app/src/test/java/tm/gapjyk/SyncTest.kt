package tm.gapjyk

import android.content.Context
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.util.UUID

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class SyncTest {
    private fun repo(role: String): Repo {
        val ctx: Context = RuntimeEnvironment.getApplication()
        return Repo(ctx, Db(ctx, "test-${UUID.randomUUID()}.db")).apply {
            this.role = role; member = role; db.createFamily("Synag maşgalasy", member)
        }
    }

    private fun tx(note: String = "Synag") = Tx(type = "expense", amount = 2500, category = "Ulag",
        note = note, date = 1700000000000, member = "A", device = "A", createdAt = 1700000000000, updatedAt = 1700000000000)

    @Test fun hotspotUsesActualGatewayBeforeLegacyAddress() {
        assertEquals(listOf("192.168.137.1:8765", "192.168.43.1:8765"),
            SyncRules.candidates("", false, true, "192.168.137.1", null))
        assertEquals("192.168.1.8:8765", SyncRules.candidates("192.168.1.8", false, true, null, null).first())
    }

    @Test fun responseCannotOverwriteAnEditMadeDuringRequest() {
        val sent = tx()
        val newer = sent.copy(amount = 3000, updatedAt = sent.updatedAt + 1)
        assertFalse(SyncRules.acceptServer(newer, sent, sent))
        assertTrue(SyncRules.acceptServer(sent, sent.copy(device = "0"), sent))
    }

    @Test fun oldAcknowledgementKeepsNewerEditPending() {
        val b = repo("client")
        b.save(tx()); val sent = b.db.pending().single()
        b.save(sent.copy(amount = 3000))
        b.db.markSyncedIfUnchanged(listOf(sent))
        assertEquals(3000L, b.db.pending().single().amount)
        assertTrue(b.db.pending().single().updatedAt > sent.updatedAt)
        b.db.close()
    }

    @Test fun twoDevicesExchangeCreateEditDeleteAndCategoriesWithoutDuplicates() {
        val a = repo("server")
        val b = repo("client")
        val code = a.newServerPairCode()
        b.pairCode = code; b.serverAddress = "127.0.0.1:8765"; b.wifiOn = true; b.hotspotOn = false
        val server = GapjykServer("127.0.0.1", DEFAULT_PORT, a)
        server.start(5000, false)
        try {
            a.save(tx("A ýazgysy")); b.save(tx("B ýazgysy"))
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Ok)
            assertEquals(2, a.db.allTx().size); assertEquals(2, b.db.allTx().size)
            assertTrue(b.db.pending().isEmpty())
            val fromA = b.db.allTx().first { it.note == "A ýazgysy" }
            b.save(fromA.copy(amount = 4500))
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Ok)
            assertEquals(4500L, a.db.find(fromA.id)?.amount)
            a.save(a.db.find(fromA.id)?.copy(deleted = true) ?: error("Missing transaction"))
            a.db.removeCategory("Ulag", "expense")
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Ok)
            assertEquals(true, b.db.find(fromA.id)?.deleted)
            assertFalse(b.db.categories("expense").contains("Ulag"))
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Ok)
            assertEquals(2, b.db.allTx(includeDeleted = true).size)
            b.pairCode = "000000"
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Fail)
        } finally { server.stop(); a.db.close(); b.db.close() }
    }

    @Test fun restoredServerWithLowerVersionStillReachesClient() {
        val a = repo("server"); val b = repo("client")
        b.pairCode = a.newServerPairCode(); b.serverAddress = "127.0.0.1"; b.wifiOn = true; b.hotspotOn = false
        b.db.setSetting("last_version", "900")
        a.save(tx("Dikeldilen"))
        val server = GapjykServer("127.0.0.1", DEFAULT_PORT, a)
        server.start(5000, false)
        try {
            assertTrue(SyncClient.sync(b) is SyncClient.Result.Ok)
            assertEquals("Dikeldilen", b.db.allTx().single().note)
        } finally { server.stop(); a.db.close(); b.db.close() }
    }
}