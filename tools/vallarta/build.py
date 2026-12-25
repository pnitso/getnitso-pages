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
PG={'home':('','es/'),'hh':('happy-hour/','es/happy-hour/'),'zr':('zona-romantica/','es/zona-romantica/'),'ve':('versalles/','es/versalles/'),'fl':('fluvial/','es/fluvial/'),'hz':('hotel-zone/','es/zona-hotelera/'),'d5':('5-de-diciembre/','es/5-de-diciembre/'),'gay':('gay-bars/','es/bares-gay/'),'clubs':('night-clubs/','es/antros/'),'sports':('sports-bars/','es/bares-deportivos/'),'live':('live-music/','es/musica-en-vivo/'),'rey':('el-rey/','es/el-rey/'),'office':('the-office/','es/the-office/'),'own':('for-bars/','es/para-bares/')}
NAV={'hh':('Happy hour','Happy hour'),'zr':('Zona Romántica','Zona Romántica'),'ve':('Versalles','Versalles'),'fl':('Fluvial and Las Gaviotas','Fluvial y Las Gaviotas'),'hz':('Hotel Zone','Zona Hotelera'),'d5':('5 de Diciembre','5 de Diciembre'),'gay':('Gay bars','Bares gay'),'clubs':('Night clubs','Antros'),'sports':('Sports bars','Bares deportivos'),'live':('Live music and shows','Música en vivo y shows')}
def glass(w,umb=True):
    u=f'<path d="M37 46 50-8" stroke="{INK}" stroke-width="3.6" stroke-linecap="round"/><g transform="rotate(14 50 -2)"><path d="M50-14 73 6q-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0-3.8 6-7.7 0Z" fill="{MANGO}" stroke="{INK}" stroke-width="3.2" stroke-linejoin="round"/><path d="M50-10 43 3M50-10 57 3M50-10v14" stroke="#C4821F" stroke-width="2" stroke-linecap="round"/></g>' if umb else ''
    vb='0 -20 78 103' if umb else '2 20 60 63'
    return f'<svg width="{w}" viewBox="{vb}" fill="none" aria-hidden="true"><path d="M7 25h50L32 58Z" fill="#fff"/><path d="M18 38.5q7-3.6 14 0t14 0L32 57Z" fill="{PINK}"/>{u}<path d="M7 25h50L32 58ZM32 58v20M18 79h28" stroke="{INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/></svg>'
CSS='''@font-face{font-family:Host;font-weight:300 800;font-display:swap;src:url(%(R)sfonts/host-grotesk.woff2) format("woff2")}
:root{--ink:#06262E;--soft:#48646B;--sea:#3CCFCB;--hot:#DE1F68;--line:#06262e24;--pad:20px}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%%;scroll-behavior:smooth}
body{margin:0;color:var(--ink);background:#fff;font:400 18px/1.5 Host,system-ui,sans-serif;font-variant-numeric:tabular-nums}
h1,h2,h3{font-weight:700;margin:0;text-wrap:balance;letter-spacing:-.035em;line-height:1}
h1{font-size:clamp(50px,8.4vw,120px);letter-spacing:-.052em;line-height:.93}h2{font-size:clamp(34px,4.6vw,60px)}
p{margin:0;max-width:58ch;text-wrap:pretty}a{color:inherit;text-decoration-thickness:2px;text-decoration-color:var(--hot);text-underline-offset:4px}
a:focus-visible{outline:3px solid var(--hot);outline-offset:3px}
.w{max-width:1280px;margin:0 auto;padding:0 var(--pad)}
header .w{height:64px;display:flex;align-items:center}
.logo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:21px;letter-spacing:-.03em;text-decoration:none;min-height:48px}
.logo,.add{white-space:nowrap}.add{margin-left:auto;margin-right:16px;display:flex;align-items:center;min-height:48px;font-weight:600;font-size:17px}@media(max-width:379px){.add{display:none}.logo{margin-right:auto}}.lang{min-width:48px;min-height:48px;display:grid;place-items:center;font-weight:700;text-decoration:none;border:2px solid var(--ink)}
.tabs{border-top:1px solid var(--line);overflow-x:auto;scrollbar-width:none}.tabs::-webkit-scrollbar{display:none}.tabs ul{list-style:none;margin:0 auto;padding:0 var(--pad);max-width:1280px;display:flex;gap:26px}.tabs a{display:flex;align-items:center;height:50px;white-space:nowrap;text-decoration:none;font-weight:600;font-size:17px;box-shadow:inset 0 -4px 0 var(--tab,transparent)}.tabs a[aria-current]{--tab:var(--hot)}
.hero{background:var(--sea)}.hero .w{display:grid}.hero .t{padding:44px 0 30px}.hero .t p{margin-top:20px;font-size:21px;line-height:1.35;max-width:24em}
.shot{position:relative;display:block;margin-right:calc(var(--pad)*-1);background:#120c08;overflow:hidden}.shot img{display:block;width:100%%;height:340px;object-fit:cover}.shot span{position:absolute;left:0;bottom:0;background:var(--ink);color:#fff;padding:10px 14px;font-size:16px;font-weight:600}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:58px;padding:10px 26px;background:var(--hot);color:#fff;font-weight:700;font-size:19px;text-decoration:none;transition:background-color .15s ease-out,color .15s ease-out}.btn.l{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 2px var(--ink)}.w>.btn{margin-top:28px}.board .btn{background:#fff;color:var(--ink)}
.head{background:var(--sea)}.head .w{padding-top:44px;padding-bottom:40px}.head p{margin-top:20px;font-size:21px;line-height:1.35;max-width:32em}
section{padding:64px 0}section+section:not(.board):not(.how){padding-top:16px}.board+section:not(.how),.how+section:not(.board){padding-top:64px!important}section h2+p{margin-top:14px}
.idx{list-style:none;margin:28px 0 0;padding:0;border-bottom:2px solid var(--ink)}.idx a{display:grid;grid-template-columns:1fr auto;gap:2px 16px;align-items:baseline;border-top:2px solid var(--ink);padding:16px 0 17px;text-decoration:none;transition:background-color .15s ease-out,box-shadow .15s ease-out}.idx b{font-weight:700;font-size:clamp(31px,5.6vw,68px);letter-spacing:-.045em;line-height:1}.idx i{font-style:normal;font-weight:700;font-size:clamp(31px,5.6vw,68px);letter-spacing:-.045em;line-height:1;color:var(--hot)}.idx small{grid-column:1/-1;font-size:17px;color:var(--soft);line-height:1.35}
.board{background:var(--ink);color:#fff}.board p{color:#B9CDD1}.hol{margin-top:18px;padding:14px 16px;background:#FFB627;color:var(--ink)!important;font-weight:700;max-width:none}
.scale{position:relative;height:30px;font-size:15px;color:#B9CDD1;margin-top:30px}.scale span{position:absolute;transform:translateX(-50%%);white-space:nowrap}.scale span:first-child{transform:none}.scale span:last-child{transform:translateX(-100%%)}
.hh{list-style:none;margin:0;padding:0;border-bottom:1px solid #ffffff2e}.hh li{border-top:1px solid #ffffff2e;padding:14px 0 16px;display:grid;grid-template-columns:1fr auto;gap:2px 14px;align-items:baseline}
.hh .n{font-weight:700;font-size:20px;letter-spacing:-.02em;padding:4px 0;text-decoration-color:#ffffff59}.hh .tm{font-weight:700;white-space:nowrap}.hh .dl{grid-column:1/-1;font-size:16.5px;color:#B9CDD1;line-height:1.35}
.hh .tr{grid-column:1/-1;height:14px;margin-top:10px;position:relative;background:repeating-linear-gradient(90deg,#ffffff3d 0 1px,transparent 1px 20%%);box-shadow:inset -1px 0 #ffffff3d}.hh .tr i{position:absolute;top:0;bottom:0;background:var(--sea);left:var(--l);width:var(--r)}
.hh .on .tr i{background:#FF3D84}.hh .on .tm:before{content:var(--now);margin-right:10px;padding:3px 9px;background:var(--hot);font-size:15px}.hh .off{display:none}
.two{display:grid;gap:12px;margin-top:30px}.ph{position:relative;display:block;overflow:hidden;color:#fff;text-decoration:none;background:#120c08}.ph img{display:block;width:100%%;height:440px;object-fit:cover}.ph span{position:absolute;left:0;bottom:0;right:0;background:var(--ink);padding:16px 18px 18px;line-height:1.35;font-size:17px}.ph b{display:block;font-size:30px;letter-spacing:-.035em;line-height:1.1;margin-bottom:3px}
.bars{list-style:none;margin:26px 0 0;padding:0;border-bottom:1px solid var(--line)}.bars li{border-top:1px solid var(--line);padding:18px 0 20px;display:grid;grid-template-columns:84px 1fr 52px;gap:0 12px;align-items:start}
.bars .no{grid-area:1/1}.bars .a{grid-area:1/2}.bars .go{grid-area:1/3}.bars .de{grid-area:2/2/3/4}.bars .hr{grid-area:3/2/4/4}.bars .hr:empty{display:none}.bars .no{font-weight:700;font-size:28px;letter-spacing:-.05em;line-height:1.05;color:var(--hot)}.bars h3{font-size:25px;line-height:1.05}.bars .ad{font-size:16.5px;color:var(--soft);margin-top:5px;line-height:1.35}.bars .de{margin-top:7px;line-height:1.4;font-size:17.5px}.bars .hr{font-weight:700;margin-top:7px;line-height:1.35;font-size:17px}
.go{width:52px;height:52px;display:grid;place-items:center;border:2px solid var(--ink);transition:background-color .15s ease-out}
.pick{list-style:none;margin:26px 0 0;padding:0;border-bottom:1px solid var(--line)}.pick a{display:flex;align-items:center;gap:16px;min-height:76px;border-top:1px solid var(--line);text-decoration:none;font-weight:700;font-size:25px;letter-spacing:-.03em;line-height:1.1;padding:10px 0}.pick small{display:block;font-weight:400;font-size:17px;letter-spacing:0;line-height:1.35;color:var(--soft);margin-top:4px}.pick svg{margin-left:auto;flex:none}
.txt h3{font-size:24px;letter-spacing:-.025em;line-height:1.15;margin:30px 0 8px}.txt p+p{margin-top:12px}.how{border-top:2px solid var(--ink)}.tap{display:inline-block;padding:11px 0;font-weight:600}
.fact{margin:26px 0 0;border-bottom:1px solid var(--line)}.fact div{border-top:1px solid var(--line);padding:15px 0;display:grid;gap:3px}.fact dt{font-weight:700}.fact dd{margin:0}
.gal{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:26px}.gal img{width:100%%;height:210px;object-fit:cover;display:block}.gal figure{margin:0}.gal figcaption{font-size:16px;font-weight:600;margin-top:8px;line-height:1.3}
.reyh{display:grid;gap:26px}.reyh img{width:100%%;height:400px;object-fit:cover;display:block}.reyh .btn{margin-top:26px}
.card{background:#fff;padding:18px 20px 20px;margin-top:28px}.card small{display:block;font-size:16px;color:var(--soft)}.card b{display:block;font-size:30px;letter-spacing:-.04em;line-height:1.05;margin-top:8px}.card b i{font-style:normal;color:var(--hot);margin-right:10px}.card p{margin-top:8px!important;font-size:18px!important;line-height:1.4!important}.card.eg{display:none}.join h1.fit{font-size:clamp(38px,5.4vw,72px)}.join form{background:#fff;padding:24px 20px 26px;margin-top:32px}.join label{display:block;font-weight:700;margin:18px 0 6px;line-height:1.3}.join label:first-child{margin-top:0}.join input,.join textarea{width:100%%;min-height:56px;padding:12px 14px;border:2px solid var(--ink);border-radius:0;background:#fff;color:var(--ink);font:400 19px/1.35 Host,system-ui,sans-serif}.join input:focus,.join textarea:focus{outline:3px solid var(--hot);outline-offset:0}.join small{display:block;font-size:16px;line-height:1.4;color:var(--soft);margin-top:7px}.join .btn{width:100%%;border:0;margin-top:20px;font-family:inherit;cursor:pointer}.join .btn:disabled{opacity:.7}.join .hp{position:absolute;left:-9999px;width:1px;min-height:0;height:1px;padding:0;border:0}.join .err{margin-top:16px;padding:12px 14px;background:#FFB627;font-size:17px;font-weight:600}.join .ok{outline:0;padding:18px 0}.join .ok h2{animation:ring .5s ease-out}@keyframes ring{0%%{color:var(--hot);transform:scale(.96)}100%%{transform:none}}[hidden]{display:none!important}
footer{background:var(--ink);color:#fff;padding:52px 0 64px;font-size:17px}footer a{display:inline-block;padding:10px 0;text-decoration-color:#ffffff59}footer ul{list-style:none;margin:22px 0 26px;padding:0;columns:2;column-gap:20px}footer .logo{font-size:28px;text-decoration:none}
@media(hover:hover){.idx a:hover{background:var(--sea);box-shadow:-14px 0 0 var(--sea),14px 0 0 var(--sea)}.go:hover{background:var(--sea)}.btn:hover{background:var(--ink);color:#fff}.board .btn:hover{background:var(--sea);color:var(--ink)}.pick a:hover{text-decoration:underline}}
@media(min-width:860px){:root{--pad:40px}.hero .w{grid-template-columns:7fr 5fr;gap:40px}.hero .t{padding:72px 0 64px;align-self:center}.hero h1{font-size:clamp(60px,7.4vw,104px)}.shot{margin-right:min(calc(var(--pad)*-1),calc((1280px - 100vw)/2 - var(--pad)))}.shot img{height:100%%;min-height:560px;position:absolute;inset:0}.shot{min-height:560px}
section{padding:96px 0}section+section:not(.board):not(.how){padding-top:24px}.board+section:not(.how),.how+section:not(.board){padding-top:96px!important}.head .w{padding-top:72px;padding-bottom:60px}.join .w{display:grid;grid-template-columns:7fr 5fr;gap:64px;align-items:start}.join h1{font-size:clamp(60px,6.6vw,92px)}.join form{margin:0;padding:32px}.card,.card.eg{display:block;max-width:520px;margin-top:40px;padding:24px 26px 26px}
.hh li{grid-template-columns:300px 1fr 230px;align-items:center;gap:0 32px;padding:14px 0}.hh .n{grid-area:1/1}.hh .dl{grid-area:2/1}.hh .tr{grid-area:1/2/3/3;margin:0;height:32px}.hh .tm{grid-area:1/3/3/4;text-align:right;font-size:20px}.scale{margin:36px 262px 0 332px}
.bars li{grid-template-columns:150px 1.1fr 1.4fr 230px 52px;gap:0 28px;padding:20px 0}.bars .de{grid-area:1/3}.bars .hr{grid-area:1/4}.bars .go{grid-area:1/5}.bars .no{font-size:44px;line-height:.9}.bars h3{font-size:28px}.bars .de{margin-top:2px}.bars .hr{margin-top:3px}
.two{grid-template-columns:1.25fr 1fr}.ph img{height:560px}.pick{columns:2;column-gap:48px;border:0}.pick li{break-inside:avoid}.fact div{grid-template-columns:220px 1fr}.gal{grid-template-columns:repeat(4,1fr)}.gal img{height:280px}.reyh{grid-template-columns:1fr 1fr;gap:64px;align-items:center}.reyh img{height:600px}footer ul{columns:4}
.txt .w{display:grid;grid-template-columns:5fr 7fr;gap:0 40px}.txt h2{grid-column:1;grid-row:1/20}.txt .q,.txt .w>p{grid-column:2}.txt .q:first-of-type h3{margin-top:0}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}'''
ARROW=f'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="{PINK}" stroke-width="3" aria-hidden="true"><path d="M4 12h15M12 5l7 7-7 7"/></svg>'
PINI=f'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="{INK}" stroke-width="2.6" aria-hidden="true"><path d="M6 18 18 6M8 6h10v10"/></svg>'
def rng(a,z,l): f=lambda h:{12:('noon','12')[l]}.get(h,str(h-12 if h>12 else h)); return f(a)+'–'+f(z)+' pm'
def hr(h): return f'{h-12 if h>12 else h} pm' if h>=12 else f'{h} am'
class Page:
    def __init__(s,key,l): s.k,s.l,s.path=key,l,PG[key][l]; s.R='../'*s.path.count('/')
    def t(s,en,es): return (en,es)[s.l]
    def u(s,key,h=''): return (s.R+PG[key][s.l] or './')+h
    def maps(s,b): n=B[b]; return 'https://www.google.com/maps/search/?api=1&query='+urllib.parse.quote_plus(f'{n[0]}, {n[1]}, Puerto Vallarta')
    def link(s,b): return s.u(b) if b in('rey','office') else None
    def bars(s,ids,note={}):
        o=''; own=s.k in ('zr','ve','fl','hz','d5')
        for b in ids:
            n=B[b]; de=note.get(b,(n[4],n[5]))[s.l]; hrs=n[6+s.l]; ad=n[1] if own or s.k=='home' else n[1]+', '+AREA[n[2]][s.l]
            nm=f'<a href="{s.link(b)}">{e(n[0])}</a>' if s.link(b) else e(n[0]); go=f'<a class="go" href="{e(s.maps(b))}" target="_blank" rel="noopener" aria-label="{e(s.t("Directions to ","Cómo llegar a ")+n[0])}">{PINI}</a>'
            o+=f'<li><span class="no" aria-hidden="true">{n[1].split()[-1]}</span><div class="a"><h3>{nm}</h3><p class="ad">{e(ad)}</p></div><p class="de">{e(de)}</p><p class="hr">{e(hrs)}</p>{go}</li>'
        return f'<ul class="bars">{o}</ul>'
    def hh(s,ids=None,home=False):
        ids=ids or sorted(HH,key=lambda b:(HH[b][1],HH[b][2],B[b][0])); o=''
        for i,b in enumerate(ids):
            d,a,z,en,es=HH[b]; days='' if d=='1234567' else {'12345':s.t('Mon–Fri ','Lun–vie '),'123456':s.t('Mon–Sat ','Lun–sáb '),'12456':s.t('Not Wed or Sun ','Menos mié y dom ')}[d]
            deal=(en,es)[s.l]; ar=AREA[B[b][2]][s.l]
            x=(f' data-w="{DAYS[b]}"' if b in DAYS else '')+(f' data-m="{MONTHS[b]}"' if b in MONTHS else '')
            o+=f'<li data-d="{d}" data-a="{a}" data-z="{z}"{x}{" class=off" if home and i>=6 else ""}><a class="n" href="{s.link(b) or e(s.maps(b))}"{"" if s.link(b) else " target=_blank rel=noopener"}>{e(B[b][0])}</a><span class="tm">{rng(a,z,s.l)}</span><span class="dl">{days}{" · " if days else ""}{ar}{". "+e(deal) if deal else ""}</span><span class="tr" aria-hidden="true"><i style="--l:{(a-12)/10*100:g}%;--r:{(z-a)/10*100:g}%"></i></span></li>'
        return f'<p class="hol" hidden>{s.t("Holiday hours vary today. Tap the bar’s name and check before you go.","Hoy cambian los horarios por las fiestas. Toca el nombre del bar y confirma antes de ir.")}</p><div class="scale" aria-hidden="true"><span>{s.t("Noon","12 pm")}</span><span style="left:20%">2</span><span style="left:40%">4</span><span style="left:60%">6</span><span style="left:80%">8</span><span style="left:100%">10 pm</span></div><ul class="hh{" home" if home else ""}" style="--now:\'{s.t("On now","Ahora")}\'">{o}</ul>'
    def facts(s,b):
        n=B[b]; hh=''
        if b in HH:
            d,a,z=HH[b][:3]; hh=({'1234567':'','12345':s.t('Mon–Fri ','lun–vie '),'123456':s.t('Mon–Sat ','lun–sáb '),'12456':s.t('not Wed or Sun, ','menos mié y dom, ')}[d]+rng(a,z,s.l)).strip()
        return [n[0],n[1],n[6+s.l],hh]
    def pick(s,keys):
        sub={'hh':('Who starts early and who runs to 10','Quién empieza temprano y quién sigue hasta las 10'),'zr':('Street by street, with addresses','Calle por calle, con direcciones'),'ve':('Cocktails, raicilla and craft beer near the good kitchens','Cocteles, raicilla y cerveza artesanal junto a la buena comida'),'fl':('Sports, sushi and reggaetón, a short walk from Versalles','Deportes, sushi y reguetón, cerca de Versalles'),'hz':('Big clubs on the boulevard','Antros grandes sobre el bulevar'),'d5':('Beach bar, dive bar and Mexican spirits','Playa, bar de barrio y destilados mexicanos'),'gay':('Drag, martinis and clubs open until 6','Drag, martinis y antros hasta las 6'),'clubs':('Malecón, Hotel Zone and Zona Romántica','Malecón, Zona Hotelera y Zona Romántica'),'sports':('Who has screens for the game','Quién tiene pantallas para el partido'),'live':('Rock, Cuban bands, piano and cabaret','Rock, música cubana, piano y cabaret')}
        return '<ul class="pick">'+''.join(f'<li><a href="{s.u(k)}"><span>{NAV[k][s.l]}<small>{sub[k][s.l]}</small></span>{ARROW}</a></li>' for k in keys)+'</ul>'
    def how(s):
        return f'<section class="how txt"><div class="w"><h2>{s.t("How we check","Cómo revisamos")}</h2><p>{s.t("Last checked "+CHECKED[0]+". An hour is listed only when the bar says so itself or two separate listings agree. If they disagree, we leave it blank. Hours move around Christmas and New Year, so check with the bar before a long taxi ride.","Última revisión: "+CHECKED[1]+". Ponemos un horario solo si lo dice el propio bar o si dos fuentes distintas coinciden. Si no coinciden, lo dejamos en blanco. En Navidad y Año Nuevo cambian los horarios: confirma con el bar antes de ir si te queda lejos.")}</p><p>{s.t("No bar has paid to be listed, and nothing is ranked. El Rey and The Office belong to a friend of ours, who lent us the photos, so they have their own pages.","Ningún bar pagó por aparecer y aquí no hay ranking. El Rey y The Office son de un amigo nuestro que nos prestó las fotos; por eso tienen su propia página.")}</p><p><a class="tap" href="{WA}">{s.t("Tell us what we got wrong","Avísanos si algo está mal")}</a></p></div></section>'
    def ld_bar(s,b):
        n=B[b]; a={'@type':'PostalAddress','addressLocality':'Puerto Vallarta','addressRegion':'Jalisco','addressCountry':'MX'}
        a['streetAddress']=n[1]
        return {'@type':n[3],'name':n[0].replace('’',"'"),'address':a}
    def ld(s,ids,name):
        g=[]
        if s.k=='home': g.append({'@type':'WebSite','name':'Vallarta Tonight','url':SITE,'inLanguage':['en','es']})
        else: g.append({'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Vallarta Tonight','item':SITE+PG['home'][s.l]},{'@type':'ListItem','position':2,'name':name,'item':SITE+s.path}]})
        if ids: g.append({'@type':'ItemList','name':name,'numberOfItems':len(ids),'itemListOrder':'https://schema.org/ItemListUnordered','itemListElement':[{'@type':'ListItem','position':i+1,'item':s.ld_bar(b)} for i,b in enumerate(ids)]})
        return g
    def areas(s): return [(k,s.u(k),{'fl':'Fluvial'}.get(k) or NAV[k][s.l]) for k in('ve','fl','hz','d5')]+[('ce',s.u('home','#centro'),s.t('Centro','Centro')),('zr',s.u('zr'),NAV['zr'][s.l]),('ma',s.u('home','#marina'),'Marina')]
    def head(s,h1,lead): return f'<div class="head"><div class="w"><h1>{h1}</h1><p>{lead}</p></div></div>'
    def out(s,title,desc,body,ld,js=True):
        R=s.R; o=PG[s.k][1-s.l]; assert len(title)<=62,(len(title),title); assert 70<=len(desc)<=160,(len(desc),desc)
        nav=''.join(f'<li><a href="{s.u(k)}">{NAV[k][s.l]}</a></li>' for k in NAV)+f'<li><a href="{s.u("rey")}">El Rey</a></li><li><a href="{s.u("office")}">The Office PV</a></li><li><a href="{s.u("own")}">{s.t("Add your bar free","Registra tu bar gratis")}</a></li>'
        tabs=''.join(f'<li><a href="{h}"{" aria-current=page" if k==s.k else ""}>{n}</a></li>' for k,h,n in s.areas())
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
<link rel="preload" href="{R}fonts/host-grotesk.woff2" as="font" type="font/woff2" crossorigin>
<style>{CSS%dict(R=R)}</style>
{f"<script>{fwd}</script>" if fwd else ""}<script type="application/ld+json">{json.dumps({"@context":"https://schema.org","@graph":ld},ensure_ascii=False)}</script>
</head>
<body>
<header><div class="w"><a class="logo" href="{s.u("home")}">{glass(24)}Vallarta Tonight</a><a class="add" href="{s.u("own")}">{s.t("Add your bar","Suma tu bar")}</a><a class="lang" href="{R+o or "./"}" hreflang="{s.t("es","en")}" lang="{s.t("es","en")}" aria-label="{s.t("Español","English")}">{s.t("ES","EN")}</a></div><nav class="tabs" aria-label="{s.t("Neighborhoods","Zonas")}"><ul>{tabs}</ul></nav></header>
<main>{body}</main>
<footer><div class="w"><a class="logo" href="{s.u("home")}">Vallarta Tonight</a><ul>{nav}</ul><p>{s.t("Made in Puerto Vallarta. Drink water, and take a taxi home.","Hecho en Puerto Vallarta. Toma agua y regresa en taxi.")}</p></div></footer>
{f"<script>{J}</script>" if js else ""}
</body>
</html>
'''
        # a photo with a .webp next to it: browsers that can read it get that one, which is smaller. (Not .avif: the Worker that serves this site answers 404 for those.) The .jpg stays for the rest and for Google.
        doc=re.sub(r'<img src="([^"]*img/([\w-]+))\.jpg"[^>]*>',lambda m:f'<picture style="display:contents"><source hidden srcset="{m[1]}.webp" type="image/webp">{m[0]}</picture>' if (ROOT/'img'/f'{m[2]}.webp').exists() else m[0],doc)
        f=ROOT/s.path/'index.html'; f.parent.mkdir(parents=True,exist_ok=True); f.write_text(re.sub(r'\n+','\n',doc))
from pages import build
build(Page)
urls=[k for k in PG]
sm='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
for k in urls:
    for l in(0,1): sm+=f'<url><loc>{SITE+PG[k][l]}</loc><lastmod>{LASTMOD}</lastmod><xhtml:link rel="alternate" hreflang="en" href="{SITE+PG[k][0]}"/><xhtml:link rel="alternate" hreflang="es" href="{SITE+PG[k][1]}"/><xhtml:link rel="alternate" hreflang="x-default" href="{SITE+PG[k][0]}"/></url>\n'
(ROOT/'sitemap.xml').write_text(sm+'</urlset>\n')
(ROOT/'404.html').write_text(f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Vallarta Tonight</title><style>{CSS%dict(R="/")}</style></head><body><header><div class="w"><a class="logo" href="/">{glass(24)}Vallarta Tonight</a></div></header><div class="head"><div class="w"><h1>That page went home early</h1><p>Esa página ya se fue a dormir.</p><div class="cta"><a class="btn" href="/">See the bars</a><a class="btn l" href="/es/">Ver los bares</a></div></div></div></body></html>''')
# the same facts for the WhatsApp invites (functions/_lib/vt.js)
(ROOT.parent/'functions/_lib/vtbars.js').write_text('// Built by tools/vallarta/build.py from bars.py. Do not edit.\nexport const FACTS = '+json.dumps({l:{b:Page('own',i).facts(b) for b in B} for i,l in enumerate(('en','es'))},ensure_ascii=False)+';\n')
print('built',len(urls)*2,'pages')
