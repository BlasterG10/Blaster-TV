package __PKG__

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import androidx.annotation.Keep
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL

// Actualizador integrado: descarga el APK de una versión publicada de Titan TV (con progreso hacia la
// página web) y lo instala con una sesión de PackageInstaller, sin salir de la app. Android siempre
// pide una confirmación en su propio diálogo para apps instaladas fuera de la tienda; además hace
// falta que el usuario haya activado «Instalar apps desconocidas» para Titan TV.
// El APK debe estar firmado con la misma clave (android/titan-release.jks) para instalarse encima.
@Keep
class TitanUpdater(private val activity: Activity, webView: WebView) {
    private val web = WeakReference(webView)
    @Volatile private var running = false
    private var receiver: BroadcastReceiver? = null
    private val statusAction = activity.packageName + ".TITAN_UPDATE_STATUS"

    companion object {
        private const val TAG = "TitanUpdater"
        const val ALLOWED_DOWNLOAD = "https://github.com/BlasterG10/Blaster-TV/releases/download/"
        const val ALLOWED_PAGE = "https://github.com/BlasterG10/Blaster-TV/"
    }

    // Eventos hacia la página: window.__titanUpd(json) con {state, ...}
    private fun emit(o: JSONObject) {
        val w = web.get() ?: return
        val js = "window.__titanUpd && window.__titanUpd(" + JSONObject.quote(o.toString()) + ")"
        activity.runOnUiThread {
            try {
                w.evaluateJavascript(js, null)
            } catch (e: Exception) {
                Log.w(TAG, "no se pudo avisar a la página", e)
            }
        }
    }

    private fun emitError(message: String) {
        running = false
        emit(JSONObject().put("state", "error").put("message", message))
    }

    fun start(url: String, size: Long): Boolean {
        if (!url.startsWith(ALLOWED_DOWNLOAD) || url.length > 1024) return false
        if (running) return true
        running = true
        // Sin el permiso «Instalar apps desconocidas» el sistema rechazaría la instalación: se abre
        // su pantalla y se avisa; el usuario lo activa y vuelve a pulsar Actualizar.
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            try {
                val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName))
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(i)
            } catch (e: Exception) {
                Log.w(TAG, "pantalla de apps desconocidas no disponible", e)
            }
            running = false
            emit(JSONObject().put("state", "permission"))
            return true
        }
        Thread {
            try {
                val apk = download(url, size)
                install(apk)
            } catch (e: Exception) {
                Log.e(TAG, "actualización fallida", e)
                emitError(e.message ?: e.javaClass.simpleName)
            }
        }.start()
        return true
    }

    private fun download(url: String, expected: Long): File {
        val file = File(activity.cacheDir, "titan-update.apk")
        if (file.exists()) file.delete()
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 20_000
        conn.readTimeout = 30_000
        conn.instanceFollowRedirects = true
        conn.setRequestProperty("User-Agent", "TitanTV-Updater")
        try {
            val code = conn.responseCode
            if (code != 200) throw RuntimeException("GitHub respondió HTTP " + code)
            val len = conn.contentLengthLong
            val total = if (len > 0) len else expected
            var done = 0L
            var last = 0L
            conn.inputStream.use { input ->
                FileOutputStream(file).use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        done += n
                        val now = System.currentTimeMillis()
                        if (now - last >= 250) {
                            last = now
                            emit(JSONObject().put("state", "downloading").put("done", done).put("total", total))
                        }
                    }
                    out.flush()
                }
            }
            emit(JSONObject().put("state", "downloading").put("done", done).put("total", total))
            if (expected > 0 && done != expected) throw RuntimeException("Descarga incompleta ($done de $expected bytes)")
        } finally {
            conn.disconnect()
        }
        return file
    }

    private fun install(apk: File) {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(activity.packageName)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)

        val sessionId = installer.createSession(params)
        val session = installer.openSession(sessionId)
        try {
            apk.inputStream().use { input ->
                session.openWrite("titan-tv.apk", 0, apk.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            registerReceiver()
            var flags = PendingIntent.FLAG_UPDATE_CURRENT
            if (Build.VERSION.SDK_INT >= 31) flags = flags or PendingIntent.FLAG_MUTABLE
            val statusIntent = Intent(statusAction).setPackage(activity.packageName)
            val pending = PendingIntent.getBroadcast(activity, sessionId, statusIntent, flags)
            emit(JSONObject().put("state", "installing"))
            session.commit(pending.intentSender)
        } catch (e: Exception) {
            session.abandon()
            throw e
        } finally {
            session.close()
        }
    }

    private fun registerReceiver() {
        unregisterReceiver()
        val r = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
                val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
                when (status) {
                    PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                        @Suppress("DEPRECATION")
                        val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                        if (confirm != null) {
                            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            try {
                                activity.startActivity(confirm)
                                emit(JSONObject().put("state", "confirm"))
                            } catch (e: Exception) {
                                emitError("No se pudo abrir el instalador del sistema")
                                unregisterReceiver()
                            }
                        }
                    }
                    PackageInstaller.STATUS_SUCCESS -> {
                        // Android reemplaza la app y cierra este proceso; hay que volver a abrir Titan TV.
                        running = false
                        unregisterReceiver()
                    }
                    PackageInstaller.STATUS_FAILURE_BLOCKED -> {
                        running = false
                        unregisterReceiver()
                        emit(JSONObject().put("state", "permission"))
                    }
                    PackageInstaller.STATUS_FAILURE_ABORTED -> {
                        emitError("Instalación cancelada")
                        unregisterReceiver()
                    }
                    PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> {
                        emitError("Android rechazó el APK (firma o versión incompatible): $msg")
                        unregisterReceiver()
                    }
                    PackageInstaller.STATUS_FAILURE_STORAGE -> {
                        emitError("No hay espacio suficiente para instalar")
                        unregisterReceiver()
                    }
                    else -> {
                        emitError(if (msg.isNotEmpty()) msg else "Error de instalación (código $status)")
                        unregisterReceiver()
                    }
                }
            }
        }
        receiver = r
        ContextCompat.registerReceiver(activity, r, IntentFilter(statusAction), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    private fun unregisterReceiver() {
        val r = receiver ?: return
        receiver = null
        try {
            activity.unregisterReceiver(r)
        } catch (e: Exception) {
            Log.w(TAG, "receptor ya liberado", e)
        }
    }

    // Último recurso: abrir la página de la versión en el navegador del sistema.
    fun openPage(url: String) {
        if (!url.startsWith(ALLOWED_PAGE) || url.length > 1024) return
        try {
            val i = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(i)
        } catch (e: Exception) {
            Log.w(TAG, "no hay navegador", e)
        }
    }
}
