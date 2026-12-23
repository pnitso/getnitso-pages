// A shop clicked a link in the voicemail email (?s=<their code>) and looked at the page for a couple of seconds.
// The page itself reports it, so mail scanners that only fetch the link don't count. Nothing about the visitor is kept.
const PAGES = { answer: "the missed calls page", dashboard: "the sample dashboard" }, HALF = 1800000;
const ok = () => new Response(null, { status: 204 });
export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch { return ok(); }
  if (!/^[a-z2-9]{6}$/.test(b?.s || "") || !PAGES[b.p] || !env.REVIEWS_DB || /bot|crawl|spider|preview|scan|headless/i.test(request.headers.get("user-agent") || "")) return ok();
  const now = Date.now();
  try { await env.REVIEWS_DB.prepare("UPDATE vm_emails SET clicks=COALESCE(clicks,0)+1, clicked_at=?, clicked_page=? WHERE code=? AND NOT (COALESCE(clicked_at,0)>? AND clicked_page=?)").bind(now, PAGES[b.p], b.s, now - HALF, PAGES[b.p]).run(); } catch (e) { console.log("seen", String(e)); }
  return ok();
}
