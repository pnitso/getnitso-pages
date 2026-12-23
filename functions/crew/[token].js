// getnitso.com/crew/<token>: Robert's app. ?data=1 is his numbers, ?m=1 lets it be added to a phone like an app.
import { ensureTables } from "../_lib/texting.js";
import { crew, crewToken } from "../_lib/crew.js";
import { crewPage } from "../_lib/crewpage.js";
import { manifest } from "../_lib/app.js";
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function onRequestGet({ params, request, env }) {
  await ensureTables(env.REVIEWS_DB); const t = await crewToken(env.REVIEWS_DB), q = new URL(request.url).searchParams;
  if (!t || params.token !== t) return new Response("Not found", { status: 404, headers: H });
  if (q.has("m")) return manifest("My shift, Nitso AI", "My shift", `/crew/${t}`);
  if (q.has("data")) return new Response(JSON.stringify(await crew(env)), { headers: { ...H, "Content-Type": "application/json" } });
  return new Response(crewPage(), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}
