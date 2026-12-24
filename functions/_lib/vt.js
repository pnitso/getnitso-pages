// Vallarta Tonight: bars sign up on vallartatonight.com/for-bars/, Peter gets a phone alert, and his private page
// getnitso.com/vt/<key> lists them plus one-tap WhatsApp messages to bars already on the site. Nothing here sends a message by itself.
import { FACTS } from "./vtbars.js";
export async function ensureVt(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS vt_signups (id INTEGER PRIMARY KEY AUTOINCREMENT, bar TEXT NOT NULL, person TEXT NOT NULL, phone TEXT NOT NULL, note TEXT, ref TEXT, lang TEXT, at INTEGER NOT NULL, UNIQUE(bar, phone))"),
    db.prepare("CREATE TABLE IF NOT EXISTS vt_sent (id TEXT PRIMARY KEY, at INTEGER NOT NULL)"),
  ]);
}
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
/** Digits for wa.me. Ten digits with no country code is a Mexican number. */
export const waNumber = v => { let d = String(v ?? "").replace(/\D/g, "").replace(/^00/, ""); if (d.length === 10) d = "52" + d; if (/^521\d{10}$/.test(d)) d = "52" + d.slice(3); return d.length >= 11 && d.length <= 15 ? d : null; };
export async function join(db, d, now = Date.now()) {
  if (clean(d.website, 50)) return { ok: true, fake: true };
  const bar = clean(d.bar, 80), person = clean(d.person, 60), phone = waNumber(d.phone), note = clean(d.note, 500), ref = /^[a-z0-9]{2,12}$/.test(d.ref || "") ? d.ref : null, lang = d.lang === "es" ? "es" : "en";
  if (bar.length < 2 || person.length < 2) return { ok: false, error: "missing" };
  if (!phone) return { ok: false, error: "phone" };
  await ensureVt(db);
  if ((await db.prepare("SELECT COUNT(*) n FROM vt_signups WHERE at > ?").bind(now - 3600000).first()).n >= 60) return { ok: false, error: "busy" };
  const was = await db.prepare("SELECT id FROM vt_signups WHERE bar=? AND phone=?").bind(bar, phone).first();
  if (was) { await db.prepare("UPDATE vt_signups SET person=?, note=?, at=? WHERE id=?").bind(person, note, now, was.id).run(); return { ok: true, again: true, bar, person }; }
  await db.prepare("INSERT INTO vt_signups (bar, person, phone, note, ref, lang, at) VALUES (?,?,?,?,?,?,?)").bind(bar, person, phone, note, ref, lang, now).run();
  return { ok: true, bar, person };
}
// Numbers the bars publish themselves or that listings show. Some may be landlines with no WhatsApp. Lawrence's two bars are left out.
export const BARS = [
  ["Versalles", [["chiro", "Chiro, Taberna de Costa", "3221110667"], ["cuentos", "Los Cuentos Taproom", "3222258366"], ["coco", "Coco Machete", "3223195998"], ["antidote", "Antidote", "3221780161"], ["vagab", "Vagabundas", "3221326943"], ["tipsy", "The Tipsy Squirrel", "3222457764", "en"], ["whiskey", "Whiskey Kitchen", "3224059541", "en"], ["ko", "K.O. Sports Bar & Arcade", ""], ["reddoor", "The Red Door Bar", ""], ["322", "Barra 322", ""]]],
  ["Fluvial", [["sportspv", "The Sports Bar PV", "3221223069", "en"], ["brew", "Brewhaus Cervecería", "3223654770"], ["yeo", "Yeo Sushi & Bar", "3221486878"], ["perreo", "Puerto Perreo", "3221911151"]]],
  ["Hotel Zone", [["roma", "Cafe Roma", "3221118417"], ["madalena", "La Madalena", "3221359982"], ["santa", "La Santa", "3223213994"], ["chicabal", "Chicabal Sunset Club", "3221473055"]]],
  ["5 de Diciembre", [["tasting", "El Tasting Room", "3229801217"], ["gusto", "The Gusto Lounge", "3223220345", "en"], ["don", "Captain Don’s", "3222764118", "en"], ["solar", "El Solar", "3222224034"]]],
  ["Centro", [["americana", "Americana Sports Bar & Grill", "3221081833", "en"], ["murphys", "Murphy’s Irish Pub", "3221130373"]]],
  ["Zona Romántica", [["access", "All Access Sports Bar", "3223652008", "en"], ["elixir", "Elixir", "3221519308"], ["daddy", "Nacho Daddy", "3226885566", "en"], ["players", "Players Sports Bar", "3222221800", "en"], ["playa", "Bar La Playa", "3221002272"], ["garbo", "Garbo Piano Bar", "3222235753"]]],
];
const say = (id, l) => { const f = FACTS[l][id]; return f ? [f[2], f[3] && `happy hour ${f[3]}`].filter(Boolean).join(", ") : ""; };
/** Peter reads it and presses send himself. They can just answer; the link is for anyone who'd rather type it in. */
export const message = (id, name, lang) => { const now = say(id, lang === "en" ? "en" : "es"); return lang === "en"
  ? `Hi, I'm Peter. I live in Versalles (my number is from the US). I made a free bar guide for visitors and ${name} is on it. ${now ? `Is this right: ${now}?` : "What are your hours, and do you have a happy hour?"} Just reply here and I'll update it, or do it yourself: https://vallartatonight.com/for-bars/?bar=${id}`
  : `Hola, soy Peter. Vivo en Versalles (mi número es de Estados Unidos). Hice una guía gratis de bares para visitantes y ${name} ya aparece. ${now ? `¿Está bien este horario: ${now}?` : "¿Cuál es tu horario? ¿Tienes happy hour?"} Contéstame aquí y lo actualizo, o hazlo tú: https://vallartatonight.com/es/para-bares/?bar=${id}`; };
const h = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export async function page(db) {
  await ensureVt(db);
  const ups = (await db.prepare("SELECT * FROM vt_signups ORDER BY at DESC LIMIT 300").all()).results, sent = new Set((await db.prepare("SELECT id FROM vt_sent").all()).results.map(x => x.id)), refs = new Set(ups.map(u => u.ref));
  const day = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Mexico_City", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const total = BARS.reduce((n, g) => n + g[1].length, 0);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Vallarta Tonight sign-ups</title><style>
*{box-sizing:border-box}body{margin:0;font:400 18px/1.45 system-ui,sans-serif;color:#06262E;background:#fff}main{max-width:680px;margin:0 auto;padding:28px 20px 80px}h1{font-size:36px;line-height:1;letter-spacing:-.03em;margin:0}h2{font-size:24px;letter-spacing:-.02em;margin:44px 0 6px}h3{font-size:17px;color:#48646B;margin:26px 0 0}p{margin:8px 0 0}ul{list-style:none;margin:10px 0 0;padding:0;border-bottom:1px solid #06262e24}li{border-top:1px solid #06262e24;padding:13px 0;display:flex;gap:14px;align-items:center;justify-content:space-between}li b{display:block;font-size:20px;line-height:1.2}small{display:block;font-size:16px;color:#48646B}
a.b{flex:none;display:grid;place-items:center;min-height:52px;min-width:112px;padding:0 18px;background:#DE1F68;color:#fff;font-weight:700;text-decoration:none}li.done a.b{background:#fff;color:#06262E;box-shadow:inset 0 0 0 2px #06262E}li.in a.b{display:none}</style></head><body><main>
<h1>Vallarta Tonight</h1><h2>Signed up: ${ups.length}</h2>${ups.length ? `<ul>${ups.map(u => `<li><div><b>${h(u.bar)}</b><small>${h(u.person)}, +${h(u.phone)}</small>${u.note ? `<small>${h(u.note)}</small>` : ""}<small>${day(u.at)}</small></div><a class="b" href="https://wa.me/${h(u.phone)}">WhatsApp</a></li>`).join("")}</ul>` : "<p>Nobody yet. Start with the list below.</p>"}
<h2>Invite: <span id="n">${sent.size}</span> of ${total} messaged</h2><p>Tap Message. WhatsApp opens with it written. You press send.</p>
${BARS.map(([a, l]) => `<h3>${a}</h3><ul>${l.map(([id, name, tel, lang]) => `<li data-id="${id}" class="${refs.has(id) ? "in" : sent.has(id) ? "done" : ""}"><div><b>${h(name)}</b><small>${refs.has(id) ? "Signed up" : tel ? h(tel.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3")) : "No number found. Walk in or use Instagram."}</small></div><a class="b" target="_blank" rel="noopener" href="https://wa.me/${tel ? "52" + tel : ""}?text=${encodeURIComponent(message(id, name, lang || "es"))}">${sent.has(id) ? "Again" : "Message"}</a></li>`).join("")}</ul>`).join("")}
</main><script>document.querySelectorAll("li[data-id] a").forEach(function(a){a.addEventListener("click",function(){var l=a.parentNode;if(!l.classList.contains("done")){l.classList.add("done");a.textContent="Again";var n=document.getElementById("n");n.textContent=+n.textContent+1}fetch(location.href,{method:"POST",body:JSON.stringify({sent:l.dataset.id}),keepalive:true})})})</script></body></html>`;
}
