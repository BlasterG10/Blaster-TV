package __PKG__

// titan-main-activity (copiado por scripts/patch-android.cjs)
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
    private var web: WebView? = null
    private var splash: TitanSplash? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        showSplash()
    }

    // Logo animado al abrir la app, en nativo y encima de todo (también del WebView, que se coloca
    // después dentro del contenido). Se ve desde el primer fotograma cada vez que se abre Titan TV.
    private fun showSplash() {
        try {
            val s = TitanSplash(this) { splash = null; ensureWeb() }
            splash = s
            (window.decorView as ViewGroup).addView(s, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            // El reloj arranca cuando el WebView ya está creado (crearlo ocupa el hilo principal unos
            // instantes y la animación daría un tirón). Respaldo por si no llega el aviso.
            s.postDelayed({ s.start() }, 1_500)
        } catch (e: Exception) {
            Log.w("TitanSplash", "sin presentación", e)
            splash = null
        }
    }

    /** La página web ya pintó su primera pantalla (puente TitanNative.appReady). */
    fun onAppReady() {
        splash?.markAppReady()
    }

    // Wry lo llama al crear el WebView, antes de cargar la página: aquí se registra el
    // puente del reproductor nativo y se da el foco de Android al WebView (sin foco, las
    // flechas del mando del Fire TV no llegan a la página).
    override fun onWebViewCreate(webView: WebView) {
        attach(webView)
        splash?.let { s -> webView.post { s.post { s.start() } } }
    }

    private fun attach(w: WebView) {
        if (web === w) return
        web = w
        try {
            w.addJavascriptInterface(TitanNativeBridge(this, w), "TitanNative")
        } catch (e: Exception) {
            Log.w("TitanKeys", "puente nativo no disponible", e)
        }
        w.isFocusable = true
        w.isFocusableInTouchMode = true
        if (Build.VERSION.SDK_INT >= 26) w.defaultFocusHighlightEnabled = false
        w.requestFocus()
    }

    // Respaldo: si por lo que sea no se llamó onWebViewCreate, buscar el WebView en la ventana.
    private fun findWebView(v: View?): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) findWebView(v.getChildAt(i))?.let { return it }
        return null
    }

    private fun ensureWeb(): WebView? {
        val w = web ?: findWebView(window?.decorView)?.also { attach(it) }
        if (w != null && !w.hasFocus()) w.requestFocus()
        return w
    }

    override fun onResume() {
        super.onResume()
        ensureWeb()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) ensureWeb()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Durante la presentación, cualquier tecla del mando la salta (y no llega a la página).
        splash?.let { s ->
            if (s.isActive) {
                if (event.action == KeyEvent.ACTION_DOWN) s.skip()
                return true
            }
        }
        // Teclas multimedia del mando: se convierten en eventos de teclado para la página.
        // OK/centro NO se intercepta: el WebView lo entrega como Enter y pulsa botones y enlaces.
        val remoteKey = when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
            KeyEvent.KEYCODE_MEDIA_PLAY -> "MediaPlay"
            KeyEvent.KEYCODE_MEDIA_PAUSE -> "MediaPause"
            KeyEvent.KEYCODE_MEDIA_REWIND -> "MediaRewind"
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "MediaFastForward"
            KeyEvent.KEYCODE_MEDIA_STOP -> "MediaStop"
            KeyEvent.KEYCODE_MEDIA_NEXT -> "MediaNextTrack"
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "MediaPreviousTrack"
            KeyEvent.KEYCODE_CHANNEL_UP -> "ChannelUp"
            KeyEvent.KEYCODE_CHANNEL_DOWN -> "ChannelDown"
            KeyEvent.KEYCODE_GUIDE -> "Guide"
            KeyEvent.KEYCODE_MENU -> "Menu"
            else -> null
        }
        val w = ensureWeb()
        if (remoteKey != null && w != null) {
            if (event.action == KeyEvent.ACTION_DOWN && (event.repeatCount == 0 || remoteKey == "ChannelUp" || remoteKey == "ChannelDown")) {
                w.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown', {key: '$remoteKey', bubbles: true, cancelable: true}))", null)
            }
            return true
        }
        val handled = super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            Log.i("TitanKeys", "tecla=" + event.keyCode + " manejada=" + handled + " webviewFoco=" + (w?.hasFocus() ?: false))
        }
        return handled
    }
}
