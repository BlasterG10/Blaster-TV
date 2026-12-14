@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Titan TV - crear APK para Android / Fire TV
cd /d "%~dp0"
echo ============================================================
echo   Titan TV - crear APK para Android y Fire TV
echo   (la primera vez tarda 10-20 minutos, luego mucho menos)
echo ============================================================
echo.

rem --- Node.js -----------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [X] Falta Node.js. Instala la version LTS desde https://nodejs.org
  goto :fallo
)

rem --- Rust --------------------------------------------------------------
where cargo >nul 2>nul
if errorlevel 1 if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul
if errorlevel 1 (
  echo [X] Falta Rust. Instalalo desde https://rustup.rs y vuelve a abrir este archivo.
  goto :fallo
)

rem --- Android SDK -------------------------------------------------------
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not exist "%ANDROID_HOME%\platform-tools" (
  echo [X] No se encontro el SDK de Android en "%ANDROID_HOME%".
  echo     Abre Android Studio una vez para que lo instale.
  goto :fallo
)

rem --- NDK: se usa la version mas reciente instalada ---------------------
if not defined NDK_HOME for /d %%D in ("%ANDROID_HOME%\ndk\*") do set "NDK_HOME=%%~fD"
if not defined NDK_HOME (
  echo [X] Falta el NDK de Android.
  echo     En Android Studio: Settings - Languages and Frameworks - Android SDK
  echo     - pestana SDK Tools - marca "NDK [Side by side]" - Apply.
  goto :fallo
)
if not exist "%NDK_HOME%" (
  echo [X] La carpeta del NDK no existe: "%NDK_HOME%"
  goto :fallo
)

rem --- Java: el que trae Android Studio ----------------------------------
if not defined JAVA_HOME if exist "C:\Program Files\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
if not defined JAVA_HOME (
  echo [X] No se encontro Java. Instala Android Studio en la carpeta por defecto.
  goto :fallo
)

echo SDK : %ANDROID_HOME%
echo NDK : %NDK_HOME%
echo Java: %JAVA_HOME%
echo.

echo [1/5] Preparando Rust para Android...
call rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
if errorlevel 1 goto :fallo

echo [2/5] Instalando dependencias...
call npm install
if errorlevel 1 goto :fallo

if not exist "src-tauri\gen\android" (
  echo [3/5] Creando el proyecto Android, solo la primera vez...
  call npx tauri android init
  if errorlevel 1 goto :fallo
) else (
  echo [3/5] Proyecto Android ya creado.
)

echo [4/5] Ajustando para Fire TV / Android TV...
call node scripts\patch-android.cjs
if errorlevel 1 goto :fallo

echo [5/5] Compilando el APK optimizado...
call npx tauri android build --apk --target aarch64 armv7 i686 x86_64
if errorlevel 1 goto :fallo

set "APK=src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
if not exist "%APK%" (
  echo [X] No aparecio el APK en "%APK%"
  goto :fallo
)
copy /y "%APK%" "TitanTV-android-firetv.apk" >nul

echo.
echo ============================================================
echo   LISTO. APK para Fire TV / Android:
echo   %~dp0TitanTV-android-firetv.apk
echo ============================================================
explorer /select,"%~dp0TitanTV-android-firetv.apk"
echo.
pause
exit /b 0

:fallo
echo.
echo ------------------------------------------------------------
echo   No se pudo crear el APK. Lee el mensaje de arriba
echo   o haz una foto de esta ventana y pasamela.
echo ------------------------------------------------------------
echo.
pause
exit /b 1
