// Someone finished the free scan on the homepage. We keep one row per shop (scan_leads), buzz Peter's phone, and note how far they got.
// Kept: the shop's own public listing details, what the scan found, and the furthest step. Nothing about the person or their device.
//   scan finished            -> buzz, once per shop per 12 hours
//   reached the offer        -> written down, no buzz
//   tapped start, text, call -> buzz, once per shop and step per 12 hours
//   opened their link again  -> buzz, once per 12 hours
import { push } from "./push.js";
import { get } from "./scan.js";
export const STEPS = { back: 1, offer: 2, call: 3, text: 4, start: 5 };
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
  const usd = Number.isFinite(+n) && +n > 0 ? Math.min(1e6, Math.round(+n)) : null, further = STEPS[step] > (STEPS[row.step] || 0);
  await db.prepare("UPDATE scan_leads SET step=CASE WHEN ?2 THEN ?1 ELSE step END, step_at=CASE WHEN ?2 THEN ?3 ELSE step_at END, money=COALESCE(?4, money) WHERE cid=?5").bind(step, further ? 1 : 0, now, usd, String(v.cid)).run();
  if (!SAY[step] || step === "back" && now - row.at < 3600000 || !await mayBuzz(db, step + ":" + v.cid, now)) return false;
  await tell(env, { title: `${row.shop} ${SAY[step][0]}`, body: SAY[step][1] + (usd ? ` They put missed calls at ${money(usd)} a month.` : "") + (row.phone ? ` Shop: ${row.phone}` : "") }); return true;
}
