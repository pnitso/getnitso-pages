import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href;
const X = await import(F + "_lib/feed.js"), T = await import(F + "_lib/texting.js"), C = await import(F + "api/close-hook.js"), Q = await import(F + "api/quote.js"), API = await import(F + "api/slack.js"), SL = await import(F + "_lib/slack.js");
function d1() { const db = new DatabaseSync(":memory:"); const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { raw: db, prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); } }; }
const MIN = 60000, H = 60 * MIN, NOON = Date.now() - ((Date.now() - Date.parse("2026-01-01T20:00:00Z")) % (24 * H)), K = "a".repeat(48), KEY = "aa".repeat(32);   // the last noon in Seattle, give or take the clocks changing
async function world() {
  const db = d1(), calls = [], names = new Set(); let n = 0, slackDown = false, closeDown = false; const items = { list: [] };
  globalThis.fetch = async (u, o = {}) => { u = String(u); const b = o.body ? JSON.parse(o.body) : null; calls.push({ u, b });
    if (u.includes("slack.com")) { if (slackDown) return Response.json({ ok: false, error: "fatal_error" }); if (u.endsWith("conversations.create")) { if (names.has(b.name)) return Response.json({ ok: false, error: "name_taken" }); names.add(b.name); return Response.json({ ok: true, channel: { id: "C" + b.name } }); } return Response.json({ ok: true, ts: `17${++n}.0001` }); }
    if (u.includes("task_post")) return Response.json({ tasks: [{ id: "t" + ++n, status_code: 20100 }] }); if (u.includes("task_get")) return Response.json({ tasks: [{ id: "t", status_code: 20000, result: [{ items: items.list }] }] });
    if (closeDown) throw new Error("close is down"); if (u.includes("/lead/?")) return Response.json({ data: [{ id: "lead_1", contacts: [] }] }); return Response.json({ id: "x", contacts: [] }); };
  const env = { REVIEWS_DB: db, CLOSE_API_KEY: "k", DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  await T.ensureTables(db); await SL.set(db, "slack_token", "xoxb-1"); await SL.set(db, "slack_key", K); await SL.set(db, "hook_key", KEY);
  const run = (t, full = true) => X.runFeed(env, { now: t, full }); await run(NOON);
  db.raw.exec("INSERT INTO textback_clients (id,slug,business,close_number,owner_cell,owner_lead_id,enabled,answer_mode,answer_number,sender_name) VALUES (7,'lee','Lee Plumbing','+12065550100','+12065550199','lead_o',1,2,'+12065550101','Mike'), (4,'nitso-desk','Nitso AI','nitso-desk','+14254430398','lead_p',1,2,NULL,'Peter'); UPDATE textback_clients SET answer_cfg='{\"desk\":true}' WHERE id=4");
  const posts = room => calls.filter(c => c.u.endsWith("chat.postMessage") && c.b.channel === "C" + room && c.b.blocks), wait = [], waitUntil = p => wait.push(p), settle = async () => { while (wait.length) await wait.shift(); };
  return { db, env, calls, run, posts, items, names, settle, slack: v => slackDown = v, close: v => closeDown = v, last: r => JSON.stringify(posts(r).at(-1)?.b || null), feed: () => db.raw.prepare("SELECT * FROM feed ORDER BY id").all(),
    call: (id, o = {}) => db.raw.prepare("INSERT INTO answer_calls (call_id,client_id,phone,callback,kind,name,job,urgent,started_at,call_by,owner_text) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, o.client ?? 7, "+12535550147", "+12535550147", o.kind || "job", o.name || "Dana", o.job || "Water heater leaking", o.urgent || 0, o.at ?? NOON + MIN, (o.at ?? NOON + MIN) + 30 * MIN, o.told ?? 1),
    text: async (from, text, id, to = "+12065550100") => { const body = JSON.stringify({ event: { object_type: "activity.sms", data: { id, direction: "inbound", local_phone: to, remote_phone: from, text } } }); const r = await C.onRequestPost({ env, waitUntil, request: new Request("http://x", { method: "POST", body, headers: { "close-sig-timestamp": "1", "close-sig-hash": await T.hmacHex(KEY, "1" + body) } }) }); await settle(); return r; },
    tap: async (action_id, id) => { await API.onRequestPost({ request: new Request("http://x/?k=" + K, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "payload=" + encodeURIComponent(JSON.stringify({ type: "block_actions", user: { id: "U1" }, actions: [{ action_id, value: "feed:" + id }] })) }), env, waitUntil }); await settle(); } };
}
test("makes its six channels once and never posts old news", async () => {
  const w = await world(); assert.deepEqual([...w.names].sort(), ["in-calls", "in-emails", "in-quotes", "in-reviews", "in-texts", "needs-you"]); w.call("old", { at: NOON - H }); await w.run(NOON + 5 * MIN); await w.run(NOON + 10 * MIN); assert.equal(w.names.size, 6); assert.equal(w.posts("in-calls").length, 0);
});
test("a new job lands in in-calls once, goes to needs-you when nobody calls back, and closes when the owner texts C", async () => {
  const w = await world(); w.call("c1"); await w.run(NOON + 5 * MIN); await w.run(NOON + 10 * MIN); assert.equal(w.posts("in-calls").length, 1); assert.match(w.last("in-calls"), /Lee Plumbing.*New job: Dana.*Water heater.*Waiting on the owner/); assert.equal(w.posts("needs-you").length, 0);
  await w.run(NOON + 2 * H); await w.run(NOON + 2 * H + 5 * MIN); assert.equal(w.posts("needs-you").length, 1); assert.match(w.last("needs-you"), new RegExp(`<@${SL.ME}>.*Open for 2 hours`));
  w.db.raw.exec("UPDATE answer_calls SET called_at=" + (NOON + 2 * H)); await w.run(NOON + 3 * H); assert.equal(w.feed()[0].state, "done"); assert.equal(w.calls.filter(c => c.u.endsWith("chat.update")).length, 2); await w.run(NOON + 6 * H); assert.equal(w.posts("needs-you").length, 1);
});
test("if the owner's text never went out, Peter hears right away, even at night", async () => {
  const w = await world(), night = NOON + 13 * H; w.call("c1", { at: night, told: 0 }); await w.run(night + 5 * MIN); assert.equal(w.posts("needs-you").length, 0); await w.run(night + 20 * MIN); assert.match(w.last("needs-you"), /NOT told/);
  const v = await world(); v.call("c2", { at: night - 3 * H }); await v.run(night); assert.equal(v.posts("needs-you").length, 0, "an ordinary one waits for morning");
});
test("the owner asking us something is never dropped, C is still just C, and STOP is only noted", async () => {
  const w = await world(); w.call("c1"); await w.run(NOON + 5 * MIN); await w.text("+12065550199", "Can you change my hours on Google?", "m1"); assert.match(w.last("in-texts"), /owner texted us.*change my hours/i); assert.equal(w.feed().at(-1).urgent, 1);
  await w.text("+12065550199", "C", "m2"); assert.equal(w.posts("in-texts").length, 1); await w.text("+12535550147", "STOP", "m3"); assert.equal(w.feed().at(-1).state, "info");
});
test("a customer's texts: saved word for word, one card per conversation, yes counts, and an unknown number still shows up", async () => {
  const w = await world(); await w.text("+12535550111", "Is Mike coming today?", "m1"); await w.text("+12535550111", "yes", "m2"); await w.text("+12535550111", "yes", "m2"); const p = w.posts("in-texts"); assert.equal(p.length, 2); assert.ok(!p[0].b.thread_ts); assert.ok(p[1].b.thread_ts); assert.equal(w.feed().filter(r => r.state === "open").length, 1);
  await w.text("+12535550122", "hello?", "m4", "+12065559999"); assert.match(w.last("in-texts"), /not set up for any client/);
});
test("a quote is saved and shown even when texting is down", async () => {
  const w = await world(), ask = () => Q.onRequestPost({ env: w.env, waitUntil() {}, request: new Request("http://x", { method: "POST", body: JSON.stringify({ slug: "lee", name: "Sam Hill", phone: "2535550133", message: "New faucet" }) }) });
  w.db.raw.exec("UPDATE textback_settings SET v='" + (Date.now() - 2 * H) + "' WHERE k='feed_since'"); await ask(); await w.run(Date.now() + 1000); assert.match(w.last("in-quotes"), /Quote request: Sam.*New faucet.*Waiting on the owner/);
  w.close(true); await ask().catch(() => {}); w.close(false); await w.run(Date.now() + 6 * MIN); assert.match(w.last("in-quotes"), /NOT told/); assert.equal(w.posts("in-quotes").length, 2);
});
test("our own line: Nico's answers are noted, handoffs stay open until Peter texts or calls back", async () => {
  const w = await world(), put = (id, dir, kind, note, at, ph = "+13605550100") => w.db.raw.prepare("INSERT INTO desk_texts (id,phone,dir,text,kind,note,at) VALUES (?,?,?,?,?,?,?)").run(id, ph, dir, "need a hand", kind, note, at);
  put(1, "in", "answered", null, NOON + MIN); put(2, "in", "answered", "handoff", NOON + 2 * MIN); put(3, "in", "paused", null, NOON + 2 * MIN, "+13605550101"); await w.run(NOON + 5 * MIN); assert.deepEqual(w.feed().map(r => r.state), ["info", "open", "open"]);
  put(4, "out", "peter", null, NOON + 20 * MIN); await w.run(NOON + 25 * MIN); assert.equal(w.feed()[1].state, "done"); assert.equal(await X.calledBack(w.db, "+13605550101"), 1); assert.equal(w.feed()[2].state, "done");
});
test("Handled closes it for good, and it can be taken back", async () => {
  const w = await world(); w.call("c1"); await w.run(NOON + 5 * MIN); const id = w.feed()[0].id; await w.tap("fdone", id); assert.equal(w.feed()[0].state, "done"); assert.match(JSON.stringify(w.calls.at(-1).b), /Handled by <@U1>/); await w.run(NOON + 8 * H); assert.equal(w.posts("needs-you").length, 0); await w.tap("fopen", id); assert.equal(w.feed()[0].state, "open");
});
test("Slack being down loses nothing, and an archived channel is made again", async () => {
  const w = await world(); w.call("c1"); w.slack(true); await w.run(NOON + 5 * MIN); assert.equal(w.feed()[0].ts, null); w.slack(false); await w.run(NOON + 10 * MIN); assert.ok(w.feed()[0].ts);
  w.call("c2", { name: "Bo", at: NOON + 11 * MIN }); const f = globalThis.fetch; globalThis.fetch = async (u, o) => String(u).endsWith("chat.postMessage") && JSON.parse(o.body).channel === "Cin-calls" ? Response.json({ ok: false, error: "is_archived" }) : f(u, o); await w.run(NOON + 15 * MIN); await w.run(NOON + 20 * MIN); assert.match(w.last("in-calls-2"), /Bo/);
});
test("Google reviews: the old ones stay quiet, a new bad one is urgent, and our reply closes it", async () => {
  const w = await world(), rv = (id, v, a) => ({ review_id: id, profile_name: "Pat", rating: { value: v }, review_text: "Showed up late", owner_answer: a }); w.db.raw.exec("UPDATE textback_clients SET review_mode=2, review_url='https://search.google.com/local/writereview?placeid=ChIJabcdefghijklmnopqrstu' WHERE id=7"); w.items.list = [rv("r1", 5)];
  await w.run(NOON + 5 * MIN); await w.run(NOON + 10 * MIN); assert.equal(w.posts("in-reviews").length, 0); w.items.list = [rv("r2", 2), rv("r1", 5)]; await w.run(NOON + 7 * H); await w.run(NOON + 7 * H + 5 * MIN); assert.equal(w.posts("in-reviews").length, 1); assert.match(w.last("in-reviews"), /New 2-star/);
  w.items.list = [rv("r2", 2, "So sorry")]; await w.run(NOON + 14 * H); await w.run(NOON + 14 * H + 5 * MIN); assert.equal(w.feed().find(r => /r2/.test(r.key)).state, "done");
  w.db.raw.exec("UPDATE textback_clients SET review_url='https://g.page/r/abc/review' WHERE id=7"); await w.run(NOON + 15 * H); assert.match(w.last("in-reviews"), /can't see their Google reviews/);
});
test("8 in the morning: one list, or all clear, never silence", async () => {
  const w = await world(), eight = NOON + 20 * H; let t = eight; while (Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(new Date(t))) !== 8) t += H; await w.run(t); await w.run(t + 5 * MIN); const c = () => w.posts("needs-you").filter(p => /All clear|still open/.test(p.b.text)); assert.equal(c().length, 1); assert.match(JSON.stringify(c()[0].b), /All clear/);
  w.call("c1", { at: t + H }); await w.run(t + H + 5 * MIN); await w.run(t + 24 * H); assert.match(JSON.stringify(c().at(-1).b), /1 still open.*Dana/);
});
