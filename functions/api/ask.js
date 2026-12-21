// The shop's 10-second "job done" form (getnitso.com/replies/ask/?k=<key>).
import { ensureReviewTables, addCustomer } from "../_lib/reviewtexts.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const find = (db, k) => /^[a-z0-9]{20,40}$/.test(k || "") ? db.prepare("SELECT * FROM textback_clients WHERE form_key=? AND enabled=1").bind(k).first() : null;

export async function onRequestGet({ request, env }) {
  await ensureReviewTables(env.REVIEWS_DB);
  const c = await find(env.REVIEWS_DB, new URL(request.url).searchParams.get("k"));
  return c ? json({ ok: true, business: c.business, test: c.review_mode === 1 }) : json({ ok: false }, 404);
}
export async function onRequestPost({ request, env }) {
  let d; try { d = await request.json(); } catch { return json({ ok: false, error: "bad_request" }, 400); }
  await ensureReviewTables(env.REVIEWS_DB);
  const c = await find(env.REVIEWS_DB, d.k);
  if (!c) return json({ ok: false, error: "link" }, 404);
  const r = await addCustomer(env.REVIEWS_DB, c, d);
  return json({ ok: r.ok, error: r.error, next_at: r.next_at }, r.ok ? 200 : 400);
}
