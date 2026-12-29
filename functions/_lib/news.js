// Texts that show a client what he's getting: a win when a good Google review comes in, and his week every Monday at 8.
//   news_mode (textback_settings) = off | test | live.   test: every one of these goes to Peter's phone and none to a client.
// Only real numbers, from what really happened. A line with nothing in it is left out. A week with nothing at all is never sent:
// Peter is told in Slack instead, because that's a client about to quit.
// New jobs already get their own text (answer.js), so they never get a second one from here.
import { sendSms, pretty } from "./texting.js";
import { dayOf } from "./dash.js";
import { inHours } from "./reviewtexts.js";
import { add, ensureFeed } from "./feed.js";
import { slack, esc } from "./slack.js";

const HOUR = 3600000, DAY = 24 * HOUR, SITE = "https://getnitso.com";
const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const J = s => { try { return JSON.parse(s) || {}; } catch { return {}; } };
const many = (n, one, more = one + "s") => `${n} ${n === 1 ? one : more}`;
const clip = (s, n) => { s = String(s ?? "").replace(/https?:\S+/g, "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
const part = (ms, tz, o) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(new Date(ms));
const hourAt = (ms, tz) => Number(part(ms, tz, { hour: "numeric", hourCycle: "h23" }));
const shift = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
/** Midnight at the shop on that date, clock changes included. */
export function midnight(day, tz) { let t = Date.parse(day + "T00:00:00Z"); for (let i = 0; i < 48 && dayOf(t, tz) < day; i++) t += HOUR; while (dayOf(t - HOUR, tz) === day) t -= HOUR; return t; }

export async function ensureNews(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS client_news (k TEXT PRIMARY KEY, client_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT, state TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)").run();
  const have = new Set((await db.prepare("PRAGMA table_info(textback_clients)").all()).results.map(c => c.name));
  if (!have.has("news_off")) try { await db.prepare("ALTER TABLE textback_clients ADD COLUMN news_off INTEGER DEFAULT 0").run(); } catch {}
}

/** What happened at one shop between two days. mon is the first day, a Monday. */
export async function week(db, c, mon) {
  const tz = c.tz || "America/Los_Angeles", from = midnight(mon, tz), to = midnight(shift(mon, 7), tz), one = (q, ...a) => db.prepare(q).bind(...a).first(), all = (q, ...a) => db.prepare(q).bind(...a).all().then(r => r.results);
  const calls = await one("SELECT COALESCE(SUM(kind NOT IN ('spam','wrong')),0) people, COALESCE(SUM(kind='job'),0) jobs FROM answer_calls WHERE client_id=? AND started_at>=? AND started_at<?", c.id, from, to);
  const missed = (await one("SELECT COUNT(*) n FROM textback_log WHERE client_id=? AND kind='missed' AND ok=1 AND at>=datetime(?,'unixepoch') AND at<datetime(?,'unixepoch')", c.id, Math.floor(from / 1000), Math.floor(to / 1000))).n;
  const quotes = (await one("SELECT COUNT(*) n FROM textback_log WHERE client_id=? AND kind='quote' AND at>=datetime(?,'unixepoch') AND at<datetime(?,'unixepoch')", c.id, Math.floor(from / 1000), Math.floor(to / 1000))).n;
  const booked = (await one("SELECT COUNT(*) n FROM answer_calls WHERE client_id=? AND outcome='booked' AND outcome_at>=? AND outcome_at<?", c.id, from, to)).n;
  const seen = (await one("SELECT COUNT(*) n FROM feed WHERE client_id=? AND key LIKE 'g:%' AND state!='old' AND at>=? AND at<?", c.id, from, to)).n;
  const asked = (await one("SELECT COUNT(*) n FROM review_texts WHERE client_id=? AND first_sent_at>=? AND first_sent_at<?", c.id, from, to)).n;
  const log = await all("SELECT kind, title, n FROM dash_log WHERE client_id=? AND at>=? AND at<? ORDER BY at", c.id, from, to), sum = k => log.filter(x => x.kind === k).reduce((n, x) => n + x.n, 0);
  const waiting = await all("SELECT name, callback FROM answer_calls WHERE client_id=? AND owner_text=1 AND called_at IS NULL AND outcome IS NULL AND kind IN ('job','existing','other') AND started_at>=? AND started_at<? ORDER BY started_at DESC", c.id, from, to);
  return { mon, calls: calls.people, jobs: calls.jobs, missed, quotes, booked, reviews: Math.max(seen, sum("newrev")), answered: sum("review"), asked, work: [...new Set(log.filter(x => ["site", "web", "google"].includes(x.kind) && x.title).map(x => clip(x.title, 60)))], waiting };
}
export const empty = w => !(w.calls || w.missed || w.quotes || w.booked || w.reviews || w.answered || w.asked || w.work.length);

/** The Monday text. */
export function mondayText(c, w, { first = false } = {}) {
  // What pays him comes first.
  const L = [w.booked && `${many(w.booked, "job")} booked`, w.calls && `${many(w.calls, "missed call")} answered${w.jobs ? `, ${w.jobs} asked for a job` : ""}`, w.missed && `${many(w.missed, "missed caller")} texted back`, w.quotes && `${many(w.quotes, "quote request")} from your website`,
    w.reviews && many(w.reviews, "new Google review"), w.answered && `We answered ${many(w.answered, "review")}`, w.asked && `We asked ${many(w.asked, "customer")} for a review`, ...w.work.slice(0, 2)].filter(Boolean);
  const names = w.waiting.slice(0, 3).map(x => x.name && x.callback ? `${x.name} ${pretty(x.callback)}` : x.name || (x.callback ? pretty(x.callback) : "a hidden number")), more = w.waiting.length - names.length;
  return [`${c.sender_name && !/^the /i.test(c.sender_name) ? `Morning ${c.sender_name.split(" ")[0]}. ` : "Good morning. "}Your week with Nitso AI:`, "", ...L, ...(names.length ? ["", `Still need a call back? ${`${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`.replace(/\.$/, "")}. Skip this if you already called.`] : []),
    ...(first ? ["", "You'll get this every Monday. Don't want it, or the review texts? Text QUIET. You'll still get a text for every new job request."] : []),
    ...(c.token ? ["", "See the whole week:", `${SITE}/d/${c.token}?w=${w.mon}`] : [])].join("\n");   // the link stays last, or an iPhone shows it as plain text instead of a card
}
/** The words on the card: his best number. No names, a link can get forwarded. */
export const cardLine = w => `${[w.booked && `${many(w.booked, "job")} booked`, w.jobs && many(w.jobs, "new job request"), w.quotes && many(w.quotes, "quote request"), w.calls && `${many(w.calls, "missed call")} answered`, w.missed && `${many(w.missed, "missed caller")} texted back`, w.reviews && many(w.reviews, "new Google review"), w.answered && `${many(w.answered, "review")} answered`, w.asked && `${many(w.asked, "customer")} asked for a review`, ...w.work].filter(Boolean)[0] || "Your week"}. Tap to see the week.`;

/** Good reviews only. A bad one goes to Peter in Slack, never to the owner as "news". */
export function reviewText(c, L) {
  const r = L[0], who = clip(r.who, 30);
  const said = r.said ? ` "${clip(r.said, 140)}"` : "";
  return `${L.length === 1 ? `New ${r.stars}-star Google review from ${who.replace(/\.$/, "")}.${said}` : `${L.length} new Google reviews, all 4 or 5 stars. From ${who}:${said || ` ${r.stars} stars.`}`}${L.every(x => x.answered) ? " Already answered for you." : ` We'll answer ${L.length === 1 ? "it" : "them"} for you within 24 hours.`}`;
}

/* ---------- sending ---------- */

const peter = db => db.prepare("SELECT close_number, owner_cell, owner_lead_id FROM textback_clients WHERE slug='nitso-test'").first();
// news_to is his own cell. The test shop's "owner" number is our line in Close, where the card on the link doesn't show.
async function toPeter(env, text) { const p = await peter(env.REVIEWS_DB), cell = await get(env.REVIEWS_DB, "news_to"); return p ? sendSms(env, { from: p.close_number, to: cell || p.owner_cell, lead_id: p.owner_lead_id, text }) : { ok: false, detail: "no test number" }; }
/** Claimed before it's sent, so nobody can get the same one twice. A failed one is tried three times, then Peter hears about it. */
async function send(env, c, mode, { k, kind, text }, now) {
  const db = env.REVIEWS_DB; if (mode === "test") k = "test:" + k;
  await db.prepare("INSERT OR IGNORE INTO client_news (k,client_id,kind,text,state,at) VALUES (?,?,?,?,'new',?)").bind(k, c.id, kind, text, now).run();
  if (!(await db.prepare("UPDATE client_news SET state='sending', tries=tries+1, text=? WHERE k=? AND state='new'").bind(text, k).run()).meta?.changes) return false;
  let r; try { r = mode === "test" ? await toPeter(env, `For ${c.business}:\n\n${text}`) : c.owner_lead_id ? await sendSms(env, { from: J(c.answer_cfg).alert_from || c.close_number, to: c.owner_cell, lead_id: c.owner_lead_id, text }) : { ok: false, detail: "no owner lead" }; } catch (e) { r = { ok: false, detail: String(e) }; }
  await db.prepare("UPDATE client_news SET state=CASE WHEN ? THEN 'sent' WHEN tries<3 THEN 'new' ELSE 'failed' END WHERE k=?").bind(r.ok ? 1 : 0, k).run();
  const row = await db.prepare("SELECT state FROM client_news WHERE k=?").bind(k).first();
  if (row.state === "failed") await add(db, { key: "news:" + k, cat: "texts", client_id: c.id, shop: c.business, at: now, title: kind === "week" ? "Their Monday text won't send" : "Their review text won't send", body: text, wait: "Text it to them yourself, then find out why.", due: now });
  if (r.ok && mode === "live") try { const t = await get(db, "slack_token"), s = t && await db.prepare("SELECT channel FROM setups WHERE json_extract(line,'$.slug')=? AND channel LIKE 'C%' LIMIT 1").bind(c.slug).first(); if (s) await slack(t, "chat.postMessage", { channel: s.channel, text: `📨 Sent to them:\n${esc(text).split("\n").map(l => "> " + l).join("\n")}`, unfurl_links: false }); } catch (e) { console.log("news slack", String(e)); }
  return r.ok;
}

/** Every 5 minutes. */
export async function runNews(env, { now = Date.now() } = {}) {
  const db = env.REVIEWS_DB; await ensureFeed(db); await ensureNews(db); const mode = (await get(db, "news_mode")) || "test", out = { mode, weeks: 0, wins: 0 };
  if ((await get(db, "news_sample")) === "1") { await db.prepare("DELETE FROM textback_settings WHERE k='news_sample'").run(); for (const t of await samples(db, now)) await toPeter(env, t); out.sample = true; }
  if (mode !== "test" && mode !== "live") return out;
  // Only shops something is really live for. Our own line and the demo are not clients.
  const L = (await db.prepare("SELECT c.*, d.token, d.joined FROM textback_clients c LEFT JOIN dash d ON d.client_id=c.id WHERE c.enabled=1 AND COALESCE(c.news_off,0)=0 AND (c.answer_mode=2 OR c.review_mode=2) AND c.slug NOT IN ('nitso-test','nitso-desk') AND COALESCE(d.sample,0)=0").all()).results;
  for (const c of L) try {
    const tz = c.tz || "America/Los_Angeles", today = dayOf(now, tz);
    // Mondays from 8 to noon. The late hours are for a morning when something was down.
    if (part(now, tz, { weekday: "short" }) === "Mon" && hourAt(now, tz) >= 8 && hourAt(now, tz) < 12) {
      const mon = shift(today, -7), start = c.joined || String(c.created_at || "").slice(0, 10);
      if (start <= shift(mon, 4)) {   // with us for at least three days of it
        const w = await week(db, c, mon);
        if (empty(w)) await add(db, { key: `quiet:${c.id}:${mon}`, cat: "texts", client_id: c.id, shop: c.business, phone: c.owner_cell, at: now, title: "Nothing to show them for last week", body: "No calls, quotes, reviews or logged work. I didn't text them.", wait: "Call them before they start wondering what they pay for.", due: now });
        else { const first = !(await db.prepare("SELECT 1 FROM client_news WHERE client_id=? AND kind='week' AND state='sent' AND k NOT LIKE 'test:%'").bind(c.id).first()); if (await send(env, c, mode, { k: `week:${c.id}:${mon}`, kind: "week", text: mondayText(c, w, { first }) }, now)) out.weeks++; }
      }
    }
    // At most one win text a day, never at night, and everything new goes in the same one.
    if (c.review_mode === 2 && inHours(now, tz) === now) {
      const k = `win:${c.id}:${today}`, had = await db.prepare("SELECT state FROM client_news WHERE k=?").bind(mode === "test" ? "test:" + k : k).first();
      if (had && had.state !== "new") continue;
      const last = (await db.prepare("SELECT MAX(at) m FROM client_news WHERE client_id=? AND kind='win' AND state='sent' AND k NOT LIKE ?").bind(c.id, mode === "test" ? "win:%" : "test:%").first()).m || 0;
      const G = (await db.prepare("SELECT title, body, state FROM feed WHERE client_id=? AND key LIKE 'g:%' AND state!='old' AND urgent=0 AND at>? AND at>? ORDER BY id DESC LIMIT 20").bind(c.id, last, now - 3 * DAY).all()).results.map(r => { const m = /^New (\d)-star Google review from (.*)$/.exec(r.title) || []; return { stars: Number(m[1]), who: m[2], said: /^No words, just stars/.test(r.body || "") ? "" : r.body, answered: r.state !== "open" }; }).filter(r => r.stars >= 4);
      if (G.length && await send(env, c, mode, { k, kind: "win", text: reviewText(c, G.sort((a, b) => (b.said || "").length - (a.said || "").length)) }, now)) out.wins++;
    }
  } catch (e) { console.log("news", c.id, String(e)); }
  return out;
}

/** QUIET and LOUD, from the owner. Returns what to say back, or null if it's neither. */
export async function quiet(db, client, text) {
  const w = String(text).toLowerCase().replace(/[^a-z]/g, ""); if (w !== "quiet" && w !== "loud") return null;
  await ensureNews(db); await db.prepare("UPDATE textback_clients SET news_off=? WHERE id=?").bind(w === "quiet" ? 1 : 0, client.id).run();
  return w === "quiet" ? "Got it. No more Monday updates or review texts. Job texts keep coming. Text LOUD if you want them back." : "They're back on. Next one comes Monday.";
}

/** Made-up shop, for Peter to read on his own phone. */
export async function samples(db, now = Date.now()) {
  const t = (await db.prepare("SELECT d.token FROM dash d JOIN textback_clients c ON c.id=d.client_id WHERE c.slug='sample-month4'").first())?.token, c = { business: "Summit Plumbing", sender_name: "Mike", token: t && "sample-month4" };
  const mon = shift(dayOf(now, "America/Los_Angeles"), -7 - ((new Date(dayOf(now, "America/Los_Angeles") + "T12:00:00Z").getUTCDay() + 6) % 7)), id = (await db.prepare("SELECT id FROM textback_clients WHERE slug='sample-month4'").first())?.id;
  const real = id ? await week(db, { id }, mon) : null, w = real && !empty(real) ? real : { mon, calls: 9, jobs: 6, missed: 0, quotes: 1, booked: 2, reviews: 3, answered: 4, asked: 5, work: [], waiting: [] };
  return ["Sample, a good review comes in:\n\n" + reviewText(c, [{ stars: 5, who: "Dana K.", said: "Mike showed up the same day and fixed our water heater. Fair price too." }]), "Sample, Monday at 8:\n\n" + mondayText(c, w, { first: true })];
}
