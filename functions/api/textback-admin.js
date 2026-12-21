// Admin for text-back. Needs ?token=<TEXTBACK_ADMIN_TOKEN>.
// GET  ?action=status            -> webhook + clients + last 20 log rows
// POST ?action=setup_hook        -> registers the Close webhook (once) and stores its signing key
// POST ?action=client  {slug,business,close_number,owner_cell,owner_lead_id,missed_text?,quote_text?,enabled?} -> add/update a client
// POST ?action=review_client {slug,review_url,sender_name,tz?,review_mode} -> review texts for a client (0 off, 1 test: owner only, 2 live); returns the form link
// GET  ?action=review_status     -> last 30 review sequences
// POST ?action=answer_client {slug, mode, cfg:{trades,towns,urgent}, number?} -> missed-call answering for a client (0 off, 1 test: texts only the owner, 2 live)
// POST ?action=answer_setup      -> creates the Retell agent once (needs RETELL_API_KEY)
// POST ?action=answer_number {slug, area_code} -> buys that client a number ($2 a month) and connects it
// GET  ?action=answer_status     -> last 30 answered calls and this month's totals
// POST ?action=test_sms {from,to,lead_id,text} -> send one text through Close
import { API, auth, ensureTables, e164, sendSms } from "../_lib/texting.js";
import { ensureReviewTables, newToken } from "../_lib/reviewtexts.js";
import { ensureAnswerTables, totals } from "../_lib/answer.js";
import { createAgent, buyNumber } from "../_lib/retell.js";
const json = (b, s = 200) => new Response(JSON.stringify(b, null, 1), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequest({ request, env }) {
  const u = new URL(request.url);
  if (!env.TEXTBACK_ADMIN_TOKEN || u.searchParams.get("token") !== env.TEXTBACK_ADMIN_TOKEN) return json({ error: "no" }, 403);
  const db = env.REVIEWS_DB; await ensureTables(db);
  const action = u.searchParams.get("action") || "status";

  if (action === "status") {
    const hook = await db.prepare("SELECT v FROM textback_settings WHERE k='hook_id'").first();
    const clients = (await db.prepare("SELECT id,slug,business,close_number,owner_cell,owner_lead_id,enabled FROM textback_clients").all()).results;
    const log = (await db.prepare("SELECT * FROM textback_log ORDER BY id DESC LIMIT 20").all()).results;
    return json({ hook: hook?.v || null, clients, log });
  }
  const body = async () => u.searchParams.get("d") ? JSON.parse(u.searchParams.get("d")) : await request.json();

  if (action === "setup_hook") {
    const have = await db.prepare("SELECT v FROM textback_settings WHERE k='hook_id'").first();
    if (have) return json({ ok: true, already: have.v });
    const r = await fetch(`${API}/webhook/`, { method: "POST", headers: auth(env), body: JSON.stringify({
      url: `${u.origin}/api/close-hook`,
      events: [{ object_type: "activity.call", action: "created" }, { object_type: "activity.call", action: "updated" }] }) });
    const j = await r.json();
    if (!r.ok || !j.signature_key) return json({ ok: false, status: r.status, body: j }, 502);
    await db.batch([
      db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('hook_id',?)").bind(j.id),
      db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('hook_key',?)").bind(j.signature_key),
    ]);
    return json({ ok: true, hook_id: j.id });
  }
  if (action === "update_hook") {
    const id = (await db.prepare("SELECT v FROM textback_settings WHERE k='hook_id'").first())?.v;
    if (!id) return json({ error: "no hook" }, 400);
    const r = await fetch(`${API}/webhook/${id}/`, { method: "PUT", headers: auth(env), body: JSON.stringify({
      events: [{ object_type: "activity.call", action: "created" }, { object_type: "activity.call", action: "updated" },
               { object_type: "activity.sms", action: "created" }] }) });
    const j = await r.json();
    return json({ ok: r.ok, events: j.events, status: j.status });
  }
  if (action === "client") {
    const d = await body();
    const num = e164(d.close_number), cell = e164(d.owner_cell);
    if (!d.slug || !d.business || !num || !cell) return json({ error: "need slug, business, close_number, owner_cell" }, 400);
    await db.prepare(`INSERT INTO textback_clients (slug,business,close_number,owner_cell,owner_lead_id,missed_text,quote_text,enabled)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET business=excluded.business, close_number=excluded.close_number,
      owner_cell=excluded.owner_cell, owner_lead_id=excluded.owner_lead_id, missed_text=excluded.missed_text,
      quote_text=excluded.quote_text, enabled=excluded.enabled`)
      .bind(d.slug, d.business, num, cell, d.owner_lead_id || null, d.missed_text || null, d.quote_text || null, d.enabled === false ? 0 : 1).run();
    return json({ ok: true });
  }
  if (action === "review_client") {
    const d = await body(); await ensureReviewTables(db);
    const c = await db.prepare("SELECT * FROM textback_clients WHERE slug=?").bind(d.slug || "").first();
    if (!c) return json({ error: "add the client first" }, 404);
    const mode = [0, 1, 2].includes(d.review_mode) ? d.review_mode : c.review_mode || 0;
    const url = d.review_url || c.review_url;
    if (mode && !/^https:\/\//.test(url || "")) return json({ error: "need review_url" }, 400);
    const key = c.form_key || newToken(24);
    await db.prepare("UPDATE textback_clients SET review_mode=?, review_url=?, sender_name=?, tz=?, form_key=? WHERE id=?")
      .bind(mode, url || null, d.sender_name ?? c.sender_name, d.tz || c.tz || "America/Los_Angeles", key, c.id).run();
    return json({ ok: true, review_mode: mode, form: `${u.origin}/replies/ask/?k=${key}` });
  }
  if (action === "review_status") {
    await ensureReviewTables(db);
    return json((await db.prepare("SELECT r.*, c.slug FROM review_texts r JOIN textback_clients c ON c.id=r.client_id ORDER BY r.id DESC LIMIT 30").all()).results);
  }
  if (action.startsWith("answer_")) {
    await ensureReviewTables(db); await ensureAnswerTables(db);
    if (action === "answer_status") {
      const now = new Date(), from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), out = {};
      for (const c of (await db.prepare("SELECT id, slug, answer_mode, answer_number FROM textback_clients").all()).results) out[c.slug] = { mode: c.answer_mode, number: c.answer_number, month: await totals(db, c.id, from, Date.now()) };
      return json({ key: Boolean(env.RETELL_API_KEY), agent: (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first())?.v || null, clients: out, calls: (await db.prepare("SELECT * FROM answer_calls ORDER BY id DESC LIMIT 30").all()).results });
    }
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    const hook = "https://getnitso.com/api/answer-hook";
    try {
      if (action === "answer_setup") {
        const have = await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first();
        if (have) return json({ ok: true, already: have.v });
        const a = await createAgent(env, { hook, copyFrom: "agent_58da92dbb5d40f57a42c930ed1" });
        await db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('retell_agent',?)").bind(a.agent_id).run();
        return json({ ok: true, ...a });
      }
      const d = await body(), c = await db.prepare("SELECT * FROM textback_clients WHERE slug=?").bind(d.slug || "").first();
      if (!c) return json({ error: "add the client first" }, 404);
      if (action === "answer_client") {
        const mode = [0, 1, 2].includes(d.mode) ? d.mode : c.answer_mode || 0;
        await db.prepare("UPDATE textback_clients SET answer_mode=?, answer_cfg=?, answer_number=? WHERE id=?").bind(mode, d.cfg ? JSON.stringify(d.cfg) : c.answer_cfg, e164(d.number) || c.answer_number, c.id).run();
        return json({ ok: true, mode });
      }
      if (action === "answer_number") {
        if (c.answer_number) return json({ ok: true, already: c.answer_number });
        const agent = (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first())?.v;
        if (!agent || !/^[2-9]\d\d$/.test(String(d.area_code))) return json({ error: "need answer_setup first, and an area_code" }, 400);
        const n = await buyNumber(env, { agent_id: agent, hook, area_code: d.area_code, nickname: c.slug });
        await db.prepare("UPDATE textback_clients SET answer_number=? WHERE id=?").bind(n.phone_number, c.id).run();
        return json({ ok: true, number: n.phone_number });
      }
    } catch (e) { return json({ error: String(e.message || e) }, 502); }
  }
  if (action === "test_sms") {
    const d = await body();
    return json(await sendSms(env, { from: e164(d.from), to: e164(d.to), lead_id: d.lead_id, text: d.text }));
  }
  return json({ error: "unknown action" }, 400);
}
