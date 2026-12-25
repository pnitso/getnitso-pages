# getnitso.com

Peter Nitso sells to small trade shops. He sends short voice messages and wants the finished thing, not questions. A push to `main` is live in about a minute.

**Truth**
- Plans, prices, promises: the ops manual, https://claude.ai/artifact/ERgxxK3P84ZqMCsyEzNU4E, wins over everything here and any skill. Read it before changing one, update it after.
- README.md: "THE STANDARD" for new shop sites; "DOMAINS + TEXTING REGISTRATION" before touching domains, redirects or robots.txt.

**Start**
- `git pull --rebase`, then `git log -5 -- <file>`. Other chats push here daily, so old notes go stale in hours.
- Change only what he asked for, above all his hero graphics and Nitsos. List anything else you notice and leave it alone.
- He describes something he sees? Open that page at phone size, from local files: opening a shop's live preview marks the shop as having visited.
- Vague ask: pick two to four concrete changes, say them in a line, do them.

**Check**
- Small edit: `python3 tools/check.py` once, look at the picture, push. Nothing more. Undo any change he didn't ask for.
- `functions/`: new behavior gets a test in `tests/`. Run `node --test tests/*.test.mjs` once at the end.
- Texts, calls, emails, payments, database, redirects reach real people: check as much as you need.

**New or redesigned pages**
Look at it on phone and computer and fix the worst thing. Then get one review from the `picky-owner` agent (or a fresh subagent with `.claude/agents/picky-owner.md`), given his exact words. Fix what holds up; skip notes that go against his ask. Show him one picture and one line on what's weak. It goes live after his yes. If he turns down two versions, stop and ask for an example he likes.

**Replies**
Short, plain, blunt, one question at most: what changed, what's open. No list of steps.
