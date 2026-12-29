// Runs the review texts, the missed-call nudges and the cold-email reply inbox. Called every 5 minutes by the nitso-reviews Worker. The Worker drops a one-time code in the
// shared database and sends it here, so there is no password to store in two places.
import { ensureReviewTables, runDue } from "../_lib/reviewtexts.js";
import { runAnswers } from "../_lib/answer.js";
import { runInbox } from "../_lib/inbox.js";
import { runDesk } from "../_lib/desktext.js";
import { runVm } from "../_lib/vmail.js";
import { runFunnel } from "../_lib/funnel.js";
import { runLeadLoad } from "../_lib/leadload.js";
import { runSetups } from "../_lib/slack.js";
import { runFollow } from "../_lib/scanfollow.js";
import { runFeed } from "../_lib/feed.js";
import { runNews } from "../_lib/news.js";
import { runFb } from "../_lib/fbpage.js";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env }) {
  const db = env.REVIEWS_DB; await ensureReviewTables(db);
  const code = request.headers.get("x-run-code") || "";
  if (!/^[a-f0-9]{48}$/.test(code)) return json({ error: "no" }, 403);
  const used = await db.prepare("DELETE FROM textback_settings WHERE k=? AND CAST(v AS INTEGER) > ?").bind("run:" + code, Date.now() - 300000).run();
  if (!used.meta?.changes) return json({ error: "no" }, 403);
  // One failing must never stop the other.
  const [reviews, answers, inbox, desk, vm, funnel, load, setups, follow] = await Promise.allSettled([runDue(env), runAnswers(env), runInbox(env), runDesk(env), runVm(env), runFunnel(env), runLeadLoad(env), runSetups(env), runFollow(env)]);
  const [news] = await Promise.allSettled([runNews(env)]);   // what clients get to hear about
  const [feed] = await Promise.allSettled([runFeed(env)]);   // last, so it sees what the others just did
  const [fb] = await Promise.allSettled([runFb(env)]);   // Facebook pages of the shops Robert got voicemail on
  const say = x => x.status === "fulfilled" ? x.value : { error: String(x.reason).slice(0, 200) };
  return json({ ...say(reviews), answers: say(answers), inbox: say(inbox), desk: say(desk), vm: say(vm), funnel: say(funnel), load: say(load), setups: say(setups), follow: say(follow), feed: say(feed), news: say(news), fb: say(fb) });
}
