import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href, L = await import(F + "_lib/scanlead.js"), S = await import(F + "_lib/scan.js"), SN = await import(F + "api/seen.js"), A = await import(F + "api/scan.js");
const d1 = () => { const raw = new DatabaseSync(":memory:"), db = { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => ({ meta: { changes: Number(raw.prepare(q).run(...a).changes) } }), first: async () => raw.prepare(q).get(...a) || null, all: async () => ({ results: raw.prepare(q).all(...a) }) }; return st; }, batch: async l => { for (const s of l) await s.run(); } }; return db; };
const shop = { cid: "1797269780994265452", name: "Fernhollow Electric", city: "Tacoma", phone: "+12535550100", rating: 4.8, votes: 72, photos: 4, category: "Electrician" };
const found = { name: shop.name, cid: shop.cid, P: { st: "w", finds: [{ s: "ok", t: "Claimed" }, { s: "w", t: "No hours listed" }] }, R: { st: "x", n: 20, no: 17, finds: [{ s: "x", t: "17 of 20 have no reply" }] }, W: { st: "ok", finds: [] } }, sid = "abcdef0123456789", H = 3600000;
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

// Text me my leaks
const shopClose = (leads = {}) => { const calls = []; return { calls, f: async (u, o = {}) => { const m = o.method || "GET", b = o.body && JSON.parse(o.body); calls.push([m, String(u).replace(/^.*api\/v1/, "").split("?")[0], b]); if (m === "GET") { const p = decodeURIComponent(String(u)).match(/phone_number:"(\+1\d+)"/)[1]; return Response.json({ data: leads[p] ? [leads[p]] : [] }); } return Response.json({ id: String(u).includes("contact") ? "cont_new" : "lead_new", contacts: [{ id: "cont_first" }] }); } }; };
const texting = async (leads, sms) => { const w = await world(), c = shopClose(leads), sent = []; await S.put(w.db, "share:" + sid, found, 9e9); await S.put(w.db, "s:" + shop.cid, shop, 9e9); w.env.CLOSE_API_KEY = "k";
  return { ...w, ...c, sent, go: (b = {}, o = {}) => L.scanText(w.env, { r: sid, cell: "(425) 555-0123", ok: true, ...b }, { ip: "1.1.1.1", tell: w.tell, f: c.f, sms: sms || (async (_, m) => { sent.push(m); return { ok: true, detail: "" }; }), ...o }) }; };
test("text me my leaks: no agreement, no real cell or no real scan means no text", async () => {
  const w = await texting(); for (const [b, r] of [[{ ok: false }, "agree"], [{ ok: "true" }, "agree"], [{ cell: "123" }, "cell"], [{ cell: "1255550123" }, "cell"], [{ r: "0".repeat(16) }, "old"]]) assert.equal((await w.go(b)).reason, r);
  assert.equal(w.sent.length, 0); assert.equal(w.calls.length, 0);
});
test("a new shop: one text with its own leaks and link, a Close lead with the consent, a buzz with the cell, and Nico knows", async () => {
  const w = await texting(); assert.deepEqual(await w.go({ n: "4-3-450" }), { ok: true, to: "(425) 555-0123" });
  assert.equal(w.sent[0].from, "+14257328729"); assert.equal(w.sent[0].to, "+14255550123"); assert.equal(w.sent[0].lead_id, "lead_new");
  assert.equal(w.sent[0].text, "Hi, it's Peter from Nitso AI. Here are the 2 leaks we found at Fernhollow Electric: https://getnitso.com/?s=abcdef0123456789&n=4-3-450 Reply STOP to opt out.");
  const lead = w.calls.find(c => c[1] === "/lead/" && c[0] === "POST")[2]; assert.equal(lead.name, "Fernhollow Electric"); assert.deepEqual(lead.contacts[0].phones.map(p => p.phone), ["+14255550123", "+12535550100"]);
  assert.match(w.calls.find(c => c[1] === "/activity/note/")[2].note, /Text consent: yes, 20.*I agree to get texts/s); assert.deepEqual(w.said, [{ title: "Fernhollow Electric wants their leaks by text", body: "Cell: (425) 555-0123. It just went out. Good time to call." }]);
  assert.equal(w.db.raw.prepare("SELECT dir, kind FROM desk_texts").get().kind, "scan"); assert.match(w.db.raw.prepare("SELECT consent FROM scan_texts").get().consent, /STOP to opt out/);
  assert.equal((await w.go()).again, true); assert.equal(w.sent.length, 1);
  const q = w.db.raw.prepare("SELECT * FROM scan_follow").get(); assert.equal(q.lead_id, "lead_new"); assert.equal(q.sent, 0);
});
test("a shop already in Close keeps its lead: the cell is added and it moves to Interested, but a customer stays a customer", async () => {
  let w = await texting({ "+12535550100": { id: "lead_old", status_id: "stat_x", contacts: [{ id: "c1", phones: [] }] } }); await w.go(); assert.equal(w.sent[0].lead_id, "lead_old"); assert.equal(w.sent[0].contact_id, "cont_new"); assert.ok(w.calls.some(c => c[0] === "PUT" && c[1] === "/lead/lead_old/")); assert.ok(!w.calls.some(c => c[0] === "POST" && c[1] === "/lead/"));
  w = await texting({ "+14255550123": { id: "lead_c", status_id: "stat_qu1RGBLmmxywzxBF05QNLANR9tI9FFbGvKHqQiXw00A", contacts: [{ id: "c9", phones: [{ phone: "+14255550123" }] }] } }); await w.go(); assert.equal(w.sent[0].contact_id, "c9"); assert.throws(() => w.db.raw.prepare("SELECT * FROM scan_follow").get()); assert.ok(!w.calls.some(c => c[0] === "PUT"));
});
test("it can't be used to pester anyone, and a failed send says so and can be tried again", async () => {
  const w = await texting(); for (let i = 0; i < 6; i++) await w.go({ cell: "425555010" + i }); assert.equal(w.sent.length, 3);
  let bad = true; const x = await texting({}, async () => ({ ok: !bad, detail: "no" })); assert.equal((await x.go()).reason, "send"); assert.equal(x.said.length, 0); bad = false; assert.equal((await x.go()).ok, true);
});
test("the words fit one leak, none, and curly names", () => { assert.match(L.scanWords("Joe\u2019s", 1, "u"), /Here is the 1 leak we found at Joe's: u Reply STOP/); assert.match(L.scanWords("Joe", 0, "u"), /Here is the scan we ran for Joe: u/); });
