// The two follow-ups to "Text me my leaks": one the next day, one on day 4. Each is about one leak their own scan found, so a shop with one leak gets one text and a shop with none gets none.
// The words are written the moment they ask, from that scan. Before each send we look again, and any reply, call, STOP, signup or change of lead status ends it.
// Sends only 9am to 8pm where the shop is. To stop every follow-up at once: textback_settings scan_follow = off.
import { API, auth, sendSms } from "./texting.js";
import { LINE, ensureDesk } from "./desktext.js";
const HOUR = 3600000, DAY = 24 * HOUR, INTERESTED = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG", STOP = " Reply STOP to opt out.";
export const DAY_CAP = 40;

// Where it's texting hours. A state with two time zones, or a place we can't read, has to be in hours in both.
const E = "America/New_York", C = "America/Chicago", M = "America/Denver", P = "America/Los_Angeles", ANY = [E, P];
const ZONES = [[[E], "CT DC DE GA MA MD ME NC NH NJ NY OH PA RI SC VA VT WV"], [[C], "AL AR IA IL LA MN MO MS OK WI"], [[M], "CO MT NM UT WY"], [["America/Phoenix"], "AZ"], [[P], "CA WA"], [[P, M], "NV OR ID"], [[E, C], "FL IN KY MI TN"], [[C, M], "KS ND NE SD TX"], [["America/Anchorage"], "AK"], [["Pacific/Honolulu"], "HI"]];
export const zones = address => { const st = (/,\s*([A-Z]{2})\s+\d{5}/.exec(address || "") || [])[1]; return (st && ZONES.find(z => z[1].split(" ").includes(st))?.[0]) || ANY; };
const hour = (ms, tz) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(ms)));
export function daytime(ms, tzs) {
  let t = ms; for (let i = 0; i < 100; i++) { if (tzs.every(z => { const h = hour(t, z); return h >= 9 && h < 20; })) return t; t = t - (t % (HOUR / 2)) + HOUR / 2; } return ms;
}

const plain = s => String(s || "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim(), bad = x => x?.st === "x" || x?.st === "w";
function site(w, shop) {
  if (!bad(w)) return null;
  const has = re => (w.finds || []).some(f => f.s !== "ok" && re.test(f.t)), see = a => ` Want to see ${a} for ${shop}? The preview is free.`;
  if (w.kind === "none") return `Your Google profile has no website on it, so people looking you up have nowhere to go.${see("one")}`;
  if (w.kind === "social") return `Google sends people looking for you to ${plain(w.host)}, where they see other shops too.${see("your own site")}`;
  if (w.kind === "down") return `Your website didn't open when we tested it. If customers see that too, they call the next shop.${see("a new one")}`;
  if (w.sec > 4) return `Your site took ${w.sec.toFixed(1)} seconds to show up on a phone, and people don't wait.${see("a faster one")}`;
  if (has(/quote form/)) return `We found no quote form on your site. Someone who wants a price at 9 at night leaves, and you never hear about it.${see("a site that has one")}`;
  if (has(/can't be tapped/)) return `We found no phone number on your home page people can tap to call.${see("one they can")}`;
  if (has(/built for phones/)) return `People have to pinch and zoom to read your site on a phone.${see("one built for phones")}`;
  if (w.sec > 2.5) return `Your site took ${w.sec.toFixed(1)} seconds to show up on a phone. Google wants 2.5 or less.${see("a faster one")}`;
  return null;
}
/** Up to two texts, worst leak first: reviews, website, Google profile. */
export function followWords(v, url) {
  const shop = plain(v.name), R = v.R || {}, G = (v.P?.finds || []).find(f => f.s !== "ok"), out = [];
  if (bad(R) && R.no > 0) out.push(`${R.no} of your last ${R.n} reviews at ${shop} ${R.no === 1 ? "has" : "have"} no reply. We already wrote ${R.no === 1 ? "one" : "some"} for you. Copy ${R.no === 1 ? "it" : "them"} free: ${url}`);
  const w = site(v.W, shop); if (w) out.push(w);
  if (bad(v.P) && G && v.P.tips?.length) out.push(`We checked the Google profile for ${shop}. ${plain(G.t)}. ${plain(G.p)} See how to fix it, free: ${url}`);
  return out.slice(0, 2).map((t, i) => (i ? "Peter again. " : "Hi, it's Peter from Nitso AI. ") + t + STOP);
}

export async function ensureFollow(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_follow (cell TEXT PRIMARY KEY, cid TEXT NOT NULL, shop TEXT, lead_id TEXT NOT NULL, contact_id TEXT, texts TEXT NOT NULL, tz TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, next_at INTEGER, state TEXT NOT NULL DEFAULT 'on', why TEXT, at INTEGER NOT NULL)").run();
}
/** One set per cell, ever. Scanning another shop before the first follow-up goes out moves the set to that shop; after that, nothing new. */
export async function plan(db, { cell, v, address, url, who, now }) {
  await ensureFollow(db); const texts = followWords(v, url); if (!texts.length || !who?.lead_id) return false;
  const tz = zones(address);
  return !!(await db.prepare(`INSERT INTO scan_follow (cell, cid, shop, lead_id, contact_id, texts, tz, next_at, at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
    ON CONFLICT(cell) DO UPDATE SET cid=?2, shop=?3, lead_id=?4, contact_id=?5, texts=?6, tz=?7, next_at=?8, at=?9 WHERE scan_follow.sent=0 AND scan_follow.state='on'`)
    .bind(cell, String(v.cid), v.name, who.lead_id, who.contact_id || null, JSON.stringify(texts), tz.join(","), daytime(now + 16 * HOUR, tz), now).run()).meta?.changes;
}

// Why we shouldn't text them, or null. Anything we can't check throws, and we wait instead of guessing.
async function reason(env, r, f) {
  const db = env.REVIEWS_DB;
  if (await db.prepare("SELECT 1 FROM desk_texts WHERE phone=? AND dir='in' AND at>=?").bind(r.cell, r.at).first()) return "they texted back";
  if ((await db.prepare("SELECT paused_until p FROM desk_people WHERE phone=?").bind(r.cell).first())?.p > Date.now()) return "paused";
  try { if (await db.prepare("SELECT 1 FROM setups WHERE phone=?").bind(r.cell).first()) return "signed up"; } catch (e) { if (!/no such table/i.test(String(e))) throw e; }
  const read = async p => { const x = await f(API + p, { headers: auth(env) }); if (!x.ok) throw new Error(`Close ${x.status}`); return x.json(); };
  const lead = await read(`/lead/${r.lead_id}/?_fields=status_id`); if (lead.status_id !== INTERESTED) return "lead moved on in Close";
  const since = encodeURIComponent(new Date(r.at).toISOString()), q = `?lead_id=${r.lead_id}&date_created__gt=${since}&_limit=50`;
  if ((await read(`/activity/sms/${q}&_fields=direction`)).data.some(x => x.direction === "inbound")) return "they texted back";
  if ((await read(`/activity/call/${q}&_fields=direction,duration`)).data.some(x => x.direction === "inbound" || x.duration >= 30)) return "they've been on the phone with us";
  return null;
}

/** Every 5 minutes. */
export async function runFollow(env, { now = Date.now(), sms = sendSms, f = fetch, limit = 10 } = {}) {
  const db = env.REVIEWS_DB, out = { due: 0, sent: 0, stopped: 0, waiting: 0, failed: 0 }; await ensureFollow(db); await ensureDesk(db);
  if ((await db.prepare("SELECT v FROM textback_settings WHERE k='scan_follow'").first())?.v === "off") return { off: true };
  const { results } = await db.prepare("SELECT * FROM scan_follow WHERE state='on' AND next_at<=? ORDER BY next_at LIMIT ?").bind(now, limit).all(); out.due = results.length;
  for (const r of results) {
    const tz = r.tz.split(","), ok = daytime(now, tz), later = t => db.prepare("UPDATE scan_follow SET next_at=? WHERE cell=?").bind(daytime(t, tz), r.cell).run();
    let why; try { why = await reason(env, r, f); } catch (e) { console.log("scan follow", String(e)); await later(now + HOUR); await db.prepare("UPDATE scan_follow SET why=? WHERE cell=?").bind("couldn't check: " + String(e).slice(0, 120), r.cell).run(); out.waiting++; continue; }
    if (why) { await db.prepare("UPDATE scan_follow SET state='stopped', why=?, next_at=NULL WHERE cell=?").bind(why, r.cell).run(); out.stopped++; continue; }
    if (ok !== now) { await later(now); out.waiting++; continue; }
    if (((await db.prepare("SELECT COUNT(*) n FROM desk_texts WHERE kind='scan follow' AND at>?").bind(now - DAY).first())?.n || 0) >= DAY_CAP) { await later(now + HOUR); out.waiting++; continue; }
    const texts = JSON.parse(r.texts), text = texts[r.sent], last = r.sent + 1 >= texts.length, next = last ? null : daytime(Math.max(r.at + 4 * DAY, now + 2 * DAY), tz);
    // Claim it first, so a crash or two runs at once can never text someone twice.
    if (!(await db.prepare("UPDATE scan_follow SET sent=sent+1, next_at=?, state=? WHERE cell=? AND sent=? AND state='on'").bind(next, last ? "done" : "on", r.cell, r.sent).run()).meta?.changes) continue;
    let x; try { x = await sms(env, { from: LINE, to: r.cell, text, lead_id: r.lead_id, contact_id: r.contact_id }); } catch (e) { x = { ok: false, detail: String(e), unsure: true }; }
    if (x.ok) { out.sent++; await db.prepare("INSERT INTO desk_texts (phone, dir, text, kind, at) VALUES (?,'out',?,'scan follow',?)").bind(r.cell, text, now).run(); continue; }
    // Close said no: try again in 2 hours, three times at most. No answer at all may mean it went out, so that one is never sent again.
    out.failed++; const over = x.unsure || r.fails >= 2;
    await db.prepare("UPDATE scan_follow SET fails=fails+1, sent=?, state=?, next_at=?, why=? WHERE cell=?").bind(over ? r.sent + 1 : r.sent, over ? "failed" : "on", over ? null : daytime(now + 2 * HOUR, tz), String(x.detail).slice(0, 200), r.cell).run();
  }
  return out;
}
