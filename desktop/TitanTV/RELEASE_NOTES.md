# Titan TV 2.0.28

- **Logo animado fluido al abrir:** en Fire TV / Android la presentación del logo ahora la dibuja la app nativa, encima de la página, en vez de un SVG movido por JavaScript. Ya no se congela mientras la app arranca y carga el catálogo por detrás.
  - Se ve desde el primer instante cada vez que se abre Titan TV (sin pantalla negra antes).
  - Si el sistema va ocupado un momento, la animación sigue continua en vez de dar saltos.
  - Al terminar, espera a que la pantalla de inicio esté pintada para no mostrar un fondo vacío. Cualquier tecla del mando la salta.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.25

- **Sigue donde lo dejaste:** al salir de una película o capítulo y volver a abrirlo, arranca en el mismo punto, no desde el principio.
  - **Fire TV / Android:** el reproductor guarda la posición cada 5 segundos y al salir (también con el botón Inicio del mando). Si el servidor rechaza el enlace o hay que reintentar, ya no vuelve al minuto 0.
  - **Windows:** el salto a la posición guardada se repite hasta que el video lo permite (antes fallaba en algunos .ts/.mkv sin duración al abrir).
  - Si la terminaste (último minuto), la próxima vez empieza desde el principio.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.24

- **Ficha directa al tocar el nombre:** en películas y series ya no sale el texto «Temporadas y capítulos ›» / «Información ›» / «Ver información (Menú)» junto al nombre. Tocar (o pulsar OK sobre) el nombre abre directamente la ficha con la sinopsis y toda la información.
- **Minuto exacto en la barra de progreso:** al pasar el cursor por encima de la barra (Windows), o al arrastrarla con el dedo (tablet/teléfono), sale un globo con el minuto de ese punto, para saber a dónde vas a saltar antes de soltar.
  - **Fire TV / mando:** al mover la barra con ← / → aparece el globo con el tiempo al que vas (y el total). Si dejas pulsada la flecha, el salto crece: 10 s, luego 30 s, luego 1 minuto. Al soltar, a los pocos segundos salta a ese punto.
  - Con los controles ocultos, ← / → saltan y también enseñan el globo con el minuto.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.23

- **Flechas para cambiar de temporada:** en la ficha de una serie (también la que se abre desde el reproductor) hay ahora una flecha **‹** y otra **›** a los lados de las temporadas, y debajo dice «Temporada X de N · Y capítulos». Ya no hay que ir botón por botón.
- **Audio y subtítulos en películas y series:** si el contenido trae varios audios (español, inglés…) o subtítulos incluidos, ahora se ven todos con sus detalles —idioma, formato (Dolby Digital, AAC, SRT…), canales (Estéreo, 5.1), calidad— y se elige cuál usar. También muestra la resolución y el formato del video.
  - **Fire TV:** con los controles ocultos pulsa **↓** en el mando (o la tecla CC si la tiene); o con los controles a la vista, el botón **Audio y subtítulos** de arriba.
  - **Tablet / teléfono:** toca la pantalla y toca **Audio y subtítulos**.
  - **Windows:** botón de subtítulos en la barra, tecla **S** o **↓**.
  - Arriba, junto al nombre, sale qué audio y qué subtítulos estás usando.
  - Lo que elijas se recuerda: el siguiente capítulo o película arranca con el mismo idioma de audio y de subtítulos (o con los subtítulos apagados).
  - Subtítulos más legibles en la TV: blancos con borde negro y un poco más grandes.
  - TV en vivo no cambia.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.22

- **Del reproductor a la ficha de la serie o película:** mientras ves un capítulo o una película, toca su nombre (arriba, junto a los controles) y se abre su ficha con la sinopsis, **todas las temporadas y capítulos** y el botón de favoritos. En series se abre directamente en la temporada que estabas viendo, así puedes elegir otro capítulo u otra temporada.
  - **Fire TV:** con los controles a la vista sube hasta el nombre y pulsa OK, o pulsa **Menú (≡)** o **Info** en el mando.
  - **Tablet / teléfono:** toca la pantalla para ver los controles y toca el nombre.
  - **Windows:** haz clic en el nombre (dice «Temporadas y capítulos ›» o «Información ›»).
- Arriba, en películas y series, ahora salen el nombre de la serie, el capítulo y «Temporada X · Episodio Y».
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.21

- **Vuelve la barra del reproductor de Titan (Fire TV, tablet y teléfono Android):** la misma barra de la versión web, que se veía tan bien, ahora en el reproductor nativo de TV en vivo:
  - **Arriba:** volver, logo del canal, número y nombre, categoría, «⚡ Arrancó en X s» y la hora.
  - **Abajo:** **EN VIVO** con el programa actual y su horario, barra de progreso, «A continuación…», y la fila de botones: **canal anterior**, **pausa** (botón grande), **canal siguiente**, **sonido**, **guía** y **ajustar pantalla** (Ajustar / Estirar / Zoom).
- **Tablet y teléfono:** toca la pantalla para mostrar u ocultar la barra; desliza hacia arriba o abajo para cambiar de canal.
- **Fire TV:** la barra sale al cargar el canal y 6 s después de que arranca; → o Info la muestra cuando quieras; ↑/↓ cambia de canal, OK abre la guía, Play/Pausa pausa. En pausa la barra se queda visible.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.20

- **Vuelve la barra de TV en vivo (Fire TV / Android):** la barra de abajo, con el número y nombre del canal, el programa actual, su progreso, el siguiente programa y la hora, se ocultaba a los 5 s de empezar a cargar el canal. Si el canal tardaba en arrancar, se apagaba antes de que saliera la imagen y no llegaba a verse. Ahora:
  - se queda visible mientras el canal carga,
  - se muestra otra vez 6 s cuando ya sale el video (también al cambiar con ↑/↓),
  - siempre se dibuja por encima del video,
  - con → o el botón Info del mando se muestra 8 s cuando quieras.
- Mantiene todo lo de 2.0.19 (motor igual que MagisTV Alpha).
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.19

- **Motor de reproducción igual que MagisTV Alpha (Fire TV / Android):** se revisó el código de Magis y se copiaron las diferencias que lo hacían más rápido.
  - **Cambio de canal al instante:** antes Titan esperaba 350 ms en cada pulsación de ↑/↓. Ahora el canal se abre en cuanto pulsas, como en Magis. Solo si pulsas varias veces muy seguidas espera un momento para no abrir cada canal por el que pasas.
  - **Reproductor ya creado:** Magis mantiene su reproductor siempre listo; Titan lo construía de nuevo cada vez que abrías un canal desde la lista. Ahora hay uno preparado desde que abres la app, y se guarda al salir del reproductor para el siguiente canal.
  - **Misma configuración que Magis:** búfer de arranque de 1,5 s y hasta 40 s en marcha (menos cortes), calidad inicial alta limitada a la resolución de la TV, identificación «MagisTV/1.0», y 7 s antes de probar el otro formato (.ts ↔ .m3u8).
- **Conexiones reutilizadas:** un solo cliente HTTP compartido. El canal, las precargas y el siguiente canal aprovechan la conexión ya abierta con el servidor.
- **Conexión lista desde la lista de canales:** al pasar con el mando por un canal se deja abierta la conexión con su servidor, sin abrir el canal ni gastar conexiones de la cuenta.
- **Apertura más rápida:** los enlaces alternos del canal se preparan una sola vez mientras ves la lista, no cada vez que abres un canal.
- Mantiene la precarga del canal anterior y el siguiente, los reintentos ante rechazos del servidor y el actualizador integrado.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.18

- **Conexiones reutilizadas (Fire TV / Android):** el reproductor usa ahora un solo cliente HTTP compartido (OkHttp). El canal, las precargas y el siguiente canal aprovechan la conexión ya abierta con el servidor, sin repetir la búsqueda DNS ni el saludo TCP cada vez. La conexión sigue abierta al salir del reproductor y volver a entrar.
- **Conexión lista desde la lista de canales:** al pasar con el mando por un canal, Titan deja abierta la conexión con su servidor, así que al pulsar OK el video empieza antes. Es solo una petición ligera al servidor: no abre el canal ni gasta conexiones de tu cuenta.
- **Apertura del reproductor más rápida:** la búsqueda de enlaces alternos (el mismo canal en otra calidad o categoría) ya no recorre todo el catálogo cada vez que abres un canal. Se prepara una sola vez mientras ves la lista.
- Mantiene la precarga del canal anterior y el siguiente (2.0.15), los reintentos ante rechazos del servidor (2.0.16) y el actualizador integrado (2.0.17).
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.17

- **Actualizador integrado:** Titan TV avisa cuando hay una versión nueva (al abrir y cada 6 h) con un solo botón **Actualizar**. Descarga con progreso dentro de la app y la instala:
  - **Windows:** instalador en silencio, conserva tus datos y vuelve a abrir Titan TV.
  - **Android / Fire TV:** instala con el instalador del sistema (Android pide una confirmación y, la primera vez, activar «Instalar apps desconocidas» para Titan TV).
  - La primera vez que se actualiza hay que instalar esta versión a mano; las siguientes ya se actualizan desde dentro.
- **Guía de canales más rápida (Windows):** la lista de canales sale al instante al pulsar Guía; la guía de programación (AHORA) se carga después en segundo plano, sin tirones. Los canales visibles muestran el programa actual con la guía corta de Xtream.
- **Cambio de canal más ágil (Windows):** calienta la conexión con el servidor y precarga el siguiente canal solo si la red lo permite (mínimo de datos, se cancela si el canal actual empeora).
- **Arranque y catálogo:** el catálogo ya no se pisa con uno vacío si el servidor tarda; hls.js empieza en la calidad más baja en directo; la guía XMLTV se procesa fuera del hilo principal y se guarda para abrirla al instante.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.16

- **Arreglo de «No se pudo reproducir este contenido · ERROR_CODE_IO_BAD_HTTP_STATUS» (Fire TV / Android):** ese código significa que el servidor IPTV rechazó la conexión (HTTP 401/403/404/458/509). Ahora Titan no se rinde al primer rechazo:
  - Si el rechazo es por límite de conexiones (lo normal al pasar de un canal a una película, o al cambiar rápido), suelta todas las conexiones, espera 2,5 s y vuelve a intentar.
  - Películas y series ya no tienen un solo enlace: prueban también con otra identificación de reproductor (algunos paneles Xtream rechazan a VLC) y con la otra extensión (.mp4 ↔ .mkv) por si el servidor la informó mal. La que funcione se recuerda para ese servidor.
  - El mensaje de error dice ahora el código HTTP y la causa probable.
- Mantiene la precarga de 2.0.15.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.15

- **Cambio de canal instantáneo con precarga (Fire TV / Android):** mientras ves un canal, el anterior y el siguiente se conectan y cargan en pausa, sin sonido ni imagen. Al pulsar ↑/↓ (o CH+/CH−) solo se cambia de reproductor y entra al momento. El canal que dejas se queda cargado por si vuelves a él.
  - La precarga sigue la dirección en la que vas cambiando y se renueva cada 20 s para no quedarse atrasada respecto al directo. Se apaga sola 3 minutos después del último cambio.
  - Si el servidor solo admite una conexión por cuenta, Titan lo detecta, apaga la precarga para ese servidor y vuelve a cargar el canal. Lo mismo hace si el equipo no admite varios decodificadores.
  - La barra indica «precargado» cuando el canal entró así.
- Mantiene lo de 2.0.14: enlaces alternos, medición por canal y motivo del error.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.14

- **TV en vivo más rápida y sin esperas a ciegas (Fire TV / Android):**
  - Antes, si un canal fallaba, el reproductor reintentaba en silencio hasta 6 veces, con esperas de 8 s para conectar y 15 s para leer. Por eso a veces tardaba 10 s o más, o no cargaba sin decir nada. Ahora un enlace que falla o se queda colgado (5 s sin video) se abandona enseguida.
  - **Varios enlaces por canal:** primero `.ts`, después `.m3u8` y luego el mismo canal en otra calidad o categoría (p. ej. «ESPN HD», «ESPN FHD», «ESPN SD»), uno tras otro, sin abrir conexiones a la vez.
  - **Medición:** el reproductor mide cuánto tarda cada canal en mostrar el video, lo enseña en la barra (⚡ 1,3 s · TS) y en la guía (verde < 2,5 s, amarillo < 5 s, rojo más lento), y recuerda el enlace ganador para entrar directo por él la próxima vez.
  - **Arranque en baja calidad:** en canales HLS con varias calidades empieza por la más baja y, en cuanto sale la imagen, sube sola a la mejor que aguanta la conexión.
  - Mientras carga muestra los segundos y qué enlace prueba; si nada funciona, dice el motivo (cuenta rechazada/vencida, demasiadas conexiones, el canal no existe, el servidor no responde, formato no compatible…).
  - Al cambiar de canal se suelta ya la conexión anterior (muchas cuentas sólo admiten una) y se reutiliza el mismo reproductor, sin crearlo de nuevo cada vez.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk

# Titan TV 2.0.13

- **Reproductor nativo (Fire TV / Android) con barra de información y guía de canales**, como en Magis:
  - Barra inferior al cambiar de canal: número, nombre, grupo, programa actual con horario y progreso, programa siguiente y hora.
  - **OK o ←** abre la guía de canales a la izquierda (con el programa actual de cada canal); ↑/↓ para moverse, OK para cambiar, → o Atrás para cerrarla.
  - **→ o Info** muestra la barra; **↑/↓ o CH+/CH−** cambian de canal.
  - Películas y series: barra de reproducción con ←/→ (±10 s) y OK para pausar.
- Incluye lo de 2.0.12: control remoto arreglado, reproductor rápido Media3 y presentación animada del logo.
- URL estable para Downloader: https://github.com/BlasterG10/Blaster-TV/releases/latest/download/app-universal-release.apk
