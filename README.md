# getnitso-pages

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
