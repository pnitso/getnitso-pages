// getnitso.com/r/<token>: the page a customer lands on from a review text.
// Everyone sees the Google button first, whatever they thought of the job. The private note is an extra, never a filter.
// A phone's link preview opens this page too, so only a real button tap counts.
import { ensureReviewTables } from "../_lib/reviewtexts.js";
import { sendSms, leadForPhone, pretty } from "../_lib/texting.js";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const row = (db, t) => /^[a-z0-9]{10}$/.test(t) ? db.prepare(`SELECT r.*, c.business, c.sender_name, c.review_url, c.close_number, c.owner_cell, c.owner_lead_id, c.id AS cid
  FROM review_texts r JOIN textback_clients c ON c.id=r.client_id WHERE r.token=?`).bind(t).first() : null;
const html = (body, title, s = 200) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>*{box-sizing:border-box;margin:0}body{font:17px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#0F172A;background:#fff}main{max-width:440px;margin:0 auto;padding:48px 24px}h1{font-size:28px;line-height:1.15;text-wrap:balance}p{color:#475569;margin-top:12px}button,.g{display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;border-radius:12px;font:600 17px system-ui,-apple-system,Arial,sans-serif;cursor:pointer;text-decoration:none}.g{background:#0F172A;color:#fff;border:0;margin-top:28px}.p{background:#fff;border:2px solid #CBD5E1;color:#0F172A;margin-top:12px}summary{list-style:none;display:flex;align-items:center;justify-content:center;min-height:56px;border:2px solid #CBD5E1;border-radius:12px;font-weight:600;cursor:pointer;margin-top:12px}summary::-webkit-details-marker{display:none}textarea{width:100%;min-height:120px;margin-top:16px;padding:12px;border:2px solid #CBD5E1;border-radius:12px;font:inherit}small{display:block;color:#64748B;margin-top:8px;font-size:14px}:focus-visible{outline:3px solid #FFC72C;outline-offset:2px}footer{margin-top:40px;font-size:13px;color:#64748B;text-align:center}</style><main>${body}<footer>Sent by Nitso AI</footer></main></html>`,
  { status: s, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export async function onRequestGet({ params, env }) {
  await ensureReviewTables(env.REVIEWS_DB);
  const r = await row(env.REVIEWS_DB, params.token);
  if (!r) return html("<h1>This link has expired</h1>", "Link expired", 404);
  const who = esc(r.sender_name || r.business);
  return html(`<h1>Thanks for choosing ${esc(r.business)}, ${esc(r.first_name)}</h1><p>How did we do? A Google review takes about 30 seconds and helps a small local shop more than you'd think.</p>
<form method="post"><input type="hidden" name="do" value="google"><button class="g">Leave a Google review</button></form>
<details><summary>Something not right? Tell ${who} directly</summary><form method="post"><input type="hidden" name="do" value="note"><textarea name="note" required maxlength="600" aria-label="What happened" placeholder="What happened?"></textarea><small>This goes straight to ${who}'s phone. You can still leave a Google review anytime.</small><button class="p">Send to ${who}</button></form></details>`, `How did we do? ${esc(r.business)}`);
}
export async function onRequestPost({ params, request, env }) {
  const db = env.REVIEWS_DB; await ensureReviewTables(db);
  const r = await row(db, params.token);
  if (!r) return html("<h1>This link has expired</h1>", "Link expired", 404);
  const f = await request.formData();
  if (f.get("do") !== "note") {
    await db.prepare("UPDATE review_texts SET clicked_at=COALESCE(clicked_at,?), next_at=NULL, status=CASE WHEN status='opted_out' THEN status ELSE 'clicked' END WHERE id=?").bind(Date.now(), r.id).run();
    return new Response(null, { status: 303, headers: { Location: r.review_url, "Cache-Control": "no-store" } });
  }
  const note = String(f.get("note") || "").replace(/\s+/g, " ").trim().slice(0, 600);
  // One private note per link, so the page can't be used to flood the owner.
  const claim = note && await db.prepare("INSERT OR IGNORE INTO textback_log (client_id, kind, phone, call_id, ok, detail) VALUES (?,'note',?,?,0,'pending')").bind(r.cid, r.phone, "note:" + r.token).run();
  let sent = !claim?.meta?.changes;
  if (claim?.meta?.changes) {
    await db.prepare("UPDATE review_texts SET next_at=NULL, status=CASE WHEN status='opted_out' THEN status ELSE 'replied' END WHERE id=?").bind(r.id).run();
    try {
      const lead = r.owner_lead_id || (await leadForPhone(env, r.owner_cell, `${r.business} (owner)`, "Text-back client owner")).lead_id;
      const x = await sendSms(env, { from: r.close_number, to: r.owner_cell, lead_id: lead, text: `${r.first_name} left you a private note: "${note}" Call them: ${r.phone}` });
      sent = x.ok;
      await db.prepare("UPDATE textback_log SET ok=?, detail=? WHERE call_id=?").bind(x.ok ? 1 : 0, JSON.stringify({ note, r: x.detail }).slice(0, 900), "note:" + r.token).run();
    } catch { sent = false; }
  }
  return html(sent
    ? `<h1>Thanks, ${esc(r.first_name)}. ${esc(r.sender_name || r.business)} has your note.</h1><p>If you'd still like to share your experience on Google, you can do that too.</p><form method="post"><input type="hidden" name="do" value="google"><button class="p">Leave a Google review</button></form>`
    : `<h1>That didn't go through</h1><p>Please text or call ${esc(r.business)} at <a href="tel:${r.close_number}">${pretty(r.close_number)}</a> and they'll take care of it.</p>`, "Thank you");
}
