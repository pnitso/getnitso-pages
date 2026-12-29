// Close webhook: a call to a client's Close number that nobody answered gets an instant text back,
// and the shop owner gets a text with the caller's number. One text-back per caller per client per 12 hours.

import { API, auth, ensureTables, e164, pretty, fill, leadForPhone, sendSms, hmacHex } from "../_lib/texting.js";
import { stopForReply } from "../_lib/reviewtexts.js";
import { ownerReply, callerReply, testing } from "../_lib/answer.js";
import { deskSms, LINE } from "../_lib/desktext.js";
import { textIn, calledBack, soon } from "../_lib/feed.js";
import { quiet } from "../_lib/news.js";

const MISSED = new Set(["no-answer", "vm-left", "vm-answer", "busy", "abandoned"]);
const DEFAULT_MISSED = "Hi, this is {business}. Sorry we missed your call, we're on a job. What can we help you with? We'll call you back shortly. Reply STOP to opt out.";
const DEMO = "nitso-test";
const ok = (b = { ok: true }) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });

export async function onRequestPost({ request, env, waitUntil }) {
  const raw = await request.text();

  await ensureTables(env.REVIEWS_DB);
  const key = (await env.REVIEWS_DB.prepare("SELECT v FROM textback_settings WHERE k='hook_key'").first())?.v;
  if (!key) return new Response("not configured", { status: 503 });
  const ts = request.headers.get("close-sig-timestamp") || "", sig = request.headers.get("close-sig-hash") || "";
  if (!ts || !sig || (await hmacHex(key, ts + raw)) !== sig) return new Response("bad signature", { status: 401 });

  let ev; try { ev = JSON.parse(raw).event; } catch { return ok({ ok: false }); }
  const c = ev?.data;
  if (ev?.object_type === "activity.sms" && e164(c?.local_phone) === LINE) {   // our own sales line. Off until desk_text_mode says otherwise.
    waitUntil(deskSms(env, c).catch(e => console.log("desk text", String(e))).then(() => soon(env)));
    return ok({ desk: true });
  }
  if (ev?.object_type === "activity.sms") { const r = await forwardReply(env, c); waitUntil?.(soon(env)); return r; }
  if (ev?.object_type === "activity.call" && c?.direction === "outbound" && (c.disposition === "answered" || c.disposition === "vm-left")) waitUntil?.(calledBack(env.REVIEWS_DB, e164(c.remote_phone)));
  if (!c || ev.object_type !== "activity.call" || c.direction !== "inbound" || !MISSED.has(c.disposition)) return ok({ skipped: true });

  const db = env.REVIEWS_DB; await ensureTables(db);
  const to = e164(c.local_phone), caller = e164(c.remote_phone);
  if (!to || !caller) return ok({ skipped: "phones" });

  const client = testing(await db.prepare("SELECT * FROM textback_clients WHERE close_number=? AND enabled=1").bind(to).first());
  if (!client || caller === client.owner_cell) return ok({ skipped: "no client" });
  // This number rolls over to the assistant, who takes the call and does the texting. A second text would be one too many.
  if (client.answer_mode) try { if (JSON.parse(client.answer_cfg || "{}").fwd) return ok({ skipped: "assistant has it" }); } catch {}

  // one per call, and at most one per caller per 12 hours
  const recent = await db.prepare("SELECT 1 FROM textback_log WHERE client_id=? AND phone=? AND kind='missed' AND ok=1 AND at > datetime('now','-12 hours')").bind(client.id, caller).first();
  const claim = await db.prepare("INSERT OR IGNORE INTO textback_log (client_id, kind, phone, call_id, ok, detail) VALUES (?,?,?,?,0,'pending')").bind(client.id, "missed", caller, c.id).run();
  if (recent || !claim.meta?.changes) return ok({ skipped: "dupe" });

  const vars = { business: client.business, caller: pretty(caller) };
  const who = c.lead_id ? { lead_id: c.lead_id, contact_id: c.contact_id } : await leadForPhone(env, caller, `Missed caller ${pretty(caller)} (${client.business})`, `Called ${client.business} and got the missed-call text-back.`);
  // The demo shop shares Robert's line. Whoever calls it back is a shop he called, so they never get the demo's "we're on a job" text. Peter gets told who it was.
  if (client.slug === DEMO) {
    let shop = ""; try { if (c.lead_id) shop = (await (await fetch(`${API}/lead/${c.lead_id}/?_fields=name`, { headers: auth(env) })).json()).name || ""; } catch {}
    const at = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
    const r = client.owner_lead_id ? await sendSms(env, { from: to, to: client.owner_cell, lead_id: client.owner_lead_id, text: `${shop || "Someone"} called Robert's line back at ${at} and nobody picked up. We didn't text them. Call them: ${caller}` }) : { ok: false };
    await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE call_id=?").bind(r.ok ? 1 : 0, "Robert's line: told Peter, no text to the caller", c.id).run();
    return ok({ ok: r.ok, told: true });
  }
  const r1 = await sendSms(env, { from: to, to: caller, text: fill(client.missed_text || DEFAULT_MISSED, vars), ...who });

  let r2 = { ok: false, detail: "no owner lead" }; waitUntil?.(new Promise(r => setTimeout(r, 4000)).then(() => soon(env)));
  if (!client.owner_lead_id) { client.owner_lead_id = (await leadForPhone(env, client.owner_cell, `${client.business} (owner)`, "Text-back client owner")).lead_id;
    await db.prepare("UPDATE textback_clients SET owner_lead_id=? WHERE id=?").bind(client.owner_lead_id, client.id).run(); }
  if (client.owner_lead_id) {
    const t = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
    r2 = await sendSms(env, { from: to, to: client.owner_cell, lead_id: client.owner_lead_id,
      text: `Missed call from ${pretty(caller)} at ${t}. We texted them back for you. Call them: ${caller}` });
  }
  await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE call_id=?").bind(r1.ok ? 1 : 0, JSON.stringify({ caller: r1.detail, owner: r2.ok }).slice(0, 600), c.id).run();
  return ok({ ok: r1.ok });
}

// A customer texted a client's number (usually replying to the text-back): forward it to the owner's cell.
const STOPWORDS = /^(stop|stopall|unsubscribe|cancel|end|quit|start|yes|unstop|help)$/i;
async function forwardReply(env, m) {
  if (!m || m.direction !== "inbound") return ok({ skipped: true });
  const db = env.REVIEWS_DB;
  const to = e164(m.local_phone), from = e164(m.remote_phone), text = String(m.text || "").trim();
  if (!to || !from || !text) return ok({ skipped: "empty" });
  const client = testing(await db.prepare("SELECT * FROM textback_clients WHERE close_number=? AND enabled=1").bind(to).first());
  const saved = () => textIn(db, { id: m.id, client, from, to, text });   // our own copy, in Slack. Written before anything else can go wrong.
  if (client) await stopForReply(db, client.id, from, text);   // any reply ends the review texts
  if (client && from === client.owner_cell) {   // QUIET turns off the Monday update, LOUD brings it back
    const q = await quiet(db, client, text);
    if (q) { const once = await db.prepare("INSERT OR IGNORE INTO textback_log (client_id, kind, phone, call_id, ok, detail) VALUES (?,'owner',?,?,1,?)").bind(client.id, from, m.id, text.slice(0, 40)).run(); if (once.meta?.changes && client.owner_lead_id) await sendSms(env, { from: to, to: from, lead_id: client.owner_lead_id, text: q }); return ok({ owner: "news" }); }
  }
  if (client && client.answer_mode && from === client.owner_cell) {   // C, Y or N about a call we answered
    const once = await db.prepare("INSERT OR IGNORE INTO textback_log (client_id, kind, phone, call_id, ok, detail) VALUES (?,'owner',?,?,1,?)").bind(client.id, from, m.id, text.slice(0, 40)).run();
    const got = once.meta?.changes ? await ownerReply(env, client, text) : "dupe";
    if (got === false) await saved();   // not a C, Y or N, so he's asking us something
    return ok({ owner: got });
  }
  await saved();
  if (STOPWORDS.test(text)) return ok({ skipped: "stop" });
  if (!client || from === client.owner_cell) return ok({ skipped: "no client" });
  const claim = await db.prepare("INSERT OR IGNORE INTO textback_log (client_id, kind, phone, call_id, ok, detail) VALUES (?,?,?,?,0,'pending')").bind(client.id, "reply", from, m.id).run();
  if (!claim.meta?.changes) return ok({ skipped: "dupe" });
  const third = await callerReply(env, client, from, text);
  if (third) {
    await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE call_id=?").bind(third.ok ? 1 : 0, JSON.stringify(third), m.id).run();
    return ok(third);
  }
  if (!client.owner_lead_id) { client.owner_lead_id = (await leadForPhone(env, client.owner_cell, `${client.business} (owner)`, "Text-back client owner")).lead_id;
    await db.prepare("UPDATE textback_clients SET owner_lead_id=? WHERE id=?").bind(client.owner_lead_id, client.id).run(); }
  const r = await sendSms(env, { from: to, to: client.owner_cell, lead_id: client.owner_lead_id,
    text: `Text from ${pretty(from)}: "${text.slice(0, 400)}" Call or text them: ${from}` });
  await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE call_id=?").bind(r.ok ? 1 : 0, r.detail.slice(0, 300), m.id).run();
  return ok({ ok: r.ok });
}
