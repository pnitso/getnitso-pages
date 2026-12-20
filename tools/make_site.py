#!/usr/bin/env python3
"""Build a Nitso site page from a trade template and a JSON file of real facts.

Usage: python3 tools/make_site.py <template> <data.json> <out.html>
The JSON keys are listed in README.md ("Nitso sites"). Only use facts from the tools.
"""
import json, sys, html
tpl, data_path, out = sys.argv[1:4]
D = json.load(open(data_path))
need = ["name", "initials", "phone", "tel", "city", "slug", "color"]
miss = [k for k in need if not D.get(k)]
if miss: sys.exit("missing: " + ", ".join(miss))
if tpl.endswith("trade-site.html"):
    import os
    T = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "trades.json")))
    tr = (D.get("trade") or "").lower()
    if tr not in T: sys.exit("unknown trade %r; use one of: %s" % (tr, ", ".join(T)))
    D["profile"] = T[tr]
    D["trade_label"] = T[tr]["label"]
    if not D.get("hero_head") and T[tr].get("headlines"):
        hi = 0
        for ch in D["name"]: hi = (hi * 31 + ord(ch)) % 997
        HL = T[tr]["headlines"]; D["hero_head"] = HL[hi % len(HL)]
    if D.get("hero_head"): D["hero_head"] = D["hero_head"].replace("{city}", D["city"])
s = open(tpl).read()
title = (D["h1"].split("|")[0].strip().rstrip(".") + " | " + D["name"]) if D.get("h1") else f"{D['name']} | {D.get('trade_label','Plumber')} in {D['city']}"
desc = (f"{D['name']}: {D['profile']['head'].lower()} in {D['city']}. {D['profile']['intro']} Call {D['phone']}." if D.get("profile") else None) or D.get("headline") or f"{D['name']}, {D.get('trade_label','plumber').lower()} in {D['city']}. Call {D['phone']}."
blob = json.dumps(D, ensure_ascii=False).replace("</", "<\\/")
s = s.replace("{{TITLE}}", html.escape(title)).replace("{{DESCRIPTION}}", html.escape(desc)).replace("{{SITE_JSON}}", blob)
ld = {"@context": "https://schema.org", "@type": (D.get("profile") or {}).get("schema") or ("Plumber" if "plumber" in tpl else "Electrician" if "electrician" in tpl else "LocalBusiness"), "name": D["name"], "telephone": D.get("tel"),
      "areaServed": D["city"], "url": f"https://getnitso.com/{D['slug']}/site/"}
if D.get("address"): ld["address"] = D["address"]
if D.get("maps"): ld["hasMap"] = D["maps"]
if "application/ld+json" not in s:
    s = s.replace("</head>", '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False).replace("</", "<\\/") + "</script>\n</head>", 1)
H1 = D.get("h1") or D.get("hero_head")
if H1 and "|" in H1:
    import re
    a, b = [x.strip() for x in H1.split("|", 1)]
    s = s.replace('<span data-k="headA"></span>', '<span data-k="headA">' + html.escape(a) + '</span>', 1)
    s, k = re.subn(r'(<span data-k="headB"[^>]*>)(</span>)', lambda mm: mm.group(1) + html.escape(b) + mm.group(2), s, count=1)
    assert k == 1, "headB span not found"
assert "{{" not in s, "placeholder left"
open(out, "w").write(s)
print("wrote", out)
