// Sets up one customer's missed-call line, from the Slack checklist. One tap buys two numbers (about $3.15 a month):
// a Close number his job texts come from, and a Retell number his missed calls go to. It starts in test mode, where every
// text goes to Peter's cell. When Peter has called it and it works, "It works" turns it on and the forwarding code goes out.
import { API, auth, ensureTables, e164, pretty } from "./texting.js";
import { ensureDashTables } from "./dash.js";
import { newToken } from "./reviewtexts.js";
import { buyNumber } from "./retell.js";
import { PLANS, tick, ymd, DAY, load } from "./setup.js";

export const PETER = "+14254430398", TEST_LEAD = "lead_YOFtFlhtJwrkUUspBw6d78TFouugAvRYc1ge34eHSmH", HOOK = "https://getnitso.com/api/answer-hook";
export const ZONES = [["America/New_York", "Eastern"], ["America/Chicago", "Central"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"], ["America/Los_Angeles", "Pacific"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"]];
const list = (t, n) => String(t || "").split(/\n|,/).map(x => x.trim()).filter(Boolean).slice(0, n).join(", ");
/** What the assistant will know about the shop, taken from his setup form. Peter can fix it before anything is bought. */
export const facts = (s, f) => ({ area: String(s.phone || "").replace(/^\+1/, "").slice(0, 3), trades: list(f?.services, 10), towns: list(f?.areas, 14), urgent: list(f?.urgent, 10) });
/** What they dial so only the calls they miss come to us. Office phone systems have no code, so they get the number itself. */
export function forwardCode(carrier, number) {
  const d = String(number).replace(/\D/g, "").slice(-10), c = String(carrier || "").toLowerCase();
  return c.includes("verizon") ? `*71${d}` : c.includes("at&t") ? `*004*${d}#` : c.includes("t-mobile") ? `**004*${d}#` : pretty(d);
}
export const isDial = code => /[*#]/.test(code || "");
export const offCode = code => /^\*71/.test(code || "") ? "*73" : /^\*+004/.test(code || "") ? "##004#" : null;

async function closeNumber(env, area) {
  let last = "";
  for (const prefix of [area, null]) {
    const r = await fetch(`${API}/phone_number/request/internal/`, { method: "POST", headers: auth(env), body: JSON.stringify({ country: "US", with_sms: true, ...(prefix ? { prefix } : {}) }) });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {}
    const p = j.phone_number && typeof j.phone_number === "object" ? j.phone_number : j, n = e164(p.number || p.phone_number);
    if (r.ok && n) return { number: n, id: p.id || null };
    if (r.ok) throw new Error("Close bought a number but didn't say which. Look in Close, Settings, Phone before trying again.");
    last = `Close ${r.status}: ${t.slice(0, 160)}`;
  }
  throw new Error(last);
}
async function retellNumber(env, agent_id, area, nickname) {
  try { return e164((await buyNumber(env, { agent_id, hook: HOOK, area_code: area, nickname })).phone_number); }
  catch (e) { if (!/area|available|inventory|found/i.test(String(e.message))) throw e; return e164((await buyNumber(env, { agent_id, hook: HOOK, area_code: undefined, nickname })).phone_number); }
}
export const lineOf = s => { try { return JSON.parse(s.line || "{}") || {}; } catch { return {}; } };

/** Buys and connects everything. Each number is written down the moment it's bought, so trying again never buys it twice. */
export async function buildLine(env, s, a, f) {
  const db = env.REVIEWS_DB; await ensureTables(db); await ensureDashTables(db);
  if (!s.phone) throw new Error("There's no cell for the owner yet. It comes with their setup form.");
  if (!/^[2-9]\d\d$/.test(a.area || "") || !ZONES.some(z => z[0] === a.tz) || !a.trades || !a.towns) throw new Error("Need an area code, a time zone, what they do and where.");
  const agent = (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_agent'").first())?.v; if (!agent || !env.RETELL_API_KEY) throw new Error("The answering assistant isn't connected.");
  // Two taps, or two people: only one gets to buy. A try that died is free again after 3 minutes.
  const now = Date.now(); if (!(await db.prepare("UPDATE setups SET line_busy=? WHERE id=? AND COALESCE(line_busy,0)<?").bind(now, s.id, now - 180000).run()).meta?.changes) throw new Error("Already working on it. Give it a minute.");
  const L = lineOf(await db.prepare("SELECT line FROM setups WHERE id=?").bind(s.id).first()), save = () => db.prepare("UPDATE setups SET line=? WHERE id=?").bind(JSON.stringify(L), s.id).run();
  try {
    if (!L.slug) {
      const base = String(s.shop || s.first || "shop").toLowerCase().normalize("NFKD").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shop"; L.slug = base;
      for (let i = 2; await db.prepare("SELECT 1 FROM textback_clients WHERE slug=?").bind(L.slug).first(); i++) L.slug = `${base}-${i}`; await save();
    }
    if (!L.texts) { const n = await closeNumber(env, a.area); L.texts = n.number; L.texts_id = n.id; await save(); }
    if (!L.calls) { L.calls = await retellNumber(env, agent, a.area, L.slug); if (!L.calls) throw new Error("Retell didn't return a number."); await save(); }
    // Someone who calls the texting number back should reach the assistant too, not Peter's Close.
    if (L.texts_id && !L.fwd) try { const r = await fetch(`${API}/phone_number/${L.texts_id}/`, { method: "PUT", headers: auth(env), body: JSON.stringify({ forward_to: L.calls, forward_to_enabled: true }) }); L.fwd = r.ok; await save(); } catch {}
    const own = [...new Set([e164(f?.public_phone), s.phone].filter(Boolean))], cfg = JSON.stringify({ trades: a.trades.slice(0, 400), towns: a.towns.slice(0, 400), ...(a.urgent ? { urgent: a.urgent.slice(0, 400) } : {}), own, ...(L.fwd ? { fwd: true } : {}), test_to: PETER });
    await db.prepare("INSERT INTO textback_clients (slug,business,close_number,owner_cell,owner_lead_id,enabled,tz,sender_name,answer_mode,answer_number,answer_cfg) VALUES (?,?,?,?,?,1,?,?,1,?,?) ON CONFLICT(slug) DO UPDATE SET tz=excluded.tz, answer_cfg=excluded.answer_cfg")
      .bind(L.slug, s.shop || s.first, L.texts, s.phone, s.lead_id || null, a.tz, s.first || null, L.calls, cfg).run();
    const c = await db.prepare("SELECT id FROM textback_clients WHERE slug=?").bind(L.slug).first(), p = PLANS[s.plan], job = Math.round(Number(String(f?.avg_job || "").replace(/[^\d.]/g, ""))) || null;
    if (!(await db.prepare("SELECT 1 FROM dash WHERE client_id=?").bind(c.id).first())) await db.prepare("INSERT INTO dash (client_id,token,joined,trial_end,price,services,job,rate) VALUES (?,?,?,?,?,?,?,40)")
      .bind(c.id, newToken(24), ymd(s.started), p.trial ? ymd(s.started + p.trial * DAY) : null, p.price, JSON.stringify(s.plan === "master" ? ["calls", "reviews", "website", "seo"] : ["calls"]), job).run();
    L.ready = 1; L.code = forwardCode(f?.carrier, L.calls); await save(); await tick(db, s.id, "dash", true);
    return L;
  } finally { await db.prepare("UPDATE setups SET line_busy=0 WHERE id=?").bind(s.id).run(); }
}
/** Peter called it and it works: texts now go to the owner. */
export async function goLive(db, s) {
  const L = lineOf(s); if (!L.ready) return false;
  const c = await db.prepare("SELECT id, answer_cfg FROM textback_clients WHERE slug=?").bind(L.slug).first(); if (!c) return false;
  const g = JSON.parse(c.answer_cfg || "{}"); delete g.test_to;
  await db.prepare("UPDATE textback_clients SET answer_mode=2, answer_cfg=? WHERE id=?").bind(JSON.stringify(g), c.id).run(); return true;
}
/** The first real call that reaches his line proves forwarding is on. Returns his setup the one time that happens. */
export async function proven(db, client, row) {
  if (client.answer_mode !== 2 || row.phone === PETER || row.phone === client.owner_cell) return null;
  const s = load(await db.prepare("SELECT * FROM setups WHERE over=0 AND json_extract(line,'$.slug')=? AND json_extract(done,'$.forward') IS NULL").bind(client.slug).first()); if (!s) return null;
  await tick(db, s.id, "forward", true); return load(await db.prepare("SELECT * FROM setups WHERE id=?").bind(s.id).first());
}
