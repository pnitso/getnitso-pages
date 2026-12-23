// Lets a page be added to a phone's home screen and open like an app: its own icon, full screen, straight to that page.
export const manifest = (name, short, start) => new Response(JSON.stringify({ name, short_name: short, start_url: start, id: start, scope: start, display: "standalone", background_color: "#1450BF", theme_color: "#1450BF",
  icons: [192, 512].flatMap(s => ["any", "maskable"].map(purpose => ({ src: `/brand/app-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose }))) }), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const appTags = title => `<link rel="manifest" href="?m=1"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="${esc(title)}">`;
