// The client's live dashboard at getnitso.com/d/<token>. Everything on it comes from what really happened:
// answered calls, quote requests, review texts, and the work we log by hand (dash_log).
// Phone numbers and addresses never leave the server: a link can get forwarded.
import { ensureReviewTables } from "./reviewtexts.js";
import { ensureAnswerTables, clean } from "./answer.js";

const DAY = 86400000;
export const KINDS = ["review", "newrev", "site", "web", "google"]; // reviews answered, new reviews received, website launched, website updated, profile or listing work

export async function ensureDashTables(db) {
  await ensureReviewTables(db); await ensureAnswerTables(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS dash (
      client_id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, joined TEXT NOT NULL, trial_end TEXT, price INTEGER, services TEXT NOT NULL,
      job INTEGER, rate INTEGER NOT NULL DEFAULT 40, trade TEXT, rating TEXT, rivals TEXT, listings TEXT, sample INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS dash_log (
      id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT, detail TEXT, n INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL)`),
    db.prepare("CREATE INDEX IF NOT EXISTS dash_log_client ON dash_log (client_id, at)"),
  ]);
}

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
export const dayOf = (ms, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const timeOf = (ms, tz) => new Date(ms).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
export const byToken = (db, t) => /^[a-z0-9]{24}$/.test(t || "") ? db.prepare("SELECT d.*, c.id cid, c.business, c.tz, c.answer_mode, c.review_mode FROM dash d JOIN textback_clients c ON c.id=d.client_id WHERE d.token=?").bind(t).first() : null;

export async function dashData(db, c, now = Date.now()) {
  const tz = c.tz || "America/Los_Angeles", id = c.cid, from = Math.max(Date.parse(c.joined + "T00:00:00Z") - DAY, now - 400 * DAY);
  const all = (q, ...a) => db.prepare(q).bind(...a).all().then(r => r.results);
  const [calls, quotes, asks, log] = await Promise.all([
    all("SELECT kind,name,job,urgent,owner_text,caller_text,called_at,outcome,started_at FROM answer_calls WHERE client_id=? AND started_at>=? ORDER BY started_at DESC LIMIT 3000", id, from),
    all("SELECT detail, CAST(strftime('%s',at) AS INTEGER)*1000 ms FROM textback_log WHERE client_id=? AND kind='quote' AND at>=datetime(?,'unixepoch') ORDER BY id DESC LIMIT 2000", id, Math.floor(from / 1000)),
    all("SELECT first_sent_at, clicked_at FROM review_texts WHERE client_id=? AND first_sent_at>=? ORDER BY first_sent_at DESC LIMIT 3000", id, from),
    all("SELECT kind,title,detail,n,at FROM dash_log WHERE client_id=? AND at>=? ORDER BY at DESC LIMIT 2000", id, from),
  ]);
  // ev: [day, kind, how many]. c = call from a person, j = that call was a new job, b = it booked, s = spam, q = quote, a = asked, o = opened Google, r = review answered, n = new review, w = other work.
  const ev = [], feed = [], add = (ms, k, n = 1) => ev.push([dayOf(ms, tz), k, n]);
  const put = (ms, k, t, p) => feed.push({ ms, d: dayOf(ms, tz), h: timeOf(ms, tz), k, t, p });
  for (const x of calls) {
    if (x.kind === "wrong") continue;
    if (x.kind === "spam") { add(x.started_at, "s"); continue; }
    add(x.started_at, "c"); if (x.kind === "job") add(x.started_at, "j"); if (x.outcome === "booked") add(x.started_at, "b");
    const what = [x.job, x.name].filter(Boolean).join(", ");
    const p = x.kind === "hangup" ? "They hung up before leaving details." + (x.caller_text === 1 ? " We texted them back for you." : "")
      : [what && what[0].toUpperCase() + what.slice(1) + (/[.!?…]$/.test(what) ? "" : "."), x.owner_text ? "Details texted to you." : "",
        x.outcome === "lost" ? "Didn't book." : x.called_at ? "You called back." : ""].filter(Boolean).join(" ");
    put(x.started_at, "call", x.urgent ? "Urgent call answered" : x.kind === "existing" ? "Existing customer called" : "Missed call answered", p);
    if (x.outcome === "booked") put(x.started_at, "b", (clean(x.job, 90) || "Job").replace(/[.!?…]+$/, ""), "");
  }
  for (const x of quotes) {
    const d = parse(x.detail, {}) || {}; add(x.ms, "q");
    const job = clean(d.job, 90), who = clean(d.name, 40);
    put(x.ms, "form", "Quote request from your website", [job && job + (/[.!?…]$/.test(job) ? "" : "."), who && `From ${who.replace(/\.$/, "")}.`, d.owner ? "Texted to you." : ""].filter(Boolean).join(" "));
  }
  const days = {};
  for (const x of asks) { add(x.first_sent_at, "a"); if (x.clicked_at) add(x.clicked_at, "o"); const g = days[dayOf(x.first_sent_at, tz)] ||= { ms: x.first_sent_at, n: 0 }; g.n++; }
  for (const g of Object.values(days)) put(g.ms, "ask", "Review texts sent", `${g.n} ${g.n === 1 ? "customer" : "customers"} asked for a Google review.`);
  for (const x of log) {
    add(x.at, x.kind === "review" ? "r" : x.kind === "newrev" ? "n" : "w", x.n);
    if (x.kind !== "newrev") put(x.at, x.kind === "site" ? "web" : x.kind, x.title || (x.kind === "review" ? (x.n === 1 ? "Review answered" : `${x.n} reviews answered`) : "Work done"), x.detail || "");
  }
  feed.sort((a, b) => b.ms - a.ms);
  const services = parse(c.services, []), has = s => services.includes(s), last = k => log.findLast(x => x.kind === k);
  const setup = [];
  if (has("calls")) setup.push(["Missed-call answering", c.answer_mode === 2]);
  if (has("reviews")) setup.push(["Review replies", log.some(x => x.kind === "review")], ["Review texts to customers", c.review_mode === 2]);
  if (has("website")) setup.push(["Website", !!last("site"), last("site") && dayOf(last("site").at, tz)]);
  if (has("seo")) setup.push(["Google profile and listings", !!last("google"), last("google") && dayOf(last("google").at, tz)]);
  return { business: c.business, trade: c.trade || "", joined: c.joined, trial: c.trial_end || null, today: dayOf(now, tz), price: c.price || 0, services, job: c.job || 0, rate: c.rate,
    rating: parse(c.rating, null), rivals: parse(c.rivals, []), listings: parse(c.listings, []), sample: !!c.sample, setup, ev, feed: feed.slice(0, 2500).map(({ ms, ...x }) => x) };
}

// getnitso.com/d/sample-trial and /d/sample-month4 are the made-up shops. Rebuilt once a day so "Today" is always today.
export async function sampleToken(db, slug, now = Date.now()) {
  if (!["sample-trial", "sample-month4"].includes(slug)) return null;
  const k = "dash:" + slug, day = dayOf(now, "America/Los_Angeles"), have = () => db.prepare("SELECT d.token FROM dash d JOIN textback_clients c ON c.id=d.client_id WHERE c.slug=?").bind(slug).first();
  await db.prepare("INSERT OR IGNORE INTO textback_settings (k,v) VALUES (?,'')").bind(k).run();
  if ((await db.prepare("UPDATE textback_settings SET v=? WHERE k=? AND v<>?").bind(day, k, day).run()).meta?.changes) return seedSample(db, slug, now);
  for (let i = 0; i < 10; i++) { const t = (await have())?.token; if (t) return t; await new Promise(r => setTimeout(r, 300)); } // someone else is building it right now
  return seedSample(db, slug, now);
}

/* ---------- made-up shops for showing the page. They are switched off, so nothing can ever text or call from them. ---------- */

export async function seedSample(db, slug, now = Date.now()) {
  const trial = slug === "sample-trial"; if (!trial && slug !== "sample-month4") return null;
  const old = await db.prepare("SELECT id FROM textback_clients WHERE slug=?").bind(slug).first();
  const keep = old && (await db.prepare("SELECT token FROM dash WHERE client_id=?").bind(old.id).first())?.token;
  if (old) await db.batch(["answer_calls", "textback_log", "review_texts", "dash_log", "dash"].map(t => db.prepare(`DELETE FROM ${t} WHERE client_id=?`).bind(old.id)));
  else await db.prepare("INSERT INTO textback_clients (slug,business,close_number,owner_cell,enabled) VALUES (?,?,?,?,0)").bind(slug, "Summit Plumbing", slug, slug).run();
  const id = (await db.prepare("SELECT id FROM textback_clients WHERE slug=?").bind(slug).first()).id, q = [], tz = "America/Los_Angeles";
  await db.prepare("UPDATE textback_clients SET enabled=0, answer_mode=2, review_mode=2, tz=? WHERE id=?").bind(tz, id).run();
  const span = trial ? 8 : 98, at = (d, h, m = 0) => { // d days ago at that hour, shop time
    const noon = Date.parse(dayOf(now - d * DAY, tz) + "T20:00:00Z"); return Math.min(noon + (h - 12) * 3600000 + m * 60000, now - 60000); };
  let n = 0;
  const call = (ms, kind, job, name, o = {}) => q.push(db.prepare("INSERT INTO answer_calls (call_id,client_id,kind,job,name,urgent,started_at,owner_text,caller_text,called_at,asked_at,outcome) VALUES (?,?,?,?,?,?,?,1,?,?,?,?)")
    .bind(`${slug}-${++n}`, id, kind, job || null, name || null, o.urgent ? 1 : 0, ms, kind === "hangup" ? 1 : 0, o.called ? ms + 1500000 : null, ms, o.outcome || null));
  const quote = (ms, name, job) => q.push(db.prepare("INSERT INTO textback_log (client_id,kind,phone,ok,detail,at) VALUES (?,'quote',NULL,1,?,datetime(?,'unixepoch'))").bind(id, JSON.stringify({ name, job, owner: true }), Math.floor(ms / 1000)));
  const ask = (ms, open) => q.push(db.prepare("INSERT INTO review_texts (client_id,phone,first_name,token,status,sent,first_sent_at,last_sent_at,clicked_at,created_at) VALUES (?,'sample','Sample',?,'finished',1,?,?,?,?)").bind(id, `${slug}-${++n}`, ms, ms, open ? Math.min(ms + 3600000, now) : null, ms));
  const log = (ms, kind, k, title, detail) => q.push(db.prepare("INSERT INTO dash_log (client_id,kind,n,title,detail,at) VALUES (?,?,?,?,?,?)").bind(id, kind, k, title || null, detail || null, ms));
  const J = ["Water heater replacement", "Kitchen sink backing up", "Leak under the bathroom sink", "Main line clog", "New toilet install", "Garbage disposal replacement", "Sump pump quote", "Outdoor faucet dripping"], N = ["Linda K.", "Dan R.", "Maria S.", "Tom W.", "Ashley P.", "Greg H.", "Priya N.", "Carl B."];
  if (trial) {
    log(at(0, 8, 15), "review", 3, null, "Replied to 3 of your older Google reviews."); for (let i = 0; i < 4; i++) ask(at(1, 11, i), i < 2);
    call(at(2, 15, 47), "job", "Water heater replacement", "Linda K.", { called: true }); log(at(3, 10, 20), "site", 1, "Website is live", "Quote requests go straight to your phone.");
    for (let i = 0; i < 4; i++) ask(at(4, 10, i), i < 2); log(at(4, 9), "newrev", 1); log(at(2, 9), "newrev", 1); log(at(3, 9), "review", 6); for (let i = 0; i < 4; i++) ask(at(6, 13, i), i < 1);
    log(at(5, 9), "google", 2, "Listings fixed", "Your old phone number was on Google and Bing. Now both are right."); log(at(6, 9), "review", 8); log(at(1, 9), "review", 2);
  } else {
    for (let d = 0; d <= span; d++) {
      const grow = d < 80, i = (d * 5 + 3) % 8;
      if (d % 3 === 0 || (grow && d % 5 === 1)) call(at(d, 9 + d % 9, (d * 13) % 60), "job", J[i], N[(i + d) % 8], { called: d > 0, urgent: d % 21 === 6, outcome: d > 2 ? (d % 9 === 3 || d % 10 === 6 ? "booked" : "lost") : null });
      if (d % 9 === 4) call(at(d, 17, 20), "hangup"); if (d % 11 === 7) call(at(d, 14, 5), "existing", "Question about last week's job", N[d % 8], { called: true }); if (d % 6 === 2) call(at(d, 10, 40), "spam");
      if (d % 6 === 1 && d < 85) quote(at(d, 16, 31), N[(i + 3) % 8], J[(i + 2) % 8]);
      if (d % 2 === 0) for (let k = 0; k < 2; k++) ask(at(d, 11, k), (d + k) % 3 > 0);
      if (d % 4 === 0) { log(at(d, 7, 30), "newrev", 1); log(at(d, 8, 15), "review", 1, "5-star review answered", `Replied to ${N[i]}'s review.`); }
      if (d % 17 === 5) log(at(d, 14, 20), "web", 1, "Website updated", "Added a new town page."); if (d % 19 === 3) log(at(d, 10, 5), "google", 1, "Google profile updated", "Added new job photos.");
    }
    log(at(90, 10), "site", 1, "Website is live", "Quote requests go straight to your phone."); log(at(92, 9), "review", 12);
  }
  const joined = dayOf(now - span * DAY, tz);
  q.push(db.prepare("INSERT INTO dash (client_id,token,joined,trial_end,price,services,job,rate,trade,rating,rivals,listings,sample) VALUES (?,?,?,?,397,?,450,40,'plumbers',?,?,?,1)")
    .bind(id, keep || [...crypto.getRandomValues(new Uint8Array(24))].map(b => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""), joined, dayOf(Date.parse(joined + "T20:00:00Z") + 14 * DAY, tz), JSON.stringify(["calls", "reviews", "website", "seo"]),
      JSON.stringify(trial ? { r: 4.6, n: 49, was: 4.6 } : { r: 4.8, n: 72, was: 4.6 }), JSON.stringify([["Competitor A", 4.7, trial ? 1 : 3], ["Competitor B", 4.6, 1], ["Competitor C", 4.8, 0]]), JSON.stringify(["Google", "Apple Maps", "Yelp", "Bing"])));
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return (await db.prepare("SELECT token FROM dash WHERE client_id=?").bind(id).first()).token;
}
