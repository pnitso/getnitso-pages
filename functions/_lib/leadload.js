// Loads a finished batch of shops into Close (every shop) and Instantly (only the ones with a checked email). Runs in the 5-minute job, a few at a time.
// Setting in textback_settings: leadload_mode = off | live. Each shop is written down before it's created, so nothing is ever loaded twice.
// Instantly only takes them while the campaign is still a draft; Peter is the only one who starts it.
import { closeApi } from "./funnel.js";
import { instantly } from "./inbox.js";
// This repo is public, so a batch is locked: functions/_lib/leads-batchN.js holds gzipped JSON rows sealed with AES-GCM (12-byte iv first, base64).
// The key is the setting leadload_key (base64). No key, nothing loads. Take the file and the key out again once the batch is in.
import SEALED from "./leads-batch4.js";
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function openRows(sealed, key) {
  if (!sealed || !key) return [];
  const raw = un64(sealed), k = await crypto.subtle.importKey("raw", un64(key), "AES-GCM", false, ["decrypt"]);
  const zip = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, k, raw.slice(12));
  return JSON.parse(await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

const BIZ = "custom.cf_4eZZEFoEr66gtPh5tHK1DqGcNEU2ldz2sMk1Bz6H7Tz", POTENTIAL = "stat_2TpjqbPomjKLqZcZXZLJP9MviZpUrqgw10r7t6p53Oz";
export const CAMPAIGN = "aa23af62-77a0-462a-af20-9f92bb23739a";
const PER_RUN = 12, MAX_TRIES = 4;

export async function runLeadLoad(env, opts = {}) {
  const db = env.REVIEWS_DB, o = { sealed: SEALED, close: closeApi, api: instantly, now: Date.now(), ...opts };
  if ((await db.prepare("SELECT v FROM textback_settings WHERE k='leadload_mode'").first())?.v !== "live") return { mode: "off" };
  if (!o.rows) o.rows = await openRows(o.sealed, (await db.prepare("SELECT v FROM textback_settings WHERE k='leadload_key'").first())?.v);
  await db.prepare("CREATE TABLE IF NOT EXISTS lead_load (k TEXT PRIMARY KEY, state TEXT, lead_id TEXT, err TEXT, tries INTEGER DEFAULT 0, at INTEGER)").run();
  const seen = Object.fromEntries(((await db.prepare("SELECT k, state, tries, lead_id FROM lead_load").all()).results || []).map(r => [r.k, r])), out = { mode: "live", close: 0, failed: 0 };
  const save = (k, state, id, err) => db.prepare("INSERT INTO lead_load (k,state,lead_id,err,tries,at) VALUES (?,?,?,?,1,?) ON CONFLICT(k) DO UPDATE SET state=excluded.state, lead_id=excluded.lead_id, err=excluded.err, tries=tries+1, at=excluded.at").bind(k, state, id || null, err ? String(err).slice(0, 200) : null, o.now);

  // Every email carries a short link to the shop's scan, so the links have to work before the emails get their list.
  const links = o.rows.filter(r => r.go), gk = "links:" + links.length;
  if (links.length && seen[gk]?.state !== "done") {
    for (let i = 0; i < links.length; i += 50) await db.batch(links.slice(i, i + 50).map(r => db.prepare("INSERT OR IGNORE INTO scan_cache (k,v,until) VALUES (?,?,?)").bind("go:" + r.go[0], JSON.stringify(r.go[1]), o.now + 180 * 864e5)));
    await save(gk, "done").run(); out.links = links.length;
  }

  const mail = o.rows.filter(r => r.i), ik = "instantly:" + mail.length;
  if (mail.length && seen[ik]?.state !== "done" && (seen[ik]?.tries || 0) < MAX_TRIES) try {
    const c = await o.api(env, "/campaigns/" + CAMPAIGN); if (c.status !== 0) throw new Error("campaign isn't a draft, status " + c.status);
    const r = await o.api(env, "/leads/add", { campaign_id: CAMPAIGN, skip_if_in_campaign: true, skip_if_in_workspace: true, leads: mail.map(x => x.i) });
    out.instantly = r.leads_uploaded ?? r.status ?? "sent"; await save(ik, "done", null, JSON.stringify({ ...r, created_leads: undefined })).run();
  } catch (e) { out.error = String(e).slice(0, 160); await save(ik, "failed", null, e).run(); }

  // "done" shops went in before the time zones were numbered (Robert's list sorts by the description, Eastern first). They get the new line once, then they're "ok".
  const old = o.rows.filter(r => seen[r.k]?.state === "done").slice(0, PER_RUN);
  for (const r of old) try { await o.close(env, `/lead/${seen[r.k].lead_id}/`, { description: r.desc }, "PUT"); await save(r.k, "ok", seen[r.k].lead_id).run(); out.renamed = (out.renamed || 0) + 1; } catch (e) { out.error = String(e).slice(0, 160); }

  const next = o.rows.filter(r => { const s = seen[r.k]; return !s || (!["done", "ok"].includes(s.state) && s.tries < MAX_TRIES); }).slice(0, PER_RUN);
  if (!next.length && !old.length) return { ...out, finished: true };
  if (!next.length) return out;
  await db.batch(next.map(r => save(r.k, "started")));
  const ends = [];
  for (const r of next) try {
    // A second try looks first: the last one may have worked and only the answer got lost.
    const had = seen[r.k] && (await o.close(env, `/lead/?query=${encodeURIComponent(r.phone ? `phone_number:"${r.phone}"` : `name:"${r.name}"`)}&_fields=id&_limit=1`)).data?.[0];
    const id = had?.id || (await o.close(env, "/lead/", { name: r.name, url: r.url, description: r.desc, status_id: POTENTIAL, [BIZ]: "Reviews",
      contacts: [{ name: r.contact, phones: r.phone ? [{ phone: r.phone, type: "office" }] : [], emails: r.email ? [{ email: r.email, type: "office" }] : [] }] })).id;
    ends.push(save(r.k, "ok", id)); out.close++;
  } catch (e) { ends.push(save(r.k, "failed", null, e)); out.failed++; out.error = String(e).slice(0, 160); }
  await db.batch(ends);
  return out;
}
