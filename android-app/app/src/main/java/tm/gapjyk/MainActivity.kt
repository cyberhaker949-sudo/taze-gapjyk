package tm.gapjyk

import android.Manifest
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

// ---------- Reňkler ----------
val DarkGreen = Color(0xFF1F4A3C)
val Green2 = Color(0xFF2F6B55)
val Bg = Color(0xFFF2F5F3)
val Chip = Color(0xFFE3EAE6)
val IncomeC = Color(0xFF2E9E5B)
val ExpenseC = Color(0xFFD64541)
val WarnC = Color(0xFFE08A1E)
val Muted = Color(0xFF6B7A73)

private val dateFmt = SimpleDateFormat("dd.MM.yyyy", Locale.US)
private val dateTimeFmt = SimpleDateFormat("dd.MM.yyyy HH:mm", Locale.US)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val repo = Repo(this)
        if (repo.role == "server" && repo.db.familyName() != null && repo.db.setting("server_on") == "1") ServerService.start(this)
        SyncWorker.schedule(this)
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = DarkGreen, background = Bg, surface = Color.White)) {
                Surface(Modifier.fillMaxSize(), color = Bg) { GapjykApp(repo) }
            }
        }
    }
}

enum class Tab(val label: String) { Home("Baş"), List("Amallar"), Add("Goşmak"), Reports("Hasabat"), Settings("Sazlama") }

@Composable
fun GapjykApp(repo: Repo) {
    val ctx = LocalContext.current
    var tick by remember { mutableIntStateOf(0) }
    val refresh: () -> Unit = { tick++ }
    var family by remember { mutableStateOf(repo.db.familyName()) }
    var syncMsg by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    var syncing by remember { mutableStateOf(false) }

    val notifPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) { if (Build.VERSION.SDK_INT >= 33) notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS) }

    if (family == null) {
        SetupScreen(repo) { family = repo.db.familyName(); refresh() }
        return
    }

    var wifiConnected by remember { mutableStateOf(wifiNetwork(ctx) != null) }
    var wasWifiConnected by remember { mutableStateOf(wifiConnected) }
    val lifecycleOwner = LocalLifecycleOwner.current

    val doSync: () -> Unit = {
        if (!syncing) scope.launch {
            syncing = true
            syncMsg = "Sinhronlaşýar…"
            val r = withContext(Dispatchers.IO) { repo.syncAll() }
            syncMsg = when (r) { is SyncClient.Result.Ok -> null; is SyncClient.Result.Fail -> r.message }
            syncing = false
            family = repo.db.familyName(); refresh()
        }
    }

    DisposableEffect(ctx, lifecycleOwner) {
        val cm = ctx.getSystemService(ConnectivityManager::class.java)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                wifiConnected = wifiNetwork(ctx) != null
                if (wifiConnected && !wasWifiConnected) {
                    wasWifiConnected = true
                    doSync()
                }
            }
            override fun onLost(network: Network) {
                wifiConnected = wifiNetwork(ctx) != null
                if (!wifiConnected) wasWifiConnected = false
            }
        }
        try {
            val req = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
            cm.registerNetworkCallback(req, callback)
        } catch (_: Exception) {}
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                val nowConnected = wifiNetwork(ctx) != null
                wifiConnected = nowConnected
                if (nowConnected && !wasWifiConnected) {
                    wasWifiConnected = true
                    doSync()
                } else if (nowConnected && (repo.wifiOn || repo.hotspotOn)) {
                    doSync()
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            try { cm.unregisterNetworkCallback(callback) } catch (_: Exception) {}
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }
    // Açylanda we her 15 sekuntda: B telefon sinhronlaşýar, A telefon täze gelen ýazgylary görkezýär.
    LaunchedEffect(Unit) { while (true) { doSync(); refresh(); delay(15_000) } }

    var tab by remember { mutableStateOf(Tab.Home) }
    var editing by remember { mutableStateOf<Tx?>(null) }
    val txs = remember(tick) { repo.db.allTx() }
    val pendingCount = remember(tick) { repo.db.pending().size }

    Scaffold(
        containerColor = Bg,
        bottomBar = {
            NavigationBar(containerColor = Color.White) {
                Tab.entries.forEach { t ->
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = { if (t == Tab.Add) editing = null; tab = t },
                        icon = {
                            Icon(when (t) {
                                Tab.Home -> Icons.Default.Home; Tab.List -> Icons.Default.Receipt
                                Tab.Add -> Icons.Default.AddCircle; Tab.Reports -> Icons.Default.BarChart
                                Tab.Settings -> Icons.Default.Settings
                            }, contentDescription = t.label)
                        },
                        label = { Text(t.label, fontSize = 11.sp) },
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            when (tab) {
                Tab.Home -> HomeScreen(repo, family ?: "", txs, pendingCount, syncMsg)
                Tab.List -> ListScreen(txs,
                    onEdit = { editing = it; tab = Tab.Add },
                    onDelete = { repo.save(it.copy(deleted = true)); refresh(); doSync() })
                Tab.Add -> AddScreen(repo, editing) { t ->
                    repo.save(t); editing = null; tab = Tab.List; refresh(); doSync()
                    Toast.makeText(ctx, "Ýatda saklandy", Toast.LENGTH_SHORT).show()
                }
                Tab.Reports -> ReportsScreen(txs)
                Tab.Settings -> SettingsScreen(repo, pendingCount, syncMsg, wifiConnected, doSync) { family = repo.db.familyName(); refresh() }
            }
        }
    }
}

// ---------- Ilkinji gurnama ----------
@Composable
fun SetupScreen(repo: Repo, onDone: () -> Unit) {
    var fam by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("server") }
    var code by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current

    Column(
        Modifier.fillMaxSize().background(Brush.linearGradient(listOf(DarkGreen, Green2))).padding(20.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.Center,
    ) {
        Card(shape = RoundedCornerShape(24.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Gapjyk", fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = DarkGreen)
                Text("Bu telefon haýsy?", color = Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = role == "server", onClick = { role = "server"; err = null }, label = { Text("1-nji telefon") })
                    FilterChip(selected = role == "client", onClick = { role = "client"; err = null }, label = { Text("2-nji telefon") })
                }
                if (role == "server") {
                    OutlinedTextField(fam, { fam = it }, label = { Text("Maşgala ady") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(name, { name = it }, label = { Text("Siziň adyňyz") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                } else {
                    OutlinedTextField(
                        code,
                        { v -> code = v.filter { it.isDigit() }.take(6) },
                        label = { Text("1-nji telefonyň 6 sanly kody") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text("Diňe 6 sanly jübütleme kody gerek — başga hiç zat gerek däl.", fontSize = 12.sp, color = Muted)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = {
                            try { ctx.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS)) }
                            catch (_: Exception) { try { ctx.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS)) } catch (_: Exception) {} }
                        }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp)) {
                            Text("Hotspota baglan", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        OutlinedButton(onClick = {
                            try { ctx.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS)) }
                            catch (_: Exception) { try { ctx.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS)) } catch (_: Exception) {} }
                        }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp)) {
                            Text("Routere baglan", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                err?.let { Text(it, color = ExpenseC) }
                Button(
                    enabled = !busy && (if (role == "server") fam.isNotBlank() && name.isNotBlank() else code.length == 6),
                    onClick = {
                        repo.role = role
                        if (role == "server") {
                            repo.member = name.trim()
                            repo.db.createFamily(fam.trim(), name.trim())
                            repo.newServerPairCode()
                            repo.db.setSetting("server_on", "1")
                            ServerService.start(ctx)
                            onDone()
                        } else {
                            val cleanMem = name.trim().ifBlank { "2-nji telefon" }
                            repo.member = cleanMem
                            repo.pairCode = code
                            repo.wifiOn = true; repo.hotspotOn = true
                            busy = true; err = null
                            scope.launch {
                                withContext(Dispatchers.IO) { SyncClient.sync(repo) }
                                busy = false
                                if (repo.db.familyName() == null) repo.db.createFamily("Maşgala", cleanMem)
                                onDone()
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(14.dp),
                ) { Text(if (busy) "Birikýär..." else "Makulla we içine gir", fontWeight = FontWeight.Bold) }
            }
        }
    }
}

// ---------- Umumy bölekler ----------
@Composable
fun WhiteCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White), elevation = CardDefaults.cardElevation(1.dp)) {
        Column(Modifier.padding(16.dp), content = content)
    }
}

@Composable
fun TxRow(t: Tx, actions: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        val c = if (t.isIncome) IncomeC else ExpenseC
        Box(Modifier.size(40.dp).clip(CircleShape).background(c.copy(alpha = .14f)), contentAlignment = Alignment.Center) {
            Icon(if (t.isIncome) Icons.Default.SouthWest else Icons.Default.NorthEast, contentDescription = null, tint = c)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(t.category, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val extra = if (t.note.isNotBlank()) " · ${t.note}" else ""
            Text("${dateFmt.format(Date(t.date))} · ${t.member}$extra", fontSize = 12.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!t.synced) Text("sinhronlanmadyk", fontSize = 11.sp, color = WarnC, fontWeight = FontWeight.SemiBold)
        }
        Text((if (t.isIncome) "+" else "−") + Money.format(t.amount), color = c, fontWeight = FontWeight.Bold)
        actions?.invoke()
    }
}

fun totals(list: List<Tx>): Triple<Long, Long, Long> {
    val inc = list.filter { !it.deleted && it.isIncome }.sumOf { it.amount }
    val exp = list.filter { !it.deleted && !it.isIncome }.sumOf { it.amount }
    return Triple(inc, exp, inc - exp)
}

fun periodStart(p: String): Long {
    val c = Calendar.getInstance()
    c.set(Calendar.HOUR_OF_DAY, 0); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
    when (p) {
        "week" -> { val back = (c.get(Calendar.DAY_OF_WEEK) + 5) % 7; c.add(Calendar.DAY_OF_MONTH, -back) }
        "month" -> c.set(Calendar.DAY_OF_MONTH, 1)
        "year" -> c.set(Calendar.DAY_OF_YEAR, 1)
    }
    return c.timeInMillis
}

fun inPeriod(list: List<Tx>, p: String): List<Tx> { val s = periodStart(p); return list.filter { !it.deleted && it.date >= s } }

// ---------- Baş sahypa ----------
@Composable
fun HomeScreen(repo: Repo, family: String, txs: List<Tx>, pending: Int, syncMsg: String?) {
    val (inc, exp, bal) = totals(txs)
    val today = totals(inPeriod(txs, "day"))
    val month = totals(inPeriod(txs, "month"))
    val running by ServerService.running.collectAsState()
    val connected = if (repo.role == "server") running else syncMsg == null

    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(Modifier.fillMaxWidth().padding(top = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Salam, ${repo.member}", fontSize = 12.sp, color = Muted)
                    Text("$family maşgalasy", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
                }
                val c = if (connected) IncomeC else WarnC
                Row(Modifier.clip(RoundedCornerShape(50)).background(c.copy(alpha = .15f)).padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (connected) Icons.Default.Wifi else Icons.Default.WifiOff, contentDescription = null, tint = c, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(when {
                        repo.role == "server" && running -> "Serwer işleýär"
                        repo.role == "server" -> "Serwer ýapyk"
                        connected -> "Birikdi"
                        else -> "Birikme ýok"
                    }, color = c, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp))
                .background(Brush.linearGradient(listOf(DarkGreen, Green2))).padding(20.dp)) {
                Text("Umumy balans", color = Color.White.copy(alpha = .8f))
                Text(Money.format(bal), color = Color.White, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold)
                Spacer(Modifier.height(14.dp))
                Row {
                    Column(Modifier.weight(1f)) {
                        Text("Jemi girdeji", color = Color.White.copy(alpha = .7f), fontSize = 13.sp)
                        Text(Money.format(inc), color = Color.White, fontWeight = FontWeight.Bold)
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Jemi çykdajy", color = Color.White.copy(alpha = .7f), fontSize = 13.sp)
                        Text(Money.format(exp), color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    Triple("Şu gün çykdajy", today.second, ExpenseC),
                    Triple("Aýyň girdejisi", month.first, IncomeC),
                    Triple("Aýyň çykdajysy", month.second, ExpenseC),
                ).forEach { (l, v, c) ->
                    WhiteCard(Modifier.weight(1f)) {
                        Text(l, fontSize = 11.sp, color = Muted)
                        Text(Money.format(v), color = c, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                }
            }
        }
        if (pending > 0) item {
            Text("$pending ýazgy sinhronlanmaga garaşýar", color = WarnC, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(WarnC.copy(alpha = .15f)).padding(12.dp))
        }
        if (syncMsg != null && repo.role == "client") item {
            Text(syncMsg, color = ExpenseC,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(ExpenseC.copy(alpha = .1f)).padding(12.dp))
        }
        item {
            WhiteCard {
                Text("Soňky amallar", fontWeight = FontWeight.Bold)
                if (txs.isEmpty()) Text("Heniz amal ýok. “Goşmak” düwmesine basyň.", color = Muted, modifier = Modifier.padding(vertical = 16.dp))
                txs.take(6).forEach { TxRow(it); HorizontalDivider(color = Bg) }
            }
        }
        item { Spacer(Modifier.height(16.dp)) }
    }
}

// ---------- Amallar ----------
@Composable
fun ListScreen(txs: List<Tx>, onEdit: (Tx) -> Unit, onDelete: (Tx) -> Unit) {
    var type by remember { mutableStateOf("all") }
    var cat by remember { mutableStateOf<String?>(null) }
    var member by remember { mutableStateOf<String?>(null) }
    var date by remember { mutableStateOf("") }
    var toDelete by remember { mutableStateOf<Tx?>(null) }
    val cats = txs.map { it.category }.distinct()
    val members = txs.map { it.member }.distinct()
    val list = txs.filter {
        (type == "all" || it.type == type) && (cat == null || it.category == cat) &&
            (member == null || it.member == member) && (date.isBlank() || dateFmt.format(Date(it.date)) == date.trim())
    }

    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Amallar", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(top = 16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("all" to "Hemmesi", "income" to "Girdeji", "expense" to "Çykdajy").forEach { (k, l) ->
                        FilterChip(selected = type == k, onClick = { type = k }, label = { Text(l) })
                    }
                }
                OutlinedTextField(date, { date = it }, label = { Text("Sene (gg.aa.ýýýý)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                ChipRow("Kategoriýa", cats, cat) { cat = it }
                ChipRow("Agza", members, member) { member = it }
                Spacer(Modifier.height(4.dp))
            }
        }
        if (list.isEmpty()) item { Text("Amal tapylmady", color = Muted, modifier = Modifier.padding(24.dp)) }
        items(list, key = { it.id }) { t ->
            Column {
                TxRow(t) {
                    IconButton(onClick = { onEdit(t) }) { Icon(Icons.Default.Edit, contentDescription = "Üýtget", tint = Muted) }
                    IconButton(onClick = { toDelete = t }) { Icon(Icons.Default.Delete, contentDescription = "Poz", tint = ExpenseC) }
                }
                HorizontalDivider(color = Color.White)
            }
        }
    }
    toDelete?.let { t ->
        AlertDialog(onDismissRequest = { toDelete = null },
            title = { Text("Amaly pozmalymy?") },
            text = { Text("${t.category} — ${Money.format(t.amount)}. Beýleki telefondan hem aýrylar.") },
            confirmButton = { TextButton(onClick = { onDelete(t); toDelete = null }) { Text("Poz", color = ExpenseC) } },
            dismissButton = { TextButton(onClick = { toDelete = null }) { Text("Ýatyr") } })
    }
}

@Composable
fun ChipRow(title: String, values: List<String>, selected: String?, onSelect: (String?) -> Unit) {
    if (values.isEmpty()) return
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontSize = 12.sp, color = Muted)
        FilterChip(selected = selected == null, onClick = { onSelect(null) }, label = { Text("Hemmesi") })
        values.forEach { v -> FilterChip(selected = selected == v, onClick = { onSelect(v) }, label = { Text(v) }) }
    }
}

// ---------- Goşmak / üýtgetmek ----------
@Composable
fun AddScreen(repo: Repo, editing: Tx?, onSave: (Tx) -> Unit) {
    var type by remember(editing) { mutableStateOf(editing?.type ?: "expense") }
    var amount by remember(editing) { mutableStateOf(editing?.let { "%d,%02d".format(it.amount / 100, it.amount % 100) } ?: "") }
    var category by remember(editing) { mutableStateOf(editing?.category ?: "") }
    var note by remember(editing) { mutableStateOf(editing?.note ?: "") }
    var date by remember(editing) { mutableStateOf(dateFmt.format(Date(editing?.date ?: System.currentTimeMillis()))) }
    var err by remember { mutableStateOf<String?>(null) }
    var newCat by remember { mutableStateOf<String?>(null) }
    var catTick by remember { mutableIntStateOf(0) }
    val cats = remember(type, catTick) { repo.db.categories(type) }
    val cat = if (category in cats || (editing?.type == type && category == editing.category)) category else cats.firstOrNull().orEmpty()

    val submit: () -> Unit = submit@{
        if (cat.isBlank()) { err = "Kategoriýa goşuň"; return@submit }
        val v = Money.parse(amount)
        if (v == null) { err = "Möçber noldan uly bolmaly (mysal: 25,50)"; return@submit }
        val parsed = try { dateFmt.parse(date.trim()) } catch (e: Exception) { null }
        if (parsed == null) { err = "Sene nädogry (gg.aa.ýýýý)"; return@submit }
        val now = System.currentTimeMillis()
        onSave(Tx(
            id = editing?.id ?: java.util.UUID.randomUUID().toString(), type = type, amount = v, category = cat,
            note = note.trim(), date = parsed.time + 12 * 3600_000L, member = editing?.member ?: repo.member,
            device = repo.deviceId, createdAt = editing?.createdAt ?: now, updatedAt = now,
        ))
    }

    Column(Modifier.fillMaxSize().padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(if (editing != null) "Amaly üýtgetmek" else "Täze amal", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { type = "income" }, modifier = Modifier.weight(1f).height(50.dp), shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = if (type == "income") IncomeC else Chip,
                    contentColor = if (type == "income") Color.White else DarkGreen)) { Text("Girdeji", fontWeight = FontWeight.Bold) }
            Button(onClick = { type = "expense" }, modifier = Modifier.weight(1f).height(50.dp), shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = if (type == "expense") ExpenseC else Chip,
                    contentColor = if (type == "expense") Color.White else DarkGreen)) { Text("Çykdajy", fontWeight = FontWeight.Bold) }
        }
        WhiteCard {
            Text("Möçber (TMT)", fontSize = 12.sp, color = Muted)
            OutlinedTextField(amount, { amount = it; err = null }, placeholder = { Text("0,00") }, singleLine = true,
                textStyle = LocalTextStyle.current.copy(fontSize = 28.sp, fontWeight = FontWeight.ExtraBold),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
            err?.let { Text(it, color = ExpenseC, fontSize = 13.sp) }
        }
        Text("Kategoriýa", fontSize = 12.sp, color = Muted)
        ChipGrid(cats + "+ Täze", cat) { if (it == "+ Täze") newCat = "" else category = it }
        OutlinedTextField(date, { date = it }, label = { Text("Sene (gg.aa.ýýýý)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(note, { note = it }, label = { Text("Düşündiriş (hökmany däl)") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = submit, modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(14.dp)) {
            Text("Ýatda sakla", fontWeight = FontWeight.Bold)
        }
    }

    newCat?.let { value ->
        AlertDialog(onDismissRequest = { newCat = null }, title = { Text("Täze kategoriýa") },
            text = { OutlinedTextField(value, { newCat = it }, singleLine = true) },
            confirmButton = { TextButton(onClick = {
                val n = value.trim()
                if (n.isNotEmpty()) { repo.db.addCategory(n, type); category = n; catTick++ }
                newCat = null
            }) { Text("Goş") } },
            dismissButton = { TextButton(onClick = { newCat = null }) { Text("Ýatyr") } })
    }
}

/** Kategoriýa düwmeleri (her setirde 3 sany). */
@Composable
fun ChipGrid(values: List<String>, selected: String, onClick: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        values.chunked(3).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                row.forEach { v ->
                    val sel = v == selected
                    Text(v, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        color = if (sel) Color.White else DarkGreen,
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(50)).background(if (sel) DarkGreen else Chip)
                            .clickable { onClick(v) }.padding(horizontal = 10.dp, vertical = 8.dp))
                }
                repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

// ---------- Hasabatlar ----------
@Composable
fun ReportsScreen(txs: List<Tx>) {
    var p by remember { mutableStateOf("month") }
    val list = inPeriod(txs, p)
    val (inc, exp, bal) = totals(list)
    val byCat = list.filter { !it.isIncome }.groupBy { it.category }
        .map { (k, v) -> k to v.sumOf { it.amount } }.sortedByDescending { it.second }
    val byMember = list.groupBy { it.member }
        .map { (k, v) -> k to v.sumOf { if (it.isIncome) it.amount else -it.amount } }

    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Column {
                Text("Hasabatlar", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(top = 16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("day" to "Gün", "week" to "Hepde", "month" to "Aý", "year" to "Ýyl").forEach { (k, l) ->
                        FilterChip(selected = p == k, onClick = { p = k }, label = { Text(l) })
                    }
                }
            }
        }
        item {
            WhiteCard {
                Text("Girdeji we çykdajy", fontWeight = FontWeight.Bold)
                Bars(listOf("Girdeji" to inc, "Çykdajy" to exp), DarkGreen)
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                Row {
                    Text("Netije", Modifier.weight(1f), fontWeight = FontWeight.Bold)
                    Text(Money.format(bal), color = if (bal >= 0) IncomeC else ExpenseC, fontWeight = FontWeight.Bold)
                }
            }
        }
        item { WhiteCard { Text("Kategoriýa boýunça çykdajy", fontWeight = FontWeight.Bold); Bars(byCat, ExpenseC) } }
        item { WhiteCard { Text("Maşgala agzalary (netije)", fontWeight = FontWeight.Bold); Bars(byMember, DarkGreen) } }
        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable
fun Bars(rows: List<Pair<String, Long>>, color: Color) {
    if (rows.isEmpty()) { Text("Maglumat ýok", color = Muted, modifier = Modifier.padding(8.dp)); return }
    val max = rows.maxOf { kotlin.math.abs(it.second) }.coerceAtLeast(1L)
    rows.forEach { (k, v) ->
        Row(Modifier.fillMaxWidth().padding(top = 8.dp)) {
            Text(k, Modifier.weight(1f), fontSize = 14.sp)
            Text(Money.format(v), fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        }
        Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(50)).background(Bg)) {
            Box(Modifier.fillMaxWidth(kotlin.math.abs(v).toFloat() / max.toFloat()).fillMaxHeight()
                .clip(RoundedCornerShape(50)).background(color))
        }
    }
}

// ---------- Sazlamalar ----------
@Composable
fun SettingsScreen(repo: Repo, pending: Int, syncMsg: String?, wifiConnected: Boolean, doSync: () -> Unit, onChanged: () -> Unit) {
    val ctx = LocalContext.current
    val running by ServerService.running.collectAsState()
    val address by ServerService.address.collectAsState()
    val srvErr by ServerService.error.collectAsState()
    var name by remember { mutableStateOf(repo.member) }
    var addr by remember { mutableStateOf(repo.serverAddress) }
    var code by remember { mutableStateOf(repo.pairCode) }
    var shownCode by remember { mutableStateOf(repo.shownPairCode()) }
    var pendingRestore by remember { mutableStateOf<List<Tx>?>(null) }
    var pendingCats by remember { mutableStateOf<List<Cat>?>(null) }
    var catType by remember { mutableStateOf("expense") }
    var catName by remember { mutableStateOf("") }
    var pendingDeleteCat by remember { mutableStateOf<String?>(null) }
    var catTick by remember { mutableIntStateOf(0) }
    val catList = repo.db.categories(catType)
    var settingsTick by remember { mutableIntStateOf(0) }
    var role by remember { mutableStateOf(repo.role) }
    val lastBackup = remember(settingsTick, pending) { repo.db.setting("last_backup")?.toLongOrNull() }
    val lastSync = remember(settingsTick, pending, syncMsg) { repo.db.setting("last_sync")?.toLongOrNull() }

    val exporter = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) {
            val o = JSONObject().put("app", "gapjyk").put("schema", Db.DB_VERSION).put("family", repo.db.familyName())
                .put("exportedAt", System.currentTimeMillis())
                .put("tx", JSONArray().apply { repo.db.allTx(includeDeleted = true).forEach { put(it.toJson()) } })
                .put("cat", JSONArray().apply { repo.db.allCategories().forEach { put(it.toJson()) } })
            ctx.contentResolver.openOutputStream(uri)?.use { it.write(o.toString(2).toByteArray()) }
            repo.db.setSetting("last_backup", System.currentTimeMillis().toString())
            settingsTick++
            Toast.makeText(ctx, "Ätiýaçlyk nusgasy saklandy", Toast.LENGTH_SHORT).show()
        }
    }
    val importer = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) try {
            val text = ctx.contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() }
            val o = JSONObject(text)
            require(o.optString("app") == "gapjyk")
            val arr = o.getJSONArray("tx")
            pendingRestore = (0 until arr.length()).map { Tx.fromJson(arr.getJSONObject(it)) }
            pendingCats = o.optJSONArray("cat")?.let { c -> (0 until c.length()).map { Cat.fromJson(c.getJSONObject(it)) } }
        } catch (e: Exception) { Toast.makeText(ctx, "Faýl nädogry", Toast.LENGTH_LONG).show() }
    }
    val mergeImporter = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) try {
            val text = ctx.contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() }
            val o = JSONObject(text)
            require(o.optString("app") == "gapjyk")
            val arr = o.getJSONArray("tx")
            var changed = 0
            for (i in 0 until arr.length()) if (repo.mergeRemote(Tx.fromJson(arr.getJSONObject(i)), "file")) changed++
            o.optJSONArray("cat")?.let { c ->
                var cc = 0
                for (i in 0 until c.length()) if (repo.db.mergeCategory(Cat.fromJson(c.getJSONObject(i)))) cc++
                if (cc > 0) Toast.makeText(ctx, "Kategoriýalar hem birleşdirildi", Toast.LENGTH_SHORT).show()
            }
            repo.db.setSetting("last_file_sync", System.currentTimeMillis().toString())
            settingsTick++; onChanged()
            Toast.makeText(ctx, "Birleşdirildi: ${arr.length()} ýazgydan $changed sanysy täzelendi", Toast.LENGTH_LONG).show()
        } catch (e: Exception) { Toast.makeText(ctx, "Faýl nädogry", Toast.LENGTH_LONG).show() }
    }
    val shareFile = {
        try {
            val o = JSONObject().put("app", "gapjyk").put("schema", Db.DB_VERSION).put("family", repo.db.familyName())
                .put("exportedAt", System.currentTimeMillis()).put("from", repo.member)
                .put("tx", JSONArray().apply { repo.db.allTx(includeDeleted = true).forEach { put(it.toJson()) } })
                .put("cat", JSONArray().apply { repo.db.allCategories().forEach { put(it.toJson()) } })
            val dir = java.io.File(ctx.cacheDir, "share").apply { mkdirs() }
            val f = java.io.File(dir, "gapjyk-sinhron-${SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(Date())}.json")
            f.writeText(o.toString())
            val u = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
            ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "application/json"; putExtra(Intent.EXTRA_STREAM, u); addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }, "Sinhron faýlyny iber"))
        } catch (e: Exception) { Toast.makeText(ctx, "Faýl iberilmedi", Toast.LENGTH_LONG).show() }
    }
    val lastFileSync = remember(settingsTick) { repo.db.setting("last_file_sync")?.toLongOrNull() }
    val fileName = { "gapjyk-${SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(Date())}.json" }

    Column(Modifier.fillMaxSize().padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Sazlamalar", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
        WhiteCard {
            OutlinedTextField(name, { name = it }, label = { Text("Telefon / ulanyjy ady") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            TextButton(onClick = { if (name.isNotBlank()) { repo.member = name.trim(); onChanged() } }) { Text("Ýatda sakla") }
            Text("Bu telefon: " + if (repo.role == "server") "A — Serwer" else "B — Birikýän", color = Muted, fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = role == "server", onClick = {
                    role = "server"; repo.role = role
                    if (repo.shownPairCode() == null) shownCode = repo.newServerPairCode()
                    repo.db.setSetting("server_on", "1"); ServerService.start(ctx); onChanged()
                }, label = { Text("A: Serwer") })
                FilterChip(selected = role == "client", onClick = {
                    role = "client"; repo.role = role; repo.db.setSetting("server_on", "0")
                    ServerService.stop(ctx); onChanged()
                }, label = { Text("B: Birikýän") })
            }
        }

        SyncModesCard(repo, syncMsg, wifiConnected, doSync)

        WhiteCard {
            Text("Kategoriýalar", fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = catType == "expense", onClick = { catType = "expense" }, label = { Text("Çykdajy") })
                FilterChip(selected = catType == "income", onClick = { catType = "income" }, label = { Text("Girdeji") })
            }
            catList.forEach { categoryName ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(categoryName, Modifier.weight(1f))
                    IconButton(onClick = { pendingDeleteCat = categoryName }) {
                        Icon(Icons.Default.Delete, contentDescription = "$categoryName kategoriýasyny poz", tint = ExpenseC)
                    }
                }
            }
            OutlinedTextField(catName, { catName = it }, label = { Text("Täze kategoriýa") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            TextButton(enabled = catName.isNotBlank(), onClick = {
                repo.db.addCategory(catName.trim(), catType); catName = ""; catTick++; onChanged(); doSync()
            }) { Text("Goş") }
        }

        if (repo.role == "server") {
            WhiteCard {
                Text("Ýerli serwer", fontWeight = FontWeight.Bold)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (running) "Işleýär" else "Ýapyk", Modifier.weight(1f), color = if (running) IncomeC else WarnC, fontWeight = FontWeight.SemiBold)
                    Switch(checked = running, onCheckedChange = { on ->
                        repo.db.setSetting("server_on", if (on) "1" else "0")
                        if (on) ServerService.start(ctx) else ServerService.stop(ctx)
                    })
                }
                Text("Salgy: " + (address ?: localIp()?.let { "$it:$DEFAULT_PORT" } ?: "Wi-Fi ýok"), fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                srvErr?.let { Text(it, color = ExpenseC, fontSize = 13.sp) }
                Spacer(Modifier.height(8.dp))
                Text("Jübütleme kody: " + (shownCode ?: "gizlenen"), fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DarkGreen)
                Text("B telefonda şu salgyny we kody giriziň.", fontSize = 12.sp, color = Muted)
                Row {
                    TextButton(onClick = { shownCode = repo.newServerPairCode() }) { Text("Täze kod") }
                    TextButton(onClick = { repo.hidePairCode(); shownCode = null }) { Text("Kody gizle") }
                }
                Text("Batareýa tygşytlaýjy serweri togtadyp biler: Sazlamalar → Programmalar → Gapjyk → Batareýa → “Çäklendirilmedik”.",
                    fontSize = 12.sp, color = WarnC)
            }
        } else {
            WhiteCard {
                Text("Serwere birikmek", fontWeight = FontWeight.Bold)
                OutlinedTextField(addr, { addr = it }, label = { Text("Serwer salgysy") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("Ýagdaýy: " + (syncMsg ?: if (lastSync != null || wifiConnected) "Baglandy" else "Garaşylýar") + " · $pending ýazgy garaşýar", fontSize = 13.sp,
                    color = if (syncMsg == null && (lastSync != null || wifiConnected)) IncomeC else ExpenseC)
                Text("Soňky sinhronlaşma: " + (lastSync?.let { dateTimeFmt.format(Date(it)) } ?: "ýok"), fontSize = 12.sp, color = Muted)
                Text("Fonda: programma ýapyk wagty hem her 15 minutda awtomat sinhronlaşmaga synanyşar.", fontSize = 12.sp, color = Muted)
                Text("Hotspota ýa-da routere baglanan bolsaňyz täzeden kod gerek däl — salgy boş bolsa awtomat gözlenýär.", fontSize = 12.sp, color = Muted)
                Button(onClick = { repo.serverAddress = addr; repo.wifiOn = true; repo.hotspotOn = true; doSync() },
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Icon(Icons.Default.Sync, contentDescription = null); Spacer(Modifier.width(6.dp)); Text("Ýatda sakla we sinhronla")
                }
            }
        }

        WhiteCard {
            Text("📁 Faýl arkaly sinhron", fontWeight = FontWeight.Bold)
            Text("Bulut, Wi-Fi we hotspot işlemese: faýly Telegram, Bluetooth ýa-da başga ýol bilen iberiň, beýleki telefon ony açyp birleşdirsin. Maglumat pozulmaýar — ID we wagt boýunça iň täzesi galýar.",
                fontSize = 12.sp, color = Muted)
            Text("Soňky faýl birleşdirmesi: " + (lastFileSync?.let { dateTimeFmt.format(Date(it)) } ?: "ýok"), fontSize = 12.sp, color = Muted)
            Button(onClick = { shareFile() }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) { Text("Eksport: faýly iber") }
            OutlinedButton(onClick = { exporter.launch(fileName()) }, modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp)) { Text("Eksport: telefona sakla") }
            OutlinedButton(onClick = { mergeImporter.launch(arrayOf("application/json", "application/octet-stream", "text/plain", "*/*")) },
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) { Text("Import: faýly birleşdir") }
        }

        WhiteCard {
            Text("Batareýa rugsady", fontWeight = FontWeight.Bold)
            val pm = ctx.getSystemService(PowerManager::class.java)
            val ignoring = pm.isIgnoringBatteryOptimizations(ctx.packageName)
            Text(
                if (ignoring) "Rugsat berlen: programma fonda işläp biler."
                else "Rugsat berilmän: telefon programmany fonda togtadyp biler. A telefon üçin möhüm.",
                fontSize = 13.sp, color = if (ignoring) IncomeC else WarnC
            )
            if (!ignoring) Button(onClick = {
                try {
                    ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.packageName)))
                } catch (e: Exception) {
                    try {
                        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName)))
                    } catch (e2: Exception) {
                        Toast.makeText(ctx, "Sazlamalar açylmady", Toast.LENGTH_SHORT).show()
                    }
                }
            }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) { Text("Batareýa rugsadyny ber") }
        }

        WhiteCard {
            Text("Ätiýaçlyk nusgasy", fontWeight = FontWeight.Bold)
            Text("Soňky nusga: " + (lastBackup?.let { dateTimeFmt.format(Date(it)) } ?: "ýok"), fontSize = 13.sp, color = Muted)
            Button(onClick = { exporter.launch(fileName()) }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                Text("Nusga döretmek / eksport")
            }
            OutlinedButton(onClick = { importer.launch(arrayOf("application/json", "*/*")) }, modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp)) { Text("Nusgadan dikeltmek") }
            Text("Maglumat bazasynyň wersiýasy: ${Db.DB_VERSION}", fontSize = 12.sp, color = Muted)
        }
    }

    pendingDeleteCat?.let { categoryName ->
        AlertDialog(onDismissRequest = { pendingDeleteCat = null }, title = { Text("Kategoriýany pozmalymy?") },
            text = { Text("$categoryName. Köne amallar saklanar.") },
            confirmButton = { TextButton(onClick = {
                repo.db.removeCategory(categoryName, catType); pendingDeleteCat = null; catTick++; onChanged(); doSync()
            }) { Text("Poz", color = ExpenseC) } },
            dismissButton = { TextButton(onClick = { pendingDeleteCat = null }) { Text("Ýatyr") } })
    }
    pendingRestore?.let { list ->
        AlertDialog(onDismissRequest = { pendingRestore = null },
            title = { Text("Dikeltmegi tassyklaň") },
            text = { Text("Häzirki maglumatlar ${list.size} ýazgy bilen çalşylar. Ilki häzirki ýagdaýyň nusgasyny almagy maslahat berýäris.") },
            confirmButton = {
                TextButton(onClick = {
                    repo.db.replaceAll(list.map { it.copy(synced = repo.role == "server") })
                    pendingCats?.let { repo.db.replaceCategories(it) }; pendingCats = null; catTick++
                    pendingRestore = null; onChanged()
                    Toast.makeText(ctx, "Dikeldildi", Toast.LENGTH_SHORT).show()
                }) { Text("Dikelt", color = ExpenseC) }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = { exporter.launch(fileName()) }) { Text("Ilki nusga al") }
                    TextButton(onClick = { pendingRestore = null }) { Text("Ýatyr") }
                }
            })
    }
}


// ---------- Sinhron usullary ----------
@Composable
fun SyncModesCard(repo: Repo, syncMsg: String?, wifiConnected: Boolean, doSync: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var cloud by remember { mutableStateOf(repo.cloudOn) }
    var wifi by remember { mutableStateOf(repo.wifiOn) }
    var hot by remember { mutableStateOf(repo.hotspotOn) }
    var logged by remember { mutableStateOf(CloudSync.loggedIn(repo)) }
    var signupMode by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf(CloudSync.email(repo) ?: "") }
    var pass by remember { mutableStateOf("") }
    var famJoinCode by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    var okMsg by remember { mutableStateOf<String?>(null) }
    var lanProbeAddr by remember { mutableStateOf<String?>(null) }
    val cloudLast = remember(syncMsg, busy) { repo.db.setting("cloud_last")?.toLongOrNull() }
    val shownJoinCode = remember(syncMsg, busy) { CloudSync.joinCode(repo) }

    LaunchedEffect(wifiConnected, wifi, hot) {
        lanProbeAddr = if (wifi || hot) withContext(Dispatchers.IO) { SyncClient.probe(repo) } else null
    }
    val lanConnected = wifiConnected && (lanProbeAddr != null || syncMsg == null || repo.role == "server")

    val openWifiPicker: (Boolean) -> Unit = { isHotspot ->
        if (isHotspot) { hot = true; repo.hotspotOn = true }
        else { wifi = true; repo.wifiOn = true }
        try {
            ctx.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS))
        } catch (_: Exception) {
            try { ctx.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS)) }
            catch (_: Exception) { Toast.makeText(ctx, "Wi-Fi sazlamalary açylmady", Toast.LENGTH_SHORT).show() }
        }
    }

    WhiteCard {
        Text("Sinhron usullary", fontWeight = FontWeight.Bold)
        Text("Ýazgylar ilki şu telefonda saklanýar. Açyk usullaryň haýsy elýeter bolsa, şonuň bilen awtomat birleşdirilýär.",
            fontSize = 12.sp, color = Muted)

        ModeRow("☁ Bulut (internet)", "Internet bar wagty awtomat; web Gapjyk bilen hem birleşýär", cloud) {
            cloud = it; repo.cloudOn = it; if (it && logged) doSync()
        }
        if (cloud) {
            if (!logged) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = !signupMode, onClick = { signupMode = false; msg = null; okMsg = null }, label = { Text("Girmek") })
                    FilterChip(selected = signupMode, onClick = { signupMode = true; msg = null; okMsg = null }, label = { Text("Hasap açmak") })
                }
                OutlinedTextField(email, { email = it }, label = { Text("E-poçta (bulut hasaby)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(pass, { pass = it }, label = { Text("Parol (azyndan 6 nyşan)") }, singleLine = true,
                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                Button(enabled = !busy && email.isNotBlank() && pass.length >= 6, onClick = {
                    busy = true; msg = null; okMsg = null
                    scope.launch {
                        if (signupMode) {
                            val (e, confirmNeeded) = withContext(Dispatchers.IO) { CloudSync.signup(repo, email, pass) }
                            busy = false
                            if (e != null) msg = e
                            else if (confirmNeeded) {
                                okMsg = "E-poçtaňyza tassyklaýjy hat iberildi. Tassyklap, soň «Girmek» bilen giriň."
                                signupMode = false
                            } else {
                                logged = true; pass = ""; doSync()
                            }
                        } else {
                            val e = withContext(Dispatchers.IO) { CloudSync.login(repo, email, pass) }
                            busy = false
                            if (e == null) { logged = true; pass = ""; doSync() } else msg = e
                        }
                    }
                }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Text(if (busy) "Garaşyň..." else if (signupMode) "Bulut hasabyny aç" else "Bulut hasabyna gir")
                }
            } else {
                Text("Hasap: $email", fontSize = 13.sp)
                shownJoinCode?.let { Text("Maşgala kody: $it", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DarkGreen) }
                Text("Soňky bulut sinhrony: " + (cloudLast?.let { dateTimeFmt.format(Date(it)) } ?: "ýok"), fontSize = 12.sp, color = Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(famJoinCode, { v -> famJoinCode = v.filter { it.isDigit() }.take(6) },
                        label = { Text("Başga maşgala kody (6 san)") }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                    TextButton(enabled = !busy && famJoinCode.length == 6, onClick = {
                        busy = true; msg = null; okMsg = null
                        scope.launch {
                            val e = withContext(Dispatchers.IO) { CloudSync.joinFamily(repo, famJoinCode, repo.member) }
                            busy = false
                            if (e == null) { famJoinCode = ""; okMsg = "Maşgala goşuldy"; doSync() } else msg = e
                        }
                    }) { Text("Goşul") }
                }
                TextButton(onClick = { CloudSync.logout(repo); logged = false }) { Text("Hasapdan çyk") }
            }
            msg?.let { Text(it, color = ExpenseC, fontSize = 13.sp) }
            okMsg?.let { Text(it, color = IncomeC, fontSize = 13.sp) }
        }

        ModeRow("📶 Router Wi-Fi", if (repo.role == "server") "Bu telefon öý Wi-Fi-da serwer" else "Öý routere baglananda awtomat sinhron", wifi) {
            wifi = it; repo.wifiOn = it
        }
        ModeRow("📱 Hotspot", if (repo.role == "server") "Bu telefonda hotspot açyň — beýlekiler awtomat tapar"
            else "A telefonyň hotspotyna birigende awtomat sinhron", hot) {
            hot = it; repo.hotspotOn = it
            if (it && repo.role == "server") {
                repo.db.setSetting("server_on", "1")
                if (repo.shownPairCode() == null) repo.newServerPairCode()
                ServerService.start(ctx)
            }
        }
        if (repo.role == "client") {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { openWifiPicker(true) }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp)) {
                    Text("Hotspota baglan", maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                OutlinedButton(onClick = { openWifiPicker(false) }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp)) {
                    Text("Routere baglan", maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Text(
                "Baglanyşyk ýagdaýy: " + if (lanConnected) "Baglandy" + (lanProbeAddr?.let { " ($it)" } ?: "") else "Garaşylýar",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (lanConnected) IncomeC else WarnC
            )
        }
        if (repo.role == "server" && (wifi || hot)) Text("Router ýa-da hotspot üçin aşakdaky “Ýerli serwer” açyk bolmaly.", fontSize = 12.sp, color = WarnC)
        if (repo.role == "server" && hot) TextButton(onClick = {
            try { ctx.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS)) } catch (e: Exception) {}
        }) { Text("Hotspot sazlamalaryny aç") }
        Button(onClick = doSync, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
            Icon(Icons.Default.Sync, contentDescription = null); Spacer(Modifier.width(6.dp)); Text("Häzir sinhronla")
        }
        syncMsg?.let { Text(it, color = ExpenseC, fontSize = 13.sp) }
        if (syncMsg == null && cloudLast != null) Text("Bulut sinhrony tamamlandy", color = IncomeC, fontSize = 13.sp)
    }
}

@Composable
private fun ModeRow(title: String, sub: String, on: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            Text(sub, fontSize = 12.sp, color = Muted)
        }
        Switch(checked = on, onCheckedChange = onChange)
    }
}
