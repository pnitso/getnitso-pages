# getnitso-pages

One-page summaries sent to prospects with their free preview site, served at getnitso.com/<business-slug>.

- Each prospect gets a folder: `<business-slug>/index.html`, made from `_template/prospect.html`.
- Placeholders: {{BUSINESS}}, {{SHORT}}, {{FACTS_INLINE}}, {{PREVIEW_HOST}}, {{PREVIEW_URL}}, {{FACT_ROWS}}, {{SERVICES_LINE}}, {{SHOT}} (base64 WebP screenshot of the preview site).
- Only facts from the business's public Google listing. No prices on the page (price is for the call).
- Pages are noindex and robots.txt blocks crawlers, so they don't show up on Google.
- The bare getnitso.com goes to nitso.ai (see `_redirects`).
