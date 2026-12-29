// Everything that comes in, for every client and for our own line, in Slack. One card each, in a channel by type:
//   in-calls  in-texts  in-quotes  in-reviews  in-emails   and needs-you, which only gets what nobody has dealt with.
// It reads what the other jobs already saved, so a problem here can never stop a customer's call, text or quote from going through.
// A card stays open until it's really dealt with: the owner texts C, Peter texts back, the review has a reply, or someone taps Handled.
// Runs every 5 minutes (functions/api/review-texts.js) and again right after a call, text or quote comes in. Nothing here ever texts a customer.
import { slack, set, esc, ME } from "./slack.js";
import { ensureAnswerTables, clean } from "./answer.js";
import { ensureReviewTables } from "./reviewtexts.js";
import { ensureDesk } from "./desktext.js";
import { ensureInbox } from "./inbox.js";
import { ensureSetups } from "./setup.js";
import { ensure as ensureScan, dfs } from "./scan.js";
import { ensureDashTables } from "./dash.js";
import { pretty } from "./texting.js";

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, TZ = "America/Los_Angeles", POSTS = 10, TEAM = "https://nitsoai.slack.com";
export const ROOMS = {
  calls: ["in-calls", "Every call we answer or catch, for every client and our own line."],
  texts: ["in-texts", "Every text that comes in, for every client and our own line."],
  quotes: ["in-quotes", "Every quote request from every client's website."],
  reviews: ["in-reviews", "New Google reviews, private complaints, and review links opened."],
  emails: ["in-emails", "Email replies that need Peter to answer."],
  needs: ["needs-you", "Only what's still open and overdue. Empty is good. A list lands here every morning at 8."],
};
const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
const J = s => { try { return JSON.parse(s) || {}; } catch { return {}; } };
const clip = (s, n = 600) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const at = ms => new Date(ms).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" });
const hourOf = ms => Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(ms)));
const dayOf = ms => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
const ago = ms => ms < HOUR ? `${Math.max(1, Math.round(ms / MIN))} minutes` : ms < 2 * DAY ? `${Math.round(ms / HOUR)} hour${Math.round(ms / HOUR) === 1 ? "" : "s"}` : `${Math.round(ms / DAY)} days`;
const tel = p => p ? `<tel:${p}|${pretty(p)}>` : "number hidden";
const awake = ms => { const h = hourOf(ms); return h >= 8 && h < 20; };

export async function ensureFeed(db) {
  // state: open = someone has to do something, info = nothing to do, done = dealt with, part = added under an open card, old = was there before we started watching
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS feed (
      id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, cat TEXT NOT NULL, client_id INTEGER, shop TEXT, phone TEXT, title TEXT NOT NULL, body TEXT, wait TEXT, link TEXT,
      urgent INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, at INTEGER NOT NULL, due INTEGER, ch TEXT, ts TEXT, posting INTEGER, nag_ts TEXT, nagged_at INTEGER, done_at INTEGER, done_by TEXT)`),
    db.prepare("CREATE INDEX IF NOT EXISTS feed_state ON feed (state, due)"), db.prepare("CREATE INDEX IF NOT EXISTS feed_phone ON feed (cat, phone, client_id)"),
  ]);
}
/** Writes one thing down. The key makes it impossible to have the same thing twice. */
export async function add(db, x) {
  return !!(await db.prepare("INSERT OR IGNORE INTO feed (key,cat,client_id,shop,phone,title,body,wait,link,urgent,state,at,due) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(x.key, x.cat, x.client_id ?? null, x.shop || null, x.phone || null, x.title, x.body || null, x.wait || null, x.link || null, x.urgent ? 1 : 0, x.state || "open", x.at, x.state && x.state !== "open" ? null : x.due ?? x.at + 3 * HOUR).run()).meta?.changes;
}

const STOP = /^\W*(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|optout|opt out)\W*$/i;
/** A text to a client's number, saved with its words before anything else happens to it. Never throws. */
export async function textIn(db, { id, client, from, to, text, now = Date.now() }) {
  try {
    await ensureFeed(db); if (!id) return false;
    const owner = client && from === client.owner_cell; if (owner && client.slug === "nitso-test") return false;
    const stop = STOP.test(text);
    return await add(db, { key: "sms:" + id, cat: "texts", client_id: client?.id, shop: client?.business || `Our number ${pretty(to)}, not set up for any client`, phone: from, at: now,
      title: owner ? "The owner texted us" : stop ? "Asked for no more texts" : "Text from a customer", body: text, state: stop && !owner ? "info" : "open",
      wait: owner ? "He's talking to us. Nobody else sees this." : client ? "We passed it to the owner. Check he answered." : "Nobody else sees this.", urgent: owner, due: owner || !client ? now + 30 * MIN : now + 3 * HOUR });
  } catch (e) { console.log("feed text", String(e)); return false; }
}

/** Reads what the other jobs saved and writes down anything new. */
export async function collect(db, now = Date.now()) {
  let since = Number(await get(db, "feed_since")); if (!since) { since = now; await set(db, "feed_since", now); }
  const from = Math.max(since, now - 3 * DAY), all = (q, ...a) => db.prepare(q).bind(...a).all().then(r => r.results), nu = k => `NOT EXISTS (SELECT 1 FROM feed f WHERE f.key=${k})`;

  // Calls the assistant answered. Give the summary ten minutes to arrive before posting without it.
  for (const r of await all(`SELECT a.*, c.business, c.slug, c.answer_mode, c.answer_cfg FROM answer_calls a JOIN textback_clients c ON c.id=a.client_id WHERE c.enabled=1 AND a.started_at>? AND a.kind NOT IN ('spam','wrong') AND (a.kind!='pending' OR a.started_at<?) AND ${nu("'call:'||a.call_id")} ORDER BY a.id LIMIT 40`, from, now - 10 * MIN)) {
    const g = J(r.answer_cfg), desk = !!g.desk, test = r.answer_mode === 1, num = r.callback || r.phone, hung = r.kind === "hangup";
    const done = r.called_at || r.outcome, info = hung || (test && !desk);
    await add(db, { key: "call:" + r.call_id, cat: "calls", client_id: r.client_id, shop: g.demo ? "Demo line" : test ? `${r.business} (testing)` : desk ? "Nitso AI, our line" : r.business, phone: num, at: r.started_at,
      title: `${r.urgent && !desk ? "URGENT. " : ""}${desk ? (r.urgent ? "Asked us to stop calling" : { job: "Interested in us", existing: "A client called", hangup: "Hung up", pending: "Call with no details" }[r.kind] || "Caller") : ({ job: "New job", existing: "Existing customer", hangup: "Hung up", pending: "Call with no details" }[r.kind] || "Caller")}${r.name ? `: ${r.name}` : ""}`,
      body: [r.job, r.details, r.address].filter(Boolean).join("\n") || (hung ? (r.caller_text === 1 ? "We texted them back." : "They left nothing.") : ""),
      state: done ? "done" : info ? "info" : "open", urgent: r.urgent && !desk, wait: desk ? "Call them back." : "Waiting on the owner to call back.", due: desk ? r.started_at + 2 * HOUR : (r.call_by || r.started_at) + (r.urgent ? 15 * MIN : HOUR) });
  }

  // Missed calls we texted back, quote requests, private notes. Also any text whose words didn't get saved as it came in.
  for (const r of await all(`SELECT l.*, CAST(strftime('%s',l.at) AS INTEGER)*1000 ms, c.business, c.slug FROM textback_log l JOIN textback_clients c ON c.id=l.client_id WHERE c.enabled=1 AND l.kind IN ('missed','quote','note','reply') AND l.at>datetime(?,'unixepoch') AND (l.detail!='pending' OR l.at<datetime(?,'unixepoch')) AND ${nu("(CASE WHEN l.kind='reply' THEN 'sms:'||l.call_id ELSE 'log:'||l.id END)")} ORDER BY l.id LIMIT 40`, Math.floor(from / 1000), Math.floor((now - 5 * MIN) / 1000))) {
    const d = J(r.detail); if (d.sending && r.ms > now - 5 * MIN) continue;   // its texts are going out right now
    const b = { client_id: r.client_id, shop: r.business, phone: r.phone, at: r.ms, key: "log:" + r.id };
    if (r.kind === "reply") await add(db, { ...b, key: "sms:" + r.call_id, cat: "texts", title: "Text from a customer", body: "The words didn't save. Read it in Close.", wait: "Check the owner answered." });
    else if (r.kind === "missed" && r.slug === "nitso-test") await add(db, { ...b, cat: "calls", shop: "Robert's line", title: "Called us back, nobody picked up", wait: "Call them back.", due: r.ms + 2 * HOUR });
    else if (r.kind === "missed") await add(db, { ...b, cat: "calls", title: "Missed call", body: r.ok ? "We texted them back." : "Our text to them did NOT go through.", wait: d.owner === false ? "The owner was NOT told. His text didn't go through." : "Waiting on the owner to call back.", urgent: d.owner === false || !r.ok, due: d.owner === false || !r.ok ? r.ms : r.ms + 3 * HOUR });
    else if (r.kind === "quote") await add(db, { ...b, cat: "quotes", title: `Quote request${d.name ? `: ${clean(d.name, 40)}` : ""}`, body: d.job, wait: d.owner === false ? "The owner was NOT told. His text didn't go through." : "Waiting on the owner to call.", urgent: d.owner === false, due: d.owner === false ? r.ms : r.ms + 3 * HOUR });
    else await add(db, { ...b, cat: "reviews", title: "Private complaint, not on Google", body: d.note, wait: r.ok ? "Sent to the owner. Check he called them." : "The owner was NOT told. His text didn't go through.", urgent: true, due: r.ok ? r.ms + 2 * HOUR : r.ms });
  }

  for (const r of await all(`SELECT r.id, r.first_name, r.job, r.phone, r.clicked_at, r.client_id, c.business FROM review_texts r JOIN textback_clients c ON c.id=r.client_id WHERE c.enabled=1 AND c.review_mode=2 AND r.clicked_at>? AND ${nu("'rev:'||r.id")} LIMIT 40`, from))
    await add(db, { key: "rev:" + r.id, cat: "reviews", client_id: r.client_id, shop: r.business, phone: r.phone, at: r.clicked_at, title: `${r.first_name} opened the Google review page`, body: r.job, state: "info" });

  // Our own line. Nico answers most of these. Open only when he said Peter would, or couldn't.
  for (const r of await all(`SELECT t.*, p.name, p.shop, p.lead_id FROM desk_texts t LEFT JOIN desk_people p ON p.phone=t.phone WHERE t.dir='in' AND t.at>? AND (t.kind IS NOT NULL AND t.kind!='answering' OR t.at<?) AND COALESCE(t.kind,'')!='auto' AND ${nu("'desk:'||t.id")} ORDER BY t.id LIMIT 40`, from, now - 5 * MIN)) {
    const mine = r.kind === "answered" && !r.note, stop = r.kind === "keyword";
    await add(db, { key: "desk:" + r.id, cat: "texts", shop: "Nitso AI, our line", phone: r.phone, at: r.at, title: stop ? `${r.shop || r.name || "They"} sent a keyword` : `Text from ${r.shop || r.name || "someone new"}`, body: r.text, state: mine || stop ? "info" : "open",
      wait: stop ? null : mine ? "Nico answered." : r.note === "failed" ? "Nico's answer did NOT send. Text them." : r.note === "handoff" ? "Nico told them you'd text back." : r.note === "start" ? "They want to sign up. Nico sent the link. Good time to call." : "Nobody has answered this yet.", due: r.note === "failed" ? r.at : r.at + HOUR, link: r.lead_id ? `https://app.close.com/lead/${r.lead_id}/` : null });
  }

  // Email replies waiting on Peter, however old: these are the ones that get forgotten.
  for (const r of await all(`SELECT * FROM inbox_replies WHERE status='waiting' AND ${nu("'mail:'||id")} ORDER BY id LIMIT 20`))
    await add(db, { key: "mail:" + r.id, cat: "emails", shop: r.business || r.lead || "Someone", phone: r.phone, at: r.at || now, title: "Email reply", body: r.said, wait: "An answer is written. Open it, check it, send it.", link: r.token ? `https://getnitso.com/i/${r.token}` : null, due: (r.at || now) + 4 * HOUR });
}

/** Closes what got dealt with somewhere else, and flags a call whose text never reached the owner. */
export async function settle(db, now = Date.now()) {
  const shut = (id, by, when) => db.prepare("UPDATE feed SET state='done', done_at=?, done_by=? WHERE id=? AND state='open'").bind(when || now, by, id).run(), changed = [];
  const open = q => db.prepare(q).all().then(r => r.results);
  for (const r of await open("SELECT f.id, a.called_at, a.outcome, a.outcome_at FROM feed f JOIN answer_calls a ON f.key='call:'||a.call_id WHERE f.state='open' AND (a.called_at IS NOT NULL OR a.outcome IS NOT NULL)")) { await shut(r.id, r.outcome === "booked" ? "the owner, and it booked" : "the owner", r.called_at || r.outcome_at); changed.push(r.id); }
  for (const r of await open("SELECT f.id, MIN(o.at) w FROM feed f JOIN desk_texts o ON o.phone=f.phone AND o.dir='out' AND o.kind='peter' AND o.at>f.at WHERE f.state='open' AND f.key LIKE 'desk:%' GROUP BY f.id")) { await shut(r.id, "you, by text", r.w); changed.push(r.id); }
  for (const r of await open("SELECT f.id FROM feed f JOIN inbox_replies m ON f.key='mail:'||m.id WHERE f.state='open' AND m.status!='waiting'")) { await shut(r.id, "you, by email"); changed.push(r.id); }
  for (const r of (await db.prepare("SELECT f.id FROM feed f JOIN answer_calls a ON f.key='call:'||a.call_id JOIN textback_clients c ON c.id=a.client_id WHERE f.state='open' AND f.wait NOT LIKE '%NOT told%' AND a.owner_text=0 AND c.answer_mode=2 AND a.started_at<?").bind(now - 15 * MIN).all()).results) {
    await db.prepare("UPDATE feed SET wait='The owner was NOT told. His text didn''t go through.', urgent=1, due=? WHERE id=?").bind(now, r.id).run(); changed.push(r.id); }
  return changed;
}

const later = (db, id) => db.prepare("INSERT INTO textback_settings (k,v) VALUES (?,'1') ON CONFLICT(k) DO NOTHING").bind("feed_draw:" + id).run();   // redrawn on the next run
/** One of us called someone back from Close. Closes what they were waiting for on our own lines. A client's customers are his to call. */
export async function calledBack(db, phone, now = Date.now()) {
  try { await ensureFeed(db); if (!phone) return 0;
    const L = (await db.prepare("SELECT id FROM feed WHERE state='open' AND phone=? AND (key LIKE 'desk:%' OR shop IN ('Nitso AI, our line','Robert''s line'))").bind(phone).all()).results;
    for (const r of L) { await db.prepare("UPDATE feed SET state='done', done_at=?, done_by='a call back from Close' WHERE id=? AND state='open'").bind(now, r.id).run(); await later(db, r.id); } return L.length;
  } catch (e) { console.log("feed call back", String(e)); return 0; }
}

/* ---------- cards ---------- */

const sec = text => ({ type: "section", text: { type: "mrkdwn", text: text.slice(0, 2900) } }), small = text => ({ type: "context", elements: [{ type: "mrkdwn", text: text.slice(0, 1900) }] });
const button = (text, action_id, id, style) => ({ type: "button", text: { type: "plain_text", text }, action_id, value: "feed:" + id, ...(style ? { style } : {}) });
const jump = r => `${TEAM}/archives/${r.ch}/p${String(r.ts).replace(".", "")}`;
const by = r => /^<@U[A-Z0-9]+>$/.test(r.done_by || "") ? r.done_by : esc(r.done_by || "someone");
const DOT = r => r.state === "done" ? "✅" : r.state !== "open" ? "▫️" : r.urgent ? "🔴" : "🟡";
export function card(r, x = {}) {
  const B = [sec(`${DOT(r)} *${esc(r.shop || "")}*\n${esc(r.title)}${r.phone ? ` · ${tel(r.phone)}` : ""}${r.body ? "\n" + esc(r.body).split("\n").map(l => "> " + l).join("\n") : ""}`)];
  const go = [r.link && `<${r.link}|${r.cat === "emails" ? "Open the answer" : r.cat === "reviews" ? "See it on Google" : "Open in Close"}>`, x.dash && `<https://getnitso.com/d/${x.dash}|Dashboard>`, x.channel && `<#${x.channel}>`].filter(Boolean);
  B.push(small([at(r.at), r.state === "open" ? esc(r.wait || "") : r.state === "done" ? `Handled by ${by(r)}${r.done_at ? `, ${at(r.done_at)}` : ""}` : esc(r.wait || "Nothing to do"), ...go].filter(Boolean).join("  ·  ")));
  if (r.state === "open") B.push({ type: "actions", elements: [button("Handled", "fdone", r.id, "primary")] });
  else if (r.state === "done" && /^<@/.test(r.done_by || "")) B.push({ type: "actions", elements: [button("Not done yet", "fopen", r.id)] });
  return B;
}
const line = r => `${r.shop}: ${r.title}`;
const extras = async (db, r) => r.client_id ? await db.prepare("SELECT (SELECT token FROM dash WHERE client_id=c.id) dash, (SELECT channel FROM setups WHERE json_extract(line,'$.slug')=c.slug AND channel LIKE 'C%' LIMIT 1) channel FROM textback_clients c WHERE c.id=?").bind(r.client_id).first() || {} : {};
const row = (db, id) => db.prepare("SELECT * FROM feed WHERE id=?").bind(id).first();

export async function redraw(db, t, id) {
  const r = await row(db, id); if (!r?.ts || r.state === "part") return;
  await slack(t, "chat.update", { channel: r.ch, ts: r.ts, text: line(r), blocks: card(r, await extras(db, r)), unfurl_links: false });
  const needs = J(await get(db, "feed_rooms")).needs;
  if (r.nag_ts && needs) await slack(t, "chat.update", { channel: needs, ts: r.nag_ts, text: line(r), blocks: r.state === "open" ? nag(r, r.nagged_at || Date.now()) : [sec(`✅ ~${esc(line(r))}~  Handled by ${by(r)}.`)], unfurl_links: false });
}
const nag = (r, now) => [sec(`🔴 *${esc(r.shop || "")}*\n${esc(r.title)}${r.phone ? ` · ${tel(r.phone)}` : ""}${r.body ? "\n> " + esc(clip(r.body, 200)) : ""}\n*Open for ${ago(now - r.at)}.* ${esc(r.wait || "")}`), { type: "actions", elements: [button("Handled", "fdone", r.id, "primary"), { type: "button", text: { type: "plain_text", text: "See it" }, url: r.link && r.cat === "emails" ? r.link : jump(r), action_id: "flink" }] }];

/** Makes the channels once. Archived or deleted ones get made again, so nothing is ever posted into a hole. */
export async function rooms(db, t, now = Date.now()) {
  const R = J(await get(db, "feed_rooms")); if (Object.keys(ROOMS).every(k => R[k])) return R;
  const busy = Number(await get(db, "feed_making")); if (busy && now - busy < 5 * MIN) return R; await set(db, "feed_making", now);
  for (const [k, [name, topic]] of Object.entries(ROOMS)) if (!R[k]) {
    for (let i = 1; i < 6 && !R[k]; i++) { const r = await slack(t, "conversations.create", { name: i > 1 ? `${name}-${i}` : name, is_private: true }); if (r.ok) R[k] = r.channel.id; else if (r.error !== "name_taken") break; }
    if (!R[k]) continue;
    await set(db, "feed_rooms", JSON.stringify(R)); await slack(t, "conversations.invite", { channel: R[k], users: ME }); await slack(t, "chat.postMessage", { channel: R[k], text: topic });
  }
  await db.prepare("DELETE FROM textback_settings WHERE k='feed_making'").run(); return R;
}
const GONE = new Set(["channel_not_found", "is_archived", "not_in_channel"]);
async function lost(db, k) { const R = J(await get(db, "feed_rooms")); delete R[k]; await set(db, "feed_rooms", JSON.stringify(R)); }

/** Posts what hasn't been posted. Each one is claimed first. If Slack is down it stays in line and goes out next time. */
export async function post(db, t, R, now = Date.now()) {
  let n = 0; const L = (await db.prepare("SELECT * FROM feed WHERE ts IS NULL AND state IN ('open','info','done') AND (posting IS NULL OR posting<?) ORDER BY urgent DESC, id LIMIT ?").bind(now - 2 * MIN, POSTS).all()).results;
  for (const r of L) {
    if (!R[r.cat]) continue;
    if (!(await db.prepare("UPDATE feed SET posting=? WHERE id=? AND ts IS NULL AND (posting IS NULL OR posting<?)").bind(now, r.id, now - 2 * MIN).run()).meta?.changes) continue;
    // Someone who sends three texts is one conversation: the rest go under the first card.
    const top = r.cat === "texts" && r.phone ? await db.prepare("SELECT * FROM feed WHERE cat='texts' AND phone=? AND COALESCE(client_id,0)=? AND id<? AND ts IS NOT NULL AND state=? AND at>? ORDER BY id DESC LIMIT 1").bind(r.phone, r.client_id || 0, r.id, r.state, now - DAY).first() : null;
    const p = await slack(t, "chat.postMessage", { channel: R[r.cat], text: line(r), unfurl_links: false, ...(top ? { thread_ts: top.ts, reply_broadcast: r.state === "open", blocks: [sec(`${esc(r.title)}\n> ${esc(r.body || "")}`)] } : { blocks: card(r, await extras(db, r)) }) });
    if (p.ok) { await db.prepare("UPDATE feed SET ch=?, ts=?, posting=NULL, state=CASE WHEN ? THEN 'part' ELSE state END WHERE id=?").bind(R[r.cat], p.ts, top ? 1 : 0, r.id).run(); n++; }
    else { await db.prepare("UPDATE feed SET posting=NULL WHERE id=?").bind(r.id).run(); if (GONE.has(p.error)) { await lost(db, r.cat); delete R[r.cat]; } else if (p.error === "ratelimited") break; }
  }
  return n;
}

/** Still open past its time: into needs-you with Peter's name on it, once. Nights wait for morning unless it's urgent. */
export async function chase(db, t, R, now = Date.now()) {
  if (!R.needs) return 0; let n = 0;
  for (const r of (await db.prepare("SELECT * FROM feed WHERE state='open' AND ts IS NOT NULL AND nagged_at IS NULL AND due<=? ORDER BY urgent DESC, due LIMIT 10").bind(now).all()).results) {
    if (!r.urgent && !awake(now)) continue;
    if (!(await db.prepare("UPDATE feed SET nagged_at=? WHERE id=? AND nagged_at IS NULL AND state='open'").bind(now, r.id).run()).meta?.changes) continue;
    const p = await slack(t, "chat.postMessage", { channel: R.needs, text: `<@${ME}> Still open. ${esc(line(r))}`, blocks: [sec(`<@${ME}>`), ...nag(r, now)], unfurl_links: false });
    if (p.ok) { await db.prepare("UPDATE feed SET nag_ts=? WHERE id=?").bind(p.ts, r.id).run(); n++; } else { await db.prepare("UPDATE feed SET nagged_at=NULL WHERE id=?").bind(r.id).run(); if (GONE.has(p.error)) { await lost(db, "needs"); break; } }
  }
  return n;
}

/** 8 every morning, even when there's nothing, so a quiet channel always means it's clear and never that it broke. */
export async function morning(db, t, R, now = Date.now()) {
  if (!R.needs || hourOf(now) !== 8 || (await get(db, "feed_morning")) === dayOf(now)) return false; await set(db, "feed_morning", dayOf(now));
  const open = (await db.prepare("SELECT * FROM feed WHERE state='open' AND ts IS NOT NULL ORDER BY urgent DESC, at LIMIT 200").all()).results, y = Object.fromEntries((await db.prepare("SELECT cat, COUNT(*) n FROM feed WHERE at>? AND state!='old' GROUP BY cat").bind(now - DAY).all()).results.map(r => [r.cat, r.n]));
  const m = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, sum = `Last 24 hours: ${[m(y.calls || 0, "call"), m(y.texts || 0, "text"), m(y.quotes || 0, "quote"), m(y.reviews || 0, "review update"), ...(y.emails ? [m(y.emails, "email")] : [])].join(", ")}.`;
  const B = open.length ? [sec(`<@${ME}> *${open.length} still open*`), ...Object.keys(ROOMS).filter(k => open.some(r => r.cat === k)).map(k => { const L = open.filter(r => r.cat === k); return sec(`*${k[0].toUpperCase() + k.slice(1)}*\n${L.slice(0, 12).map(r => `${DOT(r)} <${jump(r)}|${esc(clip(line(r), 90))}>, ${ago(now - r.at)}`).join("\n")}${L.length > 12 ? `\nand ${L.length - 12} more` : ""}`); })] : [sec("✅ *All clear.* Nothing is waiting on anyone.")];
  const p = await slack(t, "chat.postMessage", { channel: R.needs, text: open.length ? `${open.length} still open` : "All clear", blocks: [...B, small(sum)], unfurl_links: false }); if (!p.ok) await set(db, "feed_morning", ""); return p.ok;
}

/* ---------- new Google reviews ---------- */

export const placeOf = u => (/[?&]place_?id=([\w-]{20,})/i.exec(u || "") || [])[1] || null;
/** Looks at each live client's Google reviews every 6 hours. We promise a reply within 24, so a new one goes overdue at 12. */
export async function googleReviews(env, now = Date.now()) {
  const db = env.REVIEWS_DB; if (!env.DATAFORSEO_LOGIN) return 0; let n = 0; await ensureScan(db);
  for (const c of (await db.prepare("SELECT id, business, review_url FROM textback_clients WHERE enabled=1 AND review_mode=2 LIMIT 200").all()).results) try {
    const pid = placeOf(c.review_url), k = "feed_g:" + c.id, s = J(await get(db, k));
    if (!pid) { await add(db, { key: "gset:" + c.id, cat: "reviews", client_id: c.id, shop: c.business, at: now, title: "I can't see their Google reviews yet", body: "Their review link needs the long kind with placeid= in it. Ask Claude to fix it.", wait: "Until then, new reviews won't show up here.", due: now }); continue; }
    if (!s.task) { if (s.next > now || n >= 5) continue; const p = await dfs(env, "business_data/google/reviews/task_post", { place_id: pid, location_code: 2840, language_code: "en", depth: 20, sort_by: "newest" }, { guess: .003 }); n++; await set(db, k, JSON.stringify(p.id && p.code === 20100 ? { ...s, task: p.id, at: now } : { ...s, next: now + HOUR, fails: (s.fails || 0) + 1 })); if ((s.fails || 0) === 5) await add(db, { key: `gfail:${c.id}:${dayOf(now)}`, cat: "reviews", client_id: c.id, shop: c.business, at: now, title: "Checking their Google reviews keeps failing", wait: "Look at their reviews by hand today. Ask Claude to fix it.", due: now }); continue; }
    if (now - s.at < 4 * MIN) continue;
    const g = await dfs(env, "business_data/google/reviews/task_get/" + s.task);
    if (g.code === 40601 || g.code === 40602 || g.code === 0) { if (now - s.at > 2 * HOUR) await set(db, k, JSON.stringify({ ...s, task: null, next: now })); continue; }
    if (g.code !== 20000) { await set(db, k, JSON.stringify({ ...s, task: null, next: now + HOUR, fails: (s.fails || 0) + 1 })); continue; }
    for (const i of (g.result?.items || []).filter(i => i?.rating && i.review_id)) {
      const key = `g:${c.id}:${i.review_id}`, answered = !!String(i.owner_answer || "").trim(), stars = i.rating.value;
      const fresh = await add(db, { key, cat: "reviews", client_id: c.id, shop: c.business, at: now, state: !s.seen ? "old" : answered ? "info" : "open", title: `New ${stars}-star Google review from ${clip(i.profile_name || "someone", 40)}`, body: clip(i.original_review_text || i.review_text, 900) || "No words, just stars.", link: /^https:\/\/(www\.)?google\./.test(i.review_url || "") ? i.review_url : null, urgent: stars <= 3, wait: stars <= 3 ? "Needs a reply. Get the owner's okay first." : "Needs a reply within 24 hours.", due: now + (stars <= 3 ? 2 : 12) * HOUR });
      if (!fresh && answered) await db.prepare("UPDATE feed SET state='done', done_at=?, done_by='a reply on Google', nagged_at=COALESCE(nagged_at,?) WHERE key=? AND state='open'").bind(now, now, key).run().then(async r => { if (r.meta?.changes) await later(db, (await db.prepare("SELECT id FROM feed WHERE key=?").bind(key).first()).id); });
    }
    await set(db, k, JSON.stringify({ seen: 1, next: now + 6 * HOUR, fails: 0 }));
  } catch (e) { console.log("google reviews", c.id, String(e)); }
  return n;
}

/* ---------- the whole thing ---------- */

/** full = the 5-minute run. Right after something comes in, only the reading and posting happens. */
export async function runFeed(env, { now = Date.now(), full = true } = {}) {
  const db = env.REVIEWS_DB, t = await get(db, "slack_token"); if (!t) return { off: true };
  await ensureFeed(db); if (!full && !(await get(db, "feed_rooms"))) return { off: true };
  if (full) { await ensureAnswerTables(db); await ensureReviewTables(db); await ensureDesk(db); await ensureInbox(db); await ensureSetups(db); await ensureDashTables(db); }
  const R = full ? await rooms(db, t, now) : J(await get(db, "feed_rooms"));
  await collect(db, now); if (full) await googleReviews(env, now);
  const changed = await settle(db, now), posted = await post(db, t, R, now);
  for (const id of changed) await redraw(db, t, id);
  if (!full) return { posted };
  for (const { k } of (await db.prepare("SELECT k FROM textback_settings WHERE k LIKE 'feed_draw:%' LIMIT 10").all()).results) { await redraw(db, t, Number(k.slice(10))); await db.prepare("DELETE FROM textback_settings WHERE k=?").bind(k).run(); }
  return { posted, closed: changed.length, chased: await chase(db, t, R, now), morning: await morning(db, t, R, now) };
}
/** Right after a call, text or quote. It can fail all it likes: the 5-minute run picks up whatever it missed. */
export const soon = env => runFeed(env, { full: false }).catch(e => console.log("feed", String(e)));

/** Someone tapped Handled, or took it back. */
export async function tap(env, t, a) {
  const db = env.REVIEWS_DB, id = Number(String(a.value || "").slice(5)); if (!id) return; await ensureFeed(db);
  if (a.action_id === "fdone") await db.prepare("UPDATE feed SET state='done', done_at=?, done_by=? WHERE id=? AND state='open'").bind(Date.now(), `<@${a.user}>`, id).run();
  else await db.prepare("UPDATE feed SET state='open', done_at=NULL, done_by=NULL, nagged_at=NULL, nag_ts=NULL, due=? WHERE id=? AND state='done'").bind(Date.now() + 3 * HOUR, id).run();
  await redraw(db, t, id);
}
