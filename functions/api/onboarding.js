// Receives the website onboarding form (getnitso.com/onboarding/?c=<slug>).
// Saves every answer to D1 (REVIEWS_DB, table "onboarding"), puts the full answers as a
// note on the client's Close lead, and adds a Close task for Peter so he sees it.
// Photos are uploaded separately to /api/onboarding-file after this returns an id.

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, max);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function leadFor(env, request, slug) {
  if (!/^[a-z0-9-]{2,60}$/.test(slug) || !env.ASSETS) return null;
  try {
    const r = await env.ASSETS.fetch(new URL(`/onboarding/c/${slug}.json`, request.url));
    if (!r.ok) return null;
    return (await r.json()).lead || null;
  } catch { return null; }
}

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch { return json({ ok: false, error: "bad_request" }, 400); }
  if (clean(d.company_site, 200)) return json({ ok: true, id: 0 }); // honeypot

  const v = (k, m = 300) => clean(d[k], m);
  const first = v("first_name", 60), last = v("last_name", 60), business = v("business_name", 120);
  let digits = String(d.lead_phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (!first || !business || digits.length !== 10 || d.text_consent !== true) return json({ ok: false, error: "missing_fields" }, 400);

  const slug = v("slug", 60).toLowerCase();
  const lead = await leadFor(env, request, slug);
  const badges = Array.isArray(d.badges) ? d.badges.map(b => clean(b, 40)).slice(0, 20) : [];
  const hours = d.hours && typeof d.hours === "object" ? d.hours : {};
  const consentText = v("consent_text", 400);
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const raw = JSON.stringify(d).slice(0, 20000);

  let id = null;
  try {
    const r = await env.REVIEWS_DB.prepare(
      `INSERT INTO onboarding (slug, lead_id, business_name, first_name, last_name, lead_phone, email, public_phone, services, areas, years, license, badges, about, never_say, hours, domain_1, domain_2, own_domain, facebook, instagram, yelp, bbb, tiktok, make_logo, files, text_consent, consent_text, ip, raw)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(slug || null, lead, business, first, last, "+1" + digits, v("email", 120), v("public_phone", 30),
      v("services", 2000), v("areas", 1500), v("years", 10), v("license", 60), JSON.stringify(badges),
      v("about", 2000), v("never_say", 1000), JSON.stringify(hours).slice(0, 1000), v("domain_1", 100), v("domain_2", 100),
      d.own_domain ? 1 : 0, v("facebook", 200), v("instagram", 200), v("yelp", 200), v("bbb", 200), v("tiktok", 200),
      d.make_logo ? 1 : 0, "[]", 1, consentText, ip, raw).run();
    id = r.meta?.last_row_id ?? null;
  } catch (e) {
    return json({ ok: false, error: "save_failed" }, 500);
  }

  if (env.CLOSE_API_KEY && lead) {
    const H = Object.entries(hours).map(([day, h]) => `${day}: ${h && h.closed ? "closed" : `${clean(h?.open, 5)}-${clean(h?.close, 5)}`}`).join(", ");
    const note = [
      `ONBOARDING FORM SUBMITTED (getnitso.com/onboarding, row #${id}). Build the full site.`,
      `Owner: ${first} ${last} | Business: ${business}`,
      `Text leads to: +1${digits} (consented to texts) | Email: ${v("email", 120) || "none"} | Public phone: ${v("public_phone", 30)}`,
      "", "SERVICES", v("services", 2000), "", "AREAS", v("areas", 1500), "",
      `Years: ${v("years", 10) || "-"} | License: ${v("license", 60) || "-"}`,
      `Badges: ${badges.join(", ") || "none"}`, "", "ABOUT", v("about", 2000) || "-",
      "", `NEVER SAY: ${v("never_say", 1000) || "-"}`, "", `Hours: ${H}`,
      `Domain: ${d.own_domain ? "already owns one" : `${v("domain_1", 100) || "-"} / ${v("domain_2", 100) || "-"}`}`,
      `Links: FB ${v("facebook", 200) || "-"} | IG ${v("instagram", 200) || "-"} | Yelp ${v("yelp", 200) || "-"} | BBB ${v("bbb", 200) || "-"} | TikTok ${v("tiktok", 200) || "-"}`,
      `Logo: ${d.make_logo ? "make one for them" : "uploading (see file note)"}`,
      "", `PAST CUSTOMER REVIEW DRIVE: ${d.past_ok ? "approved to email past customers" : "NOT approved, do not email"}`,
      v("past_customers", 6000) || "(no pasted list; check files note for an uploaded list)",
    ].join("\n");
    const auth = { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" };
    const api = "https://api.close.com/api/v1";
    await Promise.allSettled([
      fetch(`${api}/activity/note/`, { method: "POST", headers: auth, body: JSON.stringify({ lead_id: lead, note }) }),
      fetch(`${api}/task/`, { method: "POST", headers: auth, body: JSON.stringify({ lead_id: lead, text: `Onboarding form in from ${business}: build full site`, date: new Date().toISOString().slice(0, 10) }) }),
    ]);
  }
  return json({ ok: true, id });
}
