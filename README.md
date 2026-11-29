# MagisTV Alpha – APK para Android

Versión actual: **0.5** (audio automático en proyectores y TV boxes, sin pantalla verde en Fire TV, menos cortes, mejor calidad, inicio instantáneo).
No contiene credenciales: cada usuario inicia sesión con su propio servidor.

| Archivo | Para qué equipo |
|---|---|
| `MagisTV-Alpha-lite-0.4.apk` | Ligera (Media3). Cualquier Android, Fire TV o Android TV. |
| `MagisTV-Alpha-compat-0.4-armv7.apk` | Compatible (VLC), 32 bits. **Fire TV Stick** y la mayoría de TV boxes. |
| `MagisTV-Alpha-compat-0.4-arm64.apk` | Compatible (VLC), 64 bits. Teléfonos Android modernos. |

Los archivos con "0.2" en el nombre son la misma versión actual (se mantienen para que los códigos antiguos de Downloader sigan funcionando).

## Titan TV 2.0.2 (Android / Fire TV)

- `TitanTV-android-firetv.apk` → **siempre la última versión** (enlace fijo para Downloader):
  `https://github.com/BlasterG10/Blaster-TV/raw/apk-builds/TitanTV-android-firetv.apk`
- `TitanTV-2.0.2-android-firetv.apk` → copia de la versión 2.0.2 (universal: ARM 32/64 bits e Intel/AMD x86 32/64 bits).

Novedades 2.0: arranque de canales más rápido (TS primero, HLS de respaldo, cambio a los 6 s y recuerda el formato que funcionó), anticongelamiento, APK optimizado de 14 MB, Inicio nuevo con más filas y navegación con el mando del Fire TV corregida.
Novedades 2.0.2: **el mando del Fire TV funciona** (el WebView recibe el foco de Android al abrir la app; probado en Fire TV Stick 4K Max).
Novedades 2.0.1: **copia de seguridad cifrada de cuentas** (Ajustes → Cuentas y copia de seguridad), **recibir la cuenta desde el teléfono** sin usar el mando, aviso claro para canales H.265/HEVC y más seguridad.
Si tenías la 1.0.0, desinstálala una vez antes de instalar la 2.x (cambió la firma). La 2.0.1 se instala encima de la 2.0.0 sin perder nada.

## Titan TV 2.0.2 (Windows)

- `TitanTV-windows-x64-setup.exe` → **siempre la última versión** de Windows:
  `https://github.com/BlasterG10/Blaster-TV/raw/apk-builds/TitanTV-windows-x64-setup.exe`
- `TitanTV-2.0.2-windows-x64-setup.exe` → copia de la versión 2.0.2.

Para canales H.265/HEVC en Windows instala una vez la extensión gratuita «Extensiones de vídeo HEVC» (botón dentro de Titan TV cuando haga falta).
