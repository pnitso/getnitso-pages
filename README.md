# getnitso-pages

**Read first:** the Nitso AI operations manual (https://claude.ai/artifact/ERgxxK3P84ZqMCsyEzNU4E) is the source of truth for plans, prices, guarantees, delivery and sending rules. Check it before changing any price, plan or promise on this site, and update it when one changes.

One-page summaries sent to prospects with their free preview site, served at getnitso.com/<business-slug>.

- Each prospect gets a folder: `<business-slug>/index.html`, made from `_template/prospect.html`.
- Placeholders: {{BUSINESS}} (HTML-escaped), {{SHORT}}, {{FACTS_INLINE}}, {{PREVIEW_HOST}}, {{PREVIEW_URL}}, {{FACT_ROWS}} (<div><dt>Label</dt><dd>Value</dd></div> rows), {{SERVICES_LINE}}, {{BTN}} (button hex color), {{HERO_IMG}} (https://webdesign.so + hero photo_id), {{INITIALS}}, {{CATEGORY_CITY}}, {{HEADLINE}}.
- The site picture is a live mock of the preview's top section (their hero photo, name, headline, button color), since the preview can't be embedded.
- Only facts from the business's public Google listing. No prices on the page (price is for the call).
- Pages are noindex and robots.txt blocks crawlers, so they don't show up on Google.

## Free preview form
- getnitso.com/free-preview/ : the public form (for ads). getnitso.com/free-preview/thanks/ : the "being built" page.
- functions/api/preview.js : Cloudflare Pages Function. Creates a Close lead with status "Preview requested" (plus a contact with the mobile number and consent note). Needs the CLOSE_API_KEY secret set in Cloudflare (Pages > getnitso-pages > Settings > Variables and Secrets). The key is never stored in this repo.
- functions/api/scan.js + functions/_lib/scan.js : the free shop scan (top of the homepage; /scan-preview/ sends people there). Needs DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD secrets in Cloudflare; without them it says it's switched off. Answers are kept in D1 for a week. Spending stops at DAY_CAP ($5 a day).
- An hourly scheduled task builds the site and prospect page for each "Preview requested" lead, sets it to "Preview ready" and drafts the text in Slack #leads-hot.

## Nitso sites (our own trade templates)

**THE STANDARD (Peter, Dec 21 2026): every new site, any trade, is built to look like https://getnitso.com/vets-electric-co/site/ (file: `vets-electric-co/site/index.html`). This replaces the Burbridge rule of Dec 15 and the older templates below.** Existing preview sites stay as they are until Peter asks.

Copy the quality and the structure, not the paint. Each shop gets its own colors, photos and words.
1. **Look at every Google photo first** (all 8+, not just the first 3). Read trucks, signs and shirts: they hold the shop's real slogan, discount, license number and web address. This is where the best material is.
2. **Hero:** their truck, crew or best real job, sharp and full strength. No dark tint, no blur. Photo on one side with a clean angled cut, headline on a solid color beside it. On phones the photo goes on top. If there is no good real photo, use the trade's sample photo.
3. **Colors come from the shop** (truck wrap, logo, sign). One dark base, one button color, one accent. Pick one small shape from their branding and repeat it (Vets Electric: the red slash).
4. **Headline:** 3 to 6 words with the trade and the city, plus the one thing only this shop can say. The Google rating sits above it, linked.
5. **Quote form** overlaps the bottom of the hero: tap what you need, name, mobile number, one button. Sending it opens the two sample texts (owner alert, customer confirmation) right there.
6. **Services** use real job photos that match the service (never a generator over "Lighting"). Two sizes of tile, no boxes around them. Tapping one picks that job in the form.
7. **Reviews:** one big line that tells a story, then three short ones labeled by job. Whole sentences, copied exactly; use "..." where a sentence is cut.
8. **One bold section** for the thing that makes them different (Vets Electric: 15% off for veterans).
9. **Then** three steps, hours with open/closed right now, address, call button. Small footer. On phones, Call and Quote stay at the bottom once the top button scrolls away.
10. Archivo for headlines (narrow, heavy), Inter for text, nothing under 14px. No small all-caps labels, no pills, no fake numbers.
11. **Facts:** only what their Google listing, photos or reviews show. Anything read off an old photo (discounts, license) goes on the "check with the owner" list in Close.
12. Every preview keeps noindex and the open tracker script at the bottom, with that shop's own lead id and slug.

### Older templates (Dec 15 to 20, no longer used for new sites)

EVERY business gets a Nitso site (Peter, Dec 15 2026). Which template:
- plumbers -> `_template/plumber-site.html`
- electricians -> `_template/electrician-site.html`
- every other trade -> `_template/trade-site.html`, with `"trade"` in the JSON set to one of the keys in `tools/trades.json`
  (roofer, hvac, landscaper, house cleaning service, painter, handyman, auto repair shop, tree service). The trade's wording
  (headline, intro, steps, call-to-action, strip words, area line) comes from trades.json; service icons for that trade are listed
  there under "icons". If a new trade comes up, add an entry to trades.json first (same keys, plain honest wording, no claims).
HERO PHOTO IS REQUIRED (Peter): every Nitso site must open on a full photo behind the headline. Order: the business's own best photo; else the photo in the Hero slot of its webdesign.so site (list_site_photos slot 0, that's webdesign's sample for its trade); else trades.json "photo". Never ship a site with no hero photo; if none can be found, say so in #ops-alerts.
HEADLINE (trade-site.html): leave out `headline`; the template picks one of the trade's direct-response headlines in trades.json (the part after "|" is highlighted). Only set `hero_head` to override it.
The robots build the business's website here instead of sending the webdesign.so preview.

1. Make a JSON file with ONLY real facts from webdesign.so (get_lead / get_site):
   - `name`, `initials` (2 letters), `trade_label` ("Plumber"), `headline` (the site's headline from get_site),
   - `phone` like "(206) 317-8163", `tel` like "+12063178163", `city`, `street`, `address`, `maps` (the maps_url),
   - optional `review_list`: up to 6 REAL Google reviews copied exactly, as [{"name","stars","when","text"}] (never write or edit reviews; leave it out if none were fetched). The reviews box always shows the Google G, rating and a 'See all reviews on Google' button.
   - `rating` and `reviews` only if it has a Google rating (else leave them out), `color` (the polish button color),
   - `tz` "America/Los_Angeles", `hours` exactly as get_lead's listing.hours (leave out if none),
   - `services`: 1–3 cards `{title, text, icon}` (icons: plumbers drop, pipe, flame, wrench; electricians bolt, plug, panel, bulb, car; other trades: the "icons" list in tools/trades.json) based only on the trade and words in
     the business name (e.g. "Sewer" in the name -> a Sewer service card; "Water Heater" -> water heater card).
     Plain, general wording; no prices, years, licences or guarantees. A third "hours" card is added automatically.
   - `svc_head`: optional services heading (default "Plumbing, handled"; e.g. "Plumbing and sewer, handled" when the name says Sewer),
   - `tags`: 1–3 short words for the scrolling strip (e.g. ["Plumbing","Sewer"]), optional `faq`: [[question, answer]] from real facts only,
   - `slug` (same slug as the prospect page) and `lead` (the Close lead id, so opens are tracked).
2. `python3 tools/make_site.py _template/<trade>-site.html data.json <slug>/site/index.html`
   `photos`: up to 3 full image URLs: [0] is the hero, a full-bleed photo behind the whole top of the page (header included) under a navy tint, slowly zooming; [1] behind "How it works"; [2] behind the "Where we work" card. Optional `hero_photo` overrides [0] for the hero. Pick a sharp, real photo of the trade for [0] (a tech at work, pipes, a fixture); it carries the first impression. Use the business's own photos first (list_site_photos, kind other than "sample"), then fill with the samples for its own trade from list_site_photos (e.g. https://webdesign.so/example-assets/niche-plumbing/hero.webp, about.webp, band.webp). Never another trade's photos. Missing photos are simply skipped.
   Optional keys: `intro` (one sentence under the headline), `area` (e.g. "Serving Seattle and the Puget Sound" only if their listing says so). Up to 3 services; the hours card is added as a 4th. Services may come from the business's own listing description (get_lead listing.untrusted_description), reworded plainly, never copying claims like licensed or insured.
3. The site lives at `https://getnitso.com/<slug>/site/`. On the prospect page, set PREVIEW_URL to that link and
   PREVIEW_HOST to `getnitso.com/<slug>/site`.

Open tracking: when someone opens the site (real browser, not a link preview), `functions/api/open.js` moves the
Close lead from Potential/Contacted to "Opened Site (Warm)" and adds a note. Peter can add `?me=1` to the link once
on his own phone so his own visits are never counted.


## GOING LIVE (a customer paid) — never skip
Previews on getnitso.com are hidden from Google on purpose (noindex tag + robots.txt blocks everything). A live site must NOT be hidden.
1. `python3 tools/go_live.py <slug> <their-domain.com>`. It makes live/<slug>/ and live/<slug>.zip with: the noindex tag removed, a canonical link and business tag pointing at their domain, a robots.txt that allows Google, a sitemap, no prospect tracking ping, no "preview" note on the form. It stops with an error if any noindex is left.
2. Host that folder on THEIR domain (not under getnitso.com, whose robots.txt blocks Google).
3. After it's up, check the live page source: no "noindex", robots.txt says Allow. Then submit the sitemap in Google Search Console.
(live/ is not committed.)


## Homepage (since Dec 28 2026)
One scroll story with a leaking bucket (WebGL water, plain canvas fallback). index.html holds the page, the scan and all their styles; it no longer uses header.css or footer.css. The scan results are the same story with the shop's own leaks: a hole closes only when that leak is really fixed, and missed calls stay "maybe" until the owner enters numbers. Old version: the commit before "Homepage: the leaking bucket". The round video at the top is /peter-hello.mp4 (poster /peter-hello.jpg): it plays muted, a tap restarts it with sound, and its captions are the CUES list in the page's script. While a scan runs, the shop's own bucket fills and each finding pops a hole in it (`scan()` in the page). A pop-up asks "So, what do you think?" with Text and Call when someone is about to leave: at most once a week per visitor, never during a scan or while typing.

## New customer setup (onboarding)
One row per customer in D1 `setups`, started by Stripe checkout (`functions/api/stripe-hook.js`) and filled in by the setup form (`functions/api/onboarding.js`). Steps, dates and every message are in `functions/_lib/setup.js`.
- Customer side: `/setup/<token>`. Example with a made-up shop: `/setup/sample`. The setting `setup_live` = 1 shows its button after the setup form.
- Our side: our own Slack app makes a private channel per customer with a live checklist (`functions/_lib/slack.js`, buttons in `functions/api/slack.js`). Peter connects it once at `/api/slack?k=<slack_key>`; the key and token live in `textback_settings`, never write them here.
- Messages wait in Slack until Peter taps Send. Never make them send by themselves unless he says so. (The Monday update and review texts below are separate, and those he did turn on.) Never tell a customer to text the word "cancel": phone companies treat it as STOP.
- The 5-minute run (`runSetups`) makes missing channels, offers due messages and posts the 8 a.m. list.

**Their call line** (`functions/_lib/callline.js`). *Set it up* on the Slack checklist opens a window filled in from the setup form. Submitting it buys two numbers, about $3.15 a month: a Close number (job texts come from it) and a Retell number (missed calls go to it). It starts in test mode: `answer_cfg.test_to` sends every text to Peter's cell and none to the customer. *It works* turns it live and queues the forwarding code for him to send. The first real forwarded call ticks the forwarding step. Numbers are saved as they're bought (`setups.line`), so a retry never buys twice. Canceling does not release the numbers: do that by hand in Close and Retell, after they stop forwarding.

## Everything coming in, in Slack
`functions/_lib/feed.js`. One card per call, text, quote, review or email reply, for every client and our own line, in `#in-calls`, `#in-texts`, `#in-quotes`, `#in-reviews`, `#in-emails`. A card stays open until it's dealt with: the owner texts C, Peter texts or calls back, the review gets a reply, or someone taps Handled. Overdue ones go to `#needs-you` with Peter's name on them, once. Every morning at 8 that channel gets the open list, or "All clear", so silence means it broke.
- It reads what the other jobs saved (D1 `answer_calls`, `textback_log`, `desk_texts`, `inbox_replies`, `review_texts`) and keeps its own list in `feed`. It never texts a customer. New kinds of incoming things: add them to `collect()`.
- Runs at the end of the 5-minute job, and right after a call, text or quote (`soon()`).
- Google reviews are checked every 6 hours for clients with `review_mode` 2. Their `review_url` must be the long kind with `placeid=`. The ones there on the first look are ignored.
- The channels are made by our Slack app. Their ids are in `textback_settings` `feed_rooms`.

## What clients hear from us (win texts and the Monday update)
`functions/_lib/news.js`, run by the 5-minute job. Monday at 8 the shop's time: last week in real numbers, who still needs a call back, and a link to his dashboard whose preview is the "Your week" card (`brand/your-week.jpg`). A new 4 or 5-star Google review: one text, at most one a day, 9am to 8pm. A booked job gets its count in the reply to his Y, not a text of its own.
- `textback_settings` `news_mode` = off, test or live. No setting means test: everything goes to Peter's phone. Live since Dec 29 2026, Peter said turn it on.
- Lines with nothing in them are dropped. A week with nothing at all is never sent: it shows up in Slack as "Nothing to show them for last week".
- The owner texts QUIET to stop both and LOUD to get them back. Never tell him to text STOP: that would also stop his job texts.
- `news_sample` = 1 sends Peter two made-up ones on the next run.

## DOMAINS + TEXTING REGISTRATION (Peter, Dec 17 2026) — check before ANY domain/redirect change
- getnitso.com is the PRIMARY site for the Close texting (A2P 10DLC) registration. Registered brand: Nitso AI.
- These must always load on getnitso.com with NO redirect: / (homepage), /free-preview/ (opt-in form), /privacy/, /terms/.
- The homepage must keep a clear button to /free-preview/, and the form must keep linking to /privacy/ and /terms/ on getnitso.com.
- Never redirect getnitso.com to nitso.ai again (that broke the registration). www.getnitso.com redirects to getnitso.com (Cloudflare rule) — fine.
- Before changing any domain, redirect, Cloudflare rule, robots.txt or those four pages: check it doesn't break the texting registration.

## Who ran a scan
`functions/_lib/scanlead.js`: a finished scan is saved in D1 `scan_leads` (one row per shop: public number, leaks, furthest step, their missed-call number) and buzzes Peter's phone. So do Start free, Text Peter, Call Peter and coming back to the link. Once per 12 hours each, 40 a day at most. Reaching the offer is only written down. Open getnitso.com/?me=1 once on your own phone or computer to test without buzzing him. The number is the shop's public listing: a person can call it, but never text it automatically, they haven't agreed to that.

## Text me my leaks
The box at the end of the scan results (`leakBox` in index.html) posts to `functions/api/scan-text.js`; the work is `scanText` in `_lib/scanlead.js`. It texts the scan link from the main line, finds or makes the Close lead (cell, then public number, then new) and sets it to Interested unless it's a customer, notes the consent, tells Nico, and buzzes Peter with the cell. No ticked box, no text. Limits: the same scan once a day per cell, 2 texts a day per cell, 3 tries a day per visitor, 40 a day in all. Every try is kept in D1 `scan_texts`, with the words they agreed to. The sample text and small print on the page must match `scanWords` and `CONSENT`: change both together.

The two follow-ups (`_lib/scanfollow.js`, Peter approved the words Dec 29): the next day and day 4, each about one leak from their own scan, worst first (reviews, website, Google profile). One leak means one text, no leaks means none. They're queued in D1 `scan_follow` when the first text goes out, one set per cell ever, never for a customer. The 5-minute runner (`api/review-texts.js`) sends them 9am to 8pm where the shop is. Before each one it looks again: any reply, inbound call, call over 30 seconds, signup, STOP, or a Close status other than Interested ends it. If Close can't be reached it waits an hour. `textback_settings` `scan_follow` = `off` stops all of them.

## The 3D bucket (homepage and scan)
`bucket3d/bucket.js` draws the leaking bucket in the homepage story, the scan's loading screen and the scan results. Source: `tools/bucket3d/` (`scene.js` is the look and physics, `main.js` the calls index.html makes). After a change run `sh tools/bucket3d/build.sh` and raise `?v=` in index.html. The flat bucket inside index.html is the backup when a phone can't run 3D: keep it.

## Peter's HQ map
`/hq/<token>?map=1` is his app's numbers as a 3D island: one building per helper (Nitsos, Robert, Nico, Mailer, Inbox), a Sales plaza, and robots that only move when a real event says so. `functions/_lib/world.js` turns the day (`board.js`, `?data=1`) into stations and events. The 3D page is `tools/hq3d/main.js`, packed with three.js into `hq3d/hq.js` by `sh tools/hq3d/build.sh`; after a rebuild, bump `?v=` in `functions/_lib/world3dpage.js`. `?map=flat` is the older drawn map (`worldpage.js`), the fallback when 3D can't start. Robot model: RobotExpressive by Quaternius, CC0.

## Nitsos, Peter's command center
getnitso.com/nitsos/, private. He taps the ring, asks out loud, and it answers from his real numbers. He wants it on nitsos.getnitso.com: that needs a small Cloudflare Worker named `nitsos` (`tools/nitsos-worker.js`) on that address, not made yet. The page is `functions/nitsos/[[path]].js`. The answers are in `functions/_lib/nitsos.js`, the look is in `nitsospage.js`.
- Getting in: a 6-digit code texted to Peter's cell and nowhere else. A device stays in for 90 days.
- "What did I miss", "Who do I call first" and "How's Robert doing" are worked out in code, never by AI. Anything else goes to AI with only his numbers, and an answer with a number that isn't in them is thrown out.
- It never texts anyone by itself. He edits the draft and taps Send, 9am to 8pm Seattle time, and only to people who texted us or asked for their scan by text.
- Listening, thinking and the voice cost about a cent a question and stop at $1 a day (`CAP`).

## Live client dashboard
`/d/<token>` is each client's private dashboard (functions/d, functions/_lib/dash.js). It reads answered calls, quote requests and review texts from D1, plus work we log with the admin action `dash_log`. `dash_client` creates a client's link. `/d/sample-trial` and `/d/sample-month4` are made-up shops that refresh daily. The page itself is built by buildlive.py from the sample dashboard's styles into functions/_lib/dashpage.js.

After adding a prospect preview site, run `sh tools/preview-redirects.sh` so the short link (`/<shop>/`) opens it too.

## VALLARTA TONIGHT (vallartatonight.com)
Peter's bar guide for Puerto Vallarta. Never put "Nitso" on it. Files are in `vallarta-tonight/`; a Cloudflare Worker named `vallarta-tonight` serves them on vallartatonight.com with its own robots.txt.
- Public pages (28, English and Spanish) are generated. Edit `tools/vallarta/bars.py` (bars, hours, happy hours) or `pages.py` (wording), then run `python3 tools/vallarta/build.py`. Don't edit the built HTML.
- Real bars only. An hour goes in when the bar says it or two listings agree; otherwise leave it blank. Update `CHECKED` and `LASTMOD` in `build.py` when hours are rechecked.
- `vallarta-tonight/demo/` is the hand-kept sales demo. It stays noindex. Old links like `vallartatonight.com/#bar` forward to it.
- Free sign-up for bars: the form on `/for-bars/` posts to `/api/join` on vallartatonight.com, the Worker hands it to `functions/api/vt-join.js`, it's saved in D1 (`vt_signups`) and buzzes Peter's phone. His private list with one-tap WhatsApp invites is `/vt/<key>` (key in `textback_settings`, `vt_key`; never write it here). Bars to invite are in `functions/_lib/vt.js`. Nothing is sent automatically.
