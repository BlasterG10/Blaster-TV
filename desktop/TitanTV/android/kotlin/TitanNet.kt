package __PKG__

import okhttp3.ConnectionPool
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// Red compartida de Titan TV (2.0.18). Un solo cliente HTTP para todo el proceso: el reproductor,
// las precargas y el calentamiento desde la lista reutilizan las mismas conexiones abiertas
// (sin repetir DNS ni el saludo TCP en cada canal), y siguen abiertas al cerrar y volver a
// abrir el reproductor. Antes cada canal abría su conexión desde cero.
object TitanNet {
    // La misma identificación que MagisTV Alpha, que funciona rápido con los servidores del usuario.
    const val DEFAULT_UA = "MagisTV/1.0 (Android)"

    private val pool = ConnectionPool(10, 5, TimeUnit.MINUTES)

    private val base: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectionPool(pool)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    // Directo: falla rápido para pasar al siguiente enlace. Películas: más paciencia.
    val live: OkHttpClient by lazy {
        base.newBuilder().connectTimeout(4, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS).build()
    }
    val vod: OkHttpClient by lazy {
        base.newBuilder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()
    }
    private val warmClient: OkHttpClient by lazy {
        base.newBuilder().connectTimeout(4, TimeUnit.SECONDS).readTimeout(4, TimeUnit.SECONDS).followRedirects(false).build()
    }

    private val warmed = ConcurrentHashMap<String, Long>()
    private val exec = Executors.newFixedThreadPool(2)

    // Deja abierta una conexión con el servidor del canal (DNS + TCP) con una petición HEAD
    // a la raíz. No abre el canal, así que no gasta conexiones de la cuenta IPTV.
    // Como mucho una vez cada 45 s por servidor.
    fun prewarm(url: String?, ua: String? = null) {
        if (url.isNullOrEmpty()) return
        val u = url.toHttpUrlOrNull() ?: return
        val origin = u.scheme + "://" + u.host + ":" + u.port
        val now = System.currentTimeMillis()
        val last = warmed[origin]
        if (last != null && now - last < 45_000) return
        warmed[origin] = now
        exec.execute {
            try {
                val req = Request.Builder().url("$origin/").head()
                    .header("User-Agent", if (ua.isNullOrEmpty()) DEFAULT_UA else ua)
                    .build()
                warmClient.newCall(req).execute().close()
            } catch (_: Exception) {
                // Calentar es opcional: si falla, el reproductor conecta como siempre.
            }
        }
    }
}
