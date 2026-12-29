import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const A = await import(new URL("../functions/api/scan.js", import.meta.url).href), S = await import(new URL("../functions/_lib/scan.js", import.meta.url).href);
const d1 = () => { const raw = new DatabaseSync(":memory:"); return { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => raw.prepare(q).run(...a), first: async () => raw.prepare(q).get(...a) || null }; return st; } }; };
const item = { type: "maps_search", cid: "1797269780994265452", place_id: "ChIJJZaaKqm3t4kRbFG17VcvsRg", title: "Fernhollow Electric", address: "1 Main St, Tacoma, WA", address_info: { city: "Tacoma", region: "Washington" }, rating: { value: 4.8, votes_count: 72 }, url: "https://fernhollow.example/", phone: "+12535550100", total_photos: 4, category: "Electrician", additional_categories: null, work_hours: { timetable: null }, is_claimed: true };
const rev = (n, ans) => ({ rating: { value: 5 }, review_text: "Panel swap done in a day and they labeled every single breaker.", profile_name: "dale roberts", owner_answer: ans, n });
const HOME = `<html><meta name="viewport" content="x"><body>${"We fix wires in Tacoma. ".repeat(40)}<a href="/contact-us">Contact</a></body></html>`;
function world({ contact = "<p>" + "Call us any time. ".repeat(40) + "</p>", get = 20000, cost = {} } = {}) {
  const calls = []; let polls = 0;
  globalThis.fetch = async (u, o = {}) => {
    u = String(u); calls.push([u, o.body && JSON.parse(o.body)[0]]);
    const ok = (result, code = 20000, usd = 0, id) => Response.json({ cost: usd, tasks: [{ id, status_code: code, result }] });
    if (u.includes("/maps/live")) return ok([{ items: [item, { type: "maps_paid_item", title: "Ad" }] }], 20000, cost.maps ?? .002);
    if (u.includes("task_post")) return ok(null, 20100, .003, "t1");
    if (u.includes("task_get")) return polls++ ? ok([{ items: [rev(1, "Thanks!"), rev(2, null), rev(3, null)] }], get) : ok(null, 40602);
    if (u.includes("lighthouse")) return ok([{ audits: { "largest-contentful-paint": { numericValue: 9380 } } }], 20000, .00425);
    if (u.includes("search_volume")) return ok([{ keyword: "electrician near me", search_volume: 1900 }, { keyword: "electrician", search_volume: 880 }], 20000, .09);
    return new Response(u.includes("contact") ? contact : HOME, { headers: { "content-type": "text/html" } });
  };
  const env = { REVIEWS_DB: d1(), DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", AI: { run: async () => ({ response: "Thanks, Dale! Glad the labels help when you need them." }) } };
  return { calls, env, go: async b => (await A.onRequestPost({ env, request: new Request("http://x", { method: "POST", body: JSON.stringify(b) }) })).json() };
}
const cid = item.cid;
test("off without the key, and nothing is called", async () => { const w = world(); delete w.env.DATAFORSEO_LOGIN; assert.equal((await w.go({ q: "Fernhollow Tacoma" })).reason, "off"); assert.equal(w.calls.length, 0); });
test("a full scan, paid for once", async () => {
  const w = world(); const l = await w.go({ q: "Fernhollow Electric Tacoma" }); assert.equal(l.list.length, 1); assert.equal(l.list[0].cid, cid);
  const p = await w.go({ cid, part: "profile" }); assert.equal(p.st, "w"); assert.deepEqual(p.finds.map(f => f.t), ["No hours listed", "Only 4 photos", "One category"]);
  assert.equal((await w.go({ cid, part: "reviews" })).wait, true); assert.equal((await w.go({ cid, part: "reviews" })).wait, true);
  const r = await w.go({ cid, part: "reviews" }); assert.equal(r.no, 2); assert.equal(r.n, 3); assert.equal(r.st, "x"); assert.equal(r.pick.who, "Dale R."); assert.match(r.pick.reply, /Dale/);
  const s = await w.go({ cid, part: "website" }); assert.equal(s.sec, 9.4); assert.equal(s.st, "x"); assert.ok(s.finds.some(f => /no quote form/.test(f.t))); assert.ok(s.finds.some(f => /can't be tapped/.test(f.t)));
  const d = await w.go({ cid, part: "demand" }); assert.deepEqual([d.n, d.word, d.city], [1900, "electrician near me", "Tacoma"]);
  const n = w.calls.length; await w.go({ q: "fernhollow  electric tacoma" }); for (const part of ["reviews", "website", "demand"]) await w.go({ cid, part }); assert.equal(w.calls.length, n);
  assert.ok(Math.abs(await S.spent(w.env.REVIEWS_DB) - .09925) < 1e-9);
});
test("each scan is written down for Peter's map: once per shop per hour, and never for a shop nobody looked up", async () => {
  const w = world(), rows = () => w.env.REVIEWS_DB.raw.prepare("SELECT cid, name FROM scan_log").all(); await w.go({ q: "Fernhollow Electric Tacoma" }); assert.equal(rows().length, 0);   // finding a shop isn't scanning it
  await w.go({ cid, part: "profile" }); await w.go({ cid, part: "profile" }); await w.go({ cid, part: "website" }); assert.deepEqual(rows().map(r => ({ ...r })), [{ cid, name: "Fernhollow Electric" }]);
  w.env.REVIEWS_DB.raw.exec("UPDATE scan_log SET at = at - 2 * 3600000"); await w.go({ cid, part: "profile" }); assert.equal(rows().length, 2);
  await w.go({ cid: "99999999", part: "profile" }); assert.equal(rows().length, 2);
});
test("a form on the contact page counts", async () => { const w = world({ contact: '<form><input type="tel"></form>' }); await w.go({ q: "Fernhollow" }); const s = await w.go({ cid, part: "website" }); assert.ok(!s.finds.some(f => /no quote form/.test(f.t))); });
test("the day's cap stops new scans", async () => { const w = world({ cost: { maps: 4.97 } }); await w.go({ q: "Fernhollow one" }); assert.equal((await w.go({ q: "Fernhollow two" })).reason, "cap"); assert.equal(w.calls.length, 1); });
test("only shops we looked up can be scanned", async () => { const w = world(); assert.equal((await w.go({ cid: "99999999", part: "website" })).reason, "gone"); assert.equal(w.calls.length, 0); });
test("no guessing when we can't tell", () => {
  assert.deepEqual(S.readPage('<div id="root"></div><script>x</script>'), { tel: null, form: null, view: null });
  assert.equal(S.website({ kind: "blocked", sec: null }).st, "u");
  assert.equal(S.reviews({ votes: 50, rating: 4.9 }, []).st, "u");
  assert.equal(S.website({ kind: "none" }).st, "x");
  assert.equal(S.profile({ ...S.shop({ ...item, work_hours: { timetable: { monday: [{}] } }, total_photos: 40, additional_categories: ["a"] }) }).st, "ok");
});
test("a shared scan opens later, for free", async () => {
  const w = world(); await w.go({ q: "Fernhollow" }); for (const part of ["reviews", "reviews", "reviews", "website", "demand"]) await w.go({ cid, part });
  const n = w.calls.length, a = await w.go({ cid, part: "share" }), b = await w.go({ cid, part: "share" }); assert.match(a.id, /^[0-9a-f]{16}$/); assert.equal(a.id, b.id);
  w.env.REVIEWS_DB.raw.exec("DELETE FROM scan_cache WHERE k NOT LIKE 'share:%'");
  const v = await w.go({ share: a.id }); assert.equal(v.name, "Fernhollow Electric"); assert.equal(v.R.no, 2); assert.equal(v.W.sec, 9.4); assert.equal(v.D.n, 1900); assert.equal(w.calls.length, n);
  assert.equal((await w.go({ share: "nope" })).reason, "old"); });
test("typing stops spending before real scans do", async () => { const w = world({ cost: { maps: 4.7 } }); assert.ok((await w.go({ q: "Fernhollow", soft: true })).ok); assert.equal((await w.go({ q: "Fernhollow E", soft: true })).reason, "cap"); assert.ok((await w.go({ q: "Fernhollow El" })).ok); });
test("out of credit says so, and nothing bad is kept", async () => { const w = world(); const f = globalThis.fetch; globalThis.fetch = async (u, o) => String(u).includes("dataforseo") ? Response.json({ cost: 0, tasks: [{ status_code: 40200 }] }) : f(u, o); assert.equal((await w.go({ q: "Fernhollow" })).reason, "rest"); globalThis.fetch = f; assert.equal((await w.go({ q: "Fernhollow" })).list.length, 1); });
test("the email's scan link opens that shop, and asks when it isn't sure", async () => {
  const V = await import(new URL("../functions/_lib/vmail.js", import.meta.url).href);
  const lead = { name: "Fernhollow Electric, LLC", url: "http://www.fernhollow.example/x", description: "PACIFIC · Electrician in Tacoma · 4.8★ (72 Google reviews)", contacts: [{ phones: [{ phone: "+1 253 555 0100" }] }] }, g = V.goRecord(lead);
  assert.deepEqual(g, { name: "Fernhollow Electric", q: "Fernhollow Electric Tacoma", host: "fernhollow.example", phones: ["2535550100"] }); assert.equal(V.goRecord({ name: "K & A Electric", description: "1 EASTERN · Electrician in LaFayette, GA · 5★" }).q, "K & A Electric LaFayette, GA");
  const w = world(), db = w.env.REVIEWS_DB; await S.ensure(db); await S.put(db, "go:abc234", g); await S.put(db, "go:abc235", { ...g, host: "other.example", phones: [] });
  assert.equal((await w.go({ go: "abc234" })).cid, cid); const n = w.calls.length; assert.equal((await w.go({ go: "abc234" })).cid, cid); assert.equal(w.calls.length, n);
  const x = await w.go({ go: "abc235" }); assert.equal(x.cid, undefined); assert.equal(x.q, "Fernhollow Electric Tacoma"); assert.equal((await w.go({ go: "zzzzzz" })).reason, "old"); });
test("free fixes: replies four at a time, written once, and only real gaps on the list", async () => {
  const w = world(); let wrote = 0; w.env.AI = { run: async () => (wrote++, { response: "Thanks, Dale! Glad the labels help when you need them." }) };
  await w.go({ q: "Fernhollow" }); for (let i = 0; i < 3; i++) await w.go({ cid, part: "reviews" }); wrote = 0;
  const a = await w.go({ cid, part: "replies", from: 0 }); assert.equal(a.list.length, 2); assert.equal(a.left, 0); assert.match(a.list[0].reply, /Dale/); assert.equal(wrote, 2); await w.go({ cid, part: "replies", from: 0 }); assert.equal(wrote, 2);
  w.env.REVIEWS_DB.raw.exec("DELETE FROM scan_cache WHERE k LIKE 'ro:%'"); assert.equal((await w.go({ cid, part: "reviews" })).no, 2); assert.equal((await w.go({ cid, part: "replies", from: 0 })).list.length, 2); // an old cached scan gets its replies too
  assert.deepEqual(await w.go({ cid: "99999999", part: "replies" }), { ok: true, list: [], left: 0 });
  const p = await w.go({ cid, part: "profile" }); assert.equal(p.pid, "ChIJJZaaKqm3t4kRbFG17VcvsRg"); assert.deepEqual(p.tips.map(x => x[0]), ["Add your hours", "Add 6 photos", "Add more categories"]);
  assert.deepEqual(S.tips(S.shop({ ...item, work_hours: { timetable: { monday: [{}] } }, total_photos: 40, additional_categories: ["a"] })), []); });
test("Robert's email link opens the shop by its Close id, and Close is only asked once", async () => {
  const w = world(), id = "lead_" + "aB3".repeat(14), was = globalThis.fetch; let close = 0; w.env.CLOSE_API_KEY = "k";
  globalThis.fetch = async (u, o) => { if (String(u).startsWith("https://api.close.com/")) { close++; return String(u).includes(id) ? Response.json({ id, name: "Fernhollow Electric LLC", description: "1 EASTERN · Electrician in Tacoma, WA · 4.8★", url: "https://fernhollow.example/", contacts: [{ phones: [{ phone: "+12535550100" }] }] }) : new Response("{}", { status: 404 }); } return was(u, o); };
  assert.equal((await w.go({ go: id })).cid, cid); assert.equal((await w.go({ go: id })).cid, cid); assert.equal(close, 1);
  assert.equal((await w.go({ go: "lead_" + "zZ9".repeat(14) })).reason, "old"); assert.equal((await w.go({ go: "lead_../../me" })).reason, "old"); assert.equal(close, 2);
});

test("the wait shows up to three real good reviews, answered or not", () => {
  const it = (n, stars, text, owner) => ({ profile_name: n, rating: { value: stars }, review_text: text, owner_answer: owner });
  const r = S.reviews({ votes: 50, rating: 4.9 }, [it("ann baker", 5, "Fixed our leak in under an hour.", "Thanks!"), it("Bo", 1, "Never showed up and never called back."), it("Cy", 5, "Great"), it("Di Fox", 4, "Fair price, and he cleaned up after."), it("Ed", 5, "Third time using them, always good."), it("Flo", 5, "Came the same day and got it done.")]);
  assert.deepEqual(r.quotes.map(q => q.who), ["Ann B.", "Di F.", "Ed"]);
});
