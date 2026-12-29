import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href;
const N = await import(F + "_lib/news.js"), X = await import(F + "_lib/feed.js"), T = await import(F + "_lib/texting.js"), D = await import(F + "_lib/dash.js"), A = await import(F + "_lib/answer.js"), C = await import(F + "api/close-hook.js"), P = await import(F + "d/[token].js"), S = await import(F + "_lib/setup.js");
function d1() { const db = new DatabaseSync(":memory:"); const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { raw: db, prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); } }; }
const H = 3600000, DAY = 24 * H, TZ = "America/Los_Angeles", PETER = "+14254430398", MIKE = "+12065550199", KEY = "aa".repeat(32), TOK = "a".repeat(24);
const MON = Date.parse("2026-12-28T16:05:00Z"), WK = "2026-12-21", wed = Date.parse("2026-12-23T20:00:00Z");   // Monday Dec 28, 8:05 in Seattle
async function world(mode = "live") {
  const db = d1(), sent = []; let down = false; globalThis.fetch = async (u, o = {}) => { if (String(u).includes("/activity/sms/")) { if (down) return new Response("no", { status: 500 }); sent.push(JSON.parse(o.body)); } return Response.json({ id: "x", ok: true }); };
  await D.ensureDashTables(db); await S.ensureSetups(db); await X.ensureFeed(db); await N.ensureNews(db); if (mode) db.raw.prepare("INSERT INTO textback_settings VALUES ('news_mode',?)").run(mode); db.raw.prepare("INSERT INTO textback_settings VALUES ('hook_key',?)").run(KEY);
  db.raw.exec(`INSERT INTO textback_clients (id,slug,business,close_number,owner_cell,owner_lead_id,enabled,answer_mode,review_mode,sender_name) VALUES (1,'nitso-test','Test','+14257994814','${PETER}','lp',1,1,1,'Peter'),(4,'nitso-desk','Nitso AI','desk','${PETER}','lp',1,2,0,'Peter'),(7,'lee','Lee Plumbing','+12065550100','${MIKE}','lm',1,2,2,'Mike Lee'); INSERT INTO dash (client_id,token,joined,services) VALUES (7,'${TOK}','2026-12-01','["calls"]')`);
  let n = 0; const env = { REVIEWS_DB: db, CLOSE_API_KEY: "k" };
  return { db, env, sent, down: v => down = v, run: now => N.runNews(env, { now }), feed: () => db.raw.prepare("SELECT * FROM feed").all(),
    call: (kind, at, o = {}) => db.raw.prepare("INSERT INTO answer_calls (call_id,client_id,kind,name,callback,started_at,owner_text,called_at,outcome,outcome_at) VALUES (?,7,?,?,?,?,1,?,?,?)").run("c" + ++n, kind, o.name || null, o.phone || null, at, o.called || null, o.outcome || null, o.outcome ? at + H : null),
    review: (id, stars, at, state = "open", said = "Great work") => X.add(db, { key: `g:7:${id}`, cat: "reviews", client_id: 7, at, title: `New ${stars}-star Google review from Pat`, body: said, state, urgent: stars <= 3 }),
    text: async (t, id) => { const body = JSON.stringify({ event: { object_type: "activity.sms", data: { id, direction: "inbound", local_phone: "+12065550100", remote_phone: MIKE, text: t } } }); await C.onRequestPost({ env, waitUntil() {}, request: new Request("http://x", { method: "POST", body, headers: { "close-sig-timestamp": "1", "close-sig-hash": await T.hmacHex(KEY, "1" + body) } }) }); } };
}
test("Monday at 8: real numbers only, spam left out, who's still waiting, once", async () => {
  const w = await world(); w.call("job", wed, { name: "Dana", phone: "+12535550147" }); w.call("job", wed + H, { called: wed + 2 * H, outcome: "booked" }); w.call("spam", wed); w.call("job", MON - H); w.call("job", Date.parse("2026-12-21T07:30:00Z"));   // that last one was still Sunday in Seattle
  assert.equal((await w.run(MON - 10 * 60000)).weeks, 0); await w.run(MON); await w.run(MON + 300000); assert.equal(w.sent.length, 1); const t = w.sent[0]; assert.equal(t.remote_phone, MIKE);
  assert.match(t.text, /^Morning Mike\. Your week with Nitso AI:\n\n1 job booked\n2 missed calls answered, 2 asked for a job\n\nStill need a call back\? Dana \(253\) 555-0147\. Skip this/); assert.ok(t.text.endsWith(`/d/${TOK}?w=${WK}`), "the link is last"); assert.match(t.text, /Text QUIET/); assert.ok(!/ 0 |spam|undefined|null/.test(t.text));
  await w.run(MON + 7 * DAY); assert.ok(!/QUIET/.test(w.sent.at(-1).text), "only explained the first time");
});
test("test mode, and no setting at all, never reach a client", async () => {
  for (const m of ["test", null]) { const w = await world(m); w.call("job", wed); w.review("r1", 5, MON - H); await w.run(MON); await w.run(MON + H); assert.equal(w.sent.length, 2); assert.ok(w.sent.every(s => s.remote_phone === PETER && /^For Lee Plumbing:/.test(s.text))); }
  const o = await world("off"); o.call("job", wed); await o.run(MON); assert.equal(o.sent.length, 0);
});
test("a week with nothing: he gets no text, Peter gets told once", async () => {
  const w = await world(); await w.run(MON); await w.run(MON + 300000); assert.equal(w.sent.length, 0); const f = w.feed(); assert.equal(f.length, 1); assert.match(f[0].title, /Nothing to show/); assert.equal(f[0].state, "open");
  const x = await world(); x.db.raw.exec("UPDATE dash SET joined='2026-12-27'"); await x.run(MON); assert.equal(x.feed().length, 0, "someone who joined on Sunday isn't a quiet week");
});
test("good reviews: one text a day, none at night, bad ones never", async () => {
  const w = await world(), t = wed + 2 * H; w.review("bad", 2, t); await w.run(t); assert.equal(w.sent.length, 0); w.review("a", 5, t); await w.run(t + 300000); assert.match(w.sent[0].text, /^New 5-star Google review from Pat\. "Great work" We'll answer it for you within 24 hours\.$/); w.review("b", 4, t + H); await w.run(t + 2 * H); assert.equal(w.sent.length, 1);
  await w.run(t + 14 * H); assert.equal(w.sent.length, 1, "2 in the morning"); await w.run(t + DAY); assert.equal(w.sent.length, 2); await w.run(t + 2 * DAY); assert.equal(w.sent.length, 2, "nothing new, nothing sent");
});
test("a text that won't send is tried three times, then Peter hears", async () => {
  const w = await world(); w.call("job", wed); w.down(true); for (let i = 0; i < 5; i++) await w.run(MON + i * 300000); assert.equal(w.feed().filter(f => /won't send/.test(f.title)).length, 1); w.down(false); await w.run(MON + H); assert.equal(w.sent.length, 0);
});
test("QUIET stops these and LOUD brings them back, and neither is mistaken for a question", async () => {
  const w = await world(); w.call("job", wed); await w.text("Quiet.", "m1"); assert.match(w.sent[0].text, /Job texts keep coming/); await w.run(MON); assert.equal(w.sent.length, 1); await w.text("loud", "m2"); await w.run(MON + H); assert.equal(w.sent.length, 3); assert.equal(w.feed().length, 0);
});
test("Y counts up the month in the same reply", async () => {
  const w = await world(), c = w.db.raw.prepare("SELECT * FROM textback_clients WHERE id=7").get(), io = { send: async (e, m) => { w.sent.push(m); return { ok: true }; }, lead: async () => ({ lead_id: "l" }) };
  for (let i = 0; i < 2; i++) { w.call("job", wed - 3 * DAY + i); w.db.raw.exec("UPDATE answer_calls SET asked_at=1 WHERE outcome IS NULL"); await A.ownerReply(w.env, c, "Y", { now: wed + i, io }); } assert.equal(w.sent[0].text, "Nice. Marked as booked."); assert.match(w.sent[1].text, /That's 2 this month from calls you missed/);
});
test("the link shows a card with numbers and no names, and a made-up date doesn't break the page", async () => {
  const w = await world(); w.call("job", wed, { name: "Dana", phone: "+12535550147" }); const go = async q => { const r = await P.onRequestGet({ params: { token: TOK }, env: w.env, request: new Request("http://x/d/" + TOK + q) }); assert.equal(r.status, 200); return (await r.text()).match(/<meta property="og:[^>]+>/g)?.join("") || ""; };
  const h = await go("?w=" + WK); assert.match(h, /content="1 new job request\. Tap to see the week\."/); assert.ok(!/Dana|555/.test(h)); assert.equal(await go(""), ""); assert.equal(await go("?w=2026-99-99"), ""); assert.equal(await go("?w=2026-11-02"), "");
});
test("midnight is midnight, also when the clocks change", () => { for (const d of ["2026-03-08", "2026-03-09", "2026-11-01", "2026-11-02", "2026-12-21"]) for (const tz of [TZ, "America/New_York", "Pacific/Honolulu"]) { const m = N.midnight(d, tz); assert.equal(D.dayOf(m, tz), d); assert.notEqual(D.dayOf(m - 1000, tz), d); } });
test("a name that ends in a period doesn't get two", () => { const t = N.mondayText({}, { calls: 1, work: [], waiting: [{ name: "Tom W." }] }); assert.match(t, /call back\? Tom W\. Skip/); });
test("the samples read like the real thing", async () => { const w = await world(), s = await N.samples(w.db, MON); assert.equal(s.length, 2); console.log(s.join("\n=====\n")); });
