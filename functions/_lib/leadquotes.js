// Gives every shop in the January draft its own opening line and subject for email 1 (open1, subj1): a real five-star quote when we have one.
// Setting in textback_settings: quotes_mode = off | live. A few pages of the campaign per run. It only touches a draft, and only shops that don't have the line yet.
// The lines are locked like the lead batches (see openRows in leadload.js): the key is the setting quotes_key. Take the file and the key out once it's done.
import { openRows, CAMPAIGN } from "./leadload.js";
import { instantly } from "./inbox.js";
import SEALED from "./quotes-jan7.js";

const AD = " You can't buy an ad that good.";
const patchLead = async (env, id, body) => {
  const r = await fetch("https://api.instantly.ai/api/v2/leads/" + id, { method: "PATCH", headers: { Authorization: `Bearer ${env.INSTANTLY_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Instantly ${r.status} ${(await r.text()).slice(0, 120)}`);
};
/** Batches 1 to 3 came with a short retelling of one review instead of a quote. */
export function opener(p, line) {
  if (line) return line;
  const n = String(p.reply1Name || "").trim(), h = String(p.hook || "").replace(/\bthis month\b/g, "in December").trim();
  if (h) return [`${/^[A-Z][a-z]{2,}$/.test(n) && h.includes(n) ? n : "A customer"} wrote about you`, h + AD];
  return p.shop && p.city && p.trades ? [`Found ${p.shop} on Google`, `I was looking up ${p.trades} in ${p.city}, and ${p.shop} came up.`] : null;
}

export async function runQuotes(env, opts = {}) {
  const db = env.REVIEWS_DB, o = { sealed: SEALED, api: instantly, patch: patchLead, now: Date.now(), ...opts };
  const get = async k => (await db.prepare("SELECT v FROM textback_settings WHERE k=?").bind(k).first())?.v, put = (k, v) => db.prepare("INSERT OR REPLACE INTO textback_settings (k,v) VALUES (?,?)").bind(k, String(v)).run();
  if ((await get("quotes_mode")) !== "live") return { mode: "off" };
  const lines = o.lines || await openRows(o.sealed, await get("quotes_key"));
  if (!lines || Array.isArray(lines)) return { error: "locked" };
  const c = await o.api(env, "/campaigns/" + CAMPAIGN); if (c.status !== 0) return { error: "campaign isn't a draft" };
  const out = { done: 0, had: 0, none: 0, failed: 0 }; let cur = (await get("quotes_cursor")) || "";
  while (Date.now() - o.now < 20000) {
    const page = await o.api(env, "/leads/list", { campaign: CAMPAIGN, limit: 50, ...(cur ? { starting_after: cur } : {}) }), items = page.items || [];
    for (let i = 0; i < items.length; i += 5) await Promise.all(items.slice(i, i + 5).map(async l => {
      const p = l.payload || {}; if (p.open1 && p.subj1) { out.had++; return; }
      const x = opener(p, lines[String(l.email).toLowerCase()]); if (!x) { out.none++; return; }
      try { await o.patch(env, l.id, { custom_variables: { ...p, email: undefined, subj1: x[0], open1: x[1] } }); out.done++; } catch (e) { out.failed++; out.why = String(e).slice(0, 160); }
    }));
    if (out.failed) break;   // same page again next time
    cur = page.next_starting_after || ""; await put("quotes_cursor", cur);
    if (!cur || !items.length) { await put("quotes_mode", "done"); out.finished = true; break; }
  }
  await put("quotes_last", JSON.stringify(out)); return out;
}
