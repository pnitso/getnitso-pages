/* The homepage and scan bucket in 3D. index.html loads the built file, /bucket3d/bucket.js, and calls make().
   It answers to the same calls as the older flat bucket in index.html, which stays as the backup for phones that can't run 3D.
   Rebuild with `sh tools/bucket3d/build.sh`, then raise ?v= in index.html. */
import { makeBucket } from './scene.js';

export function make(el, slow) {
  const cv = document.createElement('canvas'), mask = 'linear-gradient(90deg,transparent,#000 4%,#000 96%,transparent),linear-gradient(transparent,#000 8%,#000 96%,transparent)';
  cv.setAttribute('aria-hidden', 'true'); cv.style.cssText = `position:absolute;inset:0;width:100%;height:100%;-webkit-mask:${mask};-webkit-mask-composite:source-in;mask:${mask};mask-composite:intersect`;
  el.appendChild(cv);
  let b; try { b = makeBucket(cv, { spread: .5, wide: 5 }); } catch (e) { cv.remove(); throw e; }
  let vis = [0, 0, 0, 0], pl = [0, 0, 0, 0], raf = 0, last = 0, mx = 0, my = 0, px = 0, py = 0, n = 0, sum = 0, level = 0, dead = false, name = 'Your business';
  const quit = () => { if (dead) return; dead = true; sim.stop(); cv.remove(); b.gl.dispose(); slow(); };
  cv.addEventListener('webglcontextlost', quit); el.addEventListener('pointerleave', () => { mx = my = 0; });
  if (document.fonts && document.fonts.load) document.fonts.load('800 40px Archivo').then(() => { if (!dead) { b.setName(name); if (!raf) sim.draw(); } }).catch(() => {});
  /* move each hole one step toward what the page asked for */
  const sync = () => b.state().forEach((s, i) => { if (!vis[i]) { if (s) b.close(i); } else if (!s) b.open(i); else if (pl[i] && s === 1) b.plug(i); else if (!pl[i] && s > 1) b.unplug(i); });
  /* a phone that can't keep up gets fewer pixels, then the flat bucket */
  const watch = ms => { if (window.soft3d || ms > 400) return; sum += ms; if (++n < 45) return; const avg = sum / n; n = sum = 0; if (avg < 30) return; if (avg > 70) return quit(); level++; if (level === 1) b.size(1.25); else if (level === 2) b.size(1); else if (avg > 45) quit(); };
  const loop = t => { raf = requestAnimationFrame(loop); const ms = last ? t - last : 16; last = t; sim.step(Math.min(.05, ms / 1000)); sim.draw(); watch(ms); };
  const sim = {
    start() { if (!raf && !dead) { last = 0; raf = requestAnimationFrame(loop); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
    step(dt) { while (dt > 1e-4 && !dead) { const q = Math.min(dt, 1 / 60); sync(); b.step(q); dt -= q; } },
    draw() { if (dead) return; px += (mx - px) * .06; py += (my - py) * .06; b.draw(px, py); }, resize() { b.size(); },
    stir(x, y) { mx = x / el.clientWidth * 2 - 1; my = y / el.clientHeight * 2 - 1; },
    story(on, p) { vis = [on, on, on, on]; pl = p; }, state(v, p) { vis = v; pl = p; }, say() {},
    name(t) { name = t; b.setName(t); }, low() { vis = [0, 0, 0, 0]; pl = [0, 0, 0, 0]; b.reset(0); },
    drop(k, x) { const at = x == null ? null : Math.max(-.8, Math.min(.8, (x / el.clientWidth - .5) * 5 * Math.max(1, el.clientWidth / el.clientHeight / 1.16))); for (let i = 0; i < k; i++) b.extra(at == null ? undefined : at, 3.9 + i * .3); } };
  return sim;
}
