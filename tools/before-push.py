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
run = lambda *a: subprocess.run(a, cwd=root, capture_output=True, text=True)
problems = []
r = run(sys.executable, "tools/check.py", "--quick")
if r.returncode == 1 and "BROKEN" in r.stdout:
    problems.append(r.stdout)
changed = run("git", "diff", "--name-only", "origin/main").stdout + run("git", "ls-files", "-o", "--exclude-standard").stdout
if re.search(r"^(functions|tests)/", changed, re.M):
    t = run("node", "--test", "--test-reporter=dot", *map(str, sorted(root.glob("tests/*.test.mjs"))))
    if t.returncode:
        problems.append("Tests fail:\n" + t.stdout[-1500:])
if problems:
    print("Push stopped. Fix this first:\n" + "\n".join(problems), file=sys.stderr)
    sys.exit(2)
