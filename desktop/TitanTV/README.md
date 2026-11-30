# Titan TV

Reproductor IPTV para **Windows** y **Android** (teléfono, Android TV y Fire TV), creado a partir de las funciones de MagisTV y con la interfaz visual de [TeleDrive](https://github.com/senapati484/teledrive) (tema AMOLED, barra lateral de "píldoras", navegación inferior en móvil).

Proyecto **limpio**: no trae listas M3U, canales ni credenciales. Cada usuario añade sus propias fuentes.

## Funciones

| Área | Qué incluye |
|---|---|
| Fuentes | Xtream Codes (usuario/contraseña), M3U por URL, M3U desde archivo, Jellyfin. Un enlace `get.php?username=…` pegado como M3U se convierte solo en cuenta Xtream. |
| TV en vivo | Categorías, filtro, favoritos, números de canal, guía "ahora / a continuación" (XMLTV, también `.gz`, o `get_short_epg` de Xtream), zapping con ↑/↓ y RePág/AvPág. |
| Inicio | Portada rotativa con destacados del día, filas de canales en vivo por categoría, "Recomendado para hoy", estrenos, mejor valoradas, series nuevas y filas por categoría (cambian cada día). Las filas se cargan al acercarse para que el Fire TV vaya fluido. |
| Películas y series | Cuadrícula de pósteres, categorías, orden A–Z o por año, ficha con temporadas y episodios, "Continuar viendo", siguiente episodio automático. |
| Fichas | OMDb para películas (clave opcional en Ajustes) y TVmaze para series, como en MagisTV. |
| Reproductor | Arranque rápido: los canales Xtream se piden como flujo .ts continuo (sin esperar lista ni segmentos), hls.js y mpegts.js ajustados para Fire TV (menos memoria, sin búfer previo), cambio de motor si uno tarda más de 6–10 s, recuerda el motor que funciona con cada fuente, anticongelamiento (salta huecos del búfer o reconecta sola) e indicador "⚡ Arrancó en X s"; hls.js, mpegts.js y vídeo nativo con cambio automático de motor si uno falla; reanuda donde lo dejaste; en Windows botón **Abrir en VLC** para códecs no soportados. |
| Pantalla | Detecta el equipo (PC, teléfono, tableta, Fire TV/Android TV) y su tamaño: en TV agranda la interfaz para verla de lejos. El vídeo en **Automático** rellena la pantalla si la proporción coincide (16:9 en TV o monitor) y lo muestra completo si no (teléfono vertical, 4:3). Botón **Ajustar pantalla** (o tecla A) para cambiar: Automático → Ajustar → Rellenar → Estirar → 16:9 → 4:3; se recuerda en cada equipo y también está en Ajustes. |
| Mando a distancia | Navegación con flechas pensada para Fire TV: ↑/↓ van a la fila siguiente sin saltar a la barra lateral, ←/→ cruzan entre barra lateral, categorías y canales recordando dónde estabas, desplazamiento instantáneo (sin tirones), foco grande siempre visible en la TV, al cerrar el reproductor o una ficha vuelves a la misma tarjeta/canal, en TV en vivo las categorías se muestran como columna. Atrás cierra reproductor/fichas con una sola pulsación. El APK aparece en el lanzador de Fire TV / Android TV. |
| Red | Proxy local en Rust (127.0.0.1 + token aleatorio) que quita las restricciones CORS, envía User-Agent tipo VLC, respeta `#EXTVLCOPT` / `|User-Agent=` y reescribe las listas HLS tras redirecciones. |

| Copia de seguridad | Ajustes → **Cuentas y copia de seguridad**: crea un código cifrado (AES-256 + PIN) con cuentas, favoritos y grupos para reinstalar o pasar a otro equipo sin perder credenciales; restaurar no duplica cuentas. **Recibir desde el teléfono**: el televisor muestra `http://IP:8765` y un PIN; en el navegador del móvil se escribe la cuenta (o se pega un código de copia) y llega a la TV sin usar el mando. |

Los datos (fuentes, favoritos, historial) se guardan sólo en el dispositivo. La sesión de Jellyfin no se guarda salvo que marques "Recordar sesión".

## Qué se aprovechó del código de MagisTV

Tomado de las ramas de `BlasterG10/Blaster-TV` (`codex/2026-11-16-magis-public-catalog`, `guia-y-cristal`, `magistv-roku`):

| De Magis | En Titan TV |
|---|---|
| `Services/MediaKindClassifier.cs` | `src/lib/classify.ts`: detecta películas y episodios en listas M3U (`/movie/`, `/series/`, `.mp4/.mkv`, `S01E02`, `S1 E2`, `T1E2`, `1x02`). |
| `Services/CountryResolver.cs` | `src/lib/classify.ts`: país de cada canal (más códigos MX, AR, CO…). |
| Varias fuentes cargadas a la vez | "Todas las fuentes" en el selector de fuente activa: combina listas y cuentas en un solo catálogo. |
| `XtreamClient.cs` | Categorías de respaldo (`category_name`, "Categoría N" o país). |
| `XmlTvService.cs` | Guías XMLTV comprimidas `.gz`. |
| `PlayerGuideWindow` | Guía dentro del reproductor en TV en vivo: botón de guía, tecla G, u OK/← con la barra oculta: filtro por categoría, escribir para buscar, "AHORA". |
| `PlayerControlsWindow` | ±15 s, RePág/AvPág para cambiar de canal, F/F11 pantalla completa. |
| Roku (`VideoScreen`, `LoaderTask`) | ←/→ −15 s/+30 s, ◀◀/▶▶ ±60 s, pegar enlace `get.php` en el campo servidor, usar la última copia guardada si no hay conexión. |

La interfaz visual es la de la primera versión de Titan TV; la lógica para agrupar por país/servidor y "Mis grupos" está en `src/lib/grouping.ts` por si se quiere mostrar más adelante.

No se trajeron (a propósito, para que el proyecto esté limpio): las listas públicas (`PublicPlaylists.cs`), el catálogo de archive.org ni ninguna URL M3U. Tampoco las descargas ni el efecto cristal de WPF (la interfaz es la de TeleDrive).

## Probar en PC (Windows)

Requisitos una sola vez: [Node.js LTS](https://nodejs.org) y [Rust](https://rustup.rs) (con "Desktop development with C++" de Visual Studio Build Tools, que el instalador de Rust ofrece).

- **Doble clic en `INICIAR-TITAN-TV.bat`** → instala dependencias y abre la app en modo desarrollo.
- **`CREAR-INSTALADOR-WINDOWS.bat`** → genera `Titan TV_2.0.10_x64-setup.exe` en `src-tauri\target\release\bundle\nsis\`.

## Probar en Android / Fire TV

Opción A — en tu PC con Android Studio (SDK + NDK "Side by side" instalados): doble clic en **`CREAR-APK-ANDROID.bat`**. El APK queda en `src-tauri\gen\android\app\build\outputs\apk\`. Para Fire TV usa el de `arm` (armv7) o el universal.

Opción B — sin instalar nada: sube la carpeta a tu repositorio de GitHub y en la pestaña **Actions → Compilar Titan TV → Run workflow**. Al terminar descargas `TitanTV-Windows` (instalador .exe) y `TitanTV-Android` (APK).

El APK se firma con una clave de distribución estable (`android/titan-release.jks`), así que cada versión se instala encima de la anterior sin conflicto de firma, listo para archivo, `adb install` o Downloader. Si vienes de una versión antigua firmada con otra clave (2.0.8 o anterior), desinstala esa versión una sola vez; a partir de aquí las actualizaciones se instalan directamente. Para publicar en una tienda usa tu propia clave.

Para que un código de Downloader siempre descargue la APK más reciente, apunta su destino a:
`https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk`

## Desarrollo

```bash
npm install
npm run dev          # interfaz en el navegador (sin proxy: el servidor debe permitir CORS)
npm run tauri dev    # app de escritorio completa
npm run build        # compila la interfaz
cd src-tauri && cargo test   # pruebas del proxy
```

Estructura:

```
src/
  lib/            net (proxy), m3u, xtream, jellyfin, epg, metadata (OMDb/TVmaze), spatialNav
  stores/         estado (fuentes, favoritos, historial, ajustes) y guía
  components/     layout estilo TeleDrive, reproductor, tarjetas, ficha de detalle
  pages/          Inicio, TV en vivo, Películas, Series, Favoritos, Buscar, Fuentes, Ajustes
src-tauri/
  src/proxy.rs    proxy local CORS + reescritura HLS
  src/lib.rs      comandos: proxy_info, open_in_vlc
scripts/patch-android.cjs   HTTP permitido + lanzador Fire TV/Android TV
.github/workflows/build.yml Windows .exe + Android .apk
```


## Actualizaciones y conservación de datos

El instalador de Windows mantiene el mismo identificador de aplicación (`com.titantv.app`) y actualiza la instalación existente. Titan TV conserva sus datos de usuario fuera de la carpeta del programa. La clave de almacenamiento `titan-tv` se mantiene estable y las migraciones de Zustand preservan las fuentes completas (incluidas las credenciales Xtream), favoritos, historial, ajustes y grupos al actualizar. No cambies el identificador ni la clave de almacenamiento sin añadir una migración equivalente.

Para mover las cuentas a otro equipo, usa Ajustes → Cuentas y copia de seguridad; las credenciales no se incluyen en el instalador ni se publican en el repositorio.
## Seguridad

- **Copias cifradas:** AES-256-GCM con clave derivada del PIN (PBKDF2-SHA256, 310 000 iteraciones). Sin el PIN el código no revela nada y cualquier modificación se detecta. Al restaurar se valida cada campo (sólo enlaces http/https, longitudes máximas) y se descarta lo demás.
- **Recibir desde el teléfono:** servidor temporal sólo mientras la pantalla está abierta (máx. 10 min), PIN aleatorio de 6 cifras comparado en tiempo constante, se cierra tras 5 PIN incorrectos, límites de tamaño, sin CORS y con cabeceras de seguridad. Funciona sólo en tu red local (en Windows, el cortafuegos pedirá permiso la primera vez: elige "Redes privadas").
- **Política de contenido (CSP):** la app sólo ejecuta su propio código; textos o enlaces de listas maliciosas no pueden inyectar scripts.
- **Proxy local:** sólo en 127.0.0.1 con token aleatorio, límites de cabeceras, no se puede llamar a sí mismo y sólo acepta http/https.
- **VLC:** sólo se le pasan enlaces http/https (una lista no puede inyectar opciones de VLC).

## Limitaciones conocidas

- El reproductor usa el motor del sistema (WebView2 en Windows, Chromium WebView en Android). H.264/AAC funcionan; HEVC/H.265, AC3/E-AC3 y algunos MKV pueden no reproducirse. En Windows usa "Abrir en VLC"; en Jellyfin el servidor transcodifica automáticamente.
- Guías XMLTV muy grandes (>100 MB) pueden tardar en dispositivos lentos; sólo se guardan las próximas 12 horas.

## Licencia

GPL-3.0-or-later, porque reutiliza el diseño y componentes de TeleDrive (GPL-3.0). Si distribuyes Titan TV debes publicar también su código fuente.

Titan TV es un reproductor: no incluye ni distribuye contenido. Usa sólo listas y servicios que tengas derecho a ver.
