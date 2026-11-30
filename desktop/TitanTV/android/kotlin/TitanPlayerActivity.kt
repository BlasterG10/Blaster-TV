package __PKG__

import android.app.Activity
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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// Reproductor nativo de Titan TV para Android / Fire TV (Media3 ExoPlayer).
// Arranca los canales como Magis: el directo Xtream se pide como flujo .ts continuo
// (sin esperar listas ni segmentos HLS) y el búfer inicial es corto.
// Directo: barra de información abajo (canal, programa actual/siguiente, progreso, hora)
// y guía de canales a la izquierda (OK o ←). Películas/series: barra de reproducción de Media3.
@OptIn(UnstableApi::class)
class TitanPlayerActivity : Activity() {
    companion object {
        @JvmStatic var pending: String? = null
        @JvmStatic var web: WeakReference<WebView>? = null
        @JvmStatic var instance: WeakReference<TitanPlayerActivity>? = null
    }

    private data class Entry(val title: String, val url: String, val ua: String?, val ref: String?, val live: Boolean, val group: String?)
    private class Prog(val title: String, val start: Long, val end: Long)
    private class Epg(val now: Prog?, val next: Prog?)

    private val items = ArrayList<Entry>()
    private val epg = HashMap<Int, Epg>()
    private val epgAsked = HashSet<Int>()
    private var index = 0
    private var startMs = 0L
    private var player: ExoPlayer? = null
    private lateinit var view: PlayerView
    private lateinit var bar: LinearLayout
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
    private var candidates: List<String> = emptyList()
    private var attempt = 0
    private var retried = false
    private var reported = false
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
                items.add(Entry(e.optString("t"), u, e.optString("ua").ifEmpty { null }, e.optString("ref").ifEmpty { null }, e.optBoolean("live"), e.optString("g").ifEmpty { null }))
                e.optJSONObject("epg")?.let { epg[items.size - 1] = parseEpg(it) }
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
        view.controllerShowTimeoutMs = 4_000
        root.addView(view, FrameLayout.LayoutParams(-1, -1))

        buildBar(root)
        buildGuide(root)

        status = text(18f, Color.WHITE).apply {
            maxLines = 4
            gravity = Gravity.CENTER
            background = rounded(Color.argb(200, 8, 14, 24), 16f)
            setPadding(dpi(24), dpi(16), dpi(24), dpi(16))
            visibility = View.GONE
        }
        root.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))

        setContentView(root)
        load(startMs)
        ui.post(tickBar)
    }

    // ---------------- Barra de información (directo) ----------------
    private fun buildBar(root: FrameLayout) {
        bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Color.argb(235, 5, 9, 15), Color.argb(170, 5, 9, 15), Color.argb(0, 5, 9, 15)))
            setPadding(dpi(40), dpi(40), dpi(40), dpi(26))
        }
        barNum = text(22f, Color.WHITE, true).apply {
            gravity = Gravity.CENTER
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Color.parseColor("#66F0D2"), Color.parseColor("#46B9F5"), Color.parseColor("#7566FF"))).apply { cornerRadius = dp(12f) }
            setPadding(dpi(14), dpi(8), dpi(14), dpi(8))
            minWidth = dpi(64)
        }
        bar.addView(barNum, LinearLayout.LayoutParams(-2, -2))

        val mid = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dpi(20), 0, dpi(20), 0) }
        barTitle = text(24f, Color.WHITE, true)
        barGroup = text(14f, Color.parseColor("#9FB4CC"))
        barNow = text(17f, Color.parseColor("#E6F0FF"))
        barProgress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 1000
            progressDrawable = android.graphics.drawable.LayerDrawable(arrayOf(
                rounded(Color.argb(70, 255, 255, 255), 3f),
                android.graphics.drawable.ClipDrawable(rounded(Color.parseColor("#46B9F5"), 3f), Gravity.START, android.graphics.drawable.ClipDrawable.HORIZONTAL),
            )).apply { setId(0, android.R.id.background); setId(1, android.R.id.progress) }
        }
        barNext = text(15f, Color.parseColor("#9FB4CC"))
        mid.addView(barTitle)
        mid.addView(barGroup)
        mid.addView(barNow, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dpi(8) })
        mid.addView(barProgress, LinearLayout.LayoutParams(-1, dpi(5)).apply { topMargin = dpi(6); bottomMargin = dpi(6) })
        mid.addView(barNext)
        bar.addView(mid, LinearLayout.LayoutParams(0, -2, 1f))

        barClock = text(26f, Color.WHITE, true)
        bar.addView(barClock, LinearLayout.LayoutParams(-2, -2))
        root.addView(bar, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        bar.visibility = View.GONE
    }

    private fun fmt(p: Prog) = clock.format(Date(p.start)) + " – " + clock.format(Date(p.end))

    private fun fillBar() {
        val e = cur()
        barNum.text = (index + 1).toString()
        barTitle.text = e.title
        barGroup.text = e.group ?: ""
        barGroup.visibility = if (e.group.isNullOrEmpty()) View.GONE else View.VISIBLE
        barClock.text = clock.format(Date())
        val g = epg[index]
        val now = g?.now
        if (now != null) {
            barNow.text = "AHORA  " + fmt(now) + "   " + now.title
            val span = (now.end - now.start).coerceAtLeast(1)
            barProgress.progress = (((System.currentTimeMillis() - now.start) * 1000) / span).toInt().coerceIn(0, 1000)
            barProgress.visibility = View.VISIBLE
        } else {
            barNow.text = if (e.live) "Sin guía para este canal" else ""
            barProgress.visibility = View.GONE
        }
        val next = g?.next
        barNext.text = if (next != null) "DESPUÉS  " + clock.format(Date(next.start)) + "   " + next.title else ""
        barNext.visibility = if (next != null) View.VISIBLE else View.GONE
    }

    private fun showBar(ms: Long = 5_000) {
        if (!cur().live) return
        fillBar()
        bar.visibility = View.VISIBLE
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
            playing.visibility = if (position == index) View.VISIBLE else View.INVISIBLE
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
        index = pos
        adapter.notifyDataSetChanged()
        status.visibility = View.GONE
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
        return if (path.contains(".m3u8")) {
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
        if (e.live) showBar() else bar.visibility = View.GONE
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
        if (!e.live) view.showController()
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
            val pos = if (cur().live) 0L else p.currentPosition
            ui.postDelayed({ if (!isFinishing) { attempt = 0; prepare(pos) } }, 1_500)
            return
        }
        status.text = "No se pudo reproducir este contenido.\n" + err.errorCodeName + "\n↑/↓ cambia de canal · OK abre la guía · Atrás vuelve"
        status.visibility = View.VISIBLE
    }

    private fun next(step: Int) {
        if (items.size < 2) return
        index = (index + step + items.size) % items.size
        status.visibility = View.GONE
        showBar()
        // Al pulsar varias veces seguidas sólo se carga el último canal elegido.
        ui.removeCallbacks(zap)
        ui.postDelayed(zap, 450)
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
            KeyEvent.KEYCODE_CHANNEL_UP -> { if (down) next(-1); return true }
            KeyEvent.KEYCODE_CHANNEL_DOWN -> { if (down) next(1); return true }
            KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_MENU -> { if (first) openGuide(); return true }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (first) player?.let { it.playWhenReady = !it.playWhenReady; if (!e.live) view.showController() }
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
        } else if (!view.isControllerFullyVisible) {
            val p = player
            when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { if (down && p != null) { p.seekTo(maxOf(0L, p.currentPosition - 10_000L)); view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { if (down && p != null) { p.seekTo(p.currentPosition + 10_000L); view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { if (first && p != null) { p.playWhenReady = !p.playWhenReady; view.showController() }; return true }
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> { if (first) view.showController(); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun report() {
        if (reported) return
        reported = true
        val p = player
        val live = items.isNotEmpty() && cur().live
        val pos = if (p != null && !live) p.currentPosition else 0L
        val dur = if (p != null && !live && p.duration != C.TIME_UNSET) p.duration else 0L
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
        if (instance?.get() === this) instance = null
        super.onDestroy()
    }
}
