// The assistant on 425-732-8729 can text a caller the free trial link, or the free website preview link, while they're still on the phone.
// The AI only picks which plan. The words, the link and the number are decided here: it goes to the number
// that's calling, never to one said out loud, once per call, and never to someone who told us to stop.
import { sendSms, leadForPhone, e164, pretty } from "./texting.js";
import { LINE, LINKS, ensureDesk } from "./desktext.js";

const DAY = 86400000, OURS = [LINE, "+14257994814", "+14256064478"], MAX_DAY = 3;
export const PLANS = ["calls", "reviews", "master", "website"];
export const linkText = plan => `Hey, it's Nico from Nitso AI.\n\nHere's the link to ${plan === "website" ? "get a free preview of your new website" : "start your 14 free days"}: ${LINKS.page[plan]}\n\nQuestions? Just text back.\n\nReply STOP to opt out.`;

export async function textLink(env, call, plan, { now = Date.now(), send = sendSms, lead = leadForPhone } = {}) {
  const db = env.REVIEWS_DB; await ensureDesk(db);
  const desk = (await db.prepare("SELECT v FROM textback_settings WHERE k='retell_desk'").first())?.v;
  if (!desk || call?.agent_id !== desk || !call.call_id) return { sent: false, tell: "The text can't go out right now. They can start at getnitso dot com, and Peter will text them the link." };
  const to = e164(call.from_number);
  if (!to || OURS.includes(to)) return { sent: false, tell: "Their number isn't showing, so the text can't go out. They can start at getnitso dot com. Get their cell and say Peter will text them the link." };
  if (!PLANS.includes(plan)) plan = "calls";
  const p = await db.prepare("SELECT paused_until FROM desk_people WHERE phone=?").bind(to).first();
  if ((p?.paused_until || 0) > now + 30 * DAY) return { sent: false, tell: "This number asked us not to text it. They can start at getnitso dot com." };
  const id = "call:" + call.call_id;
  if (await db.prepare("SELECT 1 FROM desk_texts WHERE sms_id=?").bind(id).first()) return { sent: true, tell: "The link was already texted on this call. Don't send it again." };
  const n = await db.prepare("SELECT COUNT(*) n FROM desk_texts WHERE phone=? AND kind='call link' AND at>?").bind(to, now - DAY).first();
  if (n.n >= MAX_DAY && to !== "+14254430398") return { sent: false, tell: "They already have the link from an earlier call today." };
  const text = linkText(plan);
  // Written down first, so two requests at once can't send two texts.
  const mine = await db.prepare("INSERT OR IGNORE INTO desk_texts (sms_id, phone, dir, text, kind, note, at) VALUES (?,?,'out',?,'call link',?,?)").bind(id, to, text, plan, now).run();
  if (!mine.meta?.changes) return { sent: true, tell: "The link was already texted on this call. Don't send it again." };
  let r; try { const l = await lead(env, to, `Called us ${pretty(to)}`, "Called 425-732-8729 and asked the assistant for a link."); r = await send(env, { from: LINE, to, text, ...l }); } catch (e) { r = { ok: false, detail: String(e.message || e) }; }
  if (!r.ok) { await db.prepare("UPDATE desk_texts SET sms_id=NULL, kind='call link failed', note=? WHERE sms_id=?").bind(String(r.detail).slice(0, 200), id).run(); return { sent: false, tell: "The text didn't go through. They can start at getnitso dot com, and Peter will text them the link." }; }
  // So the texting side knows what they picked on the phone.
  await db.prepare("INSERT INTO desk_people (phone, plan, first_at) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET plan=excluded.plan").bind(to, plan, now).run();
  return { sent: true, tell: `Sent to the number they're calling from, ending in ${to.slice(-4)}. Tell them it's there.` };
}
