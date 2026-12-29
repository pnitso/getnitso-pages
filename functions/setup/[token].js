// getnitso.com/setup/<token>: a new customer's setup page. /setup/sample is a made-up shop, for showing it.
import { ensureSetups, bySetup, claim, sample } from "../_lib/setup.js";
import { page, missing } from "../_lib/setuppage.js";
import { sync, say } from "../_lib/slack.js";
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "Content-Type": "text/html; charset=utf-8" };
export async function onRequestGet({ params, env }) {
  if (params.token === "sample") return new Response(page(sample(), "/d/sample-trial"), { headers: H });
  const db = env.REVIEWS_DB; await ensureSetups(db); const s = await bySetup(db, params.token);
  if (!s) return new Response(missing(), { status: 404, headers: H });
  let dash = null; if (s.lead_id) try { const d = await db.prepare("SELECT d.token FROM dash d JOIN textback_clients c ON c.id=d.client_id WHERE c.owner_lead_id=? AND d.sample=0").bind(s.lead_id).first(); if (d) dash = `/d/${d.token}`; } catch {}
  return new Response(page(s, dash), { headers: H });
}
// He tapped "I sent the invite" or "I turned it on". We check before it counts as done.
export async function onRequestPost({ params, request, env, waitUntil }) {
  const no = c => new Response(c === 204 ? null : "", { status: c }); if (params.token === "sample") return no(204);
  const db = env.REVIEWS_DB; await ensureSetups(db); const s = await bySetup(db, params.token); if (!s) return no(404);
  let b; try { b = await request.json(); } catch { return no(400); }
  if (await claim(db, s, b.did)) waitUntil((async () => { const n = await bySetup(db, s.token); await sync(env, n); await say(env, n, b.did === "google" ? "👀 They say they added us on Google. Look for the invite at peter@nitso.ai, accept it, then tap Done on the checklist." : "👀 They say call forwarding is on. Call their business number and let it ring to be sure, then tap Done on the checklist."); })().catch(e => console.log("claim", String(e))));
  return no(204);
}
