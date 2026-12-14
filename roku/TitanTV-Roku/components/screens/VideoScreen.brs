sub init()
    m.video = m.top.findNode("video")
    m.bar = m.top.findNode("infoBar")
    m.guide = m.top.findNode("guidePanel")
    m.guideList = m.top.findNode("guideList")
    m.guideTitle = m.top.findNode("guideTitle")
    m.barLogo = m.top.findNode("barLogo")
    m.barName = m.top.findNode("barName")
    m.barFav = m.top.findNode("barFav")
    m.barMeta = m.top.findNode("barMeta")
    m.barEpg = m.top.findNode("barEpg")
    m.barHint = m.top.findNode("barHint")
    m.errorLabel = m.top.findNode("errorLabel")
    m.hideTimer = m.top.findNode("hideTimer")

    m.items = []
    m.index = 0
    m.epgText = {}
    m.attempts = []
    m.attempt = 0
    m.lastSaved = 0
    m.fromStart = false
    m.resumeAt = 0

    m.hideTimer.observeField("fire", "onHideTimer")
    m.stallTimer = m.top.findNode("stallTimer")
    m.stallTimer.observeField("fire", "onStallTimer")
    ' Certificados para servidores https.
    m.video.setCertificatesFile("common:/certs/ca-bundle.crt")
    m.video.initClientCertificates()
    m.video.observeField("state", "onVideoState")
    m.video.observeField("position", "onVideoPosition")
    m.guideList.observeField("itemSelected", "onGuideSelected")
    m.guideList.observeField("itemFocused", "onGuideFocused")
end sub

' ---------- Entradas desde MainScene ----------

sub onPlayRequest()
    req = m.top.playRequest
    if req = invalid or req.items = invalid or req.items.Count() = 0 then return
    m.items = req.items
    m.index = req.index
    if m.index < 0 or m.index >= m.items.Count() then m.index = 0
    m.epgText = {}
    if req.epgText <> invalid then m.epgText = req.epgText
    m.accounts = req.accounts
    BuildGuide()
    m.top.visible = true
    m.top.setFocus(true)
    PlayCurrent()
end sub

sub onEpgUpdate()
    update = m.top.epgUpdate
    if update = invalid then return
    for each url in update
        m.epgText[url] = update[url]
    end for
    content = m.guideList.content
    if content <> invalid
        for i = 0 to content.getChildCount() - 1
            child = content.getChild(i)
            if update.DoesExist(child.url) then child.description = update[child.url]
        end for
    end if
    UpdateBar()
end sub

sub onFavoriteState()
    state = m.top.favoriteState
    if state = invalid then return
    for each item in m.items
        if item.url = state.url then item.isFavorite = state.isFavorite
    end for
    UpdateBar()
end sub

' ---------- Reproducción ----------

sub PlayCurrent()
    item = m.items[m.index]
    m.attempts = VS_Attempts(item)
    m.attempt = 0
    m.resumeAt = 0
    if not m.fromStart and (item.kind = "Movie" or item.kind = "Episode")
        point = SS_ResumeOf(SS_LoadResume(), item)
        if point <> invalid then m.resumeAt = point[0]
    end if
    m.fromStart = false
    m.lastSaved = m.resumeAt
    StartAttempt(item)
    m.errorLabel.visible = false
    m.guideList.jumpToItem = m.index
    MarkCurrentInGuide()
    UpdateBar()
    ShowOverlay(false)
    m.top.nowPlaying = item
end sub

' Como Titan TV en Fire TV: los canales Xtream se piden primero como flujo .ts continuo (arranca
' más rápido y lo aceptan más servidores), y si falla o tarda más de 10 s se prueba la siguiente
' forma (HLS .m3u8, sin extensión). La que funciona se recuerda para esa fuente.
function VS_Attempts(item as Object) as Object
    url = item.url
    path = MK_PathOf(url)
    list = []
    if item.kind = "Live" and Instr(1, url, "/live/") > 0 and right(path, 5) = ".m3u8"
        base = left(url, Len(url) - 5)
        q = Instr(1, url, "?")
        if q = 0
            variants = [
                { url: base + ".ts", format: "ts", tag: "ts" }
                { url: url, format: "hls", tag: "hls" }
                { url: url, format: "hls", tag: "hlsroku", rokuAgent: true }
                { url: base + ".ts", format: "ts", tag: "tsroku", rokuAgent: true }
                { url: base, format: "ts", tag: "raw" }
            ]
            preferred = SS_Section().Read("variant_" + item.sourceId)
            for each v in variants
                if v.tag = preferred then list.Push(v)
            end for
            for each v in variants
                if v.tag <> preferred then list.Push(v)
            end for
            return list
        end if
    end if
    first = VS_StreamFormat(item)
    list.Push({ url: url, format: first, tag: "" })
    if item.kind <> "Live"
        ' Películas y capítulos: algunos servidores rechazan el User-Agent de VLC y otros el de
        ' Roku; y muchos paneles Xtream también los sirven como HLS (.m3u8).
        list.Push({ url: url, format: first, tag: "", rokuAgent: true })
        dot = 0
        for i = Len(path) to 1 step -1
            if Mid(path, i, 1) = "."
                dot = i
                exit for
            end if
            if Mid(path, i, 1) = "/" then exit for
        end for
        isXtream = Instr(1, url, "/movie/") > 0 or Instr(1, url, "/series/") > 0
        if isXtream and dot > 0 and Instr(1, url, "?") = 0
            list.Push({ url: left(url, Len(url) - (Len(path) - dot + 1)) + ".m3u8", format: "hls", tag: "" })
        end if
        if first <> "mp4" then list.Push({ url: url, format: "mp4", tag: "" })
        return list
    end if
    alternative = "hls"
    if first = "hls" then alternative = "ts"
    list.Push({ url: url, format: alternative, tag: "" })
    return list
end function

sub StartAttempt(item as Object)
    a = m.attempts[m.attempt]
    print "[TitanTV] intento "; m.attempt + 1; " de "; m.attempts.Count(); ": "; a.format; " "; a.url
    StartStream(item, a.url, a.format, (a.rokuAgent = true))
end sub

' Pasa a la siguiente forma de pedir el vídeo. Devuelve false si ya no quedan.
function NextAttempt() as Boolean
    if m.attempt + 1 >= m.attempts.Count() then return false
    m.attempt = m.attempt + 1
    StartAttempt(m.items[m.index])
    return true
end function

sub onStallTimer()
    if m.video.state = "playing" or m.video.state = "paused" then return
    if not NextAttempt() then m.stallTimer.control = "stop"
end sub

sub StartStream(item as Object, url as String, format as String, rokuAgent as Boolean)
    content = CreateObject("roSGNode", "ContentNode")
    content.url = url
    content.title = item.name
    content.streamFormat = format
    ' User-Agent tipo VLC, como Titan en Windows/Android: muchos paneles IPTV rechazan el de Roku.
    if not rokuAgent then content.HttpHeaders = ["User-Agent: VLC/3.0.20 LibVLC/3.0.20"]
    content.live = (item.kind = "Live")
    if m.resumeAt > 0 then content.PlayStart = m.resumeAt
    m.currentFormat = format
    m.video.content = content
    m.video.control = "play"
    m.stallTimer.control = "stop"
    m.stallTimer.control = "start"
end sub

function VS_StreamFormat(item as Object) as String
    path = MK_PathOf(item.url)
    if right(path, 5) = ".m3u8" then return "hls"
    if right(path, 4) = ".mpd" then return "dash"
    if right(path, 4) = ".mkv" then return "mkv"
    if right(path, 4) = ".mp4" or right(path, 4) = ".m4v" then return "mp4"
    if right(path, 4) = ".mov" then return "mov"
    if right(path, 3) = ".ts" then return "ts"
    if item.kind = "Live" then return "hls"
    return "mp4"
end function

sub onVideoState()
    state = m.video.state
    if state = "error"
        item = m.items[m.index]
        if NextAttempt() then return
        m.stallTimer.control = "stop"
        print "[TitanTV] error de vídeo: "; m.video.errorStr
        m.errorTech = VS_ErrorDetail()
        m.errorLabel.text = "No se pudo reproducir «" + item.name + "». Se probaron " + Str(m.attempts.Count()).Trim() + " formas." + Chr(10) + "Revisando la cuenta..." + Chr(10) + Chr(10) + m.errorTech
        CheckAccount(item)
        m.errorLabel.visible = true
        ShowOverlay(true)
    else if state = "buffering"
        m.barEpg.text = "Cargando..."
        ShowOverlay(true)
    else if state = "playing"
        m.stallTimer.control = "stop"
        m.errorLabel.visible = false
        ' Recordar la forma que funcionó con esta fuente.
        if m.attempts.Count() > m.attempt
            tag = m.attempts[m.attempt].tag
            item = m.items[m.index]
            if tag <> "" and item.sourceId <> invalid
                sec = SS_Section()
                if sec.Read("variant_" + item.sourceId) <> tag
                    sec.Write("variant_" + item.sourceId, tag)
                    sec.Flush()
                end if
            end if
        end if
        UpdateBar()
        if m.resumeAt > 0
            m.barHint.text = "Siguiendo desde " + VS_Clock(m.resumeAt) + "   ·   Botón Repetir para empezar desde el principio"
            m.resumeAt = 0
        end if
        RestartHideTimer()
    else if state = "finished"
        ' Al terminar un episodio pasa al siguiente de la lista.
        item = m.items[m.index]
        SS_SaveResumePoint(item, 0, 0)
        if item.kind = "Episode" and m.index + 1 < m.items.Count()
            m.index = m.index + 1
            PlayCurrent()
        else
            ShowOverlay(true)
        end if
    end if
end sub

sub onVideoPosition()
    if m.items.Count() = 0 then return
    item = m.items[m.index]
    ' Guarda el punto cada 15 s para seguir donde se dejó (también si se apaga el Roku).
    if (item.kind = "Movie" or item.kind = "Episode") and m.video.state = "playing"
        seconds = Int(m.video.position)
        if Abs(seconds - m.lastSaved) >= 15
            m.lastSaved = seconds
            SS_SaveResumePoint(item, seconds, VS_Duration())
        end if
    end if
    if m.bar.visible
        if item.kind <> "Live" then m.barEpg.text = VS_FormatPosition(m.video.position, m.video.duration)
    end if
end sub

' Texto técnico del error (código HTTP incluido) para poder saber qué pasó.
function VS_ErrorDetail() as String
    parts = []
    code = m.video.errorCode
    if code <> invalid then parts.Push("Código " + Str(code).Trim())
    info = m.video.errorInfo
    if info <> invalid
        if info.category <> invalid then parts.Push("tipo: " + VS_Text(info.category))
        if info.errcode <> invalid then parts.Push("error: " + VS_Text(info.errcode))
        if info.dbgmsg <> invalid and Len(VS_Text(info.dbgmsg)) > 0 then parts.Push(VS_Text(info.dbgmsg))
    end if
    if parts.Count() = 0 then return m.video.errorMsg
    return parts.Join("   ·   ")
end function

function VS_Text(v as Dynamic) as String
    if v = invalid then return ""
    if GetInterface(v, "ifString") <> invalid then return v
    if GetInterface(v, "ifInt") <> invalid then return Str(v).Trim()
    return ""
end function

' Tras fallar todas las formas, se consulta la cuenta Xtream para explicar el motivo con palabras.
sub CheckAccount(item as Object)
    acc = invalid
    if m.accounts <> invalid and item.sourceId <> invalid then acc = m.accounts[item.sourceId]
    if acc = invalid
        ShowAccountHint(invalid)
        return
    end if
    task = CreateObject("roSGNode", "LoaderTask")
    task.request = { mode: "login", server: acc.server, username: acc.username, password: acc.password }
    task.observeField("result", "onAccountResult")
    m.accountTask = task
    task.control = "RUN"
end sub

sub onAccountResult()
    result = m.accountTask.result
    m.accountTask = invalid
    info = invalid
    if result <> invalid then info = result.extra
    ShowAccountHint(info)
end sub

sub ShowAccountHint(info as Dynamic)
    item = m.items[m.index]
    hint = ""
    if info = invalid
        hint = "El servidor rechazó el vídeo."
    else if not info.ok
        hint = "La cuenta no respondió bien: " + VS_Text(info.message)
    else
        status = LCase(VS_Text(info.status))
        if Len(status) > 0 and status <> "active"
            hint = "La cuenta no está activa (estado: " + VS_Text(info.status) + ")."
        else if info.maxCons > 0 and info.activeCons >= info.maxCons
            hint = "La cuenta ya está en uso en otro equipo (" + Str(info.activeCons).Trim() + " de " + Str(info.maxCons).Trim() + " conexiones). Cierra la app en el otro equipo (Fire TV, teléfono) y vuelve a intentarlo."
        else if item.kind = "Live" and info.formats.Count() > 0 and not VS_Has(info.formats, "m3u8")
            hint = "Tu proveedor solo permite " + info.formats.Join(", ") + " y Roku necesita m3u8 (HLS) para TV en vivo. Pide a tu proveedor que active la salida m3u8 en tu cuenta."
        else
            conns = ""
            if info.maxCons > 0 then conns = "Conexiones: " + Str(info.activeCons).Trim() + " de " + Str(info.maxCons).Trim() + ". "
            hint = "La cuenta está activa. " + conns + "Formatos permitidos: " + info.formats.Join(", ") + "."
        end if
    end if
    m.errorLabel.text = "No se pudo reproducir «" + item.name + "»." + Chr(10) + hint + Chr(10) + Chr(10) + m.errorTech
end sub

function VS_Has(list as Object, value as String) as Boolean
    for each v in list
        if v = value then return true
    end for
    return false
end function

function VS_Duration() as Integer
    d = m.video.duration
    if d = invalid then return 0
    return Int(d)
end function

' Guarda dónde se quedó la película o el capítulo actual (antes de cambiar o cerrar).
sub SaveCurrentPoint()
    if m.items.Count() = 0 then return
    item = m.items[m.index]
    if item.kind <> "Movie" and item.kind <> "Episode" then return
    seconds = Int(m.video.position)
    if seconds <= 0 then return
    SS_SaveResumePoint(item, seconds, VS_Duration())
end sub

function VS_FormatPosition(position as Dynamic, duration as Dynamic) as String
    if position = invalid then position = 0
    if duration = invalid or duration <= 0 then return VS_Clock(position)
    return VS_Clock(position) + " / " + VS_Clock(duration)
end function

function VS_Clock(seconds as Dynamic) as String
    total = Int(seconds)
    h = Int(total / 3600)
    mins = Int((total mod 3600) / 60)
    secs = total mod 60
    s = Str(secs).Trim()
    if secs < 10 then s = "0" + s
    if h > 0
        mm = Str(mins).Trim()
        if mins < 10 then mm = "0" + mm
        return Str(h).Trim() + ":" + mm + ":" + s
    end if
    return Str(mins).Trim() + ":" + s
end function

' ---------- Barra flotante y guía (siempre juntas) ----------

sub UpdateBar()
    if m.items.Count() = 0 then return
    item = m.items[m.index]
    m.barName.text = item.name
    m.barLogo.uri = item.logo
    m.barFav.text = ""
    if item.isFavorite <> invalid
        if item.isFavorite then m.barFav.text = "FAV"
    end if
    meta = item.category
    if item.kind = "Episode" then meta = "Temporada " + Str(item.season).Trim() + " · Episodio " + Str(item.episode).Trim()
    position = Str(m.index + 1).Trim() + "/" + Str(m.items.Count()).Trim()
    m.barMeta.text = meta + "   ·   " + position
    if item.kind = "Live"
        text = ""
        if m.epgText.DoesExist(item.url) then text = m.epgText[item.url]
        m.barEpg.text = text
        m.barHint.text = "OK guía   ·   Arriba/Abajo cambiar canal   ·   * favorito   ·   Atrás volver"
    else
        m.barEpg.text = VS_FormatPosition(m.video.position, m.video.duration)
        m.barHint.text = "OK guía   ·   << >> / Izq./Der. adelantar o retroceder   ·   Play pausa   ·   Repetir: desde el inicio   ·   * favorito"
    end if
end sub

sub ShowOverlay(withGuide as Boolean)
    m.bar.visible = true
    if withGuide then ShowGuide()
    RestartHideTimer()
end sub

sub ShowGuide()
    m.bar.visible = true
    m.guide.visible = true
    m.guideList.jumpToItem = m.index
    m.guideList.setFocus(true)
    RestartHideTimer()
end sub

sub HideOverlay()
    m.hideTimer.control = "stop"
    m.bar.visible = false
    m.guide.visible = false
    m.top.setFocus(true)
end sub

sub RestartHideTimer()
    m.hideTimer.control = "stop"
    m.hideTimer.control = "start"
end sub

sub onHideTimer()
    ' Solo se ocultan si el vídeo se está reproduciendo; con error o cargando se quedan a la vista.
    if m.video.state = "playing" then HideOverlay() else RestartHideTimer()
end sub

sub onGuideFocused()
    RestartHideTimer()
end sub

sub onGuideSelected()
    SaveCurrentPoint()
    m.index = m.guideList.itemSelected
    PlayCurrent()
    m.guideList.setFocus(true)
end sub

sub BuildGuide()
    content = CreateObject("roSGNode", "ContentNode")
    for each item in m.items
        child = content.createChild("ContentNode")
        child.title = item.name
        child.url = item.url
        child.HDPosterUrl = item.logo
        if m.epgText.DoesExist(item.url)
            child.description = m.epgText[item.url]
        else
            child.description = item.category
        end if
    end for
    m.guideList.content = content
    m.guideTitle.text = "GUÍA  ·  " + Str(m.items.Count()).Trim() + " elementos"
end sub

sub MarkCurrentInGuide()
    content = m.guideList.content
    if content = invalid then return
    for i = 0 to content.getChildCount() - 1
        child = content.getChild(i)
        if i = m.index
            child.shortDescriptionLine1 = "current"
            child.shortDescriptionLine2 = "AHORA"
        else if child.shortDescriptionLine1 = "current"
            child.shortDescriptionLine1 = ""
            child.shortDescriptionLine2 = ""
        end if
    end for
end sub

' ---------- Teclas ----------

sub Zap(delta as Integer)
    count = m.items.Count()
    if count < 2 then return
    SaveCurrentPoint()
    m.index = (m.index + delta + count) mod count
    PlayCurrent()
end sub

sub Seek(delta as Integer)
    item = m.items[m.index]
    if item.kind = "Live" then return
    target = m.video.position + delta
    if target < 0 then target = 0
    m.video.seek = target
    ShowOverlay(false)
end sub

sub Close()
    m.stallTimer.control = "stop"
    SaveCurrentPoint()
    HideOverlay()
    m.video.control = "stop"
    m.video.content = invalid
    m.top.visible = false
    m.top.closed = m.index
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    item = invalid
    if m.items.Count() > 0 then item = m.items[m.index]

    if m.guide.visible
        RestartHideTimer()
        if key = "back" or key = "right"
            HideOverlay()
            return true
        end if
        if key = "options" and item <> invalid
            m.top.favoriteToggle = item
            return true
        end if
        ' Arriba/Abajo y OK los maneja la propia lista de la guía.
        return false
    end if

    if key = "back"
        if m.bar.visible
            HideOverlay()
        else
            Close()
        end if
        return true
    end if

    if key = "OK"
        ShowGuide()
        return true
    end if
    if key = "up" or key = "channelUp"
        Zap(-1)
        return true
    end if
    if key = "down" or key = "channelDown"
        Zap(1)
        return true
    end if
    if key = "options" and item <> invalid
        m.top.favoriteToggle = item
        ShowOverlay(false)
        return true
    end if
    if key = "play"
        if m.video.state = "paused"
            m.video.control = "resume"
        else
            m.video.control = "pause"
        end if
        ShowOverlay(false)
        return true
    end if
    if item <> invalid and item.kind = "Live"
        if key = "left"
            ShowGuide()
            return true
        end if
        ShowOverlay(false)
        return true
    end if
    if key = "left"
        Seek(-15)
        return true
    end if
    if key = "right"
        Seek(30)
        return true
    end if
    if key = "replay" and item <> invalid
        ' Empezar desde el principio.
        SS_SaveResumePoint(item, 0, 0)
        m.fromStart = true
        PlayCurrent()
        return true
    end if
    if key = "rewind"
        Seek(-60)
        return true
    end if
    if key = "fastforward"
        Seek(60)
        return true
    end if
    ShowOverlay(false)
    return true
end function
