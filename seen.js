// Someone came here from a link in one of our emails (?s=code). Once they've really looked for 2 seconds, say so.
(function(){
  var m=/[?&]s=([a-z2-9]{6})(&|$)/.exec(location.search);if(!m||navigator.webdriver)return;
  var p=/^\/answer/.test(location.pathname)?'answer':'dashboard',left=2000,t0=0,t;
  function go(){if(document.hidden){if(t0){clearTimeout(t);left-=Date.now()-t0;t0=0}return}t0=Date.now();t=setTimeout(function(){document.removeEventListener('visibilitychange',go);fetch('/api/seen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({s:m[1],p:p}),keepalive:true}).catch(function(){})},Math.max(0,left))}
  document.addEventListener('visibilitychange',go);go();
})();
