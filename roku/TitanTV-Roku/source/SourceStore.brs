' Persistencia de la configuración en el registro de Roku (roRegistrySection): fuentes, favoritos,
' historial y puntos para seguir viendo donde se dejó (como Titan TV en Fire TV y Windows).
' El registro es pequeño (decenas de KB), así que aquí solo se guarda configuración, nunca las
' listas de canales; esas van a la caché de archivos (CacheStore.brs).

function SS_Section() as Object
    return CreateObject("roRegistrySection", "TitanTV")
end function

' Si antes se usó MagisTV en este Roku, se traen sus fuentes y favoritos la primera vez,
' para no tener que escribir otra vez las cuentas con el control remoto.
sub SS_MigrateFromMagis()
    sec = SS_Section()
    if sec.Exists("sources") then return
    old = CreateObject("roRegistrySection", "MagisTV")
    if not old.Exists("sources") then return
    for each key in ["sources", "favorites"]
        if old.Exists(key) then sec.Write(key, old.Read(key))
    end for
    sec.Flush()
end sub

function SS_ReadJson(key as String, fallback as Dynamic) as Dynamic
    sec = SS_Section()
    if sec.Exists(key)
        data = ParseJson(sec.Read(key))
        if data <> invalid then return data
    end if
    return fallback
end function

sub SS_WriteJson(key as String, value as Dynamic)
    sec = SS_Section()
    sec.Write(key, FormatJson(value))
    sec.Flush()
end sub

function SS_NewId() as String
    di = CreateObject("roDeviceInfo")
    return di.GetRandomUUID()
end function

' Fuente: { id, name, sourceType: "M3UUrl" | "Xtream", address, username, password, enabled }
function SS_LoadSources() as Object
    return SS_ReadJson("sources", [])
end function

sub SS_SaveSources(sources as Object)
    SS_WriteJson("sources", sources)
end sub

function SS_NewM3uSource(url as String) as Object
    name = url
    schemeEnd = Instr(1, url, "://")
    if schemeEnd > 0
        rest = Mid(url, schemeEnd + 3)
        slash = Instr(1, rest, "/")
        if slash > 0 then name = left(rest, slash - 1) else name = rest
    end if
    return { id: SS_NewId(), name: "M3U · " + name, sourceType: "M3UUrl", address: url, username: "", password: "", enabled: true }
end function

function SS_NewXtreamSource(server as String, user as String, pass as String) as Object
    host = server
    schemeEnd = Instr(1, server, "://")
    if schemeEnd > 0 then host = Mid(server, schemeEnd + 3)
    slash = Instr(1, host, "/")
    if slash > 0 then host = left(host, slash - 1)
    return { id: SS_NewId(), name: "Xtream · " + host + " · " + user, sourceType: "Xtream", address: server, username: user, password: pass, enabled: true }
end function

' Favoritos: conjunto de claves "sourceId|url".
function SS_FavoriteKey(item as Object) as String
    return item.sourceId + "|" + item.url
end function

function SS_LoadFavorites() as Object
    favs = {}
    for each key in SS_ReadJson("favorites", [])
        favs[key] = true
    end for
    return favs
end function

sub SS_SaveFavorites(favs as Object)
    keys = []
    for each key in favs
        keys.Push(key)
    end for
    SS_WriteJson("favorites", keys)
end sub

' Historial: últimos 20 elementos reproducidos (solo lo necesario para volver a abrirlos).
function SS_LoadHistory() as Object
    return SS_ReadJson("history", [])
end function

sub SS_AddHistory(item as Object)
    history = SS_LoadHistory()
    key = SS_FavoriteKey(item)
    kept = [{ name: item.name, url: item.url, kind: item.kind, sourceId: item.sourceId, logo: item.logo, category: item.category, seriesKey: item.seriesKey, season: item.season, episode: item.episode }]
    for each h in history
        if h.sourceId + "|" + h.url <> key and kept.Count() < 20 then kept.Push(h)
    end for
    SS_WriteJson("history", kept)
end sub

' Seguir viendo: lista [[clave "sourceId|url", segundos, duración], ...], la más reciente primero.
' Máximo 25 (el registro de Roku es pequeño, 16 KB por canal).
function SS_ResumeList() as Object
    return SS_ReadJson("resume", [])
end function

' Diccionario clave -> [segundos, duración] para consultar rápido.
function SS_LoadResume() as Object
    out = {}
    for each row in SS_ResumeList()
        if type(row) = "roArray" and row.Count() >= 3 then out[row[0]] = [row[1], row[2]]
    end for
    return out
end function

function SS_ResumeOf(resume as Object, item as Object) as Dynamic
    key = SS_FavoriteKey(item)
    if resume.DoesExist(key) then return resume[key]
    return invalid
end function

function SS_ResumeOrder() as Object
    keys = []
    for each row in SS_ResumeList()
        if type(row) = "roArray" and row.Count() >= 3 then keys.Push(row[0])
    end for
    return keys
end function

sub SS_SaveResumePoint(item as Object, position as Integer, duration as Integer)
    key = SS_FavoriteKey(item)
    ' Casi al principio o casi terminado: se quita de "Seguir viendo".
    finished = (duration > 0 and position > duration - 90)
    keep = not (position < 30 or finished)
    kept = []
    if keep then kept.Push([key, position, duration])
    changed = keep
    for each row in SS_ResumeList()
        if type(row) = "roArray" and row.Count() >= 3
            if row[0] = key
                changed = true
            else if kept.Count() < 25
                kept.Push(row)
            end if
        end if
    end for
    if changed then SS_WriteJson("resume", kept)
end sub
