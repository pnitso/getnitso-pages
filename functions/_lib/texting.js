// Shared texting helpers for missed-call text-back and quote-form texts.
// Texts go out through Close (CLOSE_API_KEY) from the client's own Close number,
// so every text is logged on a lead and STOP replies are handled by Close.

export const API = "https://api.close.com/api/v1";
export const auth = env => ({ Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" });

export function e164(raw) {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d.length === 10 ? "+1" + d : null;
}
export const pretty = p => { const d = String(p).replace(/\D/g, "").slice(-10); return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`; };
export const fill = (t, vars) => String(t).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

export async function ensureTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS textback_clients (
      id INTEGER PRIMARY KEY, slug TEXT UNIQUE, business TEXT NOT NULL, close_number TEXT UNIQUE NOT NULL,
      owner_cell TEXT NOT NULL, owner_lead_id TEXT, enabled INTEGER DEFAULT 1,
      missed_text TEXT, quote_text TEXT, created_at TEXT DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS textback_log (
      id INTEGER PRIMARY KEY, client_id INTEGER, kind TEXT, phone TEXT, call_id TEXT UNIQUE,
      ok INTEGER, detail TEXT, at TEXT DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS textback_settings (k TEXT PRIMARY KEY, v TEXT)`),
  ]);
}

// Find or create the Close lead + contact for a phone number so the text can be logged on it.
export async function leadForPhone(env, phone, label, extraNote) {
  const H = auth(env);
  const q = encodeURIComponent(`phone_number:"${phone}"`);
  try {
    const r = await fetch(`${API}/lead/?query=${q}&_fields=id,contacts&_limit=1`, { headers: H });
    const j = await r.json();
    const lead = j.data?.[0];
    if (lead) return { lead_id: lead.id, contact_id: lead.contacts?.find(c => (c.phones || []).some(x => x.phone === phone))?.id || lead.contacts?.[0]?.id };
  } catch {}
  const r = await fetch(`${API}/lead/`, { method: "POST", headers: H, body: JSON.stringify({
    name: label, description: extraNote || "", contacts: [{ name: label, phones: [{ phone, type: "mobile" }] }] }) });
  const j = await r.json();
  return { lead_id: j.id, contact_id: j.contacts?.[0]?.id };
}

export async function sendSms(env, { from, to, text, lead_id, contact_id }) {
  const r = await fetch(`${API}/activity/sms/`, { method: "POST", headers: auth(env), body: JSON.stringify({
    lead_id, contact_id, local_phone: from, remote_phone: to, text, status: "outbox" }) });
  const body = await r.text();
  return { ok: r.ok, detail: body.slice(0, 300) };
}

export async function hmacHex(keyHex, msg) {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(keyHex.match(/../g).map(h => parseInt(h, 16))),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
