# Titan TV 2.0.12

- **Arreglado el control remoto del Fire TV.** En las versiones compiladas en GitHub el WebView nunca recibía el foco, así que las flechas no llegaban a la app. Ahora el foco se da siempre al arrancar y al volver a la app, y el botón OK pulsa directamente botones y tarjetas.
- **Reproductor nativo en Android / Fire TV (Media3 ExoPlayer), el mismo motor que Magis TV Alpha.** Los canales en directo Xtream se piden como flujo .ts continuo y con búfer inicial corto, para que arranquen tan rápido como en Magis.
- En el reproductor: ↑/↓ (o CH+/CH−) cambia de canal, OK muestra el nombre, Atrás vuelve. En películas y series: ←/→ adelanta o atrasa 10 s, OK pausa.
- **Nueva presentación animada del logo al abrir la app** (se salta con cualquier botón) y logotipo "TITAN TV" con la letra Audiowide y degradado del logo.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk
