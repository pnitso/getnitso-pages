import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href, C = await import(F + "api/close-hook.js"), T = await import(F + "_lib/texting.js");
function d1(){const db=new DatabaseSync(":memory:");const st=(q,a=[])=>({bind:(...x)=>st(q,x),first:async()=>db.prepare(q).get(...a)??null,all:async()=>({results:db.prepare(q).all(...a)}),run:async()=>{const r=db.prepare(q).run(...a);return{meta:{changes:Number(r.changes)}}}});return{prepare:q=>st(q),batch:async l=>{for(const x of l)await x.run()},raw:db}}
async function miss(slug) {
  const db = d1(), env = { REVIEWS_DB: db, CLOSE_API_KEY: "x" }, key = "aa".repeat(32), sent = []; await T.ensureTables(db);
  db.raw.prepare("INSERT INTO textback_settings VALUES('hook_key',?)").run(key);
  db.raw.prepare("INSERT INTO textback_clients (slug, business, close_number, owner_cell, owner_lead_id, enabled) VALUES (?,?,'+14257994814','+14257328729','lead_o',1)").run(slug, "Test Shop");
  const real = globalThis.fetch; globalThis.fetch = async (u, o) => { if (o?.method === "POST") { sent.push(JSON.parse(o.body)); return Response.json({ id: "s" }); } return Response.json({ name: "Duhon Electric" }); };
  const body = JSON.stringify({ event: { object_type: "activity.call", data: { id: "c1", lead_id: "lead_d", direction: "inbound", disposition: "vm-answer", local_phone: "+14257994814", remote_phone: "+15128445552" } } });
  const hit = async () => C.onRequestPost({ env, waitUntil() {}, request: new Request("http://x", { method: "POST", body, headers: { "close-sig-timestamp": "1", "close-sig-hash": await T.hmacHex(key, "1" + body) } }) });
  try { await hit(); await hit(); } finally { globalThis.fetch = real; } return sent;
}
test("missed call on Robert's line: the shop gets no text, Peter hears who it was, once", async () => {
  const s = await miss("nitso-test"); assert.equal(s.length, 1); assert.equal(s[0].remote_phone, "+14257328729"); assert.match(s[0].text, /^Duhon Electric called Robert's line back/); assert.match(s[0].text, /\+15128445552$/);
});
test("missed call at a real client's shop: the caller still gets the text, and the owner too", async () => {
  const s = await miss("bell"); assert.deepEqual(s.map(x => x.remote_phone), ["+15128445552", "+14257328729"]); assert.match(s[0].text, /Test Shop/);
});
