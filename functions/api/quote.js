// Quote form on a client's site: texts the request to the shop owner and sends the customer
// an instant "got your request" text. The customer agrees to texts by submitting the form.

import { ensureTables, e164, pretty, fill, leadForPhone, sendSms } from "../_lib/texting.js";
import { soon } from "../_lib/feed.js";

const DEFAULT_QUOTE = "Hi {name}, this is {business}. Got your request, we'll call you shortly. Reply STOP to opt out.";
const clean = (v, m) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, m);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env, waitUntil }) {
  let d; try { d = await request.json(); } catch { return json({ ok: false, error: "bad_request" }, 400); }
  if (clean(d.website, 100)) return json({ ok: true }); // honeypot
  const slug = clean(d.slug, 60).toLowerCase(), name = clean(d.name, 60), msg = clean(d.message, 600);
  const phone = e164(d.phone);
  if (!slug || !name || !phone) return json({ ok: false, error: "missing_fields" }, 400);

  const db = env.REVIEWS_DB; await ensureTables(db);
  const client = await db.prepare("SELECT * FROM textback_clients WHERE slug=? AND enabled=1").bind(slug).first();
  if (!client) return json({ ok: false, error: "not_live" }, 404);

  // basic flood guard: 3 requests per phone per client per hour
  const n = await db.prepare("SELECT COUNT(*) n FROM textback_log WHERE client_id=? AND phone=? AND kind='quote' AND at > datetime('now','-1 hour')").bind(client.id, phone).first();
  if ((n?.n || 0) >= 3) return json({ ok: true });

  // Saved before any text goes out, so a request is never lost if texting is down.
  const got = { name: name.split(" ")[0], job: msg.slice(0, 160) }, row = (await db.prepare("INSERT INTO textback_log (client_id, kind, phone, ok, detail) VALUES (?,'quote',?,0,?) RETURNING id").bind(client.id, phone, JSON.stringify({ ...got, owner: false, sending: 1 })).first()).id;
  const who = await leadForPhone(env, phone, `${name} (${client.business} quote)`, `Quote request: ${msg}`);
  const r1 = await sendSms(env, { from: client.close_number, to: phone, text: fill(client.quote_text || DEFAULT_QUOTE, { name: name.split(" ")[0], business: client.business }), ...who });
  let r2 = { ok: false };
  if (!client.owner_lead_id) { client.owner_lead_id = (await leadForPhone(env, client.owner_cell, `${client.business} (owner)`, "Text-back client owner")).lead_id;
    await db.prepare("UPDATE textback_clients SET owner_lead_id=? WHERE id=?").bind(client.owner_lead_id, client.id).run(); }
  if (client.owner_lead_id) r2 = await sendSms(env, { from: client.close_number, to: client.owner_cell, lead_id: client.owner_lead_id,
    text: `New quote request: ${name}, ${pretty(phone)}. "${msg.slice(0, 300)}" Call them: ${phone}` });
  await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE id=?").bind(r1.ok ? 1 : 0, JSON.stringify({ ...got, owner: r2.ok, customer: r1.detail.slice(0, 200) }), row).run();
  if (waitUntil) waitUntil(soon(env));
  return json({ ok: true });
}
