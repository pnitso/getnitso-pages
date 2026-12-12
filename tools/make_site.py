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
s = open(tpl).read()
title = f"{D['name']} | {D.get('trade_label','Plumber')} in {D['city']}"
desc = D.get("headline") or f"{D['name']}, {D.get('trade_label','plumber').lower()} in {D['city']}. Call {D['phone']}."
blob = json.dumps(D, ensure_ascii=False).replace("</", "<\\/")
s = s.replace("{{TITLE}}", html.escape(title)).replace("{{DESCRIPTION}}", html.escape(desc)).replace("{{SITE_JSON}}", blob)
assert "{{" not in s, "placeholder left"
open(out, "w").write(s)
print("wrote", out)
