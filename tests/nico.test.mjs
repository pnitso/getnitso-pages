import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F = new URL("../functions/", import.meta.url).href, D = await import(F + "_lib/desktext.js"), K = await import(F + "_lib/desklink.js"), T = await import(F + "_lib/texting.js");
function d1(){const db=new DatabaseSync(":memory:");const st=(q,a=[])=>({bind:(...x)=>st(q,x),first:async()=>db.prepare(q).get(...a)??null,all:async()=>({results:db.prepare(q).all(...a)}),run:async()=>{const r=db.prepare(q).run(...a);return{meta:{changes:Number(r.changes)}}}});return{prepare:q=>st(q),batch:async l=>{for(const x of l)await x.run()},raw:db}}
const PH = "+12065550147", SITE = "https://getnitso.com/bell-electric/site/", REP = "https://getnitso.com/replies/?b=bell-1a2b";
async function call(plan, own) { const db = d1(); await T.ensureTables(db); await D.ensureDesk(db); db.raw.prepare("INSERT INTO textback_settings VALUES('retell_desk','ag')").run(); const sent = [];
  const r = await K.textLink({ REVIEWS_DB: db }, { agent_id: "ag", call_id: "c1", from_number: PH }, plan, { send: async (e, m) => (sent.push(m), { ok: true }), lead: async () => ({}), pages: async () => own }); return { r, text: sent[0].text }; }
async function text(plan, link, own) { const db = d1(); await T.ensureTables(db); await D.ensureDesk(db); db.raw.prepare("INSERT INTO textback_settings VALUES('desk_text_mode','live')").run(); const sent = []; let saw;
  await D.deskSms({ REVIEWS_DB: db }, { id: "m1", direction: "inbound", remote_phone: PH, local_phone: D.LINE, text: "can you send it" }, { io: { ask: async (e, h, p) => (saw = p.own, { reply: "Here it is, have a look and tell me.", plan, link }), verify: async () => null, send: async (e, m) => (sent.push(m), { ok: true }), lead: async () => ({}), alert: async () => ({ ok: true }), mark: async () => {}, sleep: async () => {}, own: async () => own } }); return { text: sent[0].text, saw }; }
test("nico on the phone: a shop we built a site for gets its own site, a reviews shop its own replies", async () => {
  const w = await call("website", { shop: "Bell Electric", website: SITE }); assert.ok(w.text.includes(SITE)); assert.ok(!w.text.includes("free-preview")); assert.match(w.r.tell, /already built/);
  const v = await call("reviews", { shop: "Bell Electric", reviews: REP }); assert.ok(v.text.includes(REP)); assert.match(v.text, /14 free days/);
});
test("nico on the phone: strangers, and other plans, still get the general link", async () => {
  assert.ok((await call("website", null)).text.includes(D.LINKS.page.website)); assert.ok((await call("calls", { shop: "B", website: SITE })).text.includes(D.LINKS.page.calls)); assert.ok((await call("reviews", { shop: "B", website: SITE })).text.includes(D.LINKS.page.reviews));
});
test("nico by text: same rule, and he knows what we made for them", async () => {
  const w = await text("website", "page", { shop: "B", website: SITE }); assert.ok(w.text.includes(SITE)); assert.equal(w.saw.website, SITE); assert.ok((await text("website", "start", { website: SITE })).text.includes(SITE));
  assert.ok((await text("reviews", "page", { reviews: REP })).text.includes(REP)); assert.ok((await text("reviews", "start", { reviews: REP })).text.includes(D.LINKS.start.reviews)); assert.ok((await text("website", "page", null)).text.includes(D.LINKS.page.website));
});
test("nico finds a shop's page in Close by phone, and only trusts our own links", async () => {
  const real = globalThis.fetch, on = d => { globalThis.fetch = async u => (assert.match(decodeURIComponent(u), /phone_number:"\+12065550147"/), Response.json({ data: d ? [{ name: "Bell", description: d }] : [] })); };
  try { on(`Plumber, Seattle WA. Site: ${SITE} | x`); assert.deepEqual(await D.ownPages({ CLOSE_API_KEY: "k" }, PH), { shop: "Bell", website: SITE }); on(`1 EASTERN · Page with their replies: ${REP}`); assert.deepEqual(await D.ownPages({ CLOSE_API_KEY: "k" }, PH), { shop: "Bell", reviews: REP });
    on("Site: https://designedsite.dev/x"); assert.equal(await D.ownPages({ CLOSE_API_KEY: "k" }, PH), null); on(null); assert.equal(await D.ownPages({ CLOSE_API_KEY: "k" }, PH), null); globalThis.fetch = async () => { throw new Error("down"); }; assert.equal(await D.ownPages({ CLOSE_API_KEY: "k" }, PH), null); } finally { globalThis.fetch = real; }
});
