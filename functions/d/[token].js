// getnitso.com/d/<token>: a client's private live dashboard. ?data=1 is the same numbers as JSON, which the open page asks for once a minute.
import { ensureDashTables, byToken, dashData, sampleToken } from "../_lib/dash.js";
import { page } from "../_lib/dashpage.js";
import { manifest, appTags } from "../_lib/app.js";
const find = async (db, t) => byToken(db, /^sample-/.test(t) ? await sampleToken(db, t) : t);
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...H, "Content-Type": "application/json" } });

export async function onRequestGet({ params, request, env }) {
  const db = env.REVIEWS_DB; await ensureDashTables(db);
  const c = await find(db, params.token), data = new URL(request.url).searchParams.has("data");
  if (!c) return data ? json({ error: "no" }, 404) : new Response(page(null), { status: 404, headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
  if (new URL(request.url).searchParams.has("m")) return manifest(`${c.business} dashboard`, c.business, `/d/${params.token}`);   // so he can put it on his phone like an app
  const d = await dashData(db, c);
  return data ? json(d) : new Response(page(d).replace("</title>", () => "</title>" + appTags(c.business)), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}
// The owner changed his average job or how many he wins.
export async function onRequestPost({ params, request, env }) {
  const db = env.REVIEWS_DB; await ensureDashTables(db);
  const c = await find(db, params.token); if (!c) return json({ error: "no" }, 404);
  let b; try { b = await request.json(); } catch { return json({ error: "bad" }, 400); }
  const job = Math.round(Number(b?.job)), rate = Math.round(Number(b?.rate));
  if (!(job >= 0 && job <= 100000 && rate >= 0 && rate <= 100)) return json({ error: "bad" }, 400);
  if (!c.sample) await db.prepare("UPDATE dash SET job=?, rate=? WHERE client_id=?").bind(job, rate, c.cid).run();
  return json({ ok: true });
}
