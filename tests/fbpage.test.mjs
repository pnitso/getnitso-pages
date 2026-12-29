import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/_lib/", import.meta.url).href, X = await import(F + "fbpage.js"), T = await import(F + "texting.js");
const d1 = () => { const raw = new DatabaseSync(":memory:"), db = { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => ({ meta: { changes: Number(raw.prepare(q).run(...a).changes) } }), first: async () => raw.prepare(q).get(...a) ?? null, all: async () => ({ results: raw.prepare(q).all(...a) }) }; return st; }, batch: async l => { for (const s of l) await s.run(); } }; return db; };
const NOW = Date.now(), call = (lead_id, note, ago = 10) => ({ id: "c" + lead_id, lead_id, note, duration: 12, direction: "outbound", date_created: new Date(NOW - ago * 60000).toISOString() });
const lead = (id, o = {}) => ({ id, name: "Red Beard Electrical Services", url: "https://rb.test/", status_label: "Potential", description: "1 EASTERN · Electrician in Dillsburg, PA · 5★", contacts: [{ name: "Josh Faulkner", phones: [{ phone: "+17172752112" }] }], custom: {}, ...o });
async function world({ calls, leads, html = "", serp = [], mode = "live", slackDown = false }) {
  const db = d1(), posts = [], searches = []; await T.ensureTables(db); for (const [k, v] of [["fb_mode", mode], ["slack_token", "x"]]) db.raw.prepare("INSERT INTO textback_settings VALUES (?,?)").run(k, v);
  const w = { slackDown }; const real = globalThis.fetch;
  const f = async (u, o) => { u = String(u);
    if (u.includes("slack.com")) { const b = JSON.parse(o.body); if (u.endsWith("conversations.create")) return Response.json({ ok: true, channel: { id: "C1" } }); if (u.endsWith("postMessage")) { if (w.slackDown) return Response.json({ ok: false, error: "down" }); posts.push(b.text); } return Response.json({ ok: true, ts: "1" }); }
    if (u.includes("dataforseo")) { searches.push(JSON.parse(o.body)[0].keyword); return Response.json({ cost: .002, tasks: [{ status_code: 20000, result: [{ items: serp }] }] }); }
    if (u.includes("/activity/call/")) return Response.json({ data: calls, has_more: false });
    const m = /\/lead\/([^/]+)\//.exec(u); if (m) return Response.json(leads[m[1]]); return new Response(html); };
  const run = async () => { globalThis.fetch = f; try { return await X.runFb({ REVIEWS_DB: db, CLOSE_API_KEY: "k", DATAFORSEO_LOGIN: "a", DATAFORSEO_PASSWORD: "b" }, { now: NOW }); } finally { globalThis.fetch = real; } };
  return { db, posts, searches, run, w };
}
test("only a real business page counts", () => {
  for (const [a, b] of [["https://m.facebook.com/RedBeard/?ref=x", "https://www.facebook.com/RedBeard"], ["https://www.facebook.com/RedBeard/posts/123", "https://www.facebook.com/RedBeard"], ["https://facebook.com/profile.php?id=100063", "https://www.facebook.com/profile.php?id=100063"], ["https://www.facebook.com/p/Joe-Plumbing-1000/", "https://www.facebook.com/p/Joe-Plumbing-1000"],
    ["https://www.facebook.com/sharer/sharer.php?u=x", null], ["https://www.facebook.com/tr?id=1", null], ["https://www.facebook.com/groups/55", null], ["https://notfacebook.com/x", null], ["https://www.facebook.com/", null]]) assert.equal(X.pageUrl(a), b, a);
  assert.equal(X.fromSite(`<a href="https://www.facebook.com/sharer/sharer.php?u=1"></a><script>{"u":"https:\\/\\/www.facebook.com\\/JoePlumb"}</script>`), "https://www.facebook.com/JoePlumb");
});
test("Google's answer needs the whole name and the right place", () => {
  const s = { name: "Red Beard Electrical Services", city: "Dillsburg", state: "PA", phones: ["7172752112"] }, i = (title, description, url = "https://www.facebook.com/rbes") => ({ type: "organic", title, description, url });
  assert.ok(X.fromGoogle([i("Red Beard Electrical Services | Dillsburg PA", "")], s)); assert.ok(X.fromGoogle([i("Red Beard Electrical", "Call (717) 275-2112")], s));
  assert.equal(X.fromGoogle([i("Red Beard Electrical", "Austin, Texas")], s), null); assert.equal(X.fromGoogle([i("Blue Beard Electrical", "Dillsburg")], s), null); assert.equal(X.fromGoogle([i("Red Beard Electrical Dillsburg", "", "https://yelp.com/x")], s), null);
});
test("a name comes off the greeting only when somebody says it", () => {
  assert.equal(X.greeter("Yeah, this is Rich from Holderbaum's."), "Rich"); assert.equal(X.greeter("You reach Chris with Remedy Drain Cleaning."), "Chris"); assert.equal(X.greeter("Hello, this is Josh Faulkner with Red Beard."), "Josh");
  assert.equal(X.greeter("Thank you for calling JW Didado Electric."), ""); assert.equal(X.greeter("You have reached the office of Bob"), "");
});
test("a voicemail shop gets one card and one message to paste, once", async () => {
  const w = await world({ calls: [call("L1", "voicemail")], leads: { L1: lead("L1") }, html: '<a href="https://facebook.com/redbeard">f</a>' });
  assert.deepEqual(await w.run(), { posted: 1, none: 0 }); assert.equal(w.posts.length, 4); assert.match(w.posts[1], /Red Beard[\s\S]*Josh Faulkner[\s\S]*facebook\.com\/redbeard$/); assert.match(w.posts[2], /^Hi Josh, [\s\S]*Not a job request/); assert.doesNotMatch(w.posts[2], /https?:/); assert.match(w.posts[3], /write back[\s\S]*getnitso\.com\/\?go=[a-z2-9]{6}/);
  assert.equal(w.searches.length, 0); assert.ok(w.db.raw.prepare("SELECT 1 FROM scan_cache WHERE k LIKE 'go:%'").get()); await w.run(); assert.equal(w.posts.length, 4);
});
test("people he talked to, shops that said no, and brand new calls are left out", async () => {
  const w = await world({ calls: [call("A", "Owner answered"), call("B", "voicemail"), call("C", "voicemail", 1)], leads: { B: lead("B", { status_label: "Not Interested" }) } }); await w.run(); assert.equal(w.posts.length, 0);
  const off = await world({ calls: [call("L1", "voicemail")], leads: { L1: lead("L1") }, mode: "off" }); assert.equal((await off.run()).mode, "off"); assert.equal(off.posts.length, 0);
});
test("no link on the site: Google is asked, and he's told to check it", async () => {
  const w = await world({ calls: [call("L1", "vm")], leads: { L1: lead("L1", { contacts: [{ name: "Owner" }] }) }, serp: [{ type: "organic", title: "Red Beard Electrical Services", description: "Dillsburg, PA", url: "https://www.facebook.com/rbes" }] });
  await w.run(); assert.equal(w.searches.length, 1); assert.match(w.posts[1], /name not found[\s\S]*Check it's the right shop/); assert.match(w.posts[2], /^Hi, /);
  const none = await world({ calls: [call("L1", "vm")], leads: { L1: lead("L1") } }); assert.equal((await none.run()).none, 1); assert.equal(none.posts.length, 0); await none.run(); assert.equal(none.searches.length, 1);
});
test("Slack down: it goes out next time", async () => {
  const w = await world({ calls: [call("L1", "voicemail")], leads: { L1: lead("L1") }, html: '<a href="https://facebook.com/redbeard">f</a>', slackDown: true }); await w.run(); assert.equal(w.posts.length, 0); w.w.slackDown = false; await w.run(); assert.match(w.posts.at(-2), /^Hi Josh/);
});
test("real Google answers from Dec 29", () => {
  const i = (title, url, description) => ({ type: "organic", title, url: "https://www.facebook.com/" + url, description });
  const action = { name: "Action Sewer And Drain Cleaning", city: "Toledo", state: "OH", phones: ["4194720318"] };
  assert.match(X.fromGoogle([i("Action Sewer Cleaning & Plumbing, LLC | Toledo OH", "p/Action-Sewer-Cleaning-Plumbing-LLC-100079150712842/", "2730 West Sylvania"), i("Action Sewer Cleaning LLC | Toledo OH", "p/Action-Sewer-Cleaning-LLC-61556552865194/", "Call 419-472-0318.")], action), /61556552865194$/);
  const ss = [i("Scott Ware", "scott.ware.311/", "Scott Ware ; Lives in Chepachet, Rhode Island ; Owner/Electrician at S&S Electric ; Went to"), i("S&S Electric | Chepachet RI", "sandselectricri/", "insured in RI")], s = { name: "S & S Electric", city: "Chepachet", state: "RI" };
  assert.equal(X.fromGoogle(ss, s), "https://www.facebook.com/sandselectricri"); assert.equal(X.ownerIn(ss, s.name), "Scott Ware"); assert.equal(X.ownerIn(ss, "Red Beard Electric"), "");
  assert.equal(X.fromGoogle([i("T&J Companies (@tandjcompanies)", "tandjcompanies/", "")], { name: "T&J Companies", city: "Clifton Park", state: "NY", host: "tandjcompanies.com" }), "https://www.facebook.com/tandjcompanies");
  assert.equal(X.fromGoogle([i("Gottier Fuel Co | Vernon CT", "p/Gottier-Fuel-Co-100054590074235/", "Vernon, CT"), i("Drain Cleaning", "fb-answers/toledo/", "Action Sewer 419-472-0318")], { name: "Gottier Electric", city: "Ellington", state: "CT" }), null);
});
test("I sent it, They replied and Undo, each once, noted in Close and counted by wording", async () => {
  const w = await world({ calls: [call("L1", "voicemail")], leads: { L1: lead("L1") }, html: '<a href="https://facebook.com/redbeard">f</a>' }); await w.run();
  const row = () => w.db.raw.prepare("SELECT * FROM fb_posts").get(), notes = [], ups = [], real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u, o) => { u = String(u); if (u.includes("slack.com")) { ups.push(JSON.parse(o.body)); return Response.json({ ok: true }); } if (o.method === "DELETE") { notes.pop(); return Response.json({}); } notes.push(JSON.parse(o.body).note); return Response.json({ id: "acti_" + ++n }); };
  const tap = action_id => X.tapFb({ REVIEWS_DB: w.db, CLOSE_API_KEY: "k" }, "x", { action_id, value: "L1" });
  try {
    assert.equal(row().v, "D"); await tap("fbreplied"); assert.equal(row().replied_at, null); await tap("fbsent"); await tap("fbsent"); assert.equal(notes.length, 1); assert.match(notes[0], /Facebook \(wording D\)/);
    assert.match(JSON.stringify(ups.at(-1).blocks), /1 sent, 0 replied.*They replied/); await tap("fbreplied"); assert.equal(notes.length, 2); assert.match(JSON.stringify(ups.at(-1).blocks), /1 sent, 1 replied/);
    await tap("fbundo"); assert.equal(row().replied_at, null); assert.ok(row().sent_at); await tap("fbundo"); assert.equal(row().sent_at, null); assert.equal(notes.length, 0); assert.match(JSON.stringify(ups.at(-1).blocks), /I sent it/);
  } finally { globalThis.fetch = real; }
});
test("Google's redirect links are followed to the real page", async () => {
  const real = globalThis.fetch; let n = 0; globalThis.fetch = async u => { n++; if (!String(u).includes("www.")) return new Response("", { status: 301, headers: { location: String(u).replace("//google", "//www.google") } }); return new Response("", { status: 302, headers: { location: "https://www.facebook.com/p/Red-Beard-Electrical-Services-61587483887539/" } }); };
  try { const it = [{ type: "organic", title: "Dillsburg Building Supply", description: "", url: "https://google.com/goto?url=a" }, { type: "organic", title: "Red Beard Electrical Services | Dillsburg PA", description: "", url: "https://google.com/goto?url=b" }], f = await X.realUrls(it, "Red Beard Electrical Services");
    assert.equal(n, 1); assert.match(X.fromGoogle(f, { name: "Red Beard Electrical Services", city: "Dillsburg", state: "PA" }), /61587483887539$/); } finally { globalThis.fetch = real; }
});
test("no first message ever carries a link", () => {
  for (const site of [true, false]) for (const n of [0, 1, 2, 3]) assert.doesNotMatch(X.words3({ shop: "Joe's", name: "Joe", site, when: "Tuesday", n }), /https?:|getnitso/);
});
test("a contact named after the shop is not a person", async () => {
  const w = await world({ calls: [call("L1", "voicemail")], leads: { L1: lead("L1", { contacts: [{ name: "Red Beard Electrical Services LLC" }] }) }, html: '<a href="https://facebook.com/redbeard">f</a>' }); await w.run();
  assert.match(w.posts[1], /name not found/); assert.match(w.posts[2], /^Hi, /);
});
test("G is Peter's own opener, with the demo line", () => {
  assert.match(X.words3({ shop: "Joe's", name: "Joe Smith", when: "Tuesday", n: 3 }), /^Hey Joe, skipping the part where I pretend to love your page\.[\s\S]*\(425\) 546-1317/); assert.match(X.words3({ shop: "Joe's", name: "", when: "Tuesday", n: 7 }), /^Hey, skipping/);
});
