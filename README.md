# getnitso-pages

One-page summaries sent to prospects with their free preview site, served at getnitso.com/<business-slug>.

- Each prospect gets a folder: `<business-slug>/index.html`, made from `_template/prospect.html`.
- Placeholders: {{BUSINESS}} (HTML-escaped), {{SHORT}}, {{FACTS_INLINE}}, {{PREVIEW_HOST}}, {{PREVIEW_URL}}, {{FACT_ROWS}} (<div><dt>Label</dt><dd>Value</dd></div> rows), {{SERVICES_LINE}}, {{BTN}} (button hex color), {{HERO_IMG}} (https://webdesign.so + hero photo_id), {{INITIALS}}, {{CATEGORY_CITY}}, {{HEADLINE}}.
- The site picture is a live mock of the preview's top section (their hero photo, name, headline, button color), since the preview can't be embedded.
- Only facts from the business's public Google listing. No prices on the page (price is for the call).
- Pages are noindex and robots.txt blocks crawlers, so they don't show up on Google.
- The bare getnitso.com goes to nitso.ai (see `_redirects`).
