// Ajusta el proyecto Android generado por `tauri android init`:
//  - permite HTTP (muchos servidores IPTV no usan HTTPS) y el proxy local 127.0.0.1
//  - aparece en el lanzador de Android TV / Fire TV y no exige pantalla táctil
//  - mantiene la pantalla encendida y soporta mandos (leanback)
const fs = require("fs");
const path = require("path");

const manifest = path.join(__dirname, "..", "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml");
if (!fs.existsSync(manifest)) {
  console.error("No existe " + manifest + "\nEjecuta antes: npm run android:init");
  process.exit(1);
}
let x = fs.readFileSync(manifest, "utf8");

if (x.includes("usesCleartextTraffic")) {
  x = x.replace(/android:usesCleartextTraffic="[^"]*"/, 'android:usesCleartextTraffic="true"');
} else {
  x = x.replace("<application", '<application android:usesCleartextTraffic="true"');
}
if (!x.includes("android:banner")) x = x.replace("<application", '<application android:banner="@mipmap/ic_launcher"');

if (!x.includes("android.software.leanback")) {
  x = x.replace(
    /<application/,
    '<uses-feature android:name="android.software.leanback" android:required="false" />\n    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n    <application',
  );
}
if (!x.includes("LEANBACK_LAUNCHER")) {
  x = x.replace(
    '<category android:name="android.intent.category.LAUNCHER" />',
    '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />',
  );
}
fs.writeFileSync(manifest, x);
console.log("AndroidManifest.xml ajustado para Titan TV (HTTP, Fire TV / Android TV).");

// Firma de distribución estable: TODAS las versiones se firman con la misma clave
// (android/titan-release.jks). Si cada compilación usara la clave de depuración del
// servidor de CI, Android rechazaría instalar una versión encima de otra por conflicto
// de firma ("App not installed"). Las credenciales se pueden sobrescribir con variables
// de entorno, pero por defecto usan la del repositorio para que CI y equipo local coincidan.
const gradle = path.join(__dirname, "..", "src-tauri", "gen", "android", "app", "build.gradle.kts");
if (fs.existsSync(gradle)) {
  let g = fs.readFileSync(gradle, "utf8");
  if (!g.includes("titan-release-signing")) {
    const keystore = path.join(__dirname, "..", "android", "titan-release.jks").replace(/\\/g, "/");
    g = g.replace(
      /buildTypes\s*\{/,
      `signingConfigs {
        // titan-release-signing
        create("titan") {
            storeFile = file("${keystore}")
            storePassword = System.getenv("TITAN_ANDROID_STORE_PASSWORD") ?: "titan-tv-2026"
            keyAlias = System.getenv("TITAN_ANDROID_KEY_ALIAS") ?: "titan"
            keyPassword = System.getenv("TITAN_ANDROID_KEY_PASSWORD") ?: "titan-tv-2026"
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
    buildTypes {`,
    );
    g = g.replace(
      /getByName\("release"\)\s*\{/,
      'getByName("release") {\n            signingConfig = signingConfigs.getByName("titan")\n            manifestPlaceholders["usesCleartextTraffic"] = "true"',
    );
  }
  if (!/enableV3Signing\s*=\s*true/.test(g)) {
    g = g.replace(/(enableV2Signing\s*=\s*true)/, "$1\n            enableV3Signing = true");
  }
  g = g.replace(/minSdk\s*=\s*\d+/, "minSdk = 21");
  if (!g.includes("useLegacyPackaging")) {
    g = g.replace(/(\n\s*buildTypes\s*\{)/, "\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }\n    }\n$1");
  }
  if (!g.includes('useVersion("2.8.7")')) {
    g = g.replace(
      /(\n\s*dependencies\s*\{)/,
      '\nconfigurations.all {\n    resolutionStrategy.eachDependency {\n        if (requested.group == "androidx.lifecycle") {\n            useVersion("2.8.7")\n        }\n    }\n}\n$1',
    );
  }
  fs.writeFileSync(gradle, g);
  console.log("build.gradle.kts: firma estable v1+v2+v3, APK instalable desde Android 5.0 (minSdk 21) y librerías nativas compatibles.");
}


// MainActivity: el mando del Fire TV / Android TV.
// Al crearse el WebView se le da el foco de Android (si no, las flechas del mando no llegan a la
// página), se quita el recuadro blanco de foco de Android y se registran las teclas en logcat
// (etiqueta TitanKeys) para poder diagnosticar con FIRETV-PRUEBA.bat.
function findFiles(dir, re, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findFiles(p, re, out);
    else if (re.test(e.name)) out.push(p);
  }
  return out;
}
const javaRoot = path.join(__dirname, "..", "src-tauri", "gen", "android", "app", "src", "main", "java");
const ktFiles = findFiles(javaRoot, /\.kt$/);
const mainKt = ktFiles.find((f) => /MainActivity\.kt$/.test(f));
const wryKt = ktFiles.find((f) => fs.readFileSync(f, "utf8").includes("class WryActivity"));
if (mainKt) {
  const pkg = (fs.readFileSync(mainKt, "utf8").match(/^package\s+([\w.]+)/m) || [])[1] || "com.titantv.app";
  let hook = "";
  const m = wryKt && fs.readFileSync(wryKt, "utf8").match(/open\s+fun\s+onWebViewCreate\s*\(\s*(\w+)\s*:\s*([\w.]+)\s*\)/);
  if (m) {
    const [, name, type] = m;
    hook = `
    override fun onWebViewCreate(${name}: ${type}) {
        ${name}.isFocusable = true
        ${name}.isFocusableInTouchMode = true
        if (Build.VERSION.SDK_INT >= 26) ${name}.defaultFocusHighlightEnabled = false
        ${name}.requestFocus()
        web = ${name}
    }
`;
  } else console.warn("Aviso: no se encontró onWebViewCreate en WryActivity; se omite el foco del WebView.");
  const kt = `package ${pkg}

// titan-main-activity (generado por scripts/patch-android.cjs)
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
    private var web: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
    }
${hook}
    override fun onResume() {
        super.onResume()
        web?.requestFocus()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Normalizar teclas multimedia del mando antes de que el WebView/Android las consuma.
        val remoteKey = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_BUTTON_A -> "Select"
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
            KeyEvent.KEYCODE_MEDIA_PLAY -> "MediaPlay"
            KeyEvent.KEYCODE_MEDIA_PAUSE -> "MediaPause"
            KeyEvent.KEYCODE_MEDIA_REWIND -> "MediaRewind"
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "MediaFastForward"
            KeyEvent.KEYCODE_MEDIA_STOP -> "MediaStop"
            KeyEvent.KEYCODE_MEDIA_NEXT -> "MediaNextTrack"
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "MediaPreviousTrack"
            KeyEvent.KEYCODE_CHANNEL_UP -> "ChannelUp"
            KeyEvent.KEYCODE_CHANNEL_DOWN -> "ChannelDown"
            KeyEvent.KEYCODE_GUIDE -> "Guide"
            KeyEvent.KEYCODE_MENU -> "Menu"
            else -> null
        }
        if (remoteKey != null) {
            if (event.action == KeyEvent.ACTION_DOWN && (event.repeatCount == 0 || remoteKey == "ChannelUp" || remoteKey == "ChannelDown")) {
                web?.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown', {key: '$remoteKey', bubbles: true, cancelable: true}))", null)
            }
            return true
        }
        // Si el foco se fue a otra vista, devolverlo al WebView antes de entregar la tecla.
        val w = web
        if (w != null && event.action == KeyEvent.ACTION_DOWN && !w.hasFocus()) w.requestFocus()
        val handled = super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            Log.i("TitanKeys", "tecla=" + event.keyCode + " manejada=" + handled + " foco=" + (currentFocus?.javaClass?.simpleName ?: "ninguno") + " webviewFoco=" + (w?.hasFocus() ?: false))
        }
        return handled
    }
}
`;
  fs.writeFileSync(mainKt, kt);
  console.log("MainActivity.kt: foco del WebView para el mando" + (m ? "" : " (sin onWebViewCreate)") + ".");
}
