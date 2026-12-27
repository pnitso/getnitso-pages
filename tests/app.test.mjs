// Peter's own app: coins, sales from Stripe, phone alerts.
import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite"; import { createECDH, createHmac, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
const F = new URL("../functions/", import.meta.url).href;
const B = await import(F + "_lib/board.js"), P = await import(F + "_lib/push.js"), H = await import(F + "api/stripe-hook.js"), X = await import(F + "_lib/texting.js");
function d1() { const db = new DatabaseSync(":memory:"); const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); }, raw: db }; }
const mk = (d, n, note = "voicemail") => Array.from({ length: n }, () => ({ direction: "outbound", lead_id: "l", note, date_created: d + "T20:00:00Z" })), WED = Date.parse("2026-12-23T21:00:00Z");
test("coins: today counts only once he hits the goal, weekends don't break a streak, misdials don't count", () => {
  const g = B.game([...mk("2026-12-23", 4), ...mk("2026-12-23", 3, "dialed by mistake"), ...mk("2026-12-22", 11), ...mk("2026-12-21", 10), ...mk("2026-12-18", 12)], WED);
  assert.deepEqual([g.n, g.streak, g.best], [4, 3, 12]);
  assert.equal(B.game([...mk("2026-12-23", 10), ...mk("2026-12-21", 10)], WED).streak, 1);
});
test("what a call was, going by Robert's note", () => {
  const o = note => B.outcome({ direction: "outbound", note })[0];
  assert.deepEqual(["voicemail", "vociemail", "Contacted Co-owner", "Owner not present\nTalked to someone", "Spoke to someone No owner", "Rep hungs up", ""].map(o), ["vm", "vm", "owner", "person", "person", "hung", "none"]);
});
const ev = (type, object, livemode = true) => ({ type, livemode, data: { object } });
test("Stripe: a free trial, a payment, and the things that aren't sales", () => {
  assert.equal(H.read(ev("checkout.session.completed", { id: "cs_1", amount_total: 0, payment_link: "plink_1UpIEDJjudMz6Unq7MJHgOtJ", customer_details: { name: "Joe" } })).plan, "Missed calls, $149 a month");
  assert.equal(H.read(ev("invoice.paid", { id: "in_0", amount_paid: 0 })), null); assert.equal(H.read(ev("invoice.paid", { id: "in_1", amount_paid: 9900 }, false)), null); assert.equal(H.read(ev("customer.created", {})), null);
});
test("Stripe hook: wrong key refused, one payment rings once, and the alert can really be read by the phone", async () => {
  const db = d1(), env = { REVIEWS_DB: db }; await X.ensureTables(db); await P.ensurePush(db);
  db.raw.prepare("INSERT INTO textback_settings (k,v) VALUES ('stripe_hook_key','kk')").run();
  const c = createECDH("prime256v1"); c.generateKeys(); const auth = randomBytes(16);
  db.raw.prepare("INSERT INTO push_subs VALUES ('https://web.push.apple.com/a',?,?,1)").run(P.b64u(c.getPublicKey()), P.b64u(auth));
  const got = [], real = globalThis.fetch; globalThis.fetch = async (u, o) => { got.push(o); return new Response("", { status: 201 }); };
  const hit = (k, b) => H.onRequestPost({ env, request: new Request("http://x/?k=" + k, { method: "POST", body: JSON.stringify(b) }) });
  try {
    assert.equal((await hit("no", {})).status, 403);
    await hit("kk", ev("checkout.session.completed", { id: "cs_2", invoice: "in_1", amount_total: 19900, customer_details: { name: "Joe" } })); await hit("kk", ev("invoice.paid", { id: "in_1", amount_paid: 19900, customer_name: "Joe" }));
  } finally { globalThis.fetch = real; }
  assert.equal(got.length, 1); assert.match(got[0].headers.Authorization, /^vapid t=.+, k=.+/);
  const m = Buffer.from(got[0].body), salt = m.subarray(0, 16), pub = m.subarray(21, 86), ct = m.subarray(86), h = (s, k, i, n) => Buffer.from(hkdfSync("sha256", k, s, i, n));
  const ikm = h(auth, c.computeSecret(pub), Buffer.concat([Buffer.from("WebPush: info\0"), c.getPublicKey(), pub]), 32), d = createDecipheriv("aes-128-gcm", h(salt, ikm, "Content-Encoding: aes128gcm\0", 16), h(salt, ikm, "Content-Encoding: nonce\0", 12));
  d.setAuthTag(ct.subarray(-16)); const t = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]).subarray(0, -1).toString(); assert.match(t, /\$199 paid/); assert.match(t, /Joe/);
});
test("only real push services are accepted", () => { const keys = { p256dh: P.b64u(new Uint8Array(65)), auth: P.b64u(new Uint8Array(16)) }; assert.ok(P.okSub({ endpoint: "https://web.push.apple.com/x", keys })); assert.ok(!P.okSub({ endpoint: "https://evil.com/x", keys })); });
test("opens: the latest one counts, and only on the voicemail email we sent", () => {
  const o = B.opened([{ direction: "outgoing", lead_id: "a", subject: "We called you at 9:24", opens: [{ opened_at: "2026-12-23T15:00:00Z" }, { opened_at: "2026-12-23T16:00:00Z" }] }, { direction: "outgoing", lead_id: "b", subject: "Your Google review replies", opens: [{ opened_at: "2026-12-23T15:00:00Z" }] }, { direction: "outgoing", lead_id: "c", subject: "We called you at 9:26", opens: [] }]);
  assert.deepEqual(o, { a: { at: Date.parse("2026-12-23T16:00:00Z"), n: 2 } });
});
test("clicks: the email carries the shop's own code, one look counts once, scanners and made-up codes don't", async () => {
  const V = await import(F + "_lib/vmail.js"), SN = await import(F + "api/seen.js"), db = d1(), env = { REVIEWS_DB: db }, code = V.newCode();
  assert.match(code, /^[a-z2-9]{6}$/);
  const l = V.letter({ user_id: "r", date_created: "2026-12-23T15:28:21Z", note: "voicemail" }, { name: "Bell Electric", description: "CENTRAL · Electrician" }, null, code);
  assert.match(V.letter({ user_id: "r", date_created: "2026-12-23T15:28:21Z", note: "voicemail" }, { name: "Bell Electric", description: "1 EASTERN · Electrician" }, null, code).subject, /at 10:28$/);
  assert.ok(l.text.includes(`https://getnitso.com/?go=${code}\n`));
  await V.runVm(env); db.raw.prepare("INSERT INTO vm_emails (lead_id, shop, at, code) VALUES ('a','Bell Electric',1,?)").run(code);
  await P.ensurePush(db); const c = createECDH("prime256v1"); c.generateKeys(); db.raw.prepare("INSERT INTO push_subs VALUES ('https://web.push.apple.com/a',?,?,1)").run(P.b64u(c.getPublicKey()), P.b64u(randomBytes(16)));
  let buzz = 0; const real = globalThis.fetch; globalThis.fetch = async () => { buzz++; return new Response("", { status: 201 }); };
  const hit = (s, p, ua = "iPhone") => SN.onRequestPost({ env, request: new Request("http://x", { method: "POST", headers: { "user-agent": ua }, body: JSON.stringify({ s, p }) }) }), n = () => db.raw.prepare("SELECT clicks, clicked_page p FROM vm_emails").get();
  await hit(code, "answer", "HeadlessChrome"); await hit("zzzzzz", "answer"); await hit(code, "admin"); assert.equal(n().clicks, null);
  await hit(code, "answer"); await hit(code, "answer"); assert.equal(n().clicks, 1); await hit(code, "dashboard"); assert.deepEqual([n().clicks, n().p], [2, "the sample dashboard"]); assert.equal(buzz, 1);
  db.raw.prepare("UPDATE vm_emails SET clicked_at=?").run(Date.now() - 13 * 3600000); await hit(code, "answer"); assert.equal(buzz, 2); globalThis.fetch = real;
});
test("cold emails: versions of an email add up, days are right, and a held campaign shows as held", async () => {
  const C = await import(F + "_lib/cold.js"), steps = [{ delay: 4, delay_unit: "days", variants: [{ body: "hi" }] }, { delay: 5, delay_unit: "days", variants: [{ body: "x" }] }, { delay: 7, delay_unit: "days", variants: [{ body: "{{pageUrl}}" }] }];
  const f = C.funnel(steps, [{ step: null, sent: 9 }, { step: "0", variant: "0", sent: 10, unique_replies: 2, unique_replies_automatic: 1 }, { step: "0", variant: "1", sent: 12, unique_replies: 1 }, { step: "2", sent: 3 }]);
  assert.deepEqual(f.map(x => [x.day, x.sent, x.replied, x.link]), [[1, 22, 2, false], [5, 0, 0, false], [10, 3, 0, true]]);
  const db = d1(), env = { REVIEWS_DB: db }; await X.ensureTables(db); db.raw.exec("CREATE TABLE inbox_replies (business TEXT, lead TEXT, lead_id TEXT, said TEXT, kind TEXT, status TEXT, page TEXT, at INTEGER)");
  let counted = 0; const api = async (e, p) => p.startsWith("/campaigns?") ? { items: [{ id: "c1", name: "Nitso Reviews \u2013 HOLD until Jan 7", status: 0, campaign_schedule: { start_date: "2027-01-07" }, sequences: [{ steps }] }, { id: "t", name: "TEST x", status: 3 }, { id: "d", name: "DO NOT SEND", status: 0 }] } : p === "/leads/list" ? (counted++, { items: Array(42).fill({}) }) : [];
  const o = await C.cold(env, { api, now: WED }); await C.cold(env, { api, now: WED });
  assert.deepEqual([o.camps.length, o.camps[0].name, o.camps[0].state, o.camps[0].start, o.camps[0].shops, o.camps[0].sent, counted], [1, "Nitso Reviews", "hold", "January 7", 42, 0, 1]);
});
test("a shop looking at its own page counts once per visit; made-up pages don't", async () => {
  const SN = await import(F + "api/seen.js"), db = d1(), env = { REVIEWS_DB: db, ASSETS: { fetch: async u => String(u).includes("bell-1") ? new Response('{"name":"Bell Electric"}') : new Response("", { status: 404 }) } };
  const hit = b => SN.onRequestPost({ env, request: new Request("http://x", { method: "POST", headers: { "user-agent": "iPhone" }, body: JSON.stringify({ b }) }) });
  await hit("bell-1"); await hit("bell-1"); await hit("nope-1"); assert.deepEqual(db.raw.prepare("SELECT shop, n FROM page_looks").all().map(r => ({ ...r })), [{ shop: "Bell Electric", n: 1 }]);
});
test("Robert's app: best news per shop, only shops he called, and never what a shop wrote to Peter", async () => {
  const R = await import(F + "_lib/crew.js"), t = h => new Date(WED - h * 3600000).toISOString(), out = R.works(
    [{ lead_id: "a", opened_at: WED - 3600000, opens: 5 }, { lead_id: "b", opened_at: WED - 7200000, opens: 1, clicked_at: WED - 3600000 }],
    [{ direction: "incoming", lead_id: "a", user_id: "peter", date_created: t(1), subject: "Don't lie to me" }, { direction: "incoming", lead_id: "z", user_id: "peter", date_created: t(1) }, { direction: "outgoing", user_id: B.ROBERT, lead_id: "c", opens: [{ opened_at: t(2) }] }], new Set(["a", "b", "c"]), WED);
  assert.deepEqual(out.map(o => [o.id, o.hot || null]), [["a", "Peter's on it"], ["b", "Call them again"], ["c", null]]); assert.ok(!JSON.stringify(out).includes("lie"));
  assert.deepEqual(R.tally([...mk("2026-12-23", 3), ...mk("2026-12-23", 1, "Contacted Co-owner")]), { calls: 4, people: 1, owners: 1 });
});
test("voicemail email: website shops get their own preview site, everyone else a free scan and the Master Plan", async () => {
  const V = await import(F + "_lib/vmail.js"), { ensureTables } = await import(F + "_lib/texting.js"), db = d1(), env = { REVIEWS_DB: db, CLOSE_API_KEY: "x" }; await ensureTables(db); await V.runVm(env);
  const now = Date.parse("2026-12-23T18:30:00Z"), L = (id, line, description, status_label = "Potential", name = "Shop " + id) => ({ id, name, description, status_label, custom: { "Business line": line }, contacts: [{ id: "c" + id, name, emails: [{ email: id + "@x.com" }] }] });
  const leads = { w: L("w", "Websites", "Electrician, Tacoma WA. No website. Site: https://getnitso.com/vets-electric-co/site/ | 158 reviews"), warm: L("warm", ["Websites"], "Plumber, Seattle WA. Site: https://getnitso.com/a-b/site/", "Opened Site (Warm)"), old: L("old", "Websites", "Plumber, Seattle WA. Preview site: https://designedsite.dev/old"), r: L("r", "Reviews", "1 EASTERN · Plumber. Page with their replies: https://getnitso.com/replies/?b=r-1"), no: L("no", "Websites", "Site: https://getnitso.com/n/site/", "Not Interested") };
  const real = globalThis.fetch; globalThis.fetch = async u => { const p = new URL(u).pathname, q = new URL(u).searchParams, id = p.split("/lead/")[1]?.replace("/", "");
    return Response.json(p.includes("/activity/call") ? { data: q.get("user_id").startsWith("user_04") ? Object.keys(leads).map(k => ({ id: "x" + k, user_id: q.get("user_id"), lead_id: k, contact_id: "c" + k, note: "voicemail", direction: "outbound", duration: 5, date_created: "2026-12-23T18:05:00Z" })) : [] } : p.includes("/activity/email") ? { data: [] } : leads[id]); };
  let d; try { d = await V.due(env, { now }); } finally { globalThis.fetch = real; }
  const by = Object.fromEntries(d.go.map(g => [g.lead.id, g])); assert.deepEqual(Object.keys(by).sort(), ["r", "w", "warm"]);
  assert.match(by.w.text, /getnitso\.com\/vets-electric-co\/site\/\n/); assert.match(by.w.text, /\$199/); assert.doesNotMatch(by.w.text, /\$149|\/answer\/|go=|null|undefined/); assert.match(by.w.text, /^Hi,/); assert.equal(by.w.subject, "We called you at 10:05");
  assert.match(by.r.text, /sending a Greek guy with a big white beard instead[\s\S]*more jobs: https:\/\/getnitso\.com\/\?go=/); assert.doesNotMatch(by.r.text, /\$|undefined|null/); assert.equal(by.r.text.match(/https:/g).length, 1); assert.doesNotMatch(by.r.text, /\$199/); assert.ok(d.skip.some(x => x[1] === "no preview site on the lead"));
});
const W = await import(F + "_lib/world.js"), WP = await import(F + "_lib/worldpage.js");
test("HQ map in 3D: the page loads the packed map, and the packed map is there with its robot", async () => {
  const { world3dPage } = await import(F + "_lib/world3dpage.js"), { readFileSync, statSync } = await import("node:fs"), page = world3dPage(), root = new URL("../", import.meta.url);
  assert.ok(/<script type="module" src="\/hq3d\/hq\.js\?v=\d+">/.test(page) && page.includes('id="cv"') && page.includes("?m=1") && !/trade shop|@TAGS@/i.test(page));
  assert.ok(statSync(new URL("hq3d/hq.js", root)).size > 300000 && readFileSync(new URL("hq3d/robot.glb", root)).subarray(0, 4).toString() === "glTF");
  const src = readFileSync(new URL("tools/hq3d/main.js", root), "utf8"); assert.ok(src.includes('"?map=flat"') && !/trade shop/i.test(src));   // if 3D can't start, he lands on the drawn map
});
test("HQ map: only real numbers move a helper, and an empty day leaves everyone still", () => {
  const quiet = W.scene({ label: "Friday, Dec 25", robert: { calls: 0 }, sent: { day: 0, opened: 0, total: 11 }, nico: { calls: [], texts: [] }, calls: [], scans: { usd: 0 } });
  assert.deepEqual(quiet.stations.map(s => [s.k, s.busy]), [["scan", false], ["nico", false], ["robert", false], ["inbox", false], ["mail", false], ["wins", false]]); assert.equal(quiet.feed.length, 0);
  const busy = W.scene({ back: 2, robert: { calls: 23, people: 14, owners: 3, vm: 6 }, sent: { day: 4, opened: 1, total: 11 }, nico: { calls: [{ at: 5, time: "9:10 AM", from: "(206) 555-0100", about: "Asked about price" }], texts: [{ out: true }, { out: false }] },
    calls: [{ at: 9, time: "9:30 AM", who: "Robert", shop: "Bell Electric", kind: "vm", label: "Voicemail" }, { at: 3, time: "8:00 AM", who: "You", shop: "Ace Plumbing", kind: "owner", label: "Talked to the owner" }], replies: [{ at: 7, time: "9:20 AM", shop: "Ace Plumbing", said: "Send it over" }], scans: { usd: 0.33, list: [{ at: 10, time: "9:40 AM", shop: "Fern Electric" }] }, clients: [{}, {}], signups: [{ at: 8, time: "9:25 AM", shop: "Bell Electric", who: "Sam" }] });   // a filled-in setup form is not a sale
  const by = Object.fromEntries(busy.stations.map(s => [s.k, s]));
  assert.deepEqual([by.robert.show, by.robert.sub, by.mail.show, by.nico.sub, by.scan.show, by.wins.show, by.wins.sub, busy.today], ["23", "14 people reached, 3 owners, 6 voicemails", "4", "1 text sent", "1", "0", "1 setup form filled in, 2 clients", false]); assert.deepEqual([by.scan.unit, by.scan.sub, by.scan.items[0]], ["free scan run", "$0.33 spent on scans that day. A new scan costs 1 to 10 cents.", { t: "9:40 AM", a: "Fern Electric", b: "Ran the free scan" }]);   // a scan somebody ran brings a visitor; money spent alone moves nobody
  assert.deepEqual(busy.feed.map(f => f.k), ["scan", "robert", "win", "inbox", "nico", "peter"]);
  // Shops on the map: the one that wrote back comes first, and every event points at its shop (or at none).
  assert.deepEqual(busy.shops.map(s => [s.name, s.call, s.replied, s.sum]), [["Ace Plumbing", "owner", true, "Talked to the owner. Wrote back."], ["Fern Electric", "", false, "Ran the free scan."], ["Bell Electric", "vm", false, "Voicemail."]]);
  assert.deepEqual(busy.events.map(e => [e.kind, e.h]), [["call", 0], ["nico", -1], ["reply", 0], ["win", -1], ["call", 2], ["scan", 1]]); assert.equal(quiet.events.length + quiet.shops.length, 0);
  const mail = W.scene({ emails: [{ at: 2, time: "9:40 AM", shop: "Bell", url: "u", ok: true, opened: "9:50 AM", opened_at: 3, clicked: "9:55 AM", clicked_at: 4 }], calls: Array.from({ length: 14 }, (_, i) => ({ at: 1, time: "9:00 AM", who: "Robert", shop: "S" + i, kind: "vm", label: "Voicemail" })) });
  assert.deepEqual([mail.shops.length, mail.more, mail.shops[0].name, mail.shops[0].sum], [12, 3, "Bell", "Emailed. Opened the email. Clicked the link."]); assert.equal(busy.peter.n, 1);
  const page = WP.worldPage(); assert.ok(page.includes("function scene") && !page.includes("@SCENE@") && !/trade shop/i.test(page));
  // The page carries its own copy of scene() as text. It has to match world.js and run by itself, with nothing from outside (Cloudflare's packer adds helpers to live functions).
  assert.equal(WP.SCENE, W.scene.toString()); assert.ok(!/__name|import |require\(/.test(WP.SCENE));
  assert.equal(new Function("return " + WP.SCENE)()({ robert: { calls: 2 } }).stations[2].show, "2");
});
test("Me tab: a run is saved once, can be undone, made-up days and wrong links are refused", async () => {
  const HQ = await import(F + "hq/[token].js"), db = d1(), env = { REVIEWS_DB: db }, tok = "a".repeat(48); await X.ensureTables(db); db.raw.prepare("INSERT INTO textback_settings (k,v) VALUES ('board_token',?)").run(tok);
  const post = (b, token = tok) => HQ.onRequestPost({ env, params: { token }, request: new Request("http://x/", { method: "POST", body: JSON.stringify(b) }) }), get = (q, token = tok) => HQ.onRequestGet({ env, params: { token }, request: new Request("http://x/?" + q) });
  await post({ run: "2026-12-24", on: true }); assert.deepEqual(await (await post({ run: "2026-12-24", on: true })).json(), { days: ["2026-12-24"] });
  assert.equal((await post({ run: "2026-02-31", on: true })).status, 400); assert.equal((await post({ run: "2099-01-01", on: true })).status, 400); assert.equal((await post({ run: "2026-12-23", on: true }, "b".repeat(48))).status, 404); assert.equal((await get("runs=1", "b".repeat(48))).status, 404);
  assert.deepEqual(await (await get("runs=1")).json(), { days: ["2026-12-24"] }); assert.match(await (await get("me=1")).text(), /I ran today/);
  assert.deepEqual(await (await post({ run: "2026-12-24", on: false })).json(), { days: [] });
});
test("cold email scan link: opening it buzzes Peter once with the shop's name and number; made-up codes and scanners don't", async () => {
  const SN = await import(F + "api/seen.js"), S = await import(F + "_lib/scan.js"), db = d1(), env = { REVIEWS_DB: db }; await X.ensureTables(db); await S.ensure(db); await P.ensurePush(db);
  await S.put(db, "go:kwznqp", { name: "Bell Electric", q: "Bell Electric Austin", phones: ["5125550199"] }, 9e9);
  const c = createECDH("prime256v1"); c.generateKeys(); db.raw.prepare("INSERT INTO push_subs VALUES ('https://web.push.apple.com/a',?,?,1)").run(P.b64u(c.getPublicKey()), P.b64u(randomBytes(16)));
  let buzz = 0; const real = globalThis.fetch; globalThis.fetch = async () => { buzz++; return new Response("", { status: 201 }); };
  const hit = (s, p = "scan", ua = "iPhone") => SN.onRequestPost({ env, request: new Request("http://x", { method: "POST", headers: { "user-agent": ua }, body: JSON.stringify({ s, p }) }) });
  try {
    await hit("kwznqp", "scan", "HeadlessChrome"); await hit("zzzzzz"); await hit("kwznqp", "answer"); assert.equal(buzz, 0);
    await hit("kwznqp"); await hit("kwznqp"); assert.equal(buzz, 1); assert.deepEqual({ ...db.raw.prepare("SELECT shop, n FROM scan_looks").get() }, { shop: "Bell Electric", n: 1 });
    db.raw.prepare("UPDATE scan_looks SET at=?").run(Date.now() - 2 * 3600000); await hit("kwznqp"); assert.equal(buzz, 1);
    db.raw.prepare("UPDATE scan_looks SET at=?").run(Date.now() - 13 * 3600000); await hit("kwznqp"); assert.equal(buzz, 2);
  } finally { globalThis.fetch = real; }
});
