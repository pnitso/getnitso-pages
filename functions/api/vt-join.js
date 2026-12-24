// Free sign-up form on vallartatonight.com/for-bars/ (that site passes it here). Saves it and buzzes Peter's phone.
import { join } from "../_lib/vt.js";
import { push } from "../_lib/push.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export async function onRequestPost({ request, env, waitUntil }) {
  let d; try { d = JSON.parse((await request.text()).slice(0, 4000)); } catch { return json({ ok: false, error: "bad_request" }, 400); }
  try {
    const r = await join(env.REVIEWS_DB, d || {});
    if (r.ok && !r.fake && !r.again) { const p = push(env, { title: `${r.bar} joined Vallarta Tonight`, body: `${r.person} signed up. Say hi on WhatsApp.` }).catch(e => console.log("push", String(e))); if (waitUntil) waitUntil(p); else await p; }
    return json({ ok: r.ok, error: r.error }, r.ok ? 200 : r.error === "busy" ? 429 : 400);
  } catch (e) { console.log("vt-join", String(e)); return json({ ok: false, error: "server" }, 500); }
}
