package tm.gapjyk

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * Bulut arkaly sinhron (internet bar wagty). Web Gapjyk bilen şol bir hasap we maşgala ulanylýar.
 * Ýazgylar ilki telefonda saklanýar; bulut bilen ID + updatedAt boýunça (iň täzesi ýeňýär) birleşdirilýär.
 */
object CloudSync {
    private const val URL_BASE = "https://qjgctixoqlzgokuvonjl.supabase.co"
    private const val KEY = "sb_publishable_0pntaD_-y5Uj4wJqUuODPA_JBoBfvyl"

    private fun iso(ms: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(ms)
    fun parseIso(s: String): Long {
        // 2026-12-01T06:16:00.123456+00:00 ýaly
        val m = Regex("""(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?""").find(s) ?: return 0
        val frac = (m.groupValues[3].drop(1) + "000").take(3)
        var tz = m.groupValues[4].ifEmpty { "Z" }.replace(":", "")
        if (tz == "Z") tz = "+0000"
        return SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSSZ", Locale.US)
            .parse("${m.groupValues[1]} ${m.groupValues[2]}.$frac$tz")?.time ?: 0
    }

    private class Http(val code: Int, val body: String)
    private fun call(method: String, path: String, body: String?, token: String?, prefer: String? = null): Http {
        val c = (URL(URL_BASE + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method; connectTimeout = 6000; readTimeout = 12000
            setRequestProperty("apikey", KEY)
            setRequestProperty("Content-Type", "application/json")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
            if (prefer != null) setRequestProperty("Prefer", prefer)
            if (body != null) { doOutput = true; outputStream.use { it.write(body.toByteArray()) } }
        }
        return try {
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            Http(code, text)
        } finally { c.disconnect() }
    }

    fun loggedIn(repo: Repo) = repo.db.setting("cloud_refresh") != null
    fun email(repo: Repo) = repo.db.setting("cloud_email")
    fun joinCode(repo: Repo) = repo.db.setting("cloud_join_code")

    private fun saveTokens(repo: Repo, o: JSONObject) {
        repo.db.setSetting("cloud_access", o.getString("access_token"))
        repo.db.setSetting("cloud_refresh", o.getString("refresh_token"))
        repo.db.setSetting("cloud_uid", o.getJSONObject("user").getString("id"))
    }

    /** null = üstünlikli, ýogsam ýalňyşlyk teksti. */
    @Synchronized fun login(repo: Repo, email: String, password: String): String? = try {
        val r = call("POST", "/auth/v1/token?grant_type=password",
            JSONObject().put("email", email.trim()).put("password", password).toString(), null)
        if (r.code != 200) failure("Hasaba giriş", r.code)
        else {
            saveTokens(repo, JSONObject(r.body)); repo.db.setSetting("cloud_email", email.trim())
            repo.db.setSetting("cloud_pull", null); repo.db.setSetting("cloud_push", "0")
            repo.db.setSetting("cloud_family", null)
            null
        }
    } catch (e: Exception) { "Internet ýok ýa-da bulut elýetmez" }

    /** Täze bulut hasabyny açmak. Pair(errorOrNull, needsEmailConfirmation). */
    @Synchronized fun signup(repo: Repo, email: String, password: String): Pair<String?, Boolean> = try {
        val r = call("POST", "/auth/v1/signup",
            JSONObject().put("email", email.trim()).put("password", password).toString(), null)
        if (r.code !in 200..299) failure("Hasap açmak", r.code) to false
        else {
            val o = JSONObject(r.body)
            if (o.has("access_token") && o.has("refresh_token")) {
                saveTokens(repo, o); repo.db.setSetting("cloud_email", email.trim())
                repo.db.setSetting("cloud_family", null)
                null to false
            } else {
                null to true
            }
        }
    } catch (e: Exception) { "Internet ýok ýa-da bulut elýetmez" to false }

    @Synchronized fun joinFamily(repo: Repo, code: String, displayName: String): String? = try {
        val r = authed(repo, "POST", "/rest/v1/rpc/join_family",
            JSONObject().put("_code", code.trim()).put("_display_name", displayName.trim().ifBlank { "Agza" }).toString())
        if (r.code !in 200..299) "Kod nädogry ýa-da goşulyp bolmady (${r.code})"
        else {
            repo.db.setSetting("cloud_family", null)
            null
        }
    } catch (e: Exception) { "Internet ýok ýa-da bulut elýetmez" }

    fun logout(repo: Repo) {
        listOf("cloud_access", "cloud_refresh", "cloud_uid", "cloud_family", "cloud_email", "cloud_join_code", "cloud_pull", "cloud_push")
            .forEach { repo.db.setSetting(it, null) }
    }

    private fun refresh(repo: Repo): Boolean {
        val rt = repo.db.setting("cloud_refresh") ?: return false
        val r = call("POST", "/auth/v1/token?grant_type=refresh_token", JSONObject().put("refresh_token", rt).toString(), null)
        if (r.code != 200) return false
        saveTokens(repo, JSONObject(r.body)); return true
    }

    private fun authed(repo: Repo, method: String, path: String, body: String? = null, prefer: String? = null): Http {
        var r = call(method, path, body, repo.db.setting("cloud_access"), prefer)
        if (r.code == 401 && refresh(repo)) r = call(method, path, body, repo.db.setting("cloud_access"), prefer)
        return r
    }

    @Synchronized fun sync(repo: Repo): SyncClient.Result {
        if (!loggedIn(repo)) return SyncClient.Result.Fail("Bulut hasabyna girilmedik")
        return try {
            val uid = repo.db.setting("cloud_uid") ?: return SyncClient.Result.Fail("Bulut hasabyna täzeden giriň")
            // Re-read membership rather than trusting an obsolete cached family.
            var membership = authed(repo, "GET", "/rest/v1/family_members?select=family_id&user_id=eq.$uid")
            if (membership.code != 200) return SyncClient.Result.Fail(failure("Maşgala", membership.code))
            if (JSONArray(membership.body).length() == 0) {
                val created = authed(repo, "POST", "/rest/v1/rpc/create_family", JSONObject()
                    .put("_name", repo.db.familyName() ?: "Maşgala").put("_display_name", repo.member.ifBlank { "Agza" }).toString())
                // Another phone may have created this account's family at the same time.
                membership = authed(repo, "GET", "/rest/v1/family_members?select=family_id&user_id=eq.$uid")
                if (membership.code != 200 || JSONArray(membership.body).length() == 0)
                    return SyncClient.Result.Fail(failure("Maşgala döredilmedi", created.code))
            }
            val fam = JSONArray(membership.body).getJSONObject(0).getString("family_id")
            repo.db.setSetting("cloud_family", fam)
            val family = authed(repo, "GET", "/rest/v1/families?select=name,join_code&id=eq.$fam")
            if (family.code != 200) return SyncClient.Result.Fail(failure("Maşgala ady", family.code))
            JSONArray(family.body).optJSONObject(0)?.let { obj ->
                obj.optString("name").takeIf { it.isNotBlank() }?.let {
                    if (repo.db.familyName() != it) repo.db.createFamily(it, repo.member)
                }
                obj.optString("join_code").takeIf { it.isNotBlank() }?.let {
                    repo.db.setSetting("cloud_join_code", it)
                }
            }
            // Stable full snapshots recover old cursors, equal timestamps, restores and LAN imports.
            var received = 0
            fun pull(): Map<String, Tx> {
                val rows = linkedMapOf<String, Tx>()
                var offset = 0
                while (true) {
                    val r = authed(repo, "GET", "/rest/v1/transactions?select=*&family_id=eq.$fam&order=id.asc&limit=1000&offset=$offset")
                    check(r.code == 200) { failure("Bulutdan almak", r.code) }
                    val a = JSONArray(r.body)
                    for (i in 0 until a.length()) {
                        val o = a.getJSONObject(i)
                        val t = Tx(id = o.getString("id"), type = o.getString("type"), amount = o.getLong("amount"),
                            category = o.getString("category"), note = o.optString("note", ""), date = parseIso(o.getString("date")),
                            member = o.getString("member_name"), device = "cloud", createdAt = parseIso(o.getString("date")),
                            updatedAt = parseIso(o.getString("updated_at")), deleted = o.optBoolean("deleted", false))
                        rows[t.id] = t
                        if (repo.mergeRemote(t, "cloud")) received++
                    }
                    if (a.length() < 1000) break
                    offset += a.length()
                }
                return rows
            }
            val remote = pull()
            var sent = 0
            for (t in repo.db.allTx(includeDeleted = true)) {
                val existing = remote[t.id]
                if (existing != null && existing.updatedAt >= t.updatedAt) continue
                val payload = JSONObject().put("id", t.id).put("family_id", fam).put("user_id", uid)
                    .put("member_name", t.member).put("type", t.type).put("amount", t.amount)
                    .put("category", t.category).put("note", t.note).put("date", iso(t.date))
                    .put("updated_at", iso(t.updatedAt)).put("deleted", t.deleted)
                val r = if (existing == null) authed(repo, "POST", "/rest/v1/transactions?on_conflict=id", payload.toString(),
                    "resolution=ignore-duplicates,return=minimal")
                else authed(repo, "PATCH", "/rest/v1/transactions?id=eq.${t.id}&family_id=eq.$fam&updated_at=lt.${URLEncoder.encode(iso(t.updatedAt), "UTF-8")}", payload.toString())
                if (r.code !in 200..299) return SyncClient.Result.Fail(failure("Buluda ibermek", r.code))
                sent++
            }
            val confirmed = if (sent > 0) pull() else remote
            if (repo.role == "server" || (!repo.wifiOn && !repo.hotspotOn)) {
                val ids = confirmed.values.filter { remoteTx -> repo.db.find(remoteTx.id)?.let { SyncRules.sameRecord(it, remoteTx) } == true }.map { it.id }
                repo.db.markSynced(ids)
            }
            val catError = syncCategories(repo, fam)
            if (catError != null) return SyncClient.Result.Fail(catError)
            repo.db.setSetting("cloud_last", System.currentTimeMillis().toString())
            SyncClient.Result.Ok(received, sent)
        } catch (e: IllegalStateException) {
            SyncClient.Result.Fail(e.message ?: "Bulut sinhrony tamamlanmady")
        } catch (e: Exception) {
            SyncClient.Result.Fail("Internet ýok (${e.javaClass.simpleName})")
        }
    }

    private fun failure(action: String, code: Int): String = when (code) {
        400 -> "$action: maglumat ýa-da e-poçta/parol nädogry (400)"
        401 -> "$action: hasabyna täzeden giriň (401)"
        403 -> "$action: bu maşgala üçin rugsat ýok (403)"
        else -> "$action: hyzmat elýeter däl ($code); täzeden synanyşyň"
    }

    private fun syncCategories(repo: Repo, family: String): String? {
        val remote = HashMap<Pair<String, String>, Long>()
        var offset = 0
        while (true) {
            val r = authed(repo, "GET", "/rest/v1/categories?select=*&family_id=eq.$family&order=id.asc&limit=1000&offset=$offset")
            if (r.code != 200) return "Kategoriýalar alynmady: ${r.code}"
            val rows = JSONArray(r.body)
            for (i in 0 until rows.length()) {
                val o = rows.getJSONObject(i)
                val cat = Cat(o.getString("name"), o.getString("kind"), parseIso(o.getString("updated_at")), o.getBoolean("deleted"))
                remote[cat.name to cat.type] = cat.updatedAt
                repo.db.mergeCategory(cat)
            }
            if (rows.length() < 1000) break
            offset += 1000
        }
        for (cat in repo.db.allCategories()) {
            val timestamp = remote[cat.name to cat.type]
            if (timestamp != null && timestamp >= cat.updatedAt) continue
            val payload = JSONObject().put("family_id", family).put("kind", cat.type).put("name", cat.name)
                .put("deleted", cat.deleted).put("updated_at", iso(cat.updatedAt))
            val r = if (timestamp == null) {
                authed(repo, "POST", "/rest/v1/categories?on_conflict=family_id,kind,name", payload.toString(), "resolution=ignore-duplicates,return=minimal")
            } else {
                val name = URLEncoder.encode(cat.name, "UTF-8")
                val stamp = URLEncoder.encode(iso(cat.updatedAt), "UTF-8")
                authed(repo, "PATCH", "/rest/v1/categories?family_id=eq.$family&kind=eq.${cat.type}&name=eq.$name&updated_at=lt.$stamp", payload.toString())
            }
            if (r.code !in 200..299) return "Kategoriýalar iberilmedi: ${r.code}"
        }
        return null
    }
}
