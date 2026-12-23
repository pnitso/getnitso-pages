// Stripe tells us when someone starts a plan or pays. It only knows this address because we gave it the key on the end.
// Nothing here changes any money or any customer: it writes one line and buzzes Peter's phone.
import { ensureTables } from "../_lib/texting.js";
import { win } from "../_lib/push.js";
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
export async function onRequestPost({ request, env }) {
  const db = env.REVIEWS_DB; await ensureTables(db);
  const k = (await db.prepare("SELECT v FROM textback_settings WHERE k='stripe_hook_key'").first())?.v, q = new URL(request.url).searchParams.get("k");
  if (!k || q !== k) return new Response("no", { status: 403 });
  let e; try { e = await request.json(); } catch { return new Response("bad", { status: 400 }); }
  const w = read(e); return ok(w ? await win(env, w) : { skipped: true });
}
