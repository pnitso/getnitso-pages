// The "Cold emails" side of Peter's app: every Instantly campaign, email by email, who answered and who looked at their page.
import { instantly } from "./inbox.js";
const TZ = "America/Los_Angeles", DAY = 86400000, HIDE = /^\s*(test|do not send)/i, STATE = { 0: "hold", 1: "on", 2: "paused", 3: "done", 4: "on" };
export async function ensureLooks(db) { await db.prepare("CREATE TABLE IF NOT EXISTS page_looks (slug TEXT PRIMARY KEY, shop TEXT, n INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL)").run(); }
const ymd = t => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const when = (t, now) => `${ymd(t) === ymd(now) ? "today" : ymd(t) === ymd(now - DAY) ? "yesterday" : new Date(t).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" })} at ${new Date(t).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })}`;

/** Instantly gives one row per email per version of it. This adds the versions up, and says what day each email goes out. */
export function funnel(steps, rows) {
  let day = 1; return steps.map((s, i) => {
    const mine = rows.filter(r => r.step !== null && Number(r.step) === i), sum = k => mine.reduce((a, r) => a + (Number(r[k]) || 0), 0), o = { n: i + 1, day, sent: sum("sent"), opened: sum("unique_opened"), replied: Math.max(0, sum("unique_replies") - sum("unique_replies_automatic")), link: (s.variants || []).some(v => /pageUrl|https?:\/\//.test(v.body || "")) };
    day += s.delay_unit === "days" || !s.delay_unit ? Number(s.delay) || 0 : 0; return o;
  });
}
/** How many shops are loaded. Instantly has no count before a campaign starts, so we count once and keep it for 6 hours. */
async function loaded(env, id, api, now) {
  const db = env.REVIEWS_DB, k = "camp_leads:" + id, had = (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v?.split("|");
  if (had && now - Number(had[1]) < 6 * 3600000) return Number(had[0]);
  let n = 0, after; for (let i = 0; i < 12; i++) { const r = await api(env, "/leads/list", { campaign: id, limit: 100, ...(after ? { starting_after: after } : {}) }); n += (r.items || []).length; after = r.next_starting_after; if (!after || (r.items || []).length < 100) break; }
  await db.prepare("INSERT INTO textback_settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, `${n}|${now}`).run(); return n;
}
export async function cold(env, { now = Date.now(), api = instantly } = {}) {
  const db = env.REVIEWS_DB, bad = []; await ensureLooks(db);
  const safe = (p, d) => p.catch(e => { bad.push(1); console.log("cold", String(e)); return d; });
  const list = ((await safe(api(env, "/campaigns?limit=50"), {})).items || []).filter(c => !HIDE.test(c.name || "")).slice(0, 4);
  const camps = await Promise.all(list.map(async c => {
    const [rows, total, daily, shops, openers] = await Promise.all([
      safe(api(env, `/campaigns/analytics/steps?campaign_id=${c.id}`), []), safe(api(env, `/campaigns/analytics?id=${c.id}`), []),
      c.status ? safe(api(env, `/campaigns/analytics/daily?campaign_id=${c.id}&start_date=${ymd(now - 13 * DAY)}&end_date=${ymd(now)}`), []) : [], safe(loaded(env, c.id, api, now), null),
      c.open_tracking && c.status ? safe(api(env, "/leads/list", { campaign: c.id, filter: "FILTER_VAL_OPENED_NO_REPLY", limit: 50 }), {}) : {}]);
    const t = (Array.isArray(total) ? total : [])[0] || {}, start = c.campaign_schedule?.start_date;
    return { name: String(c.name || "").replace(/\s*[–-]\s*HOLD.*$/i, ""), state: STATE[c.status] || "problem", start: start ? new Date(start.slice(0, 10) + "T20:00:00Z").toLocaleDateString("en-US", { timeZone: TZ, month: "long", day: "numeric" }) : null,
      shops, sent: t.emails_sent_count || 0, reached: t.contacted_count || 0, replied: Math.max(0, (t.reply_count_unique || 0)), bounced: t.bounced_count || 0, tracking: !!c.open_tracking, opened: t.open_count_unique || 0,
      steps: funnel(c.sequences?.[0]?.steps || [], Array.isArray(rows) ? rows : []), today: (Array.isArray(daily) ? daily : []).find(d => d.date === ymd(now))?.sent || 0,
      openers: (openers.items || []).map(l => ({ shop: l.company_name || l.email, email: l.email, times: l.email_open_count || 1 })).sort((a, b) => b.times - a.times) };
  }));
  const all = (q, ...a) => db.prepare(q).bind(...a).all().then(r => r.results);
  const [replies, looks] = await Promise.all([
    safe(all("SELECT business, lead, lead_id, said, kind, status, page, at FROM inbox_replies WHERE business NOT LIKE '%Test Shop%' ORDER BY at DESC LIMIT 40"), []), safe(all("SELECT * FROM page_looks WHERE slug<>'nitso-test' ORDER BY at DESC LIMIT 60"), [])]);
  return { bad: bad.length ? ["part of Instantly"] : [], camps, replies: replies.map(r => ({ shop: r.business || r.lead, said: String(r.said || "").replace(/\s+/g, " ").slice(0, 260), answered: r.status === "sent", when: when(r.at, now), url: /^lead_\w+$/.test(r.lead_id || "") ? `https://app.close.com/lead/${r.lead_id}/` : null })),
    looks: looks.map(l => ({ shop: l.shop || l.slug, n: l.n, when: when(l.at, now), url: `/replies/?b=${l.slug}&me=1` })) };
}
