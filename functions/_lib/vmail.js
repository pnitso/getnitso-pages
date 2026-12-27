// Robert calls a shop and gets voicemail. Ten minutes later the shop gets one short email from Peter: we called, nobody
// picked up, that's what we fix. One email per shop, ever. It goes from Peter's address because Close's Send As
// (sending as Robert) needs a bigger plan.
//   vm_mode = off | test | live      vm_test = where test copies go
// It looks at Robert's and Peter's calls in Close every 5 minutes. When Peter made the call it says "I called". A call counts when the note says voicemail (or mailbox full).
import { API, auth, ensureTables } from "./texting.js";
import { ensure as ensureScan, put } from "./scan.js";

const ROBERT = "user_04rrk0U9JNvuaALGrHbCvM6Hx7BxdjjvN7IMbm0o4wH", PETER = "user_uLFP4AHdeJL3jmp9wX7zobb3yrpJolpwSSzXt4OttbJ", FROM = "peter@nitso.ai", ACCOUNT = "emailacct_m5K5tqI77NwoITcLghEcrk2fqBZwmfgVhMWKUxaNGUX";
const MIN = 60000, HOUR = 60 * MIN, WAIT = 10 * MIN, OLD = 4 * HOUR, MAX_DAY = 40;
const OPEN = new Set(["Potential", "Contacted"]);   // never anyone who's interested, said no, or is a client
const ZONES = { EASTERN: "America/New_York", CENTRAL: "America/Chicago", MOUNTAIN: "America/Denver", PACIFIC: "America/Los_Angeles" };
// Website shops (Business line = Websites, the same tag that fills "Call today – Websites") get their own preview site instead of the scan and Master Plan.
const LINE = "cf_4eZZEFoEr66gtPh5tHK1DqGcNEU2ldz2sMk1Bz6H7Tz", SITE_OPEN = new Set([...OPEN, "Opened Site (Warm)"]);
export const isSite = l => [l["custom." + LINE], l.custom?.[LINE], l.custom?.["Business line"]].flat().includes("Websites") || !!siteLink(l);   // a lead with a preview link is a website shop even if the tag is missing
export const siteLink = l => (/https:\/\/getnitso\.com\/[a-z0-9-]+\/site\//.exec(l.description || "") || [])[0] || null;
const TROUBLE = [[/electric/i, "a dead panel"], [/plumb|drain|sewer/i, "a burst pipe"], [/hvac|heating|cooling|air cond|furnace/i, "no heat"], [/roof/i, "a leaking roof"]];
const HUMAN = /\b(talked|spoke|spoken|owner|manager|rep|receptionist|not interested|hung up|said|ai support|callback request|request(ed)? callback)\b/i;

export const isVoicemail = c => c.direction === "outbound" && /\b(v[a-z]{2,6}[ -]?m(ai|ia|a|i)l+s?|vm|mail ?box)\b/i.test(c.note || "") && !HUMAN.test(c.note || "");
const shopName = n => String(n || "").replace(/,?\s*\b(llc|l\.l\.c\.|inc|inc\.|corp|corporation|co|company|ltd)\b\.?/gi, "").replace(/\s+/g, " ").replace(/[\s,.-]+$/, "").trim();
const first = n => { const s = String(n || "").trim(); if (!s || /owner|manager|office|admin|info|team|@|\d/i.test(s)) return ""; return /^(mr|mrs|ms)\.?\s/i.test(s) ? s : s.split(/\s+/)[0]; };

/** What the scan link needs to find this shop: its name and city to search, its website and phones to be sure it's the right one. */
export const goRecord = l => { const city = (/ in ([^·|★]+?) ·/.exec(l.description || "") || [])[1] || l.addresses?.[0]?.city || ""; let host = ""; try { host = new URL(l.url || "").hostname.replace(/^www\./, ""); } catch {}
  return { name: shopName(l.name), q: `${shopName(l.name)} ${city}`.trim(), host, phones: (l.contacts || []).flatMap(c => c.phones || []).map(p => String(p.phone || "").replace(/\D/g, "").slice(-10)).filter(p => p.length === 10) }; };

/** Each shop's own code, on the end of the links, so we can see who clicked. */
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
export function letter(call, lead, contact, code) {
  const d = lead.description || "", tz = ZONES[(/^(?:\d )?(EASTERN|CENTRAL|MOUNTAIN|PACIFIC)\b/.exec(d) || [])[1]] || (/Seattle|\bWA\b/.test(d) ? ZONES.PACIFIC : null);
  const at = new Date(call.date_created), t = tz && at.toLocaleString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }), hour = tz ? Number(at.toLocaleString("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" })) : null;
  const clock = t ? t.replace(/ [AP]M/i, "") : null, part = hour === null ? "today" : hour < 12 ? "this morning" : hour < 17 ? "this afternoon" : "this evening";
  const mine = call.user_id === PETER, shop = shopName(lead.name), who = shopName(contact?.name) === shop ? "" : first(contact?.name), full = /full/i.test(call.note || ""), trouble = (TROUBLE.find(([re]) => re.test(`${lead.name} ${d}`)) || [])[1] || "an emergency";
  const subject = clock ? `${mine ? "I" : "We"} called you at ${clock}` : `${mine ? "I" : "We"} called ${shop} today`;
  if (isSite(lead)) return { subject, text: `Hi${who ? " " + who : ""},

${mine ? "I" : "Robert on my team"} called ${shop}${clock ? ` at ${clock}` : ""} ${part} and ${full ? "your voicemail was full" : "got your voicemail"}.

${mine ? "I" : "He"} called because we built you a website. Here it is, free to look at: ${siteLink(lead)}

If you like it, it's $199 a month. No setup fee, no contract, and after 6 payments it's yours to keep.

Anything you'd change?

Peter
Nitso AI
(425) 732-8729

704 228th Ave NE #1038, Sammamish, WA 98074. Reply "no thanks" and I won't email again.` };
  return { subject, text: `Hi${who ? " " + who : ""},

${mine ? "I" : "Robert on my team"} called ${shop}${clock ? ` at ${clock}` : ""} ${part} and ${full ? "your voicemail was full" : "got your voicemail"}.

If ${mine ? "I'd" : "he'd"} been a customer with ${trouble}, ${mine ? "I'd" : "he'd"} have called the next guy.

Missed calls aren't the only way shops lose jobs, so here's a free scan of yours. It takes about 15 seconds and checks your Google profile, reviews and website: https://getnitso.com/${code ? `?go=${code}` : ""}

We can run all of it for you: missed calls answered, reviews, website and Google. Free for 14 days, then $397 a month. If that first paid month doesn't bring you $1,000 in job requests, you get it back. No contract.

If you only want your missed calls answered, that's $149 a month.

Want me to set it up?

Peter
Nitso AI
(425) 732-8729

704 228th Ave NE #1038, Sammamish, WA 98074. Reply "no thanks" and I won't email again.` };
}

async function get(env, path) { const r = await fetch(API + path, { headers: auth(env) }); const j = await r.json(); if (!r.ok) throw new Error(`Close ${path.slice(0, 40)} ${r.status}: ${JSON.stringify(j).slice(0, 200)}`); return j; }
const setting = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const ensure = async db => { await ensureTables(db); await db.prepare("CREATE TABLE IF NOT EXISTS vm_emails (lead_id TEXT PRIMARY KEY, call_id TEXT, shop TEXT, email TEXT, subject TEXT, mode TEXT, ok INTEGER, detail TEXT, at INTEGER NOT NULL, opened_at INTEGER, opens INTEGER, code TEXT UNIQUE, clicked_at INTEGER, clicks INTEGER, clicked_page TEXT)").run(); };

/** Calls from the last few hours that should get the email, and why the others don't. */
export async function due(env, { now = Date.now(), back = OLD, wait = WAIT } = {}) {
  const calls = (await Promise.all([ROBERT, PETER].map(u => get(env, `/activity/call/?user_id=${u}&date_created__gt=${new Date(now - back).toISOString()}&_limit=100&_fields=id,user_id,lead_id,contact_id,note,duration,direction,disposition,date_created`)))).flatMap(r => r.data || []);
  const go = [], skip = [], seen = new Set();
  for (const c of calls.sort((a, b) => a.date_created < b.date_created ? 1 : -1)) {   // newest first: only his latest call to a shop counts
    if (!c.lead_id || seen.has(c.lead_id)) continue; seen.add(c.lead_id);
    if (!isVoicemail(c)) continue;
    if (now - Date.parse(c.date_created) - (c.duration || 0) * 1000 < wait) { skip.push([c.lead_id, "too soon"]); continue; }
    if (await env.REVIEWS_DB.prepare("SELECT 1 FROM vm_emails WHERE lead_id=? AND mode='live'").bind(c.lead_id).first()) { skip.push([c.lead_id, "already emailed"]); continue; }
    const lead = await get(env, `/lead/${c.lead_id}/?_fields=id,name,description,status_label,contacts,custom,url,addresses`), why = s => skip.push([lead.name, s]);
    const site = isSite(lead); if (site && !siteLink(lead)) { why("no preview site on the lead"); continue; }
    if (!(site ? SITE_OPEN : OPEN).has(lead.status_label)) { why("status is " + lead.status_label); continue; }
    if (/email not confirmed/i.test(lead.description || "")) { why("email not confirmed"); continue; }
    const contact = (lead.contacts || []).find(x => x.id === c.contact_id && x.emails?.length) || (lead.contacts || []).find(x => x.emails?.length), email = contact?.emails?.[0]?.email;
    if (!email) { why("no email"); continue; }
    if ((await get(env, `/activity/email/?lead_id=${lead.id}&_limit=20&_fields=id,direction,status`)).data?.some(e => e.direction === "incoming" || e.status === "sent" || e.status === "outbox")) { why("already emailing with them"); continue; }
    const code = newCode(); go.push({ call: c, lead, contact, email, code, ...letter(c, lead, contact, code) });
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

export async function sendMail(env, { lead_id, contact_id, to, subject, text, from = FROM, name = "Peter Nitso", account = ACCOUNT }) {
  const r = await fetch(`${API}/activity/email/`, { method: "POST", headers: auth(env), body: JSON.stringify({ lead_id, contact_id, direction: "outgoing", status: "outbox", sender: `"${name}" <${from}>`, to: [to], subject, body_text: text, ...(account ? { email_account_id: account } : {}) }) });
  return { ok: r.ok, detail: (await r.text()).slice(0, 400) };
}

export async function runVm(env, { now = Date.now() } = {}) {
  const db = env.REVIEWS_DB; await ensure(db);
  const mode = (await setting(db, "vm_mode")) || "off"; if (mode !== "live") return { mode };
  const n = (await db.prepare("SELECT COUNT(*) n FROM vm_emails WHERE mode='live' AND at>?").bind(now - 24 * HOUR).first()).n;
  const { go, skip, looked } = await due(env, { now }); let sent = 0;
  for (const g of go.slice(0, Math.max(0, MAX_DAY - n))) {
    // Written down first, so no shop can ever get it twice.
    if (!(await db.prepare("INSERT OR IGNORE INTO vm_emails (lead_id, call_id, shop, email, subject, mode, at, code) VALUES (?,?,?,?,?,'live',?,?)").bind(g.lead.id, g.call.id, g.lead.name, g.email, g.subject, now, g.code).run()).meta?.changes) continue;
    if (!isSite(g.lead)) try { await ensureScan(db); await put(db, "go:" + g.code, goRecord(g.lead), 180 * 24 * HOUR); } catch (e) { console.log("go", String(e)); }
    const r = await sendMail(env, { lead_id: g.lead.id, contact_id: g.contact.id, to: g.email, subject: g.subject, text: g.text }).catch(e => ({ ok: false, detail: String(e) }));
    await db.prepare("UPDATE vm_emails SET ok=?, detail=? WHERE lead_id=?").bind(r.ok ? 1 : 0, r.ok ? null : r.detail, g.lead.id).run(); if (r.ok) sent++;
  }
  return { mode, looked, sent, skipped: skip.length };
}
