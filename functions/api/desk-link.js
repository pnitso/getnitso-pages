// The phone assistant on 425-732-8729 calls this to text the free trial link to whoever is on the line.
// Every request must carry Retell's signature, made with RETELL_API_KEY.
import { verifyRetell } from "../_lib/answer.js";
import { textLink } from "../_lib/desklink.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (!(await verifyRetell(raw, request.headers.get("x-retell-signature"), env.RETELL_API_KEY))) return json({ error: "bad signature" }, 401);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }
  return json(await textLink(env, b.call || {}, b.args?.plan));
}
