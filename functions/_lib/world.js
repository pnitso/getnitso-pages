// Peter's HQ map: turns the day's real numbers (board.js) into what each helper on the map is doing. No made-up numbers: zero means that helper sits still.
export function scene(d) {
  d = d || {}; var R = d.robert || {}, S = d.sent || {}, N = d.nico || {}, G = d.game || null, calls = d.calls || [], n = function (x) { return x || 0; };
  var texts = (N.texts || []).filter(function (t) { return t.out; }).length, nc = N.calls || [], usd = d.scans && d.scans.usd || 0, clicks = (d.openers || []).filter(function (o) { return o.clicked; });
  var st = function (k, name, num, show, unit, sub, items) { return { k: k, name: name, n: num, show: show, unit: unit, sub: sub, h: "", busy: num > 0, items: items.slice(0, 6) }; };
  var plural = function (x, w) { return x + " " + w + (x === 1 ? "" : "s"); };
  var stations = [
    st("scan", "Nitsos", usd, "$" + usd.toFixed(2), "spent on scans", (d.back ? "That day. " : "Today. ") + "A new scan costs 1 to 10 cents.", d.back ? [] : clicks.map(function (o) { return { t: o.clicked, a: o.shop, b: o.page ? "Opened " + o.page : "Clicked the link" }; })),
    st("nico", "Nico", nc.length, String(nc.length), nc.length === 1 ? "call answered" : "calls answered", plural(texts, "text") + " sent", nc.map(function (c) { return { t: c.time, a: c.from, b: c.about || "Call answered" }; })),
    st("robert", "Robert", n(R.calls), String(n(R.calls)), n(R.calls) === 1 ? "call made" : "calls made", n(R.calls) ? n(R.people) + " people reached, " + plural(n(R.owners), "owner") + ", " + plural(n(R.vm), "voicemail") : "No calls logged", calls.filter(function (c) { return c.who === "Robert"; }).map(function (c) { return { t: c.time, a: c.shop, b: c.label }; })),
    st("inbox", "Inbox", (d.replies || []).length, String((d.replies || []).length), (d.replies || []).length === 1 ? "reply" : "replies", plural((d.hot || []).length, "shop") + " marked interested", (d.replies || []).map(function (r) { return { t: r.time, a: r.shop, b: r.said }; })),
    st("mail", "Mailer", n(S.day), String(n(S.day)), n(S.day) === 1 ? "email sent" : "emails sent", n(S.opened) + " opened, " + n(S.total) + " sent all time", (d.emails || []).map(function (e) { return { t: e.time, a: e.shop, b: e.opened ? "Opened at " + e.opened : e.ok ? "Sent" : "Didn't send" }; })),
    st("wins", "Sales", (d.wins || []).length, String((d.wins || []).length), (d.wins || []).length === 1 ? "sale" : "sales", plural((d.signups || []).length, "setup form") + " filled in, " + plural((d.clients || []).length, "client"), (d.wins || []).map(function (w) { return { t: w.time, a: w.shop, b: w.plan || w.kind }; }).concat((d.signups || []).map(function (x) { return { t: x.time, a: x.shop, b: "Filled in the setup form" }; })))
  ];
  stations[0].h = stations[0].items.length ? "Shops that clicked an email link lately" : "";
  var feed = calls.map(function (c) { return { at: c.at, t: c.time, k: c.who === "Robert" ? "robert" : "peter", a: (c.who === "You" ? "You" : c.who) + " called " + c.shop, b: c.label }; })
    .concat((d.replies || []).map(function (r) { return { at: r.at, t: r.time, k: "inbox", a: r.shop + " wrote back", b: r.said }; }))
    .concat(nc.map(function (c) { return { at: c.at, t: c.time, k: "nico", a: "Nico answered " + c.from, b: c.about || "" }; }))
    .concat((d.wins || []).map(function (x) { return { at: x.at || 0, t: x.time, k: "wins", a: "Sale: " + x.shop, b: x.plan || x.kind || "" }; }))
    .concat((d.signups || []).map(function (x) { return { at: x.at || 0, t: x.time, k: "wins", a: x.shop + " filled in the setup form", b: x.who || "" }; }))
    .sort(function (a, b) { return b.at - a.at; }).slice(0, 12);
  return { label: d.label || "", today: !d.back, bad: d.bad || [], stations: stations, feed: feed,
    peter: { n: G ? n(G.n) : calls.filter(function (c) { return c.who === "You"; }).length, goal: G ? G.goal : 10, streak: G ? n(G.streak) : null } };
}
