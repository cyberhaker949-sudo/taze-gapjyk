package tm.gapjyk

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * SQLite maglumat bazasy. DB_VERSION ulaldylanda onUpgrade içinde
 * köne maglumatlary pozman täze gurluşa geçiriň (ALTER TABLE ...).
 */
class Db internal constructor(ctx: Context, name: String = "gapjyk.db") : SQLiteOpenHelper(ctx, name, null, DB_VERSION) {

    companion object {
        const val DB_VERSION = 2
        @Volatile private var inst: Db? = null
        fun get(ctx: Context) = inst ?: synchronized(this) { inst ?: Db(ctx.applicationContext).also { inst = it } }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE family(id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, created_at INTEGER NOT NULL)""")
        db.execSQL("""CREATE TABLE family_member(name TEXT PRIMARY KEY, created_at INTEGER NOT NULL)""")
        db.execSQL("""CREATE TABLE device(id TEXT PRIMARY KEY, name TEXT, last_seen INTEGER)""")
        db.execSQL("""CREATE TABLE category(name TEXT NOT NULL, type TEXT NOT NULL, created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(name,type))""")
        seedCategories(db)
        db.execSQL("""CREATE TABLE tx(
            id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('income','expense')),
            amount INTEGER NOT NULL CHECK(amount > 0), currency TEXT NOT NULL,
            category TEXT NOT NULL, note TEXT NOT NULL, date INTEGER NOT NULL,
            member TEXT NOT NULL, device TEXT NOT NULL,
            created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
            deleted INTEGER NOT NULL DEFAULT 0, synced INTEGER NOT NULL DEFAULT 0,
            version INTEGER NOT NULL DEFAULT 0)""")
        db.execSQL("CREATE INDEX tx_date ON tx(date)")
        db.execSQL("CREATE INDEX tx_version ON tx(version)")
        // SyncQueue: tx.synced=0 bolan ýazgylar nobat hökmünde ulanylýar.
        db.execSQL("""CREATE TABLE change_log(id INTEGER PRIMARY KEY AUTOINCREMENT, tx_id TEXT, action TEXT, source TEXT, at INTEGER, payload TEXT)""")
        db.execSQL("""CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT)""")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE category ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE category ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0")
            seedCategories(db) // köne bazalara standart kategoriýalary goşýar, bar bolanlary üýtgetmeýär
        }
    }

    /** Standart kategoriýalary goşýar (öň bar bolanlary üýtgetmeýär). */
    private fun seedCategories(db: SQLiteDatabase) {
        val now = System.currentTimeMillis()
        (Categories.income.map { it to "income" } + Categories.expense.map { it to "expense" }).forEach { (n, t) ->
            db.insertWithOnConflict("category", null, ContentValues().apply {
                put("name", n); put("type", t); put("created_at", now); put("updated_at", 0); put("deleted", 0)
            }, SQLiteDatabase.CONFLICT_IGNORE)
        }
    }

    // ---------- Sazlamalar ----------
    fun setting(key: String): String? =
        readableDatabase.rawQuery("SELECT value FROM app_settings WHERE key=?", arrayOf(key)).use {
            if (it.moveToFirst()) it.getString(0) else null
        }

    fun setSetting(key: String, value: String?) {
        if (value == null) writableDatabase.delete("app_settings", "key=?", arrayOf(key))
        else writableDatabase.insertWithOnConflict("app_settings", null,
            ContentValues().apply { put("key", key); put("value", value) }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun familyName(): String? = readableDatabase.rawQuery("SELECT name FROM family WHERE id=1", null).use {
        if (it.moveToFirst()) it.getString(0) else null
    }

    fun createFamily(name: String, member: String) {
        val now = System.currentTimeMillis()
        writableDatabase.insertWithOnConflict("family", null,
            ContentValues().apply { put("id", 1); put("name", name); put("created_at", now) }, SQLiteDatabase.CONFLICT_REPLACE)
        addMember(member)
    }

    fun addMember(name: String) {
        if (name.isBlank()) return
        writableDatabase.insertWithOnConflict("family_member", null,
            ContentValues().apply { put("name", name); put("created_at", System.currentTimeMillis()) }, SQLiteDatabase.CONFLICT_IGNORE)
    }

    // ---------- Kategoriýalar ----------
    /** Sanawda görkezilýän (pozulmadyk) kategoriýa ady. */
    fun categories(type: String): List<String> =
        readableDatabase.rawQuery("SELECT name FROM category WHERE type=? AND deleted=0 ORDER BY created_at", arrayOf(type)).use { c ->
            buildList { while (c.moveToNext()) add(c.getString(0)) }
        }

    fun customCategories(type: String): List<String> = categories(type)

    /** Täze kategoriýa goşmak ýa-da öň pozulanyny dikeltmek. */
    fun addCategory(name: String, type: String) {
        if (name.isBlank()) return
        writableDatabase.insertWithOnConflict("category", null, ContentValues().apply {
            put("name", name.trim()); put("type", type); put("created_at", System.currentTimeMillis())
            put("updated_at", System.currentTimeMillis()); put("deleted", 0)
        }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    /** Kategoriýany pozmak: ýazgy galýar, diňe "pozulan" diýlip bellenýär. */
    fun removeCategory(name: String, type: String) {
        writableDatabase.execSQL(
            "UPDATE category SET deleted=1, updated_at=? WHERE name=? AND type=?",
            arrayOf(System.currentTimeMillis().toString(), name, type)
        )
    }

    fun allCategories(): List<Cat> =
        readableDatabase.rawQuery("SELECT name,type,updated_at,deleted FROM category", null).use { c ->
            buildList { while (c.moveToNext()) add(Cat(c.getString(0), c.getString(1), c.getLong(2), c.getInt(3) == 1)) }
        }

    /** Bulut üçin: şu wagtdan soň üýtgän kategoriýalar. */
    fun categoriesChangedSince(at: Long): List<Cat> =
        readableDatabase.rawQuery("SELECT name,type,updated_at,deleted FROM category WHERE updated_at>?", arrayOf(at.toString())).use { c ->
            buildList { while (c.moveToNext()) add(Cat(c.getString(0), c.getString(1), c.getLong(2), c.getInt(3) == 1)) }
        }

    /** Başga çeşmeden gelen kategoriýa: ID (name+type) boýunça, iň täze updatedAt ýeňýär. */
    @Synchronized
    fun mergeCategory(c: Cat): Boolean {
        if (c.name.isBlank() || c.type !in setOf("income", "expense")) return false
        val cur = readableDatabase.rawQuery("SELECT updated_at,deleted FROM category WHERE name=? AND type=?", arrayOf(c.name, c.type)).use {
            if (it.moveToFirst()) Cat(c.name, c.type, it.getLong(0), it.getInt(1) == 1) else null
        }
        if (!c.shouldReplace(cur)) return false
        writableDatabase.insertWithOnConflict("category", null, ContentValues().apply {
            put("name", c.name); put("type", c.type); put("created_at", System.currentTimeMillis())
            put("updated_at", c.updatedAt); put("deleted", if (c.deleted) 1 else 0)
        }, SQLiteDatabase.CONFLICT_REPLACE)
        return true
    }

    /** Ätiýaçlyk faýlyndan dikeltmek: kategoriýa sanawyny çalşýar. */
    fun replaceCategories(list: List<Cat>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("category", null, null)
            list.forEach { c ->
                db.insertWithOnConflict("category", null, ContentValues().apply {
                    put("name", c.name); put("type", c.type); put("created_at", System.currentTimeMillis())
                    put("updated_at", c.updatedAt); put("deleted", if (c.deleted) 1 else 0)
                }, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    // ---------- Amallar ----------
    private fun Cursor.toTx() = Tx(
        id = getString(0), type = getString(1), amount = getLong(2), currency = getString(3),
        category = getString(4), note = getString(5), date = getLong(6), member = getString(7),
        device = getString(8), createdAt = getLong(9), updatedAt = getLong(10),
        deleted = getInt(11) == 1, synced = getInt(12) == 1, version = getLong(13),
    )

    private val cols = "id,type,amount,currency,category,note,date,member,device,created_at,updated_at,deleted,synced,version"

    fun allTx(includeDeleted: Boolean = false): List<Tx> =
        readableDatabase.rawQuery(
            "SELECT $cols FROM tx ${if (includeDeleted) "" else "WHERE deleted=0"} ORDER BY date DESC, created_at DESC", null
        ).use { c -> buildList { while (c.moveToNext()) add(c.toTx()) } }

    fun find(id: String): Tx? = readableDatabase.rawQuery("SELECT $cols FROM tx WHERE id=?", arrayOf(id)).use {
        if (it.moveToFirst()) it.toTx() else null
    }

    fun pending(): List<Tx> = readableDatabase.rawQuery("SELECT $cols FROM tx WHERE synced=0", null)
        .use { c -> buildList { while (c.moveToNext()) add(c.toTx()) } }

    fun changedSince(version: Long): List<Tx> =
        readableDatabase.rawQuery("SELECT $cols FROM tx WHERE version>? ORDER BY version", arrayOf(version.toString()))
            .use { c -> buildList { while (c.moveToNext()) add(c.toTx()) } }

    fun maxVersion(): Long = readableDatabase.rawQuery("SELECT COALESCE(MAX(version),0) FROM tx", null).use {
        it.moveToFirst(); it.getLong(0)
    }

    fun write(t: Tx, source: String) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val action = if (t.deleted) "delete" else if (find(t.id) == null) "create" else "update"
            db.insertWithOnConflict("tx", null, ContentValues().apply {
                put("id", t.id); put("type", t.type); put("amount", t.amount); put("currency", t.currency)
                put("category", t.category); put("note", t.note); put("date", t.date); put("member", t.member)
                put("device", t.device); put("created_at", t.createdAt); put("updated_at", t.updatedAt)
                put("deleted", if (t.deleted) 1 else 0); put("synced", if (t.synced) 1 else 0); put("version", t.version)
            }, SQLiteDatabase.CONFLICT_REPLACE)
            // ChangeLog: möhüm üýtgeşmeler sessiz ýitmez ýaly ýazga alynýar.
            db.insert("change_log", null, ContentValues().apply {
                put("tx_id", t.id); put("action", action); put("source", source)
                put("at", System.currentTimeMillis()); put("payload", t.toJson().toString())
            })
            addMember(t.member)
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    /** Bulut üçin: şu wagtdan soň telefonda (bulutdan däl) ýazylan amallar. */
    fun changedLocallySince(at: Long): List<Tx> = readableDatabase.rawQuery(
        "SELECT DISTINCT tx_id FROM change_log WHERE at>? AND source<>'cloud'", arrayOf(at.toString())
    ).use { c -> buildList { while (c.moveToNext()) find(c.getString(0))?.let { add(it) } } }

    fun markSynced(ids: Collection<String>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            ids.forEach { db.execSQL("UPDATE tx SET synced=1 WHERE id=?", arrayOf(it)) }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    /** Acknowledging an older request must leave a concurrently edited row pending. */
    fun markSyncedIfUnchanged(sent: Collection<Tx>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            sent.forEach { db.execSQL("UPDATE tx SET synced=1 WHERE id=? AND updated_at=? AND device=?",
                arrayOf(it.id, it.updatedAt, it.device)) }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    /** Ätiýaçlyk faýlyndan dikeltmek: ähli amallary çalşýar. */
    fun replaceAll(list: List<Tx>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("tx", null, null)
            list.forEach { write(it, "restore") }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
}
