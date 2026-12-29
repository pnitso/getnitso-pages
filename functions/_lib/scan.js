// The free shop scan: what we look up, what it costs, and what counts as a weak link.
// Data comes from DataForSEO. Two secrets in Cloudflare Pages: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.
// Every answer is kept in D1, so the same shop isn't paid for twice in a week. DAY_CAP stops the spending for the day.
export const DAY_CAP = 5; // dollars. Peter raised it from 1 on Dec 25 2026
const DFS = "https://api.dataforseo.com/v3/", WEEK = 7 * 864e5, HOUR = 36e5;

export async function ensure(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, until INTEGER NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_spend (day TEXT PRIMARY KEY, usd REAL NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_log (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL)").run();
}
// One line each time somebody runs the scan on a shop, so Peter's HQ map can show it. Looking again within the hour is the same scan. We can't know who ran it.
export const logScan = (db, s, now = Date.now()) => db.prepare("INSERT INTO scan_log (cid,name,at) SELECT ?1,?2,?3 WHERE NOT EXISTS (SELECT 1 FROM scan_log WHERE cid=?1 AND at>?4)").bind(s.cid, s.name || "A shop", now, now - HOUR).run();
export async function get(db, k, now = Date.now()) {
  const r = await db.prepare("SELECT v FROM scan_cache WHERE k=? AND until>?").bind(k, now).first();
  return r ? JSON.parse(r.v) : null;
}
export const put = (db, k, v, ms = WEEK, now = Date.now()) =>
  db.prepare("INSERT INTO scan_cache (k,v,until) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, until=excluded.until").bind(k, JSON.stringify(v), now + ms).run();
const day = () => new Date().toISOString().slice(0, 10);
export async function spent(db) { return (await db.prepare("SELECT usd FROM scan_spend WHERE day=?").bind(day()).first())?.usd || 0; }
const addSpend = (db, usd) => usd > 0 ? db.prepare("INSERT INTO scan_spend (day,usd) VALUES (?,?) ON CONFLICT(day) DO UPDATE SET usd=usd+excluded.usd").bind(day(), usd).run() : null;

// One call to DataForSEO. guess = what to book if the call dies before it tells us the real cost.
export async function dfs(env, path, task, { ms = 25000, guess = 0 } = {}) {
  let j;
  try {
    const r = await fetch(DFS + path, {
      method: task ? "POST" : "GET", signal: AbortSignal.timeout(ms),
      headers: { Authorization: "Basic " + btoa(env.DATAFORSEO_LOGIN + ":" + env.DATAFORSEO_PASSWORD), "Content-Type": "application/json" },
      ...(task ? { body: JSON.stringify([task]) } : {}),
    });
    j = await r.json();
  } catch { await addSpend(env.REVIEWS_DB, guess); return { code: 0, result: null }; }
  if (task) await addSpend(env.REVIEWS_DB, +j.cost || 0);
  const t = j.tasks?.[0];
  return { code: t?.status_code || j.status_code || 0, id: t?.id, result: t?.result?.[0] || null };
}

const txt = (v, n = 120) => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
export const shop = i => ({
  cid: String(i.cid || ""), pid: /^[\w-]{20,}$/.test(i.place_id || "") ? i.place_id : "", photo: /^https:\/\/lh\d\.googleusercontent\.com\//.test(i.main_image || "") ? i.main_image.slice(0, 600) : "", name: txt(i.title), address: txt(i.address, 160), city: txt(i.address_info?.city, 60), region: txt(i.address_info?.region, 40),
  rating: +i.rating?.value || 0, votes: +i.rating?.votes_count || 0, url: /^https?:\/\//i.test(i.url || "") ? i.url.slice(0, 400) : "",
  phone: txt(i.phone, 30), photos: Number.isFinite(i.total_photos) ? i.total_photos : null, category: txt(i.category, 60),
  more: Array.isArray(i.additional_categories) ? i.additional_categories.length : 0,
  hours: !!i.work_hours?.timetable && Object.values(i.work_hours.timetable).some(Boolean), status: txt(i.work_hours?.current_status, 30), claimed: i.is_claimed !== false,
});
const worst = f => f.some(x => x.s === "x") ? "x" : f.some(x => x.s === "w") ? "w" : "ok";
const F = (s, t, p) => ({ s, t, p }), many = (n, a, b) => `${n.toLocaleString("en-US")} ${n === 1 ? a : b}`;

// Google's own names for extra categories. Only ones we're sure exist.
const EXTRA = [[/electric/i, ["Electrical installation service", "Security system installer", "Generator shop"]], [/plumb/i, ["Drainage service", "Septic system service", "Gas installation service"]], [/hvac|heating|air condition|furnace/i, ["Air conditioning contractor", "Heating contractor", "Air duct cleaning service"]], [/roof/i, ["Gutter cleaning service", "Siding contractor", "Skylight contractor"]]];
/** What the owner can do to the profile today, in plain words. */
export function tips(s) {
  const o = [], c = (EXTRA.find(([re]) => re.test(s.category)) || [])[1]?.filter(x => x !== s.category);
  if (!s.claimed) o.push(["Claim it", "Search your shop's name on Google, tap \"Own this business?\" and follow the steps. Google may take a few days to verify you."]);
  if (!s.hours) o.push(["Add your hours", "If you take emergencies, set those hours too."]);
  if (!s.phone) o.push(["Add your phone number", "The one that rings in your pocket."]);
  if (s.photos !== null && s.photos < 10) o.push([`Add ${10 - s.photos} photos`, "Your truck, your crew, and jobs you're proud of. Real beats pretty."]);
  if (!s.more) o.push(["Add more categories", c ? `Look for these, and only add the ones you really do: ${c.join(", ")}.` : "Add every kind of work you really do. Google allows nine extra."]);
  if (!s.url) o.push(["Add a website link", "Even a simple page beats nothing."]);
  return o;
}

export function profile(s) {
  const f = [];
  if (/closed_forever|temporarily/.test(s.status)) f.push(F("x", "Google says you're closed", "If that's wrong, it's costing you every day it stays up."));
  if (!s.claimed) f.push(F("x", "Nobody has claimed it", "Google shows it with no owner. Claim it and you control what people see."));
  if (!s.hours) f.push(F("w", "No hours listed", "People skip a shop when they can't tell if it's open."));
  if (!s.phone) f.push(F("x", "No phone number", "They found you and still can't call."));
  if (s.photos !== null && s.photos < 10) f.push(F("w", s.photos ? `Only ${many(s.photos, "photo", "photos")}` : "No photos", "People want to see your work before they call."));
  if (!s.more) f.push(F("w", "One category", "Google lets you add nine more, so you can show up for more kinds of jobs."));
  const st = worst(f);
  if (f.length < 3 && s.hours) f.push(F("ok", "Hours are listed", "People can see when you're open."));
  if (f.length < 3 && s.photos >= 10) f.push(F("ok", `${s.photos.toLocaleString("en-US")} photos`, "People can see your work."));
  if (f.length < 3 && s.more) f.push(F("ok", many(s.more + 1, "category", "categories"), "You can show up for more than one kind of job."));
  return { st, pid: s.pid || "", photo: s.photo || "", phone: s.phone, category: s.category, city: s.city, tips: tips(s), finds: f.slice(0, 4), h: st === "ok" ? "Your Google profile is holding" : !s.claimed ? "Nobody's running your Google profile" : !s.hours ? "They can't tell if you're open" : "Google doesn't know enough about you",
    rows: [["Category", s.category || "Not listed", !s.category], ["Hours", s.hours ? "Listed" : "Not listed", !s.hours], ["Photos", s.photos === null ? "" : String(s.photos), s.photos < 10], ["More categories", `${Math.min(9, s.more)} of 9 used`, !s.more]].filter(r => r[1]) };
}

const body = i => txt(i.original_review_text || i.review_text, 1500);
const first = n => { const p = txt(n, 60).split(" "); return (p[0][0] || "").toUpperCase() + p[0].slice(1) + (p[1] ? " " + p[1][0].toUpperCase() + "." : ""); };
/** Reviews with no reply, newest first, ready to have one written. */
export const unanswered = items => (items || []).filter(i => i && i.rating).slice(0, 20).filter(i => !txt(i.owner_answer)).map(i => ({ who: first(i.profile_name), first: txt(i.profile_name, 40).split(" ")[0], stars: i.rating.value, text: body(i) }));

export function reviews(s, items) {
  const L = (items || []).filter(i => i && i.rating).slice(0, 20), no = L.filter(i => !txt(i.owner_answer)), f = [];
  if (!L.length) return { st: s.votes ? "u" : "x", h: s.votes ? "We couldn't read your reviews" : "No reviews yet", n: 0, no: 0, cells: [], pick: null, finds: s.votes ? [] : [F("x", "No Google reviews", "People read reviews before they pick who to call.")] };
  const share = no.length / L.length;
  f.push(no.length ? F(share > .5 ? "x" : "w", `${no.length} of ${L.length} have no reply`, "People read the reviews, then see nobody answered.") : F("ok", `All ${L.length} answered`, "People see somebody's home."));
  if (s.votes < 20) f.push(F("w", many(s.votes || L.length, "review", "reviews"), "The more you have, the easier you are to pick."));
  if (s.rating) f.push(s.rating >= 4.5 ? F("ok", `${s.rating.toFixed(1)} stars from ${many(s.votes, "person", "people")}`, "Your work is great. That part's done.") : F("w", `${s.rating.toFixed(1)} stars`, "New good ones are what pull it up."));
  const p = no.filter(i => i.rating.value >= 4 && body(i).length >= 40).sort((a, b) => (body(a).length > 260) - (body(b).length > 260))[0];
  const st = worst(f);
  // up to three short real ones to show while the scan runs, answered or not
  const quotes = L.filter(i => i.rating.value >= 4 && body(i).length >= 25).sort((a, b) => (body(a).length > 160) - (body(b).length > 160)).slice(0, 3).map(i => ({ who: first(i.profile_name), text: txt(body(i), 160) }));
  return { st, finds: f, quotes, n: L.length, no: no.length, cells: L.map(i => txt(i.owner_answer) ? 1 : 0),
    h: st === "ok" ? "Your reviews are working for you" : share > .5 ? (s.rating >= 4.5 ? "Great reviews, and nobody's home" : "Nobody's answering your reviews") : "Some reviews are sitting there",
    pick: p ? { who: first(p.profile_name), first: txt(p.profile_name, 40).split(" ")[0], stars: p.rating.value, text: body(p) } : null };
}

// What the page's own code says. null means we couldn't tell, and then we say nothing about it.
const FORMS = /<form\b[\s\S]{0,6000}?(type=["']?(tel|email)|<textarea)|jotform|typeform|wufoo|gravityforms|wpforms|wpcf7|hsforms|housecallpro|getjobber|servicetitan|leadconnectorhq|formstack|paperform|cognitoforms|forms\.gle|docs\.google\.com\/forms/i;
export function readPage(html) {
  const h = String(html || ""), words = h.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
  const thin = words < 400;
  return { tel: /href=["']?\s*tel:/i.test(h) ? true : thin ? null : false, form: FORMS.test(h) ? true : thin ? null : false, view: /<meta[^>]+name=["']?viewport/i.test(h) ? true : thin ? null : false };
}
export function formLinks(html, base) {
  const out = [], b = new URL(base);
  for (const m of String(html).matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    if (!/contact|quote|estimate|schedule|book|request|appointment/i.test(m[1] + " " + m[2])) continue;
    let u; try { u = new URL(m[1].replace(/&amp;/g, "&"), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== b.hostname.replace(/^www\./, "")) continue;
    if (u.href !== b.href && !out.includes(u.href)) out.push(u.href);
    if (out.length === 3) break;
  }
  return out;
}
const SOCIAL = /(^|\.)(facebook|instagram|yelp|linktr|nextdoor|angi|thumbtack|homeadvisor|google)\.[a-z.]+$/i;
async function page(u) {
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", Accept: "text/html" } });
    return { status: r.status, url: r.url || u, html: r.ok ? (await r.text()).slice(0, 1500000) : "" };
  } catch { return { status: 0, url: u, html: "" }; }
}
export async function checkSite(env, s) {
  if (!s.url) return { kind: "none" };
  if (SOCIAL.test(new URL(s.url).hostname)) return { kind: "social", host: new URL(s.url).hostname.replace(/^(www|m)\./, "") };
  const [p, l] = await Promise.all([page(s.url), dfs(env, "on_page/lighthouse/live/json", { url: s.url, for_mobile: true, categories: ["performance"] }, { ms: 85000, guess: .005 })]);
  const ms = l.result?.audits?.["largest-contentful-paint"]?.numericValue, sec = ms > 0 ? Math.round(ms / 100) / 10 : null;
  if (!p.html) return { kind: sec ? "speed" : [0, 404, 410, 500, 502, 503, 521, 522, 523, 525, 526, 530].includes(p.status) && l.code === 20000 ? "down" : "blocked", sec };
  const a = readPage(p.html);
  if (a.form === false || a.tel === false) for (const x of await Promise.all(formLinks(p.html, p.url).map(page))) if (x.html) {
    const b = readPage(x.html); if (a.form === false && b.form !== false) a.form = b.form; 
  }
  return { kind: "ok", sec, ...a };
}
export function website(w) {
  const f = [];
  if (w.kind === "none") return { st: "x", h: "There's no website to check out", sec: null, kind: "none", finds: [F("x", "No website on your Google profile", "People who want to look you up first have nowhere to go."), F("x", "No quote form", "Someone wants a price at 9 at night. You never hear about it.")] };
  if (w.kind === "social") return { st: "x", h: "Your website is somebody else's page", sec: null, kind: "social", host: w.host, finds: [F("x", `Google sends people to ${w.host}`, "That page shows them other shops and other things to tap."), F("x", "No site of your own", "Nowhere to ask you for a quote on your terms.")] };
  if (w.kind === "down") return { st: "x", h: "Your website didn't open", sec: null, kind: "down", finds: [F("x", "It didn't load when we tried", "If customers see that too, they call the next shop.")] };
  if (w.sec) f.push(w.sec > 4 ? F("x", `${w.sec.toFixed(1)} seconds to show up`, "Tested on a phone with a slower connection. Google calls anything over 4 poor.") : w.sec > 2.5 ? F("w", `${w.sec.toFixed(1)} seconds to show up`, "Tested on a phone with a slower connection. Google wants 2.5 or less.") : F("ok", `${w.sec.toFixed(1)} seconds to show up`, "That's fast. Nice."));
  if (w.kind === "ok") {
    if (w.view === false) f.push(F("x", "Not built for phones", "People have to pinch and zoom to read it."));
    if (w.tel === false) f.push(F("x", "Phone number can't be tapped", "We found no tap-to-call link on your home page. They'd have to memorize it and dial."));
    if (w.form === false) f.push(F("x", "We found no quote form", "Someone wants a price at 9 at night. They leave, and you never hear about it."));
    if (w.tel) f.push(F("ok", "Tap to call works", "One thumb and they're calling."));
    if (w.form) f.push(F("ok", "There's a form to fill in", "People can reach you after hours."));
  }
  if (!f.length) return { st: "u", h: "We couldn't check your website", sec: null, kind: w.kind, finds: [] };
  const st = worst(f);
  return { st, sec: w.sec, kind: w.kind, finds: f.slice(0, 4), h: st === "ok" ? "Your website is holding" : w.form === false ? "They find your website, want a price, and there's no quote form" : w.sec > 4 ? "Your website loses them while it loads" : "Your website is making it hard" };
}

export function searchWords(category) {
  const c = category.toLowerCase();
  const w = /electric/.test(c) ? "electrician" : /plumb/.test(c) ? "plumber" : /hvac|air condition|heating|furnace/.test(c) ? "hvac" : /roof/.test(c) ? "roofer" : c.replace(/[^a-z ]/g, " ").replace(/\b(service|services|company|contractor)\b/g, " ").replace(/\s+/g, " ").trim();
  return w ? [w + " near me", w] : [];
}
export async function demand(env, s) {
  const kw = searchWords(s.category);
  if (!kw.length || !s.city || s.region.length < 3) return { n: 0 };
  const k = `dem:${kw[1]}:${s.city}:${s.region}`.toLowerCase(), had = await get(env.REVIEWS_DB, k);
  if (had) return had;
  if (await spent(env.REVIEWS_DB) > DAY_CAP - .1) return { n: 0 };
  const j = await dfsAll(env, { keywords: kw, location_name: `${s.city},${s.region},United States`, language_code: "en" });
  const top = j.sort((a, b) => (b.search_volume || 0) - (a.search_volume || 0))[0], out = { n: top?.search_volume || 0, word: top?.keyword || "", city: s.city };
  await put(env.REVIEWS_DB, k, out, j.length ? 60 * 864e5 : HOUR); // a failed lookup is only remembered for an hour
  return out;
}
async function dfsAll(env, task) { // search volume returns one result per keyword
  try {
    const r = await fetch(DFS + "keywords_data/google_ads/search_volume/live", { method: "POST", signal: AbortSignal.timeout(30000), headers: { Authorization: "Basic " + btoa(env.DATAFORSEO_LOGIN + ":" + env.DATAFORSEO_PASSWORD), "Content-Type": "application/json" }, body: JSON.stringify([task]) });
    const j = await r.json(); await addSpend(env.REVIEWS_DB, +j.cost || 0); return j.tasks?.[0]?.result || [];
  } catch { await addSpend(env.REVIEWS_DB, .09); return []; }
}
export { HOUR, WEEK };
