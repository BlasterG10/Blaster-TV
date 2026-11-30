package __PKG__

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import java.lang.ref.WeakReference

// Reproductor nativo de Titan TV para Android / Fire TV (Media3 ExoPlayer).
// Arranca los canales como Magis: el directo Xtream se pide como flujo .ts continuo
// (sin esperar listas ni segmentos HLS) y el búfer inicial es corto.
@OptIn(UnstableApi::class)
class TitanPlayerActivity : Activity() {
    companion object {
        @JvmStatic var pending: String? = null
        @JvmStatic var web: WeakReference<WebView>? = null
    }

    private data class Entry(val title: String, val url: String, val ua: String?, val ref: String?, val live: Boolean, val group: String?)

    private val items = ArrayList<Entry>()
    private var index = 0
    private var startMs = 0L
    private var player: ExoPlayer? = null
    private lateinit var view: PlayerView
    private lateinit var info: TextView
    private lateinit var status: TextView
    private val ui = Handler(Looper.getMainLooper())
    private var candidates: List<String> = emptyList()
    private var attempt = 0
    private var retried = false
    private var reported = false
    private val hideInfo = Runnable { info.visibility = View.GONE }
    private val zap = Runnable { load(0L) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_FULLSCREEN)
        try {
            val o = JSONObject(pending ?: "{}")
            val arr = o.optJSONArray("items")
            if (arr != null) for (i in 0 until arr.length()) {
                val e = arr.getJSONObject(i)
                val u = e.optString("u")
                if (u.isNotEmpty()) items.add(Entry(e.optString("t"), u, e.optString("ua").ifEmpty { null }, e.optString("ref").ifEmpty { null }, e.optBoolean("live"), e.optString("g").ifEmpty { null }))
            }
            index = o.optInt("index", 0).coerceIn(0, maxOf(0, items.size - 1))
            startMs = o.optLong("start", 0L)
        } catch (_: Exception) { }
        if (items.isEmpty()) { finish(); return }

        val root = FrameLayout(this)
        root.setBackgroundColor(Color.BLACK)
        view = PlayerView(this)
        view.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
        view.keepScreenOn = true
        root.addView(view, FrameLayout.LayoutParams(-1, -1))

        info = TextView(this)
        info.setTextColor(Color.WHITE)
        info.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
        info.setBackgroundColor(Color.argb(170, 0, 0, 0))
        info.setPadding(36, 20, 36, 20)
        root.addView(info, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START).apply { setMargins(48, 40, 48, 0) })

        status = TextView(this)
        status.setTextColor(Color.WHITE)
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        status.gravity = Gravity.CENTER
        status.setBackgroundColor(Color.argb(170, 0, 0, 0))
        status.setPadding(36, 24, 36, 24)
        status.visibility = View.GONE
        root.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))

        setContentView(root)
        load(startMs)
    }

    private fun cur() = items[index]

    private fun buildPlayer(e: Entry): ExoPlayer {
        // Búfer corto para arrancar rápido (como Magis) y amplio una vez en marcha para no cortarse.
        val load = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 50_000, 800, 2_000)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()
        val renderers = DefaultRenderersFactory(this).setEnableDecoderFallback(true)
        val p = ExoPlayer.Builder(this, renderers).setLoadControl(load).build()
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY) { status.visibility = View.GONE; retried = false }
                if (state == Player.STATE_ENDED && !e.live) next(1)
            }
            override fun onPlayerError(error: PlaybackException) = onError(error)
        })
        return p
    }

    private fun source(url: String, e: Entry): MediaSource {
        val headers = HashMap<String, String>()
        e.ref?.let { headers["Referer"] = it }
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(e.ua ?: "VLC/3.0.20 LibVLC/3.0.20")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(8_000)
            .setReadTimeoutMs(15_000)
            .setDefaultRequestProperties(headers)
        val path = url.substringBefore('?').lowercase()
        return if (path.endsWith(".m3u8") || path.contains(".m3u8")) {
            HlsMediaSource.Factory(http).setAllowChunklessPreparation(true)
                .createMediaSource(MediaItem.Builder().setUri(url).setMimeType(MimeTypes.APPLICATION_M3U8).build())
        } else {
            val ex = DefaultExtractorsFactory().setTsExtractorFlags(
                DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
            )
            ProgressiveMediaSource.Factory(http, ex).createMediaSource(MediaItem.fromUri(url))
        }
    }

    private fun candidatesFor(e: Entry): List<String> {
        val path = e.url.substringBefore('?')
        if (e.live && Regex("/live/[^/]+/[^/]+/\\d+\\.m3u8$", RegexOption.IGNORE_CASE).containsMatchIn(path)) {
            return listOf(e.url.replace(Regex("\\.m3u8(\\?|$)", RegexOption.IGNORE_CASE), ".ts$1"), e.url)
        }
        return listOf(e.url)
    }

    private fun load(positionMs: Long) {
        val e = cur()
        candidates = candidatesFor(e)
        attempt = 0
        retried = false
        showInfo()
        prepare(positionMs)
    }

    private fun prepare(positionMs: Long) {
        val e = cur()
        player?.release()
        val p = buildPlayer(e)
        player = p
        view.player = p
        view.useController = !e.live
        p.setMediaSource(source(candidates[attempt], e))
        if (positionMs > 0 && !e.live) p.seekTo(positionMs)
        p.playWhenReady = true
        p.prepare()
    }

    private fun onError(err: PlaybackException) {
        val p = player ?: return
        if (err.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
            p.seekToDefaultPosition(); p.prepare(); return
        }
        if (attempt + 1 < candidates.size) { attempt++; prepare(0L); return }
        if (!retried) {
            retried = true
            status.text = "Reconectando…"
            status.visibility = View.VISIBLE
            ui.postDelayed({ if (!isFinishing) { attempt = 0; prepare(if (cur().live) 0L else p.currentPosition) } }, 1_500)
            return
        }
        status.text = "No se pudo reproducir este contenido.\n" + (err.errorCodeName) + "\n↑/↓ cambia de canal · Atrás vuelve"
        status.visibility = View.VISIBLE
    }

    private fun showInfo() {
        val e = cur()
        val num = if (items.size > 1) "${index + 1}/${items.size}  " else ""
        info.text = num + e.title + (e.group?.let { "\n$it" } ?: "")
        info.visibility = View.VISIBLE
        ui.removeCallbacks(hideInfo)
        ui.postDelayed(hideInfo, 4_000)
    }

    private fun next(step: Int) {
        if (items.size < 2) return
        index = (index + step + items.size) % items.size
        status.visibility = View.GONE
        showInfo()
        // Al pulsar varias veces seguidas sólo se carga el último canal elegido.
        ui.removeCallbacks(zap)
        ui.postDelayed(zap, 450)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val e = cur()
        val down = event.action == KeyEvent.ACTION_DOWN
        when (event.keyCode) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> { if (down && event.repeatCount == 0) finish(); return true }
            KeyEvent.KEYCODE_CHANNEL_UP -> { if (down) next(-1); return true }
            KeyEvent.KEYCODE_CHANNEL_DOWN -> { if (down) next(1); return true }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (down && event.repeatCount == 0) player?.let { it.playWhenReady = !it.playWhenReady }
                return true
            }
        }
        if (e.live) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_UP -> { if (down) next(-1); return true }
                KeyEvent.KEYCODE_DPAD_DOWN -> { if (down) next(1); return true }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_INFO -> {
                    if (down) showInfo(); return true
                }
            }
        } else if (!view.isControllerFullyVisible) {
            val p = player
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { if (down && p != null) { p.seekTo(maxOf(0L, p.currentPosition - 10_000L)); view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { if (down && p != null) { p.seekTo(p.currentPosition + 10_000); view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { if (down && p != null && event.repeatCount == 0) { p.playWhenReady = !p.playWhenReady; view.showController() }; return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun report() {
        if (reported) return
        reported = true
        val p = player
        val pos = if (p != null && !cur().live) p.currentPosition else 0L
        val dur = if (p != null && !cur().live && p.duration != C.TIME_UNSET) p.duration else 0L
        val js = "window.__titanNativeClosed && window.__titanNativeClosed($index, $pos, $dur)"
        web?.get()?.let { w -> w.post { w.evaluateJavascript(js, null); w.requestFocus() } }
    }

    override fun finish() {
        report()
        super.finish()
        overridePendingTransition(0, 0)
    }

    override fun onStop() {
        super.onStop()
        // Al salir al inicio del Fire TV se libera el decodificador y se vuelve a Titan.
        if (!isFinishing) finish()
    }

    override fun onDestroy() {
        report()
        ui.removeCallbacksAndMessages(null)
        player?.release()
        player = null
        super.onDestroy()
    }
}
