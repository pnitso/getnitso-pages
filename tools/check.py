#!/usr/bin/env python3
"""One check for any page change on getnitso.com. Run it once, look at the picture, done.

  python3 tools/check.py                  every page changed since origin/main (committed or not)
  python3 tools/check.py answer about     just these pages
  python3 tools/check.py --base HEAD~1    compare against something else
  python3 tools/check.py --quick          problems only, no before/after picture

It renders each page on a phone and a computer, before and after, and says:
  1. which sections changed, so an edit that touched something nobody asked for shows up
  2. anything broken: script errors, sideways scroll, missing files, leftover {{placeholders}},
     a hidden preview Google could index, retired prices
Before/after picture: /tmp/check/<run>/<page>.png, the path it prints. Exit code 1 means something is broken.
"""
import argparse, asyncio, functools, http.server, io, os, re, shutil, subprocess, sys, tempfile, threading
from pathlib import Path
from urllib.parse import urljoin, urlparse, unquote

ROOT = Path(__file__).resolve().parent.parent
OUT = Path("/tmp/check") / str(os.getpid())  # one folder per run, so two chats checking at once keep their own pictures
SIZES = {"phone": (390, 844), "computer": (1360, 850)}
MAX_PAGES = 8
MAX_QUICK = 40  # with no pictures to make. 40 fits the 90 seconds before-push.py gets, even on a busy box
AT_ONCE = 4  # page loads in flight; most of a load is waiting, so this pays even on 2 cores
# Google Fonts is blocked in some workspaces, and a stand-in font hides headlines that wrap. So the real ones are here.
FONT_CSS = "".join(f"@font-face{{font-family:'{n}';src:url(https://fonts.gstatic.com/{f}) format('woff2');font-weight:100 900;{x}}}"
                   for n, f, x in (("Archivo", "archivo.woff2", "font-stretch:62% 125%"), ("Inter", "inter.woff2", "")))
# Retired offers. Reviews is $99 too, so only a website at $99 counts.
RETIRED = [
    (r"30[- ]day money[- ]back", "the 30-day money-back guarantee was dropped"),
    (r"\$497\b", "the $497 setup fee is retired"),
    (r"website[^.<>$]{0,40}\$99\b", "the website is $199 a month, not $99"),
    (r"buy\.stripe\.com/(aFadRa3mNeEq7p08rXdAk07|6oUcN6f5vgMy10C9w1dAk06|4gM7sM1eF0NA24G23zdAk05|8x2aEYg9z9k68t4cIddAk04|9B6cN6g9zbsefVweQldAk03|aFa00k1eF3ZMaBccIddAk01|eVq9AU6yZ67U6kW23zdAk00)",
     "that checkout link is switched off"),
]
# Jump every animation to its last frame, and tell scroll-triggered parts they're on screen, so two pictures of the same page match.
FREEZE = """*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;caret-color:transparent!important}
html{scroll-behavior:auto!important}"""
SEEN = """window.IntersectionObserver=class{constructor(f){this.f=f}observe(t){const r=t.getBoundingClientRect();
  setTimeout(()=>this.f([{target:t,isIntersecting:true,intersectionRatio:1,boundingClientRect:r,intersectionRect:r,rootBounds:null,time:0}],this),0)}unobserve(){}disconnect(){}takeRecords(){return[]}};"""
# The blocks a person would call "sections": header, each section, footer. If a page has none, its top-level blocks.
# Each block is nudged onto a whole pixel first, so one that only moved down the page doesn't look changed.
BLOCKS = """() => {
  const skip=e=>['SCRIPT','STYLE','LINK','NOSCRIPT','TEMPLATE'].includes(e.tagName);
  const own=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());
  // Walk down from the body until each piece is a section, or a block with no sections inside it. Nothing on the page is left out.
  const walk=e=>{const kids=[...e.children].filter(k=>!skip(k));
    if(e!==document.body&&(e.matches('header,section,footer')||own(e)||!e.querySelector('header,section,footer'))) return [e];
    return kids.flatMap(walk)};
  let els=walk(document.body);
  for(const e of els){const c=getComputedStyle(e); if(['fixed','sticky','absolute'].includes(c.position)) continue;
    const y=e.getBoundingClientRect().y+scrollY, f=y-Math.floor(y); if(f>.01) e.style.setProperty('margin-top',(parseFloat(c.marginTop)-f)+'px','important')}
  const seen={};
  return els.map(e=>{const r=e.getBoundingClientRect();
    const h=e.querySelector('h1,h2,h3');
    let n=e.tagName==='HEADER'?'top bar':e.tagName==='FOOTER'?'footer':(h&&h.innerText.trim().replace(/\\s+/g,' ').slice(0,48))||e.className||e.tagName.toLowerCase();
    const k=(e.tagName+'.'+e.className+'#'+e.id); seen[k]=(seen[k]||0)+1;
    return {key:k+seen[k],name:n,x:r.x+scrollX,y:r.y+scrollY,w:r.width,h:r.height,text:e.innerText}}).filter(b=>b.w>4&&b.h>4)}"""


def git(*a):
    return subprocess.run(["git", "-C", str(ROOT), *a], capture_output=True, text=True, check=True).stdout


def serve(folder):
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):  # FREEZE can't reach inside a picture, so a winking Nitsos looked like a changed section
            f = Path(self.translate_path(self.path))
            if f.suffix != ".svg" or not f.is_file(): return super().do_GET()
            body = f.read_text().replace("</svg>", f"<style>{FREEZE}</style></svg>").encode()
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body)
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=str(folder)))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{s.server_port}/"


def find_pages(args):
    if args.pages:
        out = []
        for p in args.pages:
            p = p.strip("/") or "index.html"
            out.append(p if p.endswith(".html") else p + "/index.html")
        return out
    names = git("diff", "--name-only", args.base).split("\n") + git("ls-files", "-o", "--exclude-standard").split("\n")
    return sorted({n for n in names if n.endswith(".html") and not n.startswith(("_template/", "tests/")) and (ROOT / n).exists()})


def static_problems(page, html):
    bad = []
    if "{{" in re.sub(r"<script.*?</script>", "", html, flags=re.S):
        bad.append("leftover {{placeholder}}")
    if re.search(r"preview|-v\d", page) and "free-preview" not in page or "/site/" in page:
        if "noindex" not in html:
            bad.append("hidden page is missing noindex, so Google could list it")
    text = re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)\b.*?</\1>", " ", html, flags=re.S))
    for rx, why in RETIRED:
        if re.search(rx, text, re.I) or ("buy" in rx and re.search(rx, html)):
            bad.append(why)
    for ref in set(re.findall(r'(?:href|src)="([^"#?]+)', html)):
        u = urlparse(ref)
        if u.scheme or u.netloc or ref.startswith(("data:", "{")) or not ref: continue
        path = unquote(urljoin("/" + page, ref)).lstrip("/")
        first = path.split("/")[0]
        if first in ("api", "d", "i", "r", "hq"): continue
        t = ROOT / path
        if not (t.is_file() or (t / "index.html").is_file() or Path(str(t) + ".html").is_file() or not path):
            if f"/{path.rstrip('/')}" not in REDIRECTS:
                bad.append(f"link or picture goes nowhere: {ref}")
    return bad


async def shoot(browser, url, size, slots):
  async with slots:
    errs = []
    c = await browser.new_context(viewport=dict(zip(("width", "height"), SIZES[size])), reduced_motion="reduce", service_workers="block")
    # Only our own files load, so a page view never counts as a visit or marks a lead as opened.
    await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url.rsplit("/", 1)[0][:22]) and "/api/" not in r.request.url
            else r.fulfill(body=FONT_CSS, content_type="text/css", headers={"access-control-allow-origin": "*"}) if "fonts.googleapis.com" in r.request.url
            else r.fulfill(path=ROOT / "tools/fonts" / r.request.url.rsplit("/", 1)[1], content_type="font/woff2", headers={"access-control-allow-origin": "*"}) if "fonts.gstatic.com/" in r.request.url and r.request.url.endswith(("archivo.woff2", "inter.woff2"))
            else r.abort())
    await c.add_init_script(SEEN)
    p = await c.new_page()
    await p.clock.install(time=1797000000000)
    p.on("pageerror", lambda e: errs.append(str(e).split("\n")[0][:140]))
    await p.goto(url, wait_until="load")
    await p.add_style_tag(content=FREEZE)
    await p.evaluate("document.querySelectorAll('img[loading=lazy],iframe[loading=lazy]').forEach(e=>e.loading='eager')")
    h = await p.evaluate("document.documentElement.scrollHeight")
    for y in range(0, h, 700):  # wake anything that waits for a scroll
        await p.evaluate(f"scrollTo(0,{y})")
    await p.evaluate("scrollTo(0,0)")
    try: await p.clock.run_for(5000)
    except Exception as e: errs.append(str(e).split("\n")[0].removeprefix("Clock.run_for: Error: ")[:140])  # a script error inside a timer lands here
    await p.evaluate("Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode().catch(()=>0))])")
    await p.wait_for_timeout(150)
    wide = await p.evaluate("Math.max(0,document.documentElement.scrollWidth-innerWidth)")
    blocks = await p.evaluate(BLOCKS)
    png = await p.screenshot(full_page=True, animations="disabled")
    await c.close()
    return png, blocks, errs, wide


def crop(img, b):
    return img.crop((max(0, int(b["x"])), max(0, int(b["y"])), min(img.width, int(b["x"] + b["w"])), min(img.height, int(b["y"] + b["h"]))))


def differs(a, b):
    from PIL import ImageChops
    if abs(a.width - b.width) > 1 or abs(a.height - b.height) > 1: return True
    w, h = min(a.width, b.width), min(a.height, b.height)
    if not w or not h: return False
    if h < 4: return False
    d = ImageChops.difference(a.crop((0, 1, w, h - 1)), b.crop((0, 1, w, h - 1))).convert("L").point(lambda v: 255 if v > 24 else 0)
    return d.histogram()[255] > 40  # fewer than that is drawing noise; wording is compared separately


def text_only(pages, why):
    print(f"Can't open pages here ({why}). Text checks only.")
    bad = [(pg, b) for pg in pages for b in static_problems(pg, (ROOT / pg).read_text())]
    for pg, b in bad: print(f"  BROKEN {pg}: {b}")
    return int(bool(bad))


async def main():
    global REDIRECTS
    ap = argparse.ArgumentParser(); ap.add_argument("pages", nargs="*"); ap.add_argument("--base", default="origin/main"); ap.add_argument("--quick", action="store_true")
    args = ap.parse_args()
    if args.base == "origin/main":  # where this work started, so another chat's newer pushes don't count as ours
        args.base = git("merge-base", "HEAD", "origin/main").strip()
    REDIRECTS = {l.split()[0].rstrip("/") for l in (ROOT / "_redirects").read_text().splitlines() if l.strip() and not l.startswith("#")}
    pages = find_pages(args)
    if not pages: print("No page changes to check."); return 0
    most = MAX_QUICK if args.quick else MAX_PAGES
    failed = False
    try:
        from PIL import Image, ImageDraw
        from playwright.async_api import async_playwright
    except ImportError as e:
        return text_only(pages, f"{e.name} is missing: pip install playwright pillow")
    tmp = Path(tempfile.mkdtemp()); base = tmp / "base"
    if not args.quick:
        base.mkdir(); git("archive", "-o", str(tmp / "base.tar"), args.base)  # not a git worktree: a killed run left one behind in the repo
        subprocess.run(["tar", "-xf", str(tmp / "base.tar"), "-C", str(base)], check=True)
        shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
        burl = serve(base)
    nurl = serve(ROOT)
    try:
        async with async_playwright() as pw:
            try: br = await pw.chromium.launch()
            except Exception as e: return text_only(pages, "the browser won't start: " + str(e).split("\n")[0])
            slots = asyncio.Semaphore(AT_ONCE)
            shots = {(u, pg, size): asyncio.create_task(shoot(br, u + pg, size, slots)) for pg in pages[:most] for size in SIZES
                     for u in ([nurl] if args.quick or not (base / pg).exists() else [nurl, burl])}
            for n, pg in enumerate(pages):
                bad = static_problems(pg, (ROOT / pg).read_text())
                if n >= most:
                    print(f"{pg}: text checks only (more than {most} pages changed)" + "".join(f"\n  BROKEN: {b}" for b in bad)); failed |= bool(bad); continue
                changed, same, panels = [], set(), []
                for size in SIZES:
                    png, blocks, errs, wide = await shots[nurl, pg, size]
                    bad += [f"script error: {e}" for e in errs]
                    if wide > 1: bad.append(f"slides sideways on a {size} by {wide}px")
                    if args.quick: continue
                    now = Image.open(io.BytesIO(png)).convert("RGB"); old = None; ob = {}
                    if (burl, pg, size) in shots:
                        op, obl, _, _ = await shots[burl, pg, size]
                        old = Image.open(io.BytesIO(op)).convert("RGB"); ob = {b["key"]: b for b in obl}
                    for b in blocks:
                        a = crop(now, b); o = ob.pop(b["key"], None)
                        if o is None: changed.append((b["name"], "new", size)); panels.append((b["name"], size, None, a))
                        elif differs(crop(old, o), a) or o["text"] != b["text"]: changed.append((b["name"], "changed", size)); panels.append((b["name"], size, crop(old, o), a))
                        else: same.add(b["name"])
                    for o in ob.values():
                        changed.append((o["name"], "removed", size)); panels.append((o["name"], size, crop(old, o), None))
                print(pg)
                if not args.quick:
                    seen = {}
                    for name, what, size in changed: seen.setdefault((name, what), []).append(size)
                    if seen:
                        for (name, what), s in seen.items(): print(f"  {what.upper():8}{name}  ({' and '.join(s)})")
                    else: print("  nothing looks different")
                    left = same - {c[0] for c in changed}
                    if left: print(f"  same     {len(left)} other section{'s' if len(left) != 1 else ''}")
                    if panels:
                        out = OUT / (pg.replace("/index.html", "").replace("/", "_").replace(".html", "") + ".png")
                        sheet(panels, out); print(f"  picture  {out}")
                for b in dict.fromkeys(bad): failed = True; print(f"  BROKEN   {b}")
                if not bad: print("  ok       nothing broken")
            await br.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return int(failed)


def sheet(panels, out):
    """Before on the left, after on the right, one row per changed section."""
    from PIL import Image, ImageDraw
    rows = []
    for name, size, a, b in panels[:14]:
        w = 390 if size == "phone" else 860
        f = lambda im: im and im.resize((w, max(1, round(im.height * w / im.width)))).crop((0, 0, w, min(1500, round(im.height * w / im.width))))
        rows.append((f"{name}  [{size}]", w, f(a), f(b)))
    W = max(2 * r[1] + 60 for r in rows); H = sum(max((i.height if i else 40) for i in r[2:]) + 50 for r in rows)
    s = Image.new("RGB", (W, H), "#d9d9d9"); d = ImageDraw.Draw(s); y = 0
    for t, w, a, b in rows:
        d.text((20, y + 8), "BEFORE  " + t.encode("latin-1", "replace").decode("latin-1"), fill="#000"); d.text((w + 40, y + 8), "AFTER", fill="#000"); y += 30
        for x, im in ((20, a), (w + 40, b)):
            if im: s.paste(im, (x, y))
            else: d.text((x, y + 10), "(not there)", fill="#900")
        y += max((i.height if i else 40) for i in (a, b)) + 20
    s.save(out)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
