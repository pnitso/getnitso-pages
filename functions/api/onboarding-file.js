// Stores onboarding uploads (logo, team photo, work photos) in KV (ONB_FILES) and records the
// key on the D1 onboarding row. Keys are random, so a file link works only for whoever has it.
// GET ?k=<key> serves the file back (links go in the Close note).

const MAX = 15 * 1024 * 1024;
const OK_TYPES = /^(image\/(jpeg|png|webp|gif|svg\+xml|heic|heif)|application\/pdf|text\/csv|application\/vnd\.ms-excel|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)$/;

export async function onRequestPost({ request, env }) {
  const u = new URL(request.url);
  const id = parseInt(u.searchParams.get("id"), 10);
  const kind = (u.searchParams.get("kind") || "work").replace(/[^a-z_]/g, "").slice(0, 20);
  const type = (request.headers.get("Content-Type") || "").split(";")[0];
  if (!id || !OK_TYPES.test(type) || !env.ONB_FILES) return new Response("bad", { status: 400 });
  const row = await env.REVIEWS_DB.prepare("SELECT files, lead_id, created_at FROM onboarding WHERE id = ?").bind(id).first();
  if (!row) return new Response("no", { status: 404 });
  if (Date.now() - Date.parse(row.created_at.replace(" ", "T") + "Z") > 2 * 3600 * 1000) return new Response("late", { status: 403 });
  const files = JSON.parse(row.files || "[]");
  if (files.length >= 40) return new Response("full", { status: 413 });
  const buf = await request.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > MAX) return new Response("size", { status: 413 });
  const key = `${id}/${kind}/${crypto.randomUUID()}`;
  await env.ONB_FILES.put(key, buf, { metadata: { type } });
  files.push({ kind, key, type, bytes: buf.byteLength });
  await env.REVIEWS_DB.prepare("UPDATE onboarding SET files = ? WHERE id = ?").bind(JSON.stringify(files), id).run();
  return Response.json({ ok: true, key });
}

// Called once after the last upload: posts one Close note listing every file link.
export async function onRequestPut({ request, env }) {
  const id = parseInt(new URL(request.url).searchParams.get("id"), 10);
  const row = id && await env.REVIEWS_DB.prepare("SELECT files, lead_id FROM onboarding WHERE id = ?").bind(id).first();
  if (!row) return new Response("no", { status: 404 });
  const files = JSON.parse(row.files || "[]");
  if (env.CLOSE_API_KEY && row.lead_id && files.length) {
    const base = new URL(request.url).origin + "/api/onboarding-file?k=";
    const note = `ONBOARDING FILES (row #${id}), ${files.length} uploaded:\n` + files.map(f => `${f.kind}: ${base}${encodeURIComponent(f.key)}`).join("\n");
    await fetch("https://api.close.com/api/v1/activity/note/", { method: "POST",
      headers: { Authorization: "Basic " + btoa(env.CLOSE_API_KEY + ":"), "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: row.lead_id, note }) }).catch(() => {});
  }
  return Response.json({ ok: true, files: files.length });
}

export async function onRequestGet({ request, env }) {
  const k = new URL(request.url).searchParams.get("k") || "";
  if (!/^\d+\/[a-z_]+\/[0-9a-f-]{36}$/.test(k)) return new Response("no", { status: 404 });
  const { value, metadata } = await env.ONB_FILES.getWithMetadata(k, "arrayBuffer");
  if (!value) return new Response("no", { status: 404 });
  return new Response(value, { headers: { "Content-Type": metadata?.type || "application/octet-stream", "Cache-Control": "private, max-age=86400", "X-Robots-Tag": "noindex" } });
}
