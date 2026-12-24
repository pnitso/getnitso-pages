#!/usr/bin/env python3
"""Builds the public pages of vallartatonight.com into vallarta-tonight/. Run: python3 tools/vallarta/build.py
Bars and hours live in bars.py. The sales demo (vallarta-tonight/demo/) is separate and stays hidden from Google."""
import html,json,urllib.parse,re
from pathlib import Path
from bars import *
ROOT=Path(__file__).resolve().parents[2]/'vallarta-tonight'; SITE='https://vallartatonight.com/'
CHECKED=('December 24, 2026','24 de diciembre de 2026'); LASTMOD='2026-12-24'
WA='https://wa.me/14254430398'
INK,SOFT,BAY,DEEP,PINK,MANGO,SAND,LEAF='#0B3A45','#3F6870','#3CCFCB','#0B7A83','#DE1F68','#FFB627','#FFE3A8','#2FA35B'
e=lambda s:html.escape(s,quote=True)
# page key: (EN path, ES path)
PG={'home':('','es/'),'hh':('happy-hour/','es/happy-hour/'),'zr':('zona-romantica/','es/zona-romantica/'),'ve':('versalles/','es/versalles/'),'gay':('gay-bars/','es/bares-gay/'),'clubs':('night-clubs/','es/antros/'),'sports':('sports-bars/','es/bares-deportivos/'),'live':('live-music/','es/musica-en-vivo/'),'rey':('el-rey/','es/el-rey/'),'office':('the-office/','es/the-office/'),'own':('for-bars/','es/para-bares/')}
NAV={'hh':('Happy hour','Happy hour'),'zr':('Zona Romántica','Zona Romántica'),'ve':('Versalles','Versalles'),'gay':('Gay bars','Bares gay'),'clubs':('Night clubs','Antros'),'sports':('Sports bars','Bares deportivos'),'live':('Live music and shows','Música en vivo y shows')}
def glass(w,umb=True):
    u=f'<path d="M37 46 50-8" stroke="{INK}" stroke-width="3.6" stroke-linecap="round"/><g transform="rotate(14 50 -2)"><path d="M50-14 73 6q-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0Z" fill="{MANGO}" stroke="{INK}" stroke-width="3.2" stroke-linejoin="round"/><path d="M50-10 43 3M50-10 57 3M50-10v14" stroke="#C4821F" stroke-width="2" stroke-linecap="round"/></g>' if umb else ''
    vb='0 -20 78 103' if umb else '2 20 60 63'
    return f'<svg width="{w}" viewBox="{vb}" fill="none" aria-hidden="true"><path d="M7 25h50L32 58Z" fill="#fff"/><path d="M18 38.5q7-3.6 14 0t14 0L32 57Z" fill="{PINK}"/>{u}<path d="M7 25h50L32 58ZM32 58v20M18 79h28" stroke="{INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/></svg>'
def picado():
    # one 5-flag tile, repeated by CSS so it fits any width
    import math
    o=''; w,h=46,38
    for i,c in enumerate((PINK,MANGO,DEEP,LEAF,'#FF7A3D')):
        x=i*w+2; W=w-4; s=W/5
        d=f'M{x} 1.5h{W}V{h-s*.8:.1f}'+''.join(f'q{-s/2:.1f} {s*1.5:.1f} {-s:.1f} 0' for _ in range(5))+'Z'
        cx,cy=x+W/2,h*.44; r=min(W,h)*.2
        for k in range(4):
            a=math.pi/4+k*math.pi/2; px,py,q=cx+r*1.05*math.cos(a),cy+r*1.05*math.sin(a),r*.55
            d+=f'M{px-q:.1f} {py:.1f}a{q:.1f} {q:.1f} 0 1 0 {2*q:.1f} 0a{q:.1f} {q:.1f} 0 1 0 {-2*q:.1f} 0Z'
        o+=f'<path d="{d}" fill="{c}" fill-rule="evenodd"/>'
    s=f'<svg xmlns="http://www.w3.org/2000/svg" width="230" height="42" viewBox="0 0 230 42"><path d="M0 1.5H230" stroke="{INK}" stroke-width="2"/>{o}</svg>'
    return 'data:image/svg+xml,'+urllib.parse.quote(s,safe="=/:' ").replace("'",'%27')
WHALE=f'<g transform="translate(%s) scale(%s)"><path d="M0 0c-2 14-6 24-8 34h20c-2-10-4-20-6-34 12-2 26-10 34-24-14-4-30 0-37 10-7-10-23-14-37-10C-26-10-12-2 0 0Z" fill="{INK}"/><path d="M-30 36q10 8 20 0t20 0 20 0 14 0" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/></g>'
def coast(desk):
    if desk: # sea left, land right, 1200x520
        c='M620 0C600 90 690 130 700 210S610 330 640 400 720 470 700 520'
        r='<path d="M800 0C780 120 860 200 850 300S800 430 840 520M1010 0C990 160 1050 260 1020 520M735 110 1200 70M770 235 1200 215M700 350 1200 360M770 455 1200 480"/>'
        return f'<svg class="sea d" viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="{BAY}" d="M0 0h1200v520H0z"/><path d="{c}H1200V0Z" fill="{SAND}" stroke="#fff" stroke-width="10"/><path d="{c}H1200V0Z" transform="translate(42 0)" fill="#CDEEC7"/><path d="M1120 0C1100 150 1170 300 1130 520H1200V0Z" fill="#A5DB9F"/><g stroke="#fff" stroke-width="11" fill="none">{r}</g>{WHALE%("556 408","1.1")}</svg>'
    c='M390 150C300 170 262 214 240 262S228 350 196 400 128 450 120 520 96 600 84 640'
    r='<path d="M330 190C296 270 300 350 262 420S200 560 190 640M262 268 390 250M250 385 390 372M196 500 390 512M340 372C330 460 346 560 330 640"/>'
    return f'<svg class="sea m" viewBox="0 0 390 640" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path fill="{BAY}" d="M0 0h390v640H0z"/><path d="{c}H390Z" fill="{SAND}" stroke="#fff" stroke-width="8"/><path d="{c}H390Z" transform="translate(26 8)" fill="#CDEEC7"/><g stroke="#fff" stroke-width="8" fill="none">{r}</g>{WHALE%("66 318","1")}</svg>'
CSS='''@font-face{font-family:Sansita;font-weight:800;font-display:swap;src:url(%(R)sfonts/sansita-800.woff2) format("woff2")}
@font-face{font-family:Figtree;font-weight:400;font-display:swap;src:url(%(R)sfonts/figtree-400.woff2) format("woff2")}
@font-face{font-family:Figtree;font-weight:700;font-display:swap;src:url(%(R)sfonts/figtree-700.woff2) format("woff2")}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%%;scroll-behavior:smooth}
body{margin:0;color:#0B3A45;background:#fff;font:400 18px/1.5 Figtree,system-ui,sans-serif}
h1,h2,h3{font-family:Sansita,Georgia,serif;font-weight:800;line-height:1.06;margin:0;text-wrap:balance}
h2{font-size:clamp(30px,4.4vw,44px)}p{margin:0;max-width:62ch;text-wrap:pretty}a{color:#0B7A83}
a:focus-visible,summary:focus-visible{outline:3px solid #DE1F68;outline-offset:3px;border-radius:6px}
.w{max-width:1080px;margin:0 auto;padding:0 20px}
header{border-bottom:1px solid #D3E9EA;background:#fff}header .w{height:64px;display:flex;align-items:center;gap:8px}
.logo{display:flex;align-items:center;gap:7px;font:800 24px/1 Sansita,serif;color:#0B3A45;text-decoration:none;min-height:48px}.logo b{color:#DE1F68;font-weight:800}
.lang{margin-left:auto;min-width:52px;min-height:46px;padding:0 14px;display:grid;place-items:center;border:2px solid #0B7A83;border-radius:14px;font-weight:700;font-size:17px;text-decoration:none;color:#0B3A45}
.pic{height:42px;background:url("%(PIC)s") 0 0 repeat-x}
.hero{position:relative;overflow:hidden;background:#3CCFCB}.sea{position:absolute;inset:0;width:100%%;height:100%%}.sea.d{display:none}
.hero .w{position:relative;height:640px;padding-top:26px}.hero h1{font-size:44px;max-width:8.5em}.hero p{margin-top:12px;max-width:17em;font-size:19px;line-height:1.35}
.pin{position:absolute;left:var(--x);top:var(--y);display:flex;align-items:center;gap:8px;min-height:54px;padding:4px 16px 4px 10px;background:#fff;border-radius:99px;color:#0B3A45;text-decoration:none;font-weight:700;line-height:1.15;box-shadow:0 2px 0 #0b3a4526;transition:transform .15s ease-out}.pin small{display:block;font-weight:400;font-size:15px}.pin:active{transform:scale(.97)}
.head{background:#3CCFCB}.head .w{padding-top:22px;padding-bottom:34px}.head h1{font-size:clamp(38px,6.4vw,64px);max-width:13em;margin-top:14px}.head p{margin-top:14px;font-size:20px;line-height:1.4}
.crumb{font-size:16px}.crumb a{color:#0B3A45;display:inline-block;padding:8px 0}
section{padding:52px 0}section:not(.t)+section:not(.t){padding-top:0}section.t{background:#DDF6F4}section h2+p{margin-top:12px}
.hh{list-style:none;margin:26px 0 0;padding:0}
.hh li{padding:14px 0 15px;border-top:1px solid #BFE0E1;display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:baseline}
.hh .n{font-weight:700;font-size:19px;color:#0B3A45;text-decoration-color:#9CC4C8;text-underline-offset:4px;padding:4px 0}.hh .tm{font-weight:700;white-space:nowrap}
.hh .dl{grid-column:1/-1;font-size:16.5px;color:#3F6870;line-height:1.35}
.hh .tr{grid-column:1/-1;height:12px;margin-top:9px;border-radius:9px;background:#fff;position:relative}.hh .tr i{position:absolute;top:0;bottom:0;border-radius:9px;background:#0B7A83;left:var(--l);width:var(--r)}
.t .hh .tr{background:#fff}section:not(.t) .hh .tr{background:#DDF6F4}
.hh .on .tr i{background:#DE1F68}.hh .on .tm:before{content:var(--now);display:inline-block;margin-right:9px;padding:2px 10px;border-radius:99px;background:#DE1F68;color:#fff;font-size:15px}
.hh .off{display:none}.hol{margin-top:18px;padding:12px 16px;border-radius:14px;background:#FFE3A8;font-weight:700}.tap{display:inline-block;padding:11px 0}
.scale{display:flex;justify-content:space-between;font-size:15px;color:#3F6870;margin-top:26px}.scale+.hh{margin-top:4px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:10px 26px;border-radius:16px;background:#DE1F68;color:#fff;font-weight:700;font-size:19px;text-decoration:none;margin-top:26px;transition:transform .15s ease-out}.btn:active{transform:scale(.98)}.btn.l{background:#fff;color:#0B3A45;box-shadow:inset 0 0 0 2px #0B7A83}
.two{display:grid;gap:18px;margin-top:28px}
.ph{position:relative;display:block;border-radius:22px;overflow:hidden;color:#fff;text-decoration:none;background:#1a0f0a}.ph img{display:block;width:100%%;height:440px;object-fit:cover}.ph span{position:absolute;left:0;right:0;bottom:0;padding:90px 22px 20px;background:linear-gradient(transparent,#000000d9);line-height:1.35}.ph b{display:block;font:800 34px/1.05 Sansita,serif;margin-bottom:4px}
.bars{list-style:none;margin:24px 0 0;padding:0}.bars li{border-top:1px solid #D3E9EA;padding:18px 0;display:grid;grid-template-columns:1fr auto;gap:0 16px;align-items:start}
.bars h3{font-size:25px}.bars h3 a{color:inherit;text-decoration-color:#DE1F68;text-underline-offset:5px;text-decoration-thickness:2px}.bars .ad{font-size:16.5px;color:#3F6870;margin-top:3px}.bars .hr{font-weight:700;font-size:17px;margin-top:5px}.bars .de{margin-top:5px;font-size:17.5px;line-height:1.4}
.go{display:grid;place-items:center;width:54px;height:54px;border-radius:50%%;background:#DDF6F4}
.pick{list-style:none;margin:24px 0 0;padding:0;border-bottom:1px solid #D3E9EA}.pick a{display:flex;align-items:center;gap:14px;min-height:72px;border-top:1px solid #D3E9EA;color:#0B3A45;text-decoration:none;font:800 25px/1.1 Sansita,serif}.pick small{display:block;font:400 17px/1.35 Figtree,sans-serif;color:#3F6870;margin-top:3px}.pick svg{margin-left:auto;flex:none}
.txt h3{font-size:23px;margin:28px 0 6px}.txt ul{padding-left:22px;max-width:60ch}.txt li{margin:6px 0}.txt p+p{margin-top:12px}
.fact{margin:26px 0 0;border-bottom:1px solid #D3E9EA}.fact div{border-top:1px solid #D3E9EA;padding:14px 0;display:grid;gap:2px}.fact dt{font-weight:700}.fact dd{margin:0}
.gal{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:26px}.gal img{width:100%%;height:210px;object-fit:cover;border-radius:16px;display:block}.gal figure{margin:0}.gal figcaption{font-size:16px;color:#3F6870;margin-top:6px}
.reyh{display:grid;gap:22px}.reyh img{width:100%%;height:380px;object-fit:cover;border-radius:22px;display:block}
footer{background:#0B3A45;color:#fff;padding:44px 0 60px;font-size:17px}footer a{color:#fff;display:inline-block;padding:9px 0}footer ul{list-style:none;margin:18px 0 22px;padding:0;columns:2}footer .logo{color:#fff}footer .logo b{color:#FFB627}
@media(max-width:374px){.hero h1{font-size:36px}.hero p{font-size:17px}.hero .w{padding-top:18px}}@media(hover:hover){.pin:hover,.btn:hover{transform:translateY(-2px)}.pick a:hover{color:#DE1F68}}
@media(min-width:820px){.sea.m{display:none}.sea.d{display:block}.hero .w{height:520px;padding-top:70px}.hero h1{font-size:clamp(50px,5.7vw,72px);max-width:7.2em}.hero p{max-width:15em}.hero p{font-size:22px;margin-top:18px}.pin{left:var(--X);top:var(--Y)}
.hh li{grid-template-columns:270px 1fr 210px;align-items:center;gap:0 24px;padding:13px 0}.hh .n{grid-column:1;grid-row:1}.hh .tr{grid-column:2;grid-row:1/3;margin:0;height:16px}.hh .tm{grid-column:3;grid-row:1/3;text-align:right}.hh .dl{grid-column:1;grid-row:2}.scale{margin-left:294px;margin-right:234px}
.two{grid-template-columns:1.25fr 1fr}.ph img{height:480px}.bars.c{display:grid;grid-template-columns:1fr 1fr;column-gap:48px}.pick{columns:2;column-gap:48px;border:0}.pick li{break-inside:avoid}.fact div{grid-template-columns:240px 1fr}.gal{grid-template-columns:repeat(4,1fr)}.reyh{grid-template-columns:1fr 1fr;align-items:center;gap:48px}.reyh img{height:520px}footer ul{columns:4}section{padding:72px 0}section:not(.t)+section:not(.t){padding-top:0}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}'''
ARROW=f'<svg width="13" height="22" viewBox="0 0 13 22" fill="none" stroke="{PINK}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 2 9 9-9 9"/></svg>'
PINI=f'<svg width="22" height="28" viewBox="0 0 22 28" aria-hidden="true"><path d="M11 0a11 11 0 0 1 11 11c0 7-7 11-11 17C7 22 0 18 0 11A11 11 0 0 1 11 0Z" fill="{DEEP}"/><circle cx="11" cy="11" r="4.4" fill="#fff"/></svg>'
def hr(h): return f'{h-12 if h>12 else h} pm' if h>=12 else f'{h} am'
class Page:
    def __init__(s,key,l): s.k,s.l,s.path=key,l,PG[key][l]; s.R='../'*s.path.count('/')
    def t(s,en,es): return (en,es)[s.l]
    def u(s,key,h=''): return (s.R+PG[key][s.l] or './')+h
    def maps(s,b): n=B[b]; return 'https://www.google.com/maps/search/?api=1&query='+urllib.parse.quote_plus(f'{n[0]}, {n[1]+", " if n[1]!="Hotel Zone" else ""}Puerto Vallarta')
    def link(s,b): return s.u(b) if b in('rey','office') else None
    def bars(s,ids,note={},cols=True,h='h3'):
        o=''
        for b in ids:
            n=B[b]; de=note.get(b,(n[4],n[5]))[s.l]; hrs=n[6+s.l]; ad=n[1]
            if ad=='Hotel Zone': ad=s.t('Hotel Zone','Zona Hotelera')
            elif s.k not in('zr','ve','home'): ad+=', '+AREA[n[2]][s.l]
            nm=f'<a href="{s.link(b)}">{e(n[0])}</a>' if s.link(b) else e(n[0])
            o+=f'<li><div><{h}>{nm}</{h}><p class="ad">{e(ad)}</p>'+(f'<p class="hr">{e(hrs)}</p>' if hrs else '')+f'<p class="de">{e(de)}</p></div><a class="go" href="{e(s.maps(b))}" target="_blank" rel="noopener" aria-label="{e(s.t("Directions to ","Cómo llegar a ")+n[0])}">{PINI}</a></li>'
        return f'<ul class="bars{" c" if cols else ""}">{o}</ul>'
    def hh(s,ids=None,home=False):
        ids=ids or sorted(HH,key=lambda b:(HH[b][1],HH[b][2],B[b][0])); o=''
        for i,b in enumerate(ids):
            d,a,z,en,es=HH[b]; days='' if d=='1234567' else {'12345':s.t('Mon–Fri ','Lun–vie '),'123456':s.t('Mon–Sat ','Lun–sáb '),'234567':s.t('Closed Mon ','Cierra lun ')}[d]
            deal=(en,es)[s.l]; ar=AREA[B[b][2]][s.l]
            x=(f' data-w="{DAYS[b]}"' if b in DAYS else '')+(f' data-m="{MONTHS[b]}"' if b in MONTHS else '')
            o+=f'<li data-d="{d}" data-a="{a}" data-z="{z}"{x}{" class=off" if home and i>=6 else ""}><a class="n" href="{s.link(b) or e(s.maps(b))}"{"" if s.link(b) else " target=_blank rel=noopener"}>{e(B[b][0])}</a><span class="tm">{a-12}–{z-12} pm</span><span class="dl">{days}{" · " if days else ""}{ar}{". "+e(deal) if deal else ""}</span><span class="tr" aria-hidden="true"><i style="--l:{(a-13)/8*100:g}%;--r:{(z-a)/8*100:g}%"></i></span></li>'
        return f'<p class="hol" hidden>{s.t("Holiday hours vary today. Message the bar first.","Hoy cambian los horarios por las fiestas. Escríbele al bar antes de ir.")}</p><div class="scale" aria-hidden="true"><span>1 pm</span><span>3</span><span>5</span><span>7</span><span>9 pm</span></div><ul class="hh{" home" if home else ""}" style="--now:\'{s.t("On now","Ahora")}\'">{o}</ul>'
    def pick(s,keys):
        sub={'hh':('Who starts early and who runs to 9','Quién empieza temprano y quién sigue hasta las 9'),'zr':('Street by street, with addresses','Calle por calle, con direcciones'),'ve':('Quieter bars next to the good kitchens','Bares tranquilos junto a la buena comida'),'gay':('Drag, martinis and clubs open until 6','Drag, martinis y antros hasta las 6'),'clubs':('Malecón, Hotel Zone and Zona Romántica','Malecón, Zona Hotelera y Zona Romántica'),'sports':('Who has screens for the game','Quién tiene pantallas para el partido'),'live':('Rock, Cuban bands, piano and cabaret','Rock, música cubana, piano y cabaret')}
        return '<ul class="pick">'+''.join(f'<li><a href="{s.u(k)}"><span>{NAV[k][s.l]}<small>{sub[k][s.l]}</small></span>{ARROW}</a></li>' for k in keys)+'</ul>'
    def how(s):
        return f'<section class="t txt"><div class="w"><h2>{s.t("How we check","Cómo revisamos")}</h2><p>{s.t("Last checked "+CHECKED[0]+". An hour is listed only when the bar says so itself or two separate listings agree. If they disagree, we leave it blank. Hours move around Christmas and New Year, so message the bar before a long taxi ride.","Última revisión: "+CHECKED[1]+". Ponemos un horario solo si lo dice el propio bar o si dos fuentes distintas coinciden. Si no coinciden, lo dejamos en blanco. En Navidad y Año Nuevo cambian los horarios: escríbele al bar antes de tomar un taxi largo.")}</p><p>{s.t("No bar has paid to be listed, and nothing is ranked. El Rey and The Office are friends of ours who lent us their photos, so they have their own pages.","Ningún bar pagó por aparecer y aquí no hay ranking. El Rey y The Office son amigos nuestros y nos prestaron sus fotos; por eso tienen su propia página.")}</p><p><a class="tap" href="{WA}">{s.t("Tell us what we got wrong","Avísanos si algo está mal")}</a></p></div></section>'
    def ld_bar(s,b):
        n=B[b]; a={'@type':'PostalAddress','addressLocality':'Puerto Vallarta','addressRegion':'Jalisco','addressCountry':'MX'}
        if n[1]!='Hotel Zone': a['streetAddress']=n[1]
        return {'@type':n[3],'name':n[0].replace('’',"'"),'address':a}
    def ld(s,ids,name):
        g=[]
        if s.k=='home': g.append({'@type':'WebSite','name':'Vallarta Tonight','url':SITE,'inLanguage':['en','es']})
        else: g.append({'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Vallarta Tonight','item':SITE+PG['home'][s.l]},{'@type':'ListItem','position':2,'name':name,'item':SITE+s.path}]})
        if ids: g.append({'@type':'ItemList','name':name,'numberOfItems':len(ids),'itemListOrder':'https://schema.org/ItemListUnordered','itemListElement':[{'@type':'ListItem','position':i+1,'item':s.ld_bar(b)} for i,b in enumerate(ids)]})
        return g
    def head(s,h1,lead): return f'<div class="head"><div class="pic"></div><div class="w"><nav class="crumb" aria-label="{s.t("Breadcrumb","Ruta")}"><a href="{s.u("home")}">{s.t("All of Vallarta","Todo Vallarta")}</a></nav><h1>{h1}</h1><p>{lead}</p></div></div>'
    def out(s,title,desc,body,ld,js=True):
        R=s.R; o=PG[s.k][1-s.l]; assert len(title)<=62,(len(title),title); assert 70<=len(desc)<=160,(len(desc),desc)
        nav=''.join(f'<li><a href="{s.u(k)}">{NAV[k][s.l]}</a></li>' for k in NAV)+f'<li><a href="{s.u("rey")}">El Rey</a></li><li><a href="{s.u("office")}">The Office PV</a></li><li><a href="{s.u("own")}">{s.t("Own a bar?","¿Tienes un bar?")}</a></li>'
        fwd="var h=location.hash;if(/^#(pitch|tonight|voice|regulars|page|map|bar)$/.test(h))location.replace('demo/'+location.search+h);" if s.k=='home' and s.l==0 else ''
        J='''(function(){var p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',weekday:'short',hour:'numeric',minute:'numeric',hourCycle:'h23',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value});
var d=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(p.weekday)+1,t=+p.hour+p.minute/60,hol=/^(12-24|12-25|12-31|01-01)$/.test(p.month+'-'+p.day);
document.querySelectorAll('[data-until]').forEach(function(x){if(new Date()>new Date(x.dataset.until))x.remove()});
if(hol){document.querySelectorAll('.hol').forEach(function(x){x.hidden=false});return}
function st(l,y){var s=l.dataset,a=+s.a,w=(s.w||'').split(':'),m=(s.m||'').split(/[-:]/);if(w[1]&&w[0].indexOf(y)>-1)a=+w[1];if(m[2]&&+p.month>=+m[0]&&+p.month<=+m[1])a=+m[2];return a}
document.querySelectorAll('.hh').forEach(function(u){var L=[].slice.call(u.children),n=0,z=0;L.forEach(function(l){var s=l.dataset,ok=s.d.indexOf(d)>-1,a=st(l,d);l.r=ok&&t>=a&&t<+s.z?0:ok&&t<a?1:2;if(!l.r){l.classList.add('on');n++}if(l.r==2)z++});
var c=document.getElementById('hn'),o=z==L.length,T=d%7+1;if(c&&c.dataset.n){if(n)c.textContent=c.dataset.n.replace('#',n);else if(o)c.textContent=c.dataset.o}
if(u.classList.contains('home')){if(o){L.forEach(function(l){l.r=l.dataset.d.indexOf(T)>-1?1:2});var S=u.closest('section'),k=document.getElementById('pick');if(k)S.parentNode.insertBefore(k,S)}
L.sort(function(a,b){return a.r-b.r||st(a,d)-st(b,d)}).forEach(function(l,i){l.classList.toggle('off',i>5);u.appendChild(l)})}})})();''' if js else ''
        doc=f'''<!doctype html>
<html lang="{s.t("en","es-MX")}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{SITE+s.path}">
<link rel="alternate" hreflang="en" href="{SITE+PG[s.k][0]}"><link rel="alternate" hreflang="es" href="{SITE+PG[s.k][1]}"><link rel="alternate" hreflang="x-default" href="{SITE+PG[s.k][0]}">
<meta name="robots" content="index,follow,max-image-preview:large"><meta name="theme-color" content="#FFFFFF">
<meta property="og:type" content="website"><meta property="og:site_name" content="Vallarta Tonight"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{SITE+s.path}"><meta property="og:image" content="{SITE}img/share.jpg"><meta property="og:locale" content="{s.t("en_US","es_MX")}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="{R}img/icon.png"><link rel="apple-touch-icon" href="{R}img/icon.png">
<link rel="preload" href="{R}fonts/sansita-800.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="{R}fonts/figtree-400.woff2" as="font" type="font/woff2" crossorigin>
<style>{CSS%dict(R=R,PIC=picado())}</style>
{f"<script>{fwd}</script>" if fwd else ""}<script type="application/ld+json">{json.dumps({"@context":"https://schema.org","@graph":ld},ensure_ascii=False)}</script>
</head>
<body>
<header><div class="w"><a class="logo" href="{s.u("home")}">{glass(27)}<span>Vallarta <b>Tonight</b></span></a><a class="lang" href="{R+o or "./"}" hreflang="{s.t("es","en")}" lang="{s.t("es","en")}" aria-label="{s.t("Español","English")}">{s.t("ES","EN")}</a></div></header>
<main>{body}</main>
<footer><div class="w"><a class="logo" href="{s.u("home")}">Vallarta <b>Tonight</b></a><ul>{nav}</ul><p>{s.t("Made in Puerto Vallarta. Drink water, and take a taxi home.","Hecho en Puerto Vallarta. Toma agua y regresa en taxi.")}</p></div></footer>
{f"<script>{J}</script>" if js else ""}
</body>
</html>
'''
        f=ROOT/s.path/'index.html'; f.parent.mkdir(parents=True,exist_ok=True); f.write_text(re.sub(r'\n+','\n',doc))
Page.coast=staticmethod(coast)
from pages import build
build(Page)
urls=[k for k in PG]
sm='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
for k in urls:
    for l in(0,1): sm+=f'<url><loc>{SITE+PG[k][l]}</loc><lastmod>{LASTMOD}</lastmod><xhtml:link rel="alternate" hreflang="en" href="{SITE+PG[k][0]}"/><xhtml:link rel="alternate" hreflang="es" href="{SITE+PG[k][1]}"/><xhtml:link rel="alternate" hreflang="x-default" href="{SITE+PG[k][0]}"/></url>\n'
(ROOT/'sitemap.xml').write_text(sm+'</urlset>\n')
(ROOT/'404.html').write_text(f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Vallarta Tonight</title><style>{CSS%dict(R="/",PIC=picado())}</style></head><body><header><div class="w"><a class="logo" href="/">{glass(27)}<span>Vallarta <b>Tonight</b></span></a></div></header><div class="head"><div class="pic"></div><div class="w"><h1>That page went home early</h1><p>Esa página ya se fue a dormir.</p><a class="btn" href="/">See the bars</a> <a class="btn l" href="/es/">Ver los bares</a></div></div></body></html>''')
print('built',len(urls)*2,'pages')
