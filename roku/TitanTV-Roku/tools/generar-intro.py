# Genera la presentación animada de Titan TV para Roku: capas PNG + IntroScreen.xml.
# Misma línea de tiempo que SplashIntro.tsx / TitanSplash.kt, en 1280x720 (2/3 de 1920x1080).
import math, os, subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = "/home/claude/blaster-tv/roku/TitanTV-Roku"
FONT = "/home/claude/blaster-tv/desktop/TitanTV/android/assets/titan_display.ttf"
INTER = "/usr/share/fonts/opentype/inter/Inter-Medium.otf"
OUT = ROOT + "/images/intro"; os.makedirs(OUT, exist_ok=True)
S = 2/3; W, H = 1280, 720
DUR = 4.3; END = 4.65

def clamp(x,a=0,b=1): return min(b,max(a,x))
def seg(t,a,b): return clamp((t-a)/(b-a))
def eOut(x): return 1-(1-x)**3
def eInOut(x): return 4*x*x*x if x<.5 else 1-(-2*x+2)**3/2
def eBack(x):
    c1=1.9; return 1+(c1+1)*(x-1)**3+c1*(x-1)**2
def eElastic(x):
    if x in (0,1): return x
    return 2**(-10*x)*math.sin((x*10-.75)*(2*math.pi)/3)+1
def lerp(a,b,x): return a+(b-a)*x

# ---------- piezas del logo (SVG original, viewBox ampliado para el brillo) ----------
GRAD = '''<defs><linearGradient id="a" gradientUnits="userSpaceOnUse" x1="74" y1="70" x2="438" y2="442">
<stop offset="0" stop-color="#66F0D2"/><stop offset=".48" stop-color="#46B9F5"/><stop offset="1" stop-color="#7566FF"/></linearGradient>
<filter id="g" filterUnits="userSpaceOnUse" x="-64" y="-64" width="640" height="640"><feGaussianBlur stdDeviation="18" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>'''
PIECES = {
 "screen": '<rect x="105" y="132" width="302" height="237" rx="52" fill="#0D1725" stroke="url(#a)" stroke-width="13"/><rect x="122" y="149" width="268" height="203" rx="38" fill="#0A111C"/>',
 "ant": '<path d="M171 93 256 50l85 43" stroke="url(#a)" stroke-linecap="round" stroke-linejoin="round" stroke-width="13" fill="none"/>',
 "th": '<path d="M122 218h93" stroke="url(#a)" stroke-linecap="round" stroke-width="25"/>',
 "tv": '<path d="M168 218v86" stroke="url(#a)" stroke-linecap="round" stroke-width="25"/>',
 "play": '<path d="m242 196 92 54-92 54V196Z" fill="url(#a)"/>',
 "stand": '<path d="M197 405h118" stroke="url(#a)" stroke-linecap="round" stroke-width="15" fill="none"/><path d="M225 381v24m62-24v24" stroke="url(#a)" stroke-linecap="round" stroke-width="13" fill="none"/>',
}
LOGO = 500*S; k = LOGO/512; P = round(640*k)   # lienzo de cada pieza
for name, body in PIECES.items():
    glow = name != "screen" or True
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-64 -64 640 640">{GRAD}<g filter="url(#g)">{body}</g></svg>'
    open("/tmp/p.svg","w").write(svg)
    subprocess.run(["rsvg-convert","-w",str(P),"-h",str(P),"/tmp/p.svg","-o",f"{OUT}/{name}.png"],check=True)
# coordenadas locales: origen del grupo "logo" = centro (256,245) del logo
def loc(x,y): return ((x+64)*k, (y+64)*k)
ox, oy = loc(256,245)
PX, PY = -ox, -oy      # posición de cada póster dentro del grupo

# ---------- halo, barrido, partículas, brillo ----------
halo = Image.new("RGBA",(W,H),(5,9,15,255)); d = ImageDraw.Draw(halo)
cx, cy = 640, 347
for i in range(120,0,-1):
    f = i/120; rx, ry = 600*f, 413*f
    a = (1-f)
    col = (int(lerp(5,0x16,a)), int(lerp(9,0x40,a)), int(lerp(15,0x6A,a)), 255)
    d.ellipse([cx-rx,cy-ry,cx+rx,cy+ry], fill=col)
halo = halo.filter(ImageFilter.GaussianBlur(20)); halo.convert("RGB").save(f"{OUT}/halo.jpg", quality=90)
def aurora(x):
    stops=[(0,(0x66,0xF0,0xD2)),(.5,(0x46,0xB9,0xF5)),(1,(0x75,0x66,0xFF))]
    for (p0,c0),(p1,c1) in zip(stops,stops[1:]):
        if x<=p1:
            u=(x-p0)/(p1-p0); return tuple(int(lerp(c0[j],c1[j],u)) for j in range(3))
    return stops[-1][1]
sw = Image.new("RGBA",(W,6))
for x in range(W):
    c = aurora(x/W)
    for y in range(6): sw.putpixel((x,y), c+(255 if 1<=y<=4 else 90,))
sw.save(f"{OUT}/sweep.png")
for i,c in enumerate(["#66F0D2","#46B9F5","#7566FF"]):
    im = Image.new("RGBA",(8,8)); ImageDraw.Draw(im).ellipse([0,0,7,7], fill=c); im.save(f"{OUT}/dot{i}.png")
sh = Image.new("RGBA",(110,120))
for x in range(110):
    a = int(255*0.75*math.sin(math.pi*x/109))
    for y in range(120): sh.putpixel((x,y),(255,255,255,a))
sh = sh.transform(sh.size, Image.AFFINE, (1,0.36,-22,0,1,0)); sh.save(f"{OUT}/shine.png")

# ---------- letras TITAN TV (fuente Audiowide como en Windows/Android) ----------
FS = round(170*S); font = ImageFont.truetype(FONT, FS); SP = .04; GAP = 10*S
letters=[]; x=0
for i,ch in enumerate("TITAN TV"):
    if ch==" ": x += FS*.28; continue
    bb = font.getbbox(ch); w = font.getlength(ch)
    pad = 14; iw = int(w)+pad*2; ih = FS+pad*2+10
    mask = Image.new("L",(iw,ih)); ImageDraw.Draw(mask).text((pad,pad),ch,font=font,fill=255)
    fill = Image.new("RGBA",(iw,ih))
    for yy in range(ih):
        for xx in range(iw):
            if i>=6: c = aurora(clamp((x+xx)/700))
            else:
                v = yy/ih; c = tuple(int(lerp(a,b,clamp(v/0.55))) if v<.55 else int(lerp(b,c2,(v-.55)/.45)) for a,b,c2 in zip((255,255,255),(0xDD,0xEB,0xFF),(0x8F,0xB4,0xE6)))
            fill.putpixel((xx,yy), c+(255,))
    fill.putalpha(mask)
    glow = Image.new("RGBA",(iw,ih),(0x46,0xB9,0xF5,0)); ga = mask.filter(ImageFilter.GaussianBlur(7)).point(lambda p:int(p*.55)); glow.putalpha(ga)
    out = Image.alpha_composite(glow, fill); out.save(f"{OUT}/l{i}.png")
    letters.append(dict(i=i, x=x, w=iw, h=ih, pad=pad))
    x += w + FS*SP
wordW = x
left = (W-(LOGO+GAP+wordW))/2; wordX = left+LOGO+GAP; baseY = 360+FS*.35
# tamaño exacto de las letras: la línea base de la fuente
asc = font.getmetrics()[0]
tag = Image.new("RGBA",(600,40)); dd = ImageDraw.Draw(tag); f2 = ImageFont.truetype(INTER, 21)
xx=0
for ch in "TU TV, SIN ESPERAS":
    dd.text((xx,4),ch,font=f2,fill=(0x9F,0xB4,0xCC,255)); xx += f2.getlength(ch)+6.7
tag = tag.crop((0,0,int(xx)+4,40)); tag.save(f"{OUT}/tag.png")

# ---------- animación: una sola Animation de 4,65 s con fotogramas clave ----------
N = 24
def track(fn, a, b, ease=lambda u:u):
    """Claves sobre la línea de tiempo completa: valor fijo antes de a y después de b."""
    keys=[0.0]; vals=[fn(0.0)]
    for j in range(N+1):
        t = a+(b-a)*j/N; keys.append(t/END); vals.append(fn(t))
    keys.append(1.0); vals.append(fn(END))
    # quitar duplicados de clave
    ks, vs = [], []
    for kk,vv in zip(keys,vals):
        if ks and abs(kk-ks[-1])<1e-6: vs[-1]=vv; continue
        ks.append(kk); vs.append(vv)
    return ks, vs
interps=[]
def F(node, field, fn, a, b):
    ks,vs = track(fn,a,b); interps.append(("Float",f"{node}.{field}",ks,[round(v,4) for v in vs]))
def V(node, field, fn, a, b):
    ks,vs = track(fn,a,b); interps.append(("Vector2D",f"{node}.{field}",ks,[[round(v[0],2),round(v[1],2)] for v in vs]))

F("halo","opacity", lambda t: eOut(seg(t,0,1.2))*.95, 0, 1.2)
V("sweep","scale", lambda t: [eOut(seg(t,.05,.8))*1.32+0.001, 1], .05, .8)
F("sweep","opacity", lambda t: (0 if seg(t,.05,.8)<=0 else 1-seg(t,.55,1.0)), .04, 1.0)
# partículas: convergen hacia el centro y se apagan
import random; random.seed(7); dots=[]
for i in range(12):
    ang = random.random()*2*math.pi; r0 = (200+random.random()*700)*S; sp = .3+random.random()
    dots.append((i,ang,r0,sp))
    def pos(t, ang=ang, r0=r0, sp=sp):
        a2 = ang+t*.25*sp; r = lerp(r0, 60*S, eInOut(seg(t,.2,1.6))) + ((t-1.6)*120*S*sp if t>1.6 else 0)
        return [640+math.cos(a2)*r*1.4-4, 360+math.sin(a2)*r*.8-4]
    V(f"dot{i}","translation", pos, 0, 2.4)
    F(f"dot{i}","opacity", lambda t: seg(t,.1,.5)*(1-seg(t,1.6,2.4))*.8, .1, 2.4)
# logo: escala con rebote y desplazamiento a la izquierda
V("logo","translation", lambda t: [lerp(640,left+LOGO/2,eInOut(seg(t,2.35,3.15))), 360], 2.35, 3.15)
V("logo","scale", lambda t: [lerp(.55,1,eBack(seg(t,.35,1.25)))]*2, .35, 1.25)
F("screen","opacity", lambda t: eInOut(seg(t,.35,1.1)), .35, 1.1)
F("ant","opacity", lambda t: seg(t,1.05,1.4), 1.05, 1.4)
V("ant","translation", lambda t: [PX, PY+lerp(-24,0,eBack(seg(t,1.05,1.55)))], 1.05, 1.55)
V("th","translation", lambda t: [PX+lerp(-140*k,0,eBack(seg(t,1.25,1.7))), PY], 1.25, 1.7)
F("th","opacity", lambda t: seg(t,1.25,1.4), 1.25, 1.4)
V("tv","translation", lambda t: [PX, PY+lerp(-120*k,0,eElastic(seg(t,1.45,2.2)))], 1.45, 2.2)
F("tv","opacity", lambda t: seg(t,1.45,1.55), 1.45, 1.55)
F("play","scale", None, 0,0) if False else None
V("play","scale", lambda t: [max(.001,eBack(seg(t,1.7,2.25)))]*2, 1.7, 2.25)
F("play","rotation", lambda t: math.radians(lerp(120,0,eBack(seg(t,1.7,2.25)))), 1.7, 2.25)
F("stand","opacity", lambda t: eInOut(seg(t,1.6,2.15)), 1.6, 2.15)
V("stand","translation", lambda t: [PX, PY+lerp(14,0,eOut(seg(t,1.6,2.15)))], 1.6, 2.15)
for L in letters:
    i=L["i"]
    def lp(t, i=i, L=L):
        kk = seg(t, 2.7+i*.07, 3.25+i*.07); tr = eOut(seg(t,2.7,3.6))
        y = lerp(baseY+FS*1.05, baseY, eBack(kk))
        return [wordX+L["x"]-L["pad"]+lerp(FS*.12*i,0,tr), y-asc-L["pad"]]
    V(f"l{i}","translation", lp, 2.7, 3.6+i*.07)
    F(f"l{i}","opacity", lambda t,i=i: 1 if seg(t,2.7+i*.07,3.25+i*.07)>0 else 0, 2.69+i*.07, 2.71+i*.07)
V("tag","translation", lambda t: [wordX+4, baseY+26+lerp(14,0,eOut(seg(t,3.55,4.2)))], 3.55, 4.2)
F("tag","opacity", lambda t: eOut(seg(t,3.55,4.2)), 3.55, 4.2)
V("shine","translation", lambda t: [lerp(left-260, wordX+wordW+260, eInOut(seg(t,3.75,4.3))), baseY-FS*.85], 3.75, 4.3)
F("shine","opacity", lambda t: (.28*math.sin(math.pi*seg(t,3.75,4.3)) if 0<seg(t,3.75,4.3)<1 else 0), 3.75, 4.3)
F("introRoot","opacity", lambda t: 1-seg(t,DUR,END), DUR, END)

# ---------- XML ----------
def arr(v): return "[" + ",".join(str(x) for x in v) + "]"
def varr(v): return "[" + ",".join(f"[{a},{b}]" for a,b in v) + "]"
X=[]
X.append('<?xml version="1.0" encoding="utf-8"?>')
X.append('<!-- Presentación animada del logo (misma animación que Titan TV en Windows y Android).\n     GENERADO por tools/generar-intro.py: no editar a mano. Capas PNG ya dibujadas + una sola\n     Animation de SceneGraph con fotogramas clave: la anima el propio Roku, sin código por fotograma,\n     así no se congela aunque la app esté cargando por detrás. -->')
X.append('<component name="IntroScreen" extends="Group">')
X.append('  <interface>\n    <field id="finished" type="boolean" alwaysNotify="true"/>\n    <field id="skip" type="boolean" alwaysNotify="true" onChange="onSkip"/>\n  </interface>')
X.append('  <script type="text/brightscript" uri="pkg:/components/IntroScreen.brs"/>')
X.append('  <children>\n  <Group id="introRoot">')
X.append(f'    <Rectangle width="{W}" height="{H}" color="0x05090FFF"/>')
X.append(f'    <Poster id="halo" uri="pkg:/images/intro/halo.jpg" width="{W}" height="{H}" opacity="0"/>')
for i,ang,r0,sp in dots:
    X.append(f'    <Poster id="dot{i}" uri="pkg:/images/intro/dot{i%3}.png" width="8" height="8" opacity="0"/>')
X.append(f'    <Poster id="sweep" uri="pkg:/images/intro/sweep.png" width="{W}" height="6" translation="[0,357]" scaleRotateCenter="[640,3]" scale="[0.001,1]" opacity="0"/>')
X.append(f'    <Group id="logo" translation="[640,360]" scale="[0.55,0.55]">')
X.append(f'      <Poster id="screen" uri="pkg:/images/intro/screen.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" opacity="0"/>')
X.append(f'      <Poster id="ant" uri="pkg:/images/intro/ant.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" opacity="0"/>')
cx0,cy0 = loc(122,149); cx0-=ox; cy0-=oy
X.append(f'      <Group clippingRect="[{cx0:.1f},{cy0:.1f},{268*k:.1f},{203*k:.1f}]">')
X.append(f'        <Poster id="th" uri="pkg:/images/intro/th.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" opacity="0"/>')
X.append(f'        <Poster id="tv" uri="pkg:/images/intro/tv.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" opacity="0"/>')
pcx,pcy = loc(288,250)
X.append(f'        <Poster id="play" uri="pkg:/images/intro/play.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" scaleRotateCenter="[{pcx:.1f},{pcy:.1f}]" scale="[0.001,0.001]"/>')
X.append('      </Group>')
X.append(f'      <Poster id="stand" uri="pkg:/images/intro/stand.png" width="{P}" height="{P}" translation="[{PX:.1f},{PY:.1f}]" opacity="0"/>')
X.append('    </Group>')
clipH = baseY+FS*.05
X.append(f'    <Group clippingRect="[{wordX-27:.1f},0,{wordW+270:.1f},{clipH:.1f}]">')
for L in letters:
    X.append(f'      <Poster id="l{L["i"]}" uri="pkg:/images/intro/l{L["i"]}.png" width="{L["w"]}" height="{L["h"]}" opacity="0"/>')
X.append('    </Group>')
X.append(f'    <Poster id="tag" uri="pkg:/images/intro/tag.png" width="{tag.width}" height="{tag.height}" opacity="0"/>')
X.append(f'    <Poster id="shine" uri="pkg:/images/intro/shine.png" width="110" height="{round(FS*.85)}" opacity="0"/>')
X.append('  </Group>')
X.append(f'  <Animation id="introAnim" duration="{END}" easeFunction="linear" repeat="false">')
for kind,field,ks,vs in interps:
    vtxt = arr(vs) if kind=="Float" else varr(vs)
    X.append(f'    <{kind}FieldInterpolator fieldToInterp="{field}" key="{arr([round(x,4) for x in ks])}" keyValue="{vtxt}"/>')
X.append('  </Animation>')
X.append('  </children>\n</component>')
open(ROOT+"/components/IntroScreen.xml","w").write("\n".join(X)+"\n")
print("interpoladores:", len(interps), "wordX", wordX, "left", left)
