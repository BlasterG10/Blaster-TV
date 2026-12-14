' Compartido por MediaListItem y GuideListItem. La lista no dibuja su propio foco
' (drawFocusFeedback="false"): el resaltado lo pinta la fila, con los colores de Titan TV.
sub init()
    m.bg = m.top.findNode("bg")
    m.accent = m.top.findNode("accent")
    m.logo = m.top.findNode("logo")
    m.title = m.top.findNode("title")
    m.subtitle = m.top.findNode("subtitle")
    m.badge = m.top.findNode("badge")
    m.progressBg = m.top.findNode("progressBg")
    m.progress = m.top.findNode("progress")
    m.normalColor = m.bg.color
end sub

sub onContentChanged()
    content = m.top.itemContent
    if content = invalid then return
    m.title.text = content.title
    m.subtitle.text = content.description
    m.badge.text = content.shortDescriptionLine2
    m.logo.uri = content.HDPosterUrl
    ' "AHORA" en la guía del reproductor: marca el canal que se está viendo.
    m.accent.visible = (content.shortDescriptionLine1 = "current")
    ' Progreso de "seguir donde lo dejaste" (0-100 en el campo rating de la fila).
    if m.progress <> invalid
        pct = 0
        if content.rating <> invalid and content.rating <> "" then pct = Val(content.rating)
        if pct > 0
            m.progressBg.visible = true
            m.progress.visible = true
            m.progress.width = Int(m.progressBg.width * pct / 100)
        else
            m.progressBg.visible = false
            m.progress.visible = false
        end if
    end if
end sub

sub onFocusChanged()
    focused = m.top.focusPercent > 0.5
    if focused and m.top.listHasFocus
        m.bg.color = "0x004A77FF"
    else if focused
        m.bg.color = "0x1C2A38FF"
    else
        m.bg.color = m.normalColor
    end if
end sub
