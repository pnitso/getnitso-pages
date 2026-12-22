// Peter's private page for one reply that needs him: what they said, and an answer he can change and send.
import { pretty } from "../_lib/texting.js";
import { ensureInbox, getReply, answerReply } from "../_lib/inbox.js";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const page = (body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Reply | Nitso AI</title><link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml"><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#0B2E66;font:18px/1.5 Inter,system-ui,sans-serif}main{max-width:620px;margin:0 auto;padding:28px 18px 48px}h1{font:800 30px/1.15 Archivo,system-ui,sans-serif;margin:0}h2{font-size:17px;margin:30px 0 8px}.m{color:#4A5F85;margin:6px 0 0}.m a{color:inherit}blockquote{margin:0;padding:16px 18px;background:#EEF3FD;border-radius:4px;white-space:pre-wrap;overflow-wrap:anywhere}textarea{display:block;width:100%;min-height:270px;field-sizing:content;padding:16px 18px;border:2px solid #0B2E66;border-radius:4px;font:inherit;color:inherit}button{width:100%;min-height:56px;margin-top:14px;border:0;border-radius:4px;background:#1450BF;color:#fff;font:700 19px Inter,system-ui,sans-serif;cursor:pointer}button:active{transform:scale(.99)}.n{background:none;color:#0B2E66;font-weight:600;font-size:17px;text-decoration:underline}.e{background:#FFF1C9;padding:12px 16px;border-radius:4px;margin-top:20px}:focus-visible{outline:3px solid #FFC72C;outline-offset:2px}</style></head><body><main>${body}</main></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
function view(r, err = "", typed) {
  const top = `<h1>${esc(r.business)}</h1><p class="m">${esc([r.city, r.lead].filter(Boolean).join(", "))}${r.phone ? `<br><a href="tel:${esc(r.phone)}">${esc(pretty(r.phone))}</a>` : ""}</p><h2>They said</h2><blockquote>${esc(r.said) || "(nothing we could read)"}</blockquote>`;
  if (r.status === "sent") return top + `<h2>You answered</h2><blockquote>${esc(r.sent)}</blockquote>`;
  if (r.status === "skipped") return top + `<h2>You chose not to answer this one.</h2>`;
  if (r.status !== "waiting") return top + `<h2>This one is being sent. Check Instantly to be sure.</h2>`;
  return top + (err ? `<p class="e" role="alert">${esc(err)}</p>` : "") + `<form method="post"><h2><label for="t">Your answer</label></h2><textarea id="t" name="text">${esc(typed ?? r.draft)}</textarea><button name="do" value="send">Send it</button><button class="n" name="do" value="skip" formnovalidate>Don't answer</button></form>`;
}
const gone = () => page("<h1>This link isn't working</h1><p class=m>Open Instantly to see the reply.</p>", 404);
export async function onRequestGet({ params, env }) {
  await ensureInbox(env.REVIEWS_DB); const r = await getReply(env.REVIEWS_DB, params.token);
  return r ? page(view(r)) : gone();
}
export async function onRequestPost({ params, env, request }) {
  await ensureInbox(env.REVIEWS_DB); const f = await request.formData(), typed = f.get("text");
  const x = await answerReply(env, params.token, f.get("do") === "skip" ? "skip" : "send", typed), r = await getReply(env.REVIEWS_DB, params.token);
  if (!r) return gone();
  return x.error ? page(view(r, x.error, typed)) : new Response(null, { status: 303, headers: { Location: `/i/${params.token}` } });
}
