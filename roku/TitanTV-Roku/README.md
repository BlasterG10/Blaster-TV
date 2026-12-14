# Titan TV para Roku

Canal de Roku (BrightScript + SceneGraph) con las funciones principales de Titan TV y su estilo
(tema AMOLED negro, barra lateral con píldoras y azul suave).

## Descargar

Enlace fijo, siempre con la última versión:

https://github.com/BlasterG10/Blaster-TV/releases/download/titan-tv-roku/TitanTV-Roku.zip

## Instalar (modo desarrollador)

1. En el navegador de la PC abre `http://IP_DE_TU_ROKU` y entra con `rokudev` y tu clave.
2. **Upload** → elige `TitanTV-Roku.zip` → **Install** (o **Replace** si ya había un canal de desarrollo).

O desde Windows: `.\instalar-en-roku.ps1 -RokuIp 192.168.1.50 -Password TU_CLAVE`.

Roku solo permite **un** canal de desarrollo a la vez: Titan TV reemplaza a MagisTV para Roku.
La primera vez se traen solas las fuentes y favoritos que tenías en MagisTV.

## Qué incluye

- **Inicio:** Seguir viendo (con barra de progreso), Vistos recientemente, Mis favoritos, Estrenos,
  Series nuevas, Recomendado para hoy, Series para hoy y Canales para hoy (cambian cada día).
- TV en vivo, Películas y Series por categoría; series con temporadas y episodios; siguiente episodio automático.
- **Sigue donde lo dejaste:** películas y capítulos retoman en el minuto exacto. Botón **Repetir** (flecha circular) para empezar desde el principio.
- Guía EPG (Xtream `get_short_epg` y XMLTV `url-tvg`), favoritos (✱), búsqueda.
- Fuentes: lista M3U por URL o cuenta Xtream (se puede pegar el enlace `get.php` completo).
- Caché de 6 h: sin conexión se usa la última copia guardada.

## Control remoto

| Dónde | Tecla | Acción |
|---|---|---|
| Listas | ◀ ▶ | Menú, categorías y contenido |
| Contenido | OK / ▶ | Reproducir (o abrir la serie) |
| Contenido | ✱ | Favorito |
| Fuentes | OK / ✱ dos veces | Activar-desactivar / eliminar |
| Reproductor | OK o ◀ (en vivo) | Guía de canales |
| Reproductor | ▲ ▼ | Canal anterior / siguiente |
| Reproductor | ◀ ▶ / ◀◀ ▶▶ | −15 s / +30 s / ±60 s |
| Reproductor | Repetir | Empezar desde el principio |
| Reproductor | Atrás | Ocultar barra; otra vez: salir |

## Límites propios de Roku

Listas M3U de más de 20 MB no se cargan (usa la cuenta Xtream), guías XMLTV de más de 12 MB se omiten,
cada categoría muestra hasta 1.500 elementos (el resto con Buscar). Sin descargas, sin copia de
seguridad cifrada ni Jellyfin por ahora.

## Depurar

`telnet IP_DE_TU_ROKU 8085` muestra el error exacto y la línea.
Antes de publicar, el código se comprueba con el compilador BrighterScript (`npx bsc`).
