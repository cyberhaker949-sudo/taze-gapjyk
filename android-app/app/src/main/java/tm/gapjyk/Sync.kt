package tm.gapjyk

import android.content.Context
import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL
import java.security.SecureRandom
import java.util.UUID

const val DEFAULT_PORT = 8765

/** Programmanyň ähli maglumat amallary şu ýerden geçýär. */
class Repo(ctx: Context, val db: Db = Db.get(ctx)) {
    val appCtx: Context = ctx.applicationContext

    val deviceId: String
        get() = db.setting("device_id") ?: UUID.randomUUID().toString().also { db.setSetting("device_id", it) }

    var role: String  // "server" (A telefon) ýa-da "client" (B telefon)
        get() = db.setting("role") ?: "server"
        set(v) = db.setSetting("role", v)

    var member: String
        get() = db.setting("member") ?: ""
        set(v) { db.setSetting("member", v); db.addMember(v) }

    var serverAddress: String
        get() = db.setting("server_address") ?: ""
        set(v) = db.setSetting("server_address", v.trim())

    var pairCode: String   // B telefonda girizilen kod
        get() = db.setting("pair_code") ?: ""
        set(v) = db.setSetting("pair_code", v.trim())

    /** A telefonda: täze jübütleme kody. Barlag üçin diňe heşi ulanylýar. */
    fun newServerPairCode(): String {
        val code = (100000 + SecureRandom().nextInt(900000)).toString()
        db.setSetting("server_pair_hash", sha256("gapjyk:$code"))
        db.setSetting("server_pair_shown", code) // ulanyja görkezmek üçin; "Kody gizle" basylanda pozulýar
        return code
    }
    fun shownPairCode(): String? = db.setting("server_pair_shown")
    fun hidePairCode() = db.setSetting("server_pair_shown", null)
    fun checkToken(token: String?): Boolean {
        if (db.setting("require_lan_code") != "1") return true
        val serverHash = db.setting("server_pair_hash")
        val cloudHash = CloudSync.joinCode(this)?.let { sha256("gapjyk:$it") }
        return token != null && (token == serverHash || token == cloudHash)
    }

    @Synchronized
    fun applyOnServer(incoming: Tx, source: String): Tx {
        val existing = db.find(incoming.id)
        // Konflikt düzgüni: iň soňky üýtgedilen wagt ýeňýär; deň bolsa enjam ID-si boýunça kesgitlenýär.
        val wins = existing == null || incoming.updatedAt > existing.updatedAt ||
            (incoming.updatedAt == existing.updatedAt && incoming.device > existing.device)
        if (!wins && existing != null) return existing
        val stored = incoming.copy(version = db.maxVersion() + 1, synced = true)
        db.write(stored, source)
        return stored
    }

    /** Sinhron usullary: bulut, router Wi-Fi, hotspot. Islendik birleşmede açyk bolup biler. */
    var cloudOn: Boolean
        get() = db.setting("mode_cloud") == "1"
        set(v) = db.setSetting("mode_cloud", if (v) "1" else "0")
    var wifiOn: Boolean
        get() = db.setting("mode_wifi") != "0"
        set(v) = db.setSetting("mode_wifi", if (v) "1" else "0")
    var hotspotOn: Boolean
        get() = db.setting("mode_hotspot") == "1"
        set(v) = db.setSetting("mode_hotspot", if (v) "1" else "0")

    /** Başga çeşmeden (bulut) gelen ýazgy: ID boýunça, iň täze updatedAt ýeňýär. true = üýtgedi. */
    @Synchronized
    fun mergeRemote(t: Tx, source: String): Boolean {
        val local = db.find(t.id)
        if (local != null && (local.updatedAt > t.updatedAt ||
            (local.updatedAt == t.updatedAt && local.device >= t.device))) return false
        if (role == "server") applyOnServer(t, source) else db.write(t.copy(synced = false, version = 0), source)
        return true
    }

    /** Ähli açyk usullar bilen sinhronlaşýar. */
    fun syncAll(): SyncClient.Result {
        synchronized(syncLock) {
            val results = ArrayList<SyncClient.Result>()
            if (cloudOn) results.add(CloudSync.sync(this))
            if (role == "client" && (wifiOn || hotspotOn)) results.add(SyncClient.sync(this))
            if (role == "server" && (wifiOn || hotspotOn)) {
                if (db.setting("server_on") == "1") ServerService.start(appCtx)
                if (!cloudOn) return if (db.setting("server_on") == "1") SyncClient.Result.Ok(0, 0)
                    else SyncClient.Result.Fail("Ýerli serweri açyň")
            }
            if (results.isEmpty()) return SyncClient.Result.Fail("Sinhron usuly saýlanmadyk")
            val failures = results.filterIsInstance<SyncClient.Result.Fail>()
            if (failures.isNotEmpty()) return SyncClient.Result.Fail(failures.joinToString(" · ") { it.message })
            return SyncClient.Result.Ok(results.filterIsInstance<SyncClient.Result.Ok>().sumOf { it.received },
                results.filterIsInstance<SyncClient.Result.Ok>().sumOf { it.sent })
        }
    }

    companion object { private val syncLock = Any() }

    /** Ulanyjy amal goşanda / üýtgedende / pozanda. */
    @Synchronized fun save(t: Tx) {
        val stamped = t.copy(updatedAt = maxOf(System.currentTimeMillis(), (db.find(t.id)?.updatedAt ?: 0) + 1), device = deviceId)
        if (role == "server") applyOnServer(stamped, "local")
        else db.write(stamped.copy(synced = false, version = 0), "local")
    }
}

/** A telefonda işleýän ýerli HTTP serwer. Wi-Fi we hotspot ulgamynda diňleýär. */
class GapjykServer(host: String, port: Int, private val repo: Repo) : NanoHTTPD(host, port) {
    override fun serve(session: IHTTPSession): Response {
        if (session.method == Method.OPTIONS) {
            return newFixedLengthResponse(Response.Status.NO_CONTENT, "text/plain", "").apply {
                addCorsHeaders(this)
            }
        }
        return try {
            when {
                session.uri == "/ping" -> json(JSONObject().put("ok", true).put("app", "gapjyk"))
                session.uri == "/sync" && session.method == Method.POST -> {
                    if (!repo.checkToken(session.headers["x-gapjyk-token"]))
                        return json(JSONObject().put("error", "unauthorized"), Response.Status.UNAUTHORIZED)
                    val files = HashMap<String, String>()
                    session.parseBody(files)
                    val body = JSONObject(files["postData"] ?: "{}")
                    val since = body.optLong("since", 0)
                    val changes = body.optJSONArray("changes") ?: JSONArray()
                    body.optJSONArray("cat")?.let { cats ->
                        for (i in 0 until cats.length()) repo.db.mergeCategory(Cat.fromJson(cats.getJSONObject(i)))
                    }
                    val accepted = JSONArray()
                    val resolved = ArrayList<Tx>()
                    for (i in 0 until changes.length()) {
                        val t = Tx.fromJson(changes.getJSONObject(i))
                        if (t.amount <= 0 || t.type !in setOf("income", "expense")) continue
                        resolved.add(repo.applyOnServer(t, "remote"))
                        accepted.put(t.id) // gaýtalanan haýyş şol bir ID bilen gelýär, täze ýazgy döretmeýär
                    }
                    val out = JSONArray()
                    val newer = repo.db.changedSince(since)
                    newer.forEach { out.put(it.toJson()) }
                    // Konfliktde utulan ýazgylar: serweriň nusgasyny yzyna iberýäris.
                    resolved.filter { r -> r.version <= since && newer.none { it.id == r.id } }.forEach { out.put(it.toJson()) }
                    json(JSONObject()
                        .put("accepted", accepted)
                        .put("changes", out)
                        .put("cat", JSONArray().apply { repo.db.allCategories().forEach { put(it.toJson()) } })
                        .put("version", repo.db.maxVersion())
                        .put("family", repo.db.familyName() ?: ""))
                }
                else -> json(JSONObject().put("error", "not found"), Response.Status.NOT_FOUND)
            }
        } catch (e: Exception) {
            json(JSONObject().put("error", e.message ?: "error"), Response.Status.INTERNAL_ERROR)
        }
    }

    private fun addCorsHeaders(res: Response) {
        res.addHeader("Access-Control-Allow-Origin", "*")
        res.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        res.addHeader("Access-Control-Allow-Headers", "Content-Type, X-Gapjyk-Token")
    }

    private fun json(o: JSONObject, s: Response.Status = Response.Status.OK): Response =
        newFixedLengthResponse(s, "application/json; charset=utf-8", o.toString()).also { addCorsHeaders(it) }
}

/** B telefonyň serwer bilen sinhronlaşmagy. */
object SyncClient {
    sealed class Result {
        data class Ok(val received: Int, val sent: Int) : Result()
        data class Fail(val message: String) : Result()
    }

    fun sync(repo: Repo): Result {
        val cands = candidates(repo)
        if (cands.isEmpty()) return Result.Fail("Serwer salgysy girizilmedik")
        var last: Result = Result.Fail("Serwer tapylmady")
        for (a in cands) {
            last = syncTo(repo, a)
            if (last is Result.Ok) { repo.db.setSetting("last_address", a); return last }
        }
        return last
    }

    /** Router: girizilen salgy. Hotspot: 192.168.43.1 we Wi-Fi şlýuzy (hotspot açan telefon). */
    fun candidates(repo: Repo): List<String> {
        return SyncRules.candidates(repo.serverAddress, repo.wifiOn, repo.hotspotOn,
            gatewayIp(repo.appCtx), repo.db.setting("last_address"))
    }

    fun probe(repo: Repo): String? {
        for (addr in candidates(repo)) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("http://${SyncRules.normalize(addr)}/ping")
                conn = ((wifiNetwork(repo.appCtx)?.openConnection(url) ?: url.openConnection()) as HttpURLConnection).apply {
                    requestMethod = "GET"; connectTimeout = 1400; readTimeout = 1400
                }
                if (conn.responseCode == 200) return addr
            } catch (_: Exception) {
            } finally {
                conn?.disconnect()
            }
        }
        return null
    }

    private fun syncTo(repo: Repo, addr: String): Result {
        val pending = repo.db.pending()
        // Full LAN snapshot also recovers after changing server or restoring its backup.
        val since = 0L
        val body = JSONObject().put("since", since).put("changes", JSONArray().apply { pending.forEach { put(it.toJson()) } })
            .put("cat", JSONArray().apply { repo.db.allCategories().forEach { put(it.toJson()) } })
        val effectiveCode = repo.pairCode.ifBlank { CloudSync.joinCode(repo).orEmpty() }
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("http://${SyncRules.normalize(addr)}/sync")
            conn = ((wifiNetwork(repo.appCtx)?.openConnection(url) ?: url.openConnection()) as HttpURLConnection).apply {
                requestMethod = "POST"; connectTimeout = 2500; readTimeout = 8000; doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                if (effectiveCode.isNotBlank()) {
                    setRequestProperty("X-Gapjyk-Token", sha256("gapjyk:$effectiveCode"))
                }
            }
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = conn.responseCode
            if (code == 401) return Result.Fail("Serwer baglanyşyk rugsadyny ret etdi")
            if (code != 200) return Result.Fail("Serwer ýalňyşlygy: $code")
            val res = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            res.optJSONArray("cat")?.let { cats ->
                for (i in 0 until cats.length()) repo.db.mergeCategory(Cat.fromJson(cats.getJSONObject(i)))
            }
            val accepted = res.getJSONArray("accepted")
            val acceptedIds = (0 until accepted.length()).map { accepted.getString(it) }.toSet()
            repo.db.markSyncedIfUnchanged(pending.filter { it.id in acceptedIds })
            val changes = res.getJSONArray("changes")
            for (i in 0 until changes.length()) {
                val t = Tx.fromJson(changes.getJSONObject(i))
                // Serwer esasy nusga: ýerde sinhronlanmadyk has täze üýtgeşme bolmasa, serweriňki ýazylýar.
                synchronized(repo) {
                    val current = repo.db.find(t.id)
                    if (SyncRules.acceptServer(current, t, pending.firstOrNull { it.id == t.id }))
                        repo.db.write(t.copy(synced = true), "server")
                }
            }
            repo.db.setSetting("last_version", res.getLong("version").toString())
            res.optString("family").takeIf { it.isNotBlank() }?.let {
                if (repo.db.familyName() != it) repo.db.createFamily(it, repo.member)
            }
            repo.db.setSetting("last_sync", System.currentTimeMillis().toString())
            Result.Ok(changes.length(), accepted.length())
        } catch (e: Exception) {
            Result.Fail("Serwere birigip bolmady (${e.javaClass.simpleName})")
        } finally {
            conn?.disconnect()
        }
    }

}

private fun isPrivateLanIpv4(ip: String): Boolean =
    ip.startsWith("192.168.") || ip.startsWith("10.") ||
        (ip.startsWith("172.") && ip.split(".").getOrNull(1)?.toIntOrNull()?.let { it in 16..31 } == true)

private fun isCellularOrTunnel(name: String): Boolean {
    val n = name.lowercase()
    return n.startsWith("rmnet") || n.startsWith("ccmni") || n.startsWith("pdp") ||
        n.startsWith("wwan") || n.startsWith("tun") || n.startsWith("ppp") ||
        n.startsWith("dummy") || n.startsWith("v4-")
}

private fun ifacePriority(name: String): Int {
    val n = name.lowercase()
    return when {
        n.startsWith("ap") || n.startsWith("swlan") || n.startsWith("softap") -> 0
        n.startsWith("wlan") -> 1
        n.startsWith("eth") -> 2
        else -> 3
    }
}

/** Telefonyň Wi-Fi ýa-da Hotspot ulgamyndaky IPv4 salgysy (mysal: 192.168.43.1 ýa-da 192.168.1.20). */
fun localIp(): String? = try {
    val addrs = NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback && !isCellularOrTunnel(it.name) }
        .sortedBy { ifacePriority(it.name) }
        .flatMap { it.inetAddresses.toList() }
        .filterIsInstance<Inet4Address>()
        .mapNotNull { it.hostAddress }
        .filter { isPrivateLanIpv4(it) }
    addrs.firstOrNull { it.startsWith("192.168.") } ?: addrs.firstOrNull()
} catch (e: Exception) { null }

/** Birikilen Wi-Fi ulgamynyň şlýuzy — hotspot we internetsiz routerlerde işleýär. */
@Suppress("DEPRECATION")
fun gatewayIp(ctx: Context): String? = try {
    val cm = ctx.getSystemService(android.net.ConnectivityManager::class.java)
    val lp = wifiNetwork(ctx)?.let { cm.getLinkProperties(it) }
    val dhcpServer = if (android.os.Build.VERSION.SDK_INT >= 30) lp?.dhcpServerAddress?.hostAddress else null
    val defaultRouteGw = lp?.routes?.firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }?.gateway?.hostAddress
    val anyRouteGw = lp?.routes?.firstOrNull {
        it.gateway is Inet4Address && it.gateway?.isAnyLocalAddress == false
    }?.gateway?.hostAddress
    val wm = ctx.getSystemService(android.net.wifi.WifiManager::class.java)
    val g = wm?.dhcpInfo?.gateway ?: 0
    val s = wm?.dhcpInfo?.serverAddress ?: 0
    fun intToIp(v: Int): String? = if (v == 0) null else "${v and 0xff}.${v shr 8 and 0xff}.${v shr 16 and 0xff}.${v shr 24 and 0xff}"
    val wifiSubnetGw = lp?.linkAddresses?.mapNotNull { it.address as? Inet4Address }?.firstOrNull()?.hostAddress
        ?.let { ip -> if (ip.startsWith("192.168.")) ip.substringBeforeLast('.') + ".1" else null }
    listOfNotNull(defaultRouteGw, dhcpServer, anyRouteGw, intToIp(g), intToIp(s), wifiSubnetGw)
        .firstOrNull { it != "0.0.0.0" && isPrivateLanIpv4(it) }
} catch (e: Exception) { null }

fun wifiNetwork(ctx: Context): android.net.Network? = try {
    val cm = ctx.getSystemService(android.net.ConnectivityManager::class.java)
    cm.allNetworks.firstOrNull { cm.getNetworkCapabilities(it)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) == true }
} catch (e: Exception) { null }
