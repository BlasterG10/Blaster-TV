' Presentación animada del logo al abrir Titan TV. La animación la hace el propio Roku
' (un nodo Animation con fotogramas clave), así que no hay código por fotograma que se congele.
' Cualquier tecla la salta.
sub init()
    m.done = false
    m.anim = m.top.findNode("introAnim")
    m.anim.observeField("state", "onAnimState")
    m.anim.control = "start"
end sub

sub onAnimState()
    if m.anim.state = "stopped" then FinishIntro()
end sub

sub onSkip()
    FinishIntro()
end sub

sub FinishIntro()
    if m.done then return
    m.done = true
    m.anim.control = "stop"
    m.top.visible = false
    m.top.finished = true
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if press then FinishIntro()
    return true
end function
