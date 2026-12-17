#!/usr/bin/env python3
"""Make the LIVE copy of a customer's Nitso site, ready for their own domain.

    python3 tools/go_live.py <slug> <domain>
    e.g. python3 tools/go_live.py burbridge-plumbing-and-sewer burbridgeplumbing.com

Writes live/<slug>/ with index.html, robots.txt and sitemap.xml, plus live/<slug>.zip.
What it changes compared with the preview at getnitso.com/<slug>/site/:
  - removes the noindex tag (the preview hides from Google on purpose; the live site must not)
  - adds a canonical link and points the business tag (schema) at https://<domain>/
  - robots.txt that ALLOWS Google, and a sitemap
  - removes the "opened their site" tracking ping (that is only for prospects)
  - removes the "Preview: this form goes live with the site" note
It refuses to finish if any noindex is left.
"""
import sys, os, re, json, zipfile

if len(sys.argv) != 3:
    sys.exit(__doc__)
slug, domain = sys.argv[1].strip("/"), sys.argv[2].lower().strip()
domain = re.sub(r"^https?://", "", domain).strip("/")
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = os.path.join(root, slug, "site", "index.html")
s = open(src, encoding="utf-8").read()
url = f"https://{domain}/"

s = re.sub(r'\s*<meta name="robots" content="[^"]*noindex[^"]*">', "", s)
if 'rel="canonical"' not in s:
    s = s.replace("</head>", f'<link rel="canonical" href="{url}">\n</head>', 1)
s = re.sub(r'"url": "https://getnitso\.com/[^"]*"', f'"url": "{url}"', s)
s = re.sub(r"if\(D\.lead&&[^{]*\{fetch\('/api/open'.*?\.catch\(function\(\)\{\}\)\}", "if(0){}", s, count=1, flags=re.S)
s = re.sub(r'<p class="lf-note">.*?</p>\n?', "", s, count=1, flags=re.S)

bad = [x for x in ("noindex", "nofollow", "/api/open") if x in s.lower()]
if bad:
    sys.exit("STOP: still found " + ", ".join(bad) + " in the live copy. Fix before going live.")

out = os.path.join(root, "live", slug)
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "index.html"), "w", encoding="utf-8").write(s)
open(os.path.join(out, "robots.txt"), "w").write(f"User-agent: *\nAllow: /\n\nSitemap: {url}sitemap.xml\n")
open(os.path.join(out, "sitemap.xml"), "w").write(
    f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>{url}</loc></url>\n</urlset>\n')
z = os.path.join(root, "live", slug + ".zip")
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as f:
    for n in ("index.html", "robots.txt", "sitemap.xml"):
        f.write(os.path.join(out, n), n)
print("LIVE copy ready:", out, "and", z)
print("Checks passed: no noindex, Google allowed, canonical =", url)
