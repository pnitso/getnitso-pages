// Robert gets a shop's voicemail. A few minutes later its Facebook page is in Peter's private Slack channel #facebook-messages with the
// owner's name and a message to paste, with that shop's own scan link in it. Peter sends every message himself. Nothing here talks to Facebook.
//   fb_mode = off | live      fb_room = the channel, made the first time
// Runs every 5 minutes with everything else. One shop, one time, ever.
import { API, auth, ensureTables } from "./texting.js";
import { isVoicemail, isSite, siteLink, goRecord, newCode } from "./vmail.js";
import { ensure as ensureScan, put, dfs, spent, DAY_CAP } from "./scan.js";
import { slack, set, esc, ME } from "./slack.js";

const ROBERT = "user_04rrk0U9JNvuaALGrHbCvM6Hx7BxdjjvN7IMbm0o4wH", MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, BACK = 26 * HOUR, WAIT = 3 * MIN, EACH = 4;
const OPEN = new Set(["Potential", "Contacted", "Opened Site (Warm)"]);   // never anyone who's interested, said no, or is a client
const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const read = async (env, path) => { const r = await fetch(API + path, { headers: auth(env) }); if (!r.ok) throw new Error(`Close ${r.status}`); return r.json(); };
export const ensure = db => db.prepare("CREATE TABLE IF NOT EXISTS fb_posts (lead_id TEXT PRIMARY KEY, shop TEXT, page TEXT, sure INTEGER, name TEXT, state TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)").run();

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
export function fromGoogle(items, { name, city, state, phones = [] }) {
  const need = words(name); if (!need.length) return null; let second = null;
  for (const i of items || []) {
    if (i?.type !== "organic") continue; const u = pageUrl(i.url); if (!u) continue;
    const title = String(i.title || ""), about = String(i.description || ""); if (/\b(Lives in|Works at|Went to)\b/.test(about)) continue;
    const t = [...words(title), ...words(u.slice(25))], flat = t.join(""), all = `${title} ${about}`, hits = need.filter(w => t.includes(w)).length;
    if (phones.some(p => all.replace(/\D/g, " ").replace(/ +/g, "").includes(p)) && hits >= Math.max(1, Math.ceil(need.length / 2))) return u;
    if (second || (hits < need.length && !flat.includes(need.join("")))) continue;
    if ((city && all.toLowerCase().includes(city.toLowerCase())) || (state && new RegExp(`\\b${state}\\b`).test(all))) second = u;
  }
  return second;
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

/** Three ways to say it, so he isn't pasting the same words into every page. */
export function words3({ shop, name, link, site, when, n = 0 }) {
  const hi = `Hi${name ? " " + name.split(/\s+/)[0] : ""}`;
  if (site) return `${hi}, Peter here from Nitso AI. Not a job request, just being upfront.\n\nRobert on my team called ${shop} on ${when} and got your voicemail. We built you a website, and it's free to look at: ${link}\n\nAnything you'd change?`;
  return [
    `${hi}, Peter here from Nitso AI. Not a job request, just being upfront.\n\nRobert on my team called ${shop} on ${when} and got your voicemail, so I figured you were on a job.\n\nHere's a free check of where you could be getting more jobs. It takes about 15 seconds: ${link}\n\nWorth a look?`,
    `${hi}, it's Peter with Nitso AI. This isn't a job, so no rush.\n\nWe called ${shop} on ${when} and got voicemail. You were probably busy working.\n\nThis shows where jobs might be slipping past you. It's free and takes about 15 seconds: ${link}\n\nCurious what you think.`,
    `${hi}, I'm Peter from Nitso AI. Heads up, this isn't a job request.\n\nRobert from my team tried ${shop} on ${when} and got your voicemail. Could you take on a few more jobs a month?\n\nIf so, this free 15-second check shows where they'd come from: ${link}`,
  ][n % 3];
}

async function room(db, t) {
  const have = await get(db, "fb_room"); if (have) return have;
  for (const name of ["facebook-messages", "facebook-messages-2"]) {
    const r = await slack(t, "conversations.create", { name, is_private: true }); if (!r.ok) { if (r.error === "name_taken") continue; return null; }
    await set(db, "fb_room", r.channel.id); await slack(t, "conversations.invite", { channel: r.channel.id, users: ME });
    await slack(t, "chat.postMessage", { channel: r.channel.id, text: "Shops Robert got voicemail on, with their Facebook page. Open the page, tap Message, then paste the message under it. Go slow, about 15 a day, or Facebook may lock your account." });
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
      let page = pageUrl(l.url) || (l.url ? fromSite(await siteHtml(l.url)) : null); const sure = !!page; let who = "";
      if (!page) {
        if (!env.DATAFORSEO_LOGIN || await spent(db) > DAY_CAP - 1) { await end("retry", { shop: l.name }); continue; }   // the last dollar of the day is for shops running their own scan
        const r = await dfs(env, "serp/google/organic/live/regular", { keyword: `site:facebook.com ${g.name} ${city}`.replace(/\s+/g, " ").trim(), location_code: 2840, language_code: "en", depth: 10 }, { guess: .01 });
        if (!r.result && r.code !== 20000) throw new Error("search " + r.code);
        page = fromGoogle(r.result?.items, { name: g.name, city, state, phones: g.phones }); who = ownerIn(r.result?.items, g.name);
      }
      if (!page) { await end("none", { shop: l.name }); out.none++; continue; }
      const known = (l.contacts || []).map(x => person(x.name)).find(Boolean) || who; let name = known; if (!name) try { name = greeter(await hear(env, c)); } catch (e) { console.log("fb hear", String(e)); }
      let link = siteLink(l); if (!site) { const code = newCode(); await put(db, "go:" + code, g, 180 * DAY); link = `https://getnitso.com/?go=${code}`; }
      const when = new Date(c.date_created).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" }), ch = await room(db, t); if (!ch) throw new Error("no channel");
      const count = (await db.prepare("SELECT COUNT(*) n FROM fb_posts WHERE state='posted'").first()).n;
      const card = `*${esc(l.name)}*${city ? ` · ${esc(city)}${state ? ", " + state : ""}` : ""}\nOwner: ${name ? esc(name) + (known ? "" : " (name on the voicemail)") : "name not found"}\n${page}${sure ? "" : "\n_From a Google search, not their website. Check it's the right shop first._"}`;
      const a = await slack(t, "chat.postMessage", { channel: ch, text: card, unfurl_links: false, unfurl_media: false }); if (!a.ok) throw new Error("slack " + a.error);
      await end("posted", { shop: l.name, page, sure, name }); out.posted++;
      // On its own, so holding it on a phone copies just the message.
      await slack(t, "chat.postMessage", { channel: ch, text: esc(words3({ shop: g.name, name, link, site, when, n: count })), unfurl_links: false, unfurl_media: false });
    } catch (e) { console.log("fb", shopId, String(e)); await db.prepare("UPDATE fb_posts SET state='retry' WHERE lead_id=? AND state='working'").bind(shopId).run(); out.error = String(e).slice(0, 120); }
  }
  return out;
}
