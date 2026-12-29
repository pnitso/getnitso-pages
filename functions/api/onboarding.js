// Receives the onboarding form (getnitso.com/onboarding/?c=<slug>, or ?plan=master / ?plan=calls after that checkout).
// Someone who comes from checkout has no slug, so we match him in Close by phone, then email, and create the lead if he is new.
// Saves every answer to D1 (REVIEWS_DB, table "onboarding"), puts the full answers as a
// note on the client's Close lead, and adds a Close task for Peter so he sees it.
// Photos are uploaded separately to /api/onboarding-file after this returns an id.

import { push } from "../_lib/push.js";
import { upsert } from "../_lib/setup.js";
import { formIn } from "../_lib/slack.js";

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

const AUTH = env => ({ Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" });
const API = "https://api.close.com/api/v1", STATUS_INTERESTED = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG";
async function findOrCreateLead(env, { phone, email, business, name }) {
  const looks = [`phone_number:"${phone}"`]; if (/^[^\s"@]+@[^\s"@]+$/.test(email)) looks.push(`email_address:"${email}"`);
  for (const q of looks) try {
    const r = await fetch(`${API}/lead/?query=${encodeURIComponent(q)}&_fields=id&_limit=1`, { headers: AUTH(env) });
    const id = r.ok && (await r.json()).data?.[0]?.id; if (id) return id;
  } catch {}
  try {
    const r = await fetch(`${API}/lead/`, { method: "POST", headers: AUTH(env), body: JSON.stringify({ name: business, status_id: STATUS_INTERESTED,
      contacts: [{ name, phones: [{ phone, type: "mobile" }], emails: email.includes("@") ? [{ email, type: "office" }] : [] }] }) });
    return r.ok ? (await r.json()).id || null : null;
  } catch { return null; }
}

export async function onRequestPost({ request, env, waitUntil }) {
  let d;
  try { d = await request.json(); } catch { return json({ ok: false, error: "bad_request" }, 400); }
  if (clean(d.company_site, 200)) return json({ ok: true, id: 0 }); // honeypot

  const v = (k, m = 300) => clean(d[k], m);
  const first = v("first_name", 60), last = v("last_name", 60), business = v("business_name", 120);
  let digits = String(d.lead_phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (!first || !business || digits.length !== 10 || d.text_consent !== true) return json({ ok: false, error: "missing_fields" }, 400);

  const slug = v("slug", 60).toLowerCase();
  const calls = d.plan === "calls", master = d.plan === "master", email = v("email", 120);
  const lead = await leadFor(env, request, slug) || (env.CLOSE_API_KEY ? await findOrCreateLead(env, { phone: "+1" + digits, email, business, name: `${first} ${last}`.trim() }) : null);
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
      `ONBOARDING FORM SUBMITTED (getnitso.com/onboarding, row #${id}). ${calls ? "CALLS ONLY: set up missed-call answering." : master ? "MASTER PLAN: website, calls, reviews and local SEO." : "Build the full site."}`,
      `Checkout: ${/^cs_[A-Za-z0-9_]+$/.test(v("checkout", 120)) ? v("checkout", 120) + " (confirm it in Stripe)" : "no checkout attached, check Stripe before starting"}`,
      `Owner: ${first} ${last} | Business: ${business}`,
      `Text leads to: +1${digits} (consented to texts) | Email: ${v("email", 120) || "none"} | Public phone: ${v("public_phone", 30)}`,
      "", "SERVICES", v("services", 2000), "", "AREAS", v("areas", 1500), "",
      `Years: ${v("years", 10) || "-"} | License: ${v("license", 60) || "-"}`,
      `Badges: ${badges.join(", ") || "none"}`, "", "ABOUT", v("about", 2000) || "-",
      "", `NEVER SAY: ${v("never_say", 1000) || "-"}`, "", `Hours: ${H}`,
      `Domain: ${d.own_domain ? "already owns one" : `${v("domain_1", 100) || "-"} / ${v("domain_2", 100) || "-"}`}`,
      `Links: FB ${v("facebook", 200) || "-"} | IG ${v("instagram", 200) || "-"} | Yelp ${v("yelp", 200) || "-"} | BBB ${v("bbb", 200) || "-"} | TikTok ${v("tiktok", 200) || "-"}`,
      `Logo: ${d.make_logo ? "make one for them" : "uploading (see file note)"}`,
      ...(master || calls ? ["", calls ? "CALLS" : "CALLS AND REVIEWS", `Google Maps: ${v("maps", 400) || "-"}`, `Sign replies as: ${v("signoff", 80) || "business name"}`, `Phone company: ${v("carrier", 60) || "-"}`,
        `Emergencies: ${v("urgent", 600).replace(/\n+/g, ", ") || "use the default list"}`, `Typical job: ${v("avg_job", 20) || "-"}`, `Invoices: ${v("software", 40) || "-"}`, calls ? "Next: text him the call forwarding code for his phone company." : "Google Manager access: watch for an invite to peter@nitso.ai. If it isn't in by tomorrow, text him the steps."] : []),
      "", `PAST CUSTOMER REVIEW DRIVE: ${d.past_ok ? "approved to email past customers" : "NOT approved, do not email"}`,
      v("past_customers", 6000) || "(no pasted list; check files note for an uploaded list)",
    ].join("\n");
    const auth = { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" };
    const api = "https://api.close.com/api/v1";
    await Promise.allSettled([
      fetch(`${api}/activity/note/`, { method: "POST", headers: auth, body: JSON.stringify({ lead_id: lead, note }) }),
      fetch(`${api}/task/`, { method: "POST", headers: auth, body: JSON.stringify({ lead_id: lead, text: `Onboarding form in from ${business}: ${calls ? "set up missed-call answering" : master ? "set up Master Plan" : "build full site"}`, date: new Date().toISOString().slice(0, 10) }) }),
    ]);
  }
  const buzz = push(env, { title: "Setup form filled out", body: `${business}. ${calls ? "Missed calls" : master ? "Master Plan" : "Website"}. It's in Close.` }).catch(e => console.log("push", String(e)));   // an alert that fails must never fail his form
  if (waitUntil) waitUntil(buzz);
  // His setup page, and the same thing in Slack. If this breaks, his answers are already saved.
  let setup = null;
  try {
    const s = await upsert(env.REVIEWS_DB, { checkout: v("checkout", 120), plan: calls ? "calls" : master ? "master" : "website", shop: business, first, phone: digits, email, lead_id: lead, form_id: id, consent: true, past: !!d.past_ok });
    if (s) { if (s.key === v("checkout", 120) || s.key === `form:${id}`) setup = (await env.REVIEWS_DB.prepare("SELECT v FROM textback_settings WHERE k='setup_live'").first())?.v === "1" ? `/setup/${s.token}` : null;   // matched by phone only: don't hand a stranger someone else's page
      const job = formIn(env, s).catch(e => console.log("slack", String(e))); if (waitUntil) waitUntil(job); else await job; }
  } catch (e) { console.log("setup", String(e)); }
  return json({ ok: true, id, setup });
}
