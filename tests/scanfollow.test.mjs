import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/_lib/", import.meta.url).href, X = await import(F + "scanfollow.js"), T = await import(F + "texting.js"), D = await import(F + "desktext.js");
const d1 = () => { const raw = new DatabaseSync(":memory:"), db = { raw, prepare: q => { let a = []; const st = { bind: (...x) => (a = x, st), run: async () => ({ meta: { changes: Number(raw.prepare(q).run(...a).changes) } }), first: async () => raw.prepare(q).get(...a) || null, all: async () => ({ results: raw.prepare(q).all(...a) }) }; return st; }, batch: async l => { for (const s of l) await s.run(); } }; return db; };
const v = { cid: "9", name: "Joe\u2019s Plumbing", R: { st: "x", n: 20, no: 19 }, W: { st: "x", kind: "ok", sec: 6.6, finds: [] }, P: { st: "w", tips: [["a", "b"]], finds: [{ s: "w", t: "One category", p: "Google lets you add nine more." }] } };
const H = 3600000, NOW = Date.now() - (Date.now() % (24 * H)) + 20 * H, cell = "+14255550123", INT = "stat_aj0DaUkf3HTHDqRjYCGqI4CLAvKcOmxWYEihUGDCCEG";   // 20:00 UTC is midday in every zone we use
const make = async ({ status = INT, sms = [], calls = [], down = false, addr = "1 Main St, Tacoma, WA 98402", scan = v, send } = {}) => {
  const db = d1(); await T.ensureTables(db); await D.ensureDesk(db); const c = { status, sms, calls, down }, sent = [], env = { REVIEWS_DB: db, CLOSE_API_KEY: "k" };
  const f = async u => c.down ? new Response("", { status: 500 }) : Response.json(/\/lead\//.test(u) ? { status_id: c.status } : { data: /\/sms\//.test(u) ? c.sms : c.calls });
  await X.plan(db, { cell, v: scan, address: addr, url: "https://getnitso.com/?s=1", who: { lead_id: "L", contact_id: "C" }, now: NOW });
  return { db, c, sent, row: () => db.raw.prepare("SELECT * FROM scan_follow").get(), plan: (o = {}) => X.plan(db, { cell, v: scan, address: addr, url: "u", who: { lead_id: "L2" }, now: NOW, ...o }), run: now => X.runFollow(env, { now, f, sms: send || (async (_, m) => { sent.push(m.text); return { ok: true }; }) }) };
};
const pacific = ms => +new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(ms);

test("the words are the ones Peter approved, from their own scan", () => {
  assert.deepEqual(X.followWords(v, "LINK"), ["Hi, it's Peter from Nitso AI. 19 of your last 20 reviews at Joe's Plumbing have no reply. We already wrote some for you. Copy them free: LINK Reply STOP to opt out.",
    "Peter again. Your site took 6.6 seconds to show up on a phone, and people don't wait. Want to see a faster one for Joe's Plumbing? The preview is free. Reply STOP to opt out."]);
  const ok = { st: "ok", finds: [] }, one = X.followWords({ ...v, R: ok, W: ok }, "LINK"); assert.equal(one.length, 1); assert.match(one[0], /^Hi, it's Peter.*Google profile for Joe's Plumbing\. One category\./);
  assert.deepEqual(X.followWords({ ...v, R: ok, W: { st: "u" }, P: ok }, "L"), []); assert.match(X.followWords({ ...v, R: { st: "x", n: 0, no: 0 }, W: { st: "x", kind: "none", finds: [] } }, "L")[0], /no website on it/);
});
test("next day, then day 4, then never again", async () => {
  const w = await make(), t1 = w.row().next_at; assert.ok(t1 - NOW >= 16 * H && t1 - NOW < 30 * H); assert.ok(pacific(t1) >= 9 && pacific(t1) < 20);
  await w.run(NOW + H); assert.equal(w.sent.length, 0); await w.run(t1); await w.run(t1 + 60000); assert.equal(w.sent.length, 1); const t2 = w.row().next_at; assert.ok(t2 - NOW >= 96 * H);
  await w.run(t2); await w.run(t2 + 90 * 24 * H); assert.equal(w.sent.length, 2); assert.equal(w.row().state, "done"); assert.equal(await w.plan(), false);
});
test("a reply, a call, a signup, or a changed lead ends it", async () => {
  for (const o of [{ sms: [{ direction: "inbound" }] }, { calls: [{ direction: "inbound", duration: 0 }] }, { calls: [{ direction: "outbound", duration: 45 }] }, { status: "stat_other" }]) { const w = await make(o); await w.run(w.row().next_at); assert.equal(w.sent.length, 0); assert.equal(w.row().state, "stopped"); assert.equal(await w.plan(), false); }
  let w = await make(); w.db.raw.prepare("INSERT INTO desk_texts (phone, dir, text, at) VALUES (?,'in','yes',?)").run(cell, NOW + H); await w.run(w.row().next_at); assert.equal(w.sent.length, 0);
  w = await make(); w.db.raw.prepare("INSERT INTO desk_people (phone, paused_until) VALUES (?,?)").run(cell, Date.now() + 1e12); await w.run(w.row().next_at); assert.equal(w.row().why, "paused");
  w = await make(); w.db.raw.exec("CREATE TABLE setups (phone TEXT)"); w.db.raw.prepare("INSERT INTO setups VALUES (?)").run(cell); await w.run(w.row().next_at); assert.equal(w.row().why, "signed up");
  w = await make({ calls: [{ direction: "outbound", duration: 0 }] }); await w.run(w.row().next_at); assert.equal(w.sent.length, 1);
});
test("when we can't check, or it's night there, we wait; the off switch works", async () => {
  let w = await make({ down: true }); const t = w.row().next_at; await w.run(t); assert.equal(w.sent.length, 0); assert.equal(w.row().state, "on"); assert.ok(w.row().next_at > t);
  w = await make(); let n = NOW + 24 * H; while (pacific(n) !== 3) n += H; await w.run(n); assert.equal(w.sent.length, 0); assert.equal(pacific(w.row().next_at), 9);
  w = await make(); w.db.raw.exec("INSERT INTO textback_settings VALUES ('scan_follow','off')"); await w.run(w.row().next_at); assert.equal(w.sent.length, 0);
  assert.deepEqual(X.zones("1 A St, Miami, FL 33101"), ["America/New_York", "America/Chicago"]); assert.deepEqual(X.zones("somewhere"), ["America/New_York", "America/Los_Angeles"]);
});
test("a refused send is tried 3 times; one we're unsure of is never sent twice", async () => {
  let n = 0, w = await make({ send: async () => { n++; return { ok: false, detail: "no" }; } }); for (let i = 0; i < 6; i++) if (w.row().next_at) await w.run(w.row().next_at); assert.equal(n, 3); assert.equal(w.row().state, "failed");
  n = 0; w = await make({ send: async () => { n++; throw new Error("timeout"); } }); await w.run(w.row().next_at); await w.run(NOW + 200 * H); assert.equal(n, 1);
});
