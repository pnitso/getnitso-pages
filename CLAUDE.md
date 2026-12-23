# getnitso.com

Peter Nitso sells to small trade shops. He talks to you in short voice messages, usually from his phone or car, and he wants the finished thing, not questions. This repo is live: a push to `main` is on getnitso.com about a minute later.

## Where the truth is
- Plans, prices and promises: the ops manual, https://claude.ai/artifact/ERgxxK3P84ZqMCsyEzNU4E. Read it before changing what a plan costs, includes or promises, and update it when one changes. Repeating an offer the site already makes doesn't need it. It wins over this repo, the README and any skill.
- New shop sites: "THE STANDARD" in README.md.
- Domains, redirects, robots.txt: "DOMAINS + TEXTING REGISTRATION" in README.md, because a wrong redirect breaks his texting registration.

## Before you start
- `git pull --rebase` first, then `git log -5 -- <file>` on what you'll touch. Several of his chats push here on the same day, so your copy and your memory of a page go stale within hours.
- Change only what he asked for. If you notice something else, list it at the end and leave it alone. His hero graphics and Nitsos are the usual casualties, and he has been burned by both.
- When he describes something he's looking at ("it's all bunched up"), open that page yourself at phone size and find it. Ask for a screenshot only if you can't reach the screen he means.
- A vague ask ("make it pop", "clean it up") is yours to make specific: pick two to four concrete changes, say them in a line, and do them.

## How much to check
- Small edits (wording, a price he told you, a link, one color, size, spacing): run `python3 tools/check.py` once, look at the picture, push. No second look, no waiting for the deploy, no reviewer, no mockup first.
- Something people will see for the first time, or a redesign: the two rounds below.
- `functions/`: `node --test tests/*.test.mjs` once at the end (2 seconds). New behavior gets a test in `tests/`, not in your own workspace, or the next chat can't run it.
- Texts, calls, emails to shops, payments, the database, redirects: check as much as you need. These reach real people or can't be undone.
- Don't re-run something that passed.

`tools/check.py` lists which sections changed. If one is on the list that he didn't ask about and it looks different in the picture, put it back before you show him. In Claude Code, `tools/before-push.py` runs the broken-page check and the tests again on every push and stops a bad one, so don't run them by hand a second time.

## New or redesigned: two rounds, then Peter
1. Build it, look at it on a phone and a computer, and fix the worst thing.
2. Hand it to the `picky-owner` agent, with the page and what Peter asked for in his words. In a session without that agent, give a fresh general subagent the text of `.claude/agents/picky-owner.md`. Fix what holds up. Think for yourself: skip a note that goes against what Peter asked, and don't let it start a redesign.
3. Two rounds is the limit. Show Peter one version, as a picture in the chat, with one line on what's still weak. New designs wait for his yes before they go live.

Send pictures while a design is moving and a hidden link once, at the end. In the week of Dec 16, about 100 of 375 pushes were previews.

If he turns down two versions of the same thing, stop building. Ask for one site or picture he likes, or say plainly that the page may not be worth having.

## Writing to Peter
Short, plain and blunt, with one question at most. Say what changed and what's still open. Don't list your steps.
