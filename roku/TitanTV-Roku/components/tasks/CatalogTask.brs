' Catálogo de Titan TV para Roku en un hilo propio.
' Con miles de canales, tener las listas en la pantalla (MainScene) la congelaba: copiar el catálogo
' entre hilos, agruparlo por categoría y recorrerlo para Inicio o Buscar. Aquí viven las listas
' completas; a la pantalla solo llegan los nombres de las categorías y la página que se ve.
'
' Peticiones (campo request): { cmd, token, ... }
'   sources  { enabled: { sourceId: true } }        fuentes activas
'   load     { sourceId, kind }                     leer la copia guardada que dejó LoaderTask
'   drop     { sourceId }                           olvidar una fuente
'   fav      { key, value }                         favorito cambiado
'   view     { section, query, hasSources, loading, category }   vista + página de una categoría
'   category { section, index }                     página de otra categoría de la última vista
'   episodes { sourceId, seriesKey }                episodios de una serie de lista M3U
'   find     { url }                                elemento por dirección (deep link)

sub init()
    m.top.functionName = "CT_Run"
end sub

sub CT_Run()
    port = CreateObject("roMessagePort")
    m.top.observeField("request", port)
    m.data = {}
    m.enabled = {}
    m.favs = SS_LoadFavorites()
    m.cache = {}
    m.lastView = invalid
    m.query = ""
    m.hasSources = true
    m.loadingAny = false
    m.pendingBuild = []
    m.top.ready = true
    while true
        ' Si no llega nada en 0,3 s, aprovecha para dejar agrupada una sección pendiente.
        msg = wait(300, port)
        if type(msg) = "roSGNodeEvent"
            req = msg.getData()
            if req <> invalid and req.cmd <> invalid then CT_Handle(req)
        else if msg = invalid and m.pendingBuild.Count() > 0
            section = m.pendingBuild.Shift()
            if not m.cache.DoesExist(section)
                view = BuildView(section)
                if view.categories.Count() > 0 then m.cache[section] = view
            end if
        end if
    end while
end sub

sub CT_Reply(out as Object)
    m.top.response = out
end sub

sub CT_Handle(req as Object)
    cmd = req.cmd
    if cmd = "sources"
        m.enabled = req.enabled
        for each id in m.data
            if not m.enabled.DoesExist(id) then m.data.Delete(id)
        end for
        m.cache = {}
    else if cmd = "drop"
        m.data.Delete(req.sourceId)
        m.cache = {}
    else if cmd = "load"
        CT_Load(req)
    else if cmd = "fav"
        if req.value then m.favs[req.key] = true else m.favs.Delete(req.key)
    else if cmd = "view"
        CT_View(req)
    else if cmd = "category"
        CT_Category(req)
    else if cmd = "episodes"
        CT_Episodes(req)
    else if cmd = "find"
        CT_Find(req)
    end if
end sub

sub CT_Load(req as Object)
    out = { cmd: "loaded", token: req.token, sourceId: req.sourceId, kind: req.kind, total: 0, epgUrl: "", epgIds: [] }
    entry = CS_Load(req.sourceId, req.kind)
    if entry <> invalid and m.enabled.DoesExist(req.sourceId)
        items = entry.items
        if req.kind = "Movie" or req.kind = "Series" then items = XC_KeepNewest(items)
        if not m.data.DoesExist(req.sourceId) then m.data[req.sourceId] = {}
        m.data[req.sourceId][req.kind] = items
        for each section in CT_SectionsFor(req.kind)
            m.cache.Delete(section)
        end for
        total = 0
        for each item in items
            if item.kind <> "Episode" then total = total + 1
        end for
        out.total = total
        ' Guía XMLTV de listas M3U: qué canales la necesitan.
        epgUrl = TextOf(entry.epgUrl)
        if req.kind = "M3U" and Len(epgUrl) > 0
            ids = {}
            for each item in items
                epgId = TextOf(item.epgId)
                if item.kind = "Live" and Len(epgId) > 0 then ids[LCase(epgId)] = true
            end for
            for each id in ids
                out.epgIds.Push(id)
            end for
            out.epgUrl = epgUrl
        end if
    end if
    CT_Reply(out)
    ' Se deja agrupada ya la sección correspondiente, mientras el usuario está en otra pantalla:
    ' así al entrar aparece al instante.
    if entry <> invalid
        for each section in CT_SectionsFor(req.kind)
            m.pendingBuild.Push(section)
        end for
    end if
end sub

function CT_SectionsFor(kind as String) as Object
    sections = []
    if kind = "Live" or kind = "M3U" then sections.Push("live")
    if kind = "Movie" or kind = "M3U" then sections.Push("movie")
    if kind = "Series" or kind = "M3U" then sections.Push("series")
    return sections
end function

' Listas de las fuentes activas (referencias, sin copiar).
function ActiveLists() as Object
    lists = []
    for each id in m.data
        if m.enabled.DoesExist(id)
            for each kind in m.data[id]
                lists.Push(m.data[id][kind])
            end for
        end if
    end for
    return lists
end function

function IsFav(item as Object) as Boolean
    return m.favs.DoesExist(item.sourceId + "|" + item.url)
end function

' Copia de los elementos de una página, con el favorito marcado. Máximo 800 por página:
' es lo que se pasa a la pantalla.
function CT_Page(items as Object) as Object
    page = []
    last = items.Count() - 1
    if last > 799 then last = 799
    for i = 0 to last
        item = items[i]
        item.isFavorite = IsFav(item)
        page.Push(item)
    end for
    return page
end function

sub CT_View(req as Object)
    section = req.section
    m.query = TextOf(req.query)
    m.hasSources = req.hasSources
    m.loadingAny = req.loading
    view = invalid
    if section = "live" or section = "movie" or section = "series"
        if m.cache.DoesExist(section) then view = m.cache[section]
        if view = invalid
            view = BuildView(section)
            if view.categories.Count() > 0 or not m.loadingAny then m.cache[section] = view
        end if
    else
        view = BuildView(section)
    end if
    m.lastView = view
    counts = []
    for each name in view.categories
        counts.Push(view.byCategory[name].Count())
    end for
    index = 0
    if Len(TextOf(req.category)) > 0
        for i = 0 to view.categories.Count() - 1
            if view.categories[i] = req.category then index = i
        end for
    end if
    items = []
    total = 0
    if view.categories.Count() > 0
        list = view.byCategory[view.categories[index]]
        items = CT_Page(list)
        total = list.Count()
    end if
    CT_Reply({ cmd: "view", token: req.token, section: section, title: view.title, subtitle: view.subtitle, emptyText: view.emptyText, mode: view.mode, categories: view.categories, counts: counts, index: index, items: items, total: total })
end sub

sub CT_Category(req as Object)
    out = { cmd: "category", token: req.token, index: req.index, items: [], total: 0 }
    view = m.lastView
    if view <> invalid and req.index >= 0 and req.index < view.categories.Count()
        list = view.byCategory[view.categories[req.index]]
        out.items = CT_Page(list)
        out.total = list.Count()
    end if
    CT_Reply(out)
end sub

sub CT_Episodes(req as Object)
    episodes = []
    if m.data.DoesExist(req.sourceId)
        for each kind in m.data[req.sourceId]
            for each item in m.data[req.sourceId][kind]
                if item.kind = "Episode" and item.seriesKey = req.seriesKey then episodes.Push(item)
            end for
        end for
    end if
    CT_Reply({ cmd: "episodes", token: req.token, items: episodes })
end sub

sub CT_Find(req as Object)
    found = invalid
    for each list in ActiveLists()
        for each item in list
            if item.url = req.url and item.kind <> "Series" then found = item
        end for
        if found <> invalid then exit for
    end for
    if found = invalid
        CT_Reply({ cmd: "find", token: req.token, found: false })
    else
        CT_Reply({ cmd: "find", token: req.token, found: true, item: found })
    end if
end sub

' ======================================================================
'  Vistas (qué categorías y elementos se muestran en cada sección)
' ======================================================================



function EmptyTextFor(section as String) as String
    if not m.hasSources then return "No hay fuentes todavía. Ve a «Fuentes» y añade una lista M3U o una cuenta Xtream."
    if m.loadingAny then return "Cargando tus fuentes..."
    if section = "movie" then return "No hay películas en tus fuentes activas. Conecta una cuenta Xtream o añade una lista M3U con películas (archivos .mp4/.mkv o direcciones /movie/)."
    if section = "home" then return "Aquí verás lo que dejaste a medias, tus favoritos, estrenos y lo recomendado para hoy. Empieza por «TV en vivo», «Películas» o «Series»."
    if section = "series" then return "No hay series en tus fuentes activas. Conecta una cuenta Xtream o añade una lista M3U con episodios (títulos como S01E02)."
    return "No hay canales en vivo en tus fuentes activas."
end function

function BuildView(section as String) as Object
    if section = "live" or section = "movie" or section = "series"
        kind = KindForSection(section)
        view = NewView(SectionLabel(section), "", "")
        groups = view.byCategory
        names = view.categories
        for each list in ActiveLists()
            for each item in list
                if item.kind = kind
                    name = TextOf(item.category)
                    group = groups[name]
                    if group = invalid
                        if Len(name) = 0 then name = "General"
                        group = groups[name]
                        if group = invalid
                            group = []
                            groups[name] = group
                            names.Push(name)
                        end if
                    end if
                    group.Push(item)
                end if
            end for
        end for
        view.categories.Sort("i")
        total = 0
        for each name in view.categories
            total = total + view.byCategory[name].Count()
        end for
        view.subtitle = FormatCount(total) + " elementos en " + FormatCount(view.categories.Count()) + " categorías   ·   OK reproducir   ·   * favorito"
        if total = 0 then view.emptyText = EmptyTextFor(section)
        return view
    end if

    if section = "favorites"
        view = NewView("Favoritos", "Tus canales, películas y series guardados   ·   * quitar", "Todavía no tienes favoritos. Pulsa * sobre cualquier canal, película o serie para guardarlo aquí.")
        temp = NewView("", "", "")
        favUrls = {}
        for each key in m.favs
            bar = Instr(1, key, "|")
            if bar > 0 then favUrls[Mid(key, bar + 1)] = true
        end for
        if favUrls.Count() > 0
            for each list in ActiveLists()
                for each item in list
                    if favUrls.DoesExist(item.url)
                        if IsFav(item) and item.kind <> "Episode" then AddToCategory(temp, KindLabel(item.kind), item)
                    end if
                end for
            end for
        end if
        for each name in ["TV en vivo", "Películas", "Series"]
            if temp.byCategory.DoesExist(name) then AddCategoryList(view, name, temp.byCategory[name])
        end for
        return view
    end if

    if section = "home" then return BuildHomeView()

    if section = "recent"
        view = NewView("Continuar viendo", "Lo último que abriste en este Roku", "Aún no has reproducido nada.")
        history = SS_LoadHistory()
        if history.Count() = 0 then return view
        index = {}
        for each list in ActiveLists()
            for each item in list
                index[SS_FavoriteKey(item)] = item
            end for
        end for
        for each h in history
            key = TextOf(h.sourceId) + "|" + TextOf(h.url)
            if index.DoesExist(key)
                AddToCategory(view, "Recientes", index[key])
            else
                AddToCategory(view, "Recientes", NormalizeItem(h))
            end if
        end for
        return view
    end if

    if section = "search"
        q = LCase(m.query)
        view = NewView("Buscar: «" + m.query + "»", "OK en «Buscar» del menú para cambiar la búsqueda", "Sin resultados para «" + m.query + "».")
        if Len(q) = 0 then return view
        counts = { Live: 0, Movie: 0, Series: 0 }
        temp = NewView("", "", "")
        for each list in ActiveLists()
            for each item in list
                if counts.DoesExist(item.kind)
                    if counts[item.kind] < 300 and Instr(1, LCase(item.name), q) > 0
                        counts[item.kind] = counts[item.kind] + 1
                        AddToCategory(temp, KindLabel(item.kind), item)
                    end if
                end if
            end for
        end for
        for each name in ["TV en vivo", "Películas", "Series"]
            if temp.byCategory.DoesExist(name) then AddCategoryList(view, name, temp.byCategory[name])
        end for
        return view
    end if

    return NewView("", "", "")
end function

' Inicio: como la portada de Titan TV, en filas (aquí categorías) que cambian cada día.
function BuildHomeView() as Object
    view = NewView("Inicio", "Seguir viendo, estrenos y lo recomendado para hoy   ·   OK reproducir   ·   * favorito", "")
    ' Solo se buscan las direcciones que hacen falta (historial, a medias y favoritos): recorrer
    ' miles de elementos armando claves era lo más lento de Inicio.
    history = SS_LoadHistory()
    resumeOrder = SS_ResumeOrder()
    wanted = {}
    for each h in history
        wanted[TextOf(h.url)] = true
    end for
    for each key in resumeOrder
        bar = Instr(1, key, "|")
        if bar > 0 then wanted[Mid(key, bar + 1)] = true
    end for
    for each key in m.favs
        bar = Instr(1, key, "|")
        if bar > 0 then wanted[Mid(key, bar + 1)] = true
    end for
    index = {}
    movies = []
    series = []
    live = []
    for each id in m.data
        if m.enabled.DoesExist(id)
            for each kind in m.data[id]
                list = m.data[id][kind]
                if kind = "Live"
                    live.Append(list)
                else if kind = "Movie"
                    movies.Append(list)
                else if kind = "Series"
                    series.Append(list)
                else
                    for each item in list
                        if item.kind = "Movie"
                            movies.Push(item)
                        else if item.kind = "Series"
                            series.Push(item)
                        else if item.kind = "Live"
                            live.Push(item)
                        end if
                    end for
                end if
                if wanted.Count() > 0
                    for each item in list
                        if wanted.DoesExist(item.url) then index[item.sourceId + "|" + item.url] = item
                    end for
                end if
            end for
        end if
    end for

    ' Seguir viendo: películas y capítulos a medias, el más reciente primero.
    resumeItems = []
    history = SS_LoadHistory()
    byKey = {}
    for each h in history
        byKey[TextOf(h.sourceId) + "|" + TextOf(h.url)] = h
    end for
    resume = SS_LoadResume()
    for each key in SS_ResumeOrder()
        if resume.DoesExist(key)
            if index.DoesExist(key)
                resumeItems.Push(index[key])
            else if byKey.DoesExist(key)
                resumeItems.Push(NormalizeItem(byKey[key]))
            end if
        end if
    end for
    if resumeItems.Count() > 0 then AddCategoryList(view, "Seguir viendo", resumeItems)

    recent = []
    for each h in history
        key = TextOf(h.sourceId) + "|" + TextOf(h.url)
        if index.DoesExist(key) then recent.Push(index[key]) else recent.Push(NormalizeItem(h))
    end for
    if recent.Count() > 0 then AddCategoryList(view, "Vistos recientemente", recent)

    favs = []
    for each key in index
        if m.favs.DoesExist(key) and index[key].kind <> "Episode" then favs.Push(index[key])
    end for
    if favs.Count() > 0 then AddCategoryList(view, "Mis favoritos", favs)

    newest = NewestOf(movies, 60)
    if newest.Count() > 0 then AddCategoryList(view, "Estrenos", newest)
    newSeries = NewestOf(series, 60)
    if newSeries.Count() > 0 then AddCategoryList(view, "Series nuevas", newSeries)
    daily = DailyPick(movies, 40, 7)
    if daily.Count() > 0 then AddCategoryList(view, "Recomendado para hoy", daily)
    dailySeries = DailyPick(series, 30, 13)
    if dailySeries.Count() > 0 then AddCategoryList(view, "Series para hoy", dailySeries)
    dailyLive = DailyPick(live, 30, 29)
    if dailyLive.Count() > 0 then AddCategoryList(view, "Canales para hoy", dailyLive)

    if view.categories.Count() = 0 then view.emptyText = EmptyTextFor("home")
    return view
end function

' Los más nuevos según la fecha que da Xtream (added / last_modified).
function NewestOf(items as Object, limit as Integer) as Object
    dated = []
    for each item in items
        if item.added <> invalid
            if item.added > 0 then dated.Push(item)
        end if
    end for
    if dated.Count() = 0 then return []
    dated.SortBy("added", "r")
    out = []
    for each item in dated
        if out.Count() >= limit then exit for
        out.Push(item)
    end for
    return out
end function

' Selección que cambia cada día pero es la misma durante el día (como "Recomendado para hoy").
function DailyPick(items as Object, limit as Integer, salt as Integer) as Object
    count = items.Count()
    if count = 0 then return []
    dt = CreateObject("roDateTime")
    day = Int(dt.AsSeconds() / 86400)
    ' Números pequeños: los enteros de BrightScript son de 32 bits.
    seed = (day * 7919 + salt * 104729) mod 1000003
    out = []
    used = {}
    tries = 0
    while out.Count() < limit and out.Count() < count and tries < limit * 4
        seed = (seed * 1103 + 11) mod 1000003
        i = seed mod count
        k = Str(i).Trim()
        if not used.DoesExist(k)
            used[k] = true
            out.Push(items[i])
        end if
        tries = tries + 1
    end while
    return out
end function


' Historial guardado de una fuente que ya no está cargada: se completa lo mínimo para mostrarlo.
function NormalizeItem(h as Object) as Object
    return {
        name: TextOf(h.name)
        url: TextOf(h.url)
        category: TextOf(h.category)
        logo: TextOf(h.logo)
        epgId: ""
        source: TextOf(h.source)
        sourceId: TextOf(h.sourceId)
        kind: TextOf(h.kind)
        seriesKey: TextOf(h.seriesKey)
        season: NumberOf(h.season)
        episode: NumberOf(h.episode)
        isFavorite: m.favs.DoesExist(TextOf(h.sourceId) + "|" + TextOf(h.url))
    }
end function
