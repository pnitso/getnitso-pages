// getnitso.com/hq/<token>: Peter's own app. ?map=1 is the same numbers as a map with his helpers walking around. ?data=1&back=N is the numbers for N days ago, ?me=1 is his personal tab, nothing about the business. ?m=1 is what makes it install as an app.
import { ensureTables } from "../_lib/texting.js";
import { board, boardToken } from "../_lib/board.js";
import { cold } from "../_lib/cold.js";
import { boardPage } from "../_lib/boardpage.js";
import { worldPage } from "../_lib/worldpage.js";
import { world3dPage } from "../_lib/world3dpage.js";
import { runs, setRun, okDay } from "../_lib/me.js";
import { mePage } from "../_lib/mepage.js";
import { manifest } from "../_lib/app.js";
import { ensurePush, vapid, okSub, push } from "../_lib/push.js";
// Runs in the background on his phone: shows the alert, and opens the app when he taps it.
const SW = `self.addEventListener("install",function(){self.skipWaiting()});self.addEventListener("activate",function(e){e.waitUntil(self.clients.claim())});
self.addEventListener("push",function(e){var d={};try{d=e.data.json()}catch(x){}e.waitUntil(Promise.all([self.registration.showNotification(d.title||"Nitso AI",{body:d.body||"Something new. Open the app.",icon:"/brand/app-192.png"}),self.clients.matchAll({type:"window"}).then(function(c){c.forEach(function(w){w.postMessage("pull")})})]))});
self.addEventListener("notificationclick",function(e){e.notification.close();var u=self.location.pathname;e.waitUntil(self.clients.matchAll({type:"window"}).then(function(c){return c.length?c[0].focus():self.clients.openWindow(u)}))});`;
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function onRequestGet({ params, request, env }) {
  await ensureTables(env.REVIEWS_DB); const t = await boardToken(env.REVIEWS_DB), q = new URL(request.url).searchParams;
  if (!t || !/^[a-f0-9]{48}$/.test(params.token) || params.token !== t) return new Response("Not found", { status: 404, headers: H });
  if (q.has("sw")) return new Response(SW, { headers: { ...H, "Content-Type": "text/javascript; charset=utf-8" } });
  if (q.has("key")) return new Response(JSON.stringify({ key: (await vapid(env.REVIEWS_DB)).pub }), { headers: { ...H, "Content-Type": "application/json" } });
  if (q.has("m")) return manifest("Nitso AI", "Nitso AI", `/hq/${t}`);
  if (q.has("emails")) return new Response(JSON.stringify(await cold(env)), { headers: { ...H, "Content-Type": "application/json" } });
  if (q.has("data")) return new Response(JSON.stringify(await board(env, Math.min(30, Math.max(0, parseInt(q.get("back") || "0", 10) || 0)))), { headers: { ...H, "Content-Type": "application/json" } });
  if (q.has("runs")) return new Response(JSON.stringify({ days: await runs(env.REVIEWS_DB) }), { headers: { ...H, "Content-Type": "application/json" } });
  if (q.has("me")) return new Response(mePage(`/hq/${t}`), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
  if (q.has("map")) return new Response(q.get("map") === "flat" ? worldPage() : world3dPage(), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });   // the game view: his helpers on a 3D map. ?map=flat is the older drawn one
  return new Response(boardPage(), { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}
// He turned on alerts on this phone, or marked a run.
export async function onRequestPost({ params, request, env }) {
  const db = env.REVIEWS_DB; await ensureTables(db); const t = await boardToken(db);
  if (!t || params.token !== t) return new Response("Not found", { status: 404, headers: H });
  let b; try { b = await request.json(); if (!(b.run ? okDay(b.run) : okSub(b.sub))) throw 0; } catch { return new Response("bad", { status: 400, headers: H }); }
  if (b.run) return new Response(JSON.stringify({ days: await setRun(db, b.run, !!b.on) }), { headers: { ...H, "Content-Type": "application/json" } });
  await ensurePush(db);
  await db.prepare("INSERT INTO push_subs (endpoint, p256dh, auth, at) VALUES (?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth").bind(b.sub.endpoint, b.sub.keys.p256dh, b.sub.keys.auth, Date.now()).run();
  const r = b.first ? await push(env, { title: "Alerts are on", body: "You'll get one of these when someone signs up or pays." }) : {};
  return new Response(JSON.stringify({ ok: true, ...r }), { headers: { ...H, "Content-Type": "application/json" } });
}
