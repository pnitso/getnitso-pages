// Keeps the cold emails (Instantly) and Robert's calls (Close) working as one funnel. Runs every 5 minutes with the rest.
//   email went out        -> the shop in Close gets "Last emailed" and an "Open with" line, so Robert never guesses
//   status changed in Close -> the emails stop: Interested, Customer, Canceled, Bad Fit leave the campaign; Not Interested is blocked too
// The other direction (a "stop" by email marks the shop Not Interested) lives in inbox.js.
// Settings in textback_settings: funnel_mode = off | test | live (test writes down what it would do and changes nothing).
import { API as CLOSE, auth } from "./texting.js";
import { instantly, textPeter, FREE } from "./inbox.js";

export const LAST_EMAILED = "cf_AIIBqTXturi8Q03lQckevmmRsIiBRXJoHfxvFpoxJR5", OPEN_WITH = "cf_fHivCfFPWRH9Zy9udAVj3fY7B9we26gobyGHSKHWPIM";
const PARKED = "21031fdb-649e-4a60-9011-cbcd3a985318"; // Instantly: "DO NOT SEND – said no to Robert, or already talking with us"
const NO = "stat_u80CUeVbgTQp0cLswQANkDKlPuxNn8PKrOe13SzJvUJ";
const STOPS = { [NO]: "Not Interested", stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG: "Interested", stat_qu1RGBLmmxywzxBF05QNLANR9tI9FFbGvKHqQiXw00A: "Customer", stat_OG9SA6W9f30jaCjSPNpnrdgG4CxHe8OouPIxZxO93rq: "Canceled", stat_1oMd283cr8GsLMZkYaTebrdUmYyACGPUh6C1rIhHTxK: "Bad Fit" };
const DAY = 86400000, MAX_SENDS = 5, MAX_STOPS = 3, MAX_TRIES = 6; // small bites: this shares one run with five other jobs

const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const put = (db, k, v) => db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES (?,?)").bind(k, String(v)).run();
export async function ensureFunnel(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS funnel_log (k TEXT PRIMARY KEY, kind TEXT, shop TEXT, email TEXT, lead_id TEXT, result TEXT, mode TEXT, tries INTEGER DEFAULT 0, at INTEGER)").run();
}
export async function closeApi(env, path, body, method) {
  const r = await fetch(CLOSE + path, { method: method || (body ? "POST" : "GET"), headers: auth(env), ...(body ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); if (!r.ok) throw new Error(`Close ${r.status} ${path.split("?")[0]} ${t.slice(0, 120)}`);
  try { return JSON.parse(t); } catch { return {}; }
}
const laDay = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(t));

/** The first thing Robert says to a shop that already has our email. True for every version of the first email. */
export function openWith(p = {}) {
  const who = String(p.reply1Name || "").trim(), named = /^[A-Z][a-zA-Z'’-]+$/.test(who);
  return `"Peter emailed you about ${named ? `${who}'s review` : "one of your Google reviews"}. We wrote a reply for you. Did you get a chance to look?"`;
}

async function markSent(env, e, o) {
  const email = String(e.lead || "").toLowerCase();
  const lead = (await o.close(env, `/lead/?query=${encodeURIComponent(`email_address:"${email}"`)}&_fields=id,name,custom&_limit=1`)).data?.[0];
  if (!lead) return { result: "not in Close" };
  const set = { ["custom." + LAST_EMAILED]: laDay(e.timestamp_email || e.timestamp_created) }, has = lead["custom." + OPEN_WITH] || lead.custom?.["Open with"];
  if (!has) { let p = {}; try { p = (await o.api(env, "/leads/list", { contacts: [email], campaign: e.campaign_id, limit: 1 })).items?.[0]?.payload || {}; } catch {} set["custom." + OPEN_WITH] = openWith(p); }
  if (o.live) await o.close(env, `/lead/${lead.id}/`, set, "PUT");
  return { result: o.live ? "marked" : "would mark", shop: lead.name, lead_id: lead.id };
}

async function stopEmails(env, lead_id, o) {
  const lead = await o.close(env, `/lead/${lead_id}/?_fields=id,name,status_id,contacts`), why = STOPS[lead.status_id];
  if (!why) return { result: "status moved on", shop: lead.name };
  const emails = [...new Set((lead.contacts || []).flatMap(c => (c.emails || []).map(x => String(x.email).toLowerCase())))].slice(0, 3);
  if (!emails.length) return { result: `${why}: no email on file`, shop: lead.name };
  const did = [];
  // Blocking comes first: if anything later fails, the shop still can't be emailed.
  if (lead.status_id === NO) for (const em of emails) {
    const dom = em.split("@")[1] || "", what = !dom || FREE.test(dom) ? em : dom;
    if (o.live) try { await o.api(env, "/block-lists-entries", { bl_value: what }); } catch (e) { if (!/ 409 |already|exist/i.test(String(e))) throw e; }
    did.push(`blocked ${what}`);
  }
  const found = (await o.api(env, "/leads/list", { contacts: emails, in_campaign: true, limit: 20 })).items || [];
  for (const c of new Set(found.map(x => x.campaign).filter(x => x && x !== PARKED))) {
    const ids = found.filter(x => x.campaign === c).map(x => x.id);
    if (o.live) await o.api(env, "/leads/move", { ids, campaign: c, to_campaign_id: PARKED });
    did.push("out of the campaign");
  }
  return { result: `${why}: ${o.live ? "" : "would be "}${did.join(", ") || "wasn't in a campaign"}`, shop: lead.name, email: emails.join(", ") };
}

export async function runFunnel(env, opts = {}) {
  const db = env.REVIEWS_DB, mode = (await get(db, "funnel_mode")) || "off";
  if (mode === "off") return { mode };
  const o = { now: Date.now(), api: instantly, close: closeApi, tell: textPeter, live: mode === "live", ...opts }, out = { mode, sent: 0, stopped: 0 };
  await ensureFunnel(db);
  // In test mode nothing is remembered as done, so switching to live does the real work.
  const done = async k => { const r = await db.prepare("SELECT mode, tries, result FROM funnel_log WHERE k=?").bind(k).first(); return r && (r.mode === "failed" ? r.tries >= MAX_TRIES : r.mode === mode || r.mode === "live"); };
  const log = (k, kind, r) => db.prepare("INSERT OR REPLACE INTO funnel_log (k,kind,shop,email,lead_id,result,mode,tries,at) VALUES (?,?,?,?,?,?,?,0,?)").bind(k, kind, r.shop || null, r.email || null, r.lead_id || null, r.result, mode, o.now).run();
  const fail = async (k, kind, info, err) => {
    await db.prepare("INSERT INTO funnel_log (k,kind,shop,email,lead_id,result,mode,tries,at) VALUES (?,?,NULL,?,?,?,'failed',1,?) ON CONFLICT(k) DO UPDATE SET tries=CASE WHEN mode='failed' THEN tries+1 ELSE 1 END, mode='failed', result=excluded.result, at=excluded.at").bind(k, kind, info.email || null, info.lead_id || null, String(err).slice(0, 200), o.now).run();
    out.error = String(err).slice(0, 160); return (await db.prepare("SELECT tries FROM funnel_log WHERE k=?").bind(k).first())?.tries;
  };

  // Phone first: a no must reach the emails before the next one goes out.
  try {
    const back = new Date(Math.max(+(await get(db, "funnel_from")) || 0, o.now - 21 * DAY)).toISOString();
    const rows = (await o.close(env, `/activity/status_change/lead/?date_created__gte=${encodeURIComponent(back)}&_limit=100&_fields=id,lead_id,new_status_id,date_created`)).data || [];
    for (const s of rows.filter(x => STOPS[x.new_status_id])) {
      if (out.stopped >= MAX_STOPS) break;
      const k = `stop:${s.id}`; if (await done(k)) continue;
      out.stopped++;
      try { await log(k, "stop", { lead_id: s.lead_id, ...(await stopEmails(env, s.lead_id, o)) }); }
      catch (e) { if ((await fail(k, "stop", { lead_id: s.lead_id }, e)) === MAX_TRIES && s.new_status_id === NO && o.live) await o.tell(env, `A shop told Robert no and I can't stop its emails in Instantly. Please block it there: https://app.close.com/lead/${s.lead_id}/`).catch(() => {}); }
    }
  } catch (e) { out.error = String(e).slice(0, 160); }

  try {
    let since = await get(db, "funnel_since"); if (!since) { since = new Date(o.now).toISOString(); await put(db, "funnel_since", since); }
    const tests = ((await get(db, "inbox_test")) || "").toLowerCase().split(",").map(x => x.trim());
    const items = (await o.api(env, `/emails?email_type=sent&sort_order=asc&limit=25&min_timestamp_created=${encodeURIComponent(since)}`)).items || [];
    for (const e of items) {
      const mine = e.campaign_id && e.ue_type === 1 && !tests.includes(String(e.lead || "").toLowerCase()), k = "sent:" + e.id;
      if (mine && !(await done(k))) {
        if (out.sent >= MAX_SENDS) break;
        out.sent++;
        try { await log(k, "sent", { email: e.lead, ...(await markSent(env, e, o)) }); }
        catch (err) { if ((await fail(k, "sent", { email: e.lead }, err)) < MAX_TRIES) break; } // try the same one again next time
      }
      if (o.live) await put(db, "funnel_since", e.timestamp_created);
    }
  } catch (e) { out.error = String(e).slice(0, 160); }
  return out;
}
