// The 4-text Google review sequence. One text about 2 hours after the job, then follow-ups
// 2, 4 and 7 days after the first. It stops when the customer taps through to Google, replies,
// writes to the owner privately, or texts STOP. Texts go out from the client's own Close number.
//
// textback_clients.review_mode: 0 = off, 1 = test (only ever texts the owner's own cell), 2 = live.

import { ensureTables, e164, fill, leadForPhone, sendSms } from "./texting.js";

const HOUR = 3600000, DAY = 24 * HOUR;
export const FIRST_AFTER = 2 * HOUR;
export const FOLLOW_UPS = [2 * DAY, 4 * DAY, 7 * DAY];   // counted from the first text
export const MAX_TEXTS = 4;
export const REASK = 180 * DAY;
export const DAILY_CAP = 60;
const OPEN = 9, CLOSE_AT = 20;                             // only text 9am to 8pm, shop's local time

export async function ensureReviewTables(db) {
  await ensureTables(db);
  const have = new Set((await db.prepare("PRAGMA table_info(textback_clients)").all()).results.map(c => c.name));
  const add = { review_mode: "INTEGER DEFAULT 0", review_url: "TEXT", sender_name: "TEXT", tz: "TEXT DEFAULT 'America/Los_Angeles'", form_key: "TEXT" };
  for (const [k, t] of Object.entries(add)) if (!have.has(k)) await db.prepare(`ALTER TABLE textback_clients ADD COLUMN ${k} ${t}`).run();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS review_texts (
      id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL, phone TEXT NOT NULL, first_name TEXT NOT NULL, job TEXT,
      token TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'active', sent INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER, first_sent_at INTEGER, last_sent_at INTEGER, clicked_at INTEGER, detail TEXT, created_at INTEGER NOT NULL)`),
    db.prepare("CREATE INDEX IF NOT EXISTS review_texts_due ON review_texts (status, next_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS review_texts_phone ON review_texts (client_id, phone)"),
  ]);
}

export const newToken = (n = 10) => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; return [...crypto.getRandomValues(new Uint8Array(n))].map(b => a[b % a.length]).join(""); };
const tidy = (v, n) => String(v ?? "").replace(/[\u0000-\u001f{}<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

function localHour(ms, tz) {
  try { return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(ms))); }
  catch { return localHour(ms, "America/Los_Angeles"); }
}
/** The same moment if the shop is in texting hours, otherwise the next 9am there. */
export function inHours(ms, tz) {
  let t = ms;
  for (let i = 0; i < 100; i++) { const h = localHour(t, tz); if (h >= OPEN && h < CLOSE_AT) return t; t = t - (t % (HOUR / 2)) + HOUR / 2; }
  return ms;
}

export function textFor(step, { client, row, base }) {
  const v = { first: row.first_name, sender: client.sender_name || "the team", business: client.business, job: row.job, link: `${base}/r/${row.token}` };
  const T = [
    (client.sender_name ? "Hi {first}, it's {sender} from {business}. " : "Hi {first}, it's {business}. ") +
      (row.job ? "Thanks for having us out for the {job}. " : "Thanks for having us out. ") +
      "Would you leave us a quick Google review? It really helps a small shop like ours: {link} Reply STOP to opt out.",
    (client.sender_name ? "Hi {first}, {sender} again. " : "Hi {first}, {business} again. ") + "If you've got 30 seconds, a review would mean a lot to our team: {link}",
    "Quick check, {first}: is everything OK " + (row.job ? "with the {job}" : "with the work we did") + "? If anything's off, just reply here and we'll take care of it. Otherwise a review helps your neighbors find us: {link}",
    "Last ask, promise. Thanks again for choosing {business}, {first}. {link}",
  ];
  return fill(T[step], v);
}

/** Add a finished job. Returns {ok} or {ok:false, error}. */
export async function addCustomer(db, client, { first, phone, job }, now = Date.now()) {
  const p = e164(phone), name = tidy(first, 40).split(" ")[0];
  if (!name) return { ok: false, error: "name" };
  if (!p) return { ok: false, error: "phone" };
  if (!client.review_mode || !client.review_url) return { ok: false, error: "not_ready" };
  if (client.review_mode === 1 && p !== client.owner_cell) return { ok: false, error: "test_mode" };
  const prev = await db.prepare("SELECT status, created_at FROM review_texts WHERE client_id=? AND phone=? ORDER BY (status='opted_out') DESC, id DESC LIMIT 1").bind(client.id, p).first();
  if (prev?.status === "opted_out") return { ok: false, error: "opted_out" };
  if (client.review_mode === 2 && prev && now - prev.created_at < REASK) return { ok: false, error: "asked_recently" };
  if (client.review_mode === 1 && prev?.status === "active") return { ok: false, error: "asked_recently" };
  const today = await db.prepare("SELECT COUNT(*) n FROM review_texts WHERE client_id=? AND created_at > ?").bind(client.id, now - DAY).first();
  if (today.n >= DAILY_CAP) return { ok: false, error: "daily_limit" };
  const token = newToken(), next = inHours(now + FIRST_AFTER, client.tz);
  await db.prepare("INSERT INTO review_texts (client_id, phone, first_name, job, token, next_at, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(client.id, p, name, tidy(job, 60) || null, token, next, now).run();
  return { ok: true, token, next_at: next };
}

/** Send whatever is due. `send` is swappable for tests. */
export async function runDue(env, { base = "https://getnitso.com", now = Date.now(), send = sendSms, lead = leadForPhone, limit = 25 } = {}) {
  const db = env.REVIEWS_DB; await ensureReviewTables(db);
  const { results } = await db.prepare(`SELECT r.*, c.business, c.close_number, c.owner_cell, c.sender_name, c.tz, c.review_mode, c.review_url, c.enabled
    FROM review_texts r JOIN textback_clients c ON c.id=r.client_id
    WHERE r.status='active' AND r.next_at<=? AND c.enabled=1 AND c.review_mode>0 ORDER BY r.next_at LIMIT ?`).bind(now, limit).all();
  const out = { due: results.length, sent: 0, failed: 0, moved: 0 };
  for (const r of results) {
    if (r.review_mode === 1 && r.phone !== r.owner_cell) continue;
    const ok = inHours(now, r.tz);
    if (ok !== now) { await db.prepare("UPDATE review_texts SET next_at=? WHERE id=?").bind(ok, r.id).run(); out.moved++; continue; }
    const step = r.sent, first = r.first_sent_at || now, last = step + 1 >= MAX_TEXTS;
    const next = last ? null : inHours(Math.max(first + FOLLOW_UPS[step], now + DAY), r.tz);
    // Claim the step before sending, so a crash or an overlapping run can never text someone twice.
    const claim = await db.prepare("UPDATE review_texts SET sent=?, first_sent_at=?, last_sent_at=?, next_at=?, status=? WHERE id=? AND sent=? AND status='active'")
      .bind(step + 1, first, now, next, last ? "finished" : "active", r.id, step).run();
    if (!claim.meta?.changes) continue;
    let res;
    try {
      const who = await lead(env, r.phone, `${r.first_name} (customer of ${r.business})`, `Google review request for ${r.business}`);
      res = who.lead_id ? await send(env, { from: r.close_number, to: r.phone, text: textFor(step, { client: r, row: r, base }), ...who }) : { ok: false, detail: "no lead" };
    } catch (e) { res = { ok: false, detail: String(e.message || e) }; }
    if (res.ok) { out.sent++; await db.prepare("UPDATE review_texts SET fails=0, detail=NULL WHERE id=?").bind(r.id).run(); continue; }
    out.failed++;
    const fails = r.fails + 1, dead = fails >= 3;
    await db.prepare("UPDATE review_texts SET sent=?, first_sent_at=?, last_sent_at=?, fails=?, next_at=?, status=CASE WHEN status IN ('active','finished') THEN ? ELSE status END, detail=? WHERE id=?")
      .bind(step, r.first_sent_at, r.last_sent_at, fails, now + 2 * HOUR, dead ? "failed" : "active", String(res.detail).slice(0, 200), r.id).run();
  }
  return out;
}

/** A customer texted back: STOP is permanent, anything else ends this sequence. */
export async function stopForReply(db, clientId, phone, text) {
  await ensureReviewTables(db);
  const stop = /^\W*(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|optout|opt out)\W*$/i.test(text);
  if (stop) await db.prepare("UPDATE review_texts SET status='opted_out', next_at=NULL WHERE client_id=? AND phone=?").bind(clientId, phone).run();
  else await db.prepare("UPDATE review_texts SET status='replied', next_at=NULL WHERE client_id=? AND phone=? AND status='active'").bind(clientId, phone).run();
}
