// On a computer, a phone link opens FaceTime or an app picker. So there we copy the number instead. Phones still dial.
(function(){
  if(!window.matchMedia||!matchMedia('(hover:hover) and (pointer:fine)').matches||!navigator.clipboard)return;
  var tip;
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[href^="tel:"]');if(!a)return;
    e.preventDefault();
    var d=a.getAttribute('href').replace(/\D/g,'').slice(-10),n='('+d.slice(0,3)+') '+d.slice(3,6)+'-'+d.slice(6);
    navigator.clipboard.writeText(n).then(function(){say(a,'Number copied')},function(){say(a,'Call or text '+n)});
  });
  function say(a,t){
    if(!tip){tip=document.createElement('div');tip.setAttribute('role','status');tip.style.cssText='position:fixed;z-index:9999;background:#0B2E66;color:#fff;font:600 15px/1 Inter,system-ui,sans-serif;padding:11px 14px;border-radius:10px;box-shadow:0 0 0 2px #FFD54A;pointer-events:none;opacity:0;transform:translate(-50%,-4px);transition:opacity .16s cubic-bezier(.2,.7,.2,1),transform .16s cubic-bezier(.2,.7,.2,1);white-space:nowrap';document.body.appendChild(tip)}
    tip.textContent=t;var r=a.getBoundingClientRect(),w=tip.offsetWidth/2+8;
    tip.style.left=Math.min(innerWidth-w,Math.max(w,r.left+r.width/2))+'px';tip.style.top=(r.bottom+56>innerHeight?r.top-46:r.bottom+8)+'px';
    requestAnimationFrame(function(){tip.style.opacity=1;tip.style.transform='translate(-50%,0)'});
    clearTimeout(say.t);say.t=setTimeout(function(){tip.style.opacity=0},2000);
  }
})();
