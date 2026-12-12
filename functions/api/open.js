// Records that a prospect opened their Nitso-built site.
// POST {lead: "lead_..."} -> moves that Close lead from Potential/Contacted to
// "Opened Site (Warm)" and logs a note. Needs the CLOSE_API_KEY secret.
const POTENTIAL = "stat_2TpjqbPomjKLqZcZXZLJP9MviZpUrqgw10r7t6p53Oz";
const CONTACTED = "stat_no40l6Qg8bVFCsZNI4c0FzEYXUphylWPCabwKQ9EcJG";
const WARM = "stat_EUkWJjRgYczB9VWgx79U9zz7euspBPT6KC16Gcr1Fso";

export async function onRequestPost({ request, env }) {
  const ok = () => new Response('{"ok":true}', { headers: { "Content-Type": "application/json" } });
  if (!env.CLOSE_API_KEY) return ok();
  let body;
  try { body = await request.json(); } catch { return ok(); }
  const lead = String(body.lead || "");
  if (!/^lead_[A-Za-z0-9]{20,80}$/.test(lead)) return ok();
  const ua = request.headers.get("user-agent") || "";
  if (/bot|crawl|spider|preview/i.test(ua)) return ok();

  const auth = { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" };
  const api = "https://api.close.com/api/v1";
  try {
    const r = await fetch(`${api}/lead/${lead}/?_fields=status_id`, { headers: auth });
    if (!r.ok) return ok();
    const { status_id } = await r.json();
    if (status_id !== POTENTIAL && status_id !== CONTACTED) return ok();
    await fetch(`${api}/lead/${lead}/`, { method: "PUT", headers: auth, body: JSON.stringify({ status_id: WARM }) });
    const slug = String(body.slug || "").replace(/[^a-z0-9-]/g, "").slice(0, 120);
    await fetch(`${api}/activity/note/`, {
      method: "POST", headers: auth,
      body: JSON.stringify({ lead_id: lead, note: `Opened their Nitso site${slug ? `: https://getnitso.com/${slug}/site/` : ""}` }),
    });
  } catch (e) { /* never break the page */ }
  return ok();
}

export const onRequest = () => new Response("Method not allowed", { status: 405 });
