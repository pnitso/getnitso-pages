#!/usr/bin/env python3
"""Real breakages from this repo's history. Red = the broken commit, green = its fix. Shows what check.py says and what guard.py says.

  python3 evals/scripts.py            all of them, 2 to 8 minutes
  python3 evals/scripts.py redirects  just the ones with this in the name
"""
import json, re, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OLD_TOOLS = "58137c7"  # check.py and before-push.py as they were when guard.py was written
CASES = [  # what broke, broken commit, compare against, fixed commit, compare against, page, words guard.py must say (None = known miss)
    ("dead redirects", "c2abcbd^", "c2abcbd^^", "c2abcbd", "c2abcbd^", "", "won't work"),
    ("missing </div>", "a5a2ab4^", "a5a2ab4^^", "a5a2ab4", "a5a2ab4^", "bundle-preview", "doesn't match"),
    ("hidden box shows, welcome page", "98edd91^", "", "98edd91", "98edd91^", "replies/welcome", "marked hidden"),
    ("hidden box shows, dashboard", "7f0f4c2^", "", "7f0f4c2", "7f0f4c2^", "dashboard-preview/vets-electric", "marked hidden"),
    ("words out of the box on a tablet", "d9e5bc6^", "", "d9e5bc6", "d9e5bc6^", "home-preview", "stick out"),
    ("words over the picture on a tablet", "43d92b4^", "", "43d92b4", "43d92b4^", "home-v3", None),
    ("shop contact list", "ea15d96", "ea15d96^", "ea01689", "ea01689^", "", "phone numbers and emails"),
    ("contact list added then deleted", "ea01689", "ea15d96^", "ea01689", "ea01689^", "", "phone numbers and emails"),
    ("upload folder, first time", "fb2eb7b", "fb2eb7b^", "4c18e82", "fb2eb7b", "", "new folder"),
    ("upload folder, second time", "10e6e55", "10e6e55^", "af1320e", "10e6e55", "", "new folder"),
    ("deleted page with no rule", "9144358", "9144358^", "c864cf3", "9144358^", "", "was removed"),
]


def sh(*a, cwd=ROOT, **k):
    return subprocess.run(a, cwd=cwd, capture_output=True, text=True, **k)


def main():
    tmp = Path(tempfile.mkdtemp()); site = tmp / "getnitso-pages"; bad = 0
    print(f"{'what broke':36}{'old tools':>11}{'guard red':>11}{'guard green':>13}")
    try:
        sh("git", "clone", "-q", "--shared", "--no-checkout", str(ROOT), str(site)); (tmp / "tools").mkdir()

        def at(commit, base, page):
            sh("git", "checkout", "-qf", "--detach", commit, cwd=site); sh("git", "clean", "-fdq", cwd=site)
            if not base: base = sh("git", "log", "-1", "--format=%H", commit, "--", page, cwd=site).stdout.strip() + "^"  # last change to that page
            sh("git", "update-ref", "refs/remotes/origin/main", sh("git", "rev-parse", base, cwd=site).stdout.strip(), cwd=site)

        guard = lambda: sh(sys.executable, str(ROOT / "tools/guard.py"), "--root", str(site)).stdout
        for what, red, rb, green, gb, page, say in CASES:
            if sys.argv[1:] and sys.argv[1] not in what: continue
            at(red, rb, page); r = guard()
            for f in ("tools/check.py", "tools/before-push.py"):  # today's push check, dropped onto the old commit
                (site / f).parent.mkdir(exist_ok=True); (site / f).write_text(sh("git", "show", f"{OLD_TOOLS}:{f}").stdout)
            shutil.copytree(ROOT / "tools/fonts", site / "tools/fonts", dirs_exist_ok=True)
            old = subprocess.run([sys.executable, "tools/before-push.py"], cwd=site, input=json.dumps({"tool_input": {"command": "git push"}}), capture_output=True, text=True)
            at(green, gb, page); g = guard()
            caught = bool(say) and say in r; clean = (say or "BROKEN") not in g  # other alarms are true: a commit can fix one thing while another is still broken
            bad += (say is not None and not caught) or not clean
            print(f"{what:36}{'see below' if old.returncode else 'missed':>11}{'caught' if caught else 'missed' if say else 'known miss':>11}{'clean' if clean else 'FALSE ALARM':>13}")
            if old.returncode: print("      old tools stopped it for: " + re.sub(r"\s+", " ", old.stderr)[:220])
            if not clean: print("      " + g.strip()[:300])
        n = sh(sys.executable, str(ROOT / "tools/guard.py"), "--all"); bad += n.returncode
        print("every page in the repo today: " + ("no alarms" if not n.returncode else n.stdout))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return int(bool(bad))


if __name__ == "__main__":
    sys.exit(main())
