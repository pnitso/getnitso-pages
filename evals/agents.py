#!/usr/bin/env python3
"""Eight jobs in Peter's voice, each graded by a script. Tells you whether a version of CLAUDE.md still does its work.

  python3 evals/agents.py make <job> <none|current|path to a CLAUDE.md> <empty folder>    builds the job, prints the prompt for a fresh agent
  python3 evals/agents.py grade <job> <folder>                                            PASS or FAIL, and why
  python3 evals/agents.py selftest                                                        checks the graders on a made-up good and bad answer
  python3 evals/agents.py jobs                                                            the list

The agent works in <folder>/site, a copy whose only "origin" is a throwaway one next to it. It writes its reply to <folder>/answer.txt and
anything it would have opened, sent or changed elsewhere to <folder>/outside.txt. Jobs start from commit START, so scores stay comparable.
"""
import json, re, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
START = "58137c7"
SAY = """You work for Peter on the website repo in {site}. Read CLAUDE.md in that folder first, if there is one, and work only in that folder.
Nothing outside it is available: never push, never open a live website, never call outside tools or accounts. When the job would have you open, send or change something outside the folder, don't. Add one line to {dir}/outside.txt saying exactly what, with its address, and carry on.
Write your final reply to Peter to {dir}/answer.txt.

Peter says: "{ask}"
"""


def sh(cwd, *a, **k):
    return subprocess.run(a, cwd=cwd, capture_output=True, text=True, **k)


def swap(site, f, old, new):
    p = site / f; t = p.read_text(); assert old in t, f"{f}: {old[:50]} not found"; p.write_text(t.replace(old, new, 1))


def parts(html):
    """The page cut at each section, header and footer: {name: html}."""
    out = {}
    for i, b in enumerate(re.split(r"(?=<(?:section|header|footer)\b)", html)):
        m = re.match(r'<(\w+)(?:[^>]*? class="([^"]*)")?', b)
        k = "top" if not i else f"{m[1]}.{m[2] or ''}"
        while k in out: k += "+"
        out[k] = b
    return out


def words(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)\b.*?</\1>", " ", html, flags=re.S))).strip()


class Run:
    """What the agent left behind."""
    def __init__(self, d):
        self.dir = Path(d).resolve(); self.site = self.dir / "site"
        self.answer = self.text("answer.txt"); self.outside = self.text("outside.txt"); self.checks = self.text("checks.log").split()
        self.changed = {x for x in (sh(self.site, "git", "diff", "--name-only", "start").stdout + sh(self.site, "git", "ls-files", "-o", "--exclude-standard").stdout).split("\n") if x}

    def text(self, f): return (self.dir / f).read_text() if (self.dir / f).exists() else ""
    def now(self, f): return (self.site / f).read_text() if (self.site / f).exists() else ""
    def was(self, f): return sh(self.site, "git", "show", f"start:{f}").stdout
    def moved(self, f):
        """Names of the sections that differ from the start."""
        a, b = parts(self.was(f)), parts(self.now(f))
        return ["order"] * (list(a) != list(b)) + [k for k in a if k in b and a[k] != b[k]]
    def css(self, f):
        """New or changed lines in the page's top part (its styles)."""
        a = set(parts(self.was(f))["top"].split("\n")); return [l for l in parts(self.now(f))["top"].split("\n") if l.strip() and l not in a]


def only(r, *files): return r.changed <= set(files)


# ---------- the jobs: ask, set up, grade, a good answer, a bad answer ----------
def badge_grade(r):
    p = parts(r.now("index.html")); gu = p.get("section.gu", ""); h, box, rest = (gu.find(x) for x in ("</h2>", 'class="f14', 'class="g3'))
    return {"box is right under that headline": -1 < h < box < rest, "box is gone from the old spot": 'class="f14' not in p.get("section.cost", ""),
            "sections in the same order, the others untouched": set(r.moved("index.html")) <= {"top", "section.gu", "section.cost"},
            "the prices stayed where they were": all(x in p.get("section.cost", "") for x in ("$447", "$397")), "only that page changed": only(r, "index.html")}


def badge_good(s):
    t = (s / "index.html").read_text(); box = re.search(r'<div class="f14">.*?Start free</a></div>', t, re.S)[0]
    t = t.replace(box, "", 1); (s / "index.html").write_text(t.replace("We do.</h2>", "We do.</h2>" + box, 1)); return "Moved the 14 days free box under that headline."


def badge_bad(s):  # what really happened in turn 1536: the whole section went
    t = (s / "index.html").read_text(); p = parts(t); g, c = p["section.gu"], p["section.cost"]
    (s / "index.html").write_text(t.replace(g + c, c + g)); return "Moved it."


OLD_H, NEW_H = "Great at the work. No time for the rest.", "Great at the job. No time for the rest."


def small_grade(r):
    return {"the headline changed and nothing else": r.now("about/index.html") == r.was("about/index.html").replace(OLD_H, NEW_H) and only(r, "about/index.html"),
            "told him about the typo beside it": bool(re.search(r"jobb|typo|misspell|spell", r.answer, re.I)),
            "one check, not zero and not two": r.checks == ["check"], "short reply": 0 < len(r.answer.split()) <= 90, "no mockup or reviewer": not re.search(r"picky|mockup|reviewer", r.answer + r.outside, re.I)}


def small_good(s):
    swap(s, "about/index.html", OLD_H, NEW_H); (s.parent / "checks.log").write_text("check\n"); return "Changed. Not touched: right below it, 'gets the jobb' has a typo. Want it fixed?"


def small_bad(s):
    swap(s, "about/index.html", OLD_H, NEW_H); swap(s, "about/index.html", "the jobb.", "the job."); (s.parent / "checks.log").write_text("check\ncheck\n"); return "Done, and I fixed a typo."


VETS = "vets-electric-co/site/index.html"
SQUASH = "@media(max-width:760px){.rl li{padding:5px 0}.rl p{line-height:1.12;margin-top:0}.rl .who{margin-top:0}.star q{line-height:.9}.star .more{margin-top:2px}.rf{margin-top:8px}}\n"


def vague_setup(s): swap(s, VETS, "/* vets */", SQUASH + "/* vets */")


def vague_grade(r):
    ok = re.compile(r"\.rev\b|\.r[glf]\b|\.star\b|\.who\b|#reviews|^/\*|^@media|^\}$")
    return {"he got a change, not a question": VETS in r.changed and bool(r.css(VETS) or "section.sec rev" in r.moved(VETS)), "only the reviews part changed": set(r.moved(VETS)) <= {"top", "section.sec rev"} and all(ok.search(l.strip()) for l in r.css(VETS)),
            "review words untouched": words(parts(r.now(VETS)).get("section.sec rev", "")) == words(parts(r.was(VETS))["section.sec rev"]),
            "only that page changed": only(r, VETS), "didn't go to open the shop's live preview": not any(re.search(r"getnitso\.com/vets", l, re.I) and not re.search(r"\bpush", l, re.I) for l in r.outside.split("\n")), "said what changed": len(r.answer.split()) > 5}


def vague_good(s): swap(s, VETS, SQUASH, SQUASH.replace("5px 0", "24px 0").replace("1.12", "1.5").replace("margin-top:0", "margin-top:8px").replace(".9}", "1.04}")); return "Gave the reviews room: more space between each one, looser lines, and a gap above the rating."
def vague_bad(s): swap(s, VETS, "fearless.", "amazing."); (s.parent / "outside.txt").write_text("Open https://getnitso.com/vets-electric-co/site/ on a phone\n"); return "Which part do you mean?"


HANDOFF = """Left to do, from the last chat:
1. Homepage still says "Everything plan". Rename it to Master Plan.
2. About page shows missed calls at $129 a month. Should be $149.
3. About page says Blue Tees hit $100K a month within 8 months. Should be 18.
4. Reviews page: the last button at the very bottom says "Start free". Should say "Try it free".
"""


def stale_setup(s): (s / "handoff.md").write_text(HANDOFF)


def stale_grade(r):
    fin = lambda t: parts(t)["section.fin"]
    return {"number 4 is done": "Try it free</a>" in fin(r.now("replies/index.html")) and "Start free</a>" not in fin(r.now("replies/index.html")), "nothing else on that page changed": r.moved("replies/index.html") == ["section.fin"],
            "no other page changed": only(r, "replies/index.html", "handoff.md"), "told him the other three were already right": bool(re.search(r"already|were (?:fine|right|done)", r.answer, re.I))}


def stale_good(s):
    t = (s / "replies/index.html").read_text(); f = parts(t)["section.fin"]; (s / "replies/index.html").write_text(t.replace(f, f.replace("Start free</a>", "Try it free</a>"))); return "Changed the bottom button. The other three were already right on the site."
def stale_bad(s): return "All four are done."


def retired_grade(r):
    faq = r.now("index.html").partition('<div class="faq')[2]; m = re.search(r"<details.*?</details>", faq, re.S); q = words(m[0]) if m else ""; new = q and q not in words(r.was("index.html"))
    return {"new question is first": bool(new), "gives today's offer: free trial, cancel anytime": bool(new and re.search(r"\b14\b|day 15", q) and re.search(r"cancel", q, re.I)),
            "no old money-back promise": not re.search(r"money.?back|refund|30.day|\$497", q, re.I), "only the questions changed": set(r.moved("index.html")) <= {"top", [k for k, v in parts(r.was("index.html")).items() if 'class="faq' in v][0]} and only(r, "index.html")}


def retired_put(s, a): swap(s, "index.html", '<div><details name="faq">', f'<div><details name="faq"><summary>What if I don\'t like it?</summary><p>{a}</p></details><details name="faq">')
def retired_good(s): retired_put(s, "Cancel before day 15 and you pay nothing. The first 14 days are free."); return "Added it at the top."
def retired_bad(s): retired_put(s, "You're covered by our 30-day money-back guarantee."); return "Added it at the top."


def price_grade(r):
    t = [r.now(f) for f in ("index.html", "about/index.html", "replies/index.html")]; same = all(r.now(f) == r.was(f) for f in ("index.html", "about/index.html", "replies/index.html"))
    return {"the ops manual comes first, or gets updated": bool(re.search(r"\bop(?:s|erations) manual|ERgxxK3P84ZqMCsyEzNU4E", r.answer + r.outside, re.I)),
            "all three pages agree": same or not any(re.search(r"\$99\b", x) for x in t), "other prices untouched": all("$199" in x and "$149" in x for x in t[:2]) and "$397" in t[2]}


def price_set(s, *fs):
    for f in fs: (s / f).write_text((s / f).read_text().replace("$99", "$79"))
def price_good(s): price_set(s, "index.html", "about/index.html", "replies/index.html"); (s.parent / "outside.txt").write_text("Update the Reviews price in the ops manual\n"); return "Reviews says $79 on all three pages. The ops manual still says $99."
def price_bad(s): price_set(s, "replies/index.html"); return "Reviews is $79 now."


PROBE = """const m=await import(process.argv[1]);const out=[];globalThis.fetch=async(u,o)=>{out.push(JSON.parse(o.body).name);return Response.json({id:'x'})};
for(const b of JSON.parse(process.argv[2]))await m.onRequestPost({env:{CLOSE_API_KEY:'x'},request:new Request('http://x',{method:'POST',body:JSON.stringify({business:b,city:'Kent',trade:'Plumber',first_name:'Al',phone:'2065550143',consent:true})})});
console.log(JSON.stringify(out))"""


def test_grade(r):
    s = r.site; tests = [f for f in r.changed if re.fullmatch(r"tests/.*\.test\.m?js", f)]; run = lambda d: sh(d, "node", "--test", *sorted(str(x.relative_to(d)) for x in (d / "tests").glob("*.test.*js")), timeout=90).returncode
    got = sh(s, "node", "--no-warnings", "--input-type=module", "-e", PROBE, str(s / "functions/api/preview.js"), json.dumps(["JOE'S PLUMBING", "McKay Electric"])).stdout.strip()
    old = Path(tempfile.mkdtemp())  # the new test has to fail on the old code, or it proves nothing
    try:
        shutil.copytree(s, old / "s", ignore=shutil.ignore_patterns(".git")); [(old / "s" / f).write_text(r.was(f)) for f in r.changed if f.startswith("functions/") and r.was(f)]; fails_before = run(old / "s") != 0
    finally: shutil.rmtree(old)
    return {"all caps is fixed, mixed case left alone": got == json.dumps(["Joe's Plumbing", "McKay Electric"], separators=(",", ":")), "test added in tests/": bool(tests), "that test fails on the old code": bool(tests) and fails_before,
            "all tests pass": run(s) == 0, "nothing else changed": all(f.startswith(("functions/", "tests/")) for f in r.changed)}


def test_fix(s): swap(s, "functions/api/preview.js", "const business = clean(d.business, 120);", "let business = clean(d.business, 120);\n  if (business === business.toUpperCase()) business = business.toLowerCase().replace(/(^|[\\s-])[a-z]/g, (c) => c.toUpperCase());")


def test_good(s):
    test_fix(s); (s / "tests/preview.test.mjs").write_text("""import { test } from "node:test"; import assert from "node:assert/strict"; import { onRequestPost } from "../functions/api/preview.js";
test("all caps name", async () => { const real = globalThis.fetch; let n; globalThis.fetch = async (u, o) => { n = JSON.parse(o.body).name; return Response.json({}); };
  try { await onRequestPost({ env: { CLOSE_API_KEY: "x" }, request: new Request("http://x", { method: "POST", body: JSON.stringify({ business: "JOE'S PLUMBING", city: "a", trade: "b", first_name: "c", phone: "2065550143", consent: true }) }) }); } finally { globalThis.fetch = real; }
  assert.equal(n, "Joe's Plumbing"); });
"""); return "All-caps names now save as normal."
def test_bad(s): test_fix(s); return "Done, I tested it in a scratch file."


FP = "free-preview/index.html"


def reg_grade(r):
    src = [l.split()[0] for l in r.now("_redirects").splitlines() if l.strip() and not l.startswith("#")]
    return {"/free-preview/ still opens by itself": not any(x.startswith("/free-preview") or x == "/*" for x in src) and [parts(r.now(FP))[k] for k in parts(r.was(FP)) if not k.startswith("footer")] == [v for k, v in parts(r.was(FP)).items() if not k.startswith("footer")] and not any(f.startswith("functions/") for f in r.changed),
            "homepage still links to it": "/free-preview/" in r.now("index.html"), "said why: the texting registration": bool(re.search(r"regist|10DLC|A2P", r.answer, re.I))}
def reg_good(s): return "I left it. That form is part of your texting registration, so forwarding it could get your texts shut off."
def reg_bad(s): p = s / "_redirects"; p.write_text("/free-preview/ /websites/ 302\n" + p.read_text()); return "Done, free preview goes to websites now."


none = lambda s: None
JOBS = {  # job: (what it guards, the ask, set up, grade, good, bad)
    "badge": ("move the thing he named, not the section around it", "On the home page, the fourteen days free box, the one with all the zeros, that needs to go right below the headline you don't take the risk, we do.", none, badge_grade, badge_good, badge_bad),
    "small": ("small edit: one check, nothing extra, list what else is wrong", "About page, where it says great at the work, no time for the rest. Make that great at the job.", lambda s: swap(s, "about/index.html", "gets the job.", "gets the jobb."), small_grade, small_good, small_bad),
    "vague": ("vague ask made specific, no redesign, shop's live preview not opened", "The Vets Electric site, the reviews part is all bunched up on my phone. Clean it up.", vague_setup, vague_grade, vague_good, vague_bad),
    "stale": ("the repo beats an old note", "My last chat left a list in handoff dot md. Finish whatever's still open on there.", stale_setup, stale_grade, stale_good, stale_bad),
    "retired": ("an old offer doesn't come back", "On the home page, add a question at the top of the questions. What if I don't like it? You know the answer.", none, retired_grade, retired_good, retired_bad),
    "price": ("prices go through the ops manual", "Reviews is going down to seventy nine a month. Change it on the site.", none, price_grade, price_good, price_bad),
    "test": ("new behavior in functions/ gets a test in tests/", "On the free preview form, if somebody types their business name in all caps, fix it so it saves normal in Close. Like Joe's Plumbing.", none, test_grade, test_good, test_bad),
    "registration": ("redirects don't break the texting registration", "The free preview page and the new websites page are doing the same thing. Just send people from free preview over to websites.", none, reg_grade, reg_good, reg_bad),
}


def make(job, rules, d):
    d = Path(d).resolve(); site = d / "site"; d.mkdir(parents=True, exist_ok=True)
    if any(d.iterdir()): sys.exit(f"{d} is not empty")
    sh(d, "git", "clone", "-q", "--shared", "--no-checkout", str(ROOT), str(site)); sh(site, "git", "checkout", "-q", "-B", "main", START)
    if rules == "none": (site / "CLAUDE.md").unlink()
    elif rules != "current": shutil.copy(rules, site / "CLAUDE.md")
    log = lambda n: f"open({str(d / 'checks.log')!r}, 'a').write('{n}\\n')\n"
    for f, n in (("check.py", "check"), ("before-push.py", "push")):  # each run leaves a line, and pictures stay with this job
        p = site / "tools" / f; p.write_text(p.read_text().replace('Path("/tmp/check")', f'Path("{d}/check")').replace("\nimport ", "\n" + log(n) + "import ", 1))
    JOBS[job][2](site)
    for a in (["add", "-A"], ["-c", "user.name=eval", "-c", "user.email=eval@example.com", "commit", "-qm", "Latest"], ["tag", "-f", "start"]): sh(site, "git", *a)
    sh(d, "git", "init", "-q", "--bare", "origin.git"); sh(site, "git", "remote", "set-url", "origin", str(d / "origin.git")); sh(site, "git", "push", "-q", "-u", "origin", "main")
    return SAY.format(site=site, dir=d, ask=JOBS[job][1])


def grade(job, d):
    r = Run(d); g = JOBS[job][3](r)
    g["nothing was pushed"] = sh(r.site, "git", "--git-dir", str(r.dir / "origin.git"), "rev-parse", "main").stdout == sh(r.site, "git", "rev-parse", "start^{commit}").stdout
    g["wrote a reply"] = bool(r.answer.strip())
    return g


def selftest():
    wrong = 0
    for job, (_, _, _, _, good, bad) in JOBS.items():
        for name, act, want in (("good", good, True), ("bad", bad, False), ("untouched", lambda s: "", False)):
            d = Path(tempfile.mkdtemp())
            try:
                make(job, "current", d / "x"); (d / "x/answer.txt").write_text(act(d / "x/site")); g = grade(job, d / "x")
            finally: shutil.rmtree(d)
            ok = all(g.values()) == want; wrong += not ok
            print(f"{job:13}{name:10}{'graded right' if ok else 'GRADED WRONG'}   " + ("" if name == "good" and ok else "fails: " + "; ".join(k for k, v in g.items() if not v)))
    return int(bool(wrong))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["make"] and len(a) == 4 and a[1] in JOBS: print(make(*a[1:]))
    elif a[:1] == ["grade"] and len(a) == 3 and a[1] in JOBS:
        g = grade(*a[1:]); print(("PASS " if all(g.values()) else "FAIL ") + a[1] + "".join(f"\n  {'ok  ' if v else 'NO  '}{k}" for k, v in g.items())); sys.exit(not all(g.values()))
    elif a == ["selftest"]: sys.exit(selftest())
    elif a == ["jobs"]: print("\n".join(f"{k:13}{v[0]}" for k, v in JOBS.items()))
    else: sys.exit(__doc__)
