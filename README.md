# getnitso-pages

**Read first:** the Nitso AI operations manual (https://claude.ai/artifact/ERgxxK3P84ZqMCsyEzNU4E) is the source of truth for plans, prices, guarantees, delivery and sending rules. Check it before changing any price, plan or promise on this site, and update it when one changes.

One-page summaries sent to prospects with their free preview site, served at getnitso.com/<business-slug>.

- Each prospect gets a folder: `<business-slug>/index.html`, made from `_template/prospect.html`.
- Placeholders: {{BUSINESS}} (HTML-escaped), {{SHORT}}, {{FACTS_INLINE}}, {{PREVIEW_HOST}}, {{PREVIEW_URL}}, {{FACT_ROWS}} (<div><dt>Label</dt><dd>Value</dd></div> rows), {{SERVICES_LINE}}, {{BTN}} (button hex color), {{HERO_IMG}} (https://webdesign.so + hero photo_id), {{INITIALS}}, {{CATEGORY_CITY}}, {{HEADLINE}}.
- The site picture is a live mock of the preview's top section (their hero photo, name, headline, button color), since the preview can't be embedded.
- Only facts from the business's public Google listing. No prices on the page (price is for the call).
- Pages are noindex and robots.txt blocks crawlers, so they don't show up on Google.
- The bare getnitso.com goes to nitso.ai (see `_redirects`).

## Free preview form
- getnitso.com/free-preview/ : the public form (for ads). getnitso.com/free-preview/thanks/ : the "being built" page.
- functions/api/preview.js : Cloudflare Pages Function. Creates a Close lead with status "Preview requested" (plus a contact with the mobile number and consent note). Needs the CLOSE_API_KEY secret set in Cloudflare (Pages > getnitso-pages > Settings > Variables and Secrets). The key is never stored in this repo.
- An hourly scheduled task builds the site and prospect page for each "Preview requested" lead, sets it to "Preview ready" and drafts the text in Slack #leads-hot.

## Nitso sites (our own trade templates)

Electrician sample hero photo (when the business has no photos of its own): https://webdesign.so/example-assets/niche-electricians/hero.webp . Both templates now use a full-bleed hero photo behind the headline (no animation).

**Rule (Peter, Dec 15 2026): every plumber site is built from `_template/plumber-site.html`, the same template as the approved reference site https://getnitso.com/burbridge-plumbing-and-sewer/site/ . Don't change its layout or design per business; only the data JSON changes.**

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


## DOMAINS + TEXTING REGISTRATION (Peter, Dec 17 2026) — check before ANY domain/redirect change
- getnitso.com is the PRIMARY site for the Close texting (A2P 10DLC) registration. Registered brand: Nitso AI.
- These must always load on getnitso.com with NO redirect: / (homepage), /free-preview/ (opt-in form), /privacy/, /terms/.
- The homepage must keep a clear button to /free-preview/, and the form must keep linking to /privacy/ and /terms/ on getnitso.com.
- Never redirect getnitso.com to nitso.ai again (that broke the registration). www.getnitso.com redirects to getnitso.com (Cloudflare rule) — fine.
- Before changing any domain, redirect, Cloudflare rule, robots.txt or those four pages: check it doesn't break the texting registration.

## Live client dashboard
`/d/<token>` is each client's private dashboard (functions/d, functions/_lib/dash.js). It reads answered calls, quote requests and review texts from D1, plus work we log with the admin action `dash_log`. `dash_client` creates a client's link. `/d/sample-trial` and `/d/sample-month4` are made-up shops that refresh daily. The page itself is built by buildlive.py from the sample dashboard's styles into functions/_lib/dashpage.js.

After adding a prospect preview site, run `sh tools/preview-redirects.sh` so the short link (`/<shop>/`) opens it too.
