package tm.gapjyk

import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID

/** Ähli pul möçberleri teňňede (1 TMT = 100 teňňe) Long görnüşinde saklanýar — float ulanylmaýar. */
data class Tx(
    val id: String = UUID.randomUUID().toString(),
    val type: String,          // "income" ýa-da "expense"
    val amount: Long,          // teňňe
    val currency: String = "TMT",
    val category: String,
    val note: String = "",
    val date: Long,            // millisekunt
    val member: String,
    val device: String,
    val createdAt: Long,
    val updatedAt: Long,
    val deleted: Boolean = false,
    val synced: Boolean = false,
    val version: Long = 0,     // serwer tarapyndan berilýän tertip belgisi
) {
    val isIncome get() = type == "income"

    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("type", type).put("amount", amount).put("currency", currency)
        .put("category", category).put("note", note).put("date", date).put("member", member)
        .put("device", device).put("createdAt", createdAt).put("updatedAt", updatedAt)
        .put("deleted", deleted).put("version", version)

    companion object {
        fun fromJson(o: JSONObject) = Tx(
            id = o.getString("id"), type = o.getString("type"), amount = o.getLong("amount"),
            currency = o.optString("currency", "TMT"), category = o.getString("category"),
            note = o.optString("note", ""), date = o.getLong("date"), member = o.getString("member"),
            device = o.optString("device", ""), createdAt = o.getLong("createdAt"),
            updatedAt = o.getLong("updatedAt"), deleted = o.optBoolean("deleted", false),
            version = o.optLong("version", 0),
        )
    }
}

object Money {
    /** "12,50" -> 1250. Nädogry ýa-da ≤ 0 bolsa null. */
    fun parse(input: String): Long? {
        val s = input.trim().replace(',', '.').replace(" ", "")
        if (!Regex("""^\d{1,12}(\.\d{1,2})?$""").matches(s)) return null
        val parts = s.split('.')
        val whole = parts[0].toLong()
        val frac = (parts.getOrElse(1) { "" } + "00").substring(0, 2).toLong()
        val v = whole * 100 + frac
        return if (v > 0) v else null
    }

    fun format(t: Long): String {
        val sign = if (t < 0) "-" else ""
        val a = kotlin.math.abs(t)
        val whole = (a / 100).toString().reversed().chunked(3).joinToString(" ").reversed()
        return "$sign$whole,${(a % 100).toString().padStart(2, '0')} TMT"
    }
}

object Categories {
    val income = listOf("Aýlyk", "Söwda girdejisi", "Goşmaça girdeji", "Sowgat", "Beýleki girdeji")
    val expense = listOf(
        "Azyk", "Ulag", "Jaý we kommunal tölegler", "Saglyk", "Geýim",
        "Çaga çykdajylary", "Bilim", "Dynç alyş", "Beýleki çykdajylar",
    )
}

/**
 * Kategoriýa ýazgysy. `deleted` = ulanyjy pozy: sanawda görünmeýär,
 * ýöne köne amallaryň kategoriýa ady üýtgemeýär.
 */
data class Cat(
    val name: String,
    val type: String,          // "income" ýa-da "expense"
    val updatedAt: Long,
    val deleted: Boolean = false,
) {
    fun shouldReplace(local: Cat?): Boolean = local == null || updatedAt > local.updatedAt ||
        (updatedAt == local.updatedAt && deleted && !local.deleted)

    fun toJson(): JSONObject = JSONObject()
        .put("name", name).put("type", type).put("updatedAt", updatedAt).put("deleted", deleted)

    companion object {
        fun fromJson(o: JSONObject) = Cat(
            name = o.getString("name"), type = o.getString("type"),
            updatedAt = o.optLong("updatedAt", 0), deleted = o.optBoolean("deleted", false),
        )
    }
}

fun sha256(s: String): String =
    MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
