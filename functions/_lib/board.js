// Peter's own app at getnitso.com/hq/<token>: what happened today, in one place. Everything on it is read live from
// Close (calls, replies), Retell (Nico's calls) and our own database (voicemail emails, texts, sign-ups, clients).
import { API, auth, ensureTables, pretty } from "./texting.js";
import { retell } from "./retell.js";
import { isVoicemail } from "./vmail.js";
import { instantly } from "./inbox.js";
import { ensurePush } from "./push.js";

export const ROBERT = "user_04rrk0U9JNvuaALGrHbCvM6Hx7BxdjjvN7IMbm0o4wH", PETER = "user_uLFP4AHdeJL3jmp9wX7zobb3yrpJolpwSSzXt4OttbJ";
const NICO = "agent_e8fa6aea072c3fe82b9b0ce656", COLD = "aa23af62-77a0-462a-af20-9f92bb23739a", TZ = "America/Los_Angeles", DAY = 86400000, MINE = "+14254430398";
export const OURS = new Set(["lead_4UvzTgMQHnhcmCvZtokpspJAuymmseeHb2DfrluI6OE", "lead_YOFtFlhtJwrkUUspBw6d78TFouugAvRYc1ge34eHSmH", "lead_rr7Eow7HobAwNz69j4qBUw0mU1ax55byGRL8vFmjL8u"]);   // Peter and the test shop

export const ymd = ms => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
/** Midnight in Seattle for a date, daylight saving or not. */
export function midnight(day) { for (const h of [7, 8]) { const t = Date.parse(`${day}T0${h}:00:00Z`); if (ymd(t) === day && ymd(t - 1) !== day) return t; } return Date.parse(day + "T08:00:00Z"); }
export const time = ms => new Date(ms).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

/** What happened on a call, going by the note. Close says "answered" even for voicemail, so that is never used. */
export function outcome(c) {
  const n = (c.note || "").trim(), t = n.replace(/\s+/g, " ");
  if (!n) return ["none", "No note yet"];
  if (isVoicemail(c)) return ["vm", "Voicemail"];
  if (/mistake|wrong number/i.test(t)) return ["miss", "Not a real call"];
  if (/hung|hang/i.test(t)) return ["hung", "Hung up"];
  const away = /\bno (co-?)?owner|owners?\b.{0,14}\b(not|out|away|busy|unavailable|isn|wasn)|not the owner|(to|for) (the )?owner|owner'?s? (email|number)/i.test(t);
  const no = /not interested|said no/i.test(t);
  if (/\b(co-?)?owner\b/i.test(t) && !away) return ["owner", no ? "Owner said no" : "Talked to the owner"];
  if (/no answer|didn'?t (pick|answer)|disconnected|not in service|\bai\b|receptionist bot/i.test(t)) return ["miss", "Didn't reach anyone"];
  return ["person", no ? "Said no" : "Talked to someone"];
}

/** Who opened the voicemail email, from Close's own open tracking: lead -> how many times, and when last. */
export function opened(mail) {
  const out = {}; for (const m of mail) if (m.direction === "outgoing" && m.lead_id && /called you at|^(we|i) called /i.test(m.subject || "")) for (const o of m.opens || []) { const t = Date.parse(o.opened_at || ""); if (!t) continue; const e = out[m.lead_id] ||= { at: 0, n: 0 }; e.n++; e.at = Math.max(e.at, t); }
  return out;
}
const when = (t, now) => `${ymd(t) === ymd(now) ? "today" : ymd(t) === ymd(now - DAY) ? "yesterday" : new Date(t).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" })} at ${time(t)}`;
const GOAL = 10;
/** Peter's own calls: today's coins, and how many workdays in a row he hit the goal. Today only counts once he gets there; weekends never break it. */
export function game(calls, now = Date.now()) {
  const by = {}; for (const c of calls) if (c.direction === "outbound" && c.lead_id && !OURS.has(c.lead_id) && outcome(c)[0] !== "miss") { const d = ymd(Date.parse(c.date_created)); by[d] = (by[d] || 0) + 1; }
  const today = ymd(now), n = by[today] || 0; let streak = n >= GOAL ? 1 : 0;
  for (let i = 1; i < 60; i++) { const t = midnight(today) + DAY / 2 - i * DAY, d = ymd(t), hit = (by[d] || 0) >= GOAL, wd = new Date(t).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }); if (hit) streak++; else if (!/Sat|Sun/.test(wd)) break; }
  return { day: today, n, goal: GOAL, streak, best: Math.max(0, ...Object.values(by)) };
}
export const clean = (s, n) => String(s || "").replace(/\*\*/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim().slice(0, n);
export async function close(env, path) { const r = await fetch(API + path, { headers: auth(env) }); if (!r.ok) throw new Error(`Close ${r.status}`); return (await r.json()).data || []; }

export async function names(env, ids) {
  const db = env.REVIEWS_DB, out = {}, now = Date.now(); if (!ids.length) return out;
  await db.prepare("CREATE TABLE IF NOT EXISTS board_names (lead_id TEXT PRIMARY KEY, name TEXT, at INTEGER)").run();
  for (const r of (await db.prepare(`SELECT lead_id, name FROM board_names WHERE at > ? AND lead_id IN (SELECT value FROM json_each(?))`).bind(now - 7 * DAY, JSON.stringify(ids)).all()).results) out[r.lead_id] = r.name;
  const need = ids.filter(i => !out[i]).slice(0, 15);   // the rest come with the next refresh
  await Promise.all(need.map(async i => { try { const r = await fetch(`${API}/lead/${i}/?_fields=id,display_name`, { headers: auth(env) }); if (r.ok) out[i] = (await r.json()).display_name; } catch {} }));
  const got = need.filter(i => out[i]); if (got.length) await db.batch(got.map(i => db.prepare("INSERT OR REPLACE INTO board_names VALUES (?,?,?)").bind(i, out[i], now)));
  return out;
}

export async function board(env, back = 0, now = Date.now()) {
  const db = env.REVIEWS_DB; await ensureTables(db); await ensurePush(db);
  const day = ymd(midnight(ymd(now)) - back * DAY + DAY / 2), from = midnight(day), to = Math.min(midnight(ymd(from + DAY * 1.5)), now + 60000), iso = x => new Date(x).toISOString();
  const span = `date_created__gt=${iso(from)}&date_created__lt=${iso(to)}&_limit=100`, bad = [];
  const safe = (what, p, d = []) => p.catch(e => { bad.push(what); console.log("board", what, String(e)); return d; });
  const all = (sql, ...a) => db.prepare(sql).bind(...a).all().then(r => r.results);
  const F = "_fields=id,user_id,lead_id,note,duration,direction,remote_phone,date_created";
  const [rc, pc, mail, moved, nico, vm, texts, cold, onb, clients, vmAll, coldDay, coldAll, wins, fresh, scanUsd, scanLog, mine, mails] = await Promise.all([
    safe("Robert's calls", close(env, `/activity/call/?user_id=${ROBERT}&${span}&${F}`)),
    safe("your calls", close(env, `/activity/call/?user_id=${PETER}&${span}&${F}`)),
    safe("replies", close(env, `/activity/email/?${span}&_fields=id,lead_id,direction,sender,subject,body_preview,date_created,opens`)),
    safe("lead changes", close(env, `/activity/status_change/lead/?${span}&_fields=lead_id,new_status_label,date_created`)),
    safe("Nico's calls", retell(env, "POST", "/v3/list-calls", { filter_criteria: { agent: [{ agent_id: NICO }], start_timestamp: { type: "range", op: "bt", value: [from, to] } }, limit: 100 }).then(j => Array.isArray(j) ? j : j.items || j.calls || [])),
    safe("voicemail emails", all("SELECT lead_id, shop, email, ok, at, clicked_at FROM vm_emails WHERE at BETWEEN ? AND ? ORDER BY at DESC", from, to)),
    safe("Nico's texts", all("SELECT phone, dir, text, kind, at FROM desk_texts WHERE at BETWEEN ? AND ? ORDER BY at DESC", from, to)),
    safe("cold email replies", all("SELECT business, lead, said, status, at FROM inbox_replies WHERE at BETWEEN ? AND ? AND business NOT LIKE '%Test Shop%' ORDER BY at DESC", from, to)),
    safe("sign-ups", all("SELECT business_name, first_name, last_name, lead_id, created_at FROM onboarding WHERE upper(business_name) <> 'TEST' ORDER BY id DESC LIMIT 20")),
    safe("clients", all("SELECT c.business, d.token, d.joined, d.trial_end, d.price FROM dash d JOIN textback_clients c ON c.id=d.client_id WHERE d.sample=0 ORDER BY d.joined DESC")),
    safe("the email total", all("SELECT COUNT(*) n FROM vm_emails WHERE ok=1").then(r => r[0].n), null),
    // Cold emails to reviews shops (Instantly). Zero until that campaign starts.
    safe("cold emails", instantly(env, `/campaigns/analytics/daily?campaign_id=${COLD}&start_date=${day}&end_date=${day}`).then(r => (Array.isArray(r) ? r : []).reduce((a, x) => a + (x.sent || 0), 0)), null),
    safe("cold emails", instantly(env, `/campaigns/analytics?id=${COLD}`).then(r => (Array.isArray(r) ? r : [])[0]?.emails_sent_count || 0), null),
    safe("sales", all("SELECT * FROM wins WHERE at BETWEEN ? AND ? ORDER BY id DESC", from, to)),
    safe("sales", all("SELECT * FROM wins WHERE at > ? ORDER BY id DESC LIMIT 10", now - 7 * DAY)),
    // What the free shop scan cost that day (scan.js keeps the total by UTC day). Zero means nobody ran a new scan.
    safe("scan spend", all("SELECT usd FROM scan_spend WHERE day=?", new Date(from + DAY / 2).toISOString().slice(0, 10)).then(r => r[0]?.usd || 0).catch(() => 0), 0),
    // Each time somebody ran the scan on a shop that day (scan.js writes them down). The table appears with the first scan.
    safe("scans", all("SELECT name, at FROM scan_log WHERE at BETWEEN ? AND ? ORDER BY at DESC LIMIT 60", from, to).catch(() => [])),
    back ? null : safe("your streak", Promise.all([0, 100, 200].map(k => close(env, `/activity/call/?user_id=${PETER}&date_created__gt=${iso(now - 30 * DAY)}&_limit=100&_skip=${k}&_fields=id,lead_id,note,direction,date_created`))).then(a => a.flat())),
    // Opens can come days after the email went out, so today's page looks back over the last few hundred and keeps what it learns.
    back ? [] : safe("email opens", Promise.all([0, 100, 200].map(k => close(env, `/activity/email/?user_id=${PETER}&date_created__gt=${iso(now - 14 * DAY)}&_limit=100&_skip=${k}&_fields=id,lead_id,direction,subject,opens`))).then(a => a.flat())),
  ]);
  const calls = [...rc, ...pc].filter(c => c.direction === "outbound" && !OURS.has(c.lead_id)), back2 = mail.filter(m => m.direction === "incoming" && m.lead_id && !OURS.has(m.lead_id));
  const hot = moved.filter(m => m.new_status_label === "Interested" && !OURS.has(m.lead_id)), nm = await safe("shop names", names(env, [...new Set([...calls, ...back2, ...hot].map(x => x.lead_id).filter(Boolean))]), {});
  const link = id => id ? `https://app.close.com/lead/${id}/` : null, name = x => nm[x.lead_id] || pretty(x.remote_phone || "") || "Loading name";
  const ops = opened(mails), got = Object.entries(ops); if (got.length) await safe("email opens", db.batch(got.map(([id, o]) => db.prepare("UPDATE vm_emails SET opened_at=?, opens=? WHERE lead_id=? AND (opens IS NULL OR opens<?)").bind(o.at, o.n, id, o.n))));
  const openers = back ? [] : await safe("email opens", all("SELECT * FROM vm_emails WHERE opened_at IS NOT NULL OR clicked_at IS NOT NULL ORDER BY clicked_at IS NULL, clicked_at DESC, opened_at DESC LIMIT 60"));
  const seen = Object.fromEntries((await safe("email opens", all("SELECT lead_id, opened_at FROM vm_emails WHERE opened_at IS NOT NULL"))).map(o => [o.lead_id, o.opened_at])), mailed = new Set(vm.filter(v => v.ok).map(v => v.lead_id));
  const list = calls.map(c => { const [kind, label] = outcome(c), at = Date.parse(c.date_created); return { at, time: time(at), who: c.user_id === PETER ? "You" : "Robert", shop: name(c), url: link(c.lead_id), secs: c.duration || 0, kind, label, note: kind === "vm" ? "" : clean(String(c.note || "").split(/\n+/).map(x => x.trim()).filter(x => x && !/^talked to someone$/i.test(x)).map((x, i, l) => /[.!?:,]$/.test(x) || (l[i + 1] && !/^[A-Z]/.test(l[i + 1])) || /@\S+$/.test(x) ? x : x + ".").join(" "), 240), mailed: kind === "vm" && mailed.has(c.lead_id), opened: kind === "vm" && mailed.has(c.lead_id) && !!seen[c.lead_id] }; }).sort((a, b) => b.at - a.at);
  const R = list.filter(c => c.who === "Robert"), n = k => R.filter(c => k.includes(c.kind)).length;
  return {
    day, back, label: new Date(from + DAY / 2).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" }), bad: [...new Set(bad)],
    robert: { calls: R.length, people: n(["owner", "person"]), owners: n(["owner"]), vm: n(["vm"]), hung: n(["hung"]), talk: R.filter(c => ["owner", "person"].includes(c.kind)).reduce((a, c) => a + c.secs, 0), last: R[0]?.time || null },
    sent: { opened: vm.filter(v => v.ok && seen[v.lead_id]).length, day: vm.filter(v => v.ok).length + (coldDay || 0), total: (vmAll || 0) + (coldAll || 0), cold: coldDay || 0 },
    game: mine ? game(mine, now) : null,
    scans: { usd: Math.round((scanUsd || 0) * 100) / 100, list: (scanLog || []).map(x => ({ at: x.at, time: time(x.at), shop: x.name })) },
    openers: openers.map(o => ({ shop: o.shop, email: o.email, url: link(o.lead_id), times: o.opens || 0, opened: o.opened_at ? when(o.opened_at, now) : null, clicked: o.clicked_at ? when(o.clicked_at, now) : null, page: o.clicked_page })),
    wins: wins.map(w => ({ at: w.at, time: time(w.at), kind: w.kind, shop: w.shop, plan: w.plan, amount: w.amount })), fresh: fresh.map(({ id, kind, shop, plan, amount }) => ({ id, kind, shop, plan, amount })),
    calls: list, midnight: from, now: back ? null : now,
    hot: [...new Map(hot.map(h => [h.lead_id, { shop: name(h), url: link(h.lead_id) }])).values()],
    replies: [...back2.map(m => ({ at: Date.parse(m.date_created), shop: name(m), url: link(m.lead_id), said: clean(m.body_preview || m.subject, 260) })), ...cold.map(r => ({ at: r.at, shop: r.business || r.lead, url: null, said: clean(r.said, 260), answered: r.status === "sent" }))].sort((a, b) => b.at - a.at).map(r => ({ ...r, time: time(r.at) })),
    emails: vm.map(v => ({ at: v.at, time: time(v.at), shop: v.shop, url: link(v.lead_id), ok: !!v.ok, opened: v.ok && seen[v.lead_id] ? time(seen[v.lead_id]) : null, opened_at: v.ok && seen[v.lead_id] || null, clicked: v.clicked_at ? time(v.clicked_at) : null, clicked_at: v.clicked_at || null })),   // the times are for the HQ map, which plays the day in order
    nico: { calls: nico.filter(c => c.call_type !== "web_call").map(c => ({ at: c.start_timestamp, time: time(c.start_timestamp), from: c.from_number === MINE ? "You, testing" : pretty(c.from_number || "") || "Unknown number", secs: Math.round((c.duration_ms || 0) / 1000), about: clean(c.call_analysis?.call_summary, 240) })).sort((a, b) => b.at - a.at),
      texts: texts.map(t => ({ time: time(t.at), from: t.phone === MINE ? "You, testing" : pretty(t.phone), out: t.dir === "out", text: clean(t.text, 200) })) },
    signups: onb.map(o => ({ ...o, at: Date.parse(o.created_at.replace(" ", "T") + "Z") })).filter(o => o.at >= from && o.at < to).map(o => ({ at: o.at, time: time(o.at), shop: o.business_name, who: [o.first_name, o.last_name].filter(Boolean).join(" "), url: link(o.lead_id) })),
    clients: clients.map(c => ({ shop: c.business, url: `/d/${c.token}`, joined: c.joined, trial_end: c.trial_end, price: c.price })),
  };
}
export async function boardToken(db) { return (await db.prepare("SELECT v FROM textback_settings WHERE k='board_token'").first())?.v || null; }
