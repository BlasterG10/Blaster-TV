# Titan TV 2.0.8

- Reproducción más fluida en Windows y Android/Fire TV: búfer HLS mayor, ajuste de calidad rápido al subir y lento al bajar, y recuperación automática de huecos sin pausar la imagen.
- mpegts.js persigue la latencia del directo acelerando 1.15× (sin saltos) y el VOD en TS usa peticiones por rango para saltar y reanudar.
- La interfaz deja de redibujarse varias veces por segundo con la barra oculta y el listener del mando/teclado se registra una sola vez: menos tirones en Fire TV / Android.
- Migra el estado persistido sin descartar cuentas Xtream, contraseñas, favoritos, historial, grupos ni ajustes.
- Conserva el identificador de aplicación de Tauri y la clave de almacenamiento para actualizar una instalación existente.

Instalador Windows: `releases/TitanTV-2.0.8-Windows-x64-setup.exe`.
