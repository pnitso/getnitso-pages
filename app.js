(function(){
var d=document,$=function(s,r){return(r||d).querySelector(s)},$$=function(s,r){return[].slice.call((r||d).querySelectorAll(s))},W=window;
var clamp=function(x){return x<0?0:x>1?1:x},ez=function(x){x=clamp(x);return x*x*(3-2*x)},mob=matchMedia('(max-width:760px)').matches,still=matchMedia('(prefers-reduced-motion:reduce)').matches;
var nav=$('#nav'),film=$('#film'),how=$('#how'),N=36;
if(!still&&W.CSS&&CSS.supports('clip-path','circle(1px at 0 0)')){
 d.documentElement.classList.add('js');
 var ch=$$('.ch').map(function(el){var c=d.createElement('canvas'),k=el.dataset.k;c.width=c.height=mob?640:1000;c.setAttribute('aria-hidden','true');$('.ob',el).appendChild(c);return{el:el,k:k,c:c,x:c.getContext('2d'),f:[],last:-1,ob:$('.ob',el),tx:$('.tx',el)}});
 var started=0;
 // every third frame first, so any scroll speed has something to show; the rest fill in after
 function load(){if(started)return;started=1;var q=[];['a','b'].forEach(function(p){ch.forEach(function(c){q.push([c,p])})});
  (function go(){var j=q.shift();if(!j)return;fetch('f/'+j[0].k+(mob?'-m-':'-d-')+j[1]+'.json').then(function(r){return r.json()}).then(function(rows){return Promise.all(rows.map(function(r){return new Promise(function(ok){
   var s=atob(r[1]),b=new Uint8Array(s.length);for(var i=0;i<s.length;i++)b[i]=s.charCodeAt(i);var im=new Image();im.onload=function(){j[0].f[r[0]]=im;j[0].last=-1;req();ok()};im.onerror=ok;im.src=URL.createObjectURL(new Blob([b],{type:'image/webp'}))})}))}).catch(function(){}).then(go)})()}
 function paint(c,u){var i=Math.round(clamp(u)*(N-1)),j=i,o=0;while(o<N&&!c.f[j]){o++;j=c.f[i-o]?i-o:i+o}var im=c.f[j];if(!im||c.last===j)return;c.last=j;c.x.clearRect(0,0,c.c.width,c.c.width);c.x.drawImage(im,0,0,c.c.width,c.c.width)}
 var tick=0,req=function(){if(!tick){tick=1;requestAnimationFrame(draw)}};
 var sun=ch[3],land=$('.land .mark'),lp=$$('path',land),geo=null,h3=$$('.words h3'),ss=$$('.scr .s'),aft=$('.after'),step=-1;
 function measure(){geo=null}
 function draw(){tick=0;var vh=innerHeight,vw=innerWidth,r=film.getBoundingClientRect(),run=r.height-vh,p=-r.top/run*4.05,dark=0,R=Math.hypot(vw,vh);
  if(r.top<vh*2.2)load();
  if(r.bottom>-50&&r.top<vh){
   ch.forEach(function(c,i){
    // chapter i is on screen from i to i+1; the next one arrives as a rising ball
    var inn=clamp((p-i+.34)/.34),vis=(i===0||inn>0)&&(i===3||p<i+1.02);c.el.style.visibility=vis?'visible':'hidden';if(!vis)return;
    if(i&&inn<1){var a=ez(inn/.62),b=Math.pow(clamp((inn-.3)/.7),2.2),y=vh*(1.16-.6*a),rad=Math.min(vw,vh)*.13*ez(inn/.3)+R*b;c.el.style.clipPath='circle('+rad.toFixed(1)+'px at 50% '+y.toFixed(1)+'px)';if(Math.hypot(vw/2-90,y-40)<rad)dark=i<3}else{c.el.style.clipPath='none';dark=i>0&&i<3}
    if(i<3){var u=(p-i+.3)/1.0;paint(c,u);var s=1+.05*clamp(p-i);c.c.style.transform='translate3d(0,'+((1-ez((p-i+.34)/.42))*(i?16:6)).toFixed(2)+'%,0) scale('+s.toFixed(3)+')';
     var t=ez((p-i+.12)/.2);if(!i)t=ez((p+.2)/.2);c.tx.style.opacity=t;c.tx.style.transform='translate3d(0,'+((1-t)*36).toFixed(1)+'px,0)';}
    else{var q=p-3;paint(c,q/.44);
     if(!geo){var m=land.getBoundingClientRect(),el=c.el.getBoundingClientRect(),k=m.width/659.7;geo={x:m.left-el.left+492.25*k,y:m.top-el.top+52*k,d:102*k,w:c.ob.offsetWidth}}
     var z=ez((q-.42)/.3),s0=1,s1=geo.d/(geo.w*.4969),sc=Math.exp(Math.log(s0)*(1-z)+Math.log(s1)*z),x=vw/2+(geo.x-vw/2)*z,yy=vh*.5+(geo.y-vh*.5)*z;
     c.ob.style.transform='translate(-50%,-50%) translate3d('+(x-vw/2).toFixed(1)+'px,'+(yy-vh*.5).toFixed(1)+'px,0) scale('+sc.toFixed(4)+')';
     var done=q>.735;c.ob.style.opacity=done?0:1;
     lp.forEach(function(e,n){var o=/sun|sea/.test(e.getAttribute('class'));if(o){e.style.opacity=done?1:0;return}var t=ez((q-.55-(6-n)*.012)/.15);e.style.opacity=t;e.style.transform='translateY('+((1-t)*30).toFixed(1)+'px)'});
     var t=ez((q-.76)/.13);c.tx.style.opacity=t;c.tx.style.transform='translate3d(0,'+((1-t)*30).toFixed(1)+'px,0)'}
   })}
  nav.classList.toggle('dk',!!dark);var me=$('#peter').getBoundingClientRect();nav.classList.toggle('gd',me.top<40&&me.bottom>40);
  var hr=how.getBoundingClientRect(),hp=-hr.top/(hr.height-vh),n=hp<.27?0:hp<.56?1:2;if(n!==step){step=n;h3.forEach(function(e,i){e.classList.toggle('on',i===n)});ss.forEach(function(e,i){e.classList.toggle('on',i<=n)})}
  aft.classList.toggle('on',hp>.78);
 }
 addEventListener('scroll',req,{passive:true});var lw=innerWidth;addEventListener('resize',function(){measure();req()});if(d.fonts)d.fonts.ready.then(function(){measure();req()});
 (W.requestIdleCallback||function(f){setTimeout(f,900)})(load);draw();
}
var tk=$('#talk');function bye(){nav.classList.toggle('bye',tk.getBoundingClientRect().top<innerHeight*.35)}addEventListener('scroll',bye,{passive:true});bye();
// hello video: silent loop on screen, tap for sound
var v=$('#vid'),b=$('#snd'),cap=$('#cap'),C=[[0,'Hey, I’m Peter. I own Nitso AI.'],[2.05,'Most owners are losing jobs'],[3.75,'and don’t even know it.'],[4.75,'Missed calls.'],[5.5,'No way to ask for a quote.']];
v.addEventListener('timeupdate',function(){var t=C[0][1];C.forEach(function(c){if(v.currentTime>=c[0]-.08)t=c[1]});if(cap.textContent!==t)cap.textContent=t});
function snd(on){v.muted=!on;v.loop=!on;b.setAttribute('aria-pressed',on);b.setAttribute('aria-label',on?'Mute Peter':'Play Peter’s hello with sound');if(on)v.currentTime=0;v.play().catch(function(){})}
b.onclick=function(){snd(v.muted)};v.addEventListener('ended',function(){snd(false)});
if('IntersectionObserver'in W)new IntersectionObserver(function(e){if(e[0].isIntersecting){if(!still)v.play().catch(function(){})}else{v.pause();if(!v.muted){v.muted=true;v.loop=true;b.setAttribute('aria-pressed',false)}}},{threshold:.25}).observe(v);
$$('button.cp').forEach(function(c){c.onclick=function(){var ok=function(){c.classList.remove('ok');void c.offsetWidth;c.classList.add('ok');$('#st').textContent='Copied '+c.dataset.c;clearTimeout(c.t);c.t=setTimeout(function(){c.classList.remove('ok')},1800)};if(navigator.clipboard)navigator.clipboard.writeText(c.dataset.c).then(ok,function(){});}});
})();
