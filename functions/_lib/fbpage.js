// Robert gets a shop's voicemail. A few minutes later its Facebook page is in Peter's private Slack channel #facebook-messages with the
// owner's name and a message to paste, with that shop's own scan link in it. Peter sends every message himself. Nothing here talks to Facebook.
// He taps "I sent it" on the card, and "They replied" when they do. Both are noted in Close, and each wording (A, B, C) is counted so we learn which works.
//   fb_mode = off | live      fb_room = the channel, made the first time
// Runs every 5 minutes with everything else. One shop, one time, ever.
import { API, auth, ensureTables } from "./texting.js";
import { isVoicemail, isSite, siteLink, goRecord, newCode } from "./vmail.js";
import { ensure as ensureScan, put, dfs, spent, DAY_CAP } from "./scan.js";
import { slack, set, esc, ME } from "./slack.js";

const ROBERT = "user_04rrk0U9JNvuaALGrHbCvM6Hx7BxdjjvN7IMbm0o4wH", MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, BACK = 26 * HOUR, WAIT = 3 * MIN, EACH = 2;   // two shops a run: Cloudflare caps how many lookups one run can make
const OPEN = new Set(["Potential", "Contacted", "Opened Site (Warm)"]);   // never anyone who's interested, said no, or is a client
const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const read = async (env, path) => { const r = await fetch(API + path, { headers: auth(env) }); if (!r.ok) throw new Error(`Close ${r.status}`); return r.json(); };
export async function ensure(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS fb_posts (lead_id TEXT PRIMARY KEY, shop TEXT, page TEXT, sure INTEGER, name TEXT, state TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)").run();
  const have = new Set((await db.prepare("SELECT name FROM pragma_table_info('fb_posts')").all()).results.map(c => c.name));
  for (const [c, t] of [["card", "TEXT"], ["ch", "TEXT"], ["ts", "TEXT"], ["v", "TEXT"], ["sent_at", "INTEGER"], ["replied_at", "INTEGER"], ["note", "TEXT"], ["why", "TEXT"]]) if (!have.has(c)) await db.prepare(`ALTER TABLE fb_posts ADD COLUMN ${c} ${t}`).run();
}
const button = (text, action_id, value, style) => ({ type: "button", text: { type: "plain_text", text }, action_id, value, ...(style ? { style } : {}) });
/** The card with its buttons, as it should look right now. */
export function cardBlocks(r, score = "") {
  const small = t => ({ type: "context", elements: [{ type: "mrkdwn", text: t }] }), head = { type: "section", text: { type: "mrkdwn", text: r.card } };
  if (!r.sent_at) return [head, { type: "actions", elements: [button("I sent it", "fbsent", r.lead_id, "primary")] }];
  return [head, small(`${r.replied_at ? "💬 *They replied.*" : "✅ *Sent.*"}${score ? " " + score : ""}`), { type: "actions", elements: [...(r.replied_at ? [] : [button("They replied", "fbreplied", r.lead_id, "primary")]), button("Undo", "fbundo", r.lead_id)] }];
}
export async function score(db, v) { const r = await db.prepare("SELECT COUNT(*) n, SUM(replied_at IS NOT NULL) y FROM fb_posts WHERE v=? AND sent_at IS NOT NULL").bind(v).first(); return v ? `Wording ${v} so far: ${r.n} sent, ${r.y || 0} replied.` : ""; }
/** Peter tapped a button. Safe to tap twice. */
export async function tapFb(env, t, a, now = Date.now()) {
  const db = env.REVIEWS_DB, id = String(a.value || ""), one = () => db.prepare("SELECT * FROM fb_posts WHERE lead_id=?").bind(id).first(); let r = await one(); if (!r?.ts) return;
  const note = async text => { try { const x = await fetch(`${API}/activity/note/`, { method: "POST", headers: auth(env), body: JSON.stringify({ lead_id: id, note: text }) }); return x.ok ? (await x.json()).id : null; } catch { return null; } };
  const drop = async n => { if (/^acti_/.test(n || "")) try { await fetch(`${API}/activity/note/${n}/`, { method: "DELETE", headers: auth(env) }); } catch {} };
  const did = async (q, ...b) => !!(await db.prepare(q).bind(...b).run()).meta?.changes;
  if (a.action_id === "fbsent" && await did("UPDATE fb_posts SET sent_at=? WHERE lead_id=? AND sent_at IS NULL", now, id)) { const n = await note(`Peter messaged them on Facebook (wording ${r.v || "?"}). ${r.page}`); await db.prepare("UPDATE fb_posts SET note=? WHERE lead_id=?").bind(n, id).run(); }
  if (a.action_id === "fbreplied" && await did("UPDATE fb_posts SET replied_at=? WHERE lead_id=? AND sent_at IS NOT NULL AND replied_at IS NULL", now, id)) { const n = await note("They replied to Peter on Facebook."); await db.prepare("UPDATE fb_posts SET note=COALESCE(note,'')||','||? WHERE lead_id=?").bind(n || "", id).run(); }
  if (a.action_id === "fbundo") { const L = String(r.note || "").split(","); if (r.replied_at) { if (await did("UPDATE fb_posts SET replied_at=NULL, note=? WHERE lead_id=? AND replied_at IS NOT NULL", L[0], id)) await drop(L[1]); } else if (await did("UPDATE fb_posts SET sent_at=NULL, note=NULL WHERE lead_id=? AND sent_at IS NOT NULL", id)) await drop(L[0]); }
  r = await one(); return slack(t, "chat.update", { channel: r.ch, ts: r.ts, text: r.card, blocks: cardBlocks(r, await score(db, r.v)), unfurl_links: false, unfurl_media: false });
}

/** A business page's address, cleaned up. Posts, groups, share buttons and the like are not a page. */
const NOT = /^(fb-answers|sharer|share|share\.php|sharer\.php|plugins|tr|dialog|groups|events|marketplace|watch|reel|reels|photo|photo\.php|photos|story\.php|permalink\.php|hashtag|login|login\.php|help|policies|policy\.php|privacy|business|legal|terms\.php|search|public|media|v\d.*|2008|wix|squarespace|wordpress|godaddy|canva|yourpage|profile|home\.php)$/i;
export function pageUrl(u) {
  let x; try { x = new URL(String(u).replace(/&amp;/g, "&")); } catch { return null; }
  if (!/(^|\.)(facebook|fb)\.com$/i.test(x.hostname)) return null;
  const p = x.pathname.split("/").filter(Boolean), at = "https://www.facebook.com/"; if (!p.length) return null;
  if (/^profile\.php$/i.test(p[0])) { const id = x.searchParams.get("id"); return /^\d{5,}$/.test(id || "") ? `${at}profile.php?id=${id}` : null; }
  if (/^(p|people|pages)$/i.test(p[0])) return p[1] && !/^category$/i.test(p[1]) ? at + p.slice(0, p[0] === "p" ? 2 : 3).join("/") : null;
  return NOT.test(p[0]) || !/^[\w.%-]{3,}$/.test(p[0]) ? null : at + p[0];
}
/** The page the shop links to on its own website. */
export const fromSite = html => { for (const m of String(html || "").matchAll(/https?:(?:\\?\/){2}(?:[\w-]+\.)?(?:facebook|fb)\.com(?:\\?\/)[^"'\s<>)]+/gi)) { const u = pageUrl(m[0].replace(/\\\//g, "/")); if (u) return u; } return null; };
const FILLER = new Set(["and", "the", "llc", "inc", "co", "of", "service", "services", "company", "corp"]);
const words = s => String(s || "").toLowerCase().replace(/&/g, " ").replace(/['’.]/g, "").split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w));
/** The page Google shows for the shop. Its phone number on the page plus most of its name is best. Without the phone, every word of the name has to be there
 *  plus its town or state, or it could be another shop with the same name. Somebody's own profile is never the shop's page. */
export function fromGoogle(items, { name, city, state, phones = [], host = "" }) {
  const need = words(name); if (!need.length) return null; let second = null;
  for (const i of items || []) {
    if (i?.type !== "organic") continue; const u = pageUrl(i.url); if (!u) continue;
    const title = String(i.title || ""), about = String(i.description || ""); if (/\b(Lives in|Works at|Went to)\b/.test(about)) continue;
    const t = [...words(title), ...words(u.slice(25))], flat = t.join(""), all = `${title} ${about}`, hits = need.filter(w => t.includes(w)).length;
    const stem = host.split(".")[0]; if (stem.length > 5 && u.slice(25).toLowerCase().replace(/[^a-z0-9]/g, "") === stem.replace(/[^a-z0-9]/g, "")) return u;   // facebook.com/tandjcompanies and tandjcompanies.com
    if (phones.some(p => all.replace(/\D/g, " ").replace(/ +/g, "").includes(p)) && hits >= Math.max(1, Math.ceil(need.length / 2))) return u;
    if (second || (hits < need.length && !flat.includes(need.join("")))) continue;
    if ((city && all.toLowerCase().includes(city.toLowerCase())) || (state && new RegExp(`\\b${state}\\b`).test(all))) second = u;
  }
  return second;
}
/** Google often gives its own redirect link instead of the page's address. This follows it for the few results that look like the shop. */
export async function realUrls(items, name) {
  const need = words(name), out = [];
  for (const i of items || []) {
    if (!/^https?:\/\/(www\.)?google\.com\/(goto|url)\?/.test(i?.url || "")) { out.push(i); continue; }
    const t = words(`${i.title || ""}`); if (out.filter(x => x.was).length >= 2 || need.filter(w => t.includes(w)).length < Math.max(1, Math.ceil(need.length / 2))) { out.push({ ...i, url: "" }); continue; }
    let u = i.url.replace("//google.com", "//www.google.com"); try { for (let hop = 0; hop < 4 && /google\.com\/(goto|url)\?/.test(u); hop++) {
      const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" } }), to = r.headers.get("location");
      u = to ? new URL(to, u).href : (/https?:\/\/[\w.-]*facebook\.com\/[^"'<>\\\s]+/.exec(await r.text()) || [])[0] || `status ${r.status}`; } } catch (e) { u = String(e).slice(0, 60); }
    out.push({ ...i, was: 1, url: u });
  }
  return out;
}
/** "Scott Ware. Owner/Electrician at S&S Electric" is how some of them say who owns it. Only the name is used. */
export function ownerIn(items, name) {
  const need = words(name).join(" ");
  for (const i of items || []) { const m = /\b(?:Owner|Founder|President)\b[^;·|]{0,30}? at ([^;·|]+)/.exec(String(i?.description || "")); if (!m || !need || !words(m[1]).join(" ").startsWith(need)) continue;
    const n = /^([A-Z][a-z]+ [A-Z][A-Za-z'-]+)(?:$| *[(|·@-])/.exec(String(i.title || "")); if (n) return n[1]; }
  return "";
}
/** "Yeah, this is Rich from Holderbaum's" is how we learn it's Rich. */
export function greeter(text) {
  const m = /\b(?:[Tt]his is|[Mm]y name is|[Yy]ou(?:'ve| have)? reach(?:ed)?|[Ii]t's)\s+([A-Z][a-z]{2,})(?:\s+([A-Z][a-z]+))?\s+(?:with|from|at|of|over at)\b/.exec(String(text || ""));
  return m && !/^(The|Our|Your|Team|Office|Voice|Mail|Customer|Service)$/.test(m[1]) ? m[1] : "";
}
const person = n => { const s = String(n || "").trim(); return !s || /owner|manager|office|admin|info|team|@|\d/i.test(s) ? "" : s; };

/** The first message: a question and no link. Facebook blocked Peter on Dec 29 after 10 messages with links in 9 minutes. Four ways to say it, D, E, F and G
 *  (A, B and C were the ones with a link), so he isn't pasting the same words into every page. */
export function words3({ shop, name, site, when, n = 0 }) {
  const hi = `Hi${name ? " " + name.split(/\s+/)[0] : ""}`;
  if (site) return `${hi}, Peter from Nitso AI. Not a job request.\n\nRobert on my team called ${shop} on ${when} and got your voicemail. We built you a website, and it's free to look at. Want me to send it over?`;
  return [
    `${hi}, Peter from Nitso AI. Not a job request.\n\nRobert on my team called ${shop} on ${when} and got your voicemail. Could you take on a few more jobs a month, or are you booked out?`,
    `${hi}, it's Peter with Nitso AI. This isn't a job, so no rush.\n\nWe called ${shop} on ${when} and got voicemail. Who picks up the phone when you're out on a job?`,
    `${hi}, I'm Peter from Nitso AI. Heads up, this isn't a job request.\n\nWe have a free check that shows where ${shop} could be getting more jobs. Want me to send it over?`,
    // G is Peter's own opener, and the number is the demo line. A phone number isn't a link.
    `Hey${name ? " " + name.split(/\s+/)[0] : ""}, skipping the part where I pretend to love your page.\n\nWe built an AI that picks up when you're on a job. Call it and try to stump it: (425) 546-1317. Then tell me where it screws up.\n\nPeter, Nitso AI`,
  ][n % 4];
}
/** What he sends once they write back. */
export const followUp = ({ shop, link, site }) => site ? `Here it is: ${link}\n\nAnything you'd change?` : `Here you go: ${link}\n\nIt's free, takes about 15 seconds, and shows where ${shop} could be getting more jobs. Tell me what you think.`;

async function room(db, t) {
  const have = await get(db, "fb_room"); if (have) return have;
  for (const name of ["facebook-messages", "facebook-messages-2"]) {
    const r = await slack(t, "conversations.create", { name, is_private: true }); if (!r.ok) { if (r.error === "name_taken") continue; return null; }
    await set(db, "fb_room", r.channel.id); await slack(t, "conversations.invite", { channel: r.channel.id, users: ME });
    await slack(t, "chat.postMessage", { channel: r.channel.id, text: "Shops Robert got voicemail on, with their Facebook page. Open the page, tap Message, then paste the message under it. Then tap \"I sent it\". Send 3 to 5 a day, 10 minutes apart, or Facebook blocks you. No link in the first message: the one with the link is in the thread under each shop, for when they write back." });
    return r.channel.id;
  }
  return null;
}
async function siteHtml(u) { try { const r = await fetch(u, { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", Accept: "text/html" } }); return r.ok ? (await r.text()).slice(0, 1500000) : ""; } catch { return ""; } }
/** What the voicemail greeting said, from Close's own recording. */
async function hear(env, call) {
  if (!env.AI || !call.recording_url || call.duration > 90) return "";
  const u = new URL(call.recording_url); if (!/^(app|api)\.close\.com$/.test(u.hostname)) return "";
  let r = await fetch(u, { headers: { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":") }, redirect: "manual" }); if (r.status >= 300 && r.status < 400) r = await fetch(r.headers.get("location")); if (!r.ok) return "";
  const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return (await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(s), language: "en" })).text || "";
}

export async function runFb(env, { now = Date.now() } = {}) {
  const db = env.REVIEWS_DB; await ensureTables(db);
  if ((await get(db, "fb_mode")) !== "live") return { mode: "off" };
  const t = await get(db, "slack_token"); if (!t) return { off: "slack" };
  await ensure(db); await ensureScan(db);
  await db.prepare("UPDATE fb_posts SET state='retry' WHERE state='working' AND at<?").bind(now - 10 * MIN).run();   // a run that was cut off
  for (const r of (await db.prepare("SELECT * FROM fb_posts WHERE state='redraw' LIMIT 5").all()).results) { const u = await slack(t, "chat.update", { channel: r.ch, ts: r.ts, text: r.card, blocks: cardBlocks(r, await score(db, r.v)), unfurl_links: false, unfurl_media: false }); if (u.ok) await db.prepare("UPDATE fb_posts SET state='posted' WHERE lead_id=?").bind(r.lead_id).run(); }
  const fix = await get(db, "fb_fix"), box = fix && await get(db, "fb_room");   // one-time edits to posts already in the channel
  if (box && (await db.prepare("DELETE FROM textback_settings WHERE k='fb_fix'").run()).meta?.changes) { for (const [ts, text, inThread] of JSON.parse(fix)) await slack(t, inThread ? "chat.postMessage" : "chat.update", { channel: box, [inThread ? "thread_ts" : "ts"]: ts, text, unfurl_links: false, unfurl_media: false }); return { fixed: true }; }
  const calls = []; for (let skip = 0; skip < 300; skip += 100) { const j = await read(env, `/activity/call/?user_id=${ROBERT}&date_created__gt=${new Date(now - BACK).toISOString()}&_limit=100&_skip=${skip}&_fields=id,lead_id,note,duration,direction,date_created,recording_url`); calls.push(...j.data || []); if (!j.has_more) break; }
  const had = new Map((await db.prepare("SELECT lead_id, state, tries FROM fb_posts").all()).results.map(r => [r.lead_id, r])), seen = new Set(), out = { posted: 0, none: 0 }; let did = 0;
  for (const c of calls.sort((a, b) => a.date_created < b.date_created ? 1 : -1)) {   // newest first: only his latest call to a shop counts
    if (did >= EACH) break;
    if (!c.lead_id || seen.has(c.lead_id)) continue; seen.add(c.lead_id);
    const was = had.get(c.lead_id); if (!isVoicemail(c) || now - Date.parse(c.date_created) - (c.duration || 0) * 1000 < WAIT || (was && (was.state !== "retry" || was.tries >= 3))) continue;
    did++; const shopId = c.lead_id;
    // Claimed first, so two runs can't post the same shop. A failed one is tried three times.
    const claim = was ? await db.prepare("UPDATE fb_posts SET state='working', tries=tries+1, at=? WHERE lead_id=? AND state='retry'").bind(now, shopId).run() : await db.prepare("INSERT OR IGNORE INTO fb_posts (lead_id, state, tries, at) VALUES (?,'working',1,?)").bind(shopId, now).run();
    if (!claim.meta?.changes) continue;
    const end = (state, o = {}) => db.prepare("UPDATE fb_posts SET state=?, shop=?, page=?, sure=?, name=? WHERE lead_id=?").bind(state, o.shop || null, o.page || null, o.sure ? 1 : 0, o.name || null, shopId).run();
    try {
      const l = await read(env, `/lead/${shopId}/?_fields=id,name,description,status_label,contacts,custom,url,addresses`), site = isSite(l), g = goRecord(l);
      if (!OPEN.has(l.status_label) || (site && !siteLink(l))) { await end("skip", { shop: l.name }); continue; }
      const place = /\bin ([^·|★,]+?),\s*([A-Z]{2})\b/.exec(l.description || "") || [], city = place[1] || l.addresses?.[0]?.city || "", state = place[2] || l.addresses?.[0]?.state || "";
      let page = pageUrl(l.url) || (l.url ? fromSite(await siteHtml(l.url)) : null); const sure = !!page; let who = "", why = "";
      if (!page) {
        if (!env.DATAFORSEO_LOGIN || await spent(db) > DAY_CAP - 1) { await end("retry", { shop: l.name }); continue; }   // the last dollar of the day is for shops running their own scan
        const r = await dfs(env, "serp/google/organic/live/regular", { keyword: `site:facebook.com ${g.name} ${city}`.replace(/\s+/g, " ").trim(), location_code: 2840, language_code: "en", depth: 10 }, { guess: .01 });
        if (!r.result && r.code !== 20000) throw new Error("search " + r.code);
        const found = await realUrls(r.result?.items, g.name);
        why = `${r.code}: ` + found.slice(0, 8).map(i => `${i.type} ${String(i.title || "").slice(0, 50)} ${String(i.url || "").slice(0, 70)}`).join(" | ");
        page = fromGoogle(found, { name: g.name, city, state, phones: g.phones, host: g.host }); who = ownerIn(found, g.name);
      }
      if (!page) { await end("none", { shop: l.name }); await db.prepare("UPDATE fb_posts SET why=? WHERE lead_id=?").bind(why.slice(0, 900), shopId).run(); out.none++; continue; }
      const known = (l.contacts || []).map(x => person(x.name)).find(n => n && words(n).join(" ") !== words(l.name).join(" ")) || who; let name = known; if (!name) try { name = greeter(await hear(env, c)); } catch (e) { console.log("fb hear", String(e)); }
      let link = siteLink(l); if (!site) { const code = newCode(); await put(db, "go:" + code, g, 180 * DAY); link = `https://getnitso.com/?go=${code}`; }
      const when = new Date(c.date_created).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" }), ch = await room(db, t); if (!ch) throw new Error("no channel");
      const count = (await db.prepare("SELECT COUNT(*) n FROM fb_posts WHERE ts IS NOT NULL").first()).n;
      const card = `*${esc(l.name)}*${city ? ` · ${esc(city)}${state ? ", " + state : ""}` : ""}\nOwner: ${name ? esc(name) + (known ? "" : " (name on the voicemail)") : "name not found"}\n${page}${sure ? "" : "\n_From a Google search, not their website. Check it's the right shop first._"}`;
      const a = await slack(t, "chat.postMessage", { channel: ch, text: card, blocks: cardBlocks({ card, lead_id: shopId }), unfurl_links: false, unfurl_media: false }); if (!a.ok) throw new Error("slack " + a.error);
      await end("posted", { shop: l.name, page, sure, name }); out.posted++;
      await db.prepare("UPDATE fb_posts SET card=?, ch=?, ts=?, v=? WHERE lead_id=?").bind(card, ch, a.ts, site ? "Website 2" : "DEFG"[count % 4], shopId).run();
      // On its own, so holding it on a phone copies just the message.
      await slack(t, "chat.postMessage", { channel: ch, text: esc(words3({ shop: g.name, name, site, when, n: count })), unfurl_links: false, unfurl_media: false });
      await slack(t, "chat.postMessage", { channel: ch, thread_ts: a.ts, text: "When they write back, send this:\n\n" + esc(followUp({ shop: g.name, link, site })), unfurl_links: false, unfurl_media: false });
    } catch (e) { console.log("fb", shopId, String(e)); await db.prepare("UPDATE fb_posts SET state='retry', why=? WHERE lead_id=? AND state='working'").bind(String(e).slice(0, 300), shopId).run(); out.error = String(e).slice(0, 120); }
  }
  return out;
}
