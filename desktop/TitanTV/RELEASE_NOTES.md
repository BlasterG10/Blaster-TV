# Titan TV 2.0.11

- **Corregido "app no instalada" en Fire TV.** El APK vuelve a la configuración de la 2.0.2, la última que se instaló en el Fire TV: firma solo v2 (sin v1/v3), minSdk 24 (requisito de Tauri) y librerías nativas sin comprimir.
- Se mantiene la clave estable `android/titan-release.jks`, así que las próximas versiones se instalan encima sin desinstalar.
- APK universal: arm64-v8a, armeabi-v7a, x86 y x86_64.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk
