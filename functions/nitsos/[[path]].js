// getnitso.com/nitsos/, Peter's private command center. nitsos.getnitso.com isn't set up yet: when it is, a small Worker named "nitsos" passes it here (tools/nitsos-worker.js).
// Getting in: a code texted to Peter's own cell. Everything else is in _lib/nitsos.js, the look is in _lib/nitsospage.js.
import { ensureTables } from "../_lib/texting.js";
import { page, loginPage } from "../_lib/nitsospage.js";
import * as N from "../_lib/nitsos.js";
const HOME = "https://nitsos.getnitso.com", H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff" };
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { ...H, "Content-Type": "application/json", ...h } }), html = b => new Response(b, { headers: { ...H, "Content-Type": "text/html; charset=utf-8", "Permissions-Policy": "microphone=(self)" } });
const token = r => (/(?:^|;\s*)nitsos=([0-9a-f]{64})/.exec(r.headers.get("cookie") || "") || [])[1], home = r => r.headers.get("x-nitsos") ? "/" : "/nitsos/", cookie = (r, v, age) => ({ "Set-Cookie": `nitsos=${v}; Path=${home(r)}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict` });
const app = at => ({ name: "Nitsos", short_name: "Nitsos", start_url: at, id: at, scope: at, display: "standalone", background_color: "#000000", theme_color: "#000000", icons: [192, 512].map(s => ({ src: `https://getnitso.com/brand/app-${s}.png`, sizes: `${s}x${s}`, type: "image/png" })) });

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url); if (!["/", "/nitsos", "/nitsos/"].includes(u.pathname)) return new Response("Not found", { status: 404, headers: H }); if (u.pathname === "/nitsos") return Response.redirect(u.origin + "/nitsos/" + u.search, 302);
  if (u.searchParams.has("m")) return new Response(JSON.stringify(app(home(request))), { headers: { ...H, "Content-Type": "application/manifest+json" } });
  const db = env.REVIEWS_DB; await ensureTables(db); const ok = await N.allowed(db, token(request));
  if (u.searchParams.has("data")) return ok ? json(await N.facts(env)) : json({ out: true }, 401);
  return html(ok ? page() : loginPage());
}
export async function onRequestPost({ request, env }) {
  const u = new URL(request.url), o = request.headers.get("origin"), db = env.REVIEWS_DB; if (o && o !== HOME && o !== u.origin) return json({ error: "origin" }, 403);
  await ensureTables(db); const t = token(request), audio = (request.headers.get("content-type") || "").startsWith("audio/wav");
  let b = {}; if (!audio) try { b = await request.json(); } catch { return json({ error: "bad" }, 400); }
  if (b.do === "code") return json(await N.sendCode(env));
  if (b.do === "login") { const k = await N.login(db, b.code); return k ? json({ ok: true }, 200, cookie(request, k, 90 * 86400)) : json({ ok: false }, 401); }
  if (!await N.allowed(db, t)) return json({ out: true }, 401);
  try {
    if (audio) { const h = await N.hear(env, await request.arrayBuffer()); if (h.error || !h.text) return json({ heard: "", say: h.error === "cap" ? `I've hit today's $${N.CAP} limit for listening. The three buttons still work.` : "I didn't catch that. Try again." }); return json({ heard: h.text, ...await N.ask(env, h.text, await N.facts(env)) }); }
    if (b.do === "ask") return json({ heard: String(b.q || "").slice(0, 300), ...await N.ask(env, b.q, await N.facts(env)) });
    if (b.do === "say") { const a = await N.speak(env, b.text); return a ? new Response(a, { headers: { ...H, "Content-Type": "audio/mpeg" } }) : json({ error: "voice" }, 503); }
    if (b.do === "text") return json(await N.text(env, b));
    if (b.do === "out") { await N.logout(db, t); return json({ ok: true }, 200, cookie(request, "", 0)); }
  } catch (e) { console.log("nitsos", String(e)); return json({ error: "broke", say: "Something broke on my end. Try that again." }, 500); }
  return json({ error: "bad" }, 400);
}
