// The Cloudflare Worker named "nitsos", on nitsos.getnitso.com. It only passes the page and its calls to getnitso.com/nitsos/. Nothing else on the site is reachable here.
export default { async fetch(request) {
  const u = new URL(request.url); if (u.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
  if (u.pathname !== "/") return new Response("Not found", { status: 404 });
  const h = new Headers(request.headers); h.set("x-nitsos", "1");
  return fetch("https://getnitso.com/nitsos/" + u.search, { method: request.method, headers: h, body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body, redirect: "manual" });
} };
