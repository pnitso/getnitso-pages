// Retell calls this twice per phone call: as it rings (we send back the shop's details), and after it ends.
// Every request must carry Retell's signature, made with RETELL_API_KEY.
import { ensureAnswerTables, verifyRetell, inbound, saveCall, notify } from "../_lib/answer.js";
import { proven } from "../_lib/callline.js";
import { ensureSetups } from "../_lib/setup.js";
import { sync, say } from "../_lib/slack.js";
import { soon } from "../_lib/feed.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.RETELL_API_KEY) return json({ error: "not configured" }, 503);
  const raw = await request.text();
  if (!(await verifyRetell(raw, request.headers.get("x-retell-signature"), env.RETELL_API_KEY))) return json({ error: "bad signature" }, 401);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }
  const db = env.REVIEWS_DB; await ensureAnswerTables(db);

  if (b.event === "call_inbound") return json({ call_inbound: await inbound(db, b.call_inbound || {}) });
  if (b.event !== "call_ended" && b.event !== "call_analyzed") return json({ ok: true });
  const saved = await saveCall(db, b.event, b.call || {});
  if (!saved || b.event === "call_ended") return json({ ok: true });
  const first = (async () => { await ensureSetups(db); const s = await proven(db, saved.client, saved.row); if (s) { await sync(env, s); await say(env, s, "🎉 Their first forwarded call just came in, so forwarding is on. That step is checked off."); } })().catch(e => console.log("first call", String(e)));
  if (waitUntil) waitUntil(first); else await first;
  // If the text fails, runAnswers tries again every 5 minutes.
  const told = await notify(env, saved.client, saved.row);
  if (waitUntil) waitUntil(soon(env)); else await soon(env);
  return json({ ok: told });
}
