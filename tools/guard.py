#!/usr/bin/env python3
"""Catches mistakes that already went live once and that check.py doesn't look for. Each one names the commit it came from.

  python3 tools/guard.py             what changed since origin/main
  python3 tools/guard.py --static    the same without opening pages (well under a second)
  python3 tools/guard.py --all       every page in the repo

Exit code 1 means something is broken.
"""
import argparse, functools, http.server, re, subprocess, sys, threading
from html.parser import HTMLParser
from pathlib import Path

WIDTHS = (768, 1024, 1100)  # check.py already looks at 390 and 1360
MAX_PAGES = 20
MAX_CONTACTS = 50
BINARY = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff2", ".mp4", ".mp3", ".pdf", ".zip")


def rules(text):
    return [l.split() for l in text.splitlines() if l.strip() and not l.startswith("#")]


def covered(path, redirects):
    """Does a redirect rule answer for this address?"""
    path = "/" + path.strip("/")
    return any(r[0].rstrip("/") == path or r[0].endswith("*") and (path + "/").startswith(r[0][:-1]) for r in redirects)


def dead_redirects(text):
    """c2abcbd: Cloudflare stops 100 rules after the first one with a *, and 14 shop links went dead."""
    r = rules(text)
    first = next((i for i, x in enumerate(r) if "*" in x[0] or "/:" in x[0]), len(r))
    lost = r[first + 100:]
    return [f"_redirects: {len(lost)} rules are too far below the first * rule and won't work, starting at {lost[0][0]}. Put the * rules last"] if lost else []


class Tags(HTMLParser):
    WATCH = set("div section header footer main article nav aside form button a span ul ol h1 h2 h3 h4 details summary figure label table svg".split())

    def __init__(self):
        super().__init__(); self.open = []; self.bad = None

    def handle_starttag(self, t, a):
        if t in self.WATCH: self.open.append((t, self.getpos()[0]))

    def handle_startendtag(self, t, a): pass

    def handle_endtag(self, t):
        if self.bad or t not in self.WATCH: return
        if self.open and self.open[-1][0] == t: self.open.pop()
        else: self.bad = f"</{t}> on line {self.getpos()[0]} doesn't match " + ("<%s> opened on line %d" % self.open[-1] if self.open else "anything open")


def unbalanced(html):
    """a5a2ab4: a missing </div> pulled the rest of the page inside one section."""
    p = Tags(); p.feed(html); p.close()
    if not p.bad and p.open: p.bad = "<%s> on line %d is never closed" % p.open[-1]
    return [p.bad] if p.bad else []


def contact_list(text):
    """ea15d96: a file of shop contacts sat in this public repo for two hours. Counts only, never prints one."""
    mail = {m.lower() for m in re.findall(r"[\w.+-]+@[\w-]+\.[\w.-]*[a-z]{2,}", text, re.I)}
    tel = {re.sub(r"\D", "", m)[-10:] for m in re.findall(r"(?<!\d)(?:\+?1[ .-]?)?\(?[2-9]\d\d\)?[ .-]?\d{3}[ .-]?\d{4}(?!\d)", text)}
    n = len(mail) + len(tel)  # drawings are full of numbers that look like phones, so main() takes those out first
    return [f"holds {n} phone numbers and emails, and this repo is public. Take it out of the commit too, not just the folder"] if n > MAX_CONTACTS else []


def words_only(text, f):
    return "" if f.endswith(".svg") else re.sub(r"<svg.*?</svg>", " ", text, flags=re.S)


def stray_folders(added, before, redirects):
    """fb2eb7b, 10e6e55: upload files for another site, open to anyone. A new top folder that isn't just pictures
    needs a page, or a /name/* rule to /404."""
    old = {f.split("/")[0] for f in before}
    new = {f.split("/")[0] for f in added if "/" in f and not f.endswith(BINARY + (".svg", ".html"))} - old
    return [f"{d}/ is a new folder with no page in it, and everything here is public. Remove it, or add '/{d}/* /404 302' to _redirects"
            for d in sorted(new) if not any(f.startswith(d + "/") and f.endswith(".html") for f in added) and not covered(d + "/x", redirects)]


def gone_pages(deleted, files, redirects):
    """9144358: a deleted page kept showing from the host's saved copy until its address had a rule of its own."""
    out = []
    for f in deleted:
        if not f.endswith("/index.html") or f.startswith("vallarta-tonight/"): continue  # that one is another site with its own server
        url = f[:-11]
        up = url.split("/")  # a function can answer for the address, or [[path]].js for everything below a folder
        own = {f"functions/{url}.js", f"functions/{url}/index.js"} | {f"functions/{'/'.join(up[:i])}/[[path]].js" for i in range(1, len(up) + 1)}
        if not covered(url, redirects) and not own & set(files):
            out.append(f"/{url}/ was removed but its address has no rule in _redirects, so people can keep seeing the old copy")
    return out


LOOK = """() => {
  const out=[], name=e=>(e.innerText||e.className||e.tagName).toString().trim().replace(/\\s+/g,' ').slice(0,40);
  const wide=document.documentElement.scrollWidth-innerWidth; if(wide>1) out.push(`slides sideways by ${wide}px`);
  // marked hidden, but takes up room and no closed box around it covers it up
  for(const e of document.querySelectorAll('[hidden]')){
    if(getComputedStyle(e).display==='none') continue;
    let r=e.getBoundingClientRect(), h=r.height, w=r.width;
    for(let a=e.parentElement;a;a=a.parentElement) if(getComputedStyle(a).overflowY!=='visible'){const b=a.getBoundingClientRect(); h=Math.min(h,b.height); w=Math.min(w,b.width)}
    if(h>2&&w>2&&getComputedStyle(e).visibility!=='hidden') out.push(`shows something marked hidden: "${name(e)}"`)}
  // words sticking out of the colored or bordered box they sit in
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT), seen=new Set(); let n;
  while(n=walk.nextNode()){
    const e=n.parentElement; if(!n.textContent.trim()||seen.has(e)||e.closest('svg,[aria-hidden=true],script,style,noscript')) continue; seen.add(e);
    const c=getComputedStyle(e); if(c.visibility==='hidden'||c.display==='none') continue;
    const g=document.createRange(); g.selectNodeContents(e); const r=g.getBoundingClientRect(); if(r.width<3||r.height<3||r.right<0) continue;
    for(let a=e;a&&a!==document.body;a=a.parentElement){
      const s=getComputedStyle(a), b=a.getBoundingClientRect();
      if(s.overflowX!=='visible'||s.position==='fixed'||s.clip!=='auto') break;
      if(s.display==='inline'||(s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.borderLeftWidth==='0px')) continue;
      const over=Math.round(Math.max(r.right-b.right,b.left-r.left)); if(over>2) out.push(`words stick out of their box by ${over}px: "${name(e)}"`); break}}
  return out}"""


def middle_widths(root, pages):
    """d9e5bc6: fine on a phone and a computer, broken on a tablet. 98edd91, 7f0f4c2: boxes marked hidden that still showed."""
    from playwright.sync_api import sync_playwright

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    home = f"http://127.0.0.1:{srv.server_port}/"; fonts = Path(__file__).resolve().parent / "fonts"
    css = "".join(f"@font-face{{font-family:{n};src:url({home}__font/{n.lower()}.woff2);font-weight:100 900;font-stretch:62% 125%}}" for n in ("Archivo", "Inter"))

    def route(r):  # only our own files load, so nothing counts as a visit
        u = r.request.url
        if "/__font/" in u: r.fulfill(path=fonts / u.rsplit("/", 1)[1])
        elif u.startswith(home) and "/api/" not in u: r.continue_()
        elif "fonts.googleapis.com" in u: r.fulfill(body=css, content_type="text/css")
        else: r.abort()
    found = {}
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        for pg in pages:
            c = br.new_context(viewport={"width": WIDTHS[0], "height": 850}, reduced_motion="reduce", service_workers="block")
            c.route("**/*", route); p = c.new_page(); p.set_default_timeout(10000)
            p.on("pageerror", lambda e, pg=pg: found.setdefault((pg, "script error: " + str(e).split("\n")[0][:140]), []).append("768"))  # check.py runs a fake clock, which swallows errors in the first moments
            p.goto(home + pg, wait_until="load"); p.evaluate("document.fonts.ready.then(()=>1)")
            for w in WIDTHS:
                p.set_viewport_size({"width": w, "height": 850}); p.wait_for_timeout(50)
                for b in p.evaluate(LOOK): found.setdefault((pg, b), []).append(str(w))
            c.close()
        br.close()
    srv.shutdown()
    return [f"{pg}: {b} (at {', '.join(w)} wide)" for (pg, b), w in found.items()]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--base", default="origin/main"); ap.add_argument("--root", default=Path(__file__).resolve().parent.parent)
    ap.add_argument("--static", action="store_true"); ap.add_argument("--all", action="store_true"); a = ap.parse_args()
    root = Path(a.root)
    git = lambda *x: subprocess.run(["git", "-C", str(root), *x], capture_output=True, check=True).stdout.decode("utf8", "ignore")
    base = git("merge-base", "HEAD", a.base).strip()
    before = git("ls-tree", "-r", "--name-only", base).split("\n")
    files = [f for f in git("ls-files", "-co", "--exclude-standard").split("\n") if f and (root / f).is_file()]
    diff = [l.split("\t") for l in git("diff", "--name-status", "--no-renames", base).split("\n") if l]
    new = git("ls-files", "-o", "--exclude-standard").split("\n")
    changed = {x[1] for x in diff if x[0] != "D"} | {f for f in new if f}
    red = (root / "_redirects").read_text(); rr = rules(red)
    bad = dead_redirects(red) + stray_folders(set(files) - set(before), before, rr) + gone_pages([x[1] for x in diff if x[0] == "D"], files, rr)
    todo = files if a.all else sorted(changed)
    for f in todo:
        if f.endswith(BINARY): continue
        t = (root / f).read_text("utf8", "ignore")
        bad += [f"{f}: {b}" for b in contact_list(words_only(t, f)) + (unbalanced(t) if f.endswith(".html") else [])]
    for l in git("rev-list", "--objects", f"{base}..HEAD").split("\n"):  # something taken out again before the push still goes public
        sha, _, f = l.partition(" ")
        if "." in f and not f.endswith(BINARY): bad += [f"{f}: {b}" for b in contact_list(words_only(git("cat-file", "-p", sha), f))]
    for b in dict.fromkeys(bad): print(f"BROKEN   {b}", flush=True)  # said first, in case a page hangs below
    pages = [f for f in todo if f.endswith(".html") and not f.startswith(("_template/", "tests/"))]; seen = []
    if pages and not a.static:
        if not a.all and len(pages) > MAX_PAGES: print(f"Opened {MAX_PAGES} of {len(pages)} changed pages at tablet sizes. For the rest: python3 tools/guard.py --all")
        try: seen = middle_widths(root, pages if a.all else pages[:MAX_PAGES])
        except ImportError: print("Can't open pages here (pip install playwright). Text checks only.")
    for b in seen: print(f"BROKEN   {b}")
    if not bad + seen: print("ok       nothing broken")
    return int(bool(bad + seen))


if __name__ == "__main__":
    sys.exit(main())
