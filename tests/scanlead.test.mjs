import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href, L = await import(F + "_lib/scanlead.js"), S = await import(F + "_lib/scan.js"), SN = await import(F + "api/seen.js"), A = await import(F + "api/scan.js");
const d1 = () => { const raw = new DatabaseSync(":memory:"), db = { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => ({ meta: { changes: Number(raw.prepare(q).run(...a).changes) } }), first: async () => raw.prepare(q).get(...a) || null, all: async () => ({ results: raw.prepare(q).all(...a) }) }; return st; }, batch: async l => { for (const s of l) await s.run(); } }; return db; };
const shop = { cid: "1797269780994265452", name: "Fernhollow Electric", city: "Tacoma", phone: "+12535550100", rating: 4.8, votes: 72, photos: 4, category: "Electrician" };
const found = { name: shop.name, cid: shop.cid, P: { st: "w", finds: [{ s: "ok", t: "Claimed" }, { s: "w", t: "No hours listed" }] }, R: { st: "x", finds: [{ s: "x", t: "17 of 20 have no reply" }] }, W: { st: "ok", finds: [] } }, sid = "abcdef0123456789", H = 3600000;
const world = async () => { const db = d1(), env = { REVIEWS_DB: db }, said = []; await S.ensure(db); return { db, env, said, tell: async (_, m) => { said.push(m); } }; };

test("a finished scan buzzes once with the shop, its leaks and its number, then stays quiet for 12 hours", async () => {
  const { db, env, said, tell } = await world(), now = Date.now();
  assert.equal(await L.scanDone(env, shop, found, sid, { now, tell }), true); assert.equal(await L.scanDone(env, shop, found, sid, { now: now + H, tell }), false);
  assert.deepEqual(said, [{ title: "Fernhollow Electric just ran a scan (Tacoma)", body: "2 leaks: No hours listed, 17 of 20 have no reply. Shop: 253-555-0100" }]);
  const r = db.raw.prepare("SELECT * FROM scan_leads").get(); assert.equal(r.n, 2); assert.equal(r.first_at, now); assert.equal(r.step, null);
  assert.equal(await L.scanDone(env, shop, found, sid, { now: now + 13 * H, tell }), true);
});
test("Peter's own phone and email clicks are written down without a buzz", async () => {
  const { db, env, said, tell } = await world(); await L.scanDone(env, shop, found, sid, { quiet: true, tell }); assert.equal(said.length, 0); assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM scan_leads").get().n, 1);
});
test("steps: only a real scan counts, the furthest step is kept, buttons buzz once, reaching the offer doesn't", async () => {
  const { db, env, said, tell } = await world(), now = Date.now(), go = (id, step, usd, at = now) => L.scanStep(env, id, step, usd, { now: at, tell }), row = () => db.raw.prepare("SELECT step, money FROM scan_leads").get();
  await S.put(db, "share:" + sid, found, 9e9, now); assert.equal(await go(sid, "start"), false); await L.scanDone(env, shop, found, sid, { quiet: true, now, tell });
  for (const [a, b] of [["0".repeat(16), "start"], ["x", "start"], [sid, "constructor"], [sid, "nope"]]) assert.equal(await go(a, b), false);
  assert.equal(await go(sid, "offer", 2340), false); assert.deepEqual({ ...row() }, { step: "offer", money: 2340 }); assert.equal(await go(sid, "back"), false);
  assert.equal(await go(sid, "start", 2340), true); assert.equal(await go(sid, "start"), false); assert.equal(await go(sid, "text"), true); assert.deepEqual({ ...row() }, { step: "start", money: 2340 });
  assert.deepEqual(said[0], { title: "Fernhollow Electric tapped Start free", body: "They're on the checkout page right now. They put missed calls at $2,340 a month. Shop: 253-555-0100" });
  assert.equal(await go(sid, "back", 0, now + 2 * H), true); assert.match(said[2].title, /came back to their scan/);
});
test("nobody can make the phone buzz all night", async () => {
  const { env, said, tell } = await world(); for (let i = 0; i < 60; i++) await L.scanDone(env, { ...shop, cid: String(1e6 + i) }, found, sid, { tell }); assert.equal(said.length, 40);
});
test("wired up: the page's own calls write the shop down and move it along; bots don't", async () => {
  const { db, env } = await world(); Object.assign(env, { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" }); await S.put(db, "s:" + shop.cid, shop); await S.put(db, "sh:" + shop.cid, sid); await S.put(db, "share:" + sid, found, 9e9);
  const post = (M, b, ua = "iPhone") => M.onRequestPost({ env, request: new Request("http://x", { method: "POST", headers: { "user-agent": ua }, body: JSON.stringify(b) }) }), n = () => { try { return db.raw.prepare("SELECT COUNT(*) n FROM scan_leads").get().n; } catch { return 0; } };
  await post(A, { cid: shop.cid, part: "share" }, "HeadlessChrome"); assert.equal(n(), 0);
  assert.deepEqual(await (await post(A, { cid: shop.cid, part: "share" })).json(), { ok: true, id: sid }); assert.equal(n(), 1);
  assert.equal((await post(SN, { r: sid, step: "offer", usd: 900 })).status, 204); assert.equal(db.raw.prepare("SELECT step FROM scan_leads").get().step, "offer");
});
