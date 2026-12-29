// Someone finished the free scan on the homepage. We keep one row per shop (scan_leads), buzz Peter's phone, and note how far they got.
// Kept: the shop's own public listing details, what the scan found, and the furthest step. Nothing about the person or their device.
//   scan finished            -> buzz, once per shop per 12 hours
//   reached the offer        -> written down, no buzz
//   tapped start, text, call -> buzz, once per shop and step per 12 hours
//   opened their link again  -> buzz, once per 12 hours
//   asked for it by text     -> texted from the main line, buzz with their cell, saved in Close with their consent (scanText)
import { push } from "./push.js";
import { get } from "./scan.js";
import { API, auth, e164, pretty, sendSms } from "./texting.js";
import { LINE, ensureDesk } from "./desktext.js";
import { plan } from "./scanfollow.js";
export const STEPS = { back: 1, offer: 2, call: 3, text: 4, start: 5 }; // "cell" (left their number) is written by scanText below, never by the page
const QUIET = 12 * 3600000, DAY_MAX = 40;
const SAY = { back: ["came back to their scan", "Second look. They're warm."], call: ["tapped Call Peter", "Your phone should ring any second."], text: ["tapped Text Peter", "Watch for their text."], start: ["tapped Start free", "They're on the checkout page right now."] };
const tidy = p => { const d = String(p || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : ""; };

export async function ensureLeads(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_leads (cid TEXT PRIMARY KEY, shop TEXT NOT NULL, phone TEXT, city TEXT, leaks TEXT, sid TEXT, n INTEGER NOT NULL DEFAULT 1, first_at INTEGER NOT NULL, at INTEGER NOT NULL, step TEXT, step_at INTEGER, money INTEGER)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_buzz (k TEXT PRIMARY KEY, at INTEGER NOT NULL)").run();
}
// True once per key every 12 hours, and never more than 40 times a day in all, so nobody can make the phone buzz all night.
async function mayBuzz(db, k, now) {
  if (((await db.prepare("SELECT COUNT(*) n FROM scan_buzz WHERE at>?").bind(now - 864e5).first())?.n || 0) >= DAY_MAX) return false;
  return !!(await db.prepare("INSERT INTO scan_buzz (k, at) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET at=?2 WHERE scan_buzz.at < ?3").bind(k, now, now - QUIET).run()).meta?.changes;
}
const money = n => `$${Math.round(n).toLocaleString("en-US")}`;

/** v is what the scan found: { name, cid, P, R, W }. s is the shop from the scan cache. quiet: don't buzz (Peter's own phone, or an email click that already buzzed). */
export async function scanDone(env, s, v, sid, { quiet = false, now = Date.now(), tell = push } = {}) {
  const db = env.REVIEWS_DB; await ensureLeads(db);
  const leaks = [v.P, v.R, v.W].filter(x => x?.st === "x" || x?.st === "w").map(x => (x.finds || []).find(f => f.s !== "ok")?.t).filter(Boolean), phone = tidy(s.phone);
  await db.prepare("INSERT INTO scan_leads (cid, shop, phone, city, leaks, sid, n, first_at, at) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?7) ON CONFLICT(cid) DO UPDATE SET n=n+1, at=?7, leaks=?5, sid=?6, phone=?3").bind(String(s.cid), String(s.name || "A shop").slice(0, 120), phone, String(s.city || "").slice(0, 80), JSON.stringify(leaks), sid, now).run();
  if (quiet || !await mayBuzz(db, "scan:" + s.cid, now)) return false;
  const found = leaks.length ? `${leaks.length} leak${leaks.length > 1 ? "s" : ""}: ${leaks.join(", ")}.` : "No leaks found.";
  await tell(env, { title: `${s.name} just ran a scan${s.city ? ` (${s.city})` : ""}`, body: found + (phone ? ` Shop: ${phone}` : "") }); return true;
}

/** The results page reports a step with the scan's own link id, so only a scan that really ran can count. */
export async function scanStep(env, sid, step, n, { now = Date.now(), tell = push } = {}) {
  if (!/^[0-9a-f]{16}$/.test(sid || "") || !Object.hasOwn(STEPS, step)) return false;
  const db = env.REVIEWS_DB, v = await get(db, "share:" + sid, now); if (!v?.cid) return false;
  await ensureLeads(db);
  const row = await db.prepare("SELECT shop, phone, step, at FROM scan_leads WHERE cid=?").bind(String(v.cid)).first(); if (!row) return false;
  const usd = Number.isFinite(+n) && +n > 0 ? Math.min(1e6, Math.round(+n)) : null, further = STEPS[step] > ({ ...STEPS, cell: 4 }[row.step] || 0);
  await db.prepare("UPDATE scan_leads SET step=CASE WHEN ?2 THEN ?1 ELSE step END, step_at=CASE WHEN ?2 THEN ?3 ELSE step_at END, money=COALESCE(?4, money) WHERE cid=?5").bind(step, further ? 1 : 0, now, usd, String(v.cid)).run();
  if (!SAY[step] || step === "back" && now - row.at < 3600000 || !await mayBuzz(db, step + ":" + v.cid, now)) return false;
  await tell(env, { title: `${row.shop} ${SAY[step][0]}`, body: SAY[step][1] + (usd ? ` They put missed calls at ${money(usd)} a month.` : "") + (row.phone ? ` Shop: ${row.phone}` : "") }); return true;
}

const INTERESTED = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG", CUSTOMER = "stat_qu1RGBLmmxywzxBF05QNLANR9tI9FFbGvKHqQiXw00A";
// The words beside the box on the page. Change them there and here together: this is the record of what they agreed to.
export const CONSENT = "I agree to get texts from Nitso AI about my scan, including the link and follow-up. Message frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
const leaking = v => [v.P, v.R, v.W].filter(x => x?.st === "x" || x?.st === "w").length;
export const scanWords = (name, n, url) => `Hi, it's Peter from Nitso AI. Here ${n === 1 ? "is the 1 leak" : n ? `are the ${n} leaks` : "is the scan"} we ${n ? "found at" : "ran for"} ${String(name).replace(/[\u2018\u2019]/g, "'")}: ${url} Reply STOP to opt out.`;

// Their cell first, then the shop's own public number, then a new lead. Someone who asked for a text is Interested, which also stops our cold emails to them.
async function closeLead(env, cell, s, v, quiet, f = fetch) {
  const H = auth(env), find = async p => p && (await (await f(`${API}/lead/?query=${encodeURIComponent(`phone_number:"${p}"`)}&_fields=id,status_id,contacts&_limit=1`, { headers: H })).json()).data?.[0];
  const send = async (path, method, body) => { const r = await f(API + path, { method, headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`Close ${r.status} ${path}`); return r.json(); };
  const shop = e164(s.phone); let lead = await find(cell), contact = lead?.contacts?.find(c => (c.phones || []).some(p => p.phone === cell))?.id;
  if (!lead && (lead = await find(shop))) contact = (await send("/contact/", "POST", { lead_id: lead.id, name: `${v.name} (from their scan)`, phones: [{ phone: cell, type: "mobile" }] })).id;
  if (!lead) { lead = await send("/lead/", "POST", { name: v.name, status_id: INTERESTED, description: `Ran the free scan on getnitso.com and asked for it by text.${s.city ? ` City: ${s.city}.` : ""}`, contacts: [{ name: v.name, phones: [{ phone: cell, type: "mobile" }, ...(shop && shop !== cell ? [{ phone: shop, type: "office" }] : [])] }] }); contact = lead.contacts?.[0]?.id; }
  else if (!quiet && lead.status_id !== CUSTOMER && lead.status_id !== INTERESTED) await send(`/lead/${lead.id}/`, "PUT", { status_id: INTERESTED });
  return { customer: lead.status_id === CUSTOMER, lead_id: lead.id, contact_id: contact || lead.contacts?.[0]?.id, note: note => send("/activity/note/", "POST", { lead_id: lead.id, note }) };
}

/** Texts someone their own scan because they asked. b: { r: scan link id, cell, ok, n: their missed-call numbers }. */
export async function scanText(env, b, { ip = "?", quiet = false, now = Date.now(), tell = push, sms = sendSms, f = fetch } = {}) {
  const cell = e164(b.cell); if (!cell || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(cell)) return { ok: false, reason: "cell" };
  if (b.ok !== true) return { ok: false, reason: "agree" };
  const db = env.REVIEWS_DB, sid = String(b.r || ""), v = /^[0-9a-f]{16}$/.test(sid) ? await get(db, "share:" + sid, now) : null; if (!v?.cid) return { ok: false, reason: "old" };
  await ensureLeads(db); await db.prepare("CREATE TABLE IF NOT EXISTS scan_texts (id INTEGER PRIMARY KEY, cell TEXT NOT NULL, cid TEXT NOT NULL, sid TEXT, ip TEXT, consent TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, detail TEXT, at INTEGER NOT NULL)").run();
  const n = async (w, ...a) => (await db.prepare(`SELECT COUNT(*) n FROM scan_texts WHERE at>${now - 864e5} AND ${w}`).bind(...a).first())?.n || 0;
  // Nobody can use this to pester a stranger: the same scan goes to a cell once a day, a cell gets 2 a day, one visitor sends 3, and we stop at 40.
  if (await n("cell=? AND cid=? AND ok=1", cell, String(v.cid))) return { ok: true, to: pretty(cell), again: true };
  if (await n("cell=?", cell) >= 4 || await n("cell=? AND ok=1", cell) >= 2 || await n("ip=?", ip) >= 3 || await n("1=?", 1) >= 40) return { ok: false, reason: "limit" };
  const row = (await db.prepare("INSERT INTO scan_texts (cell, cid, sid, ip, consent, at) VALUES (?,?,?,?,?,?) RETURNING id").bind(cell, String(v.cid), sid, ip, CONSENT, now).first()).id;
  const s = await get(db, "s:" + v.cid, now) || {}, num = /^\d{1,4}-\d{1,2}-\d{1,6}$/.test(b.n || "") ? `&n=${b.n}` : "", url = `https://getnitso.com/?s=${sid}${num}`, text = scanWords(v.name, leaking(v), url);
  let who, r; try { who = await closeLead(env, cell, s, v, quiet, f); r = await sms(env, { from: LINE, to: cell, text, lead_id: who.lead_id, contact_id: who.contact_id }); } catch (e) { r = { ok: false, detail: String(e) }; }
  await db.prepare("UPDATE scan_texts SET ok=?, detail=? WHERE id=?").bind(r.ok ? 1 : 0, String(r.detail || "").slice(0, 300), row).run();
  if (!r.ok) { console.log("scan text", r.detail); return { ok: false, reason: "send" }; }
  // From here on nothing may spoil it: the text is on its way.
  const after = [
    async () => { await ensureDesk(db); await db.batch([db.prepare("INSERT INTO desk_texts (phone, dir, text, kind, at) VALUES (?,'out',?,'scan',?)").bind(cell, text, now), db.prepare("INSERT INTO desk_people (phone, lead_id, shop, first_at) VALUES (?,?,?,?) ON CONFLICT(phone) DO UPDATE SET shop=COALESCE(desk_people.shop, excluded.shop)").bind(cell, who.lead_id, v.name, now)]); },
    async () => { await db.prepare("UPDATE scan_leads SET step=CASE WHEN step IN ('text','start') THEN step ELSE 'cell' END, step_at=? WHERE cid=?").bind(now, String(v.cid)).run(); },
    async () => { if (!quiet) await who.note(`Asked for their scan by text on getnitso.com. Cell: ${pretty(cell)}. Scan: ${url}\nText consent: yes, ${new Date(now).toISOString()} (checkbox: "${CONSENT}")`); },
    async () => { if (!quiet) await tell(env, { title: `${v.name} wants their leaks by text`, body: `Cell: ${pretty(cell)}. It just went out. Good time to call.` }); },
    async () => { if (!quiet && !who.customer) await plan(db, { cell, v, address: s.address, url, who, now }); },   // the next-day and day-4 texts, _lib/scanfollow.js
  ];
  for (const a of after) try { await a(); } catch (e) { console.log("scan text after", String(e)); }
  return { ok: true, to: pretty(cell) };
}
