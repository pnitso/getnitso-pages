import re,json
old=open('src/old.html').read()
logo=re.search(r"^.*$",open('../pnitso/getnitso-pages/brand/nitso-logo-light.svg').read(),re.S)[0]
paths=re.findall(r'<path d="([^"]+)" fill="([^"]+)"',logo)
def cls(d,f):
    return 'sun' if f.upper().startswith('#FF') else ('sea' if d.startswith(('M442','M452')) else ('ai' if '1450' in f.upper() else 'nv'))
wm=''.join(f'<path class="{cls(d,f)}" d="{d}"/>' for d,f in paths)
LOGO=f'<svg class="mark" viewBox="0 -2 659.7 104" aria-hidden="true">{wm}</svg>'
DESC="Peter Nitso builds companies: Blue Tees Golf, Blue Angels Hearing, Seattle Cleaning, and now Nitso AI, which gets local businesses found, answered and booked."
PERSON={"@context":"https://schema.org","@graph":[{"@type":"ProfilePage","@id":"https://nitso.ai/","url":"https://nitso.ai/","name":"Peter Nitso | Founder of Nitso AI","mainEntity":{"@id":"https://nitso.ai/#peter"}},{"@type":"Person","@id":"https://nitso.ai/#peter","name":"Peter Nitso","url":"https://nitso.ai/","image":"https://nitso.ai/hello.jpg","jobTitle":"Founder","worksFor":{"@type":"Organization","@id":"https://getnitso.com/#org","name":"Nitso AI","url":"https://getnitso.com/"},"birthPlace":{"@type":"Place","name":"Seattle, Washington"},"knowsAbout":["Google reviews","Local SEO","Web design","Direct-to-consumer brands"],"email":"mailto:peter@nitso.ai"}]}
ch=[('golf','Blue Tees Golf','$100K<small>a month</small>','In 18 months.'),
    ('hear','Blue Angels Hearing','$250K<small>a month</small>','In 30 months. Customers saved up to 80%.'),
    ('bub','Seattle Cleaning','Zero<small>offices</small>','Real homes, a local team, all run remotely.')]
chap=''.join(f'''<section class="ch c-{k}" data-k="{k}"><div class="in"><div class="tx"><h2>{n}</h2><p class="big">{b}</p><p class="sub">{s}</p></div><div class="ob"><img src="f/{k}-still.webp" alt="" loading="lazy" width="1000" height="1000"></div></div></section>''' for k,n,b,s in ch)
arrow='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.2 1.2-6.5L2.5 9.5l6.6-.9z"/></svg>'
copyi='<span class="ic"><svg class="a" viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500"/></svg><svg class="b" viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></span>'
html=f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Peter Nitso | Founder of Nitso AI</title>
<meta name="claude:search" content="Founder page for Peter Nitso of Nitso AI. A scroll story in white, blue, navy and gold: a 3D golf ball, hearing aid, soap bubble and gold sun stand for the companies he built, then a phone demo, a hello video and contact buttons.">
<meta name="description" content="{DESC}"><link rel="canonical" href="https://nitso.ai/"><meta name="robots" content="index, follow, max-image-preview:large"><meta name="author" content="Peter Nitso"><meta name="theme-color" content="#DFEAFF">
<link rel="icon" href="favicon.svg" type="image/svg+xml"><link rel="icon" href="favicon-96.png" sizes="96x96" type="image/png"><link rel="icon" href="favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta property="og:type" content="profile"><meta property="og:site_name" content="Nitso AI"><meta property="og:url" content="https://nitso.ai/"><meta property="og:title" content="Peter Nitso builds companies."><meta property="og:description" content="{DESC}"><meta property="og:image" content="https://nitso.ai/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="https://nitso.ai/share.jpg">
<script type="application/ld+json">{json.dumps(PERSON)}</script>
<link rel="preload" href="archivo.woff2" as="font" type="font/woff2" crossorigin>
<style>{open('style.css').read()}</style></head><body>
<a class="skip" href="#main">Skip to content</a>
<header id="nav"><a href="#top" class="logo" aria-label="Nitso AI, back to top">{LOGO}</a><a class="btn sm" href="#talk">Let’s talk</a></header>
<main id="main">
<section class="hero" id="top"><div class="htx"><h1><span class="ln"><span>Peter Nitso</span></span> <span class="ln"><span>builds companies.</span></span></h1><p>Three so far. Now I get local businesses more jobs.</p></div>
<picture class="line"><source media="(max-width:760px)" srcset="lineup-m.webp" width="980" height="1180"><img src="lineup.webp" width="2400" height="1120" alt="A golf ball on a blue tee, a hearing aid, a soap bubble and the gold and blue Nitso sun, side by side" fetchpriority="high"></picture></section>
<div class="film" id="film"><div class="stage">{chap}
<section class="ch c-sun" data-k="sun"><div class="in"><div class="land" role="img" aria-label="Nitso AI">{LOGO}</div><div class="ob"><img src="f/sun-still.webp" alt="" loading="lazy" width="1000" height="1000"></div><div class="tx"><h2 class="now">You do the job.<br>We get you the next one.</h2></div></div></section></div></div>
<section class="how" id="how"><div class="hst"><div class="words">
<h3 data-i="0">They look you up. <b>You look good.</b></h3><h3 data-i="1">You miss a call. <b>We pick up.</b></h3><h3 data-i="2">They leave a review. <b>We answer it.</b></h3></div>
<div class="phone" role="img" aria-label="A phone showing a new website, then a missed call answered, then an answered review"><div class="scr">
<div class="s s0"><img src="burbridge-phone.jpg" alt="" loading="lazy" width="780" height="1688"></div>
<div class="s s1"><div class="caller"><i>MT</i><strong>Call answered</strong><span>10:42 PM, while you were out</span></div><div class="msgs"><p class="them">Water heater’s leaking. Can someone come out?</p><p class="us">Yes. What’s the address?</p><p class="them">114 Alder St.</p><p class="us">Got it. You’ll get a call back tonight.</p></div></div>
<div class="s s2"><div class="rv"><div class="st">{star*5}</div><p>Showed up in an hour. Fixed the leak. Fair price.</p><span>Dana R.</span></div><div class="rp"><strong>Reply from the owner</strong><p>Thanks, Dana. Glad we got you dry the same day.</p></div></div>
</div></div>
<div class="after"><a class="btn" href="https://getnitso.com/">See Nitso AI {arrow}</a><p class="fine">Burbridge site: a preview I built. Call and review: samples.</p></div></div></section>
<section class="me" id="peter"><div class="face"><video id="vid" src="hello.mp4" poster="hello.jpg" muted loop playsinline preload="metadata" aria-label="Peter Nitso saying hello"></video><button id="snd" aria-label="Play Peter’s hello with sound" aria-pressed="false"><svg class="off" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M16 9.500l5 5m0-5l-5 5"/></svg><svg class="on" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M15.500 9.500a3.500 3.500 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/></svg></button></div>
<div class="mt"><h2>I’ve run the business. Not just built the website.</h2><p id="cap" aria-live="off">Hey, I’m Peter. I own Nitso AI.</p></div></section>
<section class="end" id="talk"><picture class="sea"><source media="(max-width:760px)" srcset="sea-m.webp" width="1000" height="1700"><img src="sea.webp" alt="A gold sun sitting on blue water" loading="lazy" width="2200" height="1240"></picture>
<div class="etx"><h2>Your business is next.</h2><div class="cta"><a class="btn" href="sms:+14257328729">Text me</a><a class="btn alt" href="mailto:peter@nitso.ai?subject=My%20business">Email me</a></div></div>
<div class="cps"><a class="cp" href="tel:+14257328729">Call 425-732-8729</a><button class="cp" data-c="peter@nitso.ai" aria-label="Copy email address">peter@nitso.ai {copyi}</button></div></section>
</main><footer><span>© 2026 Peter Nitso</span><nav aria-label="Footer"><a href="https://getnitso.com/">getnitso.com</a><a href="privacy/">Privacy</a><a href="terms/">Terms</a></nav></footer>
<div class="sr" role="status" id="st"></div>
<script>{open('app.js').read()}</script></body></html>'''
open('site/index.html','w').write(html)
