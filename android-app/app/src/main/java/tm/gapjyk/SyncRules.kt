package tm.gapjyk

/** Shared deterministic decisions for local and cloud synchronization. */
object SyncRules {
    fun normalize(address: String): String = address.trim().removePrefix("http://")
        .trimEnd('/').let { if (':' in it) it else "$it:$DEFAULT_PORT" }

    fun candidates(address: String, wifi: Boolean, hotspot: Boolean, gateway: String?, last: String?): List<String> {
        val values = linkedSetOf<String>()
        if ((wifi || hotspot) && address.isNotBlank()) values.add(normalize(address))
        if (wifi || hotspot) {
            gateway?.takeIf { it.isNotBlank() }?.let { values.add(normalize(it)) }
            last?.takeIf { it.isNotBlank() }?.let { values.add(normalize(it)) }
        }
        if (hotspot || (wifi && address.isBlank())) {
            values.add(normalize("192.168.43.1"))
        }
        return values.toList()
    }

    fun sameRecord(a: Tx, b: Tx): Boolean = a.id == b.id && a.type == b.type && a.amount == b.amount &&
        a.category == b.category && a.note == b.note && a.date == b.date && a.member == b.member &&
        a.updatedAt == b.updatedAt && a.deleted == b.deleted

    fun acceptServer(local: Tx?, remote: Tx, sent: Tx?): Boolean = local == null ||
        remote.updatedAt > local.updatedAt ||
        (remote.updatedAt == local.updatedAt && (remote.device >= local.device ||
            (sent != null && sameRecord(local, sent))))
}