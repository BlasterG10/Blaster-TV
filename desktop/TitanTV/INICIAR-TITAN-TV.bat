@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Titan TV - modo desarrollo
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
echo Abriendo Titan TV - la primera compilacion tarda unos minutos...
call npx tauri dev
if errorlevel 1 goto :fallo
pause
exit /b 0

:fallo
echo.
echo   Algo fallo. Lee el mensaje de arriba o haz una foto de esta ventana.
echo.
pause
exit /b 1
