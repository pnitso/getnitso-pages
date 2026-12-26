// Peter's HQ map: turns the day's real numbers (board.js) into what each helper on the map is doing. No made-up numbers: zero means that helper sits still.
export function scene(d) {
  d = d || {}; var R = d.robert || {}, S = d.sent || {}, N = d.nico || {}, G = d.game || null, calls = d.calls || [], n = function (x) { return x || 0; };
  var texts = (N.texts || []).filter(function (t) { return t.out; }).length, nc = N.calls || [], usd = d.scans && d.scans.usd || 0, sl = d.scans && d.scans.list || [], clicks = (d.openers || []).filter(function (o) { return o.clicked; });
  var st = function (k, name, num, show, unit, sub, items) { return { k: k, name: name, n: num, show: show, unit: unit, sub: sub, h: "", busy: num > 0, items: items.slice(0, 6) }; };
  var plural = function (x, w) { return x + " " + w + (x === 1 ? "" : "s"); };
  var stations = [
    st("scan", "Nitsos", sl.length, String(sl.length), sl.length === 1 ? "free scan run" : "free scans run", "$" + usd.toFixed(2) + " spent on scans " + (d.back ? "that day" : "today") + ". A new scan costs 1 to 10 cents.", sl.map(function (x) { return { t: x.time, a: x.shop, b: "Ran the free scan" }; }).concat(d.back ? [] : clicks.map(function (o) { return { t: o.clicked, a: o.shop, b: o.page ? "Opened " + o.page : "Clicked the link" }; }))),
    st("nico", "Nico", nc.length, String(nc.length), nc.length === 1 ? "call answered" : "calls answered", plural(texts, "text") + " sent", nc.map(function (c) { return { t: c.time, a: c.from, b: c.about || "Call answered" }; })),
    st("robert", "Robert", n(R.calls), String(n(R.calls)), n(R.calls) === 1 ? "call made" : "calls made", n(R.calls) ? n(R.people) + " people reached, " + plural(n(R.owners), "owner") + ", " + plural(n(R.vm), "voicemail") : "No calls logged", calls.filter(function (c) { return c.who === "Robert"; }).map(function (c) { return { t: c.time, a: c.shop, b: c.label }; })),
    st("inbox", "Inbox", (d.replies || []).length, String((d.replies || []).length), (d.replies || []).length === 1 ? "reply" : "replies", plural((d.hot || []).length, "shop") + " marked interested", (d.replies || []).map(function (r) { return { t: r.time, a: r.shop, b: r.said }; })),
    st("mail", "Mailer", n(S.day), String(n(S.day)), n(S.day) === 1 ? "email sent" : "emails sent", n(S.opened) + " opened, " + n(S.total) + " sent all time", (d.emails || []).map(function (e) { return { t: e.time, a: e.shop, b: e.opened ? "Opened at " + e.opened : e.ok ? "Sent" : "Didn't send" }; })),
    st("wins", "Sales", (d.wins || []).length, String((d.wins || []).length), (d.wins || []).length === 1 ? "sale" : "sales", plural((d.signups || []).length, "setup form") + " filled in, " + plural((d.clients || []).length, "client"), (d.wins || []).map(function (w) { return { t: w.time, a: w.shop, b: w.plan || w.kind }; }).concat((d.signups || []).map(function (x) { return { t: x.time, a: x.shop, b: "Filled in the setup form" }; })))
  ];
  stations[0].h = !sl.length && stations[0].items.length ? "Shops that clicked an email link lately" : "";
  // Every real thing that happened, in order, and the shops it happened to. The map plays these: nothing moves without one.
  var shops = {}, list = [], ev = [], RANK = { owner: 4, person: 3, hung: 2, vm: 1, none: 0, miss: 0 }, SAID = { owner: "Talked to the owner", person: "Talked to someone", vm: "Voicemail", hung: "Hung up", none: "Called, no note yet", miss: "Didn't reach anyone" };
  var shop = function (x) { var k = x.url || x.shop; if (!k) return null; var s = shops[k]; if (!s) { s = shops[k] = { name: x.shop || "A shop", url: x.url || null, call: "", mailed: false, opened: false, clicked: false, replied: false, scanned: false, last: 0, log: [] }; list.push(s); } return s; };
  var add = function (at, t, kind, who, s, a, b, more, line) { var e = { at: at || 0, t: t || "", kind: kind, who: who, s: s, a: a, b: b || "", res: more && more.res || "", sale: !!(more && more.sale) }; ev.push(e); if (s) { s.last = Math.max(s.last, e.at); s.log.push({ at: e.at, t: e.t, a: line, b: e.b }); } };
  calls.forEach(function (c) { var s = shop(c), k = c.kind || "none"; if (s && (!s.call || RANK[k] > RANK[s.call])) s.call = k; add(c.at, c.time, "call", c.who === "Robert" ? "robert" : "peter", s, (c.who === "You" ? "You" : c.who) + " called " + c.shop, c.label, { res: k }, (c.who === "You" ? "You" : c.who) + " called"); });
  (d.emails || []).forEach(function (e) { var s = shop(e); if (!s) return;
    if (e.ok) { s.mailed = true; add(e.at, e.time, "mail", "mail", s, "Mailer emailed " + e.shop, "", null, "Email sent"); }
    if (e.opened_at) { s.opened = true; add(e.opened_at, e.opened, "open", null, s, e.shop + " opened the email", "", null, "Opened the email"); }
    if (e.clicked_at) { s.clicked = true; add(e.clicked_at, e.clicked, "click", null, s, e.shop + " clicked the link", "", null, "Clicked the link"); } });
  (d.replies || []).forEach(function (r) { var s = shop(r); if (s) s.replied = true; add(r.at, r.time, "reply", "inbox", s, r.shop + " wrote back", r.said, null, "Wrote back"); });
  sl.forEach(function (x) { var s = shop({ shop: x.shop }); if (s) s.scanned = true; add(x.at, x.time, "scan", null, s, "Someone ran the free scan on " + x.shop, "", null, "Ran the free scan"); });
  nc.forEach(function (c) { add(c.at, c.time, "nico", "nico", null, "Nico answered " + c.from, c.about || ""); });
  (d.wins || []).forEach(function (x) { add(x.at, x.time, "win", null, null, "Sale: " + x.shop, x.plan || x.kind || "", { sale: true }); });
  (d.signups || []).forEach(function (x) { add(x.at, x.time, "win", null, null, x.shop + " filled in the setup form", x.who || ""); });
  ev = ev.map(function (e, i) { e.i = i; return e; }).sort(function (a, b) { return a.at - b.at || a.i - b.i; });
  list.forEach(function (s) { s.score = (s.clicked ? 8 : 0) + (s.replied ? 8 : 0) + (s.scanned ? 6 : 0) + (s.opened ? 4 : 0) + (RANK[s.call] || 0) + (s.mailed ? 1 : 0); });
  var top = list.slice().sort(function (a, b) { return b.score - a.score || b.last - a.last; }).slice(0, 12);
  var events = ev.map(function (e) { return { t: e.t, kind: e.kind, who: e.who, h: e.s ? top.indexOf(e.s) : -1, n: e.s ? e.s.name : "", a: e.a, b: e.b, res: e.res, sale: e.sale }; });
  var feed = events.slice().reverse().slice(0, 12).map(function (e) { return { t: e.t, k: e.who || e.kind, a: e.a, b: e.b }; });
  var shown = top.map(function (s) { var sum = [s.call ? SAID[s.call] : "", s.mailed ? "Emailed" : "", s.opened ? "Opened the email" : "", s.clicked ? "Clicked the link" : "", s.scanned ? "Ran the free scan" : "", s.replied ? "Wrote back" : ""].filter(Boolean).join(". ");
    return { name: s.name, url: s.url, call: s.call, mailed: s.mailed, opened: s.opened, clicked: s.clicked, replied: s.replied, scanned: s.scanned, sum: sum ? sum + "." : "", log: s.log.sort(function (a, b) { return a.at - b.at; }).map(function (l) { return { t: l.t, a: l.a, b: l.b }; }) }; });
  return { label: d.label || "", today: !d.back, bad: d.bad || [], stations: stations, feed: feed, shops: shown, more: list.length - top.length, events: events,
    peter: { n: G ? n(G.n) : calls.filter(function (c) { return c.who === "You"; }).length, goal: G ? G.goal : 10, streak: G ? n(G.streak) : null } };
}
