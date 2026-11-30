# Titan TV 2.0.9

- Corregido el fallo de instalación en Fire TV / Android TV: todas las versiones se firman con una clave de distribución estable (`android/titan-release.jks`), en lugar de una clave de depuración distinta por compilación (que hacía que Android rechazara actualizar por conflicto de firma).
- APK universal arm64-v8a + armeabi-v7a, firmado v1 + v2.
- Si vienes de 2.0.8 o anterior, desinstala esa versión una sola vez; las siguientes actualizaciones se instalan directamente.
- Se mantienen las mejoras de reproducción fluida de 2.0.8 y se conserva `com.titantv.app` y los datos existentes.

Instalador Windows: `releases/TitanTV-2.0.9-Windows-x64-setup.exe`.
