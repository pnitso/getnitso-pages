import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href, N = await import(F + "_lib/nitsos.js"), R = await import(F + "nitsos/[[path]].js"), L = await import(F + "_lib/scanlead.js"), T = await import(F + "_lib/texting.js"), P = await import(F + "_lib/nitsospage.js");
const d1 = () => { const raw = new DatabaseSync(":memory:"), db = { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => ({ meta: { changes: Number(raw.prepare(q).run(...a).changes) } }), first: async () => raw.prepare(q).get(...a) || null, all: async () => ({ results: raw.prepare(q).all(...a) }) }; return st; }, batch: async l => { for (const s of l) await s.run(); } }; return db; };
const H = 3600000, DAY = 24 * H, now = Date.parse("2026-12-29T19:00:00Z");   // Tuesday, 11am in Seattle
const VM = "CREATE TABLE vm_emails (lead_id TEXT PRIMARY KEY, call_id TEXT, shop TEXT, email TEXT, subject TEXT, mode TEXT, ok INTEGER, detail TEXT, at INTEGER NOT NULL, opened_at INTEGER, opens INTEGER, code TEXT UNIQUE, clicked_at INTEGER, clicks INTEGER, clicked_page TEXT)";
const world = async () => { const db = d1(); await T.ensureTables(db); await L.ensureLeads(db); db.raw.exec(VM); return { db, env: { REVIEWS_DB: db, CLOSE_API_KEY: "k" } }; };
const shop = (db, id, o) => db.raw.prepare("INSERT INTO vm_emails (lead_id, shop, ok, at, opened_at, opens, clicked_at, clicked_page) VALUES (?,?,1,?,?,?,?,?)").run(id, o.shop, o.at ?? now - 5 * H, o.opened ?? null, o.opens ?? null, o.clicked ?? null, o.page ?? null);
const closeApi = ({ leads = {}, called = {}, calls = [] } = {}) => async u => { u = decodeURIComponent(String(u)); const id = (/lead\/(lead_\w+)/.exec(u) || /lead_id=(lead_\w+)/.exec(u) || [])[1];
  if (u.includes("/activity/call/") && u.includes("user_id=")) return Response.json({ data: u.includes("user_04rr") ? calls : [] });
  if (u.includes("/activity/call/")) return Response.json({ data: called[id] || [] }); if (u.includes("/activity/email/")) return Response.json({ data: [] });
  if (/\/lead\/\?/.test(u)) return Response.json({ data: [] }); return Response.json({ id, display_name: "x", status_label: "Contacted", contacts: [{ phones: [{ phone: "+12065550101" }] }], ...leads[id] }); };

test("getting in: only the newest code works, once, for 10 minutes, and five wrong tries kill it", async () => {
  const { db, env } = await world(), sent = [], sms = async (_, m) => (sent.push(m), { ok: true }), lead = async () => ({ lead_id: "l" }), code = () => sent.at(-1).text.slice(0, 6), go = t => N.sendCode(env, { now: t, sms, lead });
  assert.deepEqual(await go(now), { ok: true, reason: undefined }); assert.equal(sent[0].to, N.MINE); const old = code(); await go(now + 1);
  if (old !== code()) assert.equal(await N.login(db, old, now + 2), null);
  assert.equal(await N.login(db, code(), now + 11 * 60000), null); const t = await N.login(db, code(), now + 2); assert.match(t, /^[0-9a-f]{64}$/); assert.equal(await N.login(db, code(), now + 3), null);
  assert.equal(await N.allowed(db, t, now), true); assert.equal(await N.allowed(db, t, now + 91 * DAY), false); assert.equal(await N.allowed(db, "0".repeat(64), now), false); assert.equal(await N.allowed(db, undefined, now), false);
  await go(now + 5); for (let i = 0; i < 5; i++) assert.equal(await N.login(db, "000000", now + 6), null); assert.equal(await N.login(db, code(), now + 7), null);
  assert.deepEqual(await go(now + 8), { ok: false, reason: "limit" }); await N.logout(db, t); assert.equal(await N.allowed(db, t, now), false);
});
test("nothing comes out without getting in, and the login only counts on this page", async () => {
  const { db, env } = await world(), get = (u, h = {}) => R.onRequestGet({ env, request: new Request(u, { headers: h }) }), post = (b, h = {}) => R.onRequestPost({ env, request: new Request("https://nitsos.getnitso.com/", { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) }) });
  assert.equal((await get("https://getnitso.com/nitsos")).status, 302); assert.equal((await get("https://getnitso.com/nitsos/x")).status, 404); const p = await get("https://getnitso.com/nitsos/"); assert.match(await p.text(), /Text me a code/); assert.equal((await get("https://getnitso.com/nitsos/?data=1", { "x-nitsos": "1" })).status, 401);
  for (const b of [{ do: "ask", q: "hi" }, { do: "say", text: "hi" }, { do: "text", phone: "+12065550101", words: "hi" }]) assert.equal((await post(b)).status, 401);
  const T0 = Date.now(), sms = async (_, m) => (sms.m = m, { ok: true }); await N.sendCode(env, { now: T0, sms, lead: async () => ({}) }); const o = await R.onRequestPost({ env, request: new Request("https://getnitso.com/nitsos/", { method: "POST", headers: { origin: "https://getnitso.com" }, body: JSON.stringify({ do: "login", code: sms.m.text.slice(0, 6) }) }) }), c = o.headers.get("set-cookie"); assert.match(c, /Path=\/nitsos\/; .*HttpOnly; Secure; SameSite=Strict/); assert.match(await (await get("https://getnitso.com/nitsos/", { cookie: c.split(";")[0] })).text(), /Tap and ask/);
  assert.equal((await post({ do: "code" }, { origin: "https://evil.com" })).status, 403);
});
test("who to call: a real click beats opens, a click in the first minute doesn't count, and shops already called or gone are left out", async () => {
  const { db, env } = await world(); shop(db, "lead_click", { shop: "Click Co", opened: now - H, opens: 2, clicked: now - H, page: "their shop scan" }); shop(db, "lead_bot", { shop: "Bot Co", at: now - 5 * H, opened: now - 2 * H, opens: 6, clicked: now - 5 * H + 26000, page: "their shop scan" });
  shop(db, "lead_done", { shop: "Done Co", opened: now - H, opens: 9 }); shop(db, "lead_no", { shop: "No Co", opened: now - H, opens: 9 }); shop(db, "lead_one", { shop: "One Co", opened: now - H, opens: 1 }); shop(db, "lead_old", { shop: "Old Co", at: now - 20 * DAY, opened: now - 9 * DAY, opens: 9 });
  const f = closeApi({ called: { lead_done: [{ direction: "outbound", duration: 0 }] }, leads: { lead_no: { status_label: "Not Interested" } } }), r = await N.callList(env, { now, f });
  assert.deepEqual(r.list.map(x => x.shop), ["Click Co", "Bot Co"]); assert.equal(r.list[0].why, "clicked the link to their shop scan and opened your email 2 times"); assert.equal(r.list[1].why, "opened your email 6 times"); assert.equal(r.list[0].phone, "+12065550101"); assert.equal(r.list[0].can_text, false);
  const d = await N.facts(env, { now, f }); assert.match(d.answers.call.say, /^Call Click first\. They clicked the link .* Quit reading this and dial\.$/); assert.equal(d.answers.call.items[0].text, null);
  assert.match(N.callFirst({ ...d, now: Date.parse("2026-12-29T09:00:00Z") }).say, /after hours in Seattle/);
});
test("when Close is down it says so instead of calling it quiet", async () => {
  const { env } = await world(), d = await N.facts(env, { now, f: async () => new Response("no", { status: 500 }) });
  assert.match(d.answers.missed.say, /couldn't check email replies/); assert.match(d.answers.robert.say, /couldn't reach Close/);
});
test("Robert: real counts from the last day he called, voicemail never counted as a person", async () => {
  const { env } = await world(), c = (h, note) => ({ id: "a" + h, lead_id: "lead_a" + h, direction: "outbound", duration: 30, note, date_created: new Date(now - DAY + h * 60000).toISOString() });
  const d = await N.facts(env, { now, f: closeApi({ calls: [c(1, "Spoke with owner, wants the link"), c(2, "Left voicemail"), c(3, "no answer"), c(4, "")] }) });
  assert.equal(d.robert.calls, 4); assert.equal(d.robert.when, "yesterday"); assert.equal(d.robert.people, 1); assert.equal(d.robert.owners, 1); assert.match(d.answers.robert.say, /^Nothing yet today\. Yesterday Robert made 4 calls/); const n = d.answers.robert.items.map(i => i.n); assert.equal(n[0], n.slice(1).reduce((a, b) => a + b, 0));
});
test("the plain questions never touch AI; other answers are thrown out when a number isn't real", async () => {
  const { db, env } = await world(); shop(db, "lead_click", { shop: "Click Co", opened: now - H, opens: 2 }); const f = closeApi(), d = await N.facts(env, { now, f }); let said = "", n = 0; env.AI = { run: async () => (n++, { response: said }) };
  for (const [q, k] of [["Nitsos, what did I miss?", "missed"], ["who should I call first", "call"], ["How's Robert doing today?", "robert"], ["what's new", "missed"]]) assert.equal((await N.ask(env, q, d)).k, k); assert.equal(n, 0);
  assert.equal(N.intent("how many calls did I make"), null); assert.equal(N.intent("tell Robert to call them"), null);
  said = "You have 47 clients."; assert.match((await N.ask(env, "how many clients do I have", d)).say, /didn't check out/); said = "You have seven clients."; assert.match((await N.ask(env, "how many clients do I have", d)).say, /didn't check out/); said = "Zero clients. Let's fix that."; assert.equal((await N.ask(env, "how many clients do I have", d)).say, said);
});
test("spending stops at the cap", async () => {
  const { db } = await world(); let n = 0; while (await N.afford(db, .1, now)) n++; assert.ok(n === 9 || n === 10); assert.equal(await N.afford(db, .1, now + DAY), true);
});
test("texts: only people who asked, only in the daytime, and never twice", async () => {
  const { db, env } = await world(), sent = [], io = { now, sms: async (_, m) => (sent.push(m), { ok: true }), lead: async () => ({ lead_id: "l" }) }, a = "+12065550101", b = "+12065550102";
  await L.ensureLeads(db); await N.facts(env, { now, f: closeApi() }); db.raw.prepare("INSERT INTO desk_texts (phone, dir, text, at) VALUES (?,'in','hi',?)").run(a, now - H);
  assert.match((await N.text(env, { phone: b, words: "hey" }, io)).tell, /never asked/); assert.match((await N.text(env, { phone: a, words: "hey" }, { ...io, now: Date.parse("2026-12-30T06:00:00Z") })).tell, /too late/);
  assert.equal((await N.text(env, { phone: a, words: "hey" }, io)).ok, true); assert.match((await N.text(env, { phone: a, words: "hey" }, io)).tell, /already went out/); assert.equal(sent.length, 1); assert.equal(sent[0].to, a);
  db.raw.prepare("UPDATE desk_people SET paused_until=? WHERE phone=?").run(Date.now() + 3650 * DAY, a); assert.match((await N.text(env, { phone: a, words: "again" }, io)).tell, /never asked/);
});
test("the page's script is valid and both pages stay off Google", () => { for (const h of [P.page(), P.loginPage()]) { assert.match(h, /noindex/); new Function(/<script>([\s\S]*)<\/script>/.exec(h)[1]); } });
test("what did I miss: says it like a person, lists what it counts, and only credits Nico when he really answered", async () => {
  const { db, env } = await world(), f = closeApi(); await N.facts(env, { now, f }); const put = (...a) => db.raw.prepare("INSERT INTO desk_texts (phone, dir, text, kind, at) VALUES (?,'in',?,?,?)").run(...a);
  put("+12065550111", "how much is it", "answered", now - H); let m = (await N.facts(env, { now, f })).answers.missed; assert.match(m.say, /1 person texted us, and Nico answered\./); assert.equal(m.items[0].b, "Texted: how much is it. Nico answered.");
  put("+12065550112", "call me", null, now - H); m = (await N.facts(env, { now, f })).answers.missed; assert.match(m.say, /2 people texted us\./); assert.equal(m.items.length, 2);
  db.raw.prepare("INSERT INTO feed (key, cat, shop, phone, title, wait, state, at) VALUES ('call:1','calls','Nitso AI, our line','+12065550109','Call with no details','Call them back.','open',?)").run(now - 12 * H);
  m = (await N.facts(env, { now, f })).answers.missed; assert.match(m.say, /^One thing needs you\. Someone called our line yesterday at 11:00 PM and needs a call back\./); assert.equal(m.items[0].a, "Call with no message, (206) 555-0109");
  assert.equal(N.spoken("Empower Electric, LLC"), "Empower Electric"); assert.equal(N.spoken("Efficient Systems, Inc."), "Efficient Systems"); assert.equal(N.spoken("The Co"), "The");
});
test("an auto-responder isn't a reply, a real one is, and it links to the shop", async () => {
  assert.equal(N.robotReply("Re: hi", "Thank you for contacting Efficient Systems, Inc. We will review your email and be in touch shortly"), true); assert.equal(N.robotReply("Automatic reply: hi", "Back Monday"), true);
  for (const b of ["Thanks for reaching out. How much is it?", "Thank you for your email, please call me", "We will take it"]) assert.equal(N.robotReply("Re: hi", b), false);
  const { env } = await world(), base = closeApi(), mail = (id, body) => ({ lead_id: id, direction: "incoming", sender: "Bob <b@x.com>", subject: "Re", body_preview: body, date_created: new Date(now - H).toISOString() });
  const f = async u => String(u).includes("/activity/email/") ? Response.json({ data: [mail("lead_a", "Thank you for contacting us. We will be in touch shortly."), mail("lead_b", "Call me tomorrow")] }) : base(u), m = (await N.facts(env, { now, f })).answers.missed;
  assert.match(m.say, /1 email reply came in/); assert.equal(m.items[0].url, "https://app.close.com/lead/lead_b/");
});
