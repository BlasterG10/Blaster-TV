package __PKG__

import android.app.Activity
import androidx.media3.common.AudioAttributes
import android.os.SystemClock
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import android.widget.AdapterView
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ProgressBar
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.TimeBar
import org.json.JSONObject
import java.io.FileNotFoundException
import java.lang.ref.WeakReference
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URI
import java.net.UnknownHostException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// Reproductor nativo de Titan TV para Android / Fire TV (Media3 ExoPlayer).
// Arranca los canales como Magis: el directo Xtream se pide como flujo .ts continuo
// (sin esperar listas ni segmentos HLS) y el búfer inicial es corto.
// 2.0.14: cada canal prueba sus enlaces (.ts, .m3u8 y canales iguales en otra calidad o
// categoría) uno tras otro con tiempos cortos, mide cuánto tarda en salir el video y recuerda
// el enlace más rápido para entrar directo la próxima vez. Si nada funciona dice por qué.
// En HLS con varias calidades arranca en la más baja y sube sola en cuanto hay imagen.
// Directo: barra de información abajo (canal, programa actual/siguiente, progreso, hora)
// y guía de canales a la izquierda (OK o ←). Películas/series: barra de reproducción de Media3.
@OptIn(UnstableApi::class)
class TitanPlayerActivity : Activity() {
    companion object {
        @JvmStatic var pending: String? = null
        @JvmStatic var web: WeakReference<WebView>? = null
        @JvmStatic var instance: WeakReference<TitanPlayerActivity>? = null

        // 2.0.19 – motor como MagisTV Alpha: Magis mantiene siempre su reproductor creado; Titan lo
        // construía de nuevo cada vez que se abría un canal desde la lista. Ahora queda uno de
        // reserva ya creado (se prepara al abrir la app y se guarda al cerrar el reproductor).
        private var spare: ExoPlayer? = null
        private val mainUi = Handler(Looper.getMainLooper())
        private val dropSpare = Runnable { spare?.release(); spare = null }

        @JvmStatic fun warmSpare(ctx: Context) {
            if (spare != null) return
            try { spare = newPlayer(ctx.applicationContext, false) } catch (_: Exception) { }
        }

        private fun takeSpare(): ExoPlayer? {
            val s = spare
            spare = null
            mainUi.removeCallbacks(dropSpare)
            return s
        }

        private fun keepSpare(p: ExoPlayer) {
            try {
                p.stop()
                p.clearMediaItems()
                p.volume = 1f
            } catch (_: Exception) { p.release(); return }
            spare?.release()
            spare = p
            mainUi.removeCallbacks(dropSpare)
            mainUi.postDelayed(dropSpare, 10 * 60_000L)
        }

        // Misma configuración que el motor Lite (Media3) de MagisTV Alpha.
        fun newPlayer(ctx: Context, preload: Boolean): ExoPlayer {
            val load = if (preload) DefaultLoadControl.Builder()
                .setBufferDurationsMs(3_000, 20_000, 1_500, 3_000)
                .setTargetBufferBytes(12 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(false)
                .build()
            else DefaultLoadControl.Builder()
                // Igual que Magis: arranca con 1,5 s en el búfer y no se corta en conexiones inestables.
                .setBufferDurationsMs(8_000, 40_000, 1_500, 3_000)
                .build()
            // Igual que Magis: se supone buena conexión (15 Mbit/s) para empezar en buena calidad,
            // sube rápido y sólo baja si el búfer peligra; el video se limita a la resolución de la TV.
            val meter = DefaultBandwidthMeter.Builder(ctx).setInitialBitrateEstimate(15_000_000L).build()
            val selector = DefaultTrackSelector(ctx, AdaptiveTrackSelection.Factory(4_000, 20_000, 20_000, 0.85f))
            selector.setParameters(
                selector.buildUponParameters()
                    .setViewportSizeToPhysicalDisplaySize(ctx, true)
                    .setAllowVideoMixedMimeTypeAdaptiveness(true)
                    .setAllowVideoNonSeamlessAdaptiveness(true)
            )
            return ExoPlayer.Builder(ctx, DefaultRenderersFactory(ctx).setEnableDecoderFallback(true))
                .setAudioAttributes(
                    AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
                    !preload,
                )
                .setLoadControl(load)
                .setBandwidthMeter(meter)
                .setTrackSelector(selector)
                .build()
        }
    }

    private val listeners = HashMap<ExoPlayer, Player.Listener>()
    private val smallBuffer = HashSet<ExoPlayer>()
    private var lastPress = 0L

    private data class Alt(val title: String, val url: String)
    private data class Entry(val title: String, val url: String, val ua: String?, val ref: String?, val live: Boolean, val group: String?, val alts: List<Alt>, val poster: String? = null, val kind: String = "", val series: String? = null, val season: Int = 0, val episode: Int = 0)
    private data class Cand(val url: String, val label: String, val ua: String? = null)
    private class Prog(val title: String, val start: Long, val end: Long)
    private class Epg(val now: Prog?, val next: Prog?)

    private val items = ArrayList<Entry>()
    private val epg = HashMap<Int, Epg>()
    private val epgAsked = HashSet<Int>()
    private var index = 0
    private var startMs = 0L
    private var player: ExoPlayer? = null
    private lateinit var view: PlayerView
    private lateinit var bar: FrameLayout
    private lateinit var barNum: TextView
    private lateinit var barTitle: TextView
    private lateinit var barGroup: TextView
    private lateinit var barNow: TextView
    private lateinit var barNext: TextView
    private lateinit var barClock: TextView
    private lateinit var barProgress: ProgressBar
    private lateinit var guide: LinearLayout
    private lateinit var guideList: ListView
    private lateinit var guideInfo: TextView
    private lateinit var status: TextView
    private val adapter = GuideAdapter()
    private val ui = Handler(Looper.getMainLooper())
    private var candidates: List<Cand> = emptyList()
    private var attempt = 0
    private var retried = false
    // 2.0.16: un rechazo HTTP por límite de conexiones se reintenta una vez tras esperar,
    // porque el servidor tarda 1–3 s en soltar la conexión del canal o película anterior.
    private var limitWaited = false
    private var reported = false
    private var loadStart = 0L
    private var attemptStart = 0L
    private var ready = false
    private var lastReason = ""
    private val stats = HashMap<Int, String>()
    private lateinit var prefs: SharedPreferences
    private lateinit var barStat: TextView
    private lateinit var btnPause: android.widget.ImageView
    private lateinit var btnMute: android.widget.ImageView
    private lateinit var barLogo: android.widget.ImageView
    private var fitMode = 0
    private var infoRequested = false
    private lateinit var vodTop: LinearLayout
    private lateinit var vodTitle: TextView
    private lateinit var vodSub: TextView
    private lateinit var vodTracks: TextView
    private var tracksDialog: android.app.AlertDialog? = null
    private val logos = HashMap<String, android.graphics.Bitmap?>()
    private var fromPreload = false

    // ---- Precarga del canal anterior y el siguiente ----
    // Mientras ves un canal, el anterior y el siguiente ya se están conectando y cargando en
    // pausa (sin sonido ni imagen). Al pulsar ↑/↓ sólo se cambia de reproductor: entra al momento.
    // El canal que dejas se queda cargado para volver a él. Cada precarga se renueva a los 20 s
    // para no quedarse atrasada respecto al directo, y se sueltan 3 min después del último cambio.
    private class Pre(val idx: Int, val p: ExoPlayer, val url: String, val label: String, val born: Long) { var ready = false }
    private val pre = HashMap<Int, Pre>()
    private var lastStep = 1
    private var lastZap = 0L
    private val PRE_AGE = 20_000L
    private val ALT_UA = "okhttp/4.12.0"
    private val PRE_LINGER = 180_000L
    private val preTick = object : Runnable {
        override fun run() {
            if (isFinishing) return
            if (System.currentTimeMillis() - lastZap > PRE_LINGER) { clearPreloads(); return }
            preloadNeighbors()
            ui.postDelayed(this, 5_000)
        }
    }
    // Vigila el canal mientras carga: muestra los segundos y, si un enlace se queda colgado,
    // pasa al siguiente sin esperar a que el servidor dé error.
    private val watchdog = object : Runnable {
        override fun run() {
            if (ready || isFinishing) return
            val now = System.currentTimeMillis()
            val total = (now - loadStart) / 1000.0
            val inAttempt = now - attemptStart
            if (cur().live && attempt + 1 < candidates.size && inAttempt >= stallLimit()) {
                lastReason = "El enlace no envió video en ${inAttempt / 1000} s"
                attempt++
                prepare(0L)
                return
            }
            if (now - loadStart >= 1_500) {
                val which = if (candidates.size > 1) "\nEnlace ${attempt + 1} de ${candidates.size} · ${candidates[attempt].label}" else ""
                val slow = if (total >= 15 && attempt + 1 >= candidates.size) "\nEl servidor está respondiendo muy lento" else ""
                status.text = "Cargando… " + String.format(Locale.US, "%.0f s", total) + which + slow
                status.visibility = View.VISIBLE
            }
            ui.postDelayed(this, 500)
        }
    }
    private val clock = SimpleDateFormat("h:mm a", Locale.getDefault())
    private val hideBar = Runnable { bar.visibility = View.GONE }
    private val hideGuide = Runnable { closeGuide() }
    private val zap = Runnable { load(0L) }
    private val tickBar = object : Runnable {
        override fun run() {
            if (bar.visibility == View.VISIBLE) fillBar()
            ui.postDelayed(this, 15_000)
        }
    }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)
    private fun dpi(v: Int) = dp(v.toFloat()).toInt()
    private fun text(sizeSp: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        setTextColor(color)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        if (bold) typeface = Typeface.DEFAULT_BOLD
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
    }
    private fun rounded(color: Int, radius: Float) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        instance = WeakReference(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_FULLSCREEN)
        try {
            val o = JSONObject(pending ?: "{}")
            val arr = o.optJSONArray("items")
            if (arr != null) for (i in 0 until arr.length()) {
                val e = arr.getJSONObject(i)
                val u = e.optString("u")
                if (u.isEmpty()) continue
                val alts = ArrayList<Alt>()
                e.optJSONArray("alt")?.let { a ->
                    for (j in 0 until a.length()) {
                        val ao = a.optJSONObject(j) ?: continue
                        val au = ao.optString("u")
                        if (au.isNotEmpty() && au != u) alts.add(Alt(ao.optString("t"), au))
                    }
                }
                items.add(Entry(e.optString("t"), u, e.optString("ua").ifEmpty { null }, e.optString("ref").ifEmpty { null }, e.optBoolean("live"), e.optString("g").ifEmpty { null }, alts, e.optString("p").ifEmpty { null },
                    e.optString("k"), e.optString("s").ifEmpty { null }, e.optInt("se"), e.optInt("ep")))
                e.optJSONObject("epg")?.let { epg[items.size - 1] = parseEpg(it) }
            }
            index = o.optInt("index", 0).coerceIn(0, maxOf(0, items.size - 1))
            startMs = o.optLong("start", 0L)
        } catch (_: Exception) { }
        if (items.isEmpty()) { finish(); return }
        prefs = getSharedPreferences("titan_player", MODE_PRIVATE)
        warmDns()

        val root = FrameLayout(this)
        root.setBackgroundColor(Color.BLACK)
        view = PlayerView(this)
        view.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
        view.keepScreenOn = true
        view.controllerShowTimeoutMs = 4_000
        // 2.0.23: subtítulos legibles en la TV (blancos, con borde negro y un poco más grandes)
        // y botón de subtítulos de Media3 visible cuando el contenido los trae.
        view.subtitleView?.apply {
            setStyle(CaptionStyleCompat(Color.WHITE, Color.argb(90, 0, 0, 0), Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_OUTLINE, Color.BLACK, Typeface.DEFAULT_BOLD))
            setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * 1.15f)
        }
        view.setShowSubtitleButton(true)
        root.addView(view, FrameLayout.LayoutParams(-1, -1))

        buildBar(root)
        buildGuide(root)
        installTouch(root)
        buildVodTop(root)
        buildSeekBubble(root)

        status = text(18f, Color.WHITE).apply {
            maxLines = 4
            gravity = Gravity.CENTER
            background = rounded(Color.argb(200, 8, 14, 24), 16f)
            setPadding(dpi(24), dpi(16), dpi(24), dpi(16))
            visibility = View.GONE
        }
        root.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))

        setContentView(root)
        player = (takeSpare()?.let { attach(it) } ?: buildPlayer()).also { view.player = it }
        load(startMs)
        ui.post(tickBar)
        ui.postDelayed(saveResume, 5_000)
    }

    // ---------------- Barra de información (directo) ----------------
    private fun barHold(): Long = if (player?.playWhenReady == false) 600_000L else 8_000L

    private fun togglePause() {
        val p = player ?: return
        p.playWhenReady = !p.playWhenReady
        btnPause.setImageDrawable(TitanIcon(if (p.playWhenReady) "pause" else "play", Color.parseColor("#003258")))
        if (cur().live) showBar(barHold()) else view.showController()
    }

    // Tablet / teléfono: tocar muestra u oculta la barra; deslizar hacia arriba o abajo cambia
    // de canal (como en MagisTV Alpha). En películas el toque muestra los controles de siempre.
    private fun installTouch(root: FrameLayout) {
        val gd = android.view.GestureDetector(this, object : android.view.GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: android.view.MotionEvent): Boolean = true
            override fun onSingleTapUp(e: android.view.MotionEvent): Boolean {
                if (guide.visibility == View.VISIBLE) { closeGuide(); return true }
                if (cur().live) {
                    if (bar.visibility == View.VISIBLE) { ui.removeCallbacks(hideBar); bar.visibility = View.GONE } else showBar(barHold())
                } else if (view.isControllerFullyVisible) view.hideController() else view.showController()
                return true
            }
            override fun onFling(e1: android.view.MotionEvent?, e2: android.view.MotionEvent, vx: Float, vy: Float): Boolean {
                if (!cur().live || e1 == null || guide.visibility == View.VISIBLE) return false
                val dy = e2.y - e1.y
                if (kotlin.math.abs(dy) < dp(70f) || kotlin.math.abs(dy) < kotlin.math.abs(e2.x - e1.x)) return false
                next(if (dy < 0) 1 else -1)
                return true
            }
        })
        view.setOnTouchListener { _, ev -> if (cur().live) gd.onTouchEvent(ev) else false }
        root.setOnTouchListener { _, ev -> gd.onTouchEvent(ev) }
    }

    // 2.0.22: películas y series. Arriba, con los controles, sale el nombre; al tocarlo (o con
    // Menú / Info en el mando) se cierra el reproductor y se abre la ficha de la serie con sus
    // temporadas, capítulos y sinopsis (o la de la película), como en la versión web.
    private fun buildVodTop(root: FrameLayout) {
        vodTop = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.argb(205, 0, 0, 0), Color.argb(0, 0, 0, 0)))
            setPadding(dpi(20), dpi(18), dpi(20), dpi(36))
            visibility = View.GONE
        }
        vodTop.addView(circleBtn("back", 48, Color.TRANSPARENT, Color.WHITE) { finish() })
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            isClickable = true
            isFocusable = true
            setPadding(dpi(10), dpi(4), dpi(10), dpi(4))
            background = android.graphics.drawable.StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), rounded(Color.argb(51, 255, 255, 255), 12f))
                addState(intArrayOf(android.R.attr.state_pressed), rounded(Color.argb(51, 255, 255, 255), 12f))
                addState(intArrayOf(), rounded(Color.TRANSPARENT, 12f))
            }
            setOnClickListener { openInfo() }
        }
        vodTitle = text(20f, Color.WHITE, true)
        vodSub = text(13f, Color.argb(153, 255, 255, 255))
        vodTracks = text(13f, Color.argb(200, 255, 255, 255))
        col.addView(vodTitle)
        col.addView(vodSub)
        col.addView(vodTracks)
        vodTop.addView(col, LinearLayout.LayoutParams(0, -2, 1f).apply { leftMargin = dpi(6) })
        // 2.0.27: «Capítulo anterior» y «Capítulo siguiente» (sólo en series, si hay otro capítulo).
        epPrev = vodPill("prev", "Capítulo anterior") { epStep(-1) }
        epNext = vodPill("next", "Capítulo siguiente") { epStep(1) }
        vodTop.addView(epPrev, LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dpi(10) })
        vodTop.addView(epNext, LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dpi(10) })
        // 2.0.23: botón «Audio y subtítulos» (también con ↓ en el mando o la tecla CC).
        val pill = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            isClickable = true
            isFocusable = true
            setPadding(dpi(14), dpi(8), dpi(16), dpi(8))
            background = android.graphics.drawable.StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), rounded(Color.parseColor("#A8C7FA"), 22f))
                addState(intArrayOf(android.R.attr.state_pressed), rounded(Color.parseColor("#A8C7FA"), 22f))
                addState(intArrayOf(), rounded(Color.argb(70, 255, 255, 255), 22f))
            }
            setOnClickListener { openTracks() }
        }
        val pillIcon = android.widget.ImageView(this).apply { setImageDrawable(TitanIcon("subs", Color.WHITE)) }
        val pillText = text(14f, Color.WHITE, true).apply { text = "Audio y subtítulos" }
        pill.setOnFocusChangeListener { _, f ->
            val c = if (f) Color.parseColor("#003258") else Color.WHITE
            pillIcon.setImageDrawable(TitanIcon("subs", c)); pillText.setTextColor(c)
        }
        pill.addView(pillIcon, LinearLayout.LayoutParams(dpi(22), dpi(22)).apply { rightMargin = dpi(8) })
        pill.addView(pillText)
        vodTop.addView(pill, LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dpi(10) })
        root.addView(vodTop, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
        vodTop.elevation = dp(8f)
        view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { v ->
            val show = v == View.VISIBLE && items.isNotEmpty() && !cur().live
            if (show) fillVodTop()
            vodTop.visibility = if (show) View.VISIBLE else View.GONE
        })
    }

    private lateinit var epPrev: LinearLayout
    private lateinit var epNext: LinearLayout

    private fun vodPill(icon: String, label: String, action: () -> Unit): LinearLayout {
        val pill = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            isClickable = true
            isFocusable = true
            setPadding(dpi(14), dpi(8), dpi(16), dpi(8))
            background = android.graphics.drawable.StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_focused), rounded(Color.parseColor("#A8C7FA"), 22f))
                addState(intArrayOf(android.R.attr.state_pressed), rounded(Color.parseColor("#A8C7FA"), 22f))
                addState(intArrayOf(), rounded(Color.argb(70, 255, 255, 255), 22f))
            }
            setOnClickListener { action() }
        }
        val ic = android.widget.ImageView(this).apply { setImageDrawable(TitanIcon(icon, Color.WHITE)) }
        val tx = text(14f, Color.WHITE, true).apply { text = label }
        pill.setOnFocusChangeListener { _, f ->
            val c = if (f) Color.parseColor("#003258") else Color.WHITE
            ic.setImageDrawable(TitanIcon(icon, c)); tx.setTextColor(c)
        }
        pill.addView(ic, LinearLayout.LayoutParams(dpi(20), dpi(20)).apply { rightMargin = dpi(8) })
        pill.addView(tx)
        return pill
    }

    /** Índice del capítulo vecino en la lista (sin dar la vuelta), o -1 si no hay. */
    private fun epTarget(step: Int): Int {
        if (items.isEmpty() || cur().kind != "episode") return -1
        val t = index + step
        return if (t in items.indices && items[t].kind == "episode" && !items[t].live) t else -1
    }

    private fun epStep(step: Int) {
        if (epTarget(step) < 0) return
        next(step)
        if (::vodTop.isInitialized && vodTop.visibility == View.VISIBLE) fillVodTop()
        view.showController()
    }

    private fun fillVodTop() {
        val e = cur()
        if (::epPrev.isInitialized) {
            val hasPrev = epTarget(-1) >= 0
            val hasNext = epTarget(1) >= 0
            if (!hasPrev && epPrev.hasFocus()) epNext.requestFocus()
            if (!hasNext && epNext.hasFocus()) epPrev.requestFocus()
            epPrev.visibility = if (hasPrev) View.VISIBLE else View.GONE
            epNext.visibility = if (hasNext) View.VISIBLE else View.GONE
        }
        val isEp = e.kind == "episode"
        vodTitle.text = if (isEp && !e.series.isNullOrEmpty()) e.series + " · " + e.title else e.title
        vodSub.text = if (isEp && e.season > 0) "Temporada ${e.season} · Episodio ${e.episode}" else ""
        vodSub.visibility = if (vodSub.text.isNullOrEmpty()) View.GONE else View.VISIBLE
        vodTracks.text = trackSummary()
        vodTracks.visibility = if (vodTracks.text.isNullOrEmpty()) View.GONE else View.VISIBLE
    }

    // ---------------- Audio y subtítulos (2.0.23) ----------------
    // Muchas películas y series de los servidores traen varias pistas de audio (español,
    // inglés…) y subtítulos dentro del archivo. Aquí se ven todas con sus detalles (idioma,
    // formato, canales, calidad) y se elige cuál usar. La elección se recuerda para lo próximo.
    private class TrackRow(val type: Int, val group: Tracks.Group?, val idx: Int, val title: String, val detail: String,
                           val selected: Boolean, val header: Boolean = false, val enabled: Boolean = true)

    private fun langName(code: String?): String? {
        if (code.isNullOrBlank() || code == C.LANGUAGE_UNDETERMINED) return null
        return try {
            val n = Locale.forLanguageTag(code).getDisplayLanguage(Locale("es"))
            if (n.isNullOrBlank()) code else n.replaceFirstChar { it.uppercase() }
        } catch (_: Exception) { code }
    }

    private fun codecName(f: Format): String? {
        val m = if (f.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES) f.codecs else f.sampleMimeType
        return when (m) {
            null -> null
            MimeTypes.AUDIO_AC3 -> "Dolby Digital"
            MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC -> "Dolby Digital Plus"
            MimeTypes.AUDIO_AC4 -> "Dolby AC-4"
            MimeTypes.AUDIO_TRUEHD -> "Dolby TrueHD"
            MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD, MimeTypes.AUDIO_DTS_EXPRESS -> "DTS"
            MimeTypes.AUDIO_AAC -> "AAC"
            MimeTypes.AUDIO_MPEG, MimeTypes.AUDIO_MPEG_L2 -> "MP3"
            MimeTypes.AUDIO_OPUS -> "Opus"
            MimeTypes.AUDIO_VORBIS -> "Vorbis"
            MimeTypes.AUDIO_FLAC -> "FLAC"
            MimeTypes.TEXT_SSA -> "ASS/SSA"
            MimeTypes.APPLICATION_SUBRIP -> "SRT"
            MimeTypes.TEXT_VTT -> "WebVTT"
            MimeTypes.APPLICATION_TTML -> "TTML"
            MimeTypes.APPLICATION_PGS -> "PGS (imagen)"
            MimeTypes.APPLICATION_DVBSUBS -> "DVB"
            MimeTypes.APPLICATION_CEA608, MimeTypes.APPLICATION_CEA708 -> "Subtítulos de la emisión (CC)"
            MimeTypes.VIDEO_H264 -> "H.264"
            MimeTypes.VIDEO_H265 -> "H.265 / HEVC"
            MimeTypes.VIDEO_AV1 -> "AV1"
            MimeTypes.VIDEO_VP9 -> "VP9"
            MimeTypes.VIDEO_MPEG2 -> "MPEG-2"
            else -> m.substringAfter('/').removePrefix("x-").uppercase()
        }
    }

    private fun channelsName(n: Int): String? = when {
        n <= 0 || n == Format.NO_VALUE -> null
        n == 1 -> "Mono"
        n == 2 -> "Estéreo"
        n == 6 -> "5.1"
        n == 8 -> "7.1"
        else -> "$n canales"
    }

    private fun trackTitle(f: Format, n: Int, type: Int): String {
        val lang = langName(f.language)
        val label = f.label?.trim()?.takeIf { it.isNotEmpty() }
        return when {
            label != null && lang != null && !label.contains(lang, true) -> "$label ($lang)"
            label != null -> label
            lang != null -> lang
            else -> (if (type == C.TRACK_TYPE_AUDIO) "Audio " else "Subtítulo ") + n
        }
    }

    private fun trackDetail(f: Format, supported: Boolean): String {
        val parts = ArrayList<String>()
        codecName(f)?.let { parts.add(it) }
        channelsName(f.channelCount)?.let { parts.add(it) }
        val br = if (f.bitrate > 0) f.bitrate else f.averageBitrate
        if (br > 0) parts.add("${br / 1000} kbps")
        if (f.sampleRate > 0) parts.add(String.format(Locale.US, "%.1f kHz", f.sampleRate / 1000.0).replace(".0 ", " "))
        if (f.selectionFlags and C.SELECTION_FLAG_FORCED != 0) parts.add("Forzados")
        if (f.roleFlags and (C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND or C.ROLE_FLAG_CAPTION) != 0) parts.add("Para sordos (SDH)")
        if (f.roleFlags and C.ROLE_FLAG_DESCRIBES_VIDEO != 0) parts.add("Audiodescripción")
        if (f.roleFlags and C.ROLE_FLAG_COMMENTARY != 0) parts.add("Comentarios")
        if (f.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0) parts.add("Predeterminada")
        if (!supported) parts.add("No compatible con este dispositivo")
        return parts.joinToString(" · ")
    }

    private fun trackRows(): List<TrackRow> {
        val p = player ?: return emptyList()
        val rows = ArrayList<TrackRow>()
        val groups = p.currentTracks.groups
        p.videoFormat?.let { v ->
            val res = if (v.width > 0 && v.height > 0) "${v.width}×${v.height}" else null
            val fps = if (v.frameRate > 0) String.format(Locale.US, "%.0f fps", v.frameRate) else null
            val txt = listOfNotNull(res, codecName(v), fps).joinToString(" · ")
            if (txt.isNotEmpty()) {
                rows.add(TrackRow(C.TRACK_TYPE_VIDEO, null, -1, "VIDEO", "", false, header = true))
                rows.add(TrackRow(C.TRACK_TYPE_VIDEO, null, -1, txt, "", false, enabled = false))
            }
        }
        for (type in listOf(C.TRACK_TYPE_AUDIO, C.TRACK_TYPE_TEXT)) {
            val audio = type == C.TRACK_TYPE_AUDIO
            rows.add(TrackRow(type, null, -1, if (audio) "AUDIO" else "SUBTÍTULOS", "", false, header = true))
            val found = ArrayList<TrackRow>()
            var anySelected = false
            var n = 0
            for (g in groups) {
                if (g.type != type) continue
                for (i in 0 until g.length) {
                    n++
                    val f = g.getTrackFormat(i)
                    val ok = g.isTrackSupported(i)
                    val sel = g.isTrackSelected(i)
                    if (sel) anySelected = true
                    found.add(TrackRow(type, g, i, trackTitle(f, n, type), trackDetail(f, ok), sel, enabled = ok))
                }
            }
            if (!audio) rows.add(TrackRow(type, null, -1, "Desactivados", "Sin subtítulos", !anySelected))
            rows.addAll(found)
            if (found.isEmpty()) rows.add(TrackRow(type, null, -1,
                if (audio) "No se detectaron pistas de audio" else "Este contenido no trae subtítulos", "", false, enabled = false))
            else if (audio && found.size == 1) rows.add(TrackRow(type, null, -1, "Este contenido trae un solo idioma de audio", "", false, enabled = false))
        }
        return rows
    }

    private fun trackSummary(): String {
        val p = player ?: return ""
        var audio: String? = null
        var subs: String? = null
        var nAudio = 0
        var nSubs = 0
        for (g in p.currentTracks.groups) for (i in 0 until g.length) {
            val f = g.getTrackFormat(i)
            if (g.type == C.TRACK_TYPE_AUDIO) {
                nAudio++
                if (g.isTrackSelected(i)) audio = listOfNotNull(trackTitle(f, nAudio, g.type), channelsName(f.channelCount)).joinToString(" ")
            } else if (g.type == C.TRACK_TYPE_TEXT) {
                nSubs++
                if (g.isTrackSelected(i)) subs = trackTitle(f, nSubs, g.type)
            }
        }
        if (nAudio == 0 && nSubs == 0) return ""
        val a = audio?.let { "Audio: $it" + if (nAudio > 1) " ($nAudio idiomas)" else "" }
        val s = if (nSubs == 0) "Sin subtítulos" else "Subtítulos: " + (subs ?: "desactivados") + " ($nSubs)"
        return listOfNotNull(a, s).joinToString("   ·   ")
    }

    private fun openTracks() {
        if (items.isEmpty() || cur().live || player == null) return
        tracksDialog?.dismiss()
        val rows = trackRows()
        val accent = Color.parseColor("#A8C7FA")
        val list = ListView(this).apply {
            divider = null
            selector = rounded(Color.argb(60, 168, 199, 250), 14f)
            setPadding(dpi(8), dpi(8), dpi(8), dpi(8))
            clipToPadding = false
        }
        list.adapter = object : BaseAdapter() {
            override fun getCount() = rows.size
            override fun getItem(position: Int) = rows[position]
            override fun getItemId(position: Int) = position.toLong()
            override fun areAllItemsEnabled() = false
            override fun isEnabled(position: Int) = rows[position].let { !it.header && it.enabled && it.type != C.TRACK_TYPE_VIDEO && (it.group != null || it.title == "Desactivados") }
            override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
                val r = rows[position]
                if (r.header) return text(13f, accent, true).apply {
                    text = r.title
                    letterSpacing = 0.12f
                    setPadding(dpi(16), dpi(14), dpi(16), dpi(4))
                }
                val row = LinearLayout(this@TitanPlayerActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dpi(12), dpi(10), dpi(16), dpi(10))
                }
                row.addView(text(18f, accent, true).apply { text = if (r.selected) "✓" else ""; gravity = Gravity.CENTER }, LinearLayout.LayoutParams(dpi(28), -2))
                val col = LinearLayout(this@TitanPlayerActivity).apply { orientation = LinearLayout.VERTICAL }
                val dim = !isEnabled(position) && r.type != C.TRACK_TYPE_VIDEO
                col.addView(text(17f, if (dim) Color.argb(130, 255, 255, 255) else Color.WHITE, r.selected).apply { text = r.title })
                if (r.detail.isNotEmpty()) col.addView(text(13f, Color.argb(150, 255, 255, 255)).apply { text = r.detail; maxLines = 2 })
                row.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
                return row
            }
        }
        val dlg = android.app.AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Audio y subtítulos")
            .setView(list)
            .setNegativeButton("Cerrar", null)
            .create()
        list.setOnItemClickListener { _, _, pos, _ ->
            pickTrack(rows[pos])
            dlg.dismiss()
        }
        dlg.setOnDismissListener { if (tracksDialog === dlg) tracksDialog = null }
        tracksDialog = dlg
        dlg.show()
        dlg.window?.setBackgroundDrawable(rounded(Color.parseColor("#1B1F26"), 24f))
        val sel = rows.indexOfFirst { it.selected && it.type == C.TRACK_TYPE_AUDIO }.takeIf { it >= 0 } ?: rows.indexOfFirst { it.group != null }
        list.requestFocus()
        if (sel >= 0) list.setSelection(sel)
    }

    private fun pickTrack(r: TrackRow) {
        val p = player ?: return
        val b = p.trackSelectionParameters.buildUpon()
        val msg: String
        if (r.group == null) {
            if (r.type != C.TRACK_TYPE_TEXT) return
            b.clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            prefs.edit().putString("slang", "off").apply()
            msg = "Subtítulos desactivados"
        } else {
            b.setTrackTypeDisabled(r.type, false)
                .setOverrideForType(TrackSelectionOverride(r.group.mediaTrackGroup, r.idx))
            val lang = r.group.getTrackFormat(r.idx).language ?: ""
            prefs.edit().putString(if (r.type == C.TRACK_TYPE_AUDIO) "alang" else "slang", lang).apply()
            msg = (if (r.type == C.TRACK_TYPE_AUDIO) "Audio: " else "Subtítulos: ") + r.title
        }
        p.trackSelectionParameters = b.build()
        flash(msg)
    }

    private val hideFlash = Runnable { if (ready) status.visibility = View.GONE }
    private fun flash(msg: String) {
        status.text = msg
        status.visibility = View.VISIBLE
        ui.removeCallbacks(hideFlash)
        ui.postDelayed(hideFlash, 2_500)
    }

    // Lo último que se eligió (idioma del audio y de los subtítulos, o subtítulos apagados) se
    // aplica a la siguiente película o capítulo. En TV en vivo se deja todo como viene.
    private fun applyTrackPrefs(p: ExoPlayer, e: Entry) {
        val b = p.trackSelectionParameters.buildUpon()
            .clearOverrides()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .setPreferredAudioLanguage(null)
            .setPreferredTextLanguage(null)
        if (!e.live) {
            prefs.getString("alang", null)?.takeIf { it.isNotEmpty() }?.let { b.setPreferredAudioLanguage(it) }
            when (val s = prefs.getString("slang", null)) {
                null, "" -> { }
                "off" -> b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                else -> b.setPreferredTextLanguage(s)
            }
        }
        p.trackSelectionParameters = b.build()
    }

    private fun openInfo() {
        if (items.isEmpty() || cur().live) return
        infoRequested = true
        finish()
    }

    // 2.0.21: la barra del reproductor web de Titan (la que se veía tan bien), ahora nativa:
    // arriba volver + logo + nombre + tiempo de arranque; abajo EN VIVO con el programa, su
    // progreso y el siguiente, y la fila de botones (canal anterior, pausa grande, canal
    // siguiente, sonido, guía y ajuste de pantalla). Mismos colores que la web (#a8c7fa).
    private fun circleBtn(kind: String, sizeDp: Int, bg: Int, fg: Int, action: () -> Unit) = android.widget.ImageView(this).apply {
        setImageDrawable(TitanIcon(kind, fg))
        val pad = dpi(if (sizeDp >= 60) 18 else 12)
        setPadding(pad, pad, pad, pad)
        background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(bg) }
        isFocusable = false
        isClickable = true
        setOnClickListener { action(); if (bar.visibility == View.VISIBLE) showBar(barHold()) }
        layoutParams = LinearLayout.LayoutParams(dpi(sizeDp), dpi(sizeDp)).apply { leftMargin = dpi(6); rightMargin = dpi(6) }
    }

    private fun buildBar(root: FrameLayout) {
        val accent = Color.parseColor("#A8C7FA")
        bar = FrameLayout(this)

        // ---- Arriba ----
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.argb(205, 0, 0, 0), Color.argb(0, 0, 0, 0)))
            setPadding(dpi(20), dpi(18), dpi(20), dpi(36))
            isClickable = true
        }
        top.addView(circleBtn("back", 48, Color.TRANSPARENT, Color.WHITE) { finish() })
        barLogo = android.widget.ImageView(this).apply {
            scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
            background = rounded(Color.argb(26, 255, 255, 255), 8f)
            setPadding(dpi(2), dpi(2), dpi(2), dpi(2))
            visibility = View.GONE
        }
        top.addView(barLogo, LinearLayout.LayoutParams(dpi(40), dpi(40)).apply { leftMargin = dpi(8); rightMargin = dpi(12) })
        barNum = text(13f, Color.parseColor("#003258"), true).apply {
            background = rounded(accent, 6f)
            setPadding(dpi(8), dpi(2), dpi(8), dpi(2))
        }
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val titleRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        barTitle = text(20f, Color.WHITE, true)
        titleRow.addView(barNum, LinearLayout.LayoutParams(-2, -2).apply { rightMargin = dpi(10) })
        titleRow.addView(barTitle, LinearLayout.LayoutParams(0, -2, 1f))
        titles.addView(titleRow)
        barGroup = text(13f, Color.argb(153, 255, 255, 255))
        titles.addView(barGroup)
        barStat = text(12f, Color.argb(128, 255, 255, 255))
        titles.addView(barStat)
        top.addView(titles, LinearLayout.LayoutParams(0, -2, 1f))
        barClock = text(22f, Color.WHITE, true)
        top.addView(barClock, LinearLayout.LayoutParams(-2, -2).apply { leftMargin = dpi(12) })
        bar.addView(top, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))

        // ---- Abajo ----
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Color.argb(230, 0, 0, 0), Color.argb(153, 0, 0, 0), Color.argb(0, 0, 0, 0)))
            setPadding(dpi(28), dpi(48), dpi(28), dpi(20))
            isClickable = true
        }
        barNow = text(15f, Color.WHITE)
        bottom.addView(barNow, LinearLayout.LayoutParams(-1, -2))
        barProgress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 1000
            progressDrawable = android.graphics.drawable.LayerDrawable(arrayOf(
                rounded(Color.argb(51, 255, 255, 255), 3f),
                android.graphics.drawable.ClipDrawable(rounded(accent, 3f), Gravity.START, android.graphics.drawable.ClipDrawable.HORIZONTAL),
            )).apply { setId(0, android.R.id.background); setId(1, android.R.id.progress) }
        }
        bottom.addView(barProgress, LinearLayout.LayoutParams(minOf(dpi(460), resources.displayMetrics.widthPixels - dpi(56)), dpi(4)).apply { topMargin = dpi(8); bottomMargin = dpi(6) })
        barNext = text(13f, Color.argb(153, 255, 255, 255))
        bottom.addView(barNext)

        val ctrls = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        ctrls.addView(circleBtn("up", 48, Color.TRANSPARENT, Color.WHITE) { next(-1) })
        btnPause = circleBtn("pause", 64, accent, Color.parseColor("#003258")) { togglePause() }
        ctrls.addView(btnPause)
        ctrls.addView(circleBtn("down", 48, Color.TRANSPARENT, Color.WHITE) { next(1) })
        ctrls.addView(View(this).apply { setBackgroundColor(Color.argb(51, 255, 255, 255)) }, LinearLayout.LayoutParams(dpi(1), dpi(32)).apply { leftMargin = dpi(10); rightMargin = dpi(10) })
        btnMute = circleBtn("volume", 48, Color.TRANSPARENT, Color.WHITE) { toggleMute() }
        ctrls.addView(btnMute)
        ctrls.addView(circleBtn("guide", 48, Color.TRANSPARENT, Color.WHITE) { openGuide() })
        ctrls.addView(circleBtn("fit", 48, Color.TRANSPARENT, Color.WHITE) { cycleFit() })
        bottom.addView(ctrls, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dpi(14) })
        bottom.addView(text(11f, Color.argb(102, 255, 255, 255)).apply {
            text = "↑/↓ cambia de canal · OK guía · → muestra esta barra · Atrás sale"
            gravity = Gravity.CENTER
        }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dpi(8) })
        bar.addView(bottom, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))

        root.addView(bar, FrameLayout.LayoutParams(-1, -1))
        bar.elevation = dp(8f)
        bar.translationZ = dp(8f)
        bar.visibility = View.GONE
    }

    private fun toggleMute() {
        val p = player ?: return
        p.volume = if (p.volume > 0f) 0f else 1f
        btnMute.setImageDrawable(TitanIcon(if (p.volume > 0f) "volume" else "mute", Color.WHITE))
    }

    private fun cycleFit() {
        fitMode = (fitMode + 1) % 3
        view.resizeMode = when (fitMode) {
            1 -> AspectRatioFrameLayout.RESIZE_MODE_FILL
            2 -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
        val label = when (fitMode) { 1 -> "Estirar"; 2 -> "Zoom"; else -> "Ajustar" }
        status.text = "Pantalla: $label"
        status.visibility = View.VISIBLE
        ui.postDelayed({ if (status.text.toString() == "Pantalla: $label") status.visibility = View.GONE }, 1_200)
    }

    private fun loadLogo(e: Entry) {
        val url = e.poster
        if (url.isNullOrEmpty()) { barLogo.visibility = View.GONE; return }
        if (logos.containsKey(url)) {
            val b = logos[url]
            barLogo.setImageBitmap(b)
            barLogo.visibility = if (b != null) View.VISIBLE else View.GONE
            return
        }
        barLogo.visibility = View.GONE
        logos[url] = null
        Thread {
            val bmp = try {
                TitanNet.live.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r ->
                    r.body?.byteStream()?.let { android.graphics.BitmapFactory.decodeStream(it) }
                }
            } catch (_: Exception) { null }
            ui.post {
                logos[url] = bmp
                if (!isFinishing && cur().poster == url && bmp != null) { barLogo.setImageBitmap(bmp); barLogo.visibility = View.VISIBLE }
            }
        }.start()
    }

    private fun fmt(p: Prog) = clock.format(Date(p.start)) + " – " + clock.format(Date(p.end))

    private fun fillBar() {
        val e = cur()
        barNum.text = (index + 1).toString()
        barTitle.text = e.title
        barGroup.text = e.group ?: ""
        barGroup.visibility = if (e.group.isNullOrEmpty()) View.GONE else View.VISIBLE
        barClock.text = clock.format(Date())
        loadLogo(e)
        val g = epg[index]
        val now = g?.now
        if (now != null) {
            val sb = android.text.SpannableStringBuilder()
            val live = " EN VIVO "
            sb.append(live)
            sb.setSpan(android.text.style.BackgroundColorSpan(Color.parseColor("#D93025")), 0, live.length, 0)
            sb.setSpan(android.text.style.StyleSpan(Typeface.BOLD), 0, live.length, 0)
            sb.setSpan(android.text.style.RelativeSizeSpan(0.7f), 0, live.length, 0)
            sb.append("  ")
            val t0 = sb.length
            sb.append(now.title)
            sb.setSpan(android.text.style.StyleSpan(Typeface.BOLD), t0, sb.length, 0)
            val t1 = sb.length
            sb.append("   " + fmt(now))
            sb.setSpan(android.text.style.ForegroundColorSpan(Color.argb(153, 255, 255, 255)), t1, sb.length, 0)
            barNow.text = sb
            val span = (now.end - now.start).coerceAtLeast(1)
            barProgress.progress = (((System.currentTimeMillis() - now.start) * 1000) / span).toInt().coerceIn(0, 1000)
            barProgress.visibility = View.VISIBLE
        } else {
            barNow.text = if (e.live) "Sin guía para este canal" else ""
            barProgress.visibility = View.GONE
        }
        val next = g?.next
        barNext.text = if (next != null) "A continuación: " + clock.format(Date(next.start)) + " " + next.title else ""
        barNext.visibility = if (next != null) View.VISIBLE else View.GONE
        val st = stats[index]
        barStat.text = st ?: ""
        barStat.visibility = if (st.isNullOrEmpty()) View.GONE else View.VISIBLE
    }

    private fun showBar(ms: Long = 5_000) {
        if (!cur().live) return
        fillBar()
        bar.visibility = View.VISIBLE
        bar.bringToFront()
        ui.removeCallbacks(hideBar)
        ui.postDelayed(hideBar, ms)
        askEpg(index)
    }

    // ---------------- Guía de canales ----------------
    private inner class GuideAdapter : BaseAdapter() {
        override fun getCount() = items.size
        override fun getItem(position: Int) = items[position]
        override fun getItemId(position: Int) = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val row = (convertView as? LinearLayout) ?: LinearLayout(this@TitanPlayerActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dpi(14), dpi(10), dpi(14), dpi(10))
                addView(text(16f, Color.parseColor("#9FB4CC"), true).apply { minWidth = dpi(52) })
                addView(LinearLayout(this@TitanPlayerActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(text(18f, Color.WHITE, true))
                    addView(text(14f, Color.parseColor("#9FB4CC")))
                }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(text(14f, Color.parseColor("#66F0D2"), true).apply { text = "▶" })
            }
            val e = items[position]
            val num = row.getChildAt(0) as TextView
            val col = row.getChildAt(1) as LinearLayout
            val name = col.getChildAt(0) as TextView
            val sub = col.getChildAt(1) as TextView
            val playing = row.getChildAt(2) as TextView
            num.text = (position + 1).toString()
            name.text = e.title
            val now = epg[position]?.now
            sub.text = now?.title ?: (e.group ?: "")
            sub.visibility = if (sub.text.isNullOrEmpty()) View.GONE else View.VISIBLE
            if (position == index) {
                playing.text = "▶"
                playing.setTextColor(Color.parseColor("#66F0D2"))
                playing.visibility = View.VISIBLE
            } else {
                val ms = measured(e.url)
                if (ms > 0) {
                    playing.text = String.format(Locale.US, "%.1f s", ms / 1000.0)
                    playing.setTextColor(if (ms < 2_500) Color.parseColor("#66F0D2") else if (ms < 5_000) Color.parseColor("#F5C542") else Color.parseColor("#FF6B6B"))
                    playing.visibility = View.VISIBLE
                } else playing.visibility = View.INVISIBLE
            }
            name.setTextColor(if (position == index) Color.parseColor("#66F0D2") else Color.WHITE)
            return row
        }
    }

    private fun buildGuide(root: FrameLayout) {
        guide = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Color.argb(245, 5, 9, 15), Color.argb(225, 8, 14, 24)))
            setPadding(dpi(16), dpi(24), dpi(16), dpi(16))
        }
        val head = text(20f, Color.WHITE, true).apply { text = "Canales"; setPadding(dpi(14), 0, 0, dpi(10)) }
        guide.addView(head)
        guideList = ListView(this).apply {
            adapter = this@TitanPlayerActivity.adapter
            divider = null
            selector = rounded(Color.argb(90, 70, 185, 245), 12f)
            isVerticalScrollBarEnabled = false
            itemsCanFocus = false
            isFocusable = true
            onItemClickListener = AdapterView.OnItemClickListener { _, _, pos, _ -> pick(pos) }
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(p: AdapterView<*>?, v: View?, pos: Int, id: Long) {
                    guideInfoFor(pos)
                    poke()
                }
                override fun onNothingSelected(p: AdapterView<*>?) {}
            }
        }
        guide.addView(guideList, LinearLayout.LayoutParams(-1, 0, 1f))
        guideInfo = text(14f, Color.parseColor("#C9D6E8")).apply { maxLines = 3; setPadding(dpi(14), dpi(10), dpi(8), 0) }
        guide.addView(guideInfo)
        root.addView(guide, FrameLayout.LayoutParams((resources.displayMetrics.widthPixels * 0.38f).toInt(), -1, Gravity.START))
        guide.visibility = View.GONE
    }

    private fun guideInfoFor(pos: Int) {
        val g = epg[pos]
        val now = g?.now
        guideInfo.text = when {
            now != null -> "AHORA " + fmt(now) + "  " + now.title + (g?.next?.let { "\nDESPUÉS " + clock.format(Date(it.start)) + "  " + it.title } ?: "")
            else -> items[pos].group ?: ""
        }
        askEpg(pos)
    }

    private fun poke() {
        ui.removeCallbacks(hideGuide)
        ui.postDelayed(hideGuide, 12_000)
    }

    private fun openGuide() {
        if (!cur().live || items.size < 2) { showBar(); return }
        bar.visibility = View.GONE
        guide.visibility = View.VISIBLE
        adapter.notifyDataSetChanged()
        guideList.requestFocus()
        guideList.setSelection(index)
        guideInfoFor(index)
        poke()
    }

    private fun closeGuide() {
        ui.removeCallbacks(hideGuide)
        guide.visibility = View.GONE
        view.requestFocus()
    }

    private fun pick(pos: Int) {
        if (pos == index) { closeGuide(); showBar(); return }
        lastZap = System.currentTimeMillis()
        if (cur().live && takePreload(pos)) { adapter.notifyDataSetChanged(); poke(); return }
        index = pos
        adapter.notifyDataSetChanged()
        status.visibility = View.GONE
        player?.stop()
        ui.removeCallbacks(zap)
        load(0L)
        poke()
    }

    // ---------------- Guía (EPG) desde la app web ----------------
    private fun parseProg(o: JSONObject?): Prog? {
        if (o == null) return null
        val t = o.optString("t")
        if (t.isEmpty()) return null
        return Prog(t, o.optLong("s"), o.optLong("e"))
    }
    private fun parseEpg(o: JSONObject) = Epg(parseProg(o.optJSONObject("now")), parseProg(o.optJSONObject("next")))

    private fun askEpg(i: Int) {
        val n = epg[i]?.now
        val stale = n != null && n.end < System.currentTimeMillis()
        if (!stale && !epgAsked.add(i)) return
        web?.get()?.let { w -> w.post { w.evaluateJavascript("window.__titanEpg && window.__titanEpg($i)", null) } }
    }

    fun onEpg(i: Int, json: String) {
        ui.post {
            try { epg[i] = parseEpg(JSONObject(json)) } catch (_: Exception) { return@post }
            if (i == index && bar.visibility == View.VISIBLE) fillBar()
            if (guide.visibility == View.VISIBLE) {
                adapter.notifyDataSetChanged()
                if (guideList.selectedItemPosition == i) guideInfoFor(i)
            }
        }
    }

    // ---------------- Reproducción ----------------
    private fun cur() = items[index]

    private fun buildPlayer(preload: Boolean = false): ExoPlayer {
        val p = newPlayer(applicationContext, preload)
        if (preload) smallBuffer.add(p)
        return attach(p)
    }

    private fun attach(p: ExoPlayer): ExoPlayer {
        val l = object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (p !== player) {
                    if (state == Player.STATE_READY) pre.values.firstOrNull { it.p === p }?.ready = true
                    return
                }
                if (state == Player.STATE_READY) onReady()
                if (state == Player.STATE_ENDED && items.isNotEmpty() && !cur().live) next(1)
            }
            override fun onPlayerError(error: PlaybackException) {
                if (p !== player) { onPreloadError(p, error); return }
                onError(error)
            }
            override fun onTracksChanged(tracks: Tracks) {
                if (p !== player || !::vodTop.isInitialized) return
                if (vodTop.visibility == View.VISIBLE) fillVodTop()
            }
        }
        p.addListener(l)
        listeners[p] = l
        return p
    }

    private fun dispose(p: ExoPlayer) {
        listeners.remove(p)
        smallBuffer.remove(p)
        p.release()
    }

    // Directo: un error de red no se reintenta 3–6 veces en silencio (eso era lo que dejaba
    // un canal 10, 20, 40 s "cargando"); se pasa enseguida al siguiente enlace.
    private val fastFail = object : DefaultLoadErrorHandlingPolicy(1) {
        override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
            if (info.exception is HttpDataSource.InvalidResponseCodeException) return C.TIME_UNSET
            if (info.exception is FileNotFoundException) return C.TIME_UNSET
            return if (info.errorCount > 1) C.TIME_UNSET else 300L
        }
    }

    private fun source(url: String, e: Entry, uaOverride: String? = null): MediaSource {
        val headers = HashMap<String, String>()
        e.ref?.let { headers["Referer"] = it }
        // Cliente compartido (TitanNet): reutiliza conexiones ya abiertas con el servidor.
        val http = OkHttpDataSource.Factory(if (e.live) TitanNet.live else TitanNet.vod)
            .setUserAgent(uaOverride ?: e.ua ?: TitanNet.DEFAULT_UA)
            .setDefaultRequestProperties(headers)
        val path = url.substringBefore('?').lowercase()
        return if (path.endsWith(".m3u8") || path.contains(".m3u8")) {
            val f = HlsMediaSource.Factory(http).setAllowChunklessPreparation(true)
            if (e.live) f.setLoadErrorHandlingPolicy(fastFail)
            f.createMediaSource(MediaItem.Builder().setUri(url).setMimeType(MimeTypes.APPLICATION_M3U8).build())
        } else {
            val ex = DefaultExtractorsFactory().setTsExtractorFlags(
                DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
            )
            val f = ProgressiveMediaSource.Factory(http, ex)
            if (e.live) f.setLoadErrorHandlingPolicy(fastFail)
            // Con el tipo ya indicado no se pierde tiempo adivinando el formato del flujo.
            val mi = if (path.endsWith(".ts")) MediaItem.Builder().setUri(url).setMimeType(MimeTypes.VIDEO_MP2T).build() else MediaItem.fromUri(url)
            f.createMediaSource(mi)
        }
    }

    private fun host(url: String): String = try { URI(url).host ?: "" } catch (_: Exception) { "" }
    private fun fmtOf(url: String): String {
        val p = url.substringBefore('?').lowercase()
        return if (p.contains(".m3u8")) "HLS" else if (p.endsWith(".ts")) "TS" else "directo"
    }
    private fun measured(url: String): Long = if (::prefs.isInitialized) prefs.getLong("t:$url", 0L) else 0L

    // Enlaces del canal: el que ganó la última vez primero; después el formato que mejor
    // funciona en ese servidor (.ts o .m3u8); y al final el mismo canal en otra calidad o
    // categoría (p. ej. "ESPN HD" ↔ "ESPN FHD" ↔ "ESPN SD").
    private fun candidatesFor(e: Entry): List<Cand> {
        if (!e.live) return vodCandidatesFor(e)
        val out = LinkedHashMap<String, Cand>()
        fun variants(url: String): List<String> {
            val path = url.substringBefore('?')
            val xt = Regex("/live/[^/]+/[^/]+/\\d+\\.(m3u8|ts)$", RegexOption.IGNORE_CASE)
            if (!xt.containsMatchIn(path)) return listOf(url)
            val ts = url.replace(Regex("\\.m3u8(\\?|$)", RegexOption.IGNORE_CASE), ".ts$1")
            val hls = url.replace(Regex("\\.ts(\\?|$)", RegexOption.IGNORE_CASE), ".m3u8$1")
            return if (prefs.getString("f:" + host(url), "TS") == "HLS") listOf(hls, ts) else listOf(ts, hls)
        }
        prefs.getString("b:" + e.url, null)?.let { best ->
            out[best] = Cand(best, if (e.alts.any { best.startsWith(it.url.substringBeforeLast('.')) }) "enlace alterno" else fmtOf(best))
        }
        for (v in variants(e.url)) if (!out.containsKey(v)) out[v] = Cand(v, fmtOf(v))
        for (a in e.alts.take(3)) {
            val v = variants(a.url).first()
            if (!out.containsKey(v)) out[v] = Cand(v, "alterno: " + a.title)
        }
        return out.values.take(6)
    }

    // Películas y series: antes había un solo enlace, así que un rechazo del servidor
    // (ERROR_CODE_IO_BAD_HTTP_STATUS) terminaba en error. Ahora se prueba también:
    //  • el mismo enlace con la identificación de IPTV Smarters (algunos paneles Xtream
    //    rechazan a VLC con 403 en películas),
    //  • en Xtream, la otra extensión (.mp4 ↔ .mkv), por si container_extension viene mal (404).
    private fun vodCandidatesFor(e: Entry): List<Cand> {
        val out = LinkedHashMap<String, Cand>()
        fun add(c: Cand) { val k = c.url + "|" + (c.ua ?: ""); if (!out.containsKey(k)) out[k] = c }
        prefs.getString("vua:" + host(e.url), null)?.let { add(Cand(e.url, "directo", it)) }
        add(Cand(e.url, fmtOf(e.url)))
        add(Cand(e.url, "otra identificación", ALT_UA))
        val path = e.url.substringBefore('?')
        val xt = Regex("/(movie|series)/[^/]+/[^/]+/[^/]+\\.([A-Za-z0-9]{2,4})$", RegexOption.IGNORE_CASE).find(path)
        if (xt != null) {
            val ext = xt.groupValues[2].lowercase()
            for (alt in listOf("mp4", "mkv", "avi").filter { it != ext }.take(2)) {
                val u = path.substring(0, path.length - ext.length) + alt + e.url.removePrefix(path)
                add(Cand(u, "." + alt))
            }
        }
        return out.values.take(5)
    }

    // Tiempo que se le da a un enlace antes de pasar al siguiente. Si el canal ya se midió
    // y suele tardar más, se le da ese margen para no abandonarlo justo antes de que entre.
    private fun stallLimit(): Long {
        val prev = measured(cur().url)
        return maxOf(7_000L, minOf(12_000L, (prev * 3) / 2))
    }

    private fun warmDns() {
        val hosts = items.map { host(it.url) }.filter { it.isNotEmpty() }.distinct().take(4)
        Thread { for (h in hosts) try { InetAddress.getAllByName(h) } catch (_: Exception) { } }.start()
        // Conexión ya abierta con el servidor del canal elegido y de sus vecinos.
        for (k in listOf(index, index + 1, index - 1)) items.getOrNull(k)?.let { TitanNet.prewarm(it.url, it.ua) }
    }

    private fun load(positionMs0: Long) {
        val e = cur()
        // 2.0.25: películas y capítulos siguen donde se dejaron. Si la app no mandó la posición
        // (o es menor), se usa la que el propio reproductor fue guardando cada pocos segundos.
        val positionMs = if (e.live) 0L else maxOf(positionMs0, savedResume(e))
        vodResume = positionMs
        releasePre(index)
        lastZap = System.currentTimeMillis()
        candidates = candidatesFor(e)
        attempt = 0
        retried = false
        limitWaited = false
        lastReason = ""
        loadStart = System.currentTimeMillis()
        // La barra se queda visible mientras el canal carga (antes se ocultaba a los 5 s,
        // a veces antes de que saliera la imagen) y vuelve a mostrarse 6 s con el video ya en marcha.
        if (e.live) showBar(60_000) else bar.visibility = View.GONE
        if (::vodTop.isInitialized && vodTop.visibility == View.VISIBLE) fillVodTop()
        prepare(positionMs)
    }

    private fun prepare(positionMs: Long) {
        val e = cur()
        val p = player ?: buildPlayer().also { player = it; view.player = it }
        if (::btnPause.isInitialized) btnPause.setImageDrawable(TitanIcon("pause", Color.parseColor("#003258")))
        ready = false
        attemptStart = System.currentTimeMillis()
        view.useController = !e.live
        p.volume = 1f
        fromPreload = false
        applyTrackPrefs(p, e)
        p.setMediaSource(source(candidates[attempt].url, e, candidates[attempt].ua))
        // Al cambiar de enlace o reintentar, la película no vuelve al principio.
        val at = if (e.live) 0L else if (positionMs > 0) positionMs else vodResume
        if (at > 0 && !e.live) { vodResume = at; p.seekTo(at) }
        p.playWhenReady = true
        p.prepare()
        if (!e.live) view.showController()
        ui.removeCallbacks(watchdog)
        ui.postDelayed(watchdog, 500)
    }

    private fun onReady() {
        status.visibility = View.GONE
        retried = false
        if (ready) return
        ready = true
        ui.removeCallbacks(watchdog)
        val e = cur()
        limitWaited = false
        if (e.live && guide.visibility != View.VISIBLE) showBar(6_000)
        if (!e.live) {
            val c = candidates.getOrNull(attempt)
            if (c != null) {
                val ed = prefs.edit()
                if (c.ua != null) ed.putString("vua:" + host(e.url), c.ua) else if (attempt == 0) ed.remove("vua:" + host(e.url))
                ed.apply()
            }
            return
        }
        // Con el canal ya en pantalla se precargan el anterior y el siguiente.
        ui.removeCallbacks(preTick)
        ui.postDelayed(preTick, 700)
        val ms = System.currentTimeMillis() - loadStart
        val c = candidates.getOrNull(attempt) ?: return
        // Se guarda el enlace ganador y el tiempo: la próxima vez se entra directo por ahí.
        prefs.edit()
            .putString("b:" + e.url, c.url)
            .putLong("t:" + e.url, if (fromPreload) maxOf(ms, measured(e.url)) else ms)
            .putString("f:" + host(c.url), fmtOf(c.url))
            .apply()
        val extra = if (fromPreload) "  · precargado" else if (attempt > 0) "  (enlace ${attempt + 1})" else ""
        stats[index] = "⚡ Arrancó en " + String.format(Locale.US, "%.1f s", ms / 1000.0) + " · " + c.label + extra
        if (bar.visibility == View.VISIBLE) fillBar()
    }

    private fun reasonFor(err: PlaybackException): String {
        var c: Throwable? = err.cause
        var depth = 0
        while (c != null && depth < 6) {
            when (c) {
                is HttpDataSource.InvalidResponseCodeException -> return when (val code = c.responseCode) {
                    401, 403 -> "El servidor rechazó el canal (HTTP $code): cuenta vencida, sin permiso o con demasiadas conexiones abiertas"
                    404, 410 -> "El canal no existe en el servidor (HTTP $code)"
                    429, 458, 509 -> "El servidor limita las conexiones (HTTP $code); cierra Titan en otros equipos"
                    in 500..599 -> "El servidor falló (HTTP $code)"
                    else -> "El servidor respondió HTTP $code"
                }
                is UnknownHostException -> return "No se encontró el servidor: revisa el internet del equipo"
                is SocketTimeoutException -> return "El servidor no respondió a tiempo"
            }
            c = c.cause; depth++
        }
        return when (err.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "El servidor no respondió a tiempo"
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED -> "No hay conexión con el servidor"
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> "El servidor rechazó el canal"
            PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED -> "El equipo bloqueó la conexión HTTP"
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
            PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED,
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED -> "El canal respondió pero no envía video válido"
            PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
            PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
            PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES -> "Este equipo no puede decodificar el formato del canal"
            else -> "Error " + err.errorCodeName
        }
    }

    private fun onError(err: PlaybackException) {
        val p = player ?: return
        if (!cur().live && ready && p.currentPosition > 0) vodResume = p.currentPosition
        if (err.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
            p.seekToDefaultPosition(); p.prepare(); return
        }
        ui.removeCallbacks(watchdog)
        // Si el servidor rechaza el canal mientras hay precargas, probablemente la cuenta sólo
        // admite una conexión: se sueltan, no se vuelve a precargar en ese servidor y se reintenta.
        if (pre.isNotEmpty() && (isLimitError(err) || isDecoderError(err))) {
            clearPreloads()
            if (isDecoderError(err)) prefs.edit().putBoolean("nopre", true).apply()
            else prefs.edit().putBoolean("nopre:" + host(cur().url), true).apply()
            ui.postDelayed({ if (!isFinishing) prepare(0L) }, 400)
            return
        }
        lastReason = reasonFor(err)
        // Rechazo por conexiones (401/403/429/458/509) justo al abrir: la cuenta todavía
        // cuenta la conexión del canal o película anterior. Se suelta todo, se espera 2,5 s
        // y se reintenta el mismo enlace una sola vez antes de pasar al siguiente.
        if (!limitWaited && !ready && isLimitError(err)) {
            limitWaited = true
            clearPreloads()
            p.stop()
            status.text = "El servidor está ocupado, reintentando…"
            status.visibility = View.VISIBLE
            ui.postDelayed({ if (!isFinishing) prepare(if (cur().live) 0L else p.currentPosition) }, 2_500)
            return
        }
        // Si se cae a mitad de verlo, el cronómetro empieza de nuevo para no medir de más.
        if (ready) loadStart = System.currentTimeMillis()
        if (attempt + 1 < candidates.size) { attempt++; prepare(0L); return }
        val e = cur()
        // Se cayó cuando ya se estaba viendo: reconectar una vez sin molestar.
        if (!retried && (ready || !e.live)) {
            retried = true
            status.text = "Reconectando…"
            status.visibility = View.VISIBLE
            val pos = if (e.live) 0L else p.currentPosition
            ui.postDelayed({ if (!isFinishing) { attempt = 0; loadStart = System.currentTimeMillis(); prepare(pos) } }, 800)
            return
        }
        // Un enlace que falló deja de ser el preferido.
        prefs.edit().remove("b:" + e.url).apply()
        val tried = if (candidates.size > 1) "\nSe probaron ${candidates.size} enlaces del canal." else ""
        status.text = (if (e.live) "No se pudo reproducir este canal.\n" else "No se pudo reproducir este contenido.\n") + lastReason + tried + "\n↑/↓ cambia de canal · OK abre la guía · Atrás vuelve"
        status.visibility = View.VISIBLE
    }

    private fun httpCode(err: PlaybackException): Int {
        var c: Throwable? = err.cause
        var d = 0
        while (c != null && d < 6) {
            if (c is HttpDataSource.InvalidResponseCodeException) return c.responseCode
            c = c.cause; d++
        }
        return 0
    }
    private fun isLimitError(err: PlaybackException) = httpCode(err) in setOf(401, 403, 429, 458, 509)
    private fun isDecoderError(err: PlaybackException) = err.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
        err.errorCode == PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED

    private fun preloadAllowed(): Boolean = items.size > 1 && cur().live &&
        !prefs.getBoolean("nopre", false) && !prefs.getBoolean("nopre:" + host(cur().url), false)

    private fun releasePre(i: Int) {
        pre.remove(i)?.p?.let { dispose(it) }
    }

    private fun clearPreloads() {
        ui.removeCallbacks(preTick)
        for (k in pre.keys.toList()) releasePre(k)
    }

    private fun preloadNeighbors() {
        if (isFinishing || !ready || !preloadAllowed()) { if (!preloadAllowed()) clearPreloads(); return }
        val n = items.size
        val want = linkedSetOf((index + lastStep + n) % n, (index - lastStep + n) % n).filter { it != index && items[it].live }
        for (k in pre.keys.toList()) if (k !in want) releasePre(k)
        val now = System.currentTimeMillis()
        for (i in want) {
            val old = pre[i]
            if (old != null && now - old.born < PRE_AGE) continue
            releasePre(i)
            val e = items[i]
            val c = candidatesFor(e).first()
            val p = buildPlayer(preload = true)
            p.volume = 0f
            pre[i] = Pre(i, p, c.url, c.label, now)
            p.setMediaSource(source(c.url, e))
            p.playWhenReady = false
            p.prepare()
        }
    }

    private fun onPreloadError(p: ExoPlayer, err: PlaybackException) {
        val pr = pre.values.firstOrNull { it.p === p } ?: run { dispose(p); return }
        releasePre(pr.idx)
        if (isLimitError(err)) {
            // La cuenta no admite más conexiones: no precargar en este servidor.
            prefs.edit().putBoolean("nopre:" + host(pr.url), true).apply()
            clearPreloads()
        }
    }

    // Cambia al canal precargado: sólo se mueve la imagen y el sonido al otro reproductor.
    private fun takePreload(target: Int): Boolean {
        val pr = pre[target] ?: return false
        if (System.currentTimeMillis() - pr.born > PRE_AGE + 10_000) { releasePre(target); return false }
        pre.remove(target)
        ui.removeCallbacks(zap)
        ui.removeCallbacks(watchdog)
        val old = player
        val oldIdx = index
        val oldCand = candidates.getOrNull(attempt)
        // El canal que dejas queda precargado (en pausa) para volver a él al momento.
        if (old != null) {
            if (ready && oldCand != null && cur().live && preloadAllowed()) {
                old.playWhenReady = false
                old.volume = 0f
                releasePre(oldIdx)
                pre[oldIdx] = Pre(oldIdx, old, oldCand.url, oldCand.label, System.currentTimeMillis()).also { it.ready = true }
            } else dispose(old)
        }
        index = target
        val e = cur()
        candidates = candidatesFor(e)
        val at = candidates.indexOfFirst { it.url == pr.url }
        if (at < 0) candidates = listOf(Cand(pr.url, pr.label)) + candidates
        attempt = maxOf(0, at)
        retried = false
        limitWaited = false
        lastReason = ""
        ready = false
        fromPreload = true
        loadStart = System.currentTimeMillis()
        attemptStart = loadStart
        player = pr.p
        view.player = pr.p
        view.useController = false
        pr.p.volume = 1f
        pr.p.playWhenReady = true
        status.visibility = View.GONE
        adapter.notifyDataSetChanged()
        showBar()
        if (pr.p.playbackState == Player.STATE_READY) onReady()
        else { ui.postDelayed(watchdog, 500); if (pr.p.playbackState == Player.STATE_IDLE) pr.p.prepare() }
        return true
    }

    private fun next(step: Int) {
        if (items.size < 2) return
        lastStep = if (step < 0) -1 else 1
        lastZap = System.currentTimeMillis()
        val target = (index + step + items.size) % items.size
        if (cur().live && takePreload(target)) return
        player?.let { p -> if (ready && !cur().live) storeResume(cur(), p.currentPosition, if (p.duration != C.TIME_UNSET) p.duration else 0L) }
        index = target
        status.visibility = View.GONE
        // Se suelta ya la conexión del canal anterior: muchos servidores sólo permiten una.
        ui.removeCallbacks(watchdog)
        player?.stop()
        showBar()
        // Al pulsar varias veces seguidas sólo se carga el último canal elegido.
        // Como Magis: el canal se abre en cuanto pulsas. Sólo si pulsas varias veces muy seguidas
        // se espera un momento para no abrir cada canal por el que pasas.
        val now = SystemClock.uptimeMillis()
        val rapid = now - lastPress < 400
        lastPress = now
        ui.removeCallbacks(zap)
        if (rapid) ui.postDelayed(zap, 300) else load(0L)
    }

    // ---------------- Globo con el minuto sobre la barra (2.0.24) ----------------
    // Al mover la barra de películas y series (con el dedo, el ratón o las flechas del mando)
    // sale encima un globo con el tiempo exacto del punto al que se va a saltar.
    private var timeBar: DefaultTimeBar? = null
    private lateinit var seekBubble: TextView
    private val hideBubble = Runnable { if (::seekBubble.isInitialized) seekBubble.visibility = View.GONE }

    private fun seekStep(repeat: Int): Long = when {
        repeat < 6 -> 10_000L
        repeat < 20 -> 30_000L
        else -> 60_000L
    }

    private fun fmtClock(ms: Long): String {
        val t = maxOf(0L, ms) / 1000
        val h = t / 3600; val m = (t % 3600) / 60; val sec = t % 60
        return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, sec) else String.format(Locale.US, "%d:%02d", m, sec)
    }

    private fun buildSeekBubble(root: FrameLayout) {
        seekBubble = text(17f, Color.WHITE, true).apply {
            background = rounded(Color.argb(225, 0, 0, 0), 10f)
            setPadding(dpi(12), dpi(6), dpi(12), dpi(6))
            visibility = View.GONE
            elevation = dp(12f)
        }
        root.addView(seekBubble, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START))
        val bar = view.findViewById<DefaultTimeBar>(androidx.media3.ui.R.id.exo_progress) ?: return
        timeBar = bar
        bar.setKeyTimeIncrement(10_000L)
        bar.addListener(object : TimeBar.OnScrubListener {
            override fun onScrubStart(timeBar: TimeBar, position: Long) = showSeekBubble(position, 0)
            override fun onScrubMove(timeBar: TimeBar, position: Long) = showSeekBubble(position, 0)
            override fun onScrubStop(timeBar: TimeBar, position: Long, canceled: Boolean) = showSeekBubble(position, 1_200)
        })
        // Con ratón (tablets, Chromebook, ratón por Bluetooth): el globo sigue al cursor.
        bar.setOnHoverListener { v, ev ->
            when (ev.actionMasked) {
                android.view.MotionEvent.ACTION_HOVER_ENTER, android.view.MotionEvent.ACTION_HOVER_MOVE -> {
                    val d = player?.duration ?: 0L
                    if (d > 0 && v.width > 0) {
                        val pad = dp(26f) // margen táctil de DefaultTimeBar a cada lado
                        val f = ((ev.x - pad) / (v.width - 2 * pad)).coerceIn(0f, 1f)
                        showSeekBubble((d * f).toLong(), 0, f)
                    }
                }
                android.view.MotionEvent.ACTION_HOVER_EXIT -> ui.postDelayed(hideBubble, 150)
            }
            false
        }
    }

    private fun showSeekBubble(position: Long, hideAfter: Long, fraction: Float? = null) {
        if (!::seekBubble.isInitialized || items.isEmpty() || cur().live) return
        val d = player?.duration ?: 0L
        if (d <= 0) return
        seekBubble.text = fmtClock(position) + "  /  " + fmtClock(d)
        ui.removeCallbacks(hideBubble)
        seekBubble.visibility = View.VISIBLE
        seekBubble.bringToFront()
        val bar = timeBar
        val f = fraction ?: (position.toFloat() / d).coerceIn(0f, 1f)
        seekBubble.post {
            val rootView = seekBubble.parent as? View ?: return@post
            val rl = IntArray(2); rootView.getLocationInWindow(rl)
            val bw = seekBubble.width
            var x: Float; var y: Float
            if (bar != null && bar.isShown && bar.width > 0) {
                val bl = IntArray(2); bar.getLocationInWindow(bl)
                val pad = dp(26f)
                x = bl[0] - rl[0] + pad + (bar.width - 2 * pad) * f - bw / 2f
                y = bl[1] - rl[1] - seekBubble.height - dp(6f)
            } else {
                x = rootView.width * f - bw / 2f
                y = rootView.height - dp(120f) - seekBubble.height
            }
            seekBubble.x = x.coerceIn(dp(8f), maxOf(dp(8f), rootView.width - bw - dp(8f)))
            seekBubble.y = maxOf(0f, y)
        }
        if (hideAfter > 0) ui.postDelayed(hideBubble, hideAfter)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val e = cur()
        val down = event.action == KeyEvent.ACTION_DOWN
        val first = down && event.repeatCount == 0
        val code = event.keyCode

        // Guía abierta: la lista maneja ↑/↓/OK; Atrás y → la cierran.
        if (guide.visibility == View.VISIBLE) {
            when (code) {
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_MENU -> {
                    if (first) closeGuide(); return true
                }
                KeyEvent.KEYCODE_CHANNEL_UP -> { if (down) guideList.setSelection(maxOf(0, guideList.selectedItemPosition - 1)); poke(); return true }
                KeyEvent.KEYCODE_CHANNEL_DOWN -> { if (down) guideList.setSelection(minOf(items.size - 1, guideList.selectedItemPosition + 1)); poke(); return true }
            }
            if (!guideList.hasFocus()) guideList.requestFocus()
            poke()
            return super.dispatchKeyEvent(event)
        }

        when (code) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                if (first) {
                    if (!e.live && view.isControllerFullyVisible) view.hideController() else finish()
                }
                return true
            }
            KeyEvent.KEYCODE_CHANNEL_UP -> { if (down) { if (e.live) next(-1) else epStep(-1) }; return true }
            KeyEvent.KEYCODE_CHANNEL_DOWN -> { if (down) { if (e.live) next(1) else epStep(1) }; return true }
            // 2.0.27: teclas ⏮ / ⏭ del mando: capítulo anterior / siguiente.
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> { if (first) { if (e.live) next(-1) else epStep(-1) }; return true }
            KeyEvent.KEYCODE_MEDIA_NEXT -> { if (first) { if (e.live) next(1) else epStep(1) }; return true }
            KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_MENU -> { if (first) { if (e.live) openGuide() else openInfo() }; return true }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (first) togglePause()
                return true
            }
        }
        if (e.live) {
            when (code) {
                KeyEvent.KEYCODE_DPAD_UP -> { if (down) next(-1); return true }
                KeyEvent.KEYCODE_DPAD_DOWN -> { if (down) next(1); return true }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT -> { if (first) openGuide(); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_INFO -> { if (first) showBar(8_000); return true }
            }
        } else if (code == KeyEvent.KEYCODE_INFO) {
            if (first) openInfo()
            return true
        } else if (code == KeyEvent.KEYCODE_CAPTIONS || code == KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK) {
            if (first) openTracks()
            return true
        } else if (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT) {
            // Barra de progreso enfocada con el mando: el salto crece si se deja pulsado
            // (10 s → 30 s → 1 min) y el globo de arriba dice el minuto al que se va.
            timeBar?.let { if (it.hasFocus() && down) it.setKeyTimeIncrement(seekStep(event.repeatCount)) }
        }
        if (!e.live && !view.isControllerFullyVisible && code != KeyEvent.KEYCODE_INFO) {
            val p = player
            when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { if (down && p != null) { val t = maxOf(0L, p.currentPosition - seekStep(event.repeatCount)); p.seekTo(t); view.showController(); showSeekBubble(t, 1_500) }; return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { if (down && p != null) { val d = p.duration; var t = p.currentPosition + seekStep(event.repeatCount); if (d > 0 && t > d - 1_000) t = d - 1_000; p.seekTo(t); view.showController(); showSeekBubble(t, 1_500) }; return true }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { if (first && p != null) { p.playWhenReady = !p.playWhenReady; view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_UP -> { if (first) view.showController(); return true }
                // ↓ con los controles ocultos abre «Audio y subtítulos».
                KeyEvent.KEYCODE_DPAD_DOWN -> { if (first) openTracks(); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    // ---------------- Seguir donde lo dejaste (2.0.25) ----------------
    private var vodResume = 0L
    private fun resumeKey(e: Entry) = "pos:" + e.url
    private fun savedResume(e: Entry): Long = if (e.live) 0L else prefs.getLong(resumeKey(e), 0L)
    private fun storeResume(e: Entry, pos: Long, dur: Long) {
        if (e.live) return
        val done = dur > 0 && pos >= dur - maxOf(60_000L, dur / 20) // terminada: la próxima vez empieza de cero
        val ed = prefs.edit()
        if (done) ed.remove(resumeKey(e)) else if (pos > 5_000) ed.putLong(resumeKey(e), pos)
        ed.apply()
    }
    private val saveResume = object : Runnable {
        override fun run() {
            if (isFinishing) return
            val p = player
            if (p != null && ready && items.isNotEmpty() && !cur().live) {
                val pos = p.currentPosition
                if (pos > 0) vodResume = pos
                storeResume(cur(), pos, if (p.duration != C.TIME_UNSET) p.duration else 0L)
            }
            ui.postDelayed(this, 5_000)
        }
    }

    private fun report() {
        if (reported) return
        reported = true
        val p = player
        val live = items.isNotEmpty() && cur().live
        var pos = if (p != null && !live) p.currentPosition else 0L
        if (!live && !ready && pos < vodResume) pos = vodResume
        val dur = if (p != null && !live && p.duration != C.TIME_UNSET) p.duration else 0L
        if (!live && items.isNotEmpty()) storeResume(cur(), pos, dur)
        val info = if (infoRequested) 1 else 0
        val js = "window.__titanNativeClosed && window.__titanNativeClosed($index, $pos, $dur, $info)"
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
        tracksDialog?.dismiss()
        tracksDialog = null
        report()
        ui.removeCallbacksAndMessages(null)
        for (k in pre.keys.toList()) releasePre(k)
        player?.let { p ->
            listeners.remove(p)?.let { p.removeListener(it) }
            view.player = null
            // El reproductor queda creado para el próximo canal que abras.
            if (p in smallBuffer) dispose(p) else keepSpare(p)
        }
        player = null
        for (p in listeners.keys.toList()) dispose(p)
        if (instance?.get() === this) instance = null
        super.onDestroy()
    }
}
