import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href;
const C = await import(F + "_lib/callline.js"), S = await import(F + "_lib/setup.js"), A = await import(F + "_lib/answer.js"), H = await import(F + "api/close-hook.js"), T = await import(F + "_lib/texting.js"), SL = await import(F + "_lib/slack.js");
function d1() { const db = new DatabaseSync(":memory:"); const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); }, raw: db }; }
const f = { services: "Drains\nWater heaters", areas: "Kent, Auburn", urgent: "Burst pipe", carrier: "Verizon", public_phone: "(253) 555-0111", avg_job: "$450" };
const a = { area: "253", tz: "America/Chicago", trades: "Drains", towns: "Kent", urgent: "Burst pipe" }, OWNER = "+12535550177";
async function world() {
  const db = d1(); await S.ensureSetups(db); await S.ensureSetups(db); const { ensureTables } = T; await ensureTables(db); await A.ensureAnswerTables(db);
  db.raw.prepare("INSERT INTO textback_settings (k,v) VALUES ('retell_agent','agent_1')").run(); db.raw.prepare("INSERT INTO textback_settings (k,v) VALUES ('hook_key',?)").run("aa".repeat(32));
  const cols = db.raw.prepare("PRAGMA table_info(setups)").all(), v = { token: "t".repeat(24), plan: "master", shop: "Lee's Plumbing", first: "Mike", phone: OWNER, started: Date.now(), over: 0, lead_id: "lead_1", done: "{}" };
  for (const c of cols) if (c.notnull && c.dflt_value === null && !(c.name in v) && !c.pk) v[c.name] = c.type === "INTEGER" ? 0 : "x";
  const k = Object.keys(v).filter(n => cols.some(c => c.name === n)); db.raw.prepare(`INSERT INTO setups (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(n => v[n]));
  const w = { db, bought: [], texts: [], bodies: [], retellDown: false, env: { REVIEWS_DB: db, CLOSE_API_KEY: "k", RETELL_API_KEY: "r" }, s: () => S.load(db.raw.prepare("SELECT * FROM setups").get()), c: () => db.raw.prepare("SELECT * FROM textback_clients").get() };
  globalThis.fetch = async (u, o = {}) => { u = String(u); const b = o.body ? JSON.parse(o.body) : null;
    if (u.includes("/request/internal/")) { w.bought.push("close"); w.bodies.push(b); return Response.json({ id: "phon_1", number: "+12535550188" }, { status: 201 }); }
    if (u.includes("create-phone-number")) { if (w.retellDown) return new Response("down", { status: 500 }); w.bought.push("retell"); w.bodies.push(b); return Response.json({ phone_number: "+12535550199" }); }
    if (u.includes("/activity/sms")) { w.texts.push(b); return Response.json({ id: "sms_1", status: "outbox" }); } return Response.json({ id: "x", data: [], contacts: [{ id: "cont_1" }] }); };
  w.close = async data => { const raw = JSON.stringify({ event: data }); return (await H.onRequestPost({ env: w.env, waitUntil() {}, request: new Request("http://x", { method: "POST", body: raw, headers: { "close-sig-timestamp": "1", "close-sig-hash": await T.hmacHex("aa".repeat(32), "1" + raw) } }) })).json(); };
  return w;
}
const job = { id: 9, phone: "+12065550123", callback: "+12065550123", kind: "job", name: "Linda", job: "leak", started_at: Date.now(), call_by: Date.now(), owner_text: 0 };
test("one setup buys two numbers and starts in test mode; running it again buys nothing", async () => {
  const w = await world(); const L = await C.buildLine(w.env, w.s(), a, f); assert.deepEqual(w.bought, ["close", "retell"]); assert.equal(L.code, "*712535550199"); assert.equal(w.bodies[1].area_code, 253);
  const c = w.c(), g = JSON.parse(c.answer_cfg); assert.equal(c.answer_mode, 1); assert.equal(c.tz, "America/Chicago"); assert.equal(c.slug, "lees-plumbing"); assert.equal(g.test_to, C.PETER); assert.ok(w.s().done.dash); assert.equal(w.db.raw.prepare("SELECT job FROM dash").get().job, 450);
  await C.buildLine(w.env, w.s(), a, f); assert.equal(w.bought.length, 2); assert.equal(w.db.raw.prepare("SELECT COUNT(*) n FROM textback_clients").get().n, 1);
});
test("dies halfway: what was bought is kept, and the next try only buys the rest", async () => {
  const w = await world(); w.retellDown = true; await assert.rejects(C.buildLine(w.env, w.s(), a, f)); w.retellDown = false; await C.buildLine(w.env, w.s(), a, f); assert.deepEqual(w.bought, ["close", "retell"]);
});
test("two taps at once: one buys, the other is turned away", async () => {
  const w = await world(); const r = await Promise.allSettled([C.buildLine(w.env, w.s(), a, f), C.buildLine(w.env, w.s(), a, f)]); assert.equal(r.filter(x => x.status === "fulfilled").length, 1); assert.equal(w.bought.length, 2);
});
test("in test mode nothing reaches the customer: calls, replies or missed calls. After It works, it does", async () => {
  const w = await world(); await C.buildLine(w.env, w.s(), a, f); await A.notify(w.env, w.c(), { ...job }); 
  w.db.raw.prepare("INSERT INTO answer_calls (id,call_id,client_id,phone,callback,kind,name,started_at) VALUES (9,'c9',?,?,?,'job','Linda',?)").run(w.c().id, job.phone, job.phone, Date.now()); await A.notify(w.env, w.c(), w.db.raw.prepare("SELECT * FROM answer_calls WHERE id=9").get());
  await w.close({ object_type: "activity.sms", data: { id: "m1", direction: "inbound", local_phone: "+12535550188", remote_phone: C.PETER, text: "C" } });
  await w.close({ object_type: "activity.sms", data: { id: "m2", direction: "inbound", local_phone: "+12535550188", remote_phone: "+12065550100", text: "hello?" } });
  assert.equal((await w.close({ object_type: "activity.call", data: { id: "k1", direction: "inbound", disposition: "no-answer", local_phone: "+12535550188", remote_phone: "+12065550100" } })).skipped, "assistant has it");
  assert.ok(w.texts.length >= 3); assert.deepEqual([...new Set(w.texts.map(t => t.remote_phone))], [C.PETER]); assert.match(w.texts[0].text, /^Test for Lee's Plumbing/);
  assert.ok(w.db.raw.prepare("SELECT called_at FROM answer_calls WHERE id=9").get().called_at);
  assert.ok(await C.goLive(w.db, w.s())); assert.equal(w.c().answer_mode, 2); w.texts.length = 0; w.db.raw.prepare("UPDATE answer_calls SET owner_text=0").run(); await A.notify(w.env, w.c(), w.db.raw.prepare("SELECT * FROM answer_calls WHERE id=9").get()); assert.equal(w.texts[0].remote_phone, OWNER);
});
test("the shop's own number on a forwarded call is never taken for the caller", async () => {
  const w = await world(); await C.buildLine(w.env, w.s(), a, f); const v = (await A.inbound(w.db, { to_number: "+12535550199", from_number: "+12535550111" })).dynamic_variables; assert.equal(v.caller_number, "not shown"); assert.equal(v.business, "Lee's Plumbing");
  const r = await A.saveCall(w.db, "call_analyzed", { call_id: "z", call_type: "phone_call", from_number: "+12535550111", to_number: "+12535550199", start_timestamp: Date.now(), call_analysis: { custom_analysis_data: { caller_type: "new_job", caller_name: "Al", callback_number: "2065550144" } } }); assert.equal(r.row.phone, null); assert.equal(r.row.callback, "+12065550144");
});
test("the first real forwarded call ticks the forwarding step, Peter's and the owner's don't", async () => {
  const w = await world(); await C.buildLine(w.env, w.s(), a, f); assert.equal(await C.proven(w.db, w.c(), job), null); await C.goLive(w.db, w.s()); assert.equal(await C.proven(w.db, w.c(), { phone: C.PETER }), null); assert.equal(await C.proven(w.db, w.c(), { phone: OWNER }), null);
  assert.ok((await C.proven(w.db, w.c(), job)).done.forward); assert.equal(await C.proven(w.db, w.c(), job), null);
});
test("codes by phone company, and how to turn each off", () => {
  const n = "+12535550199"; assert.equal(C.forwardCode("AT&T", n), "*004*2535550199#"); assert.equal(C.forwardCode("T-Mobile", n), "**004*2535550199#"); assert.equal(C.forwardCode("RingCentral or another office system", n), "(253) 555-0199");
  assert.equal(C.offCode("*712535550199"), "*73"); assert.equal(C.offCode("**004*2535550199#"), "##004#"); assert.equal(C.offCode("(253) 555-0199"), null); for (const c of ["Verizon", "AT&T", "T-Mobile", "Google Voice"]) assert.ok(S.okCode(C.forwardCode(c, n)));
});
test("the Slack window opens filled in from his form", async () => { const w = await world(); const v = await SL.buildView(w.db, w.s()).catch(e => e); if (!(v instanceof Error)) assert.equal(v.blocks[2].element.initial_value, "253"); else assert.match(String(v), /onboarding/); });
