package __PKG__

import android.app.Activity
import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.annotation.Keep
import java.lang.ref.WeakReference

// Puente JS → Android: window.TitanNative.play(json) abre el reproductor nativo (Media3/ExoPlayer),
// el mismo tipo de motor que usa Magis TV Alpha, mucho más rápido que reproducir dentro del WebView.
@Keep
class TitanNativeBridge(activity: Activity, webView: WebView) {
    private val act = WeakReference(activity)
    private val web = WeakReference(webView)
    private val updater = TitanUpdater(activity, webView)

    init {
        // El reproductor queda creado de antemano, como en MagisTV Alpha (2.0.19).
        val app = activity.applicationContext
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ TitanPlayerActivity.warmSpare(app) }, 3_000)
    }

    @Keep
    @JavascriptInterface
    fun version(): Int = 1

    // La página ya pintó su primera pantalla: la presentación del logo puede apagarse.
    @Keep
    @JavascriptInterface
    fun appReady() {
        val a = act.get() as? MainActivity ?: return
        a.runOnUiThread { a.onAppReady() }
    }

    // La app web devuelve la guía (programa actual y siguiente) de un canal.
    @Keep
    @JavascriptInterface
    fun epg(index: Int, json: String) {
        TitanPlayerActivity.instance?.get()?.onEpg(index, json)
    }

    // Actualizador integrado (lib/updater.ts): descarga el APK y lo instala con PackageInstaller.
    @Keep
    @JavascriptInterface
    fun updateStart(url: String, size: Double): Boolean = updater.start(url, size.toLong())

    @Keep
    @JavascriptInterface
    fun openUrl(url: String) = updater.openPage(url)

    // Al pasar por un canal en la lista se deja abierta la conexión con su servidor (2.0.18).
    @Keep
    @JavascriptInterface
    fun prewarm(url: String, ua: String) = TitanNet.prewarm(url, ua)

    @Keep
    @JavascriptInterface
    fun play(json: String): Boolean {
        val a = act.get() ?: return false
        TitanPlayerActivity.pending = json
        TitanPlayerActivity.web = web
        a.runOnUiThread {
            a.startActivity(Intent(a, TitanPlayerActivity::class.java))
            a.overridePendingTransition(0, 0)
        }
        return true
    }
}
