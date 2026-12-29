// The inside half of a customer's setup, in Slack. Every new customer gets his own private channel with three things:
// who he is and what he told us, a live checklist with Done buttons, and each message to him written and waiting for a tap on Send.
// Our own Slack app does it. Peter pastes its token once on the connect page (functions/api/slack.js); it stays in our database.
import { API, auth, leadForPhone, sendSms } from "./texting.js";
import { sendMail } from "./vmail.js";
import * as S from "./setup.js";
import { lineOf, offCode, facts, forwardCode, ZONES } from "./callline.js";

const get = async (db, k) => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v ?? null;
export const set = (db, k, v) => db.prepare("INSERT INTO textback_settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, String(v)).run();
export const ME = "U0CRCJ04X5L", FROM = "+14257328729";
export const esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export async function slack(token, method, body = {}) {
  const r = await fetch("https://slack.com/api/" + method, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, error: "http_" + r.status })); if (!j.ok) console.log("slack", method, j.error); return j;
}
const sec = (text, accessory) => ({ type: "section", text: { type: "mrkdwn", text: text.slice(0, 2900) }, ...(accessory ? { accessory } : {}) });
const btn = (text, action_id, value, style) => ({ type: "button", text: { type: "plain_text", text }, action_id, value, ...(style ? { style } : {}) });
const small = text => ({ type: "context", elements: [{ type: "mrkdwn", text: text.slice(0, 2900) }] });

export const channelName = s => ("client-" + String(s.shop || s.first || "new").toLowerCase().normalize("NFKD").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")).slice(0, 60).replace(/-+$/, "");

/** Who he is, what he bought and what he told us, so nobody has to ask him twice. */
export function brief(s, f) {
  const p = S.PLANS[s.plan], charge = S.chargeAt(s), L = [`*${esc(s.shop || "New customer")}*`, `${esc(s.first || "No name yet")}${s.phone ? ` · ${esc(s.phone)}` : ""}${s.email ? ` · ${esc(s.email)}` : ""}`,
    `${p.name}, $${p.price} a month. ${s.paid ? charge ? `First charge ${S.day(charge)}.` : "Paid today." : "*No checkout attached. Check Stripe before starting.*"}`,
    `<${S.link(s)}|Their setup page>${s.lead_id ? ` · <https://app.close.com/lead/${s.lead_id}/|Close>` : ""}`];
  if (f) for (const [t, v] of [["Services", f.services], ["Areas", f.areas], ["About", f.about], ["Never say", f.never_say], ["Emergencies", f.urgent], ["Average job", f.avg_job], ["Phone company", f.carrier], ["Google", f.maps], ["Signs replies as", f.signoff]]) if (v) L.push(`*${t}:* ${esc(String(v).replace(/\s*\n+\s*/g, ", ").slice(0, 300))}`);
  if (f) L.push(`*Past customers:* ${f.past_ok ? "OK to email them for reviews" : "NOT approved, don’t email them"}`);
  return L.join("\n");
}
export function checklist(s, now = Date.now()) {
  const st = S.stepsFor(s), today = S.ymd(now), left = st.filter(x => !s.done[x.k]);
  if (s.over === 3) return [{ type: "header", text: { type: "plain_text", text: "Canceled" } }, small("No more messages or reminders. Turn off their call line and dashboard, and take their site down if it isn’t theirs yet." + (s.done.forward ? ` First have them stop forwarding${offCode(s.code) ? ` by dialing ${offCode(s.code)}` : ""}, or their callers reach a dead number.` : ""))];
  const B = [{ type: "header", text: { type: "plain_text", text: left.length ? `${st.length - left.length} of ${st.length} done` : "Setup finished" } }];
  const L = lineOf(s);
  const line = x => { const at = S.dueAt(s, x), v = `${s.token}:${x.k}`, c = s.claims[x.k];
    const when = c ? "*They say it’s done. Check it, then tap.*" : !at ? ({ form: "Starts when their form is in", google: "Starts when we’re in their Google profile", line: "Starts when their call line is tested" })[x.after] : S.ymd(at) < today ? `*Late.* Was due ${S.day(at)}` : S.ymd(at) === today ? "*Today*" : `by ${S.day(at)}`;
    return sec(`${c ? "👀" : at && S.ymd(at) < today ? "🔴" : "⚪"} ${esc(x.s)}\n${when}`, btn(x.k !== "line" ? "Done" : L.ready ? "It works" : "Set it up", x.k !== "line" ? "done" : L.ready ? "line" : "build", v, c ? "primary" : undefined)); };
  for (const [t, who] of [["Their part", ["you"]], ["Our part", ["us", "in"]]]) { const a = left.filter(x => who.includes(x.who)); if (a.length) B.push(sec(`*${t}*`), ...a.map(line)); }
  const did = st.filter(x => s.done[x.k]).sort((a, b) => s.done[b.k] - s.done[a.k]);
  if (did.length) B.push({ type: "divider" }, small(did.map(x => `✅ ${esc(x.s)}, ${S.day(s.done[x.k])}`).join("\n")), { type: "actions", elements: [btn("Undo the last one", "undo", `${s.token}:${did[0].k}`), quit(s)] });
  else B.push({ type: "actions", elements: [quit(s)] });
  return B;
}
const quit = s => ({ ...btn("They canceled", "cancel", `${s.token}:form`), confirm: { title: { type: "plain_text", text: "They canceled?" }, text: { type: "plain_text", text: "This stops their messages and reminders here. It does not touch Stripe." }, confirm: { type: "plain_text", text: "Yes, stop" }, deny: { type: "plain_text", text: "Go back" } } });
export function draft(s, k, m = S.write(s, k)) {
  const v = `${s.token}:${k}`;
  return [sec(`*${S.NOTES.find(n => n.k === k).name}.* Ready to go by ${m.mail ? "email" : "text"} to ${esc(m.to || "nobody: no address yet")}`), sec(esc(m.text).split("\n").map(l => "> " + l).join("\n")),
    { type: "actions", elements: [...(m.to ? [btn("Send", "send", v, "primary"), btn("Change it", "edit", v)] : []), btn("Skip", "skip", v)] }];
}
const formRow = async (db, s) => { if (!s.form_id) return null; const r = await db.prepare("SELECT raw FROM onboarding WHERE id=?").bind(s.form_id).first(); try { return JSON.parse(r.raw); } catch { return null; } };

/** Makes his channel the first time, then keeps the checklist in it current. */
export async function sync(env, s, token) {
  const db = env.REVIEWS_DB; token = token || await get(db, "slack_token"); if (!token || s.sample || s.over === 2) return { off: true };
  if (!s.channel) {
    // Claimed first, so the webhook and the 5-minute run can't both make one.
    if (!(await db.prepare("UPDATE setups SET channel=? WHERE id=? AND channel IS NULL").bind("making:" + Date.now(), s.id).run()).meta?.changes) return { busy: true };
    let c = null; const base = channelName(s);
    for (let i = 0; i < 6 && !c; i++) { const r = await slack(token, "conversations.create", { name: i ? `${base}-${i + 1}` : base, is_private: true }); if (r.ok) c = r.channel.id; else if (r.error !== "name_taken") break; }
    if (!c) { await db.prepare("UPDATE setups SET channel=NULL WHERE id=?").bind(s.id).run(); return { error: "no channel" }; }
    await db.prepare("UPDATE setups SET channel=? WHERE id=?").bind(c, s.id).run(); s.channel = c;
    await slack(token, "conversations.invite", { channel: c, users: ME });
    await slack(token, "chat.postMessage", { channel: c, text: `New customer: ${s.shop || s.first || ""}`, blocks: [sec(brief(s, await formRow(db, s)))], unfurl_links: false });
    const l = await slack(token, "chat.postMessage", { channel: c, text: "Setup checklist", blocks: checklist(s) });
    if (l.ok) await db.prepare("UPDATE setups SET list_ts=? WHERE id=?").bind(l.ts, s.id).run();
    return { made: c };
  }
  if (s.channel.startsWith("making:")) { if (Date.now() - Number(s.channel.slice(7)) > 600000) await db.prepare("UPDATE setups SET channel=NULL WHERE id=? AND channel=?").bind(s.id, s.channel).run(); return { busy: true }; }
  if (s.list_ts) await slack(token, "chat.update", { channel: s.channel, ts: s.list_ts, text: "Setup checklist", blocks: checklist(s) });
  return { ok: true };
}
export async function say(env, s, text) { const t = await get(env.REVIEWS_DB, "slack_token"); if (t && s.channel && !s.channel.startsWith("making:")) return slack(t, "chat.postMessage", { channel: s.channel, text, unfurl_links: false }); }
export async function formIn(env, s) {
  const t = await get(env.REVIEWS_DB, "slack_token"); if (!t) return;
  if (s.over === 2) { const room = await get(env.REVIEWS_DB, "slack_room"); return room && slack(t, "chat.postMessage", { channel: room, text: "A setup form with no payment", unfurl_links: false, blocks: [sec(`❓ *A setup form came in with no payment behind it.*\n${brief(s)}`), { type: "actions", elements: [btn("It’s real, start it", "start", `${s.token}:form`, "primary")] }] }); }
  const had = !!s.channel; await sync(env, s, t);
  if (had && !s.channel.startsWith("making:")) await slack(t, "chat.postMessage", { channel: s.channel, text: "Their setup form is in", blocks: [sec("📋 *Their setup form is in.*"), sec(brief(s, await formRow(env.REVIEWS_DB, s)))], unfurl_links: false });
}

const input = (id, label, value, o = {}) => ({ type: "input", block_id: id, label: { type: "plain_text", text: label }, ...(o.optional ? { optional: true } : {}), element: { type: "plain_text_input", action_id: "t", ...(o.multi ? { multiline: true } : {}), ...(value ? { initial_value: value } : {}) } });
/** What the assistant will know, to check before anything is bought. */
export async function buildView(db, s) {
  const f = await formRow(db, s), a = facts(s, f), opt = z => ({ text: { type: "plain_text", text: z[1] }, value: z[0] });
  return { type: "modal", private_metadata: "build:" + s.token, title: { type: "plain_text", text: "Set up their call line" }, submit: { type: "plain_text", text: "Buy and set up" }, close: { type: "plain_text", text: "Cancel" }, blocks: [
    sec("This buys two phone numbers, about $3.15 a month together. Check what the assistant will know first."),
    { type: "input", block_id: "tz", label: { type: "plain_text", text: "Their time zone" }, element: { type: "static_select", action_id: "t", placeholder: { type: "plain_text", text: "Pick one" }, options: ZONES.map(opt) } },
    input("area", "Area code", a.area), input("trades", "What they do", a.trades, { multi: true }), input("towns", "Where they work", a.towns, { multi: true }), input("urgent", "What counts as an emergency", a.urgent, { multi: true, optional: true }) ] };
}
export { formRow };
/** Puts a message in Slack to be approved, and keeps those exact words. */
export async function offer(env, s, k, t) {
  const db = env.REVIEWS_DB; if (!(await S.mark(db, s.id, k, "", "asked"))) return false;
  const m = S.write(s, k); await S.keep(db, s.id, k, m);
  const r = await slack(t, "chat.postMessage", { channel: s.channel, text: `${S.NOTES.find(n => n.k === k).name} is ready to send`, blocks: draft(s, k, m), unfurl_links: false });
  if (!r.ok) await S.mark(db, s.id, k, "asked", ""); return r.ok;
}
/** Sends one message to the customer. Only ever called when Peter tapped Send. */
export async function deliver(env, s, k, text) {
  const db = env.REVIEWS_DB, m = s.drafts[k]; if (!m?.to) return { ok: false, detail: "no address" };
  if (s.over === 3) return { ok: false, detail: "they canceled" };
  if (k === "day12" && S.chargeAt(s) && Date.now() >= S.chargeAt(s)) return { ok: false, detail: "the first charge has already gone through, so this one is out of date. Tap Skip." };
  if (!(await S.mark(db, s.id, k, "asked", "sending"))) return { ok: false, detail: "already sent or skipped" };
  let r; try {
    let lead = s.lead_id, contact;
    if (!lead) { if (!s.phone) throw new Error("no Close lead and no phone to make one"); const l = await leadForPhone(env, s.phone, s.shop || s.first || s.phone); lead = l.lead_id; contact = l.contact_id; if (lead) await db.prepare("UPDATE setups SET lead_id=? WHERE id=?").bind(lead, s.id).run(); }
    if (!contact) { const j = await (await fetch(`${API}/lead/${lead}/?_fields=contacts`, { headers: auth(env) })).json(); contact = j.contacts?.find(c => (c.phones || []).some(x => x.phone === s.phone))?.id || j.contacts?.[0]?.id; }
    r = m.mail ? await sendMail(env, { lead_id: lead, contact_id: contact, to: m.to, subject: m.subject, text }) : await sendSms(env, { from: FROM, to: m.to, text, lead_id: lead, contact_id: contact });
  } catch (e) { r = { ok: false, detail: String(e.message || e) }; }
  await S.mark(db, s.id, k, "sending", r.ok ? "sent" : "asked");
  // When they text back, it's Peter they're answering. Our sales assistant stays out of it and he gets the alert.
  if (r.ok && !m.mail) try { const until = Date.now() + 14 * S.DAY; await db.prepare("INSERT INTO desk_people (phone, first_at, paused_until) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET paused_until=MAX(COALESCE(paused_until,0), excluded.paused_until)").bind(m.to, Date.now(), until).run(); } catch (e) { console.log("pause", String(e)); }
  return r;
}

/** Every 5 minutes: new customers get a channel, due messages get offered, and at 8 in the morning one list of what's due today. */
export async function runSetups(env, { now = Date.now() } = {}) {
  const db = env.REVIEWS_DB; await S.ensureSetups(db); const t = await get(db, "slack_token"); if (!t) return { off: true };
  const rows = (await db.prepare("SELECT * FROM setups WHERE over=0").all()).results.map(S.load); let offered = 0; const due = [];
  for (let s of rows) try {
    if (!s.channel || s.channel.startsWith("making:")) { await sync(env, s, t); s = S.load(await db.prepare("SELECT * FROM setups WHERE id=?").bind(s.id).first()); }
    if (!s.channel || s.channel.startsWith("making:")) continue;
    for (const n of S.dueNotes(s, now)) if (await offer(env, s, n.k, t)) offered++;
    const l = S.late(s, now); if (l.length) due.push([s, l]);
    if (now > s.started + 33 * S.DAY && S.stepsFor(s).every(x => s.done[x.k])) await db.prepare("UPDATE setups SET over=1 WHERE id=?").bind(s.id).run();
  } catch (e) { console.log("setup", s.id, String(e)); }
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: S.TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(now))), today = S.ymd(now), room = await get(db, "slack_room");
  if (hour === 8 && room && (await get(db, "slack_morning")) !== today) {
    await set(db, "slack_morning", today);   // also turns every checklist's "by Friday" into "Today" or "Late"
    for (const s of rows) if (s.channel && !s.channel.startsWith("making:")) await sync(env, s, t);
    if (due.length) await slack(t, "chat.postMessage", { channel: room, text: "Due today", unfurl_links: false, blocks: [sec("*Due today*"), ...due.slice(0, 40).map(([s, l]) => sec(`<#${s.channel}>\n${l.map(x => `${x.late ? "🔴" : "⚪"} ${x.who === "you" ? "Waiting on them: " : ""}${esc(x.s)}${x.late ? `, was due ${S.day(x.at)}` : ""}`).join("\n")}`))] });
  }
  return { open: rows.length, offered };
}
