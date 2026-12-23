// getnitso.com/hq/<token>: Peter's own app. ?data=1&back=N is the numbers for N days ago, ?m=1 is what makes it install as an app.
import { ensureTables } from "../_lib/texting.js";
import { board, boardToken } from "../_lib/board.js";
import { boardPage } from "../_lib/boardpage.js";
import { manifest } from "../_lib/app.js";
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function onRequestGet({ params, request, env }) {
  await ensureTables(env.REVIEWS_DB); const t = await boardToken(env.REVIEWS_DB), q = new URL(request.url).searchParams;
  if (!t || !/^[a-f0-9]{48}$/.test(params.token) || params.token !== t) return new Response("Not found", { status: 404, headers: H });
  if (q.has("m")) return manifest("Nitso AI", "Nitso AI", `/hq/${t}`);
  if (q.has("data")) return new Response(JSON.stringify(await board(env, Math.min(30, Math.max(0, parseInt(q.get("back") || "0", 10) || 0)))), { headers: { ...H, "Content-Type": "application/json" } });
  return new Response(boardPage(), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}
