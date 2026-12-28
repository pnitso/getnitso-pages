// One-time, approved by Peter Dec 28: switch call recording back on for Robert in Close. Runs only while textback_settings recon = go, then writes what it saw.
import { API, auth } from "./texting.js";
const M = "memb_35Yc9I9GpESSodAzeKHMWhDk4TlQo6oZPNi7b8nyyi1";
export async function runRecon(env) {
  const db = env.REVIEWS_DB, claim = await db.prepare("UPDATE textback_settings SET v='working' WHERE k='recon' AND v='go'").run();
  if (!claim.meta?.changes) return null;
  const look = async () => { const r = await fetch(`${API}/membership/${M}/`, { headers: auth(env) }), j = await r.json().catch(() => ({})); return { status: r.status, user: j.user_id, rec: j.auto_record_calls }; };
  const out = {};
  try {
    out.before = await look();
    const r = await fetch(`${API}/membership/${M}/`, { method: "PUT", headers: auth(env), body: JSON.stringify({ auto_record_calls: "enabled" }) });
    out.put = r.status; if (!r.ok) out.err = (await r.text()).slice(0, 300);
    out.after = await look();
  } catch (e) { out.error = String(e).slice(0, 200); }
  await db.prepare("UPDATE textback_settings SET v=? WHERE k='recon'").bind(JSON.stringify(out)).run();
  return out;
}
