// "Text me my leaks", the box at the end of the scan results. See scanText in _lib/scanlead.js.
import { scanText } from "../_lib/scanlead.js";
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch { return J({ ok: false, reason: "bad" }, 400); }
  if (b.site) return J({ ok: true, to: "" }); // a field people never see; only bots fill it in
  if (!env.CLOSE_API_KEY || !env.REVIEWS_DB) return J({ ok: false, reason: "off" });
  try { return J(await scanText(env, b, { ip: request.headers.get("cf-connecting-ip") || "?", quiet: b.quiet === true })); } catch (e) { console.log("scan-text", String(e)); return J({ ok: false, reason: "send" }); }
}
export const onRequest = () => J({ ok: false, reason: "method" }, 405);
