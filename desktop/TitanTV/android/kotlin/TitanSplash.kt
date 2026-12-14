package __PKG__

// titan-splash (copiado por scripts/patch-android.cjs)
//
// Presentación animada del logo de Titan TV dibujada en NATIVO (Canvas de Android), no en el WebView.
// Antes la animación era un SVG que JavaScript cambiaba en cada fotograma: en el Fire TV competía con
// el arranque de la app (crear el WebView, montar React, cargar el catálogo) y con los filtros de
// desenfoque del SVG, y se quedaba congelada. Aquí va en la capa nativa, encima del WebView, así que
// se ve desde el primer fotograma y sigue fluida aunque la página esté cargando por detrás.
//
// Misma animación que la versión web (src/components/SplashIntro.tsx), en el mismo lienzo de 1920×1080.

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.SystemClock
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tan

@SuppressLint("ViewConstructor")
class TitanSplash(context: Context, private val onFinished: () -> Unit) : View(context) {
    companion object {
        const val DUR = 4.3f
        private const val FADE_MS = 350L
        // Si un fotograma tarda mucho (el sistema está ocupado), la animación no salta: avanza como
        // mucho este tiempo por fotograma, así se ve continua en vez de dar tirones.
        private const val MAX_STEP = 1f / 24f
        private const val FS = 170f
        private const val LOGO = 500f
        private const val SP = 0.04f
    }

    // ---- reloj ----
    private var t = 0f
    private var last = 0L
    private var running = false
    private var animDone = false
    private var appReady = false
    private var finishing = false
    private var gone = false

    // ---- curvas (iguales que en la versión web) ----
    private fun clamp(x: Float, a: Float = 0f, b: Float = 1f) = min(b, max(a, x))
    private fun seg(t: Float, a: Float, b: Float) = clamp((t - a) / (b - a))
    private fun eOut(x: Float) = 1f - (1f - x).pow(3)
    private fun eInOut(x: Float) = if (x < 0.5f) 4f * x * x * x else 1f - (-2f * x + 2f).pow(3) / 2f
    private fun eBack(x: Float): Float {
        val c1 = 1.9f
        return 1f + (c1 + 1f) * (x - 1f).pow(3) + c1 * (x - 1f).pow(2)
    }
    private fun eElastic(x: Float): Float =
        if (x == 0f) 0f else if (x == 1f) 1f
        else (2.0.pow(-10.0 * x) * sin(((x * 10 - 0.75) * (2 * PI)) / 3) + 1).toFloat()
    private fun lerp(a: Float, b: Float, x: Float) = a + (b - a) * x

    // ---- colores y pinturas (todo se crea una vez; en cada fotograma no se reserva memoria) ----
    private val cA = Color.parseColor("#66F0D2")
    private val cB = Color.parseColor("#46B9F5")
    private val cC = Color.parseColor("#7566FF")
    private val bg = Color.parseColor("#05090F")
    private val cTvStroke = Color.parseColor("#9FE9FF")
    private val cScr = Color.parseColor("#0D1725")
    private val cInner = Color.parseColor("#0A111C")

    private val face: Typeface = try {
        Typeface.createFromAsset(context.assets, "titan_display.ttf")
    } catch (_: Exception) {
        Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }

    private val auU = LinearGradient(74f, 70f, 438f, 442f, intArrayOf(cA, cB, cC), floatArrayOf(0f, .48f, 1f), Shader.TileMode.CLAMP)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND; shader = auU
    }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND; shader = auU
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val gradFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; shader = auU }
    private val halo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = RadialGradient(0f, 0f, 1f,
            intArrayOf(Color.argb(217, 0x16, 0x40, 0x6A), Color.argb(128, 0x0B, 0x1A, 0x2C), Color.argb(0, 5, 9, 15)),
            floatArrayOf(0f, .55f, 1f), Shader.TileMode.CLAMP)
    }
    private val haloOval = RectF(-900f / 1080f, 50f / 744f - 620f / 744f, 900f / 1080f, 50f / 744f + 620f / 744f)
    private val sweep = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 3f; strokeCap = Paint.Cap.ROUND }
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val letterFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = face; textSize = FS }
    private val letterStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = face; textSize = FS; style = Paint.Style.STROKE; strokeWidth = 1.5f
    }
    private val tag = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = face; textSize = 32f; color = Color.parseColor("#9FB4CC")
        if (android.os.Build.VERSION.SDK_INT >= 21) letterSpacing = 10f / 32f
    }
    private val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(0f, 0f, 200f, 0f, intArrayOf(Color.TRANSPARENT, Color.argb(191, 255, 255, 255), Color.TRANSPARENT),
            floatArrayOf(0f, .5f, 1f), Shader.TileMode.CLAMP)
    }
    private val silver = LinearGradient(0f, -FS * 0.72f, 0f, 0f,
        intArrayOf(Color.WHITE, Color.parseColor("#DDEBFF"), Color.parseColor("#8FB4E6")), floatArrayOf(0f, .55f, 1f), Shader.TileMode.CLAMP)
    private val tmpM = Matrix()

    // ---- figuras del logo (coordenadas del SVG original de 512×512) ----
    private val antPath = Path().apply { moveTo(171f, 93f); lineTo(256f, 50f); lineTo(341f, 93f) }
    private val scrRect = RectF(105f, 132f, 407f, 369f)
    private val scrPath = Path().apply { addRoundRect(scrRect, 52f, 52f, Path.Direction.CW) }
    private val innerRect = RectF(122f, 149f, 390f, 352f)
    private val innerClip = Path().apply { addRoundRect(innerRect, 38f, 38f, Path.Direction.CW) }
    private val playPath = Path().apply { moveTo(242f, 196f); lineTo(334f, 250f); lineTo(242f, 304f); close() }
    private val antM = PathMeasure(antPath, false)
    private val scrM = PathMeasure(scrPath, true)
    private val part = Path()

    // ---- palabra TITAN TV ----
    private class Letter(val ch: String, val x: Float, val tv: Boolean)
    private val letters = ArrayList<Letter?>()
    private val wordW: Float
    private val left: Float
    private val wordX: Float
    private val baseY = 540f + FS * 0.35f
    private val auT: LinearGradient

    // ---- partículas ----
    private val pA = FloatArray(50); private val pR = FloatArray(50); private val pS = FloatArray(50)
    private val pP = FloatArray(50); private val pC = IntArray(50)

    init {
        isFocusable = false
        isClickable = true
        setOnClickListener { skip() }
        var x = 0f
        "TITAN TV".forEachIndexed { i, ch ->
            if (ch == ' ') { x += FS * 0.28f; letters.add(null); return@forEachIndexed }
            val s = ch.toString()
            letters.add(Letter(s, x, i >= 6))
            x += letterFill.measureText(s) + FS * SP
        }
        wordW = x
        left = (1920f - (LOGO + 10f + wordW)) / 2f
        wordX = left + LOGO + 10f
        auT = LinearGradient(wordX, 0f, wordX + wordW, 0f, intArrayOf(cA, cB, cC), floatArrayOf(0f, .5f, 1f), Shader.TileMode.CLAMP)
        sweep.shader = auT
        var seed = 7L
        fun rnd(): Float { seed = (seed * 16807L) % 2147483647L; return seed / 2147483647f }
        for (i in 0 until 50) {
            pA[i] = rnd() * (2 * PI).toFloat(); pR[i] = 200f + rnd() * 700f
            pS[i] = 1f + rnd() * 3f; pP[i] = 0.3f + rnd()
            pC[i] = intArrayOf(cA, cB, cC)[i % 3]
        }
        letterFill.setShadowLayer(18f, 0f, 0f, Color.argb(140, 0x46, 0xB9, 0xF5))
    }

    /** Arranca el reloj (cuando el WebView ya está creado y el hilo principal queda libre). */
    fun start() {
        if (running || gone) return
        running = true
        last = 0L
        postInvalidateOnAnimation()
    }

    /** La página web ya pintó su primera pantalla. */
    fun markAppReady() {
        appReady = true
        if (animDone) finish()
    }

    /** Cualquier tecla del mando o toque salta la presentación. */
    fun skip() = finish()

    val isActive: Boolean get() = !gone

    private fun finish() {
        if (finishing) return
        finishing = true
        // Capa propia en la GPU solo para el fundido final: no vuelve a dibujar nada mientras se apaga.
        setLayerType(LAYER_TYPE_HARDWARE, null)
        animate().alpha(0f).setDuration(FADE_MS).withEndAction {
            gone = true
            (parent as? android.view.ViewGroup)?.removeView(this)
            onFinished()
        }.start()
    }

    override fun onDraw(canvas: Canvas) {
        if (running && !animDone) {
            val now = SystemClock.uptimeMillis()
            if (last != 0L) t += min((now - last) / 1000f, MAX_STEP)
            last = now
            if (t >= DUR) {
                t = DUR
                animDone = true
                if (appReady) finish()
                // Respaldo: si la página tarda, la presentación se quita igualmente.
                else postDelayed({ finish() }, 2_500)
            } else postInvalidateOnAnimation()
        }
        render(canvas, t)
    }

    private fun render(c: Canvas, t: Float) {
        c.drawColor(bg)
        val w = width.toFloat(); val h = height.toFloat()
        val s = max(w / 1920f, h / 1080f) // como preserveAspectRatio="xMidYMid slice"
        c.save()
        c.translate((w - 1920f * s) / 2f, (h - 1080f * s) / 2f)
        c.scale(s, s)

        // Halo de fondo
        halo.alpha = (255 * eOut(seg(t, 0f, 1.2f)) * (0.85f + 0.15f * sin(t * 2f))).toInt().coerceIn(0, 255)
        if (halo.alpha > 0) {
            c.save(); c.translate(960f, 470f); c.scale(1080f, 744f); c.drawOval(haloOval, halo); c.restore()
        }

        // Partículas
        val po = seg(t, 0.1f, 0.5f) * (1f - seg(t, 1.6f, 2.4f)) * 0.8f
        if (po > 0f) {
            val conv = eInOut(seg(t, 0.2f, 1.6f))
            for (i in 0 until 50) {
                val a = pA[i] + t * 0.25f * pP[i]
                val r = lerp(pR[i], 60f, conv) + (if (t > 1.6f) (t - 1.6f) * 120f * pP[i] else 0f)
                dot.color = pC[i]; dot.alpha = (255 * po).toInt()
                c.drawCircle(960f + cos(a) * r * 1.4f, 540f + sin(a) * r * 0.8f, pS[i], dot)
            }
        }

        // Línea de barrido
        val sw = seg(t, 0.05f, 0.8f)
        if (sw > 0f) {
            val o = 1f - seg(t, 0.55f, 1.0f)
            if (o > 0f) {
                sweep.alpha = (255 * o).toInt()
                c.drawLine(lerp(960f, -200f, eOut(sw)), 540f, lerp(960f, 2120f, eOut(sw)), 540f, sweep)
            }
        }

        // Logo
        val cx = lerp(960f, left + LOGO / 2f, eInOut(seg(t, 2.35f, 3.15f)))
        val sc = (LOGO / 512f) * lerp(0.55f, 1f, eBack(seg(t, 0.35f, 1.25f)))
        c.save()
        c.translate(cx, 540f); c.scale(sc, sc); c.translate(-256f, -245f)
        drawLogo(c, t)
        c.restore()

        // Palabra TITAN TV (sube desde abajo, recortada en la línea base)
        if (t >= 2.7f) {
            val track = eOut(seg(t, 2.7f, 3.6f))
            c.save()
            c.clipRect(wordX - 40f, 0f, wordX - 40f + wordW + 400f, baseY + FS * 0.05f)
            letters.forEachIndexed { i, l ->
                if (l == null) return@forEachIndexed
                val k = seg(t, 2.7f + i * 0.07f, 3.25f + i * 0.07f)
                if (k <= 0f) return@forEachIndexed
                val lx = wordX + l.x + lerp(FS * 0.12f * i, 0f, track)
                val ly = lerp(baseY + FS * 1.05f, baseY, eBack(k))
                c.save(); c.translate(lx, ly)
                letterStroke.color = if (l.tv) cTvStroke else cB
                letterStroke.alpha = 128
                c.drawText(l.ch, 0f, 0f, letterStroke)
                if (l.tv) { tmpM.setTranslate(-lx, 0f); auT.setLocalMatrix(tmpM); letterFill.shader = auT } else letterFill.shader = silver
                c.drawText(l.ch, 0f, 0f, letterFill)
                c.restore()
            }
            c.restore()
            tmpM.reset(); auT.setLocalMatrix(tmpM)
        }

        // Lema
        val tg = eOut(seg(t, 3.55f, 4.2f))
        if (tg > 0f) {
            tag.alpha = (255 * tg).toInt()
            c.drawText("TU TV, SIN ESPERAS", wordX + 6f, baseY + 80f + lerp(20f, 0f, tg), tag)
        }

        // Brillo que cruza la palabra
        val sh = seg(t, 3.75f, 4.3f)
        if (sh > 0f && sh < 1f) {
            val x = lerp(left - 400f, wordX + wordW + 400f, eInOut(sh))
            val y = baseY - FS * 0.8f
            shine.alpha = (255 * 0.28f * sin(PI.toFloat() * sh)).toInt()
            tmpM.setTranslate(x, 0f); shine.shader.setLocalMatrix(tmpM)
            c.save(); c.skew(tan(-20f * PI.toFloat() / 180f), 0f)
            c.drawRect(x, y, x + 200f, y + FS * 0.85f, shine)
            c.restore()
        }
        c.restore()
    }

    // Trazo con "brillo" (equivale al filtro de resplandor del SVG, pero sin desenfoque por fotograma).
    private fun glowStroke(c: Canvas, p: Path, width: Float) {
        glow.strokeWidth = width + 26f; glow.alpha = 22; c.drawPath(p, glow)
        glow.strokeWidth = width + 12f; glow.alpha = 45; c.drawPath(p, glow)
        stroke.strokeWidth = width; c.drawPath(p, stroke)
    }

    private fun partial(m: PathMeasure, p: Float): Path {
        part.rewind()
        m.getSegment(0f, m.length * p, part, true)
        return part
    }

    private fun line(x1: Float, y1: Float, x2: Float, y2: Float, p: Float): Path {
        part.rewind(); part.moveTo(x1, y1); part.lineTo(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p); return part
    }

    private fun drawLogo(c: Canvas, t: Float) {
        // Relleno de la pantalla
        val fo = seg(t, 0.9f, 1.4f)
        if (fo > 0f) {
            fill.color = cScr; fill.alpha = (255 * fo).toInt()
            c.drawRoundRect(scrRect, 52f, 52f, fill)
        }
        // Marco de la pantalla
        val ps = eInOut(seg(t, 0.35f, 1.3f))
        if (ps > 0f) glowStroke(c, partial(scrM, ps), 13f)
        if (fo > 0f) {
            fill.color = cInner; fill.alpha = (255 * fo).toInt()
            c.drawRoundRect(innerRect, 38f, 38f, fill)
        }
        // T y botón de reproducir, dentro de la pantalla
        c.save()
        c.clipPath(innerClip)
        val hOp = seg(t, 1.25f, 1.4f)
        if (hOp > 0f) {
            val dx = lerp(-140f, 0f, eBack(seg(t, 1.25f, 1.7f)))
            stroke.strokeWidth = 25f; stroke.alpha = (255 * hOp).toInt()
            c.drawLine(122f + dx, 218f, 215f + dx, 218f, stroke)
        }
        val vOp = seg(t, 1.45f, 1.55f)
        if (vOp > 0f) {
            val dy = lerp(-120f, 0f, eElastic(seg(t, 1.45f, 2.2f)))
            stroke.strokeWidth = 25f; stroke.alpha = (255 * vOp).toInt()
            c.drawLine(168f, 218f + dy, 168f, 304f + dy, stroke)
        }
        stroke.alpha = 255
        val pl = eBack(seg(t, 1.7f, 2.25f))
        if (pl > 0.001f) {
            c.save()
            c.translate(288f, 250f); c.rotate(lerp(-120f, 0f, pl)); c.scale(pl, pl); c.translate(-288f, -250f)
            c.drawPath(playPath, gradFill)
            c.restore()
        }
        c.restore()
        // Antena, patas y base
        val pa = eInOut(seg(t, 1.05f, 1.55f))
        if (pa > 0f) glowStroke(c, partial(antM, pa), 13f)
        val pg = eInOut(seg(t, 1.6f, 2.0f))
        if (pg > 0f) {
            glowStroke(c, line(225f, 381f, 225f, 405f, clamp(pg * 2f)), 13f)
            if (pg > 0.5f) glowStroke(c, line(287f, 381f, 287f, 405f, clamp(pg * 2f - 1f)), 13f)
        }
        val pb = eInOut(seg(t, 1.75f, 2.15f))
        if (pb > 0f) glowStroke(c, line(197f, 405f, 315f, 405f, pb), 15f)
    }
}
