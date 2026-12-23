import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href; const L = await import(F + "_lib/leadload.js"), ROWS = (await import(F + "_lib/leads-batch3.js")).default;
function d1(){const db=new DatabaseSync(":memory:");const st=(q,a=[])=>({bind:(...x)=>st(q,x),first:async()=>db.prepare(q).get(...a)??null,all:async()=>({results:db.prepare(q).all(...a)}),run:async()=>{const r=db.prepare(q).run(...a);return{meta:{changes:Number(r.changes)}}}});return{prepare:q=>st(q),batch:async l=>{for(const x of l)await x.run()},raw:db}}
function mk({ mode = "live", status = 0, failOnce = false } = {}) {
  const db = d1(); db.raw.exec("CREATE TABLE textback_settings (k TEXT PRIMARY KEY, v TEXT)"); db.raw.prepare("INSERT INTO textback_settings VALUES('leadload_mode',?)").run(mode);
  const rows = Array.from({ length: 30 }, (_, i) => ({ k: "s" + i, name: "Shop " + i, url: "u", desc: "d", contact: "Owner", phone: "+1" + i, ...(i % 3 ? {} : { email: `o${i}@x.com`, i: { email: `o${i}@x.com` } }) })), s = { made: [], added: [], puts: [], db };
  let lost = failOnce;
  s.run = () => L.runLeadLoad({ REVIEWS_DB: db }, { rows, api: async (e, p, b) => { if (b) { s.added.push(...b.leads); return { leads_uploaded: b.leads.length }; } return { status }; },
    close: async (e, p, b, m) => { if (m === "PUT") { s.puts.push([p, b]); return {}; } if (!b) { const ph = /"(.+)"/.exec(decodeURIComponent(p))[1]; const i = s.made.findIndex(x => x.contacts[0].phones[0].phone === ph); return { data: i < 0 ? [] : [{ id: "l" + i }] }; } s.made.push(b); if (lost) { lost = false; throw new Error("timeout"); } return { id: "l" + (s.made.length - 1) }; } });
  return s;
}
test("leadload: every shop once in Close, only checked emails in Instantly", async () => { const s = mk(); for (let i = 0; i < 6; i++) await s.run(); assert.equal(s.made.length, 30); assert.equal(s.added.length, 10); assert.equal(s.made.filter(x => x.contacts[0].emails.length).length, 10); });
test("leadload: an answer that got lost doesn't make a second copy", async () => { const s = mk({ failOnce: true }); for (let i = 0; i < 6; i++) await s.run(); assert.equal(s.made.length, 30); });
test("leadload: a started campaign gets nothing added; off does nothing", async () => { const s = mk({ status: 1 }); await s.run(); assert.equal(s.added.length, 0); assert.equal(s.made.length, 12); const q = mk({ mode: "off" }); await q.run(); assert.equal(q.made.length + q.added.length, 0); });
test("leadload: the batch itself is clean", () => {
  assert.equal(new Set(ROWS.map(r => r.k)).size, ROWS.length); assert.equal(new Set(ROWS.map(r => r.phone)).size, ROWS.length);
  for (const r of ROWS) { assert.match(r.phone, /^\+1\d{10}$/); assert.match(r.desc, /^(1 EASTERN|2 CENTRAL|3 MOUNTAIN) · /); assert.equal(!!r.email, !/CALL ONLY/.test(r.desc)); assert.equal(!!r.email, !!r.i);
    if (r.i) { assert.equal(r.i.email, r.email); for (const [k, v] of Object.entries(r.i.custom_variables)) { assert.ok(v, r.k + " " + k); assert.ok(!/[{}<>]|undefined|null/.test(v), r.k + " " + k); } } }
});
test("leadload: shops loaded before the numbering get the new line once", async () => { const s = mk(); await s.run(); s.db.raw.exec("UPDATE lead_load SET state='done' WHERE state='ok'"); for (let i = 0; i < 4; i++) await s.run(); assert.equal(s.puts.length, 12); assert.equal(s.made.length, 30); assert.deepEqual(s.puts[0], ["/lead/l0/", { description: "d" }]); });
