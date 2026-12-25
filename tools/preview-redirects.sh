#!/bin/sh
# Run from the repo root after adding a prospect preview site. Sends getnitso.com/<shop>/ to /<shop>/site/ when the shop has no page of its own there.
# The rules with a * go last: Cloudflare stops at 100 rules after the first *, so any shop link below one goes dead (14 did, Dec 23 2026).
sed -i '/^# preview short links/,$d' _redirects
echo '# preview short links, then the * rules (both written by tools/preview-redirects.sh, so add other rules above this line)' >> _redirects
for f in */site/index.html; do d=${f%/site/index.html}; [ -f "$d/index.html" ] || printf '/%s /%s/site/ 302\n/%s/ /%s/site/ 302\n' "$d" "$d" "$d" "$d" >> _redirects; done
printf '/.claude/* /404 302\n/tools/* /404 302\n/tests/* /404 302\n/evals/* /404 302\n/_template/* /404 302\n' >> _redirects
