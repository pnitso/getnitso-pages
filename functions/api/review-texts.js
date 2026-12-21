// Called every 15 minutes by the nitso-reviews Worker. The Worker drops a one-time code in the
// shared database and sends it here, so there is no password to store in two places.
import { ensureReviewTables, runDue } from "../_lib/reviewtexts.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env }) {
  const db = env.REVIEWS_DB; await ensureReviewTables(db);
  const code = request.headers.get("x-run-code") || "";
  if (!/^[a-f0-9]{48}$/.test(code)) return json({ error: "no" }, 403);
  const used = await db.prepare("DELETE FROM textback_settings WHERE k=? AND CAST(v AS INTEGER) > ?").bind("run:" + code, Date.now() - 300000).run();
  if (!used.meta?.changes) return json({ error: "no" }, 403);
  return json(await runDue(env));
}
