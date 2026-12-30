// Admin for text-back. Needs ?token=<TEXTBACK_ADMIN_TOKEN>.
// GET  ?action=status            -> webhook + clients + last 20 log rows
// POST ?action=setup_hook        -> registers the Close webhook (once) and stores its signing key
// POST ?action=client  {slug,business,close_number,owner_cell,owner_lead_id,missed_text?,quote_text?,enabled?} -> add/update a client
// POST ?action=review_client {slug,review_url,sender_name,tz?,review_mode} -> review texts for a client (0 off, 1 test: owner only, 2 live); returns the form link
// GET  ?action=review_status     -> last 30 review sequences
// POST ?action=answer_client {slug, mode, cfg:{trades,towns,urgent}, number?} -> missed-call answering for a client (0 off, 1 test: texts only the owner, 2 live)
// POST ?action=answer_setup      -> creates the Retell agent once (needs RETELL_API_KEY). {update:true} puts the current shop script on it; {messages} is a practice call in writing
// POST ?action=answer_number {slug, area_code} -> buys that client a number ($2 a month) and connects it
// POST ?action=answer_desk       -> our own front desk: creates its agent, buys its number ($2 a month) and switches it on. Safe to run again.
// POST ?action=answer_voices    -> the front desk's voice now, and the English voices to pick from
// POST ?action=answer_voice {voice_id, ...} -> changes how our own front desk sounds, nothing else
// POST ?action=answer_call {call_id} -> what was said on one of our own front desk calls
// POST ?action=answer_try {messages:[{role,content}]} -> a practice call in writing with our front desk
// POST ?action=answer_sim {who, number?, turns?, text_fails?} -> an AI plays a caller against our front desk, in writing only
// POST ?action=answer_texts {who, start?, plan?, turns?} -> an AI plays a shop owner texting us. Nothing is sent
// POST ?action=answer_brain -> once: the chat agent that thinks up our text replies
// POST ?action=answer_listen {call} -> transcript of one of our own Close calls
// POST ?action=answer_vm {op: preview|sender|test|written, hours?, mail?, leads?:[ids]} -> the "got your voicemail" emails: who would get one. Only test sends, and only to Peter
// GET  ?action=answer_status     -> last 30 answered calls and this month's totals
// POST ?action=dash_client {slug, joined, trial_end?, price, services:[calls,reviews,website,seo], job?, rate?, trade?, rating?:{r,n,was}, rivals?:[[name,rating,new]], listings?:[]} -> a client's live dashboard; returns the private link. Send only what changed.
// POST ?action=dash_log {slug, kind:review|newrev|site|web|google, n?, title?, detail?, at?} -> work we did, shown on his dashboard
// POST ?action=dash_sample {slug: sample-trial|sample-month4} -> refreshes a made-up shop for showing the page
// POST ?action=test_sms {from,to,lead_id,text} -> send one text through Close
import { API, auth, ensureTables, e164, sendSms } from "../_lib/texting.js";
import { ensureReviewTables, newToken } from "../_lib/reviewtexts.js";
import { ensureAnswerTables, totals } from "../_lib/answer.js";
import { ensureDashTables, seedSample, KINDS } from "../_lib/dash.js";
import { due, sender, sendMail, written, looked } from "../_lib/vmail.js";
import { simTexts } from "../_lib/desktext.js";
import { makeTextBrain, updateShop, shopTry, createAgent, buyNumber, updateDesk, retell, setVoice, sound, deskCall, deskTry, deskSim } from "../_lib/retell.js";
const json = (b, s = 200) => new Response(JSON.stringify(b, null, 1), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequest({ request, env }) {
  const u = new URL(request.url);
  const db = env.REVIEWS_DB, action = u.searchParams.get("action") || "status";
  if (!env.TEXTBACK_ADMIN_TOKEN || u.searchParams.get("token") !== env.TEXTBACK_ADMIN_TOKEN) {
    // Phone setup can also run on a single-use code placed in the database for one action. It dies after 5 minutes.
    const code = request.headers.get("x-run-code") || "";
    if (request.method !== "POST" || !/^answer_(setup|number|desk|voices|voice|call|try|sim|texts|brain|vm|listen)$/.test(action) || !/^[a-f0-9]{48}$/.test(code)) return json({ error: "no" }, 403);
    const used = await db.prepare("DELETE FROM textback_settings WHERE k=? AND CAST(v AS INTEGER) > ?").bind(`admin:${action}:${code}`, Date.now() - 300000).run();
    if (!used.meta?.changes) return json({ error: "no" }, 403);
  }
  await ensureTables(db);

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
      if (action === "answer_listen") {   // what was said on one of our own calls, from Close's recording. Reads only.
        const d = await body(); if (!/^acti_[A-Za-z0-9]{20,80}$/.test(d.call || "")) return json({ error: "call id" }, 400);
        const basic = { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":") }, c = await (await fetch(`https://api.close.com/api/v1/activity/call/${d.call}/?_fields=recording_url,duration,note`, { headers: basic })).json(); if (!c.recording_url) return json({ error: "no recording", c });
        const u = new URL(c.recording_url); if (u.hostname !== "app.close.com" && u.hostname !== "api.close.com") return json({ error: "host" }, 400);
        let r = await fetch(u, { headers: basic, redirect: "manual" }); const hop = r.status; if (r.status >= 300 && r.status < 400) r = await fetch(r.headers.get("location")); const type = r.headers.get("content-type"), buf = new Uint8Array(await r.arrayBuffer());
        if (!r.ok || !/audio|octet/.test(type || "")) return json({ error: "recording", hop, status: r.status, type });
        let bin = ""; for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
        const t = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin), language: "en" });
        return json({ ok: true, duration: c.duration, note: c.note, text: t.text, parts: (t.segments || []).map(s => [Math.round(s.start), s.text]) });
      }
      if (action === "answer_vm") {
        const d = await body(); await db.prepare("CREATE TABLE IF NOT EXISTS vm_emails (lead_id TEXT PRIMARY KEY, call_id TEXT, shop TEXT, email TEXT, subject TEXT, mode TEXT, ok INTEGER, detail TEXT, at INTEGER NOT NULL, opened_at INTEGER, opens INTEGER, code TEXT UNIQUE, clicked_at INTEGER, clicks INTEGER, clicked_page TEXT)").run();
        if (d.op === "looked" && /^lead_[A-Za-z0-9]{20,80}$/.test(d.lead || "") && Array.isArray(d.tries)) return json({ ok: true, ...(await looked(env, d.lead, d.tries)) });
        if (d.op === "written") return json({ ok: true, list: await written(env, (Array.isArray(d.leads) ? d.leads : []).filter(x => /^lead_[A-Za-z0-9]{20,80}$/.test(x))) });
        if (d.op === "sender") return json({ ok: true, ...(await sender(env)) });
        if (d.op === "test" && !/^(pnitsouo@gmail\.com|peter@nitso\.ai)$/.test(d.mail?.to || "")) return json({ error: "test mail only goes to Peter" }, 400);
        if (d.op === "test") return json(await sendMail(env, d.mail));
        const r = await due(env, { back: (d.hours || 12) * 3600000 }); return json({ ok: true, looked: r.looked, skip: r.skip, go: r.go.map(g => ({ shop: g.lead.name, email: g.email, subject: g.subject, text: g.text })) });
      }
      if (action === "answer_brain") {
        const have = await db.prepare("SELECT v FROM textback_settings WHERE k='retell_texts'").first(); if (have) return json({ ok: true, already: have.v });
        const a = await makeTextBrain(env); await db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('retell_texts',?)").bind(a.agent_id).run(); return json({ ok: true, ...a });
      }
      if (action === "answer_texts") return json({ ok: true, ...(await simTexts(env, await body())) });
      if (action === "answer_setup") {
        const have = await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first();
        const d = have ? await body().catch(() => ({})) : {};
        if (have && d.update) return json({ ok: true, ...(await updateShop(env, have.v)) });
        if (have && d.messages) return json({ ok: true, ...(await shopTry(env, have.v, d)) });
        if (have) return json({ ok: true, already: have.v });
        const a = await createAgent(env, { hook, copyFrom: "agent_58da92dbb5d40f57a42c930ed1" });
        await db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('retell_agent',?)").bind(a.agent_id).run();
        return json({ ok: true, ...a });
      }
      if (action === "answer_voices" || action === "answer_voice" || action === "answer_call" || action === "answer_try" || action === "answer_sim") {
        const desk = (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_desk'").first())?.v;
        if (!desk) return json({ error: "no front desk yet" }, 400);
        if (action === "answer_voice") return json({ ok: true, ...(await setVoice(env, desk, await body())) });
        if (action === "answer_sim") return json({ ok: true, ...(await deskSim(env, desk, await body())) });
        if (action === "answer_try") return json({ ok: true, ...(await deskTry(env, desk, await body())) });
        if (action === "answer_call") {
          const d = await body(), id = String(d.call_id || "");
          // Our own test shop's calls too, never a customer's.
          const ours = d.test && await db.prepare("SELECT 1 FROM answer_calls a JOIN textback_clients c ON c.id=a.client_id WHERE a.call_id=? AND c.slug='nitso-test'").bind(id).first();
          if (d.test && !ours) return json({ error: "not a test shop call" }, 400);
          return json({ ok: true, ...(await deskCall(env, ours ? (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first())?.v : desk, id, !!ours)) });
        }
        const a = await retell(env, "GET", `/get-agent/${desk}`), v = await retell(env, "GET", "/list-voices");
        return json({ now: sound(a), voices: v });
      }
      if (action === "answer_desk") {
        const get = async k => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v, me = await db.prepare("SELECT * FROM textback_clients WHERE slug='nitso-test'").first();
        if (!me) return json({ error: "no test shop to copy the alert number from" }, 400);
        let agent = await get("retell_desk"), script;
        if (agent) script = await updateDesk(env, agent);
        if (!agent) { agent = (await createAgent(env, { hook, copyFrom: await get("retell_agent"), desk: true })).agent_id; await db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES ('retell_desk',?)").bind(agent).run(); }
        // Not a Close number on purpose: the text-back rules for clients must never run on our own main line.
        await db.prepare(`INSERT INTO textback_clients (slug,business,close_number,owner_cell,owner_lead_id,enabled,sender_name,answer_mode,answer_cfg) VALUES ('nitso-desk','Nitso AI','nitso-desk',?,?,1,'Peter',2,?) ON CONFLICT(slug) DO NOTHING`)
          .bind(me.owner_cell, me.owner_lead_id, JSON.stringify({ desk: true, alert_from: me.close_number })).run();
        let number = (await db.prepare("SELECT answer_number n FROM textback_clients WHERE slug='nitso-desk'").first()).n;
        if (!number) { number = (await buyNumber(env, { agent_id: agent, hook, area_code: 425, nickname: "nitso-desk" })).phone_number; await db.prepare("UPDATE textback_clients SET answer_number=? WHERE slug='nitso-desk'").bind(number).run(); }
        return json({ ok: true, agent, number, ...(script ? { script } : {}) });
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
  if (action.startsWith("dash_")) {
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    await ensureDashTables(db);
    const d = await body(), link = t => `${u.origin}/d/${t}`;
    if (action === "dash_sample") { const t = await seedSample(db, d.slug); return t ? json({ ok: true, link: link(t) }) : json({ error: "sample-trial or sample-month4" }, 400); }
    const c = await db.prepare("SELECT * FROM textback_clients WHERE slug=?").bind(d.slug || "").first();
    if (!c) return json({ error: "add the client first" }, 404);
    const x = await db.prepare("SELECT * FROM dash WHERE client_id=?").bind(c.id).first();
    if (action === "dash_client") {
      const day = /^\d{4}-\d\d-\d\d$/, js = (v, old) => v === undefined ? old ?? null : JSON.stringify(v), v = k => d[k] === undefined ? x?.[k] ?? null : d[k];
      if (!day.test(v("joined") || "") || (v("trial_end") && !day.test(v("trial_end"))) || !(d.services || x)) return json({ error: "need joined (YYYY-MM-DD) and services" }, 400);
      const token = x?.token || newToken(24);
      await db.prepare("INSERT OR REPLACE INTO dash (client_id,token,joined,trial_end,price,services,job,rate,trade,rating,rivals,listings,sample) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(c.id, token, v("joined"), v("trial_end"), v("price"), js(d.services, x?.services), v("job"), v("rate") ?? 40, v("trade"), js(d.rating, x?.rating), js(d.rivals, x?.rivals), js(d.listings, x?.listings), x?.sample || 0).run();
      return json({ ok: true, link: link(token) });
    }
    if (action === "dash_log") {
      const at = d.at ? Date.parse(d.at) : Date.now(), n = d.n === undefined ? 1 : Number(d.n);
      if (!KINDS.includes(d.kind) || !at || !(Number.isInteger(n) && n > 0)) return json({ error: "need kind: " + KINDS.join(", ") }, 400);
      await db.prepare("INSERT INTO dash_log (client_id,kind,n,title,detail,at) VALUES (?,?,?,?,?,?)").bind(c.id, d.kind, n, d.title || null, d.detail || null, at).run();
      return json({ ok: true, dashboard: x ? link(x.token) : null });
    }
  }
  if (action === "test_sms") {
    const d = await body();
    return json(await sendSms(env, { from: e164(d.from), to: e164(d.to), lead_id: d.lead_id, text: d.text }));
  }
  return json({ error: "unknown action" }, 400);
}
