#!/usr/bin/env python3
"""Claude Code runs this before every shell command (.claude/settings.json). It only acts on a git push:
broken pages or failing tests stop the push, because a push here is live a minute later."""
import json, re, subprocess, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
try:
    cmd = json.load(sys.stdin).get("tool_input", {}).get("command", "")
except ValueError:
    sys.exit(0)
if not re.search(r"\bgit\b[^|;&]*\bpush\b", cmd) or "getnitso-pages" not in cmd + str(root):
    sys.exit(0)
def run(*a, limit=60):
    try: return subprocess.run(a, cwd=root, capture_output=True, text=True, timeout=limit)
    except subprocess.TimeoutExpired as e:  # a page that never settles must not slip through when time runs out
        return subprocess.CompletedProcess(a, 1, (e.stdout or b"").decode(), f"{Path(a[1]).name} didn't finish in {limit} seconds")
problems = []
for tool in (["tools/check.py", "--quick"], ["tools/guard.py"]):
    r = run(sys.executable, *tool)
    if r.returncode:  # broken page, or the check itself fell over: either way nobody has seen the page work
        problems.append(r.stdout + r.stderr[-1500:])
changed = run("git", "diff", "--name-only", "origin/main").stdout + run("git", "ls-files", "-o", "--exclude-standard").stdout
if re.search(r"^(functions|tests)/", changed, re.M):
    t = run("node", "--test", "--test-reporter=dot", *map(str, sorted(root.glob("tests/*.test.mjs"))))
    if t.returncode:
        problems.append("Tests fail:\n" + t.stdout[-1500:])
if problems:
    print("Push stopped. Fix this first:\n" + "\n".join(problems), file=sys.stderr)
    sys.exit(2)
