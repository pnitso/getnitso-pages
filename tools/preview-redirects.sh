#!/bin/sh
# Run from the repo root after adding a prospect preview site. Sends getnitso.com/<shop>/ to /<shop>/site/ when the shop has no page of its own there.
sed -i '/^# preview short links/,$d' _redirects
echo '# preview short links (written by tools/preview-redirects.sh, keep last)' >> _redirects
for f in */site/index.html; do d=${f%/site/index.html}; [ -f "$d/index.html" ] || printf '/%s /%s/site/ 302\n/%s/ /%s/site/ 302\n' "$d" "$d" "$d" "$d" >> _redirects; done
