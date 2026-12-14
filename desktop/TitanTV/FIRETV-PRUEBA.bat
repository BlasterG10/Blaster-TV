@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
title Titan TV - prueba en el Fire TV
cd /d "%~dp0"
echo ============================================================
echo   Titan TV - prueba del mando en el Fire TV (por Wi-Fi)
echo ============================================================
echo.
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
if not exist "%ADB%" (
  echo [X] No se encontro adb en "%ADB%"
  goto :fallo
)

rem --- IP del Fire TV: se pide una vez y se guarda en firetv-ip.txt ------------
set "IP="
if exist "firetv-ip.txt" set /p IP=<"firetv-ip.txt"
if not defined IP (
  echo En el Fire TV: Configuracion - Mi Fire TV - Opciones para desarrolladores
  echo   - activa "Depuracion ADB".
  echo La IP esta en: Configuracion - Mi Fire TV - Acerca de - Red.
  echo.
  set /p IP=Escribe la IP del Fire TV y pulsa Enter:
  >"firetv-ip.txt" echo !IP!
)
echo Conectando con %IP% ...
echo Si en la TV aparece "Permitir depuracion USB", marca "Permitir siempre" y acepta.
"%ADB%" disconnect >nul 2>nul
set "ESTADO="
for /l %%I in (1,1,20) do (
  if not "!ESTADO!"=="device" (
    "%ADB%" connect %IP%:5555 >nul 2>nul
    set "ESTADO="
    for /f "delims=" %%S in ('"%ADB%" -s %IP%:5555 get-state 2^>nul') do set "ESTADO=%%S"
    if not "!ESTADO!"=="device" timeout /t 3 /nobreak >nul
  )
)
if not "%ESTADO%"=="device" (
  echo.
  echo [X] No se pudo conectar con el Fire TV en %IP%.
  echo     1. En el Fire TV: Configuracion - Mi Fire TV - Opciones para desarrolladores
  echo        - activa "Depuracion ADB".
  echo     2. Comprueba la IP en: Mi Fire TV - Acerca de - Red. Si cambio, borra firetv-ip.txt.
  echo     3. Si salio el aviso en la TV, acepta "Permitir siempre".
  goto :fallo
)
echo Conectado.
set "D=%ADB% -s %IP%:5555"

if exist diag rmdir /s /q diag
mkdir diag
echo Recogiendo datos del equipo...
%D% shell getprop ro.product.model > diag\modelo.txt
%D% shell getprop ro.build.version.release >> diag\modelo.txt
%D% shell dumpsys webviewupdate > diag\webview.txt
%D% shell dumpsys package com.titantv.app > diag\titan-paquete.txt

if exist "TitanTV-android-firetv.apk" if not "%~1"=="sininstalar" (
  echo Instalando TitanTV-android-firetv.apk en el Fire TV...
  %D% install -r "TitanTV-android-firetv.apk" > diag\instalar.txt 2>&1
  type diag\instalar.txt
)

echo Abriendo Titan TV...
%D% logcat -c
%D% shell am force-stop com.titantv.app
%D% shell monkey -p com.titantv.app -c android.intent.category.LEANBACK_LAUNCHER 1 >nul 2>nul
timeout /t 12 /nobreak >nul
%D% exec-out screencap -p > diag\00-inicio.png

rem --- Pulsaciones del mando: 19 arriba, 20 abajo, 21 izquierda, 22 derecha, 23 OK, 4 atras
set N=0
for %%K in (20 20 20 22 20 21 21 20 23) do (
  set /a N+=1
  %D% shell input keyevent %%K
  timeout /t 2 /nobreak >nul
  %D% exec-out screencap -p > "diag\!N!-tecla-%%K.png"
)
%D% shell dumpsys window windows > diag\ventanas.txt
%D% logcat -d > diag\logcat.txt
echo.
echo ============================================================
echo   LISTO. Resultados en la carpeta "diag".
echo ============================================================
timeout /t 5 >nul
exit /b 0

:fallo
echo.
pause
exit /b 1
