// Receives the free-preview form and creates a lead in Close.
// Needs one secret, set in Cloudflare Pages > getnitso-pages > Settings > Variables and Secrets:
//   CLOSE_API_KEY  (a Close API key; never stored in this repo)

const STATUS_PREVIEW_REQUESTED = "stat_VfO1NtJRptBx6eGtzf9prBye5mluTuyi5VSfg3DCn4V";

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

  // Honeypot: real people never fill this hidden field.
  if (clean(d.company_site, 200)) return json({ ok: true });

  const business = clean(d.business, 120);
  const city = clean(d.city, 80);
  const trade = clean(d.trade, 80);
  const first = clean(d.first_name, 60);
  const email = clean(d.email, 120);
  const website = clean(d.website, 200);
  let digits = String(d.phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);

  if (!business || !city || !trade || !first || digits.length !== 10 || d.consent !== true) {
    return json({ ok: false, error: "missing_fields" }, 400);
  }
  if (!env.CLOSE_API_KEY) return json({ ok: false, error: "not_configured" }, 500);

  const phone = "+1" + digits;
  const when = new Date().toISOString();
  const lines = [
    "FREE PREVIEW REQUEST (getnitso.com/free-preview)",
    `Trade: ${trade} | City: ${city}`,
    website ? `Current website: ${website}` : "Current website: none given",
    `Contact: ${first}, ${phone}${email ? ", " + email : ""}`,
    `Text consent: yes, ${when} (checkbox: texts about the free preview, link and follow-up; reply STOP anytime)`,
    "Source: Free preview form",
  ];

  const lead = {
    name: business,
    status_id: STATUS_PREVIEW_REQUESTED,
    description: lines.join("\n"),
    contacts: [
      {
        name: first,
        phones: [{ phone, type: "mobile" }],
        emails: email.includes("@") ? [{ email, type: "office" }] : [],
      },
    ],
  };

  const r = await fetch("https://api.close.com/api/v1/lead/", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(lead),
  });
  if (!r.ok) return json({ ok: false, error: "crm_error" }, 502);
  return json({ ok: true });
}

export function onRequest() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
