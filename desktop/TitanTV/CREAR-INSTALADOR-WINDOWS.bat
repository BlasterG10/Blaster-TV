@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Titan TV - crear instalador de Windows
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [X] Falta Node.js. Instala la version LTS desde https://nodejs.org
  goto :fallo
)
where cargo >nul 2>nul
if errorlevel 1 if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul
if errorlevel 1 (
  echo [X] Falta Rust. Instalalo desde https://rustup.rs
  goto :fallo
)
echo Instalando dependencias...
call npm install
if errorlevel 1 goto :fallo
echo Compilando el instalador - tarda unos minutos...
call npx tauri build --bundles nsis
if errorlevel 1 goto :fallo
set "EXE="
for %%F in ("src-tauri\target\release\bundle\nsis\*_x64-setup.exe") do set "EXE=%%~fF"
if not defined EXE (
  echo [X] No aparecio el instalador en src-tauri\target\release\bundle\nsis
  goto :fallo
)
copy /y "%EXE%" "TitanTV-windows-x64-setup.exe" >nul
echo.
echo ============================================================
echo   LISTO. Instalador de Windows:
echo   %~dp0TitanTV-windows-x64-setup.exe
echo ============================================================
explorer /select,"%~dp0TitanTV-windows-x64-setup.exe"
pause
exit /b 0

:fallo
echo.
echo   Algo fallo. Lee el mensaje de arriba o haz una foto de esta ventana.
echo.
pause
exit /b 1
