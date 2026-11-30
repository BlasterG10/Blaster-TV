# Titan TV 2.0.10

- Corregido "Aplicación no instalada" en dispositivos Android/Fire TV antiguos: el APK ahora es compatible desde **Android 5.0 (API 21)** en lugar de exigir Android 7.0 (API 24).
- APK universal con las cuatro arquitecturas: **arm64-v8a, armeabi-v7a, x86 y x86_64** (Fire TV Stick, Android TV, cajas x86 y emuladores).
- Firma estable `android/titan-release.jks` con v1 + v2 + v3, y librerías nativas empaquetadas en modo legacy para máxima compatibilidad con instaladores antiguos.
- Se mantienen las mejoras de reproducción fluida de 2.0.8/2.0.9 y se conserva `com.titantv.app`.
- Si vienes de una versión anterior firmada con otra clave (2.0.8 o antes), desinstálala una sola vez.

Instalador Windows: `releases/TitanTV-2.0.10-Windows-x64-setup.exe`.
