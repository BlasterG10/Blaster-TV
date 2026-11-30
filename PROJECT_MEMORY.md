

## 11. Asistente local de configuración — 2026-11-14

- **Objetivo:** simplificar la configuración de OMDb y el primer inicio de la aplicación para Windows sin pedir al usuario que comparta su clave por chat.
- **Archivos añadidos al ZIP de la aplicación:**
  - `Configurar-y-Ejecutar.ps1`: solicita la clave OMDb mediante entrada oculta, la guarda en la variable de entorno del usuario Windows (no en archivos del proyecto), comprueba la presencia de .NET 10 SDK, ejecuta restore/build y solo inicia la aplicación si compila.
  - `INICIAR-BLASTER-TV.bat`: lanzador de doble clic que ejecuta el asistente PowerShell con bypass limitado al proceso.
- **Archivo actualizado:** `README.md` con instrucciones del asistente.
- **Seguridad:** clave opcional; TVmaze continúa disponible sin OMDb. La clave se persiste en el entorno del usuario Windows y no se incluye en ZIP ni GitHub. No pedir ni almacenar la clave en la conversación.
- **Verificación:** ZIP creado en `/mnt/data/MagisWindowsNative_Autoconfig_OMDb_TVmaze.zip`; `unzip -t` confirmó que no hay errores en el archivo. No se ejecutó el script en Windows ni se compiló .NET en este entorno.
- **Limitación:** esto es un asistente local de configuración/compilación/inicio, no un MSI ni un EXE independiente firmado. Requiere .NET 10 SDK y conexión a NuGet.
- **Siguiente paso:** el usuario descarga, extrae y hace doble clic en `INICIAR-BLASTER-TV.bat`; si el SDK no está instalado, debe instalar .NET 10 SDK y volver a ejecutar.


## 12. Integración Jellyfin en Blaster-TV — 2026-11-14

- **Base de trabajo:** ZIP funcional WPF .NET 10 Windows con OMDb/TVmaze y asistente local; conservar M3U, Xtream, LibVLC, favoritos, historial y controles existentes.
- **Nuevos archivos:** `Services/JellyfinClient.cs`, `JellyfinDialog.xaml`, `JellyfinDialog.xaml.cs`.
- **Archivos modificados:** `MainWindow.xaml`, `MainWindow.xaml.cs`, `Models/MediaItem.cs` (campo `ExternalId`), `README.md`.
- **Capacidades añadidas:** conexión Jellyfin mediante URL/usuario/contraseña; autenticación `Users/AuthenticateByName`; carga de películas, series y episodios; doble clic en una serie consulta sus episodios; películas y episodios abren URL de streaming Jellyfin en el reproductor LibVLC existente.
- **Separación de fuentes:** Jellyfin tiene controles independientes. Conectar Jellyfin no reemplaza listas M3U ni la sesión Xtream. Los botones originales Películas/Series siguen usando Xtream; los botones Jellyfin cargan el catálogo del servidor.
- **Seguridad:** token Jellyfin en memoria durante la sesión; no guardar contraseñas/token en archivos, GitHub ni ZIP. No pedir credenciales por chat.
- **Verificación realizada:** XAML parseado como XML válido; balance estático de llaves C#; ZIP `/mnt/data/BlasterTV_Jellyfin_M3U_Xtream_Integrated.zip` pasa `unzip -t`.
- **No verificado:** no hay .NET SDK en este entorno, así que no se ejecutó `dotnet build`; tampoco se probó contra un servidor Jellyfin real. No afirmar que la compilación o reproducción real está confirmada.
- **Siguiente paso del usuario:** extraer ZIP en una carpeta aparte, compilar/ejecutar en Windows con .NET 10 SDK, conectar su servidor Jellyfin y reportar cualquier error concreto.

## 13. Titan TV 2.0.3 y continuidad entre actualizaciones — 2026-11-29

- Proyecto multiplataforma añadido en `desktop/TitanTV/`; produce Windows (Tauri/NSIS) y Android/Fire TV (Tauri/Android). Mantenerlo separado del cliente WPF `desktop/MagisWindowsNative`.
- Publicación versionada: etiquetas `titan-tv-v*` ejecutan `.github/workflows/titan-tv-release.yml`, compilan ambos paquetes y crean una versión de GitHub con los instaladores.
- Regla permanente de datos: antes de cambiar persistencia, empaquetado o identidad de la app, comprobar instalaciones anteriores y proteger fuentes Xtream completas (servidor, usuario, contraseña, formato), favoritos, historial, grupos y ajustes. Mantener estable el identificador Tauri `com.titantv.app` y la clave Zustand `titan-tv`; toda evolución de esquema debe incluir `migrate` y nunca reiniciar la persistencia durante una actualización.
- Las cuentas Xtream se guardan en el almacenamiento de usuario y las actualizaciones NSIS usan la misma identidad. Las copias entre dispositivos se hacen desde Ajustes → Cuentas y copia de seguridad. No incluir credenciales, IPs locales ni archivos de usuario en el repo o instaladores.
- Versión preparada: Titan TV 2.0.3; instalador Windows en `desktop/TitanTV/releases/TitanTV-2.0.3-Windows-x64-setup.exe` y artefacto entregado en la carpeta `outputs` del chat.
- Verificación de 2.0.3: `npx tsc --noEmit --incremental false` y compilación NSIS x64 completadas. No se probó en Fire TV ni se midió RAM en hardware real.
