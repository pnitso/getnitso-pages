// Phone alerts for Peter's own app. Web Push, straight from here: no outside service and nothing to pay for.
// The keys are made here the first time and stay in our database. Messages are encrypted (RFC 8291) before they leave.
const enc = new TextEncoder(), S = crypto.subtle;
export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const un64 = s => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (salt, ikm, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));

export async function ensurePush(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS wins (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, shop TEXT, plan TEXT, amount INTEGER, at INTEGER NOT NULL)"),
  ]);
}
export async function vapid(db) {
  const get = () => db.prepare("SELECT v FROM textback_settings WHERE k='push_vapid'").first();
  let row = await get();
  if (!row) { const k = await S.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]); await db.prepare("INSERT OR IGNORE INTO textback_settings (k,v) VALUES ('push_vapid',?)").bind(JSON.stringify(await S.exportKey("jwk", k.privateKey))).run(); row = await get(); }
  const jwk = JSON.parse(row.v), pub = join(new Uint8Array([4]), un64(jwk.x), un64(jwk.y));
  return { pub: b64u(pub), key: await S.importKey("jwk", { ...jwk, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]) };
}
export async function seal(text, sub) {
  const theirs = un64(sub.p256dh), me = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), mine = new Uint8Array(await S.exportKey("raw", me.publicKey));
  const shared = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(un64(sub.auth), shared, join(enc.encode("WebPush: info\0"), theirs, mine), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await S.importKey("raw", await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]), iv = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const body = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), mine, body);
}
const HOSTS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
export const okSub = s => HOSTS.test(s?.endpoint || "") && un64(s?.keys?.p256dh || "").length === 65 && un64(s?.keys?.auth || "").length === 16;

/** Sends one alert to every phone that turned them on. */
export async function push(env, msg) {
  const db = env.REVIEWS_DB; await ensurePush(db);
  const subs = (await db.prepare("SELECT * FROM push_subs").all()).results; if (!subs.length) return { sent: 0 };
  const v = await vapid(db); let sent = 0; const errors = [];
  await Promise.all(subs.map(async s => { try {
    const h = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + b64u(enc.encode(JSON.stringify({ aud: new URL(s.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: "mailto:peter@nitso.ai" })));
    const jwt = h + "." + b64u(await S.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, enc.encode(h)));
    const r = await fetch(s.endpoint, { method: "POST", headers: { Authorization: `vapid t=${jwt}, k=${v.pub}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" }, body: await seal(JSON.stringify(msg), s) });
    if (r.ok) sent++; else { errors.push(r.status + " " + (await r.text()).slice(0, 120)); if (r.status === 404 || r.status === 410) await db.prepare("DELETE FROM push_subs WHERE endpoint=?").bind(s.endpoint).run(); }
  } catch (e) { errors.push(String(e).slice(0, 120)); } }));
  return { sent, errors };
}

const usd = c => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
/** A new customer or a payment. Written down once, so Stripe sending it twice can't ring it twice. */
export async function win(env, w) {
  const db = env.REVIEWS_DB; await ensurePush(db);
  if (!(await db.prepare("INSERT OR IGNORE INTO wins (key, kind, shop, plan, amount, at) VALUES (?,?,?,?,?,?)").bind(w.key, w.kind, w.shop || null, w.plan || null, w.amount || 0, Date.now()).run()).meta?.changes) return { again: true };
  return push(env, w.kind === "paid" ? { title: `Cha-ching. ${usd(w.amount)} paid`, body: `${w.shop || "A client"}${w.plan ? ", " + w.plan : ""}` } : { title: "New customer", body: `${w.shop || "Someone"} started the free 14 days${w.plan ? ". " + w.plan : ""}.` });
}
