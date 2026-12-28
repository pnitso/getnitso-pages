// Someone came here from a link in one of our emails (?s=code, or ?go=code for their shop scan), or to their own review-replies page (?b=shop). Once they've really looked for 2 seconds, say so.
(function(){
  var r=/^\/replies\/?$/.test(location.pathname),m=(r?/[?&]b=([a-z0-9-]{3,80})(&|$)/:/[?&](?:s|go)=([a-z2-9]{6}|lead_[A-Za-z0-9]{30,60})(&|$)/).exec(location.search);if(!m||navigator.webdriver||/[?&]me=1/.test(location.search))return;   // me=1: Peter, from his app
  var p=/^\/answer/.test(location.pathname)?'answer':location.pathname==='/'?'scan':'dashboard',left=2000,t0=0,t;
  function go(){if(document.hidden){if(t0){clearTimeout(t);left-=Date.now()-t0;t0=0}return}t0=Date.now();t=setTimeout(function(){document.removeEventListener('visibilitychange',go);fetch('/api/seen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(r?{b:m[1]}:{s:m[1],p:p}),keepalive:true}).catch(function(){})},Math.max(0,left))}
  document.addEventListener('visibilitychange',go);go();
})();
