// A new customer's setup, from "paid" to day 30. One row per customer. He sees it at getnitso.com/setup/<token>,
// we see the same list in his own private Slack channel (functions/_lib/slack.js). Ticking a step in one shows in the other.
// Nothing here ever writes to a customer by itself: messages wait in Slack until Peter taps Send.
import { ensureTables, e164 } from "./texting.js";
import { newToken } from "./reviewtexts.js";

export const DAY = 86400000, TZ = "America/Los_Angeles";
export const PLANS = {
  master: { name: "Master Plan", price: 397, trial: 14, link: "plink_1UpHJVJjudMz6Unq1ix847L3" },
  calls: { name: "Missed calls", price: 149, trial: 14, link: "plink_1UpIEDJjudMz6Unq7MJHgOtJ" },
  reviews: { name: "Reviews", price: 99, trial: 14, link: "plink_1UnkKeJjudMz6Unqn5mevPzH" },
  website: { name: "Website", price: 199, trial: 0, link: "plink_1Up1M2JjudMz6Unq1yNNlYvw" },
};
export const planOf = link => Object.keys(PLANS).find(k => PLANS[k].link === link) || null;
const M = "master", R = "reviews", C = "calls", W = "website";
// who: you = the customer does it, us = we do it and he sees it, in = only we see it.  after: the clock starts when that step is done.
export const STEPS = [
  { k: "form", who: "you", on: [M, C, W], days: 1, t: "Fill in your setup form", d: "About 5 minutes. Everything we build comes from your answers.", s: "Setup form" },
  { k: "google", who: "you", on: [M, R], days: 1, t: "Let us into your Google profile", d: "So we can answer your reviews. You stay the owner, and you can remove us any time.", s: "Google Manager access" },
  { k: "forward", who: "you", on: [M, C], after: "line", days: 1, t: "Forward the calls you miss", d: "One short code on your phone. We’ll text it to you once your line is tested.", s: "Call forwarding on" },
  { k: "hello", who: "in", on: [M, R, C, W], days: 0, s: "Text or call to say hi" },
  { k: "close", who: "in", on: [M, R, C, W], days: 0, s: "Check Stripe, set the Close lead to Customer" },
  { k: "line", who: "us", on: [M, C], after: "form", days: 2, t: "Set up and test your call line", s: "Set up their call line and test it" },
  { k: "dash", who: "us", on: [M, C], after: "form", days: 2, t: "Turn on your live dashboard", s: "Make their live dashboard and send the link" },
  { k: "replies", who: "us", on: [M, R], after: "google", days: 1, t: "Start answering your reviews", s: "First win: answer every new review and start on the newest 20" },
  { k: "asks", who: "us", on: [M, R], after: "google", days: 5, t: "Turn on review texts to your customers", s: "Turn on review texts (test mode first, then live)" },
  { k: "site", who: "us", on: [M, W], after: "form", days: 7, t: "Put your new website live", s: "Build the site and put it live" },
  { k: "profile", who: "us", on: [M, R], after: "google", days: 7, t: "Fix up your Google profile", s: "Google profile: categories, services, hours, photos, description" },
  { k: "past", who: "in", on: [M, R], after: "google", days: 10, s: "Email past customers for reviews, if they said yes to it" },
  { k: "lists", who: "us", on: [M], after: "form", days: 14, t: "Get you listed on Apple Maps, Yelp and Bing", s: "List them on Apple Maps, Yelp and Bing" },
];
// The messages, in Peter's words. Each one shows up in Slack on its day, ready to send, change or skip.
export const NOTES = [
  { k: "welcome", on: [M, R, C, W], days: 0, name: "Welcome email", mail: true },
  { k: "form1", on: [M, C, W], days: 1, name: "Setup form reminder", mail: true, unless: "form" },
  { k: "code", on: [M, C], days: null, name: "Call forwarding code", unless: "forward" },
  { k: "day3", on: [M, R, C, W], days: 3, name: "Day 3 update" },
  { k: "day7", on: [M, R, C, W], days: 7, name: "Day 7 check-in" },
  { k: "day12", on: [M, R, C], days: 12, name: "Day 12 recap, before the first charge" },
  { k: "day30", on: [M, R, C, W], days: 30, name: "Day 30 review" },
];
export const stepsFor = c => STEPS.filter(s => s.on.includes(c.plan) && !(s.k === "past" && c.past === 0));   // said no to emailing past customers: no such step
export const notesFor = plan => NOTES.filter(s => s.on.includes(plan));

export async function ensureSetups(db) {
  await ensureTables(db);
  await db.prepare(`CREATE TABLE IF NOT EXISTS setups (
    id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, key TEXT UNIQUE NOT NULL, plan TEXT NOT NULL, shop TEXT, first TEXT, phone TEXT, email TEXT,
    lead_id TEXT, form_id INTEGER, paid INTEGER NOT NULL DEFAULT 0, consent INTEGER NOT NULL DEFAULT 0, started INTEGER NOT NULL,
    done TEXT NOT NULL DEFAULT '{}', claims TEXT NOT NULL DEFAULT '{}', notes TEXT NOT NULL DEFAULT '{}', drafts TEXT NOT NULL DEFAULT '{}', code TEXT, past INTEGER, sub TEXT, channel TEXT, list_ts TEXT, over INTEGER NOT NULL DEFAULT 0)`).run();
  const have = new Set((await db.prepare("PRAGMA table_info(setups)").all()).results.map(c => c.name));
  for (const [k, t] of [["line", "TEXT"], ["line_busy", "INTEGER"]]) if (!have.has(k)) try { await db.prepare(`ALTER TABLE setups ADD COLUMN ${k} ${t}`).run(); } catch {}   // two at once: the other one added it
  // over: 1 = finished, 2 = a form with no payment behind it, waiting for Peter to say it's real, 3 = canceled
}
const J = s => { try { return JSON.parse(s) || {}; } catch { return {}; } };
export const load = r => r && { ...r, done: J(r.done), claims: J(r.claims), notes: J(r.notes), drafts: J(r.drafts) };
export const bySetup = async (db, token) => /^[a-z0-9]{24}$/.test(token || "") ? load(await db.prepare("SELECT * FROM setups WHERE token=?").bind(token).first()) : null;

/** Checkout finished, or the form came in. Whichever is first makes the row, the other one fills it in. */
export async function upsert(db, x, now = Date.now()) {
  await ensureSetups(db);
  const phone = e164(x.phone), email = String(x.email || "").trim().toLowerCase() || null, plan = PLANS[x.plan] ? x.plan : W;
  const key = /^cs_[A-Za-z0-9_]+$/.test(x.checkout || "") ? x.checkout : null;
  let row = key && await db.prepare("SELECT * FROM setups WHERE key=?").bind(key).first();
  // No checkout on the form (he opened it from a text): match the same person on the same plan, but only a setup that has no form yet.
  if (!row && !key) row = await db.prepare("SELECT * FROM setups WHERE over=0 AND form_id IS NULL AND ((lead_id IS NOT NULL AND lead_id=?) OR (phone IS NOT NULL AND phone=?) OR (email IS NOT NULL AND email=?)) ORDER BY id DESC LIMIT 1").bind(x.lead_id || "", phone || "", email || "").first();
  if (!row) {
    await db.prepare("INSERT OR IGNORE INTO setups (token,key,plan,started,over) VALUES (?,?,?,?,?)").bind(newToken(24), key || `form:${x.form_id}`, plan, now, x.paid ? 0 : 2).run();
    row = await db.prepare("SELECT * FROM setups WHERE key=?").bind(key || `form:${x.form_id}`).first();
    if (!row) return null;
  }
  // What he typed on our form beats what he typed at checkout, as long as the form came straight from that checkout.
  const f = !!x.form_id && !!key, pick = (a, b) => (f ? a || b : b || a) || null;
  await db.prepare("UPDATE setups SET shop=?, first=?, phone=?, email=?, lead_id=COALESCE(?,lead_id), form_id=COALESCE(?,form_id), paid=MAX(paid,?), over=CASE WHEN ?=1 AND over=2 THEN 0 ELSE over END, consent=MAX(consent,?), past=COALESCE(?,past), sub=COALESCE(?,sub) WHERE id=?")
    .bind(pick(x.shop, row.shop), pick(x.first, row.first), pick(phone, row.phone), pick(email, row.email), x.lead_id || null, x.form_id || null, x.paid ? 1 : 0, x.paid ? 1 : 0, x.consent ? 1 : 0, x.past === undefined ? null : x.past ? 1 : 0, x.sub || null, row.id).run();
  if (x.form_id) await tick(db, row.id, "form", true, now);
  return load(await db.prepare("SELECT * FROM setups WHERE id=?").bind(row.id).first());
}
const okStep = k => STEPS.some(s => s.k === k);
export async function tick(db, id, k, on, now = Date.now()) {
  if (!okStep(k)) return false;
  await db.prepare(on ? `UPDATE setups SET done=json_set(done,'$.${k}',?) WHERE id=?` : `UPDATE setups SET done=json_remove(done,'$.${k}'), claims=json_remove(claims,'$.${k}') WHERE id=?`).bind(...(on ? [now, id] : [id])).run();
  return true;
}
/** He says he did it. We still check before it counts. */
export async function claim(db, s, k, now = Date.now()) {
  if (!["google", "forward"].includes(k) || !stepsFor(s).some(x => x.k === k) || s.done[k] || s.claims[k]) return false;
  return !!(await db.prepare(`UPDATE setups SET claims=json_set(claims,'$.${k}',?) WHERE id=? AND json_extract(claims,'$.${k}') IS NULL`).bind(now, s.id).run()).meta?.changes;
}
/** The code they dial to send us the calls they miss. Their step opens once it's saved. */
export const okCode = c => /^[*#0-9(+][*#0-9 ()+-]{3,39}$/.test(c || "");
export const saveCode = (db, id, c) => db.prepare("UPDATE setups SET code=? WHERE id=?").bind(c, id).run();
export const cancel = (db, id) => db.prepare("UPDATE setups SET over=3 WHERE id=?").bind(id).run();
/** What Peter saw is what gets sent, even if something is ticked in between. */
export const keep = (db, id, k, m) => db.prepare("UPDATE setups SET drafts=json_set(drafts,?,json(?)) WHERE id=?").bind("$." + k, JSON.stringify(m), id).run();
/** Marks a message so it can only ever be offered, or sent, once. Returns false if someone got there first. */
export async function mark(db, id, k, from, to) {
  if (!NOTES.some(n => n.k === k)) return false;
  return !!(await db.prepare(`UPDATE setups SET notes=json_set(notes,'$.${k}',?) WHERE id=? AND COALESCE(json_extract(notes,'$.${k}'),'')=?`).bind(to, id, from || "").run()).meta?.changes;
}

export const day = (ms, long) => new Date(ms).toLocaleDateString("en-US", { timeZone: TZ, weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric" });
export const ymd = ms => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
export const dueAt = (s, st) => { const from = st.after ? s.done[st.after] : s.started; return from ? from + st.days * DAY : null; };
/** Can they do this one yet? Forwarding also needs its code. */
export const open = (s, x) => !(x.after && !s.done[x.after]) && !(x.k === "forward" && !s.code);
export const chargeAt = s => PLANS[s.plan].trial && s.paid ? s.started + PLANS[s.plan].trial * DAY : null;
export const link = s => `https://getnitso.com/setup/${s.token}`;
export const formLink = s => `https://getnitso.com/onboarding/?${s.plan === W ? "" : `plan=${s.plan}&`}${s.key.startsWith("cs_") ? `s=${s.key}` : ""}`.replace(/[?&]$/, "");
const low = t => t[0].toLowerCase() + t.slice(1);
const listing = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);

const DID = { line: "set up and tested your call line", dash: "turned on your live dashboard", replies: "started answering your reviews", asks: "turned on review texts to your customers", site: "put your new website live", profile: "fixed up your Google profile", lists: "got you listed on Apple Maps, Yelp and Bing" };
const NEED = { form: "your setup form", google: "access to your Google profile", forward: "call forwarding turned on" }, FIRST = { google: "letting us into your Google profile", forward: "turning on call forwarding" };
const MANAGE = "https://billing.stripe.com/p/login/eVq9AU6yZ67U6kW23zdAk00";
const texts = s => { try { const n = JSON.parse(s.line || "{}").texts; return n ? `(${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8)}` : null; } catch { return null; } };
export function write(s, k, now = Date.now()) {
  const hi = `Hi ${s.first || "there"}`, p = PLANS[s.plan], st = stepsFor(s), charge = chargeAt(s), url = link(s);
  const did = st.filter(x => x.who === "us" && s.done[x.k]).map(x => DID[x.k]), need = st.filter(x => x.who === "you" && !s.done[x.k] && !s.claims[x.k] && open(s, x)).map(x => x.k);
  const next = st.filter(x => x.who === "us" && !s.done[x.k] && dueAt(s, x)).sort((a, b) => dueAt(s, a) - dueAt(s, b))[0];
  const sofar = did.length ? `So far we’ve ${listing(did)}.` : "", ask = need.length ? `${["", "The one thing", "Two things", "Three things"][need.length]} I need from you: ${listing(need.map(k => NEED[k]))}.` : "";
  const T = {
    welcome: [`${hi},`, `It’s Peter. Thanks for trusting us with ${s.shop || "your shop"}.`, `This is your setup page. It shows what I need from you, what we’re doing, and the date for each: ${url}`,
      st.some(x => x.k === "form") && !s.done.form ? `Start with the setup form. It takes about 5 minutes: ${formLink(s)}` : need.length ? `Start by ${FIRST[need[0]]}. The steps are on that page.` : "",
      charge ? `You won’t be charged until ${day(charge, true)}.` : "", "Questions? Text or call me at (425) 732-8729.", "Peter\nNitso AI"],
    form1: [`${hi},`, `I’m ready to start on ${s.shop || "your setup"}. I just need your setup form first. It takes about 5 minutes: ${formLink(s)}`, "Would it be easier to answer the questions by phone? Tell me when’s good and I’ll call you.", "Peter\nNitso AI\n(425) 732-8729"],
    code: [`${hi}, Peter from Nitso AI. Your call line is tested and ready.`, /[*#]/.test(s.code || "") ? `From your business phone, dial ${s.code} and press call. That sends us the calls you miss. On an iPhone, turn off Live Voicemail first (Settings, Phone, Live Voicemail).` : `In your phone system’s settings, send the calls you miss to ${s.code}. Stuck? Tell me which system you use and I’ll walk you through it.`, texts(s) ? `Your job texts will come from ${texts(s)}, so save that number.` : "", `Then tap “I turned it on” here: ${url}`],
    day3: [`${hi}, Peter from Nitso AI. Quick day 3 update.`, sofar, next ? ymd(dueAt(s, next)) < ymd(now) ? `Next up: ${low(next.t)}. We’re on it now.` : `Next up: ${low(next.t)}, by ${day(dueAt(s, next))}.` : "", ask, `It’s all here: ${url}`],
    day7: [`${hi}, Peter from Nitso AI. You’re one week in.`, sofar, ask, "How’s it going so far? Anything you expected that you’re not seeing? Just text me back."],
    day12: [`${hi}, Peter from Nitso AI. You’re 12 days in.`, sofar, `It’s all here: ${url}`, charge ? `Your ${p.name.replace(/ Plan$/, "")} plan continues at $${p.price} on ${day(charge)}. Nothing to do. Not for you? Cancel here before then and pay nothing: ${MANAGE}` : ""],
    day30: [`${hi}, Peter from Nitso AI. It’s been 30 days.`, sofar, "What’s working, and what do you want more of next month? Tell me and I’ll plan it around that."],
  }[k].filter(Boolean);
  const mail = NOTES.find(n => n.k === k).mail || !s.consent || !s.phone;
  if (mail && !NOTES.find(n => n.k === k).mail) T.push("Peter\nNitso AI\n(425) 732-8729");
  const subject = { welcome: "You’re in. Here’s what happens next", form1: "Your setup form", code: "Your call forwarding code", day3: "Your day 3 update", day7: "One week in", day12: "Your first 12 days", day30: "Your first 30 days" }[k];
  return { mail, subject, text: T.join(mail ? "\n\n" : " "), to: mail ? s.email : s.phone };
}
/** Messages whose day has come and that nobody has been shown yet. An old one is dropped, never sent late. */
export const dueNotes = (s, now = Date.now()) => notesFor(s.plan).filter(n => { if (n.days === null) return false; const at = s.started + n.days * DAY; return !s.notes[n.k] && now >= at && now < at + 3 * DAY && !(n.unless && s.done[n.unless]); });
export function late(s, now = Date.now()) {
  return stepsFor(s).filter(x => !s.done[x.k]).map(x => ({ ...x, at: dueAt(s, x) })).filter(x => x.at && ymd(x.at) <= ymd(now)).map(x => ({ ...x, late: ymd(x.at) < ymd(now) }));
}
/** A made-up shop, for showing the page. Never saved, never written to. */
export const sample = (now = Date.now()) => ({ id: 0, sample: true, token: "sample", key: "sample", plan: M, shop: "Summit Plumbing", first: "Mike", phone: "+12065550123", email: "mike@example.com", paid: 1, consent: 1, started: now - 3 * DAY,
  done: { form: now - 3 * DAY + 36e5, google: now - 2 * DAY, close: now - 3 * DAY, hello: now - 3 * DAY, replies: now - 2 * DAY + 72e5, line: now - DAY, dash: now - DAY }, claims: {}, notes: { welcome: "sent" }, drafts: {}, code: "*71 253 555 0100", past: 1, over: 0 });
