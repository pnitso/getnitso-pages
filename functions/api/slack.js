// Our Slack app. ?k=<slack_key> on every address, the same way the Stripe one works.
//   GET  = the connect page Peter opens once.   POST {token} = he pasted the token.   POST from Slack = someone tapped a button.
import { tapFb } from "../_lib/fbpage.js";
import { ensureSetups, bySetup, tick, mark, okCode, saveCode, cancel, NOTES } from "../_lib/setup.js";
import { slack, set, sync, say, deliver, offer, buildView, formRow, ME, esc } from "../_lib/slack.js";
import { tap } from "../_lib/feed.js";
import { buildLine, goLive, lineOf } from "../_lib/callline.js";
import { pretty } from "../_lib/texting.js";
const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...H, "Content-Type": "application/json" } });
async function allowed(db, request) {
  await ensureSetups(db); const k = (await db.prepare("SELECT v FROM textback_settings WHERE k='slack_key'").first())?.v, q = new URL(request.url).searchParams.get("k");
  return k && /^[a-f0-9]{48}$/.test(q || "") && q === k ? k : null;
}
export const manifest = (origin, k) => ({ display_information: { name: "Nitsos", description: "New customer setup", background_color: "#1450BF" }, features: { bot_user: { display_name: "Nitsos", always_online: true } },
  oauth_config: { scopes: { bot: ["chat:write", "groups:write"] } }, settings: { interactivity: { is_enabled: true, request_url: `${origin}/api/slack?k=${k}` }, org_deploy_enabled: false, socket_mode_enabled: false } });

export async function onRequestGet({ request, env }) {
  const db = env.REVIEWS_DB, k = await allowed(db, request); if (!k) return new Response("Not found", { status: 404, headers: H });
  const on = !!(await db.prepare("SELECT 1 FROM textback_settings WHERE k='slack_token'").first()), make = "https://api.slack.com/apps?new_app=1&manifest_json=" + encodeURIComponent(JSON.stringify(manifest(new URL(request.url).origin, k)));
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Slack</title><link rel="icon" href="/favicon.svg?v=2"><style>body{margin:0;background:#fff;color:#16181D;font:18px/1.5 Inter,system-ui,sans-serif}main{max-width:520px;margin:0 auto;padding:40px 20px 80px}h1{font:600 38px/1.05 Archivo,Inter,sans-serif;letter-spacing:-.03em;margin:0}ol{list-style:none;padding:0;margin:28px 0 0}li{border-top:1px solid #E4E4DF;padding:22px 0}b{display:block;font-size:20px}p{margin:4px 0 0;color:#5C616B}a.b,button{display:flex;align-items:center;justify-content:center;width:100%;min-height:58px;margin-top:14px;border:0;border-radius:999px;background:#FFC72C;color:#16181D;font:600 18px Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer}input{width:100%;box-sizing:border-box;height:58px;margin-top:14px;border:2px solid #16181D;border-radius:18px;padding:0 16px;font:17px Inter,system-ui,sans-serif}#m{font-weight:600;color:#16181D;min-height:1.5em}</style></head><body><main>
<h1>${on ? "Slack is connected" : "Connect Slack"}</h1><p>${on ? "Paste a new token below only if you need to connect it again." : "Three taps and one paste. You only do this once."}</p>
<ol><li><b>1. Make the app</b><p>It’s filled in for you. Pick the Nitso AI workspace, tap Next, then Create.</p><a class="b" href="${make.replace(/&/g, "&amp;")}" target="_blank" rel="noopener">Open Slack</a></li>
<li><b>2. Install it</b><p>On the page that opens, tap Install App on the left, then Install to Nitso AI, then Allow.</p></li>
<li><b>3. Paste the token</b><p>Copy the Bot User OAuth Token. It starts with xoxb. Paste it here and nowhere else.</p><form id="f"><input id="t" type="password" autocomplete="off" placeholder="xoxb-…" aria-label="Bot User OAuth Token" required><button>Connect</button></form><p id="m" role="status"></p></li></ol></main>
<script>document.getElementById("f").onsubmit=function(e){e.preventDefault();var m=document.getElementById("m");m.textContent="Checking…";fetch(location.href,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:document.getElementById("t").value.trim()})}).then(function(r){return r.json()}).then(function(r){m.textContent=r.ok?"Connected. Look for the new channel in Slack.":"That didn’t work: "+r.error}).catch(function(){m.textContent="That didn’t work. Try again."})}</script></body></html>`, { headers: { ...H, "Content-Type": "text/html; charset=utf-8" } });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const db = env.REVIEWS_DB; if (!await allowed(db, request)) return new Response("Not found", { status: 404, headers: H });
  if ((request.headers.get("Content-Type") || "").includes("json")) {
    let b; try { b = await request.json(); } catch { return json({ ok: false, error: "bad" }, 400); }
    if (!/^xoxb-[A-Za-z0-9-]{20,}$/.test(b.token || "")) return json({ ok: false, error: "that isn’t a Bot User OAuth Token. It starts with xoxb." });
    const me = await slack(b.token, "auth.test"); if (!me.ok) return json({ ok: false, error: me.error });
    let room = (await db.prepare("SELECT v FROM textback_settings WHERE k='slack_room'").first())?.v;
    if (!room) {
      let r; for (const name of ["onboarding", "onboarding-setup", "new-customer-setup"]) { r = await slack(b.token, "conversations.create", { name, is_private: true }); if (r.ok || r.error !== "name_taken") break; }
      if (!r.ok) return json({ ok: false, error: r.error }); room = r.channel.id;
      await slack(b.token, "conversations.invite", { channel: room, users: ME });
      await slack(b.token, "chat.postMessage", { channel: room, text: "Connected. Every new customer gets their own channel. Each morning at 8, whatever is due that day shows up here." });
      await set(db, "slack_room", room);
    }
    await set(db, "slack_token", b.token); return json({ ok: true });
  }
  let p; try { p = JSON.parse(new URLSearchParams(await request.text()).get("payload")); } catch { return new Response("", { status: 400 }); }
  const t = (await db.prepare("SELECT v FROM textback_settings WHERE k='slack_token'").first())?.v; if (!t) return new Response("");
  const fresh = x => bySetup(db, x);
  const finish = (ch, ts, text) => slack(t, "chat.update", { channel: ch, ts, text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] });
  const go = async (s, k, text, ch, ts) => { const r = await deliver(env, s, k, text), n = NOTES.find(x => x.k === k).name;
    if (r.ok) return finish(ch, ts, `✅ *${n} sent.*\n${esc(text).split("\n").map(l => "> " + l).join("\n")}`.slice(0, 2900));
    await slack(t, "chat.postMessage", { channel: ch, text: `⚠️ ${n} did not go out: ${esc(r.detail).slice(0, 300)}` }); };
  if (p.type === "view_submission") {
    if (p.view.private_metadata.startsWith("build:")) {
      const s = await fresh(p.view.private_metadata.slice(6)), v = p.view.state.values, t1 = k => (v[k]?.t?.value || "").trim(); if (!s) return new Response("");
      if (!/^[2-9]\d\d$/.test(t1("area"))) return json({ response_action: "errors", errors: { area: "Three digits, like 253" } });
      waitUntil((async () => {
        try { const L = await buildLine(env, s, { tz: v.tz.t.selected_option.value, area: t1("area"), trades: t1("trades"), towns: t1("towns"), urgent: t1("urgent") }, await formRow(db, s)), n = await fresh(s.token);
          await sync(env, n, t); await say(env, n, `📞 *Their call line is ready to test.*\nCall *${pretty(L.calls)}* from your cell and pretend you need a job done. It should answer as ${esc(s.shop || s.first)}, and the job text should land on your cell from ${pretty(L.texts)}.\nThat number is brand new, so the text can take up to 24 hours to start working. The call works now.\nWhen both work, tap *It works* on the checklist. Until then nothing goes to the customer.`);
        } catch (e) { await say(env, s, `⚠️ Their call line isn’t finished: ${esc(e.message || e).slice(0, 300)}\nTap Set it up to try again. Anything already bought won’t be bought twice.`); }
      })()); return new Response("");
    }
    if (p.view.private_metadata.startsWith("line:")) {   // the call line is tested, and here's the code they dial
      const s = await fresh(p.view.private_metadata.slice(5)), code = (p.view.state.values.b.t.value || "").trim(); if (!s) return new Response("");
      if (!okCode(code)) return json({ response_action: "errors", errors: { b: "Just the code they dial, like *71 253 555 0100" } });
      await goLive(db, s); await saveCode(db, s.id, code); await tick(db, s.id, "line", true); waitUntil((async () => { const n = await fresh(s.token); await sync(env, n, t); await offer(env, n, "code", t); })()); return new Response("");
    }
    const [tok, k, ch, ts] = p.view.private_metadata.split(":"), s = await fresh(tok), text = (p.view.state.values.b.t.value || "").trim();
    if (s && text) waitUntil(go(s, k, text, ch, ts)); return new Response("");
  }
  const a = p.actions?.[0]; if (!a) return new Response("");
  if (a.action_id === "fdone" || a.action_id === "fopen") { waitUntil(tap(env, t, { ...a, user: p.user?.id || ME })); return new Response(""); }
  if (/^fb(sent|replied|undo)$/.test(a.action_id)) { waitUntil(tapFb(env, t, a)); return new Response(""); }   // a Facebook message he sent by hand
  const [tok, k] = String(a.value || "").split(":"), s = await fresh(tok), ch = p.channel?.id, ts = p.message?.ts; if (!s) return new Response("");
  if (a.action_id === "done" || a.action_id === "undo") { await tick(db, s.id, k, a.action_id === "done"); waitUntil(sync(env, await fresh(tok), t)); }
  else if (a.action_id === "build") { if (!s.done.form && s.plan !== "reviews") await say(env, s, "Their setup form isn’t in yet. The assistant needs what they do, where they work and what counts as an emergency."); else await slack(t, "views.open", { trigger_id: p.trigger_id, view: await buildView(db, s) }); }
  else if (a.action_id === "line") await slack(t, "views.open", { trigger_id: p.trigger_id, view: { type: "modal", private_metadata: "line:" + tok, title: { type: "plain_text", text: "Call line is ready" }, submit: { type: "plain_text", text: "Save" }, close: { type: "plain_text", text: "Cancel" },
    blocks: [{ type: "input", block_id: "b", label: { type: "plain_text", text: "What do they dial to forward missed calls?" }, hint: { type: "plain_text", text: "Filled in from the phone company on their form. An office phone system has no code, so it is just the number. It shows on their setup page, and a text with it will be ready for you to send." }, element: { type: "plain_text_input", action_id: "t", ...(s.code || lineOf(s).code ? { initial_value: s.code || lineOf(s).code } : {}) } }] } });
  else if (a.action_id === "cancel") { await cancel(db, s.id); waitUntil(sync(env, await fresh(tok), t)); }
  else if (a.action_id === "start") { await db.prepare("UPDATE setups SET over=0 WHERE id=? AND over=2").bind(s.id).run(); waitUntil((async () => { await sync(env, await fresh(tok), t); await finish(ch, ts, `Started: ${esc(s.shop || s.first || "")}`); })()); }
  else if (a.action_id === "send") waitUntil(go(s, k, s.drafts[k]?.text || "", ch, ts));
  else if (a.action_id === "skip") { if (await mark(db, s.id, k, "asked", "skipped")) waitUntil(finish(ch, ts, `Skipped: ${NOTES.find(x => x.k === k)?.name}`)); }
  else if (a.action_id === "edit") await slack(t, "views.open", { trigger_id: p.trigger_id, view: { type: "modal", private_metadata: `${tok}:${k}:${ch}:${ts}`, title: { type: "plain_text", text: "Change the message" }, submit: { type: "plain_text", text: "Send it" }, close: { type: "plain_text", text: "Cancel" },
    blocks: [{ type: "input", block_id: "b", label: { type: "plain_text", text: `To ${s.first || "them"}` }, element: { type: "plain_text_input", action_id: "t", multiline: true, initial_value: s.drafts[k]?.text || "" } }] } });
  return new Response("");
}
