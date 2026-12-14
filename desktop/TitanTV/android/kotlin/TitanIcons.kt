package __PKG__

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable

// Iconos de la barra del reproductor, dibujados como los de lucide que usa la versión web de
// Titan (trazo redondeado sobre una cuadrícula de 24 × 24). 2.0.21.
class TitanIcon(private val kind: String, color: Int) : Drawable() {
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        this.color = color
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; this.color = color }

    override fun draw(c: Canvas) {
        val b = bounds
        val s = minOf(b.width(), b.height()) / 24f
        c.save()
        c.translate(b.left + (b.width() - 24 * s) / 2f, b.top + (b.height() - 24 * s) / 2f)
        c.scale(s, s)
        stroke.strokeWidth = 2f
        fun line(vararg p: Float) {
            val path = Path()
            path.moveTo(p[0], p[1])
            var i = 2
            while (i < p.size) { path.lineTo(p[i], p[i + 1]); i += 2 }
            c.drawPath(path, stroke)
        }
        when (kind) {
            "back" -> { line(19f, 12f, 5f, 12f); line(12f, 19f, 5f, 12f, 12f, 5f) }
            "up" -> line(18f, 15f, 12f, 9f, 6f, 15f)
            "down" -> line(6f, 9f, 12f, 15f, 18f, 9f)
            "play" -> {
                val p = Path().apply { moveTo(7f, 4f); lineTo(20f, 12f); lineTo(7f, 20f); close() }
                c.drawPath(p, fill)
            }
            "pause" -> {
                c.drawRoundRect(RectF(6f, 4f, 10f, 20f), 1f, 1f, fill)
                c.drawRoundRect(RectF(14f, 4f, 18f, 20f), 1f, 1f, fill)
            }
            "volume", "mute" -> {
                line(11f, 5f, 6f, 9f, 2f, 9f, 2f, 15f, 6f, 15f, 11f, 19f, 11f, 5f)
                if (kind == "mute") { line(22f, 9f, 16f, 15f); line(16f, 9f, 22f, 15f) }
                else {
                    c.drawArc(RectF(10.5f, 7f, 15.5f, 17f), -60f, 120f, false, stroke)
                    c.drawArc(RectF(10f, 3.5f, 19f, 20.5f), -60f, 120f, false, stroke)
                }
            }
            "guide" -> {
                line(12f, 12f, 3f, 12f); line(16f, 6f, 3f, 6f); line(12f, 18f, 3f, 18f)
                val p = Path().apply { moveTo(16f, 12f); lineTo(21f, 15f); lineTo(16f, 18f); close() }
                c.drawPath(p, stroke)
            }
            "subs" -> {
                c.drawRoundRect(RectF(3f, 5f, 21f, 19f), 2f, 2f, stroke)
                line(7f, 15f, 11f, 15f); line(15f, 15f, 17f, 15f)
                line(7f, 11f, 9f, 11f); line(13f, 11f, 17f, 11f)
            }
            // 2.0.27: capítulo anterior / siguiente
            "prev" -> {
                c.drawRoundRect(RectF(5f, 5f, 7.5f, 19f), 1f, 1f, fill)
                val p = Path().apply { moveTo(19f, 5f); lineTo(9f, 12f); lineTo(19f, 19f); close() }
                c.drawPath(p, fill)
            }
            "next" -> {
                c.drawRoundRect(RectF(16.5f, 5f, 19f, 19f), 1f, 1f, fill)
                val p = Path().apply { moveTo(5f, 5f); lineTo(15f, 12f); lineTo(5f, 19f); close() }
                c.drawPath(p, fill)
            }
            "fit" -> {
                c.drawRoundRect(RectF(2f, 4f, 22f, 20f), 2f, 2f, stroke)
                line(12f, 9f, 12f, 12f, 17f, 12f)
                line(7f, 12f, 7f, 15f, 12f, 15f)
            }
        }
        c.restore()
    }

    override fun setAlpha(alpha: Int) { stroke.alpha = alpha; fill.alpha = alpha }
    override fun setColorFilter(cf: ColorFilter?) { stroke.colorFilter = cf; fill.colorFilter = cf }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
