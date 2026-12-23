// Robert calls a shop and gets voicemail. Ten minutes later the shop gets one short email from him: we called, nobody
// picked up, that's what we fix. One email per shop, ever.
//   vm_mode = off | test | live      vm_test = where test copies go
// It looks at Robert's calls in Close every 5 minutes. A call counts when his note says voicemail (or mailbox full).
import { API, auth, ensureTables } from "./texting.js";

const ROBERT = "user_04rrk0U9JNvuaALGrHbCvM6Hx7BxdjjvN7IMbm0o4wH", FROM = "robert@nitso.ai";
const MIN = 60000, HOUR = 60 * MIN, WAIT = 10 * MIN, OLD = 4 * HOUR, MAX_DAY = 40;
const OPEN = new Set(["Potential", "Contacted"]);   // never anyone who's interested, said no, or is a client
const ZONES = { EASTERN: "America/New_York", CENTRAL: "America/Chicago", MOUNTAIN: "America/Denver", PACIFIC: "America/Los_Angeles" };
const TROUBLE = [[/electric/i, "a dead panel"], [/plumb|drain|sewer/i, "a burst pipe"], [/hvac|heating|cooling|air cond|furnace/i, "no heat"], [/roof/i, "a leaking roof"]];
const HUMAN = /\b(talked|spoke|spoken|owner|manager|rep|receptionist|not interested|hung up|said|ai support|callback request|request(ed)? callback)\b/i;

export const isVoicemail = c => c.direction === "outbound" && /\b(voice ?-?mail|vm|mail ?box)\b/i.test(c.note || "") && !HUMAN.test(c.note || "");
const shopName = n => String(n || "").replace(/,?\s*\b(llc|l\.l\.c\.|inc|inc\.|corp|corporation|co|company|ltd)\b\.?/gi, "").replace(/\s+/g, " ").replace(/[\s,.-]+$/, "").trim();
const first = n => { const s = String(n || "").trim(); if (!s || /owner|manager|office|admin|info|team|@|\d/i.test(s)) return ""; return /^(mr|mrs|ms)\.?\s/i.test(s) ? s : s.split(/\s+/)[0]; };

export function letter(call, lead, contact) {
  const d = lead.description || "", tz = ZONES[(/^(EASTERN|CENTRAL|MOUNTAIN|PACIFIC)\b/.exec(d) || [])[1]] || (/Seattle|, WA\b/.test(d) ? ZONES.PACIFIC : null);
  const at = new Date(call.date_created), t = tz && at.toLocaleString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }), hour = tz ? Number(at.toLocaleString("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" })) : null;
  const clock = t ? t.replace(/ [AP]M/i, "") : null, part = hour === null ? "today" : hour < 12 ? "this morning" : hour < 17 ? "this afternoon" : "this evening";
  const shop = shopName(lead.name), who = first(contact?.name), full = /full/i.test(call.note || ""), trouble = (TROUBLE.find(([re]) => re.test(`${lead.name} ${d}`)) || [])[1] || "an emergency";
  return { subject: clock ? `Called you at ${clock}` : `Called ${shop} today`, text: `Hi${who ? " " + who : ""},

I called ${shop}${clock ? ` at ${clock}` : ""} ${part} and ${full ? "your voicemail was full" : "got your voicemail"}.

If I'd been a customer with ${trouble}, I'd have called the next guy.

We answer the calls you can't get to and text you the job. Free for 14 days, then $149 a month: https://getnitso.com/answer

Every call shows up on your own live dashboard. Here's a sample one: https://getnitso.com/dashboard-preview/fernhollow-electric/

Want to try it?

Robert
Nitso AI
(425) 799-4814

704 228th Ave NE #1038, Sammamish, WA 98074. Reply "no thanks" and I won't email again.` };
}

async function get(env, path) { const r = await fetch(API + path, { headers: auth(env) }); const j = await r.json(); if (!r.ok) throw new Error(`Close ${path.slice(0, 40)} ${r.status}: ${JSON.stringify(j).slice(0, 200)}`); return j; }
const setting = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const ensure = async db => { await ensureTables(db); await db.prepare("CREATE TABLE IF NOT EXISTS vm_emails (lead_id TEXT PRIMARY KEY, call_id TEXT, shop TEXT, email TEXT, subject TEXT, mode TEXT, ok INTEGER, detail TEXT, at INTEGER NOT NULL)").run(); };

/** Calls from the last few hours that should get the email, and why the others don't. */
export async function due(env, { now = Date.now(), back = OLD, wait = WAIT } = {}) {
  const calls = (await get(env, `/activity/call/?user_id=${ROBERT}&date_created__gt=${new Date(now - back).toISOString()}&_limit=100&_fields=id,lead_id,contact_id,note,duration,direction,disposition,date_created`)).data || [];
  const go = [], skip = [], seen = new Set();
  for (const c of calls.sort((a, b) => a.date_created < b.date_created ? 1 : -1)) {   // newest first: only his latest call to a shop counts
    if (!c.lead_id || seen.has(c.lead_id)) continue; seen.add(c.lead_id);
    if (!isVoicemail(c)) continue;
    if (now - Date.parse(c.date_created) - (c.duration || 0) * 1000 < wait) { skip.push([c.lead_id, "too soon"]); continue; }
    if (await env.REVIEWS_DB.prepare("SELECT 1 FROM vm_emails WHERE lead_id=? AND mode='live'").bind(c.lead_id).first()) { skip.push([c.lead_id, "already emailed"]); continue; }
    const lead = await get(env, `/lead/${c.lead_id}/?_fields=id,name,description,status_label,contacts`), why = s => skip.push([lead.name, s]);
    if (!OPEN.has(lead.status_label)) { why("status is " + lead.status_label); continue; }
    if (/email not confirmed/i.test(lead.description || "")) { why("email not confirmed"); continue; }
    const contact = (lead.contacts || []).find(x => x.id === c.contact_id && x.emails?.length) || (lead.contacts || []).find(x => x.emails?.length), email = contact?.emails?.[0]?.email;
    if (!email) { why("no email"); continue; }
    if ((await get(env, `/activity/email/?lead_id=${lead.id}&_limit=20&_fields=id,direction,status`)).data?.some(e => e.direction === "incoming" || e.status === "sent" || e.status === "outbox")) { why("already emailing with them"); continue; }
    go.push({ call: c, lead, contact, email, ...letter(c, lead, contact) });
  }
  return { go, skip, looked: calls.length };
}

/** Can the key we have send as Robert? */
export async function sender(env) {
  const me = await get(env, "/me/?_fields=id,email"), out = { me: me.email, accounts: [], send_as: null };
  try { out.accounts = ((await get(env, "/connected_account/")).data || []).map(a => ({ id: a.id, email: a.email || a.identities?.[0]?.email, user_id: a.user_id, send: a.enabled_features, status: a.send_status, type: a._type })); } catch (e) { out.accounts_error = String(e.message).slice(0, 200); }
  try { out.send_as = (await get(env, "/send_as/")).data; } catch (e) { out.send_as_error = String(e.message).slice(0, 200); }
  return out;
}

export async function sendMail(env, { lead_id, contact_id, to, subject, text, from = FROM, name = "Robert, Nitso AI", account }) {
  const r = await fetch(`${API}/activity/email/`, { method: "POST", headers: auth(env), body: JSON.stringify({ lead_id, contact_id, direction: "outgoing", status: "outbox", sender: `"${name}" <${from}>`, to: [to], subject, body_text: text, ...(account ? { email_account_id: account } : {}) }) });
  return { ok: r.ok, detail: (await r.text()).slice(0, 400) };
}

export async function runVm(env, { now = Date.now() } = {}) {
  const db = env.REVIEWS_DB; await ensure(db);
  const mode = (await setting(db, "vm_mode")) || "off"; if (mode !== "live") return { mode };
  // Close only lets us send as Robert once he has allowed it (Settings > Send As). Until then nothing goes out and nothing is marked as sent.
  if (!((await get(env, "/send_as/")).data || []).some(s => s.allowing_user_id === ROBERT)) return { mode, waiting: "Robert has to allow Send As in Close" };
  const n = (await db.prepare("SELECT COUNT(*) n FROM vm_emails WHERE mode='live' AND at>?").bind(now - 24 * HOUR).first()).n;
  const { go, skip, looked } = await due(env, { now }), account = await setting(db, "vm_account"); let sent = 0;
  for (const g of go.slice(0, Math.max(0, MAX_DAY - n))) {
    // Written down first, so no shop can ever get it twice.
    if (!(await db.prepare("INSERT OR IGNORE INTO vm_emails (lead_id, call_id, shop, email, subject, mode, at) VALUES (?,?,?,?,?,'live',?)").bind(g.lead.id, g.call.id, g.lead.name, g.email, g.subject, now).run()).meta?.changes) continue;
    const r = await sendMail(env, { lead_id: g.lead.id, contact_id: g.contact.id, to: g.email, subject: g.subject, text: g.text, account }).catch(e => ({ ok: false, detail: String(e) }));
    await db.prepare("UPDATE vm_emails SET ok=?, detail=? WHERE lead_id=?").bind(r.ok ? 1 : 0, r.ok ? null : r.detail, g.lead.id).run(); if (r.ok) sent++;
  }
  return { mode, looked, sent, skipped: skip.length };
}
