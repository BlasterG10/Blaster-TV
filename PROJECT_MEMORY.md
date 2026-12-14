

## 11. Asistente local de configuración — 2026-11-14

- **Objetivo:** simplificar la configuración de OMDb y el primer inicio de la aplicación para Windows sin pedir al usuario que comparta su clave por chat.
- **Archivos añadidos al ZIP de la aplicación:**
  - `Configurar-y-Ejecutar.ps1`: solicita la clave OMDb mediante entrada oculta, la guarda en la variable de entorno del usuario Windows (no en archivos del proyecto), comprueba la presencia de .NET 10 SDK, ejecuta restore/build y solo inicia la aplicación si compila.
  - `INICIAR-BLASTER-TV.bat`: lanzador de doble clic que ejecuta el asistente PowerShell con bypass limitado al proceso.
- **Archivo actualizado:** `README.md` con instrucciones del asistente.
- **Seguridad:** clave opcional; TVmaze continúa disponible sin OMDb. La clave se persiste en el entorno del usuario Windows y no se incluye en ZIP ni GitHub. No pedir ni almacenar la clave en la conversación.
- **Verificación:** ZIP creado en `/mnt/data/MagisWindowsNative_Autoconfig_OMDb_TVmaze.zip`; `unzip -t` confirmó que no hay errores en el archivo. No se ejecutó el script en Windows ni se compiló .NET en este entorno.
- **Limitación:** esto es un asistente local de configuración/compilación/inicio, no un MSI ni un EXE independiente firmado. Requiere .NET 10 SDK y conexión a NuGet.
- **Siguiente paso:** el usuario descarga, extrae y hace doble clic en `INICIAR-BLASTER-TV.bat`; si el SDK no está instalado, debe instalar .NET 10 SDK y volver a ejecutar.


## 12. Integración Jellyfin en Blaster-TV — 2026-11-14

- **Base de trabajo:** ZIP funcional WPF .NET 10 Windows con OMDb/TVmaze y asistente local; conservar M3U, Xtream, LibVLC, favoritos, historial y controles existentes.
- **Nuevos archivos:** `Services/JellyfinClient.cs`, `JellyfinDialog.xaml`, `JellyfinDialog.xaml.cs`.
- **Archivos modificados:** `MainWindow.xaml`, `MainWindow.xaml.cs`, `Models/MediaItem.cs` (campo `ExternalId`), `README.md`.
- **Capacidades añadidas:** conexión Jellyfin mediante URL/usuario/contraseña; autenticación `Users/AuthenticateByName`; carga de películas, series y episodios; doble clic en una serie consulta sus episodios; películas y episodios abren URL de streaming Jellyfin en el reproductor LibVLC existente.
- **Separación de fuentes:** Jellyfin tiene controles independientes. Conectar Jellyfin no reemplaza listas M3U ni la sesión Xtream. Los botones originales Películas/Series siguen usando Xtream; los botones Jellyfin cargan el catálogo del servidor.
- **Seguridad:** token Jellyfin en memoria durante la sesión; no guardar contraseñas/token en archivos, GitHub ni ZIP. No pedir credenciales por chat.
- **Verificación realizada:** XAML parseado como XML válido; balance estático de llaves C#; ZIP `/mnt/data/BlasterTV_Jellyfin_M3U_Xtream_Integrated.zip` pasa `unzip -t`.
- **No verificado:** no hay .NET SDK en este entorno, así que no se ejecutó `dotnet build`; tampoco se probó contra un servidor Jellyfin real. No afirmar que la compilación o reproducción real está confirmada.
- **Siguiente paso del usuario:** extraer ZIP en una carpeta aparte, compilar/ejecutar en Windows con .NET 10 SDK, conectar su servidor Jellyfin y reportar cualquier error concreto.

## 13. Titan TV 2.0.3 y continuidad entre actualizaciones — 2026-11-29

- Proyecto multiplataforma añadido en `desktop/TitanTV/`; produce Windows (Tauri/NSIS) y Android/Fire TV (Tauri/Android). Mantenerlo separado del cliente WPF `desktop/MagisWindowsNative`.
- Publicación versionada: etiquetas `titan-tv-v*` ejecutan `.github/workflows/titan-tv-release.yml`, compilan ambos paquetes y crean una versión de GitHub con los instaladores.
- Regla permanente de datos: antes de cambiar persistencia, empaquetado o identidad de la app, comprobar instalaciones anteriores y proteger fuentes Xtream completas (servidor, usuario, contraseña, formato), favoritos, historial, grupos y ajustes. Mantener estable el identificador Tauri `com.titantv.app` y la clave Zustand `titan-tv`; toda evolución de esquema debe incluir `migrate` y nunca reiniciar la persistencia durante una actualización.
- Las cuentas Xtream se guardan en el almacenamiento de usuario y las actualizaciones NSIS usan la misma identidad. Las copias entre dispositivos se hacen desde Ajustes → Cuentas y copia de seguridad. No incluir credenciales, IPs locales ni archivos de usuario en el repo o instaladores.
- Versión preparada: Titan TV 2.0.3; instalador Windows en `desktop/TitanTV/releases/TitanTV-2.0.3-Windows-x64-setup.exe` y artefacto entregado en la carpeta `outputs` del chat.
- Verificación de 2.0.3: `npx tsc --noEmit --incremental false` y compilación NSIS x64 completadas. No se probó en Fire TV ni se midió RAM en hardware real.

## 14. Titan TV 2.0.4 — 2026-11-29

- Mejora de inicio de TV en vivo: acorta a 3.5 s el primer intento con MPEG-TS alternativo antes de cambiar de motor, sin abrir motores simultáneos ni aumentar los búferes/RAM.
- Fichas Xtream VOD: extraer `plot` al catalogar y consultar `get_vod_info` con espera máxima de 7 s; OMDb complementa los campos. Mostrar sinopsis disponible inmediatamente y permitir que Xtream u OMDb la completen después.
- Rediseño del logo vectorial y regeneración de los iconos de escritorio y Android/Fire TV.
- Mantener siempre `com.titantv.app` y Zustand `titan-tv`, y proteger las credenciales en migraciones y actualizaciones.
- Revisión de OpenCode completada en solo lectura. Se aplicó su observación de rechazar "N/A", limpiar sinopsis HTML y fijar límites de 7 s a OMDb/TVmaze/Xtream; también se revisaron observaciones de RAM y listeners sin modificar motores concurrentes ni aumentar búferes.
- Claude CLI no está disponible en PATH en esta sesión; se revisó su historial de contribuciones previas al Blaster TV (optimización de carga, guías y catálogo), conservando esos cambios.
- Publicación 2.0.4 completada: GitHub Actions generó con éxito el instalador Windows y la APK Android; GitHub Release `titan-tv-v2.0.4` fue creado. Instalador local en `desktop/TitanTV/releases/TitanTV-2.0.4-Windows-x64-setup.exe` y carpeta `outputs` de la sesión.
- No afirmar rendimiento comparativo sin mediciones equivalentes en hardware y servidor real.

## 15. Titan TV 2.0.5 — 2026-11-29

- Solicitud de usuario: revisar mandos de Fire TV / Android TV y quitar números totales del inicio en todos los entornos.
- Normalizar desde `scripts/patch-android.cjs` teclas multimedia, canal +/- y menú desde `MainActivity.dispatchKeyEvent` a `KeyboardEvent` para el reproductor; permitir repetición sólo en cambio de canal.
- El reproductor mapea Select/Centro, play/pause, stop, rewind/fast-forward, canal +/- y mute; deja las teclas de volumen para el sistema operativo.
- Quitar los números de las tarjetas de acceso de Inicio sin quitar las tarjetas, y borrar el subtotal del panel de fuente (componentes compartidos cubren Windows, móvil y TV).
- Publicación 2.0.5 completada: GitHub Actions generó APK/Windows y la etiqueta `titan-tv-v2.0.5` creó el release. El control remoto se compiló en Android; aún requiere mando físico para validar cada modelo.

## 16. Titan TV 2.0.6 — 2026-11-29

- Guía en vivo: Guide/Menú abre; D-pad y OK seleccionan; Back/Escape cierra (incluido `popstate` Android); 5 s sin teclado/puntero cierran la guía y su barra; escoger canal cierra guía.
- Xtream: clasificación con categoría, título, edad y MPAA; `normalizeXtreamCatalog` vuelve a clasificar copias IDB antiguas; colocar categorías/items adultos al final también en catálogos combinados.
- Control parental: PIN 4–8 dígitos derivado con PBKDF2/SHA-256 y sal aleatoria en WebCrypto; controles con límite G→TV-MA, bloquear adultos y opción de bloquear sin clasificar; reproducción bloqueada solicita PIN una vez.
- Fuente de clasificación: Xtream `mpaa`/`age`/`content_rating`, categorías/títulos; OMDb `Rated`; no confundir rating numérico IMDb/Xtream con una edad.
- Actualizar versión de Zustand de 2 a 3 conservando settings/source IDs/contraseñas; `parentalPinHash` persiste localmente pero se excluye de la copia de seguridad.
- Publicación APK: compilar en release (no `--debug`) con `scripts/patch-android.cjs`; el parche conserva firma debug existente y teclado físico.
- Publicación 2.0.6 completada: compilación local Windows x64 y APK universal release correctas; GitHub Actions concluyó con éxito en Windows, Android/Fire TV y creación de Release `titan-tv-v2.0.6`.
- SHA-256 local: instalador Windows `04DC6A2CF4CD1121385D3419F115B45B682DD6ECC6D2AD8910691DFB05A82DC4`; APK universal `88B4CFC6D2D2602268BA8EDD52D00F5982A28E6F2045C13954505F05F5AD1925`.
- El instalador mantiene `com.titantv.app` y la clave Zustand `titan-tv` para permitir actualizar sin perder cuentas Xtream. No se probó el mando en televisor físico ni se comparó rendimiento/RAM en hardware real.

## 17. Titan TV 2.0.7 — 2026-11-29

- Quitados los totales visibles de canales/películas/series de cabeceras, botones de categoría, chips, selectores y guía del reproductor.
- Orden de categorías: países juntos por nombre alfabético; marcadores de estrellas/favoritos; grupos 24/7; demás categorías alfabéticas; adultos y etiquetas de X roja al final.
- Actualización compatible, se conserva `com.titantv.app`, Zustand `titan-tv` y las cuentas Xtream existentes.
- URL de destino estable para el código de Downloader: `https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk`. Falta asociarla al código corto del usuario, que debe compartirlo.
- APK universal release y Windows x64 compilados localmente; APK versión Android `2000007` / `2.0.7`. SHA-256: APK `EFB0BAFECF66145911EA9539B2C9ED7597E6377392796B6DC9D6CF331FA0F6BA`; Windows `9EC82C3ACA3EF4F898F3ACC627B2E3DF5FC135DC224736ABC740C000EE65CA57`.
- Publicación 2.0.7 completada: Actions tuvo éxito en Windows, Android/Fire TV y Release. El endpoint `releases/latest/download/app-universal-release.apk` se resolvió a la etiqueta `titan-tv-v2.0.7`.
- Falta que el usuario comparta el código corto de Downloader para confirmar/configurar su destino; usar la URL estable anterior como destino del código.

## 18. Titan TV 2.0.8 – reproducción fluida en Windows y Android – 2026-11-30

- Solicitud de usuario: maximizar la velocidad de reproducción de Titan TV, sin congelarse ni pausarse, en Android y Windows, y publicar las nuevas versiones en el repo Blaster TV.
- `src/components/media/Player.tsx`: hls.js con búfer mayor (`maxBufferLength` 12/20 s, `maxMaxBufferLength` 24/40 s), estimación de ancho de banda inicial más alta y EWMA rápido al subir / lento al bajar para reducir cambios de calidad; `highBufferWatchdogPeriod`, `nudgeOffset`, `maxBufferHole` y reintentos de nivel ajustados.
- mpegts.js: `liveBufferLatencyChasing` activo en directo (aceleración 1.15×, sin saltos), latencia objetivo 2.5 s y `seekType: "range"` en VOD TS.
- Interfaz: `timeupdate` sólo actualiza la barra cuando los controles están visibles (menos re-render en Fire TV) y el listener de teclado/mando se registra una sola vez mediante ref.
- Versión 2.0.8 en `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` y `Cargo.lock`. Notas en `desktop/TitanTV/releases/2.0.8.md` y `RELEASE_NOTES.md`.
- Verificación: `npm run build` (tsc + vite) correcto en local; no se compiló NSIS/APK en esta sesión ni se probó en hardware real, así que no afirmar mejoras medidas.
- Se conserva `com.titantv.app` y la clave Zustand `titan-tv` para actualizar sin perder cuentas, favoritos e historial.
- Publicación: commit en la rama Titan TV y etiqueta `titan-tv-v2.0.8` para que GitHub Actions genere Windows/APK y el Release.

## 19. Titan TV 2.0.9 – corregida la instalación en Fire TV (firma estable) – 2026-11-30

- Problema reportado: el APK de 2.0.8 no se instalaba en el Fire TV del usuario.
- Causa raíz: cada compilación de CI firmaba el APK con la clave de depuración generada en ese runner. Las firmas diferían entre versiones (2.0.6 `5c695e…`, 2.0.7 `e5884c…`, 2.0.8 `02cca1…`) y Android rechaza instalar/actualizar si la firma no coincide. No era ABI (el APK ya incluía arm64-v8a y armeabi-v7a) ni `minSdk` (24 en todas).
- Corrección: keystore de distribución estable `desktop/TitanTV/android/titan-release.jks` (alias `titan`, RSA 2048, 10 000 días, CN=Titan TV). `scripts/patch-android.cjs` ahora crea la configuración `signingConfigs.create("titan")` y la usa en `release`, con firma v1 + v2. Las credenciales se pueden sobrescribir con `TITAN_ANDROID_STORE_PASSWORD`, `TITAN_ANDROID_KEY_ALIAS` y `TITAN_ANDROID_KEY_PASSWORD`.
- La clave se versiona en el repo porque la app se distribuye por sideload/Releases, no por Play Store; permite que todas las versiones compartan firma y se actualicen sin desinstalar. Si se publica en una tienda, usar otra clave fuera del repo.
- Verificación local: `npx tauri android build --apk --target aarch64` correcto; `apksigner` confirma firma `CN=Titan TV`, SHA-256 `cbde587482590bef8c4776a75590e88e587e317e3e48ebaf4c3c84cdd08a2eec`.
- Transición: quien tenga 2.0.8 o anterior debe desinstalarla una vez; desde 2.0.9 las actualizaciones se instalan directamente.
- Versión 2.0.9 en `package.json`, `tauri.conf.json`, `Cargo.toml` y `Cargo.lock`; notas en `releases/2.0.9.md` y `RELEASE_NOTES.md`. Se publica con la etiqueta `titan-tv-v2.0.9` y se retira el Release antiguo 2.0.8.

## 20. Titan TV 2.0.11 – instalación en Fire TV – 2026-11-30
- Problema: 2.0.9 y 2.0.10 mostraban "app no instalada" en el Fire TV del usuario sin ninguna versión previa instalada (no era conflicto de firma).
- 2.0.10 era un APK estructuralmente válido (v1/v2/v3 verificadas, alineación correcta), pero cambiaba varias cosas respecto a 2.0.2, la última que sí instaló en ese Fire TV: firma v1+v2+v3, minSdk 21 y librerías comprimidas (useLegacyPackaging).
- Cambio: se vuelve a la configuración de 2.0.2 (solo firma v2, minSdk 24, librerías sin comprimir) manteniendo la clave estable titan-release.jks. Release 2.0.10 eliminada.
- Si aún falla, obtener el error exacto con `adb install` (FIRETV-PRUEBA.bat) para ver el código INSTALL_FAILED_*.

## 21. Titan TV 2.0.12 – mando del Fire TV y reproductor nativo – 2026-11-30
- Causa real de "app no instalada": el Fire TV del usuario tenía Titan 2.0.2 (clave debug local) instalada en otro perfil (user 10). Se arregló con `ARREGLAR-TITAN-FIRETV.bat` (desinstala de todos los perfiles e instala 2.0.11).
- Mando: patch-android.cjs sólo añadía `onWebViewCreate` si encontraba WryActivity.kt, que Tauri genera durante la compilación; en CI no existe, así que el WebView nunca recibía foco. Además OK (DPAD_CENTER) se convertía en "Select" que no pulsaba botones. Ahora MainActivity se copia de `android/kotlin/` con override fijo de `onWebViewCreate`, búsqueda de respaldo del WebView y OK sin interceptar.
- Velocidad: Magis Alpha usa Compose + Media3 ExoPlayer nativo. Titan Android abre ahora `TitanPlayerActivity` (Media3 1.5.1) vía `window.TitanNative.play(json)`; directo Xtream como .ts con fallback a .m3u8, búfer inicial 0,8 s.
- Workflow: push a `codex/titan-tv-v2.0.3` compila sin publicar; las etiquetas publican.

## 22. Titan TV 2.0.14 – arranque rápido de TV en vivo – 2026-12-02
- Problema reportado en 2.0.13: algunos canales tardaban 5–10 s o no cargaban, sin decir por qué.
- Causa: `DefaultLoadErrorHandlingPolicy` reintenta 3–6 veces en silencio (6 en TS progresivo en directo), con 8 s de conexión y 15 s de lectura por intento.
- `TitanPlayerActivity.kt`: en directo, política `fastFail` (un reintento de red y error HTTP fatal); 4 s de conexión y 8 s de lectura; vigilante que pasa al siguiente enlace si en 5 s (o 1,5× lo medido, máximo 12 s) no hay video; un solo ExoPlayer reutilizado; `stop()` al cambiar de canal para soltar la conexión; tipo MP2T indicado en `.ts`; DNS precalentado.
- Enlaces: el ganador anterior → formato preferido del servidor (.ts/.m3u8) → hasta 3 alternos con el mismo nombre normalizado (`channelKey` en `Player.tsx`, campo `alt` del JSON). Se prueban de uno en uno (no en paralelo, por el límite de conexiones de las cuentas Xtream).
- Mediciones en SharedPreferences `titan_player`: `b:<url>` enlace ganador, `t:<url>` ms hasta READY, `f:<host>` formato preferido. Se muestran en la barra y la guía.
- HLS con varias calidades: `setForceLowestBitrate(true)` al preparar y se libera 1,2 s después de READY; `AdaptiveTrackSelection` sube a los 2 s. Los flujos `.ts` de Xtream tienen una sola calidad, así que ahí no aplica.
- Mensajes de error con causa (HTTP 401/403/404/458/509/5xx, tiempo agotado, sin red, formato no compatible).
- Verificación: `tsc` y `npm run build` correctos; Kotlin y APK compilados en GitHub Actions. No medido en hardware real.

## 23. Titan TV 2.0.15 – precarga de canal anterior/siguiente – 2026-12-02
- Petición: Magis Alpha sigue arrancando más rápido; precargar el canal anterior y el siguiente.
- `TitanPlayerActivity.kt`: con el canal en READY se crean hasta 2 ExoPlayer de precarga (búfer 3–20 s, 12 MB, en pausa, volumen 0, calidad más baja) en la dirección del último cambio. `takePreload()` intercambia el reproductor al pulsar ↑/↓ o elegir en la guía; el canal anterior queda como precarga. Se renuevan a los 20 s y se liberan 3 min después del último cambio.
- Si hay errores HTTP 401/403/429/458/509 con precargas activas, se marca `nopre:<host>` (límite de conexiones de la cuenta) y se reintenta. Un error de decodificador marca `nopre` global.
- Aún no se ha comparado con el código de MagisTV Alpha (Desktop\MagisTVAlpha): el permiso de la carpeta no se concedió en esta sesión.

## 24. Titan TV 2.0.16 – rechazo HTTP (ERROR_CODE_IO_BAD_HTTP_STATUS) – 2026-12-02
- Reporte: foto del Fire TV con «No se pudo reproducir este contenido. ERROR_CODE_IO_BAD_HTTP_STATUS» con controles de VOD (Velocidad/Audio), o sea película o serie.
- Causa: el servidor respondió 4xx; en VOD había un solo enlace y ningún reintento.
- `TitanPlayerActivity.kt`: `limitWaited` → con 401/403/429/458/509 antes de READY se sueltan precargas, `stop()`, espera 2,5 s y se reintenta el mismo enlace una vez. `vodCandidatesFor()`: enlace original, mismo con UA `okhttp/4.12.0`, y en Xtream la otra extensión (.mp4/.mkv/.avi). UA ganador en prefs `vua:<host>`. `Cand` lleva `ua` opcional.
- No compilado localmente (sin Android SDK en la sesión); se compila en GitHub Actions.

## 25. Titan TV 2.0.17 – actualizador integrado, guía y precarga adaptativa – 2026-12-02
- Petición: optimizar la velocidad de reproducción; al pulsar Guía ver la lista de otros canales rápido; cambio de canal ágil; precarga del siguiente canal con poco gasto de red; actualización dentro de la app con un solo botón.
- Entregado en el PR #3 (`perf/playback-quick-wins` → `codex/titan-tv-v2.0.3`): HLS directo con `startLevel 0`; protección del catálogo (un catálogo vacío no pisa la caché; timeout Xtream 120 s); EPG en Web Worker con caché en IndexedDB (clave `epg:<hash>`, fuera de Zustand) y diferida mientras hay reproducción; EPG corta Xtream para los canales visibles (`lib/shortEpg.ts`); calentamiento de conexión (`prewarm`) y timeout de motor adaptativo; conexión IndexedDB reutilizada.
- Precarga del siguiente canal en escritorio (`lib/preload.ts`): un solo objetivo, sólo manifiesto y primer fragmento con rango acotado, umbrales según bitrate/capacidad (ninguna/probe/mínima/normal), cancelación inmediata si el canal actual empeora y enfriamiento 30/60/120 s. Sólo Xtream con `max_connections` ≥ 2 o HLS de M3U. Android sigue usando la precarga nativa de 2.0.15.
- Actualizador (`lib/updater.ts`, `stores/update.ts`, `UpdateNotice.tsx`, `src-tauri/src/updater.rs`, `android/kotlin/TitanUpdater.kt`): consulta `releases` de GitHub (etiquetas `titan-tv-v*`, ETag, cada 6 h); Windows ejecuta el NSIS con `/S /UPDATE /R`; Android instala con PackageInstaller (`REQUEST_INSTALL_PACKAGES`). La app, `com.titantv.app` y la clave `titan-release.jks` no cambian. Nombres de asset esperados: `Titan.TV_<versión>_x64-setup.exe` y `app-universal-release.apk`.
- Versión 2.0.17 en `package.json`, `tauri.conf.json`, `Cargo.toml` y `Cargo.lock`; notas en `releases/2.0.17.md` y `RELEASE_NOTES.md`. La versión Android (versionCode/versionName) la deriva Tauri de `tauri.conf.json`.
- Verificación: `tsc` y `vite build` correctos; `updater.rs` probado aparte (descarga real) y Kotlin compilado contra android.jar API 33. No medido en hardware real; la instalación silenciosa y PackageInstaller no se probaron en dispositivo.

## 26. Titan TV 2.0.18 – red compartida y apertura más rápida – 2026-12-02
- Continúa lo de Grok (2.0.16/2.0.17, PR #3) a petición del usuario: «continúa y optimiza todo».
- `android/kotlin/TitanNet.kt` (nuevo, copiado por `patch-android.cjs`): un `OkHttpClient` por proceso con `ConnectionPool(10, 5 min)`; clientes `live` (4 s / 8 s) y `vod` (8 s / 15 s); `prewarm(url, ua)` hace HEAD a la raíz del servidor, como mucho cada 45 s por origen.
- `TitanPlayerActivity.source()` usa `OkHttpDataSource.Factory(TitanNet.live|vod)` en lugar de `DefaultHttpDataSource`. Dependencia `androidx.media3:media3-datasource-okhttp:1.5.1`, añadida por `patch-android.cjs` con su propia comprobación.
- Puente `TitanNative.prewarm(url, ua)`. `net.ts prewarm()` lo usa en Android. `ChannelRow` llama a `prewarm` al recibir el foco o pasar el ratón.
- `Player.tsx`: índice de `channelKey` cacheado por array de catálogo (`channelIndex`); `warmChannelIndex()` se llama desde `LivePage` en tiempo libre.
- Sigue pendiente comparar con el código de MagisTV Alpha (`Desktop\MagisTVAlpha`): el permiso de la carpeta no se concedió (dos intentos).

## 27. Titan TV 2.0.19 – motor como MagisTV Alpha – 2026-12-02
- Se leyó `Desktop\MagisTVAlpha\app\src\lite\...\player\EnginePlayer.kt` (Media3 1.4.1, Compose). Usa los mismos enlaces que Titan (`/live/u/p/id.ts` y luego `.m3u8`, recuerda el formato por canal), un ExoPlayer reutilizado entre canales, `DefaultHttpDataSource` con UA `MagisTV/1.0 (Android)` (10 s / 20 s), `LoadControl(8000, 40000, 1500, 3000)`, `DefaultBandwidthMeter` inicial 15 Mbit/s, `AdaptiveTrackSelection(4000, 20000, 20000, 0.85)` con viewport físico y adaptación mixta, `AudioAttributes(USAGE_MEDIA, MOVIE)`, 7 s antes del siguiente enlace, 3 reconexiones y vigilante de atasco a los 12 s. El cambio de canal es inmediato (sin espera).
- Titan 2.0.19 copia eso: `newPlayer()` en el companion con la configuración de Magis (sin `forceLowestBitrate`); `stallLimit` mínimo 7 s; `next()` carga al momento (300 ms de espera sólo si hay pulsaciones a menos de 400 ms); reproductor de reserva (`spare`) creado por `TitanNativeBridge` 3 s después de abrir la app y guardado en `onDestroy` (se libera a los 10 min sin uso); UA por defecto `MagisTV/1.0 (Android)` (`TitanNet.DEFAULT_UA`).
- Incluye lo de 2.0.18 (que no llegó a publicarse).
- `Desktop\titan-tv` es una copia local vieja (30 nov): el trabajo vivo está en la rama `codex/titan-tv-v2.0.3`.

## 28. Titan TV 2.0.20 – barra de directo visible – 2026-12-02
- Reporte en 2.0.19 (Fire TV, TV en vivo): «la barra de reproducción no está» (la barra inferior de información del canal).
- Causa: `load()` llamaba a `showBar()` con 5 s al empezar a cargar; con cargas de 5 s o más se ocultaba antes de que hubiera imagen.
- Arreglo: `showBar(60_000)` al cargar; `showBar(6_000)` en `onReady()` del directo (si la guía no está abierta); la barra con `elevation`/`translationZ` y `bringToFront()`.

## 29. Titan TV 2.0.21 – controles táctiles en directo – 2026-12-02
- Reporte: en una tablet Android no salía la barra en TV en vivo (con `useController=false` en directo, tocar no hacía nada).
- `installTouch()`: GestureDetector sobre `view` (en directo) y `root`. Un toque muestra u oculta la barra (en VOD, los controles de PlayerView); deslizar en vertical (≥ 70 dp) cambia de canal.
- La barra lleva botones táctiles (no enfocables): Anterior, Pausa/Seguir (`togglePause()`), Siguiente y Guía. En pausa la barra dura 10 min (`barHold()`). La tecla Play/Pausa del mando usa también `togglePause()`.
- Las versiones las publica Claude desde el navegador integrado de la app de Claude (sesión de GitHub de BlasterG10 abierta); el push de etiquetas desde la sesión en la nube está bloqueado (403).
- (2.0.21, ampliado) A petición del usuario («añade la que teníamos con Titan que se ve súper bien») la barra de directo nativa copia la capa de controles del reproductor web (`Player.tsx`): `bar` pasa a ser un `FrameLayout` a pantalla completa con un panel superior (volver, logo `Entry.poster` = campo `p` del JSON, número, nombre, categoría, «⚡ Arrancó en», hora) y uno inferior (chip EN VIVO #D93025, programa y horario, progreso #A8C7FA, «A continuación», botones redondos: anterior, pausa 64 dp #A8C7FA/#003258, siguiente, sonido, guía, ajuste). Iconos dibujados en `android/kotlin/TitanIcons.kt` (copiado por `patch-android.cjs`).

## 30. Titan TV 2.0.22 – del reproductor a la ficha – 2026-12-03
- Petición: al tocar el nombre de la serie o película que se está viendo, abrir la ventana con temporadas, capítulos y sinopsis.
- Store: `detail`, `openDetail(item, season?)` y `closeDetail()` (no persistidos). `GlobalDetail` (en `DetailSheet.tsx`, montado en `App.tsx`) muestra la ficha en cualquier pantalla. `detailTarget(item)` devuelve, para un episodio, la serie del catálogo (`seriesKey`) o una serie mínima con `rawId` sacado de la clave; para una película, la propia película. `DetailSheet` acepta `initialSeason`.
- Reproductor web: el título es un botón (`openInfo`). Nativo: JSON con `k` (tipo), `s` (serie), `se`/`ep`; panel superior `vodTop`, sincronizado con `ControllerVisibilityListener` del PlayerView; al tocarlo, o con Menú/Info, `openInfo()` cierra el reproductor y `__titanNativeClosed(i, pos, dur, 1)` abre la ficha.

## 31. Titan TV 2.0.23 – flechas de temporada, audio y subtítulos – 2026-12-03
- Petición: flechas para pasar de temporada en la ficha emergente; ver y elegir audio y subtítulos que traen películas/series (no en directo).
- `DetailSheet.tsx`: botones ‹ › (`goSeason`, `aria-disabled` en los extremos para no perder el foco), chip activo con `scrollIntoView`, línea «Temporada X de N · Y capítulos».
- Nativo (`TitanPlayerActivity.kt`): `openTracks()` abre un AlertDialog con VIDEO (resolución/códec/fps), AUDIO y SUBTÍTULOS (`player.currentTracks`; idioma con `Locale` en español, códec, canales, kbps, kHz, forzados/SDH/audiodescripción/predeterminada, «no compatible»). Elegir aplica `TrackSelectionOverride`; «Desactivados» → `setTrackTypeDisabled(TEXT)`. Se guarda `alang`/`slang` (o `off`) en prefs `titan_player`; `applyTrackPrefs()` en `prepare()` lo aplica en VOD (en directo se limpia todo). Abre con ↓ (controles ocultos), KEYCODE_CAPTIONS / MEDIA_AUDIO_TRACK, o el botón «Audio y subtítulos» en `vodTop`. `vodTracks` muestra el audio/subtítulo actual (`onTracksChanged`). Subtítulos con `CaptionStyleCompat` (borde) ×1,15 y `setShowSubtitleButton(true)`. Icono `subs` en `TitanIcons.kt`.
- Web (`lib/tracks.ts`, `TrackMenu` en `PlayerPanels.tsx`, que no estaba conectado): pistas de hls.js o del `<video>` (audioTracks/textTracks); botón Captions, teclas S/↓; recuerda `titan.alang`/`titan.slang` en localStorage.
- Verificación: `npm run build` correcto; Kotlin compilado en GitHub Actions. No probado en hardware real.

## 32. Titan TV 2.0.24 – ficha directa y minuto en la barra – 2026-12-04
- Petición: quitar los textos «Temporadas y capítulos ›» / «Información ›» (web) y «Ver temporadas y capítulos / Ver información (Menú)» (nativo `vodTop`, línea `cta`); tocar el nombre abre directamente la ficha (sinopsis arriba).
- Web (`Player.tsx`): componente `SeekBar` con globo `fmtDuration` sobre el punto del cursor/dedo (pointermove) y, con la barra enfocada por teclado, en la posición actual.
- Nativo (`TitanPlayerActivity.kt`): `buildSeekBubble()` busca `DefaultTimeBar` (`androidx.media3.ui.R.id.exo_progress`), `OnScrubListener` + hover de ratón muestran `seekBubble` («m:ss / total») encima del punto; `seekStep(repeatCount)` 10 s → 30 s → 60 s al mantener ←/→ (en la barra enfocada vía `setKeyTimeIncrement` y con controles ocultos).

## 33. Titan TV 2.0.25 – seguir donde se dejó – 2026-12-04
- Reporte: al salir de una película/capítulo y volver a abrirlo empezaba desde el principio.
- Causas: en nativo, cambiar de enlace VOD (`attempt++`) o reintentos llamaban `prepare(0L)`; la posición sólo se guardaba en JS al cerrar (`__titanNativeClosed`). En web, `onReady` no saltaba si la duración era desconocida.
- Nativo: `vodResume` (posición objetivo; `prepare(0)` en VOD usa `vodResume`), `saveResume` cada 5 s y en `report()`/`next()` a prefs `titan_player` `pos:<url>`; `load()` usa max(posición de la app, guardada). Terminada (último minuto o 5 %) borra la posición.
- Web: `applyResume` reintenta en durationchange/canplay/playing (8 s); umbral 5 s; al cerrar cerca del final guarda 0; JS de cierre nativo guarda 0 si terminó.

## 34. Titan TV para Roku 1.0.1 – 2026-12-14
- Petición: versión de Titan TV (la más reciente, 2.0.28) para Roku, con su propio enlace de descarga que diga «Roku».
- Ubicación: `roku/TitanTV-Roku/` en la rama `codex/titan-tv-v2.0.3`. Base: el canal BrightScript de MagisTV (`magistv-roku`), porque la app Tauri/React de Titan no corre en Roku.
- Estilo Titan (AMOLED negro, `#0A0A0A` barra lateral, foco `#004A77`, acento `#A8C7FA`), icono y splash generados desde `desktop/TitanTV/public/titan.svg`.
- Nuevo respecto a MagisTV Roku: sección **Inicio** (Seguir viendo con barra de progreso, Vistos recientemente, Mis favoritos, Estrenos/Series nuevas por `added`/`last_modified` de Xtream, Recomendado/Series/Canales para hoy con selección diaria); **seguir donde se dejó** (`SS_SaveResumePoint` cada 15 s y al cambiar/cerrar, `content.PlayStart`, tecla Repetir = desde el inicio); registro `TitanTV` con migración de fuentes/favoritos desde `MagisTV`; historial 20 y seguir viendo 25 (el registro de Roku tiene 16 KB).
- Publicación: `.github/workflows/titan-tv-roku.yml` (al subir cambios en `roku/TitanTV-Roku/**`): comprueba con `brighterscript`, empaqueta con el manifest en la raíz y publica en la etiqueta fija `titan-tv-roku` (no «latest»). Enlace fijo: https://github.com/BlasterG10/Blaster-TV/releases/download/titan-tv-roku/TitanTV-Roku.zip
- Verificación: `npx bsc` sin errores (detectó `pos`, palabra reservada, y una variable con el nombre de una función). No probado en un Roku real; si falla, pedir `telnet IP 8085`.
- **1.0.2 (2026-12-14):** en un Roku TCL con la cuenta Xtream liontv.es (11.401 canales) Inicio se quedaba en «Cargando tus fuentes...»: Inicio pedía todas las películas Xtream al abrir y el Roku se colgaba con el catálogo enorme. Inicio ya no carga películas (solo usa las que ya se abrieron en «Películas»); películas y series Xtream se limitan a las 6.000 más recientes (1.0.3) (`XC_KeepNewest`, también al leer la copia guardada).
- **1.0.3 (2026-12-14):** presentación animada del logo como en Windows/Android (`components/IntroScreen.xml`, generada por `roku/TitanTV-Roku/tools/generar-intro.py` desde `titan.svg` y la fuente Audiowide): capas PNG + un solo nodo `Animation` con fotogramas clave (rebotes eBack/eElastic muestreados), sin código por fotograma. Mientras dura, `m.global.introRunning` hace que `LoaderTask` espere antes de entregar resultados (máx. 8 s) para que no se congele; cualquier tecla la salta; `introGuard` de 7 s por seguridad. El usuario reportó que con 1.0.1 el control dejaba de responder (hilo de pantalla bloqueado por el catálogo de películas).
- **1.0.4 (2026-12-14):** canales en vivo daban «There was an error in the HTTP response... malformed HTTP headers» (liontv.es). Ahora, como Titan en Fire TV: Xtream en vivo se pide primero como `.ts` continuo, luego `.m3u8` (HLS) y luego sin extensión; cambio automático si hay error o si tarda más de 10 s (`stallTimer`); la forma que funciona se recuerda por fuente (`variant_<sourceId>` en el registro); User-Agent VLC en `HttpHeaders`; certificados https. «AHORA» de la guía ya no se corta.
- **1.0.5 (2026-12-14):** el usuario reporta que la app se sigue colgando y «Atrás» no responde; quiere que sea 100 % fluida como en Android. Cambios: todas las peticiones de red con tiempo máximo (`XC_GetTimed`/`XC_GetFileTimed`, async + `wait`; antes `GetToString` sin límite podía dejar tareas colgadas ocupando los 3 huecos); la guía EPG va en su propia fila (1 a la vez, descarta peticiones viejas); vistas de TV en vivo/Películas/Series agrupadas una sola vez y guardadas (`m.viewCache`), y solo se rehacen si cambian datos de esa sección; refrescar descripciones solo en las filas visibles (±12); el reproductor recibe 200 elementos alrededor del elegido (antes hasta 1.500); elementos Xtream con menos campos para que pasar el catálogo de la tarea a la pantalla sea más rápido. Pendiente si sigue lento: mover el catálogo entero a una tarea permanente y pasar a la pantalla solo la categoría visible.
- **1.0.6 (2026-12-14):** vídeo del usuario con 1.0.5 (cuenta tvprem.pro, 11.401 canales): Inicio congelado justo después de cargar los canales, el control no responde. Causa: el catálogo entero vivía en el hilo de pantalla (copiarlo desde la tarea, agruparlo, recorrerlo). Nueva arquitectura: `components/tasks/CatalogTask` (Task permanente con `wait` en un puerto) guarda todas las listas y arma las vistas (`BuildView`, `BuildHomeView`, búsqueda, favoritos); `LoaderTask` ya no devuelve listas, solo totales, y deja la copia en `cachefs:`; el catálogo la lee con `cmd:"load"`. La pantalla pide `view`/`category`/`episodes`/`find` con un `token` y recibe solo nombres de categorías y una página de ≤800 elementos. Peticiones en cola hasta `ready`. Utilidades compartidas en `source/Common.brs`. Películas/series Xtream: hasta 10.000 más recientes.
- **1.0.7 (2026-12-14):** vídeos del usuario con 1.0.6: (1) «TV en vivo» se quedaba en «Cargando...»; (2) capítulo de serie Xtream con «There was an error in the HTTP response». Cambios: el catálogo agrupa más rápido (Inicio solo busca las direcciones del historial/a medias/favoritos; agrupar categorías sin `AddToCategory`; favoritos por dirección; medido con el intérprete `@rokucommunity/brs`: Inicio 1.345→243 ms, TV en vivo 881→325 ms con 11.401 canales) y deja agrupadas las secciones en ratos libres (`wait(300)` + `m.pendingBuild`); sin `invalid` dentro de los AA que cruzan hilos; vigilancia: si la vista no llega en 8 s y `CatalogTask.state` ya no es `run`, se recrea el catálogo y se le reenvían fuentes y cargas. Películas/capítulos: se prueban 4 formas (UA VLC, UA de Roku, `.m3u8` HLS para Xtream, mp4) y el error muestra el código. Mensajes `[TitanTV]` en la consola (telnet 8085).
- **1.0.8 (2026-12-14):** «TEL | TELEMUNDO WASHINGTON» (tvprem.pro) falla en las 3 formas con error HTTP; el mensaje cortaba el código. Ahora: 5 formas en vivo (también HLS y .ts con el User-Agent de Roku); mensaje de error grande con código, tipo y `dbgmsg` de `errorInfo`; tras fallar, el reproductor consulta la cuenta Xtream (`XC_Login` devuelve status, active_cons, max_connections, allowed_output_formats) y explica: cuenta en uso en otro equipo, cuenta inactiva, o proveedor sin salida m3u8 (Roku no reproduce bien .ts suelto en vivo; necesita HLS). Hipótesis principal pendiente de confirmar: límite de conexiones (Fire TV abierto a la vez) o m3u8 no permitido.
