// A shop clicked a link in the voicemail email (?s=<their code>) and looked at the page for a couple of seconds.
// The page itself reports it, so mail scanners that only fetch the link don't count. Nothing about the visitor is kept.
import { push } from "../_lib/push.js";
const PAGES = { answer: "the missed calls page", dashboard: "the sample dashboard" }, HALF = 1800000, QUIET = 12 * 3600000;
const ok = () => new Response(null, { status: 204 });
export async function onRequestPost({ request, env, waitUntil }) {
  let b; try { b = await request.json(); } catch { return ok(); }
  if (!/^[a-z2-9]{6}$/.test(b?.s || "") || !PAGES[b.p] || !env.REVIEWS_DB || /bot|crawl|spider|preview|scan|headless/i.test(request.headers.get("user-agent") || "")) return ok();
  const now = Date.now();
  try {
    const was = await env.REVIEWS_DB.prepare("SELECT shop, clicked_at FROM vm_emails WHERE code=?").bind(b.s).first(); if (!was) return ok();
    const r = await env.REVIEWS_DB.prepare("UPDATE vm_emails SET clicks=COALESCE(clicks,0)+1, clicked_at=?, clicked_page=? WHERE code=? AND NOT (COALESCE(clicked_at,0)>? AND clicked_page=?)").bind(now, PAGES[b.p], b.s, now - HALF, PAGES[b.p]).run();
    // Buzz Peter's phone the first time, and again only if they come back 12 hours later.
    if (r.meta?.changes && now - (was.clicked_at || 0) > QUIET) { const p = push(env, { title: `${was.shop} clicked your email`, body: `They're on ${PAGES[b.p]} right now. Good time to call.` }).catch(e => console.log("push", String(e))); if (waitUntil) waitUntil(p); else await p; }
  } catch (e) { console.log("seen", String(e)); }
  return ok();
}
