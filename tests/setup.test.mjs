import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href;
const S = await import(F + "_lib/setup.js"), SL = await import(F + "_lib/slack.js"), HOOK = await import(F + "api/stripe-hook.js"), API = await import(F + "api/slack.js"), FORM = await import(F + "api/onboarding.js"), PAGE = await import(F + "setup/[token].js"), P = await import(F + "_lib/setuppage.js");
function d1() { const db = new DatabaseSync(":memory:"); const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }); return { raw: db, prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); } }; }
const K = "a".repeat(48), D = S.DAY;
async function world({ slackOn = true } = {}) {
  const db = d1(); await S.ensureSetups(db); const calls = []; let n = 0; const names = new Set();
  db.raw.exec("CREATE TABLE onboarding (id INTEGER PRIMARY KEY, slug,lead_id,business_name,first_name,last_name,lead_phone,email,public_phone,services,areas,years,license,badges,about,never_say,hours,domain_1,domain_2,own_domain,facebook,instagram,yelp,bbb,tiktok,make_logo,files,text_consent,consent_text,ip,raw)");
  await SL.set(db, "stripe_hook_key", "sk"); await SL.set(db, "slack_key", K); await SL.set(db, "setup_live", "1"); if (slackOn) { await SL.set(db, "slack_token", "xoxb-1"); await SL.set(db, "slack_room", "ROOM"); }
  globalThis.fetch = async (u, o = {}) => { u = decodeURIComponent(String(u)); const b = o.body ? JSON.parse(o.body) : null; calls.push({ u, b, m: o.method || "GET" });
    if (u.includes("slack.com")) { if (u.endsWith("conversations.create")) { if (names.has(b.name)) return Response.json({ ok: false, error: "name_taken" }); names.add(b.name); return Response.json({ ok: true, channel: { id: "C" + ++n } }); } return Response.json({ ok: true, ts: "ts" + ++n }); }
    if (u.includes("/lead/lead_")) return Response.json({ name: "Lee Plumbing", contacts: [{ id: "cont_1", name: "Mike Lee", phones: [{ phone: "+12065550123" }] }] });
    if (u.includes("/lead/?")) return Response.json({ data: [] }); if (u.endsWith("/lead/")) return Response.json({ id: "lead_new", contacts: [{ id: "cont_n" }] }); return Response.json({ id: "x" }); };
  const env = { REVIEWS_DB: db, CLOSE_API_KEY: "k", ASSETS: { fetch: async () => new Response("", { status: 404 }) } }, wait = [], waitUntil = p => wait.push(p), settle = async () => { while (wait.length) await wait.shift(); };
  const post = (u, b, h = {}) => new Request(u, { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b), headers: { "Content-Type": typeof b === "string" ? "application/x-www-form-urlencoded" : "application/json", ...h } });
  const w = { db, env, calls, slack: m => calls.filter(c => c.u.endsWith(m)), out: () => calls.filter(c => c.u.includes("/activity/sms/") || c.u.includes("/activity/email/")), row: () => S.load(db.raw.prepare("SELECT * FROM setups ORDER BY id DESC").get()), count: () => db.raw.prepare("SELECT COUNT(*) n FROM setups").get().n,
    pay: async (o = {}) => { const r = await HOOK.onRequestPost({ request: post("http://x/?k=sk", { type: "checkout.session.completed", livemode: true, data: { object: { id: "cs_live_1", payment_link: S.PLANS.master.link, amount_total: 0, customer_details: { name: "Mike Lee", email: "M@lee.com", phone: "+12065550123" }, ...o } } }), env, waitUntil }); await settle(); return r; },
    form: async (b = {}) => { const r = await FORM.onRequestPost({ request: post("http://x/", { first_name: "Mike", last_name: "Lee", business_name: "Lee's Plumbing", lead_phone: "2065550123", email: "mike@lee.com", text_consent: true, plan: "master", checkout: "cs_live_1", never_say: "cheap", ...b }), env, waitUntil }); await settle(); return r.json(); },
    tap: async (action_id, k, x = {}) => { const s = x.s || w.row(); const r = await API.onRequestPost({ request: post(`http://x/?k=${x.key || K}`, "payload=" + encodeURIComponent(JSON.stringify(x.p || { type: "block_actions", trigger_id: "t", channel: { id: s.channel }, message: { ts: "m1" }, actions: [{ action_id, value: `${s.token}:${k}` }] }))), env, waitUntil }); await settle(); return r; } };
  return w;
}
test("paid: one setup, one private channel, a brief and a checklist, even if Stripe sends it twice", async () => {
  const w = await world(); assert.equal((await w.pay()).status, 200); await w.pay(); assert.equal(w.count(), 1); assert.equal(w.slack("conversations.create").length, 1); const c = w.slack("conversations.create")[0].b; assert.ok(c.is_private); assert.match(c.name, /^client-mike/);
  assert.equal(w.slack("chat.postMessage").length, 2); assert.equal(w.row().email, "m@lee.com"); assert.equal(w.out().length, 0);
});
test("the form joins the same setup, ticks its step and says what he told us", async () => {
  const w = await world(); await w.pay(); const r = await w.form(); assert.equal(w.count(), 1); const s = w.row(); assert.equal(r.setup, "/setup/" + s.token); assert.ok(s.done.form); assert.equal(s.shop, "Lee's Plumbing"); assert.equal(s.consent, 1); assert.match(JSON.stringify(w.slack("chat.postMessage").at(-1).b), /Never say.*cheap/); assert.equal(w.slack("chat.update").length, 1);
  const x = await world(); const f = await x.form(); assert.equal(x.row().over, 2); await x.pay(); assert.equal(x.count(), 1); assert.equal(x.row().over, 0); assert.equal(x.row().shop, "Lee's Plumbing"); assert.ok(f.setup);
});
test("a form with no payment makes no channel until Peter says it's real, and never hands over someone else's page", async () => {
  const w = await world(); const r = await w.form({ checkout: "" }); assert.equal(w.slack("conversations.create").length, 0); assert.equal(w.slack("chat.postMessage")[0].b.channel, "ROOM"); assert.ok(r.setup); await w.tap("start", "form"); assert.equal(w.row().over, 0); assert.equal(w.slack("conversations.create").length, 1);
  const y = await world(); await y.pay(); const q = await y.form({ checkout: "", email: "bad@guy.com" }); assert.equal(q.setup, null); assert.equal(y.row().email, "m@lee.com");
});
test("nothing goes to a customer until Send is tapped, and then only once", async () => {
  const w = await world(); await w.pay(); await w.form(); await SL.runSetups(w.env); await SL.runSetups(w.env);
  const d = w.slack("chat.postMessage").filter(c => /ready to send/.test(c.b.text)); assert.equal(d.length, 1); assert.equal(w.out().length, 0); assert.equal(w.row().notes.welcome, "asked");
  await w.tap("send", "welcome"); await w.tap("send", "welcome"); assert.equal(w.out().length, 1); assert.deepEqual(w.out()[0].b.to, ["mike@lee.com"]); assert.match(w.out()[0].b.body_text, /setup\/[a-z0-9]{24}/); assert.equal(w.row().notes.welcome, "sent");
});
test("edit sends his words, skip sends nothing", async () => {
  const w = await world(); await w.pay(); await w.form(); const t0 = w.row().started; await SL.runSetups(w.env, { now: t0 + 3 * D + 1000 }); assert.equal(w.row().notes.day3, "asked"); assert.ok(!w.row().notes.welcome, "an old message is dropped, not sent late");
  await w.tap("edit", "day3"); assert.match(w.slack("views.open")[0].b.view.blocks[0].element.initial_value, /day 3/); const s = w.row();
  await w.tap("", "", { p: { type: "view_submission", view: { private_metadata: `${s.token}:day3:C1:m1`, state: { values: { b: { t: { value: "Hey Mike, my own words" } } } } } } }); assert.equal(w.out().length, 1); assert.equal(w.out()[0].b.text, "Hey Mike, my own words"); assert.equal(w.out()[0].b.remote_phone, "+12065550123");
  await SL.runSetups(w.env, { now: t0 + 7 * D + 1000 }); await w.tap("skip", "day7"); await w.tap("send", "day7"); assert.equal(w.out().length, 1);
});
test("a send that fails says so and can be tried again", async () => {
  const w = await world(); await w.pay(); await w.form(); await SL.runSetups(w.env); const f = globalThis.fetch; globalThis.fetch = async (u, o) => String(u).includes("/activity/email/") ? new Response("nope", { status: 400 }) : f(u, o); await w.tap("send", "welcome"); assert.equal(w.row().notes.welcome, "asked"); assert.match(w.slack("chat.postMessage").at(-1).b.text, /did not go out/); globalThis.fetch = f; await w.tap("send", "welcome"); assert.equal(w.row().notes.welcome, "sent");
});
test("no text without his OK to text: it goes by email", () => { const s = { ...S.sample(), consent: 0 }; assert.ok(S.write(s, "day3").mail); assert.ok(!S.write(S.sample(), "day3").mail); });
test("Done and Undo, and his page follows", async () => {
  const w = await world(); await w.pay(); await w.form(); await w.tap("line", "line"); assert.equal(w.slack("views.open").length, 1); assert.ok(!w.row().done.line); const save = v => w.tap("", "", { p: { type: "view_submission", view: { private_metadata: "line:" + w.row().token, state: { values: { b: { t: { value: v } } } } } } }); assert.match(await (await save("call me")).text(), /errors/); assert.ok(!w.row().done.line); await save("*71 253 555 0100"); assert.ok(w.row().done.line); assert.equal(w.row().notes.code, "asked"); let h = P.page(w.row()); assert.match(h, /I turned it on/); assert.match(h, /\*71 253 555 0100/); await w.tap("undo", "line"); assert.ok(!w.row().done.line); h = P.page(w.row()); assert.ok(!/I turned it on/.test(h)); assert.equal((await w.tap("done", "line", { key: "b".repeat(48) })).status, 404); await w.tap("done", "x')--"); assert.ok(w.row());
});
test("he taps I sent the invite: we get told once, and it isn't done until we check", async () => {
  const w = await world(); await w.pay(); const s = w.row(), wait = [], hit = did => PAGE.onRequestPost({ params: { token: s.token }, request: new Request("http://x", { method: "POST", body: JSON.stringify({ did }) }), env: w.env, waitUntil: p => wait.push(p) });
  await hit("google"); await hit("google"); await hit("site"); await Promise.all(wait); assert.ok(w.row().claims.google); assert.ok(!w.row().done.google); assert.equal(w.slack("chat.postMessage").filter(c => /added us on Google/.test(c.b.text)).length, 1); assert.match(P.page(w.row()), /checking it now/);
});
test("8 a.m. list once a day, with what's late", async () => {
  const w = await world(); await w.pay(); const at = S.ymd(w.row().started + 3 * D), eight = Date.parse(at + "T16:05:00Z"); const now = Number(new Intl.DateTimeFormat("en-US", { timeZone: S.TZ, hour: "numeric", hourCycle: "h23" }).format(eight)) === 8 ? eight : eight - 36e5;
  await SL.runSetups(w.env, { now }); await SL.runSetups(w.env, { now: now + 300000 }); const l = w.slack("chat.postMessage").filter(c => c.b.text === "Due today"); assert.equal(l.length, 1); assert.match(JSON.stringify(l[0].b), /Waiting on them: Setup form, was due/);
});
test("every plan's page and messages hold together, and no Slack means nothing breaks", async () => {
  for (const plan of Object.keys(S.PLANS)) for (const age of [0, 2, 8, 13, 31]) { const s = { ...S.sample(), plan, started: Date.now() - age * D, done: {}, first: age ? "Mike" : null, shop: age ? "A <b> & Co" : null }; const h = P.page(s); assert.ok(!/undefined|null|NaN|<b> & Co|Invalid/.test(h.replace(/<style>.*?<\/style>/s, "")), plan); for (const n of S.notesFor(plan)) if (n.k !== "code" || s.code) assert.ok(!/undefined|null|NaN|Invalid/.test(S.write(s, n.k).text), plan + n.k); if (plan === "website") assert.ok(!/won’t be charged|First charge/.test(h + S.write(s, "welcome").text)); }
  const w = await world({ slackOn: false }); await w.pay(); assert.ok((await w.form()).setup); assert.deepEqual(await SL.runSetups(w.env), { off: true }); assert.equal(w.calls.filter(c => c.u.includes("slack.com")).length, 0);
  await SL.set(w.db, "slack_token", "xoxb-1"); await SL.runSetups(w.env); assert.ok(w.row().channel, "customers who came in before Slack was connected get their channel");
});
test("the connect page only opens with its key and only takes a bot token", async () => {
  const w = await world({ slackOn: false }), go = (k, b) => API.onRequestPost({ request: new Request("http://x/?k=" + k, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }), env: w.env, waitUntil() {} });
  assert.equal((await API.onRequestGet({ request: new Request("http://x/?k=zz"), env: w.env })).status, 404); assert.equal((await go("b".repeat(48), { token: "xoxb-" + "1".repeat(30) })).status, 404); assert.equal((await (await go(K, { token: "nope" })).json()).ok, false); assert.equal((await (await go(K, { token: "xoxb-" + "1".repeat(30) })).json()).ok, true); assert.match(await (await API.onRequestGet({ request: new Request("http://x/?k=" + K), env: w.env })).text(), /Slack is connected/);
});
test("what Peter saw is what goes out, and an out of date recap is refused", async () => {
  const w = await world(); await w.pay(); await w.form(); const t0 = w.row().started; await SL.runSetups(w.env, { now: t0 + 3 * D + 1000 }); const saw = w.row().drafts.day3.text; await w.tap("done", "google"); await w.tap("done", "site"); assert.notEqual(S.write(w.row(), "day3").text, saw); await w.tap("send", "day3"); assert.equal(w.out()[0].b.text, saw);
  await SL.runSetups(w.env, { now: t0 + 12 * D + 1000 }); w.db.raw.prepare("UPDATE setups SET started=?").run(Date.now() - 15 * D); await w.tap("send", "day12"); assert.equal(w.out().length, 1); assert.match(w.slack("chat.postMessage").at(-1).b.text, /already gone through/);
});
test("canceled, by button or in Stripe: nothing more is offered or sent", async () => {
  for (const how of ["button", "stripe"]) { const w = await world(); await w.pay({ subscription: "sub_1" }); await w.form(); await SL.runSetups(w.env); if (how === "button") await w.tap("cancel", "form"); else await HOOK.onRequestPost({ request: new Request("http://x/?k=sk", { method: "POST", body: JSON.stringify({ type: "customer.subscription.deleted", livemode: true, data: { object: { id: "sub_1" } } }) }), env: w.env, waitUntil() {} });
    assert.equal(w.row().over, 3, how); await w.tap("send", "welcome"); assert.equal(w.out().length, 0); const n = w.calls.length; await SL.runSetups(w.env, { now: Date.now() + 12 * D }); assert.equal(w.calls.length, n); await w.pay({ subscription: "sub_1" }); assert.equal(w.row().over, 3); }
});
test("never tells them to text the word cancel, and never a date that's gone", () => { for (const plan of Object.keys(S.PLANS)) { const s = { ...S.sample(), plan, done: { form: Date.now() - 3 * D } }; for (const n of S.notesFor(plan)) assert.ok(!/[“"']cancel/i.test(S.write(s, n.k).text)); assert.ok(!/by (Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(S.write({ ...s, plan: "calls" }, "day3").text)); } assert.match(S.write({ ...S.sample(), done: {} }, "day3").text, /Two things I need from you: your setup form and access/); assert.ok(!S.stepsFor({ plan: "master", past: 0 }).some(x => x.k === "past")); });
