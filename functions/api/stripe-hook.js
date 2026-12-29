// Stripe tells us when someone starts a plan or pays. It only knows this address because we gave it the key on the end.
// Nothing here changes any money or any customer: it writes one line and buzzes Peter's phone.
import { ensureTables } from "../_lib/texting.js";
import { win } from "../_lib/push.js";
import { upsert, planOf, cancel, ensureSetups, load } from "../_lib/setup.js";
import { sync, say } from "../_lib/slack.js";
const PLANS = { plink_1UpIEDJjudMz6Unq7MJHgOtJ: "Missed calls, $149 a month", plink_1UpHJVJjudMz6Unq1ix847L3: "Master Plan, $397 a month", plink_1Up1M2JjudMz6Unq1yNNlYvw: "Website, $199 a month", plink_1UnkKeJjudMz6Unqn5mevPzH: "Reviews, $99 a month" };
const ok = b => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export function read(e) {
  const o = e?.data?.object; if (!o || !e.livemode) return null;
  if (e.type === "checkout.session.completed") {
    const c = o.customer_details || {}, shop = c.business_name || c.name || c.email, plan = PLANS[o.payment_link] || null;
    if (o.amount_total > 0) return { kind: "paid", key: o.invoice || o.id, shop, plan, amount: o.amount_total };
    return { kind: "trial", key: o.id, shop, plan };
  }
  if (e.type === "invoice.paid" && o.amount_paid > 0) return { kind: "paid", key: o.id, shop: o.customer_name || o.customer_email, plan: null, amount: o.amount_paid };
  return null;
}
/** A finished checkout, as the start of that customer's setup. */
export function buyer(e) {
  const o = e?.data?.object; if (!o || !e.livemode || e.type !== "checkout.session.completed") return null;
  const plan = planOf(o.payment_link); if (!plan) return null;
  const c = o.customer_details || {}, ref = String(o.client_reference_id || ""), lead = /^lead_[A-Za-z0-9]+$/.test(ref) ? ref : null;
  // Reviews customers fill in their form and agree to texts before they pay, so their Close lead comes with the checkout.
  return { checkout: o.id, plan, paid: true, sub: typeof o.subscription === "string" ? o.subscription : null, shop: c.business_name || null, first: String(c.name || "").trim().split(/\s+/)[0] || null, phone: c.phone, email: c.email, lead_id: lead, consent: plan === "reviews" && !!lead };
}
/** The Close lead knows the shop's name and cell when Stripe doesn't. */
async function fromLead(env, b) {
  if (!b.lead_id || !env.CLOSE_API_KEY) return b;
  try { const l = await (await fetch(`https://api.close.com/api/v1/lead/${b.lead_id}/?_fields=name,contacts`, { headers: { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":") } })).json(), c = l.contacts?.[0] || {};
    return { ...b, shop: l.name || b.shop, first: String(c.name || "").split(/\s+/)[0] || b.first, phone: c.phones?.[0]?.phone || b.phone, email: b.email || c.emails?.[0]?.email }; } catch { return b; }
}
export async function onRequestPost({ request, env, waitUntil }) {
  const db = env.REVIEWS_DB; await ensureTables(db);
  const k = (await db.prepare("SELECT v FROM textback_settings WHERE k='stripe_hook_key'").first())?.v, q = new URL(request.url).searchParams.get("k");
  if (!k || q !== k) return new Response("no", { status: 403 });
  let e; try { e = await request.json(); } catch { return new Response("bad", { status: 400 }); }
  const b = buyer(e);
  if (b) { const start = async () => { const s = await upsert(db, await fromLead(env, b)); if (s) await sync(env, s); }, job = start().catch(x => console.log("setup", String(x))); waitUntil ? waitUntil(job) : await job; }   // his setup failing must never lose the sale alert
  if (e?.livemode && e.type === "customer.subscription.deleted") try {   // they canceled: stop writing to them
    await ensureSetups(db); const s = load(await db.prepare("SELECT * FROM setups WHERE sub=? AND over=0").bind(String(e.data?.object?.id || "")).first());
    if (s) { await cancel(db, s.id); await sync(env, { ...s, over: 3 }); await say(env, s, "🚪 They canceled in Stripe. Their messages and reminders are off."); }
  } catch (x) { console.log("cancel", String(x)); }
  const w = read(e); return ok(w ? await win(env, w) : { skipped: true });
}
