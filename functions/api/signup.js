// Receives the Nitso AI Replies signup form (getnitso.com/replies/start/) and creates a
// lead in Close before the visitor is sent to Stripe checkout.
// Needs the CLOSE_API_KEY secret (same one the free-preview form uses).
// The page sends people on to Stripe even if this call fails, so it must never block a signup.

const STATUS_INTERESTED = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG";
const CF_BUSINESS_LINE = "custom.cf_4eZZEFoEr66gtPh5tHK1DqGcNEU2ldz2sMk1Bz6H7Tz";
const PLANS = { visibility: "Visibility ($99/mo)" };

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// Gives the shop its own invoice-copy address on nitsoreviews.com (e.g. pinkplumbing@nitsoreviews.com)
// by creating its row in the review engine's database. review_url stays empty until we add their
// Google link, so copies that arrive before then are kept for a person and nothing is sent.
async function reserveSlug(env, { business, email, signoff }) {
  if (!env.REVIEWS_DB) return null;
  const base = business.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "")
    .replace(/(llc|inc|co|company|corp)$/,"").slice(0, 28) || "shop";
  try {
    for (let i = 0; i < 20; i++) {
      const slug = i ? `${base}${i + 1}` : base;
      if (slug.length < 2) continue;
      const r = await env.REVIEWS_DB.prepare(
        "INSERT OR IGNORE INTO clients (slug, name, reply_to, owner_emails, signoff, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
      ).bind(slug, business, email, JSON.stringify([email.toLowerCase()]), signoff || null, Date.now()).run();
      if (r.meta?.changes) return slug;
    }
  } catch {}
  return null;
}

export async function onRequestPost({ request, env }) {
  let d;
  try {
    d = await request.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (clean(d.company_site, 200)) return json({ ok: true }); // honeypot

  const plan = PLANS[clean(d.plan, 20)] ? clean(d.plan, 20) : "visibility";
  const business = clean(d.business, 120);
  const maps = clean(d.maps, 400);
  const trade = clean(d.trade, 120);
  const first = clean(d.first_name, 60);
  const email = clean(d.email, 120);
  const signoff = clean(d.signoff, 80);
  const tone = clean(d.tone, 60);
  const services = clean(d.services, 300);
  const towns = clean(d.towns, 300);
  const contactLine = clean(d.contact_line, 200);
  const notes = clean(d.notes, 1000);
  let digits = String(d.phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);

  if (!business || !first || !email.includes("@") || digits.length !== 10 || d.consent !== true) {
    return json({ ok: false, error: "missing_fields" }, 400);
  }
  const slug = await reserveSlug(env, { business, email, signoff });
  const inbox = slug ? `${slug}@nitsoreviews.com` : null;
  if (!env.CLOSE_API_KEY) return json({ ok: false, error: "not_configured", slug }, 500);

  const phone = "+1" + digits;
  const when = new Date().toISOString();
  const lines = [
    `SIGNUP STARTED: ${PLANS[plan]} (getnitso.com/replies/start). Check Stripe that checkout finished.`,
    `Trade: ${trade || "check their Google listing"}`,
    `Google Maps: ${maps || "not given, look them up by name and phone"}`,
    "",
    "REPLY BRIEF",
    `Tone: ${tone || "friendly and professional (default)"}`,
    `Sign replies as: ${signoff || "not given (use business name)"}`,
    `Main services: ${services || "not given"}`,
    `Towns served: ${towns || "not given"}`,
    `Unhappy customers should: ${contactLine || "not given"}`,
    `Always mention / never say: ${notes || "nothing given"}`,
    "",
    `Contact: ${first}, ${phone}, ${email}`,
    `Text consent: yes, ${when} (checkbox: texts about their reviews, reply approvals and account; reply STOP anytime)`,
    `Invoice-copy address: ${inbox || "not created, add them to the review engine by hand"}`,
    "Next: send Manager access steps if they haven't added peter@nitso.ai. Add their Google review link to the review engine (clients.review_url) so requests start sending.",
  ];

  const lead = {
    name: business,
    status_id: STATUS_INTERESTED,
    url: /^https?:\/\//i.test(maps) ? maps : undefined,
    description: lines.join("\n"),
    [CF_BUSINESS_LINE]: "Reviews",
    contacts: [{ name: first, phones: [{ phone, type: "mobile" }], emails: [{ email, type: "office" }] }],
  };

  try {
    const r = await fetch("https://api.close.com/api/v1/lead/", {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" },
      body: JSON.stringify(lead),
    });
    if (!r.ok) return json({ ok: false, error: "crm_error", slug }, 502);
    const created = await r.json();
    return json({ ok: true, lead: created.id, slug });
  } catch {
    return json({ ok: false, error: "crm_error", slug }, 502);
  }
}

export function onRequest() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
