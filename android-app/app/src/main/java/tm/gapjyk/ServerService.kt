package tm.gapjyk

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import kotlinx.coroutines.flow.MutableStateFlow

/** A telefonda serweri fon režiminde işledýän hyzmat (bildiriş bilen). */
class ServerService : Service() {
    companion object {
        val running = MutableStateFlow(false)
        val address = MutableStateFlow<String?>(null)
        val error = MutableStateFlow<String?>(null)

        fun start(ctx: Context) {
            ctx.startForegroundService(Intent(ctx, ServerService::class.java))
        }
        fun stop(ctx: Context) { ctx.stopService(Intent(ctx, ServerService::class.java)) }
    }

    private var server: GapjykServer? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    private fun buildNotification(ip: String?): Notification {
        val text = if (ip != null) "Serwer işleýär: $ip:$DEFAULT_PORT" else "Wi-Fi ýa-da Hotspot garaşylýar"
        return Notification.Builder(this, "server")
            .setContentTitle("Gapjyk").setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done).setOngoing(true).build()
    }

    private fun refreshAddress() {
        val ip = localIp()
        address.value = ip?.let { "$it:$DEFAULT_PORT" }
        val nm = getSystemService(NotificationManager::class.java)
        nm?.notify(1, buildNotification(ip))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("server", "Gapjyk serweri", NotificationManager.IMPORTANCE_LOW))
        val ip = localIp()
        val n = buildNotification(ip)
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(1, n)

        if (server == null) {
            try {
                // Wi-Fi we hotspot interfeýslerinde diňleýär; jübütleme kody bolmasa sinhron rugsat berilmeýär.
                server = GapjykServer("0.0.0.0", DEFAULT_PORT, Repo(this)).also { it.start(5000, false) }
                address.value = ip?.let { "$it:$DEFAULT_PORT" }; running.value = true; error.value = null
                wakeLock = getSystemService(PowerManager::class.java)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gapjyk:server").apply { acquire() }

                val cm = getSystemService(ConnectivityManager::class.java)
                val cb = object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: Network) = refreshAddress()
                    override fun onLost(network: Network) = refreshAddress()
                    override fun onLinkPropertiesChanged(network: Network, linkProperties: android.net.LinkProperties) = refreshAddress()
                }
                netCallback = cb
                val req = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
                cm.registerNetworkCallback(req, cb)
            } catch (e: Exception) {
                error.value = "Serwer açylmady: ${e.message}"; running.value = false
                stopSelf()
            }
        }
        refreshAddress()
        return START_STICKY
    }

    override fun onDestroy() {
        netCallback?.let {
            try { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(it) } catch (_: Exception) {}
        }
        netCallback = null
        server?.stop(); server = null
        wakeLock?.let { if (it.isHeld) it.release() }
        running.value = false; address.value = null
        super.onDestroy()
    }
}
