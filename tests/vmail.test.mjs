import test from "node:test";
import assert from "node:assert/strict";
import { place, figure, letter, spot } from "../functions/_lib/vmail.js";
const call = { user_id: "robert", date_created: "2026-12-30T14:43:00Z", note: "voicemail" };
const lead = (d, name = "Grigg Electric Co Inc.") => ({ id: "l", name, description: d, contacts: [], custom: {} });
const ash = lead("1 EASTERN · Electrician in Asheville, NC · 4.5★ (17 Google reviews) · 17 of last 17 reviews unanswered.");
test("trade, town and state come off the lead", () => {
  const p = place(ash); assert.equal(p.city, "Asheville"); assert.equal(p.region, "North Carolina"); assert.equal(p.trade.job, 350);
  assert.equal(place(lead("4 PACIFIC · HVAC company in Dallas, OR · 4.9★")).trade.who, "an HVAC company");
  assert.equal(place(lead("4 PACIFIC · Septic company in Spanaway, WA · 4.9★")).trade, null);
  assert.equal(place(lead("nothing useful")), null);
});
test("the figure is 1 in 100, capped, and silent under $1,000", () => {
  const e = place(ash), r = place(lead("x · Roofer in Salem, OR · 5★"));
  assert.equal(figure(e, { n: 480, word: "electrician near me" }).usd, 1750);
  const big = figure(e, { n: 1600, word: "electrician near me" }); assert.equal(big.jobs, 5); assert.ok(big.capped);
  assert.equal(figure(e, { n: 170, word: "electrician near me" }), null); assert.equal(figure(e, { n: 0 }), null);
  assert.equal(figure(r, { n: 90, word: "roofer near me" }), null); assert.equal(figure(r, { n: 5000, word: "roofer near me" }).usd, 3450);
  assert.equal(figure(null, { n: 480, word: "x" }), null);
});
test("the email shows the math", () => {
  const m = letter(call, ash, null, "abc123", figure(place(ash), { n: 480, word: "electrician near me" }));
  assert.equal(m.subject, "We called you at 9:43");
  assert.match(m.text, /search for an electrician in Asheville\. Based on that, I think you're probably missing out on around \$1,750 a month/);
  assert.match(m.text, /People in Asheville search "electrician near me" about 480 times a month\.\nIf you won just 1 in 100 of them, that's about 5 jobs\. At \$350 a job, that's \$1,750\./);
  const f = figure(place(ash), { n: 480, word: "electrician near me" }), t = at => letter(call, ash, null, "a", { ...f, at }).text;
  assert.match(t(9), /You came up 9th in Google's local list/); assert.match(t(12), /12th/); assert.match(t(0), /You weren't in the first 20/); assert.doesNotMatch(t(null), /local list/);
  assert.match(letter(call, ash, null, "a", { ...f, capped: true, at: 9 }).text, /If just 5 of them picked you, at \$350 a job, that's \$1,750\./);
  assert.match(m.text, /getnitso\.com\/\?go=abc123/); assert.match(m.text, /no thanks/); assert.doesNotMatch(m.text, /undefined|null|NaN/);
});
test("no figure, no dollar sign", () => {
  for (const l of [ash, lead("no trade here"), lead("4 PACIFIC · Septic company in Spanaway, WA · 4.9★")]) { const t = letter(call, l, null, "abc123").text; assert.match(t, /3 to 5 more jobs a month\?/); assert.doesNotMatch(t, /\$|undefined|null/); }
});
test("website shops keep their own email", () => { const t = letter(call, lead("2 CENTRAL · https://getnitso.com/acme/site/"), null, "abc").text; assert.match(t, /we built you a website/); assert.doesNotMatch(t, /546-1317/); });
test("shops we got voicemail on are invited to call the demo line", () => {
  assert.match(letter(call, ash, null, "a").text, /P\.S\. We got your voicemail today\.[^]*Call \(425\) 546-1317[^]*That's our AI answering/);
  assert.match(letter({ ...call, note: "voicemail full" }, ash, null, "a").text, /P\.S\. Your voicemail was full today\./);
});
test("where a shop comes up on Google, and silence when we can't be sure", () => {
  const r = { name: "Grigg Electric", host: "griggelectric.com", phones: ["8285550100"] }, items = Array.from({ length: 20 }, (_, i) => ({ type: "maps_search", title: "Shop " + i, phone: "+1828555" + (2000 + i) }));
  assert.equal(spot(items, r), 0); assert.equal(spot(items.slice(0, 7), r), null); assert.equal(spot([], r), null); assert.equal(spot(items, { name: "Grigg Electric", phones: [] }), null);
  assert.equal(spot([{ type: "maps_paid_item", title: "Ad" }, ...items.slice(0, 8), { type: "maps_search", title: "x", phone: "+1 828-555-0100" }], r), 9);
  assert.equal(spot([items[0], { type: "maps_search", title: "Other", url: "https://www.griggelectric.com/a" }], r), 2); assert.equal(spot([{ type: "maps_search", title: "Grigg Electric Co Inc." }], r), 1);
  assert.equal(spot([{ type: "people_also_ask" }, { type: "local_pack", title: "A", phone: "(260) 908-8700", domain: "google.com" }, { type: "local_pack", title: "Moir Electric", phone: "(260) 908-8162", domain: "google.com" }], { name: "Moir Electric", host: "moirelectric.com", phones: ["2609088162"] }), 2);
});
