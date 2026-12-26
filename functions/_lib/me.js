// Peter's personal tab, kept apart from the business numbers. One row per day he ran, nothing else.
const ready = db => db.prepare("CREATE TABLE IF NOT EXISTS me_runs (day TEXT PRIMARY KEY, at INTEGER)").run();
// The day comes from his phone, so it's right wherever he is. A real date, not in the future anywhere on earth.
export const okDay = (s, now = Date.now()) => { const t = /^20\d\d-\d\d-\d\d$/.test(s) ? Date.parse(s + "T00:00:00Z") : NaN; return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === s && t <= now + 14 * 36e5; };
export async function runs(db) { await ready(db); return (await db.prepare("SELECT day FROM me_runs ORDER BY day").all()).results.map(r => r.day); }
export async function setRun(db, day, on, now = Date.now()) {
  await ready(db);
  await (on ? db.prepare("INSERT OR IGNORE INTO me_runs (day, at) VALUES (?,?)").bind(day, now) : db.prepare("DELETE FROM me_runs WHERE day=?").bind(day)).run();
  return runs(db);
}
