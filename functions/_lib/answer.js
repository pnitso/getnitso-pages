// Missed-call answering. The owner forwards unanswered calls to his Retell number, a voice agent takes
// the details, and this file does the rest: text the owner, text back people who hung up, nudge the owner
// if he hasn't called back, and ask him two days later whether the job booked (Y or N).
//
// textback_clients.answer_mode: 0 = off (calls are declined), 1 = test (texts only ever go to the owner's cell), 2 = live.
// One Retell agent serves every shop. The inbound webhook hands it that shop's details for each call.

import { ensureTables, e164, pretty, leadForPhone, sendSms } from "./texting.js";
import { inHours } from "./reviewtexts.js";

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const PROMISE = 30 * MIN;          // what the caller is told
export const NUDGE_AFTER = 18 * MIN;      // checked every 5 minutes, so the nudge lands at about 20
export const ASK_AFTER = 2 * DAY;         // "did it book?"
export const DAILY_CAP = 100;             // per shop, stops a robocall flood running up the bill
const OURS = ["+14257328729", "+14257994814"];   // our own two lines
const TEST_LEAD = "lead_YOFtFlhtJwrkUUspBw6d78TFouugAvRYc1ge34eHSmH";
const REPEAT_CAP = 6;                     // same number, one hour
const DEMO_REPEAT_CAP = 30;               // the demo line gets called over and over on purpose
const DAY_START = 8, DAY_END = 20;        // shop's local time: outside this, non-urgent callers are promised a morning call

export async function ensureAnswerTables(db) {
  await ensureTables(db);
  const have = new Set((await db.prepare("PRAGMA table_info(textback_clients)").all()).results.map(c => c.name));
  const add = { tz: "TEXT DEFAULT 'America/Los_Angeles'", answer_mode: "INTEGER DEFAULT 0", answer_number: "TEXT", answer_cfg: "TEXT" };
  for (const [k, t] of Object.entries(add)) if (!have.has(k)) await db.prepare(`ALTER TABLE textback_clients ADD COLUMN ${k} ${t}`).run();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS answer_calls (
      id INTEGER PRIMARY KEY, call_id TEXT UNIQUE NOT NULL, client_id INTEGER NOT NULL, phone TEXT, callback TEXT,
      kind TEXT NOT NULL DEFAULT 'pending', name TEXT, address TEXT, job TEXT, details TEXT, urgent INTEGER DEFAULT 0,
      secs INTEGER, started_at INTEGER NOT NULL, call_by INTEGER, nudge_at INTEGER,
      owner_text INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, caller_text INTEGER NOT NULL DEFAULT 0,
      nudged_at INTEGER, called_at INTEGER, asked_at INTEGER, outcome TEXT, outcome_at INTEGER, detail TEXT)`),
    db.prepare("CREATE INDEX IF NOT EXISTS answer_calls_client ON answer_calls (client_id, started_at)"),
  ]);
}

/* ---------- small helpers ---------- */

// Whatever a caller said ends up in a text to the owner, so links and odd characters are removed.
export const clean = (v, n) => {
  const s = String(v ?? "").replace(/https?:\/\/\S+|www\.\S+|\b[\w-]+\.(?:com|net|org|io|co|info|biz|ru|xyz|link|ly)\b\S*/gi, "")
    .replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim();
  return /^(n\/?a|none|null|unknown|not (given|provided|mentioned|stated)\.?)$/i.test(s) ? "" : s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
};
// "One four two zero Oak Street" is how it's said, not how it's read. Two or more spoken digits in a row become a number.
const DIGIT = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
export const digits = v => String(v ?? "").replace(/\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)(?:[\s-]+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))+\b/gi, m => m.toLowerCase().split(/[\s-]+/).map(w => DIGIT[w]).join(""));
const when = (ms, tz, o) => new Date(ms).toLocaleString("en-US", { timeZone: tz || "America/Los_Angeles", ...o });
const clock = (ms, tz) => when(ms, tz, { hour: "numeric", minute: "2-digit" });
const hourOf = (ms, tz) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz || "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(new Date(ms)));
const daytime = (ms, tz) => { const h = hourOf(ms, tz); return h >= DAY_START && h < DAY_END; };
const nextMorning = (ms, tz) => { let t = ms; for (let i = 0; i < 200 && !daytime(t, tz); i++) t = t - (t % (15 * MIN)) + 15 * MIN; return t; };

export async function verifyRetell(raw, header, key, now = Date.now()) {
  const m = /^v=(\d+),d=([a-f0-9]{64})$/i.exec(header || "");
  if (!m || !key || Math.abs(now - Number(m[1])) > 5 * MIN) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", k, new Uint8Array(m[2].match(/../g).map(h => parseInt(h, 16))), new TextEncoder().encode(raw + m[1]));
}

const clientFor = (db, number) => db.prepare("SELECT * FROM textback_clients WHERE answer_number=? AND enabled=1").bind(e164(number) || "").first();
const cfgOf = c => { try { return JSON.parse(c.answer_cfg || "{}"); } catch { return {}; } };

/** Some phone companies show the shop's own number on a forwarded call. That isn't the caller, so it counts as hidden. */
const callerOf = (c, client) => { const n = e164(c.from_number); return n && (cfgOf(client).own || []).includes(n) ? null : n; };

/** While a line is being tested the "owner" is Peter. Nothing about the shop's calls or texts reaches the customer. */
export const testing = c => c && c.answer_mode === 1 && cfgOf(c).test_to ? { ...c, owner_cell: cfgOf(c).test_to, owner_lead_id: TEST_LEAD } : c;

/** When we told the caller to expect a call, and when to nudge. */
export function deadline(start, urgent, tz) {
  if (urgent || daytime(start, tz)) return { call_by: start + PROMISE, nudge_at: start + NUDGE_AFTER };
  const am = nextMorning(start, tz);
  return { call_by: am + HOUR, nudge_at: am + PROMISE };
}

/* ---------- a call is coming in ---------- */

export async function inbound(db, c, now = Date.now()) {
  const client = await clientFor(db, c.to_number);
  if (!client || !client.answer_mode) return { reject: true };
  const cfg = cfgOf(client);
  const from = callerOf(c, client), since = now - DAY;
  const n = await db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN phone=? AND started_at>? THEN 1 ELSE 0 END) same FROM answer_calls WHERE client_id=? AND started_at>?")
    .bind(from || "-", now - HOUR, client.id, since).first();
  if (n.n >= DAILY_CAP || (from && !(cfg.desk && OURS.includes(from)) && n.same >= (cfg.demo === true ? DEMO_REPEAT_CAP : REPEAT_CAP))) return { reject: true };
  const day = daytime(now, client.tz), owner = client.sender_name || "the owner";
  // A forwarded call can arrive showing our own number instead of the caller's. Then she has to ask for it.
  if (cfg.desk) return { dynamic_variables: { promise: day ? `${owner} will call you back today` : `${owner} will call you back tomorrow`,
    caller_number: from && !OURS.includes(from) ? pretty(from) : "not shown", time_now: when(now, client.tz, { weekday: "long", hour: "numeric", minute: "2-digit" }) } };
  return { dynamic_variables: {
    business: client.business, owner,
    trades: String(cfg.trades || "home repair"), towns: String(cfg.towns || "the local area"),
    urgent: String(cfg.urgent || "water that won't stop, no heat in freezing weather, burning smells or sparks"),
    promise: day ? `${owner} will call back within 30 minutes` : `${owner} will call back first thing in the morning`,
    promise_urgent: day ? `${owner} will call back within 30 minutes` : `${owner} is getting the message right now and will call as soon as possible`,
    caller_number: from ? pretty(from) : "not shown",
    shop_time: when(now, client.tz, { weekday: "long", hour: "numeric", minute: "2-digit" }),
  } };
}

/* ---------- the call is over ---------- */

export function readCall(c) {
  let a = c.call_analysis?.custom_analysis_data || {};
  // Our own line uses its own labels. "urgent" carries "take me off your list" there.
  const D = { interested: "new_job", client: "existing_customer", take_me_off: "other", someone_else: "other" };
  if ("business" in a || a.caller_type in D) a = { ...a, urgent: a.caller_type === "take_me_off", caller_type: D[a.caller_type] || a.caller_type, address: a.business };
  const phone = e164(c.from_number), said = /(^|\n)\s*user:\s*\S/i.test(c.transcript || "");
  const f = { phone, callback: e164(a.callback_number) || phone, name: clean(a.caller_name, 40), address: clean(digits(a.address), 90),
    job: clean(a.job, 60), details: clean(a.details, 320), urgent: a.urgent === true || a.urgent === "true" ? 1 : 0 };
  const t = String(a.caller_type || "");
  let kind = t === "spam" ? "spam" : t === "new_job" ? "job" : t === "existing_customer" ? "existing" : t === "hung_up" ? "hangup" : t === "wrong_number" ? "wrong" : "other";
  // Never trust a label over what's there: real details always reach the owner, and an empty call is a hang-up.
  if ((kind === "hangup" || kind === "wrong") && (f.name || f.job)) kind = "other";
  if (kind !== "spam" && !f.name && !f.job && !f.details && !said) kind = "hangup";
  if (kind === "other" && !f.details) f.details = clean(c.call_analysis?.call_summary, 160);
  return { ...f, kind };
}

/** Calls to our own line. */
export function deskText(r) {
  const num = r.callback && !OURS.includes(r.callback) ? r.callback : r.phone && !OURS.includes(r.phone) ? r.phone : null;
  const call = num ? `Call: ${num}` : "No number given. Check the call in Close.";
  if (r.kind === "hangup") return `Someone called the main line and hung up before saying anything. ${call}`;
  if (r.kind === "pending") return `The assistant answered a call, but the details didn't come through. ${call}`;
  return [`${r.urgent ? "ASKED US TO STOP CONTACTING THEM" : r.kind === "job" ? "Interested" : r.kind === "existing" ? "Client" : "Caller"}: ${r.name || "no name given"}${r.address ? `, ${r.address}` : ""}`,
    r.job && `Wants: ${r.job}`, r.details, call].filter(Boolean).join("\n");
}

export function ownerText(r, client) {
  if (cfgOf(client).desk) return deskText(r);
  const tz = client.tz, num = r.callback || r.phone, call = num ? `Call: ${num}` : "Their number was hidden.";
  const at = clock(r.started_at, tz);
  if (r.kind === "hangup") return `Missed call at ${at} from ${r.phone ? pretty(r.phone) : "a hidden number"}. They hung up before leaving details.${r.caller_text ? " We texted them back for you." : ""} ${call}`;
  if (r.kind === "pending") return `We answered a call at ${at}, but the details didn't come through. ${call}`;
  const told = r.urgent || daytime(r.started_at, tz) ? (daytime(r.started_at, tz) ? `you'd call by ${clock(r.call_by, tz)}` : "you'd call as soon as you can") : "you'd call in the morning";
  const head = r.kind === "job" ? "New job" : r.kind === "existing" ? "Existing customer" : "Caller";
  return [`${r.urgent ? "URGENT. " : ""}${head}: ${r.name || "no name given"}`, r.job && `Job: ${r.job}`, r.details, r.address && `Where: ${r.address}`,
    call, `We told them ${told}. Reply C once you've called.`].filter(Boolean).join("\n");
}

/** Save a finished call. Safe to run twice for the same call. Returns the row, or null if it isn't ours. */
export async function saveCall(db, event, c, now = Date.now()) {
  if (c.call_type && c.call_type !== "phone_call") return null;
  const client = await clientFor(db, c.to_number);
  if (!client || !c.call_id) return null;
  const start = Number(c.start_timestamp) || now, secs = c.end_timestamp && c.start_timestamp ? Math.round((c.end_timestamp - c.start_timestamp) / 1000) : null;
  // call_ended comes first. Saving it means a call is never lost, even if the summary never arrives.
  await db.prepare("INSERT OR IGNORE INTO answer_calls (call_id, client_id, phone, callback, secs, started_at, nudge_at, call_by) VALUES (?,?,?,?,?,?,?,?)")
    .bind(c.call_id, client.id, callerOf(c, client), callerOf(c, client), secs, start, start + NUDGE_AFTER, start + PROMISE).run();
  if (event === "call_analyzed") {
    const f = readCall(c), d = deadline(start, f.urgent, client.tz);
    await db.prepare(`UPDATE answer_calls SET kind=?, callback=?, name=?, address=?, job=?, details=?, urgent=?, call_by=?, nudge_at=?, secs=COALESCE(?,secs)
      WHERE call_id=? AND kind='pending' AND owner_text=0`)
      .bind(f.kind, f.callback, f.name || null, f.address || null, f.job || null, f.details || null, f.urgent, d.call_by, d.nudge_at, secs, c.call_id).run();
  }
  return { client, row: await db.prepare("SELECT * FROM answer_calls WHERE call_id=?").bind(c.call_id).first() };
}

async function textOwner(env, client, text, io) {
  if (cfgOf(client).demo === true) return { ok: true };   // demo line: Peter only wants the Slack card in #in-calls, no texts (Dec 30)
  // A new line being tried out: every text goes to Peter, not to the customer.
  if (client.answer_mode === 1 && cfgOf(client).test_to) return io.send(env, { from: client.close_number, to: cfgOf(client).test_to, lead_id: TEST_LEAD, text: `Test for ${client.business}. ${text}` });
  if (!client.owner_lead_id) {
    client.owner_lead_id = (await io.lead(env, client.owner_cell, `${client.business} (owner)`, "Answering client owner")).lead_id;
    if (client.owner_lead_id) await env.REVIEWS_DB.prepare("UPDATE textback_clients SET owner_lead_id=? WHERE id=?").bind(client.owner_lead_id, client.id).run();
  }
  if (!client.owner_lead_id) return { ok: false, detail: "no owner lead" };
  return io.send(env, { from: cfgOf(client).alert_from || client.close_number, to: client.owner_cell, lead_id: client.owner_lead_id, text });
}
const IO = { send: sendSms, lead: leadForPhone };

/** Text the owner about a call (and the caller, if they hung up). Each text is claimed first, so nobody is texted twice. */
export async function notify(env, client, row, io = IO) {
  const db = env.REVIEWS_DB;
  if (row.kind === "spam" || row.kind === "wrong" || row.owner_text || !client.answer_mode) return true;
  if (row.kind === "hangup" && row.phone && !row.caller_text && !cfgOf(client).desk && (client.answer_mode === 2 || row.phone === client.owner_cell)) {
    const recent = await db.prepare("SELECT 1 FROM answer_calls WHERE client_id=? AND phone=? AND caller_text=1 AND started_at>?").bind(client.id, row.phone, row.started_at - DAY / 2).first();
    const mine = !recent && (await db.prepare("UPDATE answer_calls SET caller_text=1 WHERE id=? AND caller_text=0").bind(row.id).run()).meta?.changes;
    if (mine) {
      let r; try {
        const who = await io.lead(env, row.phone, `Missed caller ${pretty(row.phone)} (${client.business})`, `Called ${client.business} and hung up.`);
        r = await io.send(env, { from: client.close_number, to: row.phone, ...who,
          text: `Hi, this is ${client.business}. Sorry we missed you. What can we help you with? Reply here and we'll get right back to you. Reply STOP to opt out.` });
      } catch (e) { r = { ok: false, detail: String(e) }; }
      if (r.ok) row.caller_text = 1;
      else await db.prepare("UPDATE answer_calls SET caller_text=2, detail=? WHERE id=?").bind(("caller text: " + r.detail).slice(0, 200), row.id).run();
    }
  }
  const claim = await db.prepare("UPDATE answer_calls SET owner_text=1, tries=tries+1 WHERE id=? AND owner_text=0").bind(row.id).run();
  if (!claim.meta?.changes) return true;
  let r; try { r = await textOwner(env, client, ownerText(row, client), io); } catch (e) { r = { ok: false, detail: String(e) }; }
  if (!r.ok) await db.prepare("UPDATE answer_calls SET owner_text=0, detail=? WHERE id=?").bind(("owner text: " + r.detail).slice(0, 200), row.id).run();
  await demoCopy(env, client, row, io).catch(() => {});
  return r.ok;
}

/** What the owner would get, minus the parts only he can act on. */
export const demoText = (row, client) => `Demo from Nitso AI. When we answer a call for your shop, this is the text you get:\n\n${ownerText(row, client).split("\n").filter(l => !l.startsWith("We told them")).join("\n")}\n\nReply STOP to opt out.`;

/** Demo line only (answer_cfg.demo): the caller gets a copy of the job text. It only ever goes to the number they called
 *  from, never one they read out, and at most 3 times a day. */
async function demoCopy(env, client, row, io) {
  if (cfgOf(client).demo !== true || !row.phone || row.phone === client.owner_cell || !["job", "existing", "other"].includes(row.kind)) return;
  const db = env.REVIEWS_DB;
  const n = (await db.prepare("SELECT COUNT(*) n FROM answer_calls WHERE client_id=? AND phone=? AND caller_text=1 AND started_at>?").bind(client.id, row.phone, row.started_at - DAY).first()).n;
  if (n >= 3 || !(await db.prepare("UPDATE answer_calls SET caller_text=1 WHERE id=? AND caller_text=0").bind(row.id).run()).meta?.changes) return;
  let r; try {
    const who = await io.lead(env, row.phone, `Demo caller ${pretty(row.phone)}`, "Tried the Nitso AI missed call demo line.");
    r = await io.send(env, { from: client.close_number, to: row.phone, ...who, text: demoText(row, client) });
  } catch (e) { r = { ok: false, detail: String(e) }; }
  if (!r.ok) await db.prepare("UPDATE answer_calls SET caller_text=2, detail=? WHERE id=?").bind(("demo text: " + r.detail).slice(0, 200), row.id).run();
}

/* ---------- the caller answered our "sorry we missed you" text ---------- */

// No promise to someone who is backing out, asking us to stop, or has the wrong number. The owner still sees the text.
const BACKING_OUT = /\b(stop|unsubscribe|opt out|do ?n[o']?t (text|call|contact)|wrong (number|person)|never ?mind|no longer|all set|found (someone|somebody)|not interested|remove me|no thanks?|no thank you)\b/i;
const WHO_IS_THIS = /\b(robot|bot|a\.?i\.?|automated|real person|human|computer)\b/i;

/** The third text: tells the caller when the owner will call, tells the owner what we promised, and puts the call on
 *  the nudge list. Returns null when it doesn't apply, and the caller's text is then forwarded the plain way. */
export async function callerReply(env, client, from, text, { now = Date.now(), io = IO } = {}) {
  if (client.answer_mode !== 2 || BACKING_OUT.test(text)) return null;
  const db = env.REVIEWS_DB; await ensureAnswerTables(db);
  const r = await db.prepare("SELECT * FROM answer_calls WHERE client_id=? AND phone=? AND kind='hangup' AND caller_text=1 AND called_at IS NULL AND started_at>? ORDER BY started_at DESC LIMIT 1").bind(client.id, from, now - DAY).first();
  if (!r) return null;
  const d = deadline(now, 0, client.tz), day = daytime(now, client.tz), who = client.sender_name || "The owner";
  // Turning the hang-up into a waiting customer is also the claim, so one caller never gets this text twice.
  const mine = (await db.prepare("UPDATE answer_calls SET kind='other', details=?, call_by=?, nudge_at=?, nudged_at=NULL, owner_text=1 WHERE id=? AND kind='hangup'")
    .bind(clean(text, 160) || null, d.call_by, d.nudge_at, r.id).run()).meta?.changes;
  if (!mine) return null;
  const told = await textOwner(env, client, `${pretty(from)} texted back: "${String(text).slice(0, 300)}"\nCall: ${from}\nWe told them ${day ? `you'd call by ${clock(d.call_by, client.tz)}` : "you'd call in the morning"}. Reply C once you've called.`, io).catch(e => ({ ok: false, detail: String(e) }));
  // Never promise a call the owner doesn't know about. The 5-minute check texts him again.
  if (!told.ok) { await db.prepare("UPDATE answer_calls SET owner_text=0, detail=? WHERE id=?").bind(("owner text: " + told.detail).slice(0, 200), r.id).run(); return { ok: false }; }
  const lead = await io.lead(env, from, `Missed caller ${pretty(from)} (${client.business})`, `Called ${client.business} and hung up.`).catch(() => ({}));
  const say = `${WHO_IS_THIS.test(text) ? `This is ${client.business}'s automated assistant. ` : "Thanks, we're on it. "}${who} will call you ${day ? "within 30 minutes" : "first thing in the morning"}.`;
  const sent = await io.send(env, { from: client.close_number, to: from, ...lead, text: say }).catch(e => ({ ok: false, detail: String(e) }));
  if (!sent.ok) await db.prepare("UPDATE answer_calls SET detail=? WHERE id=?").bind(("caller reply: " + sent.detail).slice(0, 200), r.id).run();
  return { ok: true, promised: !!sent.ok };
}

/* ---------- every 5 minutes ---------- */

export async function runAnswers(env, { now = Date.now(), io = IO } = {}) {
  const db = env.REVIEWS_DB; await ensureAnswerTables(db);
  const out = { retried: 0, nudged: 0, asked: 0 };
  const clients = Object.fromEntries((await db.prepare("SELECT * FROM textback_clients WHERE enabled=1 AND answer_mode>0").all()).results.map(c => [c.id, c]));

  // Texts that failed, and calls whose summary never came.
  const late = (await db.prepare("SELECT * FROM answer_calls WHERE owner_text=0 AND kind NOT IN ('spam','wrong') AND tries<6 AND started_at<? AND started_at>? ORDER BY id LIMIT 25").bind(now - 10 * MIN, now - DAY).all()).results;
  for (const r of late) if (clients[r.client_id] && await notify(env, clients[r.client_id], r, io)) out.retried++;

  // Not called back yet.
  const due = (await db.prepare("SELECT * FROM answer_calls WHERE owner_text=1 AND kind IN ('job','existing','other') AND called_at IS NULL AND nudged_at IS NULL AND nudge_at<=? AND nudge_at>? ORDER BY nudge_at LIMIT 25").bind(now, now - 3 * HOUR).all()).results;
  for (const r of due) {
    const c = clients[r.client_id]; if (!c || cfgOf(c).desk) continue;
    if (!(await db.prepare("UPDATE answer_calls SET nudged_at=? WHERE id=? AND nudged_at IS NULL").bind(now, r.id).run()).meta?.changes) continue;
    const mins = Math.round((r.call_by - now) / MIN), left = mins > 1 ? `You've got about ${mins} minutes left on the callback we promised.` : "They're expecting your call.";
    const s = await textOwner(env, c, `Did you call ${r.name || "them"} back${r.job ? ` about the ${r.job}` : ""}? ${left}${r.callback ? ` Call: ${r.callback}` : ""} Reply C once you've called.`, io).catch(() => ({ ok: false }));
    if (s.ok) out.nudged++;
  }

  // Did it book? One question at a time per shop, daytime only, never about something two weeks old.
  for (const c of Object.values(clients)) {
    if (cfgOf(c).desk || inHours(now, c.tz) !== now) continue;
    const open = await db.prepare("SELECT 1 FROM answer_calls WHERE client_id=? AND asked_at>? AND outcome IS NULL").bind(c.id, now - DAY).first();
    if (open) continue;
    const r = await db.prepare("SELECT * FROM answer_calls WHERE client_id=? AND kind='job' AND asked_at IS NULL AND outcome IS NULL AND started_at<=? AND started_at>? ORDER BY started_at LIMIT 1").bind(c.id, now - ASK_AFTER, now - 14 * DAY).first();
    if (!r || !(await db.prepare("UPDATE answer_calls SET asked_at=? WHERE id=? AND asked_at IS NULL").bind(now, r.id).run()).meta?.changes) continue;
    const s = await textOwner(env, c, `Did ${r.name ? r.name + "'s job" : "the job"}${r.job ? ` (${r.job})` : ""} from ${when(r.started_at, c.tz, { month: "short", day: "numeric" })} book? Reply Y or N.`, io).catch(() => ({ ok: false }));
    if (s.ok) out.asked++;
  }
  return out;
}

/* ---------- the owner texted back ---------- */

const CMD = { y: "y", yes: "y", yep: "y", yeah: "y", n: "n", no: "n", nope: "n", c: "c", called: "c", done: "c" };
/** Returns true if the text was a C, Y or N we understood. */
export async function ownerReply(env, client, text, { now = Date.now(), io = IO } = {}) {
  const cmd = CMD[String(text).toLowerCase().replace(/[^a-z]/g, "")];
  if (!cmd) return false;
  const db = env.REVIEWS_DB; await ensureAnswerTables(db);
  let say;
  if (cmd === "c") {
    // The call he was texted about last, whether that was the first text or a nudge.
    const r = await db.prepare("SELECT * FROM answer_calls WHERE client_id=? AND owner_text=1 AND called_at IS NULL AND kind IN ('job','existing','other','hangup','pending') AND started_at>? ORDER BY MAX(started_at, COALESCE(nudged_at,0)) DESC LIMIT 1").bind(client.id, now - 3 * DAY).first();
    if (!r) say = "You're all caught up. No calls waiting.";
    else {
      await db.prepare("UPDATE answer_calls SET called_at=? WHERE id=?").bind(now, r.id).run();
      const left = (await db.prepare("SELECT name, callback FROM answer_calls WHERE client_id=? AND owner_text=1 AND called_at IS NULL AND kind IN ('job','existing','other') AND started_at>? ORDER BY started_at DESC LIMIT 3").bind(client.id, now - DAY).all()).results;
      const label = x => x.name || (x.callback ? pretty(x.callback) : "a hidden number");
      say = `Got it, ${label(r)} is marked called back.${left.length ? ` Still waiting: ${left.map(label).join(", ")}.` : ""}`;
    }
  } else {
    const r = await db.prepare("SELECT * FROM answer_calls WHERE client_id=? AND asked_at IS NOT NULL AND outcome IS NULL ORDER BY asked_at DESC LIMIT 1").bind(client.id).first();
    if (!r) return false;
    await db.prepare("UPDATE answer_calls SET outcome=?, outcome_at=?, called_at=COALESCE(called_at,?) WHERE id=?").bind(cmd === "y" ? "booked" : "lost", now, now, r.id).run();
    // The count is the win. It goes in this reply, not in a text of its own.
    const month = when(now, client.tz, { year: "numeric", month: "2-digit" }), booked = cmd === "y" ? (await db.prepare("SELECT outcome_at FROM answer_calls WHERE client_id=? AND outcome='booked' AND outcome_at>?").bind(client.id, now - 32 * DAY).all()).results.filter(x => when(x.outcome_at, client.tz, { year: "numeric", month: "2-digit" }) === month).length : 0;
    say = cmd === "y" ? `Nice. Marked as booked.${booked > 1 ? ` That's ${booked} this month from calls you missed.` : ""}` : "Got it. Marked as not booked.";
  }
  await textOwner(env, client, say, io).catch(() => {});
  return true;
}

/** The numbers a dashboard needs. Spam is counted on its own and never as a lead. */
export async function totals(db, clientId, from, to) {
  const r = await db.prepare(`SELECT COUNT(*) answered, SUM(kind='spam') spam, SUM(kind NOT IN ('spam','wrong')) people, SUM(kind='job') jobs, SUM(urgent=1 AND kind!='spam') urgent,
    SUM(outcome='booked') booked, SUM(outcome='lost') lost FROM answer_calls WHERE client_id=? AND started_at>=? AND started_at<?`).bind(clientId, from, to).first();
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v || 0]));
}
