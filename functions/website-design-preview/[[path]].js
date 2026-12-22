// This page was deleted Dec 21, 2026. Cloudflare keeps serving saved copies of deleted
// pages for up to a week, so this answers first with "Page not found". Safe to remove after Jan 2027.
export async function onRequest({ request, env }) {
  let body = "Page not found";
  try {
    const r = await env.ASSETS.fetch(new URL("/404", request.url));
    if (r.ok) body = await r.text();
  } catch (e) {}
  return new Response(body, {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
