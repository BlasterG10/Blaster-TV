' Titan TV para Roku: escena principal.
' Mismas funciones que Titan TV en Fire TV/Windows, adaptadas a Roku: fuentes (M3U/Xtream)
' cargadas en segundo plano por LoaderTask, Inicio (seguir viendo, estrenos, recomendado para hoy),
' catálogo por categoría, favoritos, búsqueda, series con episodios, guía EPG y reproductor que
' retoma películas y capítulos donde se dejaron.

sub init()
    m.navList = m.top.findNode("navList")
    m.categoryList = m.top.findNode("categoryList")
    m.itemList = m.top.findNode("itemList")
    m.sectionTitle = m.top.findNode("sectionTitle")
    m.sectionSubtitle = m.top.findNode("sectionSubtitle")
    m.statusLabel = m.top.findNode("statusLabel")
    m.emptyHint = m.top.findNode("emptyHint")
    m.player = m.top.findNode("player")

    m.navItems = [
        { id: "home", label: "Inicio" }
        { id: "live", label: "TV en vivo" }
        { id: "movie", label: "Películas" }
        { id: "series", label: "Series" }
        { id: "favorites", label: "Favoritos" }
        { id: "search", label: "Buscar" }
        { id: "sources", label: "Fuentes" }
    ]
    info = CreateObject("roAppInfo")
    m.top.findNode("versionLabel").text = "Versión " + info.GetVersion()
    navContent = CreateObject("roSGNode", "ContentNode")
    for each n in m.navItems
        child = navContent.createChild("ContentNode")
        child.title = n.label
    end for
    m.navList.content = navContent

    ' Mientras se ve la presentación, las cargas trabajan en segundo plano pero no entregan
    ' resultados (LoaderTask espera): así la animación no se congela.
    m.global.addFields({ introRunning: true })
    m.intro = m.top.findNode("intro")
    m.intro.observeField("finished", "onIntroFinished")
    m.introGuard = m.top.findNode("introGuard")
    m.introGuard.observeField("fire", "onIntroFinished")
    m.introGuard.control = "start"
    SS_MigrateFromMagis()
    m.sources = SS_LoadSources()
    m.resume = SS_LoadResume()
    m.favs = SS_LoadFavorites()
    ' El catálogo completo vive en CatalogTask (otro hilo); aquí solo lo que se ve.
    m.catRestarts = 0
    m.waitingView = false
    StartCatalog()
    m.catWatch = CreateObject("roSGNode", "Timer")
    m.catWatch.duration = 8
    m.catWatch.repeat = false
    m.catWatch.observeField("fire", "onCatalogWatch")
    m.catToken = 0
    m.viewToken = -1
    m.categoryToken = -1
    m.episodesToken = -1
    m.findToken = -1
    m.pendingLoads = 0
    m.loadedKinds = {}      ' "sourceId|kind" -> true cuando el catálogo ya lo tiene
    m.kindCounts = {}       ' "sourceId|kind" -> elementos
    m.epgInfo = {}          ' sourceId -> { url, ids }   (XMLTV de listas M3U)
    m.restore = invalid
    m.loading = {}          ' "sourceId|kind" -> true mientras se carga
    m.tasks = {}            ' referencias vivas a los LoaderTask en marcha
    m.queue = []
    m.running = 0
    m.epgQueue = []
    m.epgRunning = 0
    m.taskSeq = 0
    m.epgShort = {}         ' url -> { programs, fetchedAt }   (Xtream get_short_epg)
    m.epgPending = {}       ' url -> true mientras se pide
    m.epgXmltv = {}         ' tvg-id en minúsculas -> programs   (XMLTV de listas M3U)
    m.xmltvRequested = {}
    m.section = ""
    m.view = invalid
    m.shownCategories = []
    m.renderedCategory = -1
    m.currentItems = []
    m.seriesContext = invalid
    m.pendingSeries = invalid
    m.pendingDelete = ""
    m.searchQuery = ""
    m.xtDraft = invalid
    m.keyboardDialog = invalid
    m.keyboardPurpose = ""
    m.playerQueue = []
    m.queueToList = []
    m.viewDirty = false
    m.pendingDeepLink = ""

    m.categoryTimer = m.top.findNode("categoryTimer")
    m.epgTimer = m.top.findNode("epgTimer")
    m.rebuildTimer = m.top.findNode("rebuildTimer")
    m.deleteTimer = m.top.findNode("deleteTimer")
    m.categoryTimer.observeField("fire", "onCategoryTimer")
    m.epgTimer.observeField("fire", "onEpgTimer")
    m.rebuildTimer.observeField("fire", "onRebuildTimer")
    m.deleteTimer.observeField("fire", "onDeleteTimer")

    m.navList.observeField("itemSelected", "onNavSelected")
    m.categoryList.observeField("itemFocused", "onCategoryFocused")
    m.categoryList.observeField("itemSelected", "onCategorySelected")
    m.itemList.observeField("itemFocused", "onItemFocused")
    m.itemList.observeField("itemSelected", "onItemSelected")

    m.player.observeField("closed", "onPlayerClosed")
    m.player.observeField("favoriteToggle", "onPlayerFavorite")
    m.player.observeField("nowPlaying", "onPlayerNowPlaying")

    SendSourcesToCatalog()
    if m.sources.Count() = 0
        ShowSection("sources")
        SetStatus("Bienvenido. Añade una lista M3U o una cuenta Xtream para empezar.")
    else
        ShowSection("home")
        LoadAllSources(false)
    end if
    m.intro.setFocus(true)
end sub

sub onIntroFinished()
    if not m.global.introRunning then return
    m.introGuard.control = "stop"
    if m.intro.visible then m.intro.skip = true
    m.global.introRunning = false
    if not m.player.visible then m.categoryList.setFocus(true)
end sub

' ======================================================================
'  Utilidades
' ======================================================================

sub SetStatus(text as String)
    m.statusLabel.text = text
end sub

sub SetHeader(title as String, subtitle as String)
    m.sectionTitle.text = title
    m.sectionSubtitle.text = subtitle
end sub

function FindSource(id as String) as Dynamic
    for each s in m.sources
        if s.id = id then return s
    end for
    return invalid
end function

function IsFav(item as Object) as Boolean
    if item.isFavorite = invalid then return false
    return item.isFavorite
end function

function IsLoadingAnything() as Boolean
    return m.loading.Count() > 0 or m.running > 0 or m.queue.Count() > 0 or m.pendingLoads > 0
end function

' ======================================================================
'  Vistas (qué categorías y elementos se muestran en cada sección)
' ======================================================================

function BuildSourcesView() as Object
    view = NewView("Fuentes", "OK sobre una fuente: activar o desactivar   ·   * dos veces: eliminar", "No hay fuentes. Elige «Añadir lista M3U» o «Añadir cuenta Xtream» a la izquierda.")
    view.mode = "sources"
    view.actions = ["Añadir lista M3U (URL)", "Añadir cuenta Xtream", "Actualizar todas las fuentes", "Borrar copias guardadas"]
    view.sourceItems = []
    for each s in m.sources
        view.sourceItems.Push(SourceDisplayItem(s))
    end for
    return view
end function

function SourceDisplayItem(s as Object) as Object
    typeLabel = "Lista M3U"
    if s.sourceType = "Xtream" then typeLabel = "Xtream Codes"
    state = "Desactivada"
    if s.enabled then state = "Activa"
    detail = ""
    total = 0
    found = false
    for each key in m.kindCounts
        if left(key, Len(s.id) + 1) = s.id + "|"
            total = total + m.kindCounts[key]
            found = true
        end if
    end for
    if found then detail = "   ·   " + FormatCount(total) + " elementos"
    for each key in m.loading
        if left(key, Len(s.id)) = s.id then detail = "   ·   cargando..."
    end for
    badge = "OFF"
    if s.enabled then badge = "ON"
    return { name: s.name, url: s.id, logo: "", kind: "Source", category: "", source: "", sourceId: s.id, description: typeLabel + "   ·   " + state + detail, badge: badge, isFavorite: false }
end function

' ======================================================================
'  Pintar la vista
' ======================================================================

sub ShowSection(id as String)
    m.section = id
    m.seriesContext = invalid
    if id = "movie" or id = "series" then EnsureXtreamKind(KindForSection(id))
    RefreshView(false)
    for i = 0 to m.navItems.Count() - 1
        if m.navItems[i].id = id then m.navList.jumpToItem = i
    end for
end sub

' ======================================================================
'  Catálogo (CatalogTask): peticiones y respuestas
' ======================================================================

sub StartCatalog()
    m.catalog = CreateObject("roSGNode", "CatalogTask")
    m.catalog.observeField("response", "onCatalogResponse")
    m.catalog.observeField("ready", "onCatalogReady")
    m.catalog.observeField("state", "onCatalogState")
    m.catReady = false
    m.catQueue = []
    m.catalog.control = "RUN"
end sub

' Si el hilo del catálogo se detiene por un error, se vuelve a crear y se le pasa otra vez todo.
sub onCatalogState()
    state = m.catalog.state
    if state = "stop" or state = "done"
        print "[TitanTV] catálogo detenido: "; state
        RestartCatalog("El catálogo se detuvo; volviendo a cargar...")
    end if
end sub

sub RestartCatalog(message as String)
    if m.catRestarts >= 3
        SetStatus("El catálogo no responde. Sal de la app y vuelve a entrar.")
        return
    end if
    m.catRestarts = m.catRestarts + 1
    SetStatus(message)
    loaded = []
    for each key in m.loadedKinds
        loaded.Push(key)
    end for
    m.catalog.unobserveField("state")
    StartCatalog()
    SendSourcesToCatalog()
    m.pendingLoads = 0
    for each key in loaded
        bar = Instr(1, key, "|")
        m.pendingLoads = m.pendingLoads + 1
        SendCatalog({ cmd: "load", sourceId: left(key, bar - 1), kind: Mid(key, bar + 1) })
    end for
    if m.section <> "" then RefreshView(false)
end sub

' Vigilancia: si una vista no llega en 8 s y el hilo del catálogo ya no está funcionando, se
' vuelve a crear. Si sigue funcionando (está preparando una lista grande), se espera.
sub onCatalogWatch()
    if not m.waitingView then return
    print "[TitanTV] vista pendiente; estado del catálogo: "; m.catalog.state
    if m.catalog.state <> "run"
        RestartCatalog("El catálogo se detuvo; volviendo a cargar...")
        return
    end if
    SetStatus("Preparando la lista...")
    m.catWatch.control = "start"
end sub

' Hasta que el hilo del catálogo está escuchando, las peticiones esperan en una cola.
sub SendCatalog(req as Object)
    if m.catReady
        m.catalog.request = req
    else
        m.catQueue.Push(req)
    end if
end sub

sub onCatalogReady()
    if m.catReady or not m.catalog.ready then return
    m.catReady = true
    for each req in m.catQueue
        m.catalog.request = req
    end for
    m.catQueue = []
end sub

function NextToken() as Integer
    m.catToken = m.catToken + 1
    return m.catToken
end function

sub SendSourcesToCatalog()
    enabled = {}
    for each s in m.sources
        if s.enabled then enabled[s.id] = true
    end for
    SendCatalog({ cmd: "sources", enabled: enabled })
end sub

' Pide la vista de la sección actual. Fuentes se pinta aquí mismo; el resto lo prepara el catálogo.
sub RefreshView(keepPosition as Boolean)
    if m.section = "sources"
        m.view = BuildSourcesView()
        ApplyView(keepPosition)
        return
    end if
    m.restore = invalid
    category = ""
    if keepPosition and m.view <> invalid and m.view.mode = "list"
        if m.renderedCategory >= 0 and m.renderedCategory < m.shownCategories.Count()
            category = m.shownCategories[m.renderedCategory]
            m.restore = { item: m.itemList.itemFocused }
        end if
    end if
    if not keepPosition
        SetHeader(SectionLabel(m.section), "")
        m.categoryList.content = CreateObject("roSGNode", "ContentNode")
        m.shownCategories = []
        RenderItems([], 0)
        m.emptyHint.text = "Cargando..."
        m.emptyHint.visible = true
    end if
    m.viewToken = NextToken()
    m.waitingView = true
    m.catWatch.control = "stop"
    m.catWatch.control = "start"
    SendCatalog({ cmd: "view", token: m.viewToken, section: m.section, query: m.searchQuery, hasSources: (m.sources.Count() > 0), loading: IsLoadingAnything(), category: category })
end sub

sub onCatalogResponse(event as Object)
    data = event.getData()
    if data = invalid or data.cmd = invalid then return
    if data.cmd = "view"
        if data.token <> m.viewToken or data.section <> m.section or m.seriesContext <> invalid then return
        m.waitingView = false
        m.catWatch.control = "stop"
        m.view = data
        ApplyView(m.restore <> invalid)
        m.restore = invalid
    else if data.cmd = "category"
        if data.token <> m.categoryToken then return
        if data.index <> m.renderedCategory then return
        RenderItems(data.items, data.total)
    else if data.cmd = "loaded"
        HandleCatalogLoaded(data)
    else if data.cmd = "episodes"
        if data.token <> m.episodesToken then return
        series = m.pendingSeries
        m.pendingSeries = invalid
        if series <> invalid then EnterSeries(series, data.items)
    else if data.cmd = "find"
        if data.token <> m.findToken then return
        if data.found and Len(m.pendingDeepLink) > 0
            m.pendingDeepLink = ""
            PlayFrom([data.item], 0)
        end if
    end if
end sub

' Pinta una vista: la del catálogo (categorías + la página de la categoría elegida), la de Fuentes
' o la de una serie (local, con todos sus episodios).
sub ApplyView(keepPosition as Boolean)
    view = m.view
    SetHeader(view.title, view.subtitle)
    content = CreateObject("roSGNode", "ContentNode")
    target = 0
    if view.mode = "sources"
        m.shownCategories = view.actions
        for each action in view.actions
            child = content.createChild("ContentNode")
            child.title = action
        end for
        if keepPosition and m.renderedCategory > 0 and m.renderedCategory < view.actions.Count() then target = m.renderedCategory
    else
        m.shownCategories = view.categories
        for i = 0 to view.categories.Count() - 1
            child = content.createChild("ContentNode")
            n = 0
            if view.counts <> invalid
                n = view.counts[i]
            else
                n = view.byCategory[view.categories[i]].Count()
            end if
            child.title = view.categories[i] + "  (" + FormatCount(n) + ")"
        end for
        if view.index <> invalid then target = view.index
    end if
    previousItem = 0
    if keepPosition
        if m.restore <> invalid
            previousItem = m.restore.item
        else
            previousItem = m.itemList.itemFocused
        end if
    end if
    m.renderedCategory = target
    m.categoryList.content = content
    if target > 0 then m.categoryList.jumpToItem = target

    if view.mode = "sources"
        RenderItems(view.sourceItems, view.sourceItems.Count())
    else if view.items <> invalid
        RenderItems(view.items, view.total)
    else if view.categories.Count() > 0
        list = view.byCategory[view.categories[target]]
        RenderItems(list, list.Count())
    else
        RenderItems([], 0)
    end if
    if keepPosition and previousItem > 0 and previousItem < m.itemList.content.getChildCount()
        m.itemList.jumpToItem = previousItem
    end if
end sub

sub RenderItems(items as Object, total as Integer)
    maxShown = 800
    m.currentItems = items
    content = CreateObject("roSGNode", "ContentNode")
    now = EPG_Now()
    count = items.Count()
    shown = count
    if shown > maxShown then shown = maxShown
    for i = 0 to shown - 1
        item = items[i]
        child = content.createChild("ContentNode")
        child.title = item.name
        child.HDPosterUrl = item.logo
        child.url = item.url
        child.description = DescribeItem(item, now)
        child.shortDescriptionLine2 = BadgeFor(item)
        child.rating = ProgressFor(item)
    end for
    m.itemList.content = content

    m.emptyHint.visible = (count = 0)
    if count = 0
        if m.view <> invalid then m.emptyHint.text = m.view.emptyText
    end if
    if total > count then SetStatus("Se muestran los primeros " + FormatCount(count) + " de " + FormatCount(total) + ". Usa «Buscar» para encontrar el resto.")
end sub

' Porcentaje visto (texto "0"-"100") para la barrita de progreso de la fila.
function ProgressFor(item as Object) as String
    if item.kind <> "Movie" and item.kind <> "Episode" then return ""
    point = SS_ResumeOf(m.resume, item)
    if point = invalid then return ""
    if point[1] <= 0 then return "3"
    pct = Int(point[0] * 100 / point[1])
    if pct < 3 then pct = 3
    return Str(pct).Trim()
end function

function ResumeText(item as Object) as String
    if item.kind <> "Movie" and item.kind <> "Episode" then return ""
    point = SS_ResumeOf(m.resume, item)
    if point = invalid then return ""
    return "Seguir en " + ClockText(point[0])
end function

function ClockText(seconds as Integer) as String
    h = Int(seconds / 3600)
    mins = Int((seconds mod 3600) / 60)
    s = seconds mod 60
    ss = Str(s).Trim()
    if s < 10 then ss = "0" + ss
    if h > 0
        mm = Str(mins).Trim()
        if mins < 10 then mm = "0" + mm
        return Str(h).Trim() + ":" + mm + ":" + ss
    end if
    return Str(mins).Trim() + ":" + ss
end function

function DescribeItem(item as Object, now as Integer) as String
    if item.kind = "Source" then return item.description
    rText = ResumeText(item)
    if Len(rText) > 0
        if item.kind = "Episode" then return rText + "   ·   T" + Str(item.season).Trim() + " E" + Str(item.episode).Trim()
        return rText + "   ·   " + TextOf(item.category)
    end if
    if item.kind = "Live"
        text = EpgTextFor(item, now)
        if Len(text) > 0 then return text
        return TextOf(item.category) + "   ·   " + TextOf(item.source)
    end if
    if item.kind = "Series" then return "Serie   ·   " + TextOf(item.category)
    if item.kind = "Episode"
        return "Temporada " + Str(item.season).Trim() + "   ·   Episodio " + Str(item.episode).Trim()
    end if
    return TextOf(item.category) + "   ·   " + TextOf(item.source)
end function

function BadgeFor(item as Object) as String
    if item.kind = "Source" then return item.badge
    if IsFav(item) then return "FAV"
    if item.kind = "Series" then return "»"
    return ""
end function

function EpgTextFor(item as Object, now as Integer) as String
    programs = invalid
    if m.epgShort.DoesExist(item.url) then programs = m.epgShort[item.url].programs
    if programs = invalid
        epgId = TextOf(item.epgId)
        if Len(epgId) > 0
            key = LCase(epgId)
            if m.epgXmltv.DoesExist(key) then programs = m.epgXmltv[key]
        end if
    end if
    if programs = invalid then return ""
    return EPG_Describe(EPG_NowNext(programs, now))
end function

' Vuelve a calcular la línea secundaria de las filas visibles (llegó EPG o cambió un favorito).
sub RefreshVisibleDescriptions()
    content = m.itemList.content
    if content = invalid then return
    now = EPG_Now()
    count = content.getChildCount()
    if count > m.currentItems.Count() then count = m.currentItems.Count()
    if count = 0 then return
    ' Solo las filas que se ven (y unas cuantas alrededor): con listas largas, recalcular todas
    ' en cada guía o favorito trababa el Roku.
    center = m.itemList.itemFocused
    if center < 0 then center = 0
    first = center - 12
    if first < 0 then first = 0
    last = center + 14
    if last > count - 1 then last = count - 1
    for i = first to last
        child = content.getChild(i)
        item = m.currentItems[i]
        child.description = DescribeItem(item, now)
        child.shortDescriptionLine2 = BadgeFor(item)
        child.rating = ProgressFor(item)
    end for
end sub

' ======================================================================
'  Eventos de las listas
' ======================================================================

sub onNavSelected()
    id = m.navItems[m.navList.itemSelected].id
    if id = "search"
        ShowKeyboard("Buscar canal, película o serie", m.searchQuery, "search")
        return
    end if
    ShowSection(id)
    m.categoryList.setFocus(true)
end sub

sub onCategoryFocused()
    if m.view = invalid or m.view.mode = "sources" then return
    m.categoryTimer.control = "stop"
    m.categoryTimer.control = "start"
end sub

sub onCategoryTimer()
    RenderFocusedCategory()
end sub

sub RenderFocusedCategory()
    if m.view = invalid or m.view.mode = "sources" then return
    idx = m.categoryList.itemFocused
    if idx = m.renderedCategory then return
    if idx < 0 or idx >= m.view.categories.Count() then return
    m.renderedCategory = idx
    if m.view.items <> invalid
        ' Vista del catálogo: la página de esa categoría la prepara CatalogTask.
        m.categoryToken = NextToken()
        SendCatalog({ cmd: "category", token: m.categoryToken, index: idx })
        return
    end if
    list = m.view.byCategory[m.view.categories[idx]]
    RenderItems(list, list.Count())
end sub

sub onCategorySelected()
    if m.view = invalid then return
    if m.view.mode = "sources"
        RunSourceAction(m.categoryList.itemSelected)
        return
    end if
    m.categoryTimer.control = "stop"
    RenderFocusedCategory()
    if m.currentItems.Count() > 0 then m.itemList.setFocus(true)
end sub

sub onItemFocused()
    if m.view = invalid or m.view.mode = "sources" then return
    m.epgTimer.control = "stop"
    m.epgTimer.control = "start"
end sub

sub onEpgTimer()
    ' Pide la guía de los canales Xtream que se ven en pantalla (el enfocado y los siguientes).
    start = m.itemList.itemFocused
    if start < 0 then return
    visible = []
    last = start + 10
    if last > m.currentItems.Count() - 1 then last = m.currentItems.Count() - 1
    for i = start to last
        visible.Push(m.currentItems[i])
    end for
    RequestShortEpg(visible)
end sub

sub onItemSelected()
    index = m.itemList.itemSelected
    if index < 0 or index >= m.currentItems.Count() then return
    if m.view.mode = "sources"
        ToggleSource(index)
        return
    end if
    item = m.currentItems[index]
    if item.kind = "Series"
        OpenSeries(item)
    else
        PlayFrom(m.currentItems, index)
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.player.visible then return false

    if key = "right"
        if m.navList.hasFocus()
            m.categoryList.setFocus(true)
            return true
        end if
        if m.categoryList.hasFocus()
            RenderFocusedCategory()
            if m.currentItems.Count() > 0 then m.itemList.setFocus(true)
            return true
        end if
    else if key = "left"
        if m.itemList.hasFocus()
            m.categoryList.setFocus(true)
            return true
        end if
        if m.categoryList.hasFocus()
            m.navList.setFocus(true)
            return true
        end if
    else if key = "back"
        if m.seriesContext <> invalid
            ExitSeries()
            return true
        end if
        if m.itemList.hasFocus()
            m.categoryList.setFocus(true)
            return true
        end if
        if m.categoryList.hasFocus()
            m.navList.setFocus(true)
            return true
        end if
        if m.section <> "home" and m.sources.Count() > 0
            ShowSection("home")
            return true
        end if
        return false ' en el menú de Inicio: Roku cierra el canal
    else if key = "options"
        if m.itemList.hasFocus()
            OnOptionsOnItem()
            return true
        end if
    else if key = "play"
        if m.itemList.hasFocus()
            index = m.itemList.itemFocused
            if index >= 0 and index < m.currentItems.Count() and m.view.mode <> "sources"
                item = m.currentItems[index]
                if item.kind = "Series" then OpenSeries(item) else PlayFrom(m.currentItems, index)
            end if
            return true
        end if
    end if
    return false
end function

sub OnOptionsOnItem()
    index = m.itemList.itemFocused
    if index < 0 or index >= m.currentItems.Count() then return
    item = m.currentItems[index]
    if m.view.mode = "sources"
        RequestDeleteSource(index)
        return
    end if
    ToggleFavorite(item)
end sub

' ======================================================================
'  Favoritos
' ======================================================================

' Devuelve el estado nuevo. "item" puede ser una copia (la que manda el reproductor):
' se avisa también al catálogo.
function ToggleFavorite(item as Object) as Boolean
    if item.kind = "Source" or item.kind = "Episode" then return IsFav(item)
    key = SS_FavoriteKey(item)
    nowFav = not m.favs.DoesExist(key)
    if nowFav
        m.favs[key] = true
    else
        m.favs.Delete(key)
    end if
    SS_SaveFavorites(m.favs)
    SendCatalog({ cmd: "fav", key: key, value: nowFav })
    item.isFavorite = nowFav
    for each other in m.currentItems
        if other.url = item.url and other.sourceId = item.sourceId then other.isFavorite = nowFav
    end for
    if nowFav
        SetStatus("«" + item.name + "» añadido a favoritos.")
    else
        SetStatus("«" + item.name + "» quitado de favoritos.")
    end if
    if (m.section = "favorites" or m.section = "home") and not m.player.visible and m.seriesContext = invalid
        RefreshView(true)
    else
        RefreshVisibleDescriptions()
    end if
    return nowFav
end function

' ======================================================================
'  Series
' ======================================================================

sub OpenSeries(series as Object)
    source = FindSource(series.sourceId)
    if source = invalid
        SetStatus("La fuente de esta serie ya no está disponible.")
        return
    end if
    if source.sourceType = "Xtream"
        SetStatus("Cargando episodios de «" + series.name + "»...")
        m.pendingSeries = series
        StartTask({ mode: "episodes", source: source, seriesId: series.seriesKey })
        return
    end if
    m.pendingSeries = series
    m.episodesToken = NextToken()
    SendCatalog({ cmd: "episodes", token: m.episodesToken, sourceId: source.id, seriesKey: series.seriesKey })
end sub

sub EnterSeries(series as Object, episodes as Object)
    if episodes.Count() = 0
        SetStatus("«" + series.name + "» no tiene episodios disponibles.")
        return
    end if
    for each e in episodes
        e.sortKey = e.season * 10000 + e.episode
        if e.logo = invalid or Len(e.logo) = 0 then e.logo = series.logo
    end for
    episodes.SortBy("sortKey")

    view = NewView(series.name, "Episodios   ·   OK reproducir   ·   Atrás para volver", "Esta serie no tiene episodios.")
    view.mode = "episodes"
    for each e in episodes
        AddToCategory(view, "Temporada " + Str(e.season).Trim(), e)
    end for

    m.seriesContext = {
        previousView: m.view
        previousCategory: m.renderedCategory
        previousItem: m.itemList.itemFocused
        previousItems: m.currentItems
    }
    m.view = view
    ApplyView(false)
    m.itemList.setFocus(true)
    SetStatus(FormatCount(episodes.Count()) + " episodios en " + FormatCount(view.categories.Count()) + " temporadas.")
end sub

sub ExitSeries()
    ctx = m.seriesContext
    m.seriesContext = invalid
    m.view = ctx.previousView
    ApplyView(false)
    cat = ctx.previousCategory
    if cat >= 0 and cat < m.shownCategories.Count()
        m.categoryList.jumpToItem = cat
        m.renderedCategory = cat
        RenderItems(ctx.previousItems, ctx.previousItems.Count())
    end if
    if ctx.previousItem > 0 and ctx.previousItem < m.currentItems.Count() then m.itemList.jumpToItem = ctx.previousItem
    m.itemList.setFocus(true)
    if m.viewDirty then ScheduleRebuild()
end sub

' ======================================================================
'  Reproductor
' ======================================================================

sub PlayFrom(items as Object, index as Integer)
    ' La guía del reproductor lleva hasta 200 elementos alrededor del elegido (antes toda la
    ' categoría): pasar listas enormes al reproductor lo hacía tardar al abrir y al volver.
    queue = []
    m.queueToList = []
    target = 0
    now = EPG_Now()
    epgText = {}
    first = index - 100
    if first < 0 then first = 0
    last = first + 199
    if last > items.Count() - 1 then last = items.Count() - 1
    for i = first to last
        it = items[i]
        if it.kind <> "Series" and it.kind <> "Source"
            if i = index then target = queue.Count()
            queue.Push(it)
            m.queueToList.Push(i)
            if it.kind = "Live"
                text = EpgTextFor(it, now)
                if Len(text) > 0 then epgText[it.url] = text
            end if
        end if
    end for
    if queue.Count() = 0 then return
    m.playerQueue = queue
    accounts = {}
    for each src in m.sources
        if src.sourceType = "Xtream" then accounts[src.id] = { server: src.address, username: src.username, password: src.password }
    end for
    m.player.playRequest = { items: queue, index: target, epgText: epgText, accounts: accounts }
end sub

sub onPlayerNowPlaying()
    item = m.player.nowPlaying
    if item = invalid then return
    SS_AddHistory(item)
    ' Guía del canal actual y de los vecinos, para la barra y la guía del reproductor.
    neighbours = []
    position = -1
    for i = 0 to m.playerQueue.Count() - 1
        if m.playerQueue[i].url = item.url then position = i
    end for
    if position >= 0
        first = position - 3
        if first < 0 then first = 0
        last = position + 8
        if last > m.playerQueue.Count() - 1 then last = m.playerQueue.Count() - 1
        for i = first to last
            neighbours.Push(m.playerQueue[i])
        end for
    end if
    RequestShortEpg(neighbours)
end sub

sub onPlayerFavorite()
    item = m.player.favoriteToggle
    if item = invalid then return
    nowFav = ToggleFavorite(item)
    m.player.favoriteState = { url: item.url, isFavorite: nowFav }
end sub

sub onPlayerClosed()
    m.resume = SS_LoadResume()
    if m.section = "home" and m.seriesContext = invalid then m.viewDirty = true
    index = m.player.closed
    if index >= 0 and index < m.queueToList.Count()
        listIndex = m.queueToList[index]
        if listIndex < m.itemList.content.getChildCount() then m.itemList.jumpToItem = listIndex
    end if
    m.itemList.setFocus(true)
    if m.viewDirty then ScheduleRebuild()
    RefreshVisibleDescriptions()
end sub

sub onDeepLink()
    m.pendingDeepLink = m.top.deepLinkUrl
    TryDeepLink()
end sub

sub TryDeepLink()
    if Len(m.pendingDeepLink) = 0 then return
    m.findToken = NextToken()
    SendCatalog({ cmd: "find", token: m.findToken, url: m.pendingDeepLink })
end sub

' ======================================================================
'  Guía EPG
' ======================================================================

sub RequestShortEpg(items as Object)
    now = EPG_Now()
    bySource = {}
    for each item in items
        if item.kind = "Live" and item.streamId <> invalid and not m.epgPending.DoesExist(item.url)
            fresh = false
            if m.epgShort.DoesExist(item.url)
                fresh = (now - m.epgShort[item.url].fetchedAt) < 900
            end if
            if not fresh
                if not bySource.DoesExist(item.sourceId) then bySource[item.sourceId] = []
                bySource[item.sourceId].Push({ url: item.url, streamId: item.streamId })
                m.epgPending[item.url] = true
            end if
        end if
    end for
    for each sourceId in bySource
        source = FindSource(sourceId)
        if source <> invalid then StartTask({ mode: "epgBatch", source: source, channels: bySource[sourceId] })
    end for
end sub

sub HandleEpgBatch(result as Object)
    now = EPG_Now()
    updates = {}
    for each url in result.extra
        m.epgPending.Delete(url)
        m.epgShort[url] = { programs: result.extra[url], fetchedAt: now }
        text = EPG_Describe(EPG_NowNext(result.extra[url], now))
        if Len(text) > 0 then updates[url] = text
    end for
    RefreshVisibleDescriptions()
    if m.player.visible and updates.Count() > 0 then m.player.epgUpdate = updates
end sub

sub MaybeLoadXmltv()
    for each source in m.sources
        if source.enabled and source.sourceType <> "Xtream" and m.epgInfo.DoesExist(source.id)
            info = m.epgInfo[source.id]
            url = info.url
            if Len(url) > 0 and not m.xmltvRequested.DoesExist(url) and m.xmltvRequested.Count() < 2 and info.ids.Count() > 0
                m.xmltvRequested[url] = true
                SetStatus("Descargando la guía de programación...")
                StartTask({ mode: "epgXmltv", url: url, ids: info.ids })
            end if
        end if
    end for
end sub

sub HandleXmltv(result as Object)
    if result.error <> ""
        SetStatus(result.error)
        return
    end if
    channels = 0
    for each id in result.extra
        m.epgXmltv[id] = result.extra[id]
        channels = channels + 1
    end for
    SetStatus("Guía de programación cargada para " + FormatCount(channels) + " canales.")
    RefreshVisibleDescriptions()
    if m.player.visible
        now = EPG_Now()
        updates = {}
        for each item in m.playerQueue
            text = EpgTextFor(item, now)
            if Len(text) > 0 then updates[item.url] = text
        end for
        if updates.Count() > 0 then m.player.epgUpdate = updates
    end if
end sub

' ======================================================================
'  Carga de fuentes (LoaderTask, máximo 3 a la vez para no saturar el Roku)
' ======================================================================

sub StartTask(request as Object)
    if request.mode = "epgBatch"
        ' La guía va en su propia fila (una a la vez) para no ocupar los huecos de carga.
        m.epgQueue.Push(request)
    else
        m.queue.Push(request)
    end if
    PumpQueue()
end sub

sub PumpQueue()
    while m.epgRunning < 1 and m.epgQueue.Count() > 0
        ' Solo la petición más reciente importa (la de los canales que se ven ahora).
        while m.epgQueue.Count() > 3
            old = m.epgQueue.Shift()
            for each ch in old.channels
                m.epgPending.Delete(ch.url)
            end for
        end while
        LaunchTask(m.epgQueue.Shift())
        m.epgRunning = m.epgRunning + 1
    end while
    while m.running < 3 and m.queue.Count() > 0
        LaunchTask(m.queue.Shift())
        m.running = m.running + 1
    end while
end sub

sub LaunchTask(request as Object)
    m.taskSeq = m.taskSeq + 1
    task = CreateObject("roSGNode", "LoaderTask")
    task.id = "task" + Str(m.taskSeq).Trim()
    task.request = request
    task.observeField("result", "onTaskResult")
    m.tasks[task.id] = task
    task.control = "RUN"
end sub

sub onTaskResult(event as Object)
    task = event.getRoSGNode()
    result = event.getData()
    m.tasks.Delete(task.id)
    if result <> invalid and result.mode = "epgBatch"
        m.epgRunning = m.epgRunning - 1
    else
        m.running = m.running - 1
    end if
    if result <> invalid
        if result.mode = "source"
            HandleSourceResult(result)
        else if result.mode = "episodes"
            HandleEpisodes(result)
        else if result.mode = "epgBatch"
            HandleEpgBatch(result)
        else if result.mode = "epgXmltv"
            HandleXmltv(result)
        else if result.mode = "login"
            HandleLogin(result)
        end if
    end if
    PumpQueue()
end sub

sub LoadAllSources(force as Boolean)
    for each source in m.sources
        if source.enabled
            if source.sourceType = "Xtream"
                LoadSourceKind(source, "Live", force)
                for each kind in ["Movie", "Series"]
                    if m.loadedKinds.DoesExist(source.id + "|" + kind) then LoadSourceKind(source, kind, force)
                end for
            else
                LoadSourceKind(source, "M3U", force)
            end if
        end if
    end for
end sub

' Películas y series de Xtream se piden solo al entrar en esa sección (como en Windows).
sub EnsureXtreamKind(kind as String)
    for each source in m.sources
        if source.enabled and source.sourceType = "Xtream"
            if not m.loadedKinds.DoesExist(source.id + "|" + kind) then LoadSourceKind(source, kind, false)
        end if
    end for
end sub

sub LoadSourceKind(source as Object, kind as String, force as Boolean)
    key = source.id + "|" + kind
    if m.loading.DoesExist(key) then return
    m.loading[key] = true
    StartTask({ mode: "source", source: source, kind: kind, force: force })
    SetStatus("Cargando " + source.name + "...")
end sub

' LoaderTask ya descargó y guardó la copia: el catálogo (otro hilo) la lee. A la pantalla
' no llega la lista, solo cuántos elementos hay.
sub HandleSourceResult(result as Object)
    m.loading.Delete(result.sourceId + "|" + result.kind)
    source = FindSource(result.sourceId)
    if source = invalid or not source.enabled
        ScheduleRebuild()
        return
    end if
    if not result.ok
        if result.error <> "" then SetStatus(result.error)
        ScheduleRebuild()
        return
    end if
    if result.warning <> ""
        SetStatus(result.warning)
    else
        SetStatus(SourceLoadedMessage(source, result))
    end if
    m.pendingLoads = m.pendingLoads + 1
    SendCatalog({ cmd: "load", sourceId: source.id, kind: result.kind })
end sub

sub HandleCatalogLoaded(data as Object)
    m.pendingLoads = m.pendingLoads - 1
    if m.pendingLoads < 0 then m.pendingLoads = 0
    key = data.sourceId + "|" + data.kind
    m.loadedKinds[key] = true
    m.kindCounts[key] = data.total
    if Len(TextOf(data.epgUrl)) > 0 then m.epgInfo[data.sourceId] = { url: data.epgUrl, ids: data.epgIds }
    ScheduleRebuild()
    if not IsLoadingAnything()
        MaybeLoadXmltv()
        TryDeepLink()
    end if
end sub

function SourceLoadedMessage(source as Object, result as Object) as String
    counts = result.counts
    parts = []
    if counts.Live > 0 then parts.Push(FormatCount(counts.Live) + " canales")
    if counts.Movie > 0 then parts.Push(FormatCount(counts.Movie) + " películas")
    if counts.Series > 0 then parts.Push(FormatCount(counts.Series) + " series")
    text = source.name + ": " + parts.Join(", ")
    if result.fromCache then text = text + " (copia guardada)"
    return text + "."
end function

sub HandleEpisodes(result as Object)
    series = m.pendingSeries
    m.pendingSeries = invalid
    if series = invalid then return
    if result.error <> "" and result.items.Count() = 0
        SetStatus(result.error)
        return
    end if
    for each e in result.items
        e.isFavorite = false
    end for
    EnterSeries(series, result.items)
end sub

sub ScheduleRebuild()
    m.rebuildTimer.control = "stop"
    m.rebuildTimer.control = "start"
end sub

sub onRebuildTimer()
    ' No se toca la vista mientras se ve un vídeo o se recorre una serie: se rehace después.
    if m.player.visible or m.seriesContext <> invalid
        m.viewDirty = true
        return
    end if
    m.viewDirty = false
    if m.section = "" then return
    RefreshView(true)
end sub

' ======================================================================
'  Fuentes: añadir, activar, eliminar
' ======================================================================

sub RunSourceAction(index as Integer)
    if index = 0
        ShowKeyboard("Dirección de la lista M3U", "http://", "m3u")
    else if index = 1
        ShowKeyboard("Cuenta Xtream · Servidor (ej. http://servidor:8080) o enlace get.php completo", "http://", "xtServer")
    else if index = 2
        SetStatus("Actualizando todas las fuentes...")
        LoadAllSources(true)
        m.view = BuildSourcesView()
        ApplyView(true)
    else if index = 3
        for each s in m.sources
            CS_DeleteSource(s.id)
        end for
        SetStatus("Copias guardadas borradas. La próxima carga descargará las listas de nuevo.")
    end if
end sub

sub ToggleSource(index as Integer)
    if index >= m.sources.Count() then return
    source = m.sources[index]
    source.enabled = not source.enabled
    SS_SaveSources(m.sources)
    SendSourcesToCatalog()
    if source.enabled
        if source.sourceType = "Xtream" then LoadSourceKind(source, "Live", false) else LoadSourceKind(source, "M3U", false)
        SetStatus("«" + source.name + "» activada.")
    else
        ForgetSource(source.id)
        SetStatus("«" + source.name + "» desactivada.")
    end if
    m.view = BuildSourcesView()
    ApplyView(true)
end sub

' Olvida lo cargado de una fuente (desactivada o eliminada).
sub ForgetSource(id as String)
    SendCatalog({ cmd: "drop", sourceId: id })
    for each table in [m.loadedKinds, m.kindCounts]
        keys = []
        for each key in table
            if left(key, Len(id) + 1) = id + "|" then keys.Push(key)
        end for
        for each key in keys
            table.Delete(key)
        end for
    end for
    m.epgInfo.Delete(id)
    ScheduleRebuild()
end sub

sub RequestDeleteSource(index as Integer)
    if index >= m.sources.Count() then return
    source = m.sources[index]
    if m.pendingDelete = source.id
        m.pendingDelete = ""
        m.deleteTimer.control = "stop"
        kept = []
        for each s in m.sources
            if s.id <> source.id then kept.Push(s)
        end for
        m.sources = kept
        SS_SaveSources(m.sources)
        SendSourcesToCatalog()
        ForgetSource(source.id)
        CS_DeleteSource(source.id)
        SetStatus("«" + source.name + "» eliminada.")
        m.view = BuildSourcesView()
        ApplyView(true)
        return
    end if
    m.pendingDelete = source.id
    m.deleteTimer.control = "stop"
    m.deleteTimer.control = "start"
    SetStatus("Pulsa * otra vez para eliminar «" + source.name + "».")
end sub

sub onDeleteTimer()
    if m.pendingDelete <> ""
        m.pendingDelete = ""
        SetStatus("")
    end if
end sub

' ======================================================================
'  Teclado en pantalla
' ======================================================================

sub ShowKeyboard(title as String, text as String, purpose as String)
    dlg = CreateObject("roSGNode", "StandardKeyboardDialog")
    if dlg = invalid then dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = title
    dlg.text = text
    dlg.buttons = ["Aceptar", "Cancelar"]
    dlg.observeField("buttonSelected", "onKeyboardButton")
    m.keyboardPurpose = purpose
    m.keyboardDialog = dlg
    m.top.dialog = dlg
end sub

sub onKeyboardButton()
    dlg = m.keyboardDialog
    if dlg = invalid then return
    accepted = (dlg.buttonSelected = 0)
    text = TextOf(dlg.text).Trim()
    m.keyboardDialog = invalid
    dlg.close = true
    purpose = m.keyboardPurpose
    if accepted
        HandleKeyboardText(purpose, text)
    else
        if purpose = "search" then m.navList.setFocus(true) else m.categoryList.setFocus(true)
    end if
end sub

sub HandleKeyboardText(purpose as String, text as String)
    if purpose = "search"
        m.searchQuery = text
        if Len(text) = 0
            m.navList.setFocus(true)
            return
        end if
        ShowSection("search")
        if m.currentItems.Count() > 0 then m.itemList.setFocus(true) else m.categoryList.setFocus(true)
        return
    end if

    if purpose = "m3u"
        lower = LCase(text)
        if left(lower, 7) <> "http://" and left(lower, 8) <> "https://"
            SetStatus("La dirección debe empezar por http:// o https://")
            m.categoryList.setFocus(true)
            return
        end if
        for each s in m.sources
            if s.sourceType = "M3UUrl" and LCase(s.address) = lower
                SetStatus("Esa lista ya está en tus fuentes.")
                m.categoryList.setFocus(true)
                return
            end if
        end for
        source = SS_NewM3uSource(text)
        AddSource(source, "M3U")
        return
    end if

    if purpose = "xtServer"
        parsed = ParseXtreamLink(text)
        if parsed <> invalid
            ' Enlace get.php completo: ya trae usuario y contraseña.
            m.xtDraft = parsed
            StartXtreamLogin()
            return
        end if
        m.xtDraft = { server: NormalizeServer(text), user: "", pass: "" }
        ShowKeyboard("Cuenta Xtream · Usuario", "", "xtUser")
        return
    end if

    if purpose = "xtUser"
        m.xtDraft.user = text
        ShowKeyboard("Cuenta Xtream · Contraseña", "", "xtPass")
        return
    end if

    if purpose = "xtPass"
        m.xtDraft.pass = text
        StartXtreamLogin()
        return
    end if
end sub

function NormalizeServer(text as String) as String
    s = text.Trim()
    lower = LCase(s)
    if left(lower, 7) <> "http://" and left(lower, 8) <> "https://" then s = "http://" + s
    return XC_BaseUrl(s)
end function

' "http://servidor:8080/get.php?username=U&password=P&type=m3u_plus" -> { server, user, pass }
function ParseXtreamLink(text as String) as Dynamic
    lower = LCase(text)
    if Instr(1, lower, "username=") = 0 or Instr(1, lower, "password=") = 0 then return invalid
    q = Instr(1, text, "?")
    if q = 0 then return invalid
    base = left(text, q - 1)
    slash = 0
    schemeEnd = Instr(1, base, "://")
    if schemeEnd > 0 then slash = Instr(schemeEnd + 3, base, "/")
    if slash > 0 then base = left(base, slash - 1)
    user = ""
    pass = ""
    xfer = CreateObject("roUrlTransfer")
    for each pair in Mid(text, q + 1).Split("&")
        eq = Instr(1, pair, "=")
        if eq > 0
            name = LCase(left(pair, eq - 1))
            value = xfer.Unescape(Mid(pair, eq + 1))
            if name = "username" then user = value
            if name = "password" then pass = value
        end if
    end for
    if Len(user) = 0 or Len(pass) = 0 then return invalid
    return { server: NormalizeServer(base), user: user, pass: pass }
end function

sub StartXtreamLogin()
    d = m.xtDraft
    for each s in m.sources
        if s.sourceType = "Xtream" and LCase(s.address) = LCase(d.server) and LCase(s.username) = LCase(d.user)
            SetStatus("Esa cuenta Xtream ya está en tus fuentes.")
            m.categoryList.setFocus(true)
            return
        end if
    end for
    SetStatus("Comprobando la cuenta Xtream en " + d.server + "...")
    m.categoryList.setFocus(true)
    StartTask({ mode: "login", server: d.server, username: d.user, password: d.pass })
end sub

sub HandleLogin(result as Object)
    d = m.xtDraft
    m.xtDraft = invalid
    if d = invalid then return
    if result.error <> ""
        SetStatus("No se pudo añadir la cuenta: " + result.error + " Vuelve a intentarlo con «Añadir cuenta Xtream».")
        return
    end if
    AddSource(SS_NewXtreamSource(d.server, d.user, d.pass), "Live")
end sub

sub AddSource(source as Object, kind as String)
    m.sources.Push(source)
    SS_SaveSources(m.sources)
    SendSourcesToCatalog()
    LoadSourceKind(source, kind, true)
    SetStatus("«" + source.name + "» añadida. Cargando...")
    if m.section = "sources"
        m.view = BuildSourcesView()
        ApplyView(true)
    end if
    m.categoryList.setFocus(true)
end sub
