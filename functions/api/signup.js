// Receives the Nitso AI Replies signup form (getnitso.com/replies/start/) and creates a
// lead in Close before the visitor is sent to Stripe checkout.
// Needs the CLOSE_API_KEY secret (same one the free-preview form uses).
// The page sends people on to Stripe even if this call fails, so it must never block a signup.

const STATUS_INTERESTED = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG";
const CF_BUSINESS_LINE = "custom.cf_4eZZEFoEr66gtPh5tHK1DqGcNEU2ldz2sMk1Bz6H7Tz";
const PLANS = { visibility: "Visibility ($99/mo)", growth: "Growth ($149/mo)" };

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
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
  if (!env.CLOSE_API_KEY) return json({ ok: false, error: "not_configured" }, 500);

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
    "Next: send Manager access steps if they haven't added peter@nitso.ai.",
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
    if (!r.ok) return json({ ok: false, error: "crm_error" }, 502);
    const created = await r.json();
    return json({ ok: true, lead: created.id });
  } catch {
    return json({ ok: false, error: "crm_error" }, 502);
  }
}

export function onRequest() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
