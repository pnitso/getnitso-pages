// The free shop scan. POST {q} finds the shop. POST {cid, part} checks one link: profile, reviews, website or demand.
import { ensure, get, put, spent, logScan, dfs, shop, profile, reviews, website, checkSite, demand, unanswered, DAY_CAP, HOUR } from "../_lib/scan.js";
import { onRequestPost as writeReply } from "./reply.js";
import { API, auth } from "../_lib/texting.js";
import { scanDone } from "../_lib/scanlead.js";
import { goRecord } from "../_lib/vmail.js";
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const PER_HOUR = 12, TYPING = 40;

async function tooMany(env, request, soft) {
  if (!env.RL) return false;
  const hour = Math.floor(Date.now() / HOUR);
  try { return ((await env.RL.prepare("INSERT INTO hits (k, n, hour) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(`scan${soft ? "t" : ""}:${request.headers.get("cf-connecting-ip") || "?"}:${hour}`, hour).first())?.n || 0) > (soft ? TYPING : PER_HOUR); } catch { return true; }
}

export async function onRequestPost({ request, env, waitUntil }) {
  let b; try { b = await request.json(); } catch { return J({ ok: false, reason: "bad" }, 400); }
  if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD) return J({ ok: false, reason: "off" });
  const db = env.REVIEWS_DB; await ensure(db);

  // The link in the "got your voicemail" email (?go=their code). It finds that shop, and only calls it theirs if the website or phone matches.
  if (b.go !== undefined) {
    const k = "go:" + b.go, id = /^lead_[A-Za-z0-9]{30,60}$/.test(String(b.go)); let r = id || /^[a-z2-9]{6}$/.test(String(b.go)) ? await get(db, k) : null;
    // Robert's emails carry the shop's Close id. The first look finds the shop in Close, after that it's remembered here.
    if (!r && id) {
      if (await tooMany(env, request, true)) return J({ ok: false, reason: "limit" }, 429);
      try { const c = await fetch(`${API}/lead/${b.go}/?_fields=id,name,description,url,addresses,contacts`, { headers: auth(env) }); if (c.ok) { r = goRecord(await c.json()); if (r.q.length < 4) r = null; else await put(db, k, r, 180 * 864e5); } } catch (e) { console.log("go lead", String(e)); }
    }
    if (!r) return J({ ok: false, reason: "old" });
    if (r.cid && await get(db, "s:" + r.cid)) return J({ ok: true, cid: r.cid, name: r.name });
    const f = await (await onRequestPost({ env, request: new Request("https://x/", { method: "POST", headers: request.headers, body: JSON.stringify({ q: r.q }) }) })).json();
    for (const c of f.list || []) {
      const s = await get(db, "s:" + c.cid); let h = ""; try { h = new URL(s.url).hostname.replace(/^www\./, ""); } catch {}
      if ((r.host && h === r.host) || (r.phones || []).includes(String(s?.phone || "").replace(/\D/g, "").slice(-10))) { await put(db, k, { ...r, cid: c.cid }, 180 * 864e5); return J({ ok: true, cid: c.cid, name: s.name }); }
    }
    return J({ ok: true, q: r.q });
  }

  if (b.q !== undefined) {
    const q = String(b.q).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (q.length < 4) return J({ ok: false, reason: "short" });
    if (/^\S*(site|intitle|inurl):/i.test(q)) return J({ ok: false, reason: "none" });
    const k = "q:" + q.toLowerCase(); let list = await get(db, k);
    if (!list) {
      if (await tooMany(env, request, b.soft === true)) return J({ ok: false, reason: "limit" }, 429);
      if (await spent(db) >= DAY_CAP - (b.soft === true ? .4 : .05)) // typing stops first, so real scans still run
        return J({ ok: false, reason: "cap" });
      const r = await dfs(env, "serp/google/maps/live/advanced", { keyword: q, location_code: 2840, language_code: "en", depth: 20 }, { guess: .002 });
      if (r.code >= 40200 && r.code < 40300) return J({ ok: false, reason: "rest" }); // out of credit at DataForSEO
      if (r.code !== 20000 && r.code !== 40102) return J({ ok: false, reason: "upstream" });
      list = (r.result?.items || []).filter(i => i.type === "maps_search" && i.cid && i.title).slice(0, 4).map(shop);
      for (const s of list) await put(db, "s:" + s.cid, s);
      await put(db, k, list, list.length ? undefined : HOUR);
    }
    return J({ ok: true, list: list.map(s => ({ cid: s.cid, name: s.name, address: s.address || s.city, rating: s.rating, votes: s.votes })) });
  }

  // Open a shared scan. It's a copy of what we found that day, so it never costs anything to look at.
  if (b.share !== undefined) {
    const v = /^[0-9a-f]{16}$/.test(String(b.share)) ? await get(db, "share:" + b.share) : null;
    return J(v ? { ok: true, ...v } : { ok: false, reason: "old" });
  }

  const cid = String(b.cid || ""); if (!/^\d{5,25}$/.test(cid)) return J({ ok: false, reason: "bad" }, 400);
  // Free fixes: replies for the reviews nobody answered, four at a time so we only write what gets read.
  if (b.part === "replies") {
    const o = await get(db, "ro:" + cid); if (!o) return J({ ok: true, list: [], left: 0 });
    const from = Math.max(0, Math.min(20, b.from | 0)), four = o.L.slice(from, from + 4);
    await Promise.all(four.filter(x => !x.reply).map(async x => { try { const a = await (await writeReply({ env: { AI: env.AI }, request: new Request("https://x/", { method: "POST", body: JSON.stringify({ review: x.text, stars: x.stars, reviewer: x.first, business: o.name }) }) })).json(); if (a.ok && a.ai) x.reply = a.reply; } catch {} }));
    if (four.length) { const now = await get(db, "ro:" + cid) || o; four.forEach((x, i) => { now.L[from + i] = x; }); await put(db, "ro:" + cid, now, 180 * 864e5); }
    return J({ ok: true, list: four.filter(x => x.reply), next: from + 4, left: Math.max(0, o.L.length - from - 4) });
  }
  const s = await get(db, "s:" + cid); if (!s) return J({ ok: false, reason: "gone" });
  if (b.part === "profile") { try { await logScan(db, s); } catch {} return J({ ok: true, name: s.name, rating: s.rating, votes: s.votes, ...profile(s) }); }
  if (b.part === "share") {
    // The page asks for its link the moment a scan is finished, so this is also where Peter hears about it.
    const human = !/bot|crawl|spider|headless/i.test(request.headers.get("user-agent") || "");
    const heard = (v, id) => { if (!human) return; const p = scanDone(env, s, v, id, { quiet: b.quiet === true }).catch(e => console.log("scan lead", String(e))); return waitUntil ? waitUntil(p) : p; };
    const had = await get(db, "sh:" + cid), old = had && await get(db, "share:" + had); if (old) { await heard(old, had); return J({ ok: true, id: had }); }
    const id = [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, "0")).join(""), w = await get(db, "w:" + cid);
    const v = { name: s.name, cid, at: new Date().toISOString(), P: { rating: s.rating, votes: s.votes, ...profile(s) }, R: await get(db, "r:" + cid) || reviews(s, []), W: website(w || { kind: "blocked" }), D: await demand(env, s) };
    await put(db, "share:" + id, v, 180 * 864e5); await put(db, "sh:" + cid, id, HOUR); await heard(v, id); return J({ ok: true, id });
  }
  if (b.part === "demand") return J({ ok: true, ...await demand(env, s) });
  if (b.part === "website") {
    let w = await get(db, "w:" + cid);
    if (!w) {
      if (s.url && await spent(db) >= DAY_CAP) return J({ ok: true, ...website({ kind: "blocked" }) });
      w = await checkSite(env, s); await put(db, "w:" + cid, w, w.kind === "ok" && w.sec || !s.url ? undefined : HOUR);
    }
    return J({ ok: true, ...website(w) });
  }
  if (b.part === "reviews") {
    let v = await get(db, "r:" + cid); if (v && (!v.no || await get(db, "ro:" + cid))) return J({ ok: true, ...v });
    if (!s.votes) return J({ ok: true, ...reviews(s, []) });
    let t = await get(db, "rt:" + cid);
    if (!t) {
      if (await spent(db) >= DAY_CAP) return J({ ok: true, ...reviews(s, []) });
      const r = await dfs(env, "business_data/google/reviews/task_post", { cid, location_code: 2840, language_code: "en", depth: 20, sort_by: "newest", priority: 2 }, { guess: .003 });
      if (!r.id || r.code !== 20100) return J({ ok: true, ...reviews(s, []) });
      await put(db, "rt:" + cid, { id: r.id }, HOUR); return J({ ok: true, wait: true });
    }
    const r = await dfs(env, "business_data/google/reviews/task_get/" + t.id);
    if (r.code === 40601 || r.code === 40602 || r.code === 0) return J({ ok: true, wait: true });
    v = reviews(s, r.code === 20000 ? r.result?.items : []);
    if (v.pick) try {
      const a = await (await writeReply({ env: { AI: env.AI }, request: new Request("https://x/", { method: "POST", body: JSON.stringify({ review: v.pick.text, stars: v.pick.stars, reviewer: v.pick.first, business: s.name }) }) })).json();
      v.pick.reply = a.ok && a.ai ? a.reply : ""; // no canned reply under "we wrote this for you"
    } catch { v.pick.reply = ""; }
    if (v.n) { await put(db, "ro:" + cid, { name: s.name, L: unanswered(r.result?.items) }, 180 * 864e5); await put(db, "r:" + cid, v); }
    return J({ ok: true, ...v });
  }
  return J({ ok: false, reason: "bad" }, 400);
}
export const onRequest = () => J({ ok: false, reason: "method" }, 405);
