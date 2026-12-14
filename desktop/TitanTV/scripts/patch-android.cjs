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
// Actualizador integrado: instalar el APK de una versión nueva con PackageInstaller.
if (!x.includes("REQUEST_INSTALL_PACKAGES")) {
  x = x.replace(/<application/, '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application');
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
            // Igual que 2.0.2 (la última que instaló en el Fire TV): solo firma v2.
            enableV1Signing = false
            enableV2Signing = true
            enableV3Signing = false
        }
    }
    buildTypes {`,
    );
    g = g.replace(
      /getByName\("release"\)\s*\{/,
      'getByName("release") {\n            signingConfig = signingConfigs.getByName("titan")\n            manifestPlaceholders["usesCleartextTraffic"] = "true"',
    );
  }
  // Fire OS: minSdk 24 (requisito de Tauri) y librerías nativas sin comprimir, como en 2.0.2.
  g = g.replace(/minSdk\s*=\s*\d+/, "minSdk = 24");
  if (!g.includes('useVersion("2.8.7")')) {
    g = g.replace(
      /(\n\s*dependencies\s*\{)/,
      '\nconfigurations.all {\n    resolutionStrategy.eachDependency {\n        if (requested.group == "androidx.lifecycle") {\n            useVersion("2.8.7")\n        }\n    }\n}\n$1',
    );
  }
  fs.writeFileSync(gradle, g);
  console.log("build.gradle.kts: firma estable v2, minSdk 24 (igual que 2.0.2, compatible con Fire TV).");
}


// Reproductor nativo Media3 (ExoPlayer), el mismo motor que usa Magis TV Alpha.
if (fs.existsSync(gradle)) {
  let g = fs.readFileSync(gradle, "utf8");
  if (!g.includes("androidx.media3:media3-exoplayer")) {
    g = g.replace(
      /\ndependencies\s*\{/,
      `\ndependencies {
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-ui:1.5.1")`,
    );
    fs.writeFileSync(gradle, g);
    console.log("build.gradle.kts: reproductor nativo Media3 añadido.");
  }
  // 2.0.18: red compartida (OkHttp) para reutilizar conexiones entre canales.
  g = fs.readFileSync(gradle, "utf8");
  if (!g.includes("media3-datasource-okhttp")) {
    g = g.replace(/\ndependencies\s*\{/, `\ndependencies {\n    implementation("androidx.media3:media3-datasource-okhttp:1.5.1")`);
    fs.writeFileSync(gradle, g);
    console.log("build.gradle.kts: OkHttp para el reproductor añadido.");
  }
}
const proguard = path.join(__dirname, "..", "src-tauri", "gen", "android", "app", "proguard-rules.pro");
{
  const rule = "\n# titan-native\n-keep class **.TitanNativeBridge { *; }\n-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }\n";
  const cur = fs.existsSync(proguard) ? fs.readFileSync(proguard, "utf8") : "";
  if (!cur.includes("titan-native")) fs.writeFileSync(proguard, cur + rule);
}

// MainActivity (foco del WebView para el mando + puente del reproductor) y el reproductor nativo.
// Se copian desde android/kotlin: no dependen de que WryActivity.kt exista todavía, porque
// Tauri lo genera durante la compilación (en CI no existe al ejecutar este script).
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
const mainKt = findFiles(javaRoot, /^MainActivity\.kt$/)[0];
if (!mainKt) {
  console.error("No se encontró MainActivity.kt en " + javaRoot);
  process.exit(1);
}
const pkg = (fs.readFileSync(mainKt, "utf8").match(/^package\s+([\w.]+)/m) || [])[1] || "com.titantv.app";
const tplDir = path.join(__dirname, "..", "android", "kotlin");
for (const f of ["MainActivity.kt", "TitanNativeBridge.kt", "TitanPlayerActivity.kt", "TitanUpdater.kt", "TitanNet.kt", "TitanIcons.kt", "TitanSplash.kt"]) {
  const src = fs.readFileSync(path.join(tplDir, f), "utf8").replace(/__PKG__/g, pkg);
  fs.writeFileSync(path.join(path.dirname(mainKt), f), src);
}
// Letra del logotipo (Audiowide) para la presentación nativa del logo.
{
  const assets = path.join(__dirname, "..", "src-tauri", "gen", "android", "app", "src", "main", "assets");
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(__dirname, "..", "android", "assets", "titan_display.ttf"), path.join(assets, "titan_display.ttf"));
}
x = fs.readFileSync(manifest, "utf8");
if (!x.includes("TitanPlayerActivity")) {
  x = x.replace(
    "</application>",
    `    <activity android:name="${pkg}.TitanPlayerActivity" android:exported="false" android:launchMode="singleTop" android:theme="@android:style/Theme.Black.NoTitleBar.Fullscreen" android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|navigation|uiMode" />
    </application>`,
  );
  fs.writeFileSync(manifest, x);
}
console.log("MainActivity.kt + reproductor nativo (" + pkg + ") listos para el mando del Fire TV.");
