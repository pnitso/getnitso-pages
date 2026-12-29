import * as T from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
/* The leaking bucket, in 3D. Jobs (gold) pour in with the water. Four holes leak them. Four Nitso tools plug the holes. */
export const HOLES = [
  { k: 'calls',   a: -56, y: 1.44, v: 2.5 },
  { k: 'website', a:  56, y: 1.34, v: 2.6 },
  { k: 'reviews', a: -38, y: 0.62, v: 3.5 },
  { k: 'google',  a:  38, y: 0.54, v: 3.7 }];
/* round shapes get a black hairline where the surface turns away from the camera: nudge those pixels back */
const nudge = n => `\n{ vec3 vd = normalize(vViewPosition); float q = dot(${n}, vd); if (q < .06) ${n} = normalize(${n} + vd * (.06 - q)); }`;
T.ShaderChunk.normal_fragment_maps += nudge('normal'); T.ShaderChunk.clearcoat_normal_fragment_maps += '\n#ifdef USE_CLEARCOAT' + nudge('clearcoatNormal') + '\n#endif\n';
const H = 2.4, R0 = .84, R1 = 1.14, WALL = .035, G = 7.2, BR = .118, NAVY = 0x0B2E66, BLUE = 0x1F63DB, GOLD = 0xFFC81C;
const rad = d => d * Math.PI / 180, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const Rat = y => lerp(R0, R1, y / H), ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
let seed = 7; const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };

export function makeBucket(canvas, { name = 'Your business', spread = 1, wide = 6.1, onplug = () => {}, onleak = () => {} } = {}) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !window.soft3d });
  gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1.0; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  gl.setClearColor(0xffffff, 1); const scene = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, .1, 60);

  /* a photo studio to reflect: white room, two big soft lights, a blue floor bounce */
  { const s = new T.Scene(), box = new T.BoxGeometry(1, 1, 1), put = (c, i, x, y, z, w, h, d) => { const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); m.scale.set(w, h, d); s.add(m); };
    s.add(new T.Mesh(new T.SphereGeometry(20, 32, 16), new T.MeshBasicMaterial({ color: new T.Color(0xc4d3ea).multiplyScalar(.42), side: T.BackSide })));
    put(0xffffff, 9, -7, 6, 5, .2, 7, 5); put(0xffffff, 6.5, 8, 5, 2, .2, 8, 3); put(0xffffff, 5, 0, 11, 0, 9, .2, 6); put(0xfff0c8, 1.4, 0, -8, 0, 16, .2, 16); put(0x2a4f92, .6, 0, 2, 12, 12, 1.6, .2); put(0xffffff, 11, -5.4, 1, 7.4, .9, 13, .2); put(0xffffff, 7, 6.6, 1, 6, .5, 13, .2); put(0xffffff, 4, -7.6, 1, 4.4, .35, 13, .2);
    const p = new T.PMREMGenerator(gl); scene.environment = p.fromScene(s, .02).texture; scene.environmentIntensity = .82; p.dispose(); }
  const sun = new T.DirectionalLight(0xffffff, 2.5); sun.position.set(-3.2, 7, 4.2); sun.castShadow = true; sun.shadow.mapSize.setScalar(innerWidth < 820 ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 }); sun.shadow.radius = 9; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun);
  const floor = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ color: 0x173a7a, opacity: .17 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  /* soft dark contact patch right under the bucket */
  { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 40, 128, 128, 128); g.addColorStop(0, 'rgba(11,46,102,.55)'); g.addColorStop(.55, 'rgba(11,46,102,.16)'); g.addColorStop(1, 'rgba(11,46,102,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const m = new T.Mesh(new T.PlaneGeometry(3.3, 3.3), new T.MeshBasicMaterial({ map: (t => (t.colorSpace = T.SRGBColorSpace, t))(new T.CanvasTexture(c)), transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = .004; scene.add(m); }

  const B = new T.Group(); scene.add(B);           // everything that rocks with the bucket
  const plastic = (c, o = {}) => new T.MeshPhysicalMaterial({ color: c, roughness: .3, clearcoat: .7, clearcoatRoughness: .18, ...o });
  /* clear plastic: see-through face on, solid at the edges */
  const glass = (c, a0, a1, o = {}) => { const m = plastic(c, { transparent: true, roughness: .12, clearcoat: 1, clearcoatRoughness: .05, depthWrite: false, ...o });
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float fz=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),1.7); diffuseColor.a=mix(${a0.toFixed(3)},${a1.toFixed(3)},fz); float hl=min(outgoingLight.r,min(outgoingLight.g,outgoingLight.b)); diffuseColor.a=max(diffuseColor.a,clamp(hl*hl*.9,0.,.85));\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'g' + a0 + a1; return m; };
  const lathe = (pts, mat, seg = 96) => { const m = new T.Mesh(new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), seg), mat); return m; };

  const wallPts = [[0, .02], [R0 - .1, .02], [R0 - .02, .04], [Rat(.1), .1]]; for (let i = 1; i <= 14; i++) { const y = .1 + (H - .1) * i / 14; wallPts.push([Rat(y), y]); }
  const back = lathe(wallPts, glass(BLUE, .3, .7, { side: T.BackSide })); back.renderOrder = 1; B.add(back);
  const front = lathe(wallPts, glass(BLUE, .05, .92, { side: T.FrontSide })); front.renderOrder = 8; front.castShadow = true; B.add(front);
  const gold = plastic(GOLD, { roughness: .2, clearcoat: 1, clearcoatRoughness: .06 });
  /* rim, two stacking ribs and the foot */
  const ring = (y, w, h, out, mat = gold) => { const r = Rat(y), e = .022, m = lathe([[r - .01, y - h / 2], [r + out - e, y - h / 2], [r + out, y - h / 2 + e], [r + out, y + h / 2 - e], [r + out - e, y + h / 2], [r - w, y + h / 2], [r - w, y - h / 2]], mat, 128); m.castShadow = true; B.add(m); return m; };
  ring(H - .02, .05, .13, .085); const rib = glass(BLUE, .62, .95, { side: T.DoubleSide }); for (const y of [2.08, 1.95]) { const m = ring(y, .0, .055, .06, rib); m.renderOrder = 9; m.castShadow = false; }
  ring(.05, .02, .1, .03, plastic(0x1450BF));
  /* handle: steel wire, dark grip, resting back on the rim */
  const handle = new T.Group(); { const pts = []; for (let i = 0; i <= 40; i++) { const t = Math.PI * i / 40; pts.push(new T.Vector3(Math.cos(t) * (R1 + .1), Math.sin(t) * 1.32, 0)); } const cv = new T.CatmullRomCurve3(pts);
    const w = new T.Mesh(new T.TubeGeometry(cv, 90, .021, 12), new T.MeshStandardMaterial({ color: 0xaab4c4, metalness: 1, roughness: .28 })); w.castShadow = true;
    const g = new T.Mesh(new T.CapsuleGeometry(.075, .42, 8, 24), plastic(NAVY, { roughness: .5 })); g.rotation.z = Math.PI / 2; g.position.y = 1.32; g.castShadow = true; handle.add(w, g); handle.position.y = 2.2; B.add(handle);
    for (const s of [-1, 1]) { const b = new T.Mesh(new T.CylinderGeometry(.1, .115, .09, 32), gold); b.rotation.z = Math.PI / 2; b.position.set(s * (R1 + .05), 2.2, 0); b.castShadow = true; B.add(b); } }
  /* label */
  const LC = document.createElement('canvas'); LC.width = 1024; LC.height = 400; const tex = new T.CanvasTexture(LC); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  function setName(n) { const x = LC.getContext('2d'); x.clearRect(0, 0, 1024, 400); x.fillStyle = '#fff'; x.beginPath(); x.roundRect(6, 6, 1012, 388, 54); x.fill(); x.lineWidth = 12; x.strokeStyle = '#FFC72C'; x.beginPath(); x.roundRect(30, 30, 964, 340, 38); x.stroke();
    x.fillStyle = '#0B2E66'; x.textAlign = 'center'; x.textBaseline = 'middle'; const words = n.trim().split(/\s+/), lines = []; if (words.length > 1 && n.length > 11) { let best = 1, d = 1e9; for (let i = 1; i < words.length; i++) { const q = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (q < d) { d = q; best = i; } } lines.push(words.slice(0, best).join(' '), words.slice(best).join(' ')); } else lines.push(n);
    let s = lines.length > 1 ? 150 : 180; const f = () => { x.font = `800 ${s}px Archivo, Arial, sans-serif`; try { x.fontStretch = 'expanded'; } catch {} }; f(); while (s > 40 && Math.max(...lines.map(l => x.measureText(l).width)) > 860) { s -= 4; f(); } lines.forEach((l, i) => x.fillText(l, 512, 208 + (i - (lines.length - 1) / 2) * s * 1.02)); tex.needsUpdate = true; }
  { const a = .60, y0 = .98, y1 = 1.60, g = new T.CylinderGeometry(Rat(y1) + .008, Rat(y0) + .008, y1 - y0, 48, 1, true, -a, a * 2); const m = new T.Mesh(g, new T.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .42, clearcoat: .35, clearcoatRoughness: .3 })); m.position.y = (y0 + y1) / 2; m.renderOrder = 10; m.receiveShadow = true; B.add(m); }

  /* water inside: a body and a rippling top */
  const wMat = glass(0x2F86FF, .55, .74, { side: T.FrontSide, roughness: .2, clearcoat: .4 }), body = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 80, 1, true), wMat); body.renderOrder = 6; B.add(body);
  const RS = 12, AS = 64, tg = new T.BufferGeometry(), tp = new Float32Array((RS * AS + 1) * 3), ix = []; for (let r = 0; r < RS; r++) for (let a = 0; a < AS; a++) { const b = (a + 1) % AS, p = r * AS + a + 1, q = r * AS + b + 1; if (!r) ix.push(0, q, p); else { const o = p - AS, u = q - AS; ix.push(o, q, p, o, u, q); } } tg.setAttribute('position', new T.BufferAttribute(tp, 3)); tg.setIndex(ix);
  const top = new T.Mesh(tg, new T.MeshPhysicalMaterial({ color: 0x7CC0FF, transparent: true, opacity: .85, roughness: .06, clearcoat: 1, clearcoatRoughness: .03, side: T.DoubleSide, depthWrite: false })); top.renderOrder = 5; B.add(top);

  /* gold jobs */
  const N = 124, bg = new T.SphereGeometry(BR, 24, 16), bm = new T.MeshPhysicalMaterial({ color: 0xFFC41A, metalness: .3, roughness: .16, clearcoat: 1, clearcoatRoughness: .08, transparent: true, emissive: 0xffb400, emissiveIntensity: .16 }), balls = new T.InstancedMesh(bg, bm, N); balls.castShadow = true; balls.receiveShadow = true; balls.frustumCulled = false; balls.renderOrder = 7; scene.add(balls);
  const P = Array.from({ length: N }, () => ({ s: 0, p: new T.Vector3(0, -9, 0), v: new T.Vector3(), k: 1, t: 0, h: -1 }));   // s: 0 waiting, 1 in the air, 2 in the bucket, 3 leaving by a hole, 4 on the floor
  /* drops */
  const DN = 340, drops = new T.InstancedMesh(new T.SphereGeometry(1, 10, 8), new T.MeshPhysicalMaterial({ color: 0x6DB4FF, roughness: .05, clearcoat: 1, transparent: true, opacity: .95 }), DN); drops.frustumCulled = false; drops.renderOrder = 11; scene.add(drops); const D = Array.from({ length: DN }, () => ({ l: 0, p: new T.Vector3(), v: new T.Vector3(), r: .02 })); let dn = 0;
  function drop(x, y, z, vx, vy, vz, r) { const d = D[dn = (dn + 1) % DN]; d.l = 1; d.p.set(x, y, z); d.v.set(vx, vy, vz); d.r = r; }

  /* a stream of water along a falling path; the head and tail move, so it can start and be cut off */
  const water = (o = {}) => { const m = new T.MeshPhysicalMaterial({ color: 0x9AD2FF, roughness: .04, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .93, ...o }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float wf=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),1.5); outgoingLight=mix(outgoingLight,outgoingLight*vec3(.10,.36,.92),clamp(wf*1.25,0.,1.));\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'w'; return m; };
  const jm = water();
  function stream(seg = 40, rs = 14) { const g = new T.BufferGeometry(), p = new Float32Array((seg + 1) * rs * 3), id = []; for (let i = 0; i < seg; i++) for (let j = 0; j < rs; j++) { const a = i * rs + j, b = i * rs + (j + 1) % rs; id.push(a, b, a + rs, b, b + rs, a + rs); } g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setIndex(id); const m = new T.Mesh(g, jm); m.frustumCulled = false; m.renderOrder = 12; m.castShadow = true; m.visible = false; scene.add(m);
    const c = new T.Vector3(), tn = new T.Vector3(), n1 = new T.Vector3(), n2 = new T.Vector3(), up = new T.Vector3(0, 0, 1);
    return { m, set(path, s0, s1, r, now, ph) { m.visible = s1 - s0 > .012; if (!m.visible) return; for (let i = 0; i <= seg; i++) { const u = i / seg, s = lerp(s0, s1, u); path(s, c, tn); n1.crossVectors(up, tn).normalize(); n2.crossVectors(tn, n1).normalize(); const cap = Math.sqrt(clamp(Math.min(u / .035, (1 - u) / .06))); 
          for (let j = 0; j < rs; j++) { const a = j / rs * Math.PI * 2, f = s * 9 - now * 9; const w = r * cap * (1 - .32 * s) * (1 + .17 * Math.sin(f * 1.3 + ph + a * 2) + .1 * Math.sin(f * 2.9 - a * 3 + ph) + .05 * Math.sin(f * 6.1 + a)); const o = (i * rs + j) * 3, q = Math.cos(a) * w, z = Math.sin(a) * w * .86; p[o] = c.x + n1.x * q + n2.x * z; p[o + 1] = c.y + n1.y * q + n2.y * z; p[o + 2] = c.z + n1.z * q + n2.z * z; } } g.attributes.position.needsUpdate = true; g.computeVertexNormals(); } }; }
  const pour = stream(44, 16); pour.m.renderOrder = 4; const FACE = new T.Quaternion();

  /* holes, streams, puddles and plugs */
  const dark = new T.MeshStandardMaterial({ color: 0x07204d, roughness: .7 }), pudM = new T.MeshPhysicalMaterial({ color: 0x6FB6FF, transparent: true, opacity: .8, roughness: .03, clearcoat: 1, clearcoatRoughness: .02 });
  const ink = plastic(NAVY, { roughness: .35 }), white = plastic(0xffffff, { roughness: .3 });
  const ext = (sh, d = .035, b = .012) => { const g = new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 24 }); return g; };
  function icon(k) { const g = new T.Group(), add = (geo, mat, z = 0) => { const m = new T.Mesh(geo, mat); m.position.z = z; m.castShadow = true; g.add(m); return m; };
    if (k === 'calls') { const d = new SVGLoader().parse('<svg xmlns="http://www.w3.org/2000/svg"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>'), g0 = new T.ExtrudeGeometry(d.paths[0].toShapes(), { depth: 2.6, bevelEnabled: true, bevelThickness: .5, bevelSize: .35, bevelSegments: 3, curveSegments: 12 }); g0.translate(-12, -12, 0); const q = .0165; g0.scale(q, -q, q); const ix = g0.index, p = g0.attributes.position, nn = g0.attributes.normal; for (let i = 0; i < p.count; i += 3) for (const a of [p, nn]) { const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1); a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, x, y, z); } g0.computeVertexNormals(); add(g0, ink, 0); }
    if (k === 'website') { add(new RoundedBoxGeometry(.31, .23, .06, 4, .025), ink, .03); const b = add(new RoundedBoxGeometry(.265, .13, .03, 3, .012), white, .06); b.position.y = -.03; const c = add(new RoundedBoxGeometry(.13, .035, .02, 3, .008), gold, .08); c.position.set(0, -.045, .082); for (let i = 0; i < 3; i++) { const d = add(new T.SphereGeometry(.013, 12, 10), gold, .064); d.position.set(-.115 + i * .035, .08, .062); } }
    if (k === 'reviews') { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? .078 : .165, a = Math.PI / 2 + i * Math.PI / 5; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); add(ext(s, .03, .016), ink); }
    if (k === 'google') { const s = new T.Shape(); s.moveTo(0, -.18); s.bezierCurveTo(-.03, -.09, -.125, -.03, -.125, .06); s.absarc(0, .06, .125, Math.PI, 0, true); s.bezierCurveTo(.125, -.03, .03, -.09, 0, -.18); const h = new T.Path(); h.absarc(0, .06, .056, 0, Math.PI * 2, true); s.holes.push(h); add(ext(s, .03), ink); }
    return g; }
  const X = HOLES.map(h => ({ ...h, v: h.v * spread })).map((h, i) => { const a = rad(h.a), r = Rat(h.y), n = new T.Vector3(Math.sin(a), 0, Math.cos(a)), o = new T.Vector3(n.x * r, h.y, n.z * r), hole = new T.Group(); hole.position.copy(o); hole.lookAt(o.clone().add(n)); hole.rotateX(-Math.atan((R1 - R0) / H)); B.add(hole);
    const disc = new T.Mesh(new T.CircleGeometry(.082, 28), dark), edge = new T.Mesh(new T.TorusGeometry(.086, .019, 12, 28), plastic(0x0f3f9e)); disc.position.z = .012; edge.position.z = .012; disc.renderOrder = edge.renderOrder = 10; hole.add(disc, edge); hole.scale.setScalar(.001);
    const plug = new T.Group(), prof = [[0, 0], [.2, 0], [.232, .01], [.25, .03], [.256, .06], [.254, .09], [.245, .115], [.228, .132], [.21, .136], [.2, .13], [.197, .116], [.19, .112], [0, .112]], cap = lathe(prof, gold, 96); cap.rotation.x = Math.PI / 2; cap.castShadow = true; const stem = new T.Mesh(new T.CylinderGeometry(.08, .062, .22, 24), gold); stem.rotation.x = Math.PI / 2; stem.position.z = -.09; const ic = icon(h.k); ic.position.z = .112; ic.scale.setScalar(h.k === 'calls' ? .98 : h.k === 'website' ? .92 : 1.08); plug.add(cap, stem, ic); plug.visible = false; plug.traverse(m => { if (m.isMesh) m.renderOrder = 13; }); scene.add(plug);
    const T0 = (h.v * .16 + Math.sqrt((h.v * .16) ** 2 + 2 * G * (h.y - .02))) / G, vel = new T.Vector3(n.x * h.v, h.v * .16, n.z * h.v * .8), end = new T.Vector3(o.x + vel.x * T0, .012, o.z + vel.z * T0);
    const RR = [0, .3, .6, .8, .9, .95, .98, 1], RH = [1, 1, 1, .97, .85, .66, .4, 0], SA = 72, pv = [], pi = []; RR.forEach((q, r) => { for (let j = 0; j < SA; j++) { const b = j / SA * Math.PI * 2, w = q * (1 + (.12 * Math.sin(b * 3 + i * 2) + .08 * Math.sin(b * 5 + i) + .035 * Math.sin(b * 9 + i * 4))); pv.push(Math.cos(b) * w, Math.sin(b) * w * .8, RH[r] * .045); if (r) { const c = (j + 1) % SA, o = (r - 1) * SA, u = r * SA; pi.push(o + j, u + j, o + c, o + c, u + j, u + c); } } }); const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.Float32BufferAttribute(pv, 3)); pg.setIndex(pi); pg.computeVertexNormals(); const pud = new T.Mesh(pg, pudM); pud.rotation.x = -Math.PI / 2; pud.position.copy(end).add(new T.Vector3(n.x * .12, 0, .02)); pud.position.y = .006 + i * .0008; pud.renderOrder = 2; pud.scale.setScalar(.001); pud.receiveShadow = true; scene.add(pud);
    return { ...h, i, n, o, vel, T0, end, hole, plug, pud, js: stream(), open: 0, on: -1, off: -1, pl: 0, st: 0, pud1: 0, next: 0 }; });
  const pathOf = x => (s, c, t) => { c.set(x.o.x + x.vel.x * s, x.o.y + x.vel.y * s - .5 * G * s * s, x.o.z + x.vel.z * s); t.set(x.vel.x, x.vel.y - G * s, x.vel.z).normalize(); };

  /* the simulation */
  let now = 0, level = .5, target = 1.9, pourOn = true, pourT = 0, spawn = 0, rock = { x: 0, z: 0, vx: 0, vz: 0, y: 0, vy: 0 }, hop = 0; const tmp = new T.Vector3(), tm2 = new T.Vector3(), Q = new T.Quaternion(), M4 = new T.Matrix4(), Z = new T.Vector3(0, 0, 1);
  const live = () => X.filter(x => x.st === 1).length, inside = () => P.reduce((n, b) => n + (b.s === 2), 0);
  function newBall() { const b = P.find(b => !b.s); if (!b) return; b.s = 1; b.k = 1; b.p.set(rnd(-.07, .07), 5.6, rnd(-.07, .07)); b.v.set(rnd(-.12, .12), -3.4, rnd(-.12, .12)); }
  function open(i) { const x = X[i]; if (x.st) return; x.st = 1; x.on = now; x.off = -1; x.next = now + .25; for (let k = 0; k < 14; k++) drop(x.o.x, x.o.y, x.o.z, x.n.x * rnd(1, 3) + rnd(-.6, .6), rnd(0, 1.8), x.n.z * rnd(1, 3) + rnd(-.6, .6), rnd(.012, .034)); rock.vz += -x.n.x * .5; rock.vx += x.n.z * .3; onleak(i); }
  function plug(i) { const x = X[i]; if (x.st !== 1) return false; x.st = 2; x.pl = 0; x.plug.visible = true; return true; }
  function hit(x) { x.off = now; x.st = 3; rock.vz += -x.n.x * -1.35; rock.vx += -x.n.z * 1.0; rock.vy = .9; for (let k = 0; k < 34; k++) { const a = rnd(0, 6.28), q = rnd(.8, 2.6); drop(x.o.x + x.n.x * .08, x.o.y, x.o.z + x.n.z * .08, x.n.x * rnd(.3, 1.6) + Math.cos(a) * q * x.n.z, Math.sin(a) * q + .7, x.n.z * rnd(.3, 1.6) - Math.cos(a) * q * x.n.x, rnd(.012, .036)); } onplug(x.i); if (!X.some(x => x.st === 1 || x.st === 2)) hop = now + .9; }
  const surf = (x, z) => level + (.018 * Math.sin(x * 5 + now * 3.1) + .014 * Math.sin(z * 6 - now * 2.6) + .012 * Math.sin((x + z) * 9 + now * 4)) + (pourOn ? .03 * Math.cos(Math.hypot(x, z) * 16 - now * 13) * Math.exp(-Math.hypot(x, z) * 3.2) : 0);

  function step(dt) {
    now += dt; const leaks = live(), full = X.some(x => x.st === 3) && !X.some(x => x.st === 1 || x.st === 2);
    target = full ? 2.29 : leaks ? 1.98 - leaks * .095 : X.some(x => x.st) ? 1.98 : 1.93; level += (target - level) * (1 - Math.exp(-dt * (level < 1.4 ? 1.1 : .8)));
    pourT = clamp(pourT + (pourOn ? dt * 2.4 : -dt * 2.4));
    const cap = full ? 96 : leaks > 2 ? 24 : 42; spawn -= dt; if (pourOn && spawn <= 0 && inside() < cap) { newBall(); spawn = full ? .09 : now < 2 ? .07 : .2; }
    if (pourOn && pourT >= 1 && rnd() < dt * 34) { const a = rnd(0, 6.28), q = rnd(.35, 1.1); drop(Math.cos(a) * .12, level + .03, Math.sin(a) * .12, Math.cos(a) * q, rnd(.7, 1.7), Math.sin(a) * q, rnd(.01, .022)); }
    /* balls */
    for (const b of P) { if (!b.s) continue;
      if (b.s === 1) { b.v.y -= G * dt; b.p.addScaledVector(b.v, dt); if (b.p.y < level + .02) { b.s = 2; b.v.multiplyScalar(.45); b.v.x += rnd(-.9, .9); b.v.z += rnd(-.9, .9); for (let k = 0; k < 5; k++) drop(b.p.x, level + .03, b.p.z, rnd(-.7, .7), rnd(.8, 1.9), rnd(-.7, .7), rnd(.01, .024)); } }
      else if (b.s === 2) { const sy = surf(b.p.x, b.p.z), dep = clamp((sy + .04 - (b.p.y - BR)) / (2 * BR)); b.v.y += (-G + dep * G * 1.9) * dt; const dr = Math.exp(-dt * (dep > .1 ? 2.6 : .3)); b.v.multiplyScalar(dr); const r = Math.hypot(b.p.x, b.p.z) + 1e-5; if (pourOn && r < .5 && dep > .1) { b.v.x += b.p.x / r * 1.7 * dt; b.v.z += b.p.z / r * 1.7 * dt; } b.v.x += -b.p.z * .28 * dt; b.v.z += b.p.x * .28 * dt; b.p.addScaledVector(b.v, dt); }
      else if (b.s === 3) { const x = X[b.h]; b.t += dt; if (b.t < 0) { const u = 1 + b.t / .5; tmp.copy(x.o).addScaledVector(x.n, -.1); b.p.lerp(tmp, clamp(u * .35)); } else { pathOf(x)(b.t, b.p, tmp); if (b.t >= x.T0 - .02) { b.s = 4; b.p.y = BR; b.v.set(x.vel.x * .16 + rnd(-.25, .25), 1.5, x.vel.z * .3 + rnd(-.2, .3)); b.t = 0; for (let k = 0; k < 4; k++) drop(b.p.x, .05, b.p.z, rnd(-1, 1), rnd(.6, 1.6), rnd(-1, 1), rnd(.01, .026)); } } }
      else { b.t += dt; b.v.y -= G * dt; b.p.addScaledVector(b.v, dt); if (b.p.y < BR) { b.p.y = BR; b.v.y = b.v.y < -.5 ? -b.v.y * .42 : 0; b.v.x *= Math.exp(-dt * .5); b.v.z *= Math.exp(-dt * .5); } b.k = 1 - ss(.95, 1.5, b.t); if (b.t > 1.5) { b.s = 0; b.p.y = -9; } } }
    /* balls push each other and the wall */
    const I = P.filter(b => b.s === 2); for (let it = 0; it < 3; it++) { for (let i = 0; i < I.length; i++) for (let j = i + 1; j < I.length; j++) { const a = I[i], b = I[j]; tmp.subVectors(b.p, a.p); const d2 = tmp.lengthSq(), m = BR * 2.02; if (d2 < m * m && d2 > 1e-9) { const d = Math.sqrt(d2), q = (m - d) / d * .5; tmp.multiplyScalar(q); a.p.sub(tmp); b.p.add(tmp); const c = 1.6; a.v.addScaledVector(tmp, -c); b.v.addScaledVector(tmp, c); } }
      for (const b of I) { const lim = (b.p.y < H ? Rat(b.p.y) - WALL : R1 + .02 - clamp((b.p.y - H) / .5) * .5) - BR, r = Math.hypot(b.p.x, b.p.z); if (r > lim) { b.p.x *= lim / r; b.p.z *= lim / r; b.v.x *= .7; b.v.z *= .7; } if (b.p.y < BR + .05) b.p.y = BR + .05; } }
    for (const b of I) { const s = b.v.length(); if (s > 4) b.v.multiplyScalar(4 / s); }
    /* holes */
    for (const x of X) { x.open += ((x.st ? 1 : 0) - x.open) * (1 - Math.exp(-dt * 16)); x.hole.scale.setScalar(Math.max(.001, x.open));
      if (x.st === 1 || x.st === 2) { if (now > x.next && x.st === 1) { x.next = now + rnd(.5, .85); let best, d = 9; for (const b of P) if (b.s === 2) { const q = b.p.distanceTo(x.o); if (q < d) { d = q; best = b; } } if (best) { best.s = 3; best.h = x.i; best.t = -.3; } } }
      if (x.st === 2) { x.pl += dt / .62; if (x.pl >= 1) { x.pl = 1; hit(x); } }
      let s0 = 0, s1 = 0; if (x.on >= 0) { s1 = Math.min(x.T0, now - x.on); s0 = x.off >= 0 ? now - x.off : 0; x.js.set(pathOf(x), Math.min(s0, s1), s1, .072, now, x.i * 2); const run = s1 >= x.T0 && s0 < x.T0; if (run && rnd() < dt * 46) { const a = rnd(0, 6.28), q = rnd(.3, 1.3); drop(x.end.x, .05, x.end.z, Math.cos(a) * q + x.vel.x * .16, rnd(.7, 2), Math.sin(a) * q, rnd(.01, .028)); } x.pud1 += ((run ? 1 : 0) - x.pud1) * (1 - Math.exp(-dt * (run ? .9 : .42))); if (!run && s0 > x.T0 && x.pud1 < .02) x.on = -1; } else x.pud1 *= Math.exp(-dt); const pr = .46 * Math.pow(Math.max(0, x.pud1), .5); x.pud.scale.set(Math.max(.001, pr), Math.max(.001, pr), 1); x.pud.visible = pr > .06; }
    /* drops */
    for (const d of D) if (d.l > 0) { d.v.y -= G * dt; d.p.addScaledVector(d.v, dt); if (d.p.y < .01 || (d.v.y < 0 && d.p.y < level && Math.hypot(d.p.x, d.p.z) < Rat(level) - .02)) d.l = 0; }
    /* the bucket rocks when something hits it */
    rock.vx += (-rock.x * 210 - rock.vx * 9) * dt; rock.vz += (-rock.z * 210 - rock.vz * 9) * dt; rock.x += rock.vx * dt; rock.z += rock.vz * dt; if (hop && now > hop) { rock.vy = 2.5; hop = 0; for (const b of P) if (b.s === 2) b.v.y += rnd(1.3, 2.8); for (let k = 0; k < 30; k++) { const a = rnd(0, 6.28); drop(Math.cos(a) * .9, level + .1, Math.sin(a) * .9, Math.cos(a) * rnd(.2, 1.1), rnd(1.6, 3), Math.sin(a) * rnd(.2, 1.1), rnd(.014, .036)); } } rock.vy -= 12 * dt; rock.y += rock.vy * dt; if (rock.y < 0) { rock.y = 0; rock.vy = rock.vy < -.6 ? -rock.vy * .3 : 0; }
  }

  const ease = t => t * t * (2.2 - 1.2 * t);
  function draw(px = 0, py = 0) {
    B.rotation.set(rock.x, 0, rock.z); B.position.y = rock.y; handle.rotation.x = -rad(34) + rock.x * 2.2; B.updateMatrixWorld();
    body.scale.set(1, 1, 1); { const p = body.geometry.attributes.position, y0 = .05, y1 = level, r0 = Rat(y0) - WALL, r1 = Rat(y1) - WALL; for (let i = 0; i < p.count; i++) { const u = i < p.count / 2, a = (i % (p.count / 2)) / 80 * Math.PI * 2, r = u ? r1 : r0, x = Math.sin(a) * r, z = Math.cos(a) * r; p.setXYZ(i, x, u ? surf(x, z) : y0, z); } p.needsUpdate = true; if (!body.userData.n || now % .4 < .02) { body.geometry.computeVertexNormals(); body.userData.n = 1; } }
    { const r1 = Rat(level) - WALL; tp[0] = 0; tp[1] = surf(0, 0); tp[2] = 0; for (let r = 0; r < RS; r++) for (let a = 0; a < AS; a++) { const q = (r + 1) / RS * r1, t = a / AS * Math.PI * 2, x = Math.sin(t) * q, z = Math.cos(t) * q, o = (r * AS + a + 1) * 3; tp[o] = x; tp[o + 1] = surf(x, z); tp[o + 2] = z; } tg.attributes.position.needsUpdate = true; tg.computeVertexNormals(); }
    P.forEach((b, i) => { tmp.copy(b.p); if (b.s === 2) tmp.applyMatrix4(B.matrixWorld); M4.makeScale(b.k, b.k, b.k); M4.setPosition(tmp); if (!b.s) M4.makeScale(0, 0, 0); balls.setMatrixAt(i, M4); }); balls.instanceMatrix.needsUpdate = true;
    D.forEach((d, i) => { if (d.l > 0) { M4.makeScale(d.r, d.r * (1 + Math.min(1, Math.abs(d.v.y) * .2)), d.r); M4.setPosition(d.p); } else M4.makeScale(0, 0, 0); drops.setMatrixAt(i, M4); }); drops.instanceMatrix.needsUpdate = true;
    pour.set((s, c, t) => { c.set(.02 * Math.sin(s * 5 + now * 2), lerp(6.4, level - .06, s), .02 * Math.cos(s * 4 + now * 2.3)); t.set(0, -1, 0); }, pourOn ? 0 : 1 - pourT, pourOn ? pourT : 1, .115, now * .7, 0);
    for (const x of X) if (x.plug.visible) { x.hole.getWorldPosition(tm2); x.hole.getWorldQuaternion(Q); tmp.copy(Z).applyQuaternion(Q); const u = x.st === 3 ? 1 : ease(x.pl), far = (1 - u); const sq = x.st === 3 ? Math.exp(-(now - x.off) * 9) * Math.cos((now - x.off) * 34) : 0; const sd = Math.sign(x.a), lo = x.i > 1; x.plug.position.copy(tm2).addScaledVector(tmp, .016 + far * .9); x.plug.position.x += sd * far * (lo ? .75 : .45); x.plug.position.y += Math.sin(u * Math.PI) * .3 + far * (lo ? -.05 : 1.15); x.plug.position.z += far * 1.5; x.plug.quaternion.copy(Q).slerp(FACE, lerp(x.i < 2 ? .5 : .34, 1, Math.min(1, far * 2))); x.plug.rotateZ(sd * far * 2.2); x.plug.rotateX(far * .5); x.plug.scale.set(1 + sq * .16, 1 + sq * .16, 1 - sq * .3).multiplyScalar(ss(0, .22, u + (x.st === 3 ? 1 : 0)) * (1 + Math.sin(u * Math.PI) * .25)); }
    const asp = cam.aspect, w = wide, hgt = 4.3, f = Math.tan(rad(cam.fov / 2)), dist = Math.max(hgt / 2 / f, w / 2 / f / asp); const az = rad(px * 9 + Math.sin(now * .35) * 2.2), el = rad(13 + py * 5); cam.position.set(Math.sin(az) * Math.cos(el) * dist, 1.4 + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist); cam.lookAt(0, 1.5, 0);
    gl.render(scene, cam);
  }
  let cap = 9; function size(max) { if (max) cap = max; const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; gl.setPixelRatio(Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.75, cap)); gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  const proj = (i, out = 0) => { const x = X[i]; x.hole.getWorldPosition(tmp); tmp.addScaledVector(x.n, out).project(cam); return [(tmp.x * .5 + .5) * canvas.clientWidth, (-tmp.y * .5 + .5) * canvas.clientHeight]; };
  setName(name); size();
  function unplug(i) { const x = X[i]; if (x.st < 2) return; x.st = 0; x.plug.visible = false; open(i); }
  function close(i) { const x = X[i]; if (x.st === 1 || x.st === 2) x.off = now; x.st = 0; x.plug.visible = false; }
  return { step, draw, unplug, close, gl, size, open, plug, setName, proj, state: () => X.map(x => x.st), time: () => now, extra: (x = rnd(-.07, .07), y = 5.6) => { const b = P.find(b => !b.s); if (b) { newBall(); b.p.x = x; b.p.y = y; } }, info: () => ({ inside: inside(), level, calls: gl.info.render.calls, tris: gl.info.render.triangles }),
    reset(pre = 100) { now = 0; level = .5; hop = 0; for (const b of P) { b.s = 0; b.p.y = -9; } for (const x of X) { x.st = 0; x.on = x.off = -1; x.open = 0; x.pud1 = 0; x.plug.visible = false; x.js.m.visible = false; } pourT = 0; for (let i = 0; i < pre; i++) step(1 / 60); } };
}
