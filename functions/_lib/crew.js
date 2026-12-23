// Robert's own app at getnitso.com/crew/<token>: his calls, his callbacks, and what happened because he called.
// It never shows Peter's money, Nico, the cold emails, or what a shop wrote to Peter.
import { ensureTables } from "./texting.js";
import { ensurePush } from "./push.js";
import { ROBERT, OURS, outcome, midnight, ymd, close, names } from "./board.js";
const DAY = 86400000, TZ = "America/Los_Angeles", START = "2026-12-21";
const PAY = [["Google reviews plan", 25], ["Website", 50], ["Missed-call answering plan", 50], ["Master Plan", 100]];
export async function ensureCrew(db) { await ensureTables(db); await ensurePush(db); await db.prepare("CREATE TABLE IF NOT EXISTS crew_days (day TEXT PRIMARY KEY, calls INTEGER NOT NULL, people INTEGER NOT NULL, owners INTEGER NOT NULL)").run(); }
export const tally = calls => { const c = calls.filter(x => x.direction === "outbound" && !OURS.has(x.lead_id)).map(x => outcome(x)[0]), n = k => c.filter(x => k.includes(x)).length; return { calls: c.length, people: n(["owner", "person"]), owners: n(["owner"]) }; };
const link = id => `https://app.close.com/lead/${id}/`;

/** What his calls led to, best first: a shop wrote back, clicked, or opened. One line per shop. */
export function works(vm, mail, called, now = Date.now()) {
  const out = {}, put = (id, rank, at, what, hot) => { if (!id || OURS.has(id)) return; const o = out[id]; if (!o || rank > o.rank || (rank === o.rank && at > o.at)) out[id] = { id, rank, at, what, hot }; };
  const day = t => ymd(t) === ymd(now) ? "today" : ymd(t) === ymd(now - DAY) ? "yesterday" : new Date(t).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long" });
  const times = (n, at) => n === 2 ? "twice" : n > 2 ? n + " times" : day(at);
  for (const v of vm) { if (v.opened_at) put(v.lead_id, 1, v.opened_at, `Opened Peter's email ${times(v.opens, v.opened_at)} after your voicemail.`); if (v.clicked_at) put(v.lead_id, 2, v.clicked_at, `Clicked the link in Peter's email ${day(v.clicked_at)}.`, "Call them again"); }
  for (const m of mail) {
    if (m.direction === "outgoing" && m.user_id === ROBERT) { const t = (m.opens || []).map(o => Date.parse(o.opened_at)).filter(Boolean); if (t.length) put(m.lead_id, 1, Math.max(...t), `Opened the email you sent ${times(t.length, Math.max(...t))}.`); }
    if (m.direction === "incoming" && called.has(m.lead_id)) put(m.lead_id, 3, Date.parse(m.date_created), `Wrote back ${day(Date.parse(m.date_created))}.`, m.user_id === ROBERT ? "Check your inbox" : "Peter's on it");
  }
  return Object.values(out).sort((a, b) => b.rank - a.rank || b.at - a.at).slice(0, 30);
}
export async function crew(env, now = Date.now()) {
  const db = env.REVIEWS_DB; await ensureCrew(db);
  const today = ymd(now), from = midnight(today), iso = x => new Date(x).toISOString(), bad = [], safe = (p, d) => p.catch(e => { bad.push(1); console.log("crew", String(e)); return d; }), all = (q, ...a) => db.prepare(q).bind(...a).all().then(r => r.results);
  const F = "_limit=100&_fields=id,lead_id,note,direction,date_created", calls = (a, b) => close(env, `/activity/call/?user_id=${ROBERT}&date_created__gt=${iso(a)}&date_created__lt=${iso(b)}&${F}`);
  // Old shifts never change, so each is counted once and kept.
  const kept = await all("SELECT * FROM crew_days ORDER BY day"), have = new Set(kept.map(d => d.day)), miss = [];
  for (let i = 1; i <= 14 && miss.length < 4; i++) { const d = ymd(from + DAY / 2 - i * DAY); if (d >= START && !have.has(d)) miss.push(d); }
  await Promise.all(miss.map(d => safe(calls(midnight(d), midnight(d) + DAY).then(async c => { const t = { day: d, ...tally(c) }; await db.prepare("INSERT OR REPLACE INTO crew_days VALUES (?,?,?,?)").bind(d, t.calls, t.people, t.owners).run(); kept.push(t); }))));
  const [mine, mail, tasks, vm, sale, goal] = await Promise.all([
    safe(calls(from, now + 60000), []), safe(close(env, `/activity/email/?date_created__gt=${iso(now - 7 * DAY)}&_limit=100&_fields=id,user_id,lead_id,direction,subject,opens,date_created`), []),
    safe(close(env, `/task/?_type=all&assigned_to=${ROBERT}&is_complete=false&_limit=100`), []), safe(all("SELECT * FROM vm_emails WHERE ok=1 AND subject LIKE 'We called%' AND at>? ORDER BY at DESC", now - 14 * DAY), []),
    safe(all("SELECT id, kind, shop FROM wins WHERE at>? ORDER BY id DESC LIMIT 1", now - 3 * DAY), []), safe(all("SELECT v FROM textback_settings WHERE k='crew_goal'"), [])]);
  const T = tally(mine), past = kept.filter(d => d.day < today && d.calls).sort((a, b) => a.day < b.day ? -1 : 1), called = new Set([...mine.map(c => c.lead_id), ...vm.map(v => v.lead_id), ...mail.filter(m => m.user_id === ROBERT).map(m => m.lead_id)]);
  const cb = tasks.filter(t => t.lead_id && /call/.test(t._type || "") && !/missed|answered/.test(t._type) && (t.due_date || t.date)).map(t => ({ id: t.lead_id, shop: t.lead_name, who: /@|^owner$|^\s*$/i.test(t.contact_name || "") ? null : t.contact_name, at: Date.parse(t.due_date || t.date) })).filter(t => t.at).sort((a, b) => a.at - b.at);
  const wk = works(vm, mail, called, now), nm = await safe(names(env, [...new Set([...wk.map(w => w.id), ...cb.filter(c => !c.shop).map(c => c.id)])]), {});
  return { day: today, goal: Number(goal[0]?.v) || 60, today: T, best: Math.max(0, ...past.map(d => d.calls)), bad: bad.length ? [1] : [],
    days: [...past.slice(-6).map(d => ({ calls: d.calls, label: new Date(midnight(d.day) + DAY / 2).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }) })), { calls: T.calls, today: true }],
    back: cb.map(c => ({ shop: c.shop || nm[c.id] || "Shop", who: c.who, at: c.at, url: link(c.id) })), works: wk.filter(w => nm[w.id]).map(w => ({ shop: nm[w.id], what: w.what, hot: w.hot || null, url: link(w.id) })),
    vm: { sent: vm.length, opened: vm.filter(v => v.opened_at).length }, sale: sale[0] || null, pay: PAY };
}
export const crewToken = async db => (await db.prepare("SELECT v FROM textback_settings WHERE k='crew_token'").first())?.v || null;
