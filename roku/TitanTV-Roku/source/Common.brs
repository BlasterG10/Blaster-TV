' Utilidades compartidas por la pantalla (MainScene) y el catálogo (CatalogTask).

function FormatCount(n as Integer) as String
    s = Str(n).Trim()
    if n < 1000 then return s
    out = ""
    while Len(s) > 3
        out = "." + right(s, 3) + out
        s = left(s, Len(s) - 3)
    end while
    return s + out
end function

function KindForSection(section as String) as String
    if section = "movie" then return "Movie"
    if section = "series" then return "Series"
    return "Live"
end function

function KindLabel(kind as String) as String
    if kind = "Movie" then return "Películas"
    if kind = "Series" then return "Series"
    if kind = "Episode" then return "Episodios"
    return "TV en vivo"
end function

function SectionLabel(section as String) as String
    if section = "home" then return "Inicio"
    if section = "live" then return "TV en vivo"
    if section = "movie" then return "Películas"
    if section = "series" then return "Series"
    if section = "favorites" then return "Favoritos"
    if section = "search" then return "Buscar"
    if section = "sources" then return "Fuentes"
    return ""
end function

function TextOf(v as Dynamic) as String
    if v = invalid then return ""
    if GetInterface(v, "ifString") <> invalid then return v
    return ""
end function

function NumberOf(v as Dynamic) as Integer
    if v = invalid then return 0
    if GetInterface(v, "ifInt") <> invalid then return v
    if GetInterface(v, "ifFloat") <> invalid or GetInterface(v, "ifDouble") <> invalid then return Int(v)
    return 0
end function

function NewView(title as String, subtitle as String, emptyText as String) as Object
    return { title: title, subtitle: subtitle, emptyText: emptyText, mode: "list", categories: [], byCategory: {} }
end function

sub AddToCategory(view as Object, name as String, item as Object)
    if Len(name) = 0 then name = "General"
    if not view.byCategory.DoesExist(name)
        view.byCategory[name] = []
        view.categories.Push(name)
    end if
    view.byCategory[name].Push(item)
end sub

sub AddCategoryList(view as Object, name as String, items as Object)
    view.categories.Push(name)
    view.byCategory[name] = items
end sub
