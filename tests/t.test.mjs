import { test } from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
const F=new URL("../functions/",import.meta.url).href;
const L=await import(F+"_lib/reviewtexts.js"), T=await import(F+"_lib/texting.js"), R=await import(F+"r/[token].js"), H=await import(F+"api/close-hook.js"), RT=await import(F+"api/review-texts.js"), A=await import(F+"api/ask.js");
function d1(){const db=new DatabaseSync(":memory:");const st=(q,a=[])=>({bind:(...x)=>st(q,x),first:async()=>db.prepare(q).get(...a)??null,all:async()=>({results:db.prepare(q).all(...a)}),run:async()=>{const r=db.prepare(q).run(...a);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}});return{prepare:q=>st(q),batch:async l=>{for(const s of l)await s.run()},raw:db}}
const DAY=86400000,H1=3600000,T0=Date.UTC(2026,11,21,20,0); // noon Pacific
async function mk(mode=2){const db=d1();await L.ensureReviewTables(db);await L.ensureReviewTables(db);
 db.raw.prepare("INSERT INTO textback_clients (slug,business,close_number,owner_cell,owner_lead_id,review_mode,review_url,sender_name,tz,form_key) VALUES ('s','Summit Plumbing','+14255550100','+14255550199','lead_o',?,'https://g.page/r/x/review','Mike','America/Los_Angeles','abcdefghjkmnpqrstuvwxyz2')").run(mode);
 const sent=[];const o={send:async(e,m)=>{sent.push(m);return{ok:true}},lead:async()=>({lead_id:"l"})};
 const c=()=>db.raw.prepare("SELECT * FROM textback_clients").get();return{db,sent,o,c,env:{REVIEWS_DB:db},row:()=>db.raw.prepare("SELECT * FROM review_texts ORDER BY id DESC").get()}}
const cust={first:"Sarah Miller",phone:"(206) 555-0123",job:"water heater"};
test("4 texts at 2h, 2d, 4d, 7d then ends",async()=>{const x=await mk();assert.ok((await L.addCustomer(x.db,x.c(),cust,T0)).ok);const at=[];
 for(let t=T0;t<T0+20*DAY;t+=15*60000){const n=x.sent.length;await L.runDue(x.env,{...x.o,now:t});if(x.sent.length>n)at.push((t-T0)/H1)}
 assert.deepEqual(at,[2,50,98,170]);assert.equal(x.row().status,"finished");x.sent.forEach(m=>{console.log(m.text.length,m.text);assert.ok(!/[{}]|undefined|null/.test(m.text));assert.ok(m.text.includes("/r/"))});assert.match(x.sent[0].text,/STOP/)});
test("quiet hours",async()=>{const x=await mk();const late=Date.UTC(2026,11,22,3,0);await L.addCustomer(x.db,x.c(),cust,late);const n=new Date(x.row().next_at);assert.equal(n.toLocaleString("en-US",{timeZone:"America/Los_Angeles",hour:"numeric"}),"9 AM")});
test("overlapping runs never double text",async()=>{const x=await mk();await L.addCustomer(x.db,x.c(),cust,T0);await Promise.all([1,2,3].map(()=>L.runDue(x.env,{...x.o,now:T0+2*H1})));assert.equal(x.sent.length,1)});
test("test mode only owner; off blocks; dupes; opt out",async()=>{const x=await mk(1);assert.equal((await L.addCustomer(x.db,x.c(),cust,T0)).error,"test_mode");assert.ok((await L.addCustomer(x.db,x.c(),{...cust,phone:"4255550199"},T0)).ok);
 const z=await mk(0);assert.equal((await L.addCustomer(z.db,z.c(),cust,T0)).error,"not_ready");
 const y=await mk();await L.addCustomer(y.db,y.c(),cust,T0);assert.equal((await L.addCustomer(y.db,y.c(),cust,T0+DAY)).error,"asked_recently");
 await L.stopForReply(y.db,1,"+12065550123","Stop.");assert.equal(y.row().status,"opted_out");assert.equal((await L.addCustomer(y.db,y.c(),cust,T0+400*DAY)).error,"opted_out");await L.runDue(y.env,{...y.o,now:T0+3*DAY});assert.equal(y.sent.length,0)});
test("failures retry then give up",async()=>{const x=await mk();await L.addCustomer(x.db,x.c(),cust,T0);let n=0;for(let t=T0;t<T0+5*DAY;t+=H1)await L.runDue(x.env,{...x.o,send:async()=>{n++;return{ok:false,detail:"x"}},now:t});assert.equal(n,3);assert.equal(x.row().status,"failed")});
test("landing: GET doesn't stop, tap does; note texts owner once",async()=>{const x=await mk();const r=await L.addCustomer(x.db,x.c(),cust,T0);const p={token:r.token};
 const g=await R.onRequestGet({params:p,env:x.env});assert.match(await g.text(),/Leave a Google review/);assert.equal(x.row().status,"active");
 const calls=[];globalThis.fetch=async(u,o)=>{calls.push(JSON.parse(o.body));return new Response("{}")};x.env.CLOSE_API_KEY="k";
 const post=b=>R.onRequestPost({params:p,env:x.env,request:new Request("http://x",{method:"POST",body:new URLSearchParams(b)})});
 await post({do:"note",note:"Leak <b>again</b>"});await post({do:"note",note:"again"});assert.equal(calls.length,1);assert.equal(calls[0].remote_phone,"+14255550199");assert.equal(x.row().status,"replied");
 const go=await post({do:"google"});assert.equal(go.status,303);assert.equal(x.row().status,"clicked")});
test("webhook reply stops sequence; run code is one-time",async()=>{const x=await mk();await L.addCustomer(x.db,x.c(),cust,T0);const key="aa".repeat(32);x.db.raw.prepare("INSERT INTO textback_settings VALUES('hook_key',?)").run(key);x.env.CLOSE_API_KEY="k";globalThis.fetch=async()=>new Response("{}");
 const body=JSON.stringify({event:{object_type:"activity.sms",data:{id:"m1",direction:"inbound",local_phone:"+14255550100",remote_phone:"+12065550123",text:"Done!"}}});
 const q=await H.onRequestPost({env:x.env,request:new Request("http://x",{method:"POST",body,headers:{"close-sig-timestamp":"1","close-sig-hash":await T.hmacHex(key,"1"+body)}})});assert.equal((await q.json()).ok,true);assert.equal(x.row().status,"replied");
 const code="ab".repeat(24);const call=()=>RT.onRequestPost({env:x.env,request:new Request("http://x",{method:"POST",headers:{"x-run-code":code}})});
 assert.equal((await call()).status,403);x.db.raw.prepare("INSERT INTO textback_settings VALUES(?,?)").run("run:"+code,String(Date.now()));assert.equal((await call()).status,200);assert.equal((await call()).status,403)});
test("form",async()=>{const x=await mk();const g=await A.onRequestGet({env:x.env,request:new Request("http://x/?k=abcdefghjkmnpqrstuvwxyz2")});assert.equal((await g.json()).business,"Summit Plumbing");const b=await A.onRequestPost({env:x.env,request:new Request("http://x",{method:"POST",body:JSON.stringify({k:"nope",...cust})})});assert.equal(b.status,404)});
