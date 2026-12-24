// getnitso.com/vt/<key>: Peter's private list of Vallarta Tonight sign-ups and bars to invite. The key is in textback_settings (vt_key).
import { page, ensureVt, BARS } from "../_lib/vt.js";
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const ok = async (env, t) => /^[a-f0-9]{40}$/.test(t || "") && (await env.REVIEWS_DB.prepare("SELECT v FROM textback_settings WHERE k='vt_key'").first())?.v === t;
export async function onRequestGet({ params, env }) {
  if (!(await ok(env, params.token))) return new Response("Not found", { status: 404, headers: H });
  return new Response(await page(env.REVIEWS_DB), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}
export async function onRequestPost({ params, request, env }) {
  if (!(await ok(env, params.token))) return new Response("Not found", { status: 404, headers: H });
  let b; try { b = await request.json(); } catch { b = {}; }
  if (BARS.some(g => g[1].some(x => x[0] === b.sent))) { await ensureVt(env.REVIEWS_DB); await env.REVIEWS_DB.prepare("INSERT OR IGNORE INTO vt_sent (id, at) VALUES (?,?)").bind(b.sent, Date.now()).run(); }
  return new Response(null, { status: 204, headers: H });
}
