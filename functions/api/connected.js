// GET /api/connected?slug=pinkplumbing -> {connected: true|false}
// Lets the welcome page show a live "Connected" tick once the first invoice copy arrives.
export async function onRequestGet({ request, env }) {
  const slug = (new URL(request.url).searchParams.get("slug") || "").toLowerCase();
  let connected = false;
  if (/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug) && env.REVIEWS_DB) {
    try {
      const r = await env.REVIEWS_DB.prepare("SELECT connected_at FROM clients WHERE slug = ?").bind(slug).first();
      connected = Boolean(r?.connected_at);
    } catch {}
  }
  return new Response(JSON.stringify({ connected }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
