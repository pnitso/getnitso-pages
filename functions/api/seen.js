// A shop clicked a link in the voicemail email (?s=<their code>) or the scan link in a cold email (?go=<their code>) and looked at the page for a couple of seconds.
// The page itself reports it, so mail scanners that only fetch the link don't count. Nothing about the visitor is kept.
import { push } from "../_lib/push.js";
import { ensureLooks } from "../_lib/cold.js";
import { get } from "../_lib/scan.js";
import { scanStep } from "../_lib/scanlead.js";
const PAGES = { answer: "the missed calls page", dashboard: "the sample dashboard", scan: "their shop scan" }, HALF = 1800000, QUIET = 12 * 3600000;
// The scan link in the cold emails. Those shops aren't in vm_emails, only in scan_cache as go:<code>. Same rule: buzz the first time, then only after 12 quiet hours.
async function scanOpened(env, code, now, waitUntil) {
  const db = env.REVIEWS_DB, g = await get(db, "go:" + code); if (!g?.name) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS scan_looks (code TEXT PRIMARY KEY, shop TEXT, n INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL)").run();
  const was = await db.prepare("SELECT at FROM scan_looks WHERE code=?").bind(code).first();
  const r = await db.prepare("INSERT INTO scan_looks (code, shop, n, at) VALUES (?,?,1,?) ON CONFLICT(code) DO UPDATE SET n=n+1, at=excluded.at WHERE scan_looks.at < ?").bind(code, String(g.name).slice(0, 120), now, now - HALF).run();
  if (!r.meta?.changes || now - (was?.at || 0) <= QUIET) return;
  const t = String(g.phones?.[0] || ""), p = push(env, { title: `${g.name} opened their scan`, body: `They're looking at it right now. Good time to call${/^\d{10}$/.test(t) ? ` ${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6)}` : ""}.` }).catch(e => console.log("push", String(e)));
  if (waitUntil) waitUntil(p); else await p;
}
const ok = () => new Response(null, { status: 204 });
export async function onRequestPost({ request, env, waitUntil }) {
  let b; try { b = await request.json(); } catch { return ok(); }
  const human = !/bot|crawl|spider|preview|scan|headless/i.test(request.headers.get("user-agent") || "");
  // The scan results page says how far they got (r is the scan's link id).
  if (b?.r !== undefined) {
    if (human && env.REVIEWS_DB) { const p = scanStep(env, String(b.r), String(b.step), b.usd).catch(e => console.log("scan step", String(e))); if (waitUntil) waitUntil(p); else await p; }
    return ok();
  }
  // A shop looked at its own review-replies page (/replies/?b=...). Only pages that really exist count.
  if (/^[a-z0-9-]{3,80}$/.test(b?.b || "")) {
    if (human && env.REVIEWS_DB && env.ASSETS) try {
      const r = await env.ASSETS.fetch(new URL(`/replies/p/${b.b}.json`, request.url)); if (!r.ok) return ok(); const shop = String((await r.json()).name || b.b).slice(0, 120), t = Date.now(); await ensureLooks(env.REVIEWS_DB);
      await env.REVIEWS_DB.prepare("INSERT INTO page_looks (slug, shop, n, at) VALUES (?,?,1,?) ON CONFLICT(slug) DO UPDATE SET n=n+1, at=excluded.at WHERE page_looks.at < ?").bind(b.b, shop, t, t - HALF).run();
    } catch (e) { console.log("seen", String(e)); }
    return ok();
  }
  if (!/^([a-z2-9]{6}|lead_[A-Za-z0-9]{30,60})$/.test(b?.s || "") || !PAGES[b.p] || !env.REVIEWS_DB || /bot|crawl|spider|preview|scan|headless/i.test(request.headers.get("user-agent") || "")) return ok();
  const now = Date.now();
  try {
    const was = await env.REVIEWS_DB.prepare("SELECT shop, clicked_at FROM vm_emails WHERE code=?").bind(b.s).first().catch(() => null);
    if (!was) { if (b.p === "scan") await scanOpened(env, b.s, now, waitUntil); return ok(); }
    const r = await env.REVIEWS_DB.prepare("UPDATE vm_emails SET clicks=COALESCE(clicks,0)+1, clicked_at=?, clicked_page=? WHERE code=? AND NOT (COALESCE(clicked_at,0)>? AND clicked_page=?)").bind(now, PAGES[b.p], b.s, now - HALF, PAGES[b.p]).run();
    // Buzz Peter's phone the first time, and again only if they come back 12 hours later.
    if (r.meta?.changes && now - (was.clicked_at || 0) > QUIET) { const p = push(env, { title: `${was.shop} clicked your email`, body: `They're on ${PAGES[b.p]} right now. Good time to call.` }).catch(e => console.log("push", String(e))); if (waitUntil) waitUntil(p); else await p; }
  } catch (e) { console.log("seen", String(e)); }
  return ok();
}
