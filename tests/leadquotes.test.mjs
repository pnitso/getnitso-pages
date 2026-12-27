import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const Q = await import(new URL("../functions/_lib/leadquotes.js", import.meta.url).href);
function d1(){const db=new DatabaseSync(":memory:");db.exec("CREATE TABLE textback_settings (k TEXT PRIMARY KEY, v TEXT)");const st=(q,a=[])=>({bind:(...x)=>st(q,x),first:async()=>db.prepare(q).get(...a)??null,run:async()=>db.prepare(q).run(...a)});return{prepare:q=>st(q),raw:db}}
function mk({ status = 0, bad = 0 } = {}) {
  const db = d1(); db.raw.exec("INSERT INTO textback_settings VALUES('quotes_mode','live')");
  const leads = Array.from({ length: 120 }, (_, i) => ({ id: "l" + i, email: `O${i}@x.com`, payload: { shop: "Shop " + i, city: "Austin", trades: "plumbers", keep: "yes", ...(i === 3 ? { hook: "Ann had a leak. She wrote about it this month.", reply1Name: "Ann" } : {}), ...(i === 4 ? { open1: "mine", subj1: "mine" } : {}) } })); let fail = bad;
  const run = () => Q.runQuotes({ REVIEWS_DB: db }, { lines: { "o1@x.com": ["Donna wrote this about you", "In May, Donna..."] }, api: async (e, p, b) => { if (!b) return { status }; const s = b.starting_after ? leads.findIndex(l => l.id === b.starting_after) + 1 : 0, it = leads.slice(s, s + b.limit); return { items: it, next_starting_after: s + b.limit < leads.length ? it.at(-1).id : null }; },
    patch: async (e, id, b) => { if (fail-- > 0) throw new Error("429"); leads.find(l => l.id === id).payload = b.custom_variables; } });
  return { leads, run, db };
}
test("quotes: every shop gets a line, nothing else on it changes, and it stops when done", async () => {
  const s = mk({ bad: 2 }); assert.equal((await s.run()).failed, 2); assert.equal((await s.run()).finished, true);
  assert.ok(s.leads.every(l => l.payload.open1 && l.payload.subj1 && l.payload.keep === "yes")); assert.equal(s.leads[1].payload.subj1, "Donna wrote this about you"); assert.equal(s.leads[4].payload.open1, "mine");
  assert.equal(s.leads[3].payload.subj1, "Ann wrote about you"); assert.match(s.leads[3].payload.open1, /in December\. You can't buy/); assert.equal((await s.run()).mode, "off");
});
test("quotes: a started campaign is left alone", async () => { const s = mk({ status: 1 }); assert.ok((await s.run()).error); assert.ok(!s.leads[0].payload.open1); });
