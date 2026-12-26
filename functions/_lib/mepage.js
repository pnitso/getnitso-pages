import { appTags } from "./app.js";
// The look of Peter's personal tab: one button, five dots, a month. The days come from me.js through ?runs=1.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#FFC72C"><title>Me</title>@TAGS@<link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,700..900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'"><style>
:root{--ink:#0B2E66;--blue:#1450BF;--gold:#FFC72C;--body:#40547A;--mute:#5F7093}
*{box-sizing:border-box;margin:0}html{-webkit-text-size-adjust:100%;background:var(--gold)}body{font:400 17px/1.45 Inter,system-ui,sans-serif;color:var(--ink);background:#fff;-webkit-font-smoothing:antialiased;min-height:100vh}
a{color:inherit}button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.w{max-width:520px;margin:0 auto;padding:0 20px}
.band{background:var(--gold);padding:calc(12px + env(safe-area-inset-top)) 0 28px}
.back{display:inline-flex;align-items:center;gap:6px;min-height:44px;font-weight:600;text-decoration:none;margin-left:-6px}.back svg{width:22px;height:22px}
h1{font:900 44px/1 Archivo,sans-serif;font-stretch:108%;letter-spacing:-.03em;margin-top:12px;text-wrap:balance}
.sk{font-size:18px;margin-top:8px;min-height:26px}
.five{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin:22px 0 24px}.five i{aspect-ratio:1;border-radius:50%;border:4px solid var(--ink);display:grid;place-items:center}.five svg{width:52%;opacity:0}.five .g{background:var(--ink)}.five .g svg{opacity:1}.five .nw{animation:pop .45s cubic-bezier(.2,.9,.3,1.3)}@keyframes pop{from{transform:scale(.5)}}
.go{width:100%;min-height:72px;border-radius:16px;background:var(--blue);color:#fff;font:800 24px/1 Archivo,sans-serif;font-stretch:108%;transition:transform .12s,background-color .16s}.go:active{transform:scale(.98)}.go.on{background:#fff;color:var(--ink)}
.go:disabled{opacity:.55}
.un{display:block;margin:6px auto -14px;min-height:44px;padding:0 16px;font-weight:600;text-decoration:underline;text-underline-offset:4px}.un.no{visibility:hidden}
.er{background:#fff;border-radius:10px;padding:10px 14px;margin-top:14px;font-weight:600}
main{padding:22px 0 calc(40px + env(safe-area-inset-bottom))}.mh{display:flex;align-items:center}.mh h2{flex:1;font:800 24px/1.15 Archivo,sans-serif;letter-spacing:-.01em}.mh h2 span{display:block;font:500 16px/1.4 Inter,sans-serif;letter-spacing:0;color:var(--mute)}.mh button{width:48px;height:48px;display:grid;place-items:center;border-radius:10px}.mh button:active{background:#EDF3FF}.mh button:disabled{opacity:.25}.mh svg{width:24px;height:24px}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:6px 0;margin-top:14px;text-align:center}.cal b{font-weight:500;font-size:15px;color:var(--mute);padding-bottom:4px}.cal button,.cal span{justify-self:center;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-weight:600;font-variant-numeric:tabular-nums}.cal span{color:#A9B7CF;font-weight:400}.cal .td{box-shadow:inset 0 0 0 3px var(--blue)}.cal .g{background:var(--gold)}.cal button:active{transform:scale(.92)}
.tip{color:var(--body);font-size:16px;margin-top:16px;text-align:center}
#cf{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9}[hidden]{display:none!important}
@media(max-width:359px){.cal button,.cal span{width:38px;height:38px}h1{font-size:38px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
<div class="band"><div class="w"><a class="back" href="@HOME@"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>Work</a>
<h1 id="h">&nbsp;</h1><p class="sk" id="sk">&nbsp;</p><div class="five" id="five" aria-hidden="true"></div>
<button class="go" id="go" disabled>I ran today</button><button class="un" id="un">Undo</button><p class="er" id="er" role="alert" hidden></p></div></div>
<main><div class="w"><div class="mh"><h2 id="mo"></h2><button id="pv" aria-label="Month before"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m15 5-7 7 7 7"/></svg></button><button id="nx" aria-label="Next month"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m9 5 7 7-7 7"/></svg></button></div>
<div class="cal" id="cal"></div><p class="tip">Forgot one? Tap the day.</p></div></main>
<script>
var $=function(i){return document.getElementById(i)},GOAL=5,R=null,back=0,busy=0,shown=null;
function p2(n){return (n<10?"0":"")+n}function key(d){return d.getFullYear()+"-"+p2(d.getMonth()+1)+"-"+p2(d.getDate())}
function day(n){var d=new Date();return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)}
/* runs in the week that starts Monday, k weeks ago */
function week(k){var t=day(0),m=(t.getDay()+6)%7,n=0;for(var i=0;i<7;i++)if(R[key(day(i-m-7*k))])n++;return n}
function draw(){var n=week(0),s=n>=GOAL?1:0,left=GOAL-n,did=!!R[key(day(0))],togo=7-(day(0).getDay()+6)%7-(did?1:0),k,h="";for(k=1;week(k)>=GOAL;k++)s++;
$("h").textContent=n>=GOAL?(n>GOAL?n+" runs. Week done.":"Week done."):n+" of "+GOAL+" runs this week";
$("sk").textContent=n>=GOAL?(s>1?s+" weeks in a row.":"That's all five."):!Object.keys(R).length?"Tap the button after your next run.":left>togo?"Five is out of reach this week. Run anyway.":(left===togo?"No days off left. ":left+" to go. ")+(s?s+"-week streak.":"");
for(k=0;k<GOAL;k++)h+="<i class='"+(k<n?"g":"")+(shown!==null&&k>=shown&&k<n?" nw":"")+"'><svg viewBox='0 0 24 24' fill='none' stroke='#FFC72C' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'><path d='m5 13 5 5 9-11'/></svg></i>";$("five").innerHTML=h;shown=n;
$("go").disabled=false;$("go").textContent=did?"Ran today":"I ran today";$("go").classList.toggle("on",did);$("un").classList.toggle("no",!did);month()}
function month(){var t=day(0),f=new Date(t.getFullYear(),t.getMonth()-back,1),y=f.getFullYear(),m=f.getMonth(),L=new Date(y,m+1,0).getDate(),lead=(f.getDay()+6)%7,today=key(t),n=0,h="";
["M","T","W","T","F","S","S"].forEach(function(x){h+="<b aria-hidden=true>"+x+"</b>"});for(var i=0;i<lead;i++)h+="<i></i>";
for(i=1;i<=L;i++){var q=key(new Date(y,m,i)),on=!!R[q],c=(on?"g":"")+(q===today?" td":"");if(on)n++;h+=q>today?"<span>"+i+"</span>":"<button data-d="+q+" class='"+c+"' aria-pressed="+on+" aria-label='"+new Date(y,m,i).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})+(on?", ran":"")+"'>"+i+"</button>"}
$("cal").innerHTML=h;$("mo").innerHTML=f.toLocaleDateString("en-US",{month:"long"})+(y!==t.getFullYear()?" "+y:"")+"<span>"+n+(n===1?" run":" runs")+"</span>";$("nx").disabled=back===0}
function take(x){R={};x.days.forEach(function(d){R[d]=1})}
function err(t){$("er").textContent=t||"";$("er").hidden=!t}
function pull(){if(busy)return;fetch(location.pathname+"?runs=1").then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(x){if(busy)return;take(x);err();draw()}).catch(function(){err("No connection. Your runs will show once you're back online.")})}
function set(d,on){if(busy||!R)return;busy=1;err();var was=week(0);if(on)R[d]=1;else delete R[d];draw();var now=week(0);if(on)ding();if(was<GOAL&&now>=GOAL)confetti();
fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({run:d,on:on})}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(x){busy=0;take(x);draw()}).catch(function(){busy=0;if(on)delete R[d];else R[d]=1;draw();err("That didn't save. Try again.")})}
$("go").onclick=function(){var t=key(day(0));if(R&&!R[t])set(t,true)};$("un").onclick=function(){set(key(day(0)),false)};
$("cal").onclick=function(v){var b=v.target.closest("button");if(b)set(b.dataset.d,!R[b.dataset.d])};
$("pv").onclick=function(){if(R){back++;month()}};$("nx").onclick=function(){if(R&&back){back--;month()}};
var AC=null;function ding(){try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();AC.resume();var t=AC.currentTime+.03;[[1976,0,.09],[2637,.07,.5]].forEach(function(p){var o=AC.createOscillator(),g=AC.createGain();o.type="triangle";o.frequency.value=p[0];g.gain.setValueAtTime(.22,t+p[1]);g.gain.exponentialRampToValueAtTime(.0005,t+p[1]+p[2]);o.connect(g);g.connect(AC.destination);o.start(t+p[1]);o.stop(t+p[1]+p[2]+.05)})}catch(x){}}
function confetti(){if(matchMedia("(prefers-reduced-motion:reduce)").matches)return;var c=document.createElement("canvas"),d=Math.min(2,devicePixelRatio||1),W=innerWidth,H=innerHeight,g=c.getContext("2d"),P=[],C=["#0B2E66","#1450BF","#6FA2F5","#fff","#FFE07A"];c.id="cf";c.width=W*d;c.height=H*d;g.scale(d,d);document.body.appendChild(c);
for(var i=0;i<130;i++)P.push({x:i%2?W:0,y:H*.6,vx:(i%2?-1:1)*(2+Math.random()*7),vy:-6-Math.random()*11,w:6+Math.random()*6,r:Math.random()*6,c:C[i%5]});var t0=performance.now();
(function f(t){g.clearRect(0,0,W,H);P.forEach(function(q){q.vy=Math.min(4,q.vy+.3);q.vx*=.985;q.x+=q.vx;q.y+=q.vy;q.r+=.1;g.save();g.translate(q.x,q.y);g.rotate(q.r);g.fillStyle=q.c;g.fillRect(-q.w/2,-q.w/2,q.w,q.w*1.4);g.restore()});if(t-t0<4500)requestAnimationFrame(f);else c.remove()})(t0)}
document.addEventListener("visibilitychange",function(){if(!document.hidden)pull()});pull();
</script></body></html>`;
export const mePage = home => PAGE.replace("@TAGS@", () => appTags("Nitso AI")).replace("@HOME@", () => home);
