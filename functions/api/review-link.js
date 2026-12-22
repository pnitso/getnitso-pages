// Free Google review link finder for getnitso.com/google-review-link/
// POST {q} where q is a business name + city, or a Google Maps link.
// Returns {ok, results:[{id,name,address}]} or {ok:false, reason}.
// Name search needs the GOOGLE_PLACES_KEY secret (Places API New).
// Maps links are resolved without a key when they carry a place ID.

const J = (o, s = 200) => new Response(JSON.stringify(o), {
  status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

const PLACE_ID = /(ChIJ[A-Za-z0-9_-]{20,})/;

export function idFromUrl(u) {
  let s = u;
  try { s = decodeURIComponent(u); } catch {}
  const m = PLACE_ID.exec(s) || /place_?id[=:]([A-Za-z0-9_-]{20,})/i.exec(s);
  if (m) return m[1];
  // Share links carry the place as two hex numbers (0x...:0x...). A place ID is those same two
  // numbers packed as bytes and base64'd, so no key or lookup is needed.
  const h = /(?:!1s|ftid=)0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})/i.exec(s);
  return h ? idFromHex(h[1], h[2]) : null;
}

export function idFromHex(a, b) {
  const le = x => { let n = BigInt("0x" + x), o = []; for (let i = 0; i < 8; i++) { o.push(Number(n & 255n)); n >>= 8n; } return o; };
  const bytes = [0x0a, 0x12, 0x09, ...le(a), 0x11, ...le(b)];
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const isPlace = u => /^https?:\/\/((www|maps)\.google\.[a-z.]+\/maps(\/place\/|\?)|maps\.google\.[a-z.]+\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/|g\.page\/)/i.test(u);

export function nameFromUrl(u) {
  const m = /\/maps\/place\/([^/@?]+)/.exec(u);
  if (!m) { // phone share links often use ?q=Name, street, city
    try {
      const n = (new URL(u).searchParams.get("q") || "").split(",")[0].trim();
      return /^(place_id:|0x|-?[\d.]+$|https?:)/i.test(n) ? "" : n.slice(0, 80);
    } catch { return ""; }
  }
  try { return decodeURIComponent(m[1].replace(/\+/g, " ")).split(",")[0].trim().slice(0, 80); } catch { return ""; }
}

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return J({ ok: false, reason: "bad" }, 400); }
  const q = String(body.q || "").trim().slice(0, 300);
  if (q.length < 3) return J({ ok: false, reason: "short" }, 400);

  // A pasted link: Google Maps, maps.app.goo.gl, goo.gl/maps, or g.page
  if (/^https?:\/\//i.test(q)) {
    let host = "";
    try { host = new URL(q).hostname.toLowerCase(); } catch { return J({ ok: false, reason: "link" }); }
    if (!/(^|\.)(google\.[a-z.]+|goo\.gl|g\.page|g\.co|share\.google)$/.test(host)) return J({ ok: false, reason: "link" });
    let id = idFromUrl(q);
    let url = q;
    for (let hop = 0; !id && hop < 4; hop++) {
      let r;
      try { r = await fetch(url, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0" } }); } catch { break; }
      const loc = r.headers.get("location");
      if (!loc) {
        // Only read the page itself for a Maps place. A search or services page lists many shops, so we could pick the wrong one.
        if (r.ok && isPlace(url)) { const t = (await r.text()).slice(0, 400000); id = idFromUrl(t); }
        break;
      }
      url = new URL(loc, url).toString();
      id = idFromUrl(url);
    }
    if (!id) return J({ ok: false, reason: isPlace(url) ? "noid" : "notmaps" });
    return J({ ok: true, link: true, name: nameFromUrl(url), results: [{ id, name: "", address: "" }] });
  }

  if (!env.GOOGLE_PLACES_KEY) return J({ ok: false, reason: "nokey" });
  try {
    const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": env.GOOGLE_PLACES_KEY,
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress",
      },
      body: JSON.stringify({ textQuery: q, pageSize: 5 }),
    });
    if (!r.ok) return J({ ok: false, reason: "upstream" });
    const d = await r.json();
    const results = (d.places || []).map(p => ({
      id: p.id, name: p.displayName?.text || "", address: p.formattedAddress || "",
    }));
    return J({ ok: true, results });
  } catch {
    return J({ ok: false, reason: "upstream" });
  }
}
