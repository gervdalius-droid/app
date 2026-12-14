/* =====================================================================
   Dėdės Baldai · offer app / Brėžiniai — pictures of the room for the customer (Brėžiniai → "Klientui")
   No 3-D engine: the room's own furniture (DBRoom.items3d — every board, front, worktop, leg as the Baldai 3-D view has it),
   its walls and a plank floor, drawn here in perspective at eye height, pixel by pixel on a canvas:
     · daylight from above and behind the eye with soft shadows (a shadow map with a blurred edge),
     · light from the sky and the room (lighter on faces turned up), darker in corners and gaps (ambient occlusion from depth),
     · the materials' colours and texture photos (DBLook, as in the 3-D view), a little sheen on fronts and worktops,
     · drawn twice as big and scaled down, so edges are smooth.
   DBShot.views(proj, infos)  → the places to look from: overall, another angle, each wall with furniture straight on
   DBShot.render(scene, view, w, h) → a canvas
   DBShot.shots({ proj, infos, w, h, progress }) → Promise [{ title, url (JPEG), w, h }]
   ===================================================================== */
(function (root) {
'use strict';
var RM = function () { return root.DBRoom; }, LK = function () { return root.DBLook; };
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function addS(a, b, s) { return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function avg(ps) { var s = [0, 0, 0]; ps.forEach(function (p) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }); return [s[0] / ps.length, s[1] / ps.length, s[2] / ps.length]; }
function rgbOf(c) {
  var s = String(c || '#dcdcdc'), m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
  m = /^#?([0-9a-f]{3})$/i.exec(s.trim()); if (m) return m[1].split('').map(function (h) { return parseInt(h + h, 16); });
  m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(s); if (m) return [+m[1], +m[2], +m[3]];
  try { var cv = document.createElement('canvas').getContext('2d'); cv.fillStyle = s; var h = cv.fillStyle; m = /^#([0-9a-f]{6})$/i.exec(h); if (m) return rgbOf(h); } catch (e) {}
  return [220, 220, 220];
}
/* plan (x right, y down) + height → a right-handed world (y up the plan), and back for the texture photos */
var W3 = function (p) { return [p[0], -p[1], p[2]]; }, P3 = function (w) { return [w[0], -w[1], w[2]]; };

/* ---------------------------------------------------------------- the scene: faces in the world, each with its look */
function scene(proj, infos) {
  var R = RM(), L = proj.layout, G = R.geo(L), H = +L.roomH > 0 ? +L.roomH : 2600, items = R.items3d(proj, infos || []), F = [], lk = LK();
  var face = function (plan, n, color, o, tx, cab) { F.push({ p:plan.map(W3), plan:plan, n:unit(n), rgb:rgbOf(color), o:o || {}, tx:tx || null, cab:cab == null ? null : cab }); };
  var boxF = function (tr, x0, x1, y0, y1, z0, z1, color, o, cab, tex) {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01 || z1 - z0 < 0.01) return;
    var c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(tr), cw = c.map(W3), ctr = avg(cw);
    var axes = tex ? [unit(sub(c[1], c[0])), unit(sub(c[3], c[0])), unit(sub(c[4], c[0]))] : null;
    [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach(function (f) {
      var pts = f.map(function (i) { return c[i]; }), n = unit(sub(avg(f.map(function (i) { return cw[i]; })), ctr));
      face(pts, n, color, o, tex ? lk.frame(tex.name, c[0], axes, tex.g || 0, unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))), [x1 - x0, y1 - y0, z1 - z0]) : null, cab);
    });
  };
  items.forEach(function (q) {
    var tn = q.o && q.o.tex && q.o.tex.name, tex = tn && lk && lk.has(tn) ? q.o.tex : null, o = Object.assign({ kind:q.kind || 'part' }, q.o);
    if (tn && lk && lk.color(tn)) q = Object.assign({}, q, { color:lk.color(tn) });   // the material's own look (a colour, or a photo's average)
    if (q.shape && root.DBPoly) {   // a shaped board: its outline's faces and a side face for every edge
      var S = q.shape, DP = root.DBPoly, o0 = W3(q.tr([0, 0, 0])), nOf = function (n) { return unit(sub(W3(q.tr(n)), o0)); };
      DP.tris(S.pts).forEach(function (t) {
        face(t.map(function (i) { return q.tr(DP.P(S.fr, S.pts[i][0], S.pts[i][1], 0)); }), nOf(S.fr.n), q.color, o, null, q.o.cab);
        face(t.map(function (i) { return q.tr(DP.P(S.fr, S.pts[i][0], S.pts[i][1], S.T)); }), nOf(S.fr.n.map(function (v) { return -v; })), q.color, o, null, q.o.cab);
      });
      DP.faces(S.fr, S.pts, S.T).slice(2).forEach(function (f) { face(f.pts.map(q.tr), nOf(f.n), q.color, o, null, q.o.cab); });
      return;
    }
    if (q.prism && root.DBPoly) {   // a shaped part as the Builder draws it (round_patches.py): its two faces and the sides between them
      var pr = q.prism, A = pr.a.map(q.tr), B = pr.b.map(q.tr), n0 = A.length, cw0 = avg(A.map(W3).concat(B.map(W3)));
      var nrm = function (pts) { var w = pts.map(W3), nn = unit(cross(sub(w[1], w[0]), sub(w[2], w[0]))); return dot(nn, sub(avg(w), cw0)) < 0 ? nn.map(function (v) { return -v; }) : nn; };
      root.DBPoly.tris(pr.l).forEach(function (t) { [A, B].forEach(function (S2) { var pts = t.map(function (i) { return S2[i]; }); face(pts, nrm(pts), q.color, o, null, q.o.cab); }); });
      for (var i = 0; i < n0; i++) { var j = (i + 1) % n0, pts = [A[i], A[j], B[j], B[i]]; face(pts, nrm(pts), q.color, o, null, q.o.cab); }
      return;
    }
    boxF(q.tr, q.e[0], q.e[1], q.e[2], q.e[3], q.e[4], q.e[5], q.color, o, q.o.cab, tex);
  });
  var fb = [Infinity, Infinity, -Infinity, -Infinity];
  F.forEach(function (f) { f.p.forEach(function (p) { fb[0] = Math.min(fb[0], p[0]); fb[1] = Math.min(fb[1], p[1]); fb[2] = Math.max(fb[2], p[0]); fb[3] = Math.max(fb[3], p[1]); }); });
  var furn = F.length;
  /* the walls (100 mm, behind their line; openings as the room has them) — an open side (an island by it) has none */
  G.forEach(function (g, wi) {
    if (L.walls[wi] && L.walls[wi].open) return;
    var a = g.P, t = 100, tr = function (p) { return [a[0] + g.d[0] * p[0] - g.n[0] * p[1], a[1] + g.d[1] * p[0] - g.n[1] * p[1], p[2]]; };
    (R.wallPieces ? R.wallPieces(L, wi, -t, g.len + t, H) : [[-t, g.len + t, 0, H]]).forEach(function (pc) { boxF(tr, pc[0], pc[1], 0, t, pc[2], pc[3], '#f2f0eb', { wall:wi, kind:'wall' }); });
    (R.opsOf ? R.opsOf(L) : []).forEach(function (op) { if (op.wall !== wi) return;
      R.opParts(op, t, L).forEach(function (q2) { var e = q2.e; boxF(tr, e[0], e[1], e[2], e[3], e[4], e[5], q2.color, { wall:wi, kind:q2.kind === 'glass' ? 'glass' : q2.kind === 'metal' ? 'metal' : 'op', alpha:q2.kind === 'glass' ? 0.3 : 0 }); }); });
    [g.P, [g.P[0] + g.d[0] * g.len, g.P[1] + g.d[1] * g.len]].forEach(function (p) { var w = W3([p[0], p[1], 0]); fb[0] = Math.min(fb[0], w[0]); fb[1] = Math.min(fb[1], w[1]); fb[2] = Math.max(fb[2], w[0]); fb[3] = Math.max(fb[3], w[1]); });
  });
  /* the floor: planks, 2 m past everything */
  var m = 2500, fl = [[fb[0] - m, fb[1] - m, 0], [fb[2] + m, fb[1] - m, 0], [fb[2] + m, fb[3] + m, 0], [fb[0] - m, fb[3] + m, 0]];
  F.push({ p:fl, plan:fl.map(P3), n:[0, 0, 1], rgb:[200, 178, 150], o:{ kind:'floor' }, tx:null, cab:null });
  return { F:F, furn:furn, H:H, proj:proj, G:G, L:L };
}

/* ---------------------------------------------------------------- the camera */
function camera(view, w, h) {
  var f = unit(sub(view.at, view.eye)), r = unit(cross(f, [0, 0, 1])), u = cross(r, f), foc = (h / 2) / Math.tan((view.fov || 50) * Math.PI / 360);
  return { e:view.eye, f:f, r:r, u:u, foc:foc, w:w, h:h };
}
function toCam(C, p) { var d = sub(p, C.e); return [dot(d, C.r), dot(d, C.u), dot(d, C.f)]; }
/* a polygon in camera space cut at the near plane */
function clipNear(ps, zn) {
  var out = [];
  for (var i = 0; i < ps.length; i++) { var a = ps[i], b = ps[(i + 1) % ps.length], ia = a[2] >= zn, ib = b[2] >= zn;
    if (ia) out.push(a);
    if (ia !== ib) { var t = (zn - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, zn]); } }
  return out;
}
/* the triangles of a polygon on the screen: x, y, 1/z per corner */
function screenTris(C, pts, zn) {
  var cs = clipNear(pts.map(function (p) { return toCam(C, p); }), zn); if (cs.length < 3) return [];
  var sp = cs.map(function (c) { return [C.w / 2 + C.foc * c[0] / c[2], C.h / 2 - C.foc * c[1] / c[2], 1 / c[2]]; }), out = [];
  for (var k = 1; k < sp.length - 1; k++) out.push([sp[0], sp[k], sp[k + 1]]);
  return out;
}
/* fill a triangle: cb(index, z) for every pixel centre inside it (z: depth along the view, perspective correct) */
function raster(tri, W, H, cb) {
  var a = tri[0], b = tri[1], c = tri[2], den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-9) return;
  var x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  var A0 = (b[1] - c[1]) / den, B0 = (c[0] - b[0]) / den, A1 = (c[1] - a[1]) / den, B1 = (a[0] - c[0]) / den;
  for (var y = y0; y <= y1; y++) { var sy = y + 0.5;
    for (var x = x0; x <= x1; x++) { var sx = x + 0.5, u = A0 * (sx - c[0]) + B0 * (sy - c[1]), v = A1 * (sx - c[0]) + B1 * (sy - c[1]), ww = 1 - u - v;
      if (u < -1e-7 || v < -1e-7 || ww < -1e-7) continue;
      var iz = u * a[2] + v * b[2] + ww * c[2]; cb(y * W + x, 1 / iz); } }
}

/* ---------------------------------------------------------------- the floor and the plain wood: patterns made here */
function plank(x, y) {   // light oak planks 180 mm wide, 1.2–2.2 m long, along x
  var row = Math.floor(y / 180), seed = Math.sin(row * 127.1) * 43758.5453, off = (seed - Math.floor(seed)) * 2000, len = 1200 + ((seed * 7) % 1 + 1) % 1 * 1000;
  var xx = x + off, k = Math.floor(xx / len), s2 = Math.sin(row * 31.7 + k * 17.3) * 9631.7; s2 -= Math.floor(s2);
  var base = 0.92 + s2 * 0.12, gr = 0.035 * Math.sin(y * 0.09 + Math.sin(xx * 0.004 + row) * 3) + 0.02 * Math.sin(y * 0.31 + xx * 0.0013);
  var seam = (y - row * 180 < 1.6 || xx - k * len < 1.6) ? 0.72 : 1;
  var f = (base + gr) * seam; return [196 * f, 168 * f, 133 * f];
}

/* a soft roll-off of the highlights (no burnt white), a touch of warmth */
function tone(v) { var x = v / 255; return 255 * (x < 0.8 ? x : 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2))); }
/* ---------------------------------------------------------------- one picture */
function render(S, view, w, h, ss) {
  ss = ss || 2; var W = w * ss, H = h * ss, C = camera(view, W, H), N = W * H, F = S.F, zn = 40;
  var depth = new Float32Array(N).fill(Infinity), fid = new Int32Array(N).fill(-1), hide = view.hide || {};
  var vis = F.map(function (f) { return !(f.cab != null && hide[f.cab]); });
  /* walls the eye stands behind are left out (as when a wall is taken away for a photo) */
  S.G.forEach(function (g, wi) { var n = [g.n[0], -g.n[1], 0], p = W3([g.P[0], g.P[1], 0]);
    if (dot(sub(view.eye, p), n) < 0 || (view.wall != null && view.wall !== wi)) F.forEach(function (f, i) { if (f.o.wall === wi) vis[i] = false; }); });   // a wall's own picture: that wall alone
  F.forEach(function (f, i) { if (!vis[i] || f.o.alpha) return; screenTris(C, f.p, zn).forEach(function (t) { raster(t, W, H, function (idx, z) { if (z < depth[idx] - 0.6) { depth[idx] = z; fid[idx] = i; } }); }); });   // faces in one plane: the first drawn stays (no flicker between them)
  /* the sun: from above, behind the eye and to its left; a shadow map along it */
  var sunD = unit(addS(addS([0, 0, 1.25], C.f, -0.55), C.r, -0.45)), SM = shadowMap(S, vis, sunD, 2048);
  var DBG = root.__shotDbg || {}, AO = DBG.noAO ? new Float32Array(N).fill(1) : occlusion(depth, W, H, C);
  var img = new Uint8ClampedArray(N * 4), samp = {}, eye = view.eye;
  var skyTop = [233, 236, 238], skyBot = [247, 246, 243];
  for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
    var idx = y * W + x, o = idx * 4, i = fid[idx];
    if (i < 0) { var t = y / H; img[o] = skyTop[0] + (skyBot[0] - skyTop[0]) * t; img[o + 1] = skyTop[1] + (skyBot[1] - skyTop[1]) * t; img[o + 2] = skyTop[2] + (skyBot[2] - skyTop[2]) * t; img[o + 3] = 255; continue; }
    var f = F[i], z = depth[idx], dx = (x + 0.5 - W / 2) / C.foc, dy = -(y + 0.5 - H / 2) / C.foc;
    var P = [eye[0] + z * (C.f[0] + C.r[0] * dx + C.u[0] * dy), eye[1] + z * (C.f[1] + C.r[1] * dx + C.u[1] * dy), eye[2] + z * (C.f[2] + C.r[2] * dx + C.u[2] * dy)];
    var n = f.n, V = unit(sub(eye, P)); if (dot(n, V) < 0) n = [-n[0], -n[1], -n[2]];
    var col;
    if (f.tx) { var sm = samp[i]; if (sm === undefined) { var ppm = C.foc / Math.max(200, dot(sub(avg(f.p), eye), C.f)) * Math.sqrt(Math.max(0.1, Math.abs(dot(n, V)))); sm = samp[i] = LK() ? LK().sampler(f.tx, ppm) : null; }
      if (sm) { var cv = sm(P[0], -P[1], P[2]); col = [cv >> 16 & 255, cv >> 8 & 255, cv & 255]; } else col = f.rgb; }
    else if (f.o.kind === 'floor') col = plank(P[0], P[1]);
    else if (f.o.wood) { var g2 = 1 + 0.03 * Math.sin(P[0] * 0.05 + P[1] * 0.02 + Math.sin(P[2] * 0.01) * 2) + 0.02 * Math.sin((P[0] + P[1] + P[2]) * 0.21); col = [f.rgb[0] * g2, f.rgb[1] * g2, f.rgb[2] * g2]; }
    else col = f.rgb;
    var sh = SM && !DBG.noSh ? SM.lit(P, n) : 1, dif = Math.max(0, dot(n, sunD)) * sh;
    var amb = (0.66 + 0.16 * n[2]) * AO[idx], spec = 0;
    var kind = f.o.kind, rough = kind === 'top' ? 26 : f.o.front ? 18 : kind === 'metal' || f.o.metal ? 40 : 0;
    if (rough) { var hv = unit([sunD[0] + V[0], sunD[1] + V[1], sunD[2] + V[2]]); spec = Math.pow(Math.max(0, dot(n, hv)), rough) * (f.o.metal ? 0.5 : 0.12) * sh; }
    var k = (amb + dif * 0.5) * 1.04, e = f.o.led ? 1.6 : 0;
    img[o] = tone(col[0] * (k + e) + 255 * spec); img[o + 1] = tone(col[1] * (k + e) + 250 * spec); img[o + 2] = tone(col[2] * (k + e) + 240 * spec); img[o + 3] = 255;
  }
  /* a fine dark line where two boards meet (the gaps between fronts, the edges of the carcass) */
  for (var y2 = 0; y2 < H - 1; y2++) for (var x2 = 0; x2 < W - 1; x2++) { var id = y2 * W + x2, a = fid[id]; if (a < 0 || a >= S.furn) continue;
    var b = fid[id + 1], c = fid[id + W], z0 = depth[id], na = F[a].n;
    var edge = function (j, q) { if (q === a || q < 0) return false; return Math.abs(depth[j] - z0) > 2 + z0 * 0.0015 || Math.abs(dot(F[q].n, na)) < 0.98; };   // two boards side by side in one plane: no line
    if (edge(id + 1, b) || edge(id + W, c)) { var oo = id * 4; img[oo] *= 0.8; img[oo + 1] *= 0.8; img[oo + 2] *= 0.8; } }
  /* glass last, seen through */
  F.forEach(function (f, i) { if (!vis[i] || !f.o.alpha) return; screenTris(C, f.p, zn).forEach(function (t) { raster(t, W, H, function (idx2, z) { if (z >= depth[idx2]) return; var oo = idx2 * 4, al = f.o.alpha;
    img[oo] = img[oo] * (1 - al) + 226 * al; img[oo + 1] = img[oo + 1] * (1 - al) + 236 * al; img[oo + 2] = img[oo + 2] * (1 - al) + 242 * al; }); }); });
  var big = document.createElement('canvas'); big.width = W; big.height = H; big.getContext('2d').putImageData(new ImageData(img, W, H), 0, 0);
  var cv2 = document.createElement('canvas'); cv2.width = w; cv2.height = h; var g = cv2.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, w, h);
  /* a soft vignette, as a camera has */
  var vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.62); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(30,25,20,0.16)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  return cv2;
}
/* the sun's depth over the scene (an orthographic map), looked up with a blurred edge (soft shadows) */
function shadowMap(S, vis, L, n) {
  var F = S.F, lf = [-L[0], -L[1], -L[2]], r = unit(cross(lf, Math.abs(lf[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1])), u = cross(r, lf);
  var lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], pr = function (p) { return [dot(p, r), dot(p, u), dot(p, lf)]; };
  F.forEach(function (f, i) { if (!vis[i] || f.o.kind === 'floor' || f.o.alpha) return; f.p.forEach(function (p) { var q = pr(p); lo[0] = Math.min(lo[0], q[0]); lo[1] = Math.min(lo[1], q[1]); hi[0] = Math.max(hi[0], q[0]); hi[1] = Math.max(hi[1], q[1]); }); });
  if (!isFinite(lo[0])) return null;
  var pad = 200; lo[0] -= pad; lo[1] -= pad; hi[0] += pad; hi[1] += pad;
  var sc = (n - 1) / Math.max(hi[0] - lo[0], hi[1] - lo[1]), D = new Float32Array(n * n).fill(Infinity);
  var sp = function (p) { var q = pr(p); return [(q[0] - lo[0]) * sc, (hi[1] - q[1]) * sc, q[2]]; };
  F.forEach(function (f, i) { if (!vis[i] || f.o.kind === 'floor' || f.o.alpha) return; var ps = f.p.map(sp);
    for (var k = 1; k < ps.length - 1; k++) { var a = ps[0], b = ps[k], c = ps[k + 1], den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-9) continue;
      var x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(n - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(n - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) { var sx = x + 0.5, sy = y + 0.5, uu = ((b[1] - c[1]) * (sx - c[0]) + (c[0] - b[0]) * (sy - c[1])) / den, vv = ((c[1] - a[1]) * (sx - c[0]) + (a[0] - c[0]) * (sy - c[1])) / den, ww = 1 - uu - vv;
        if (uu < -1e-6 || vv < -1e-6 || ww < -1e-6) continue; var z = uu * a[2] + vv * b[2] + ww * c[2], id = y * n + x; if (z < D[id]) D[id] = z; } } });
  var R = 2.2;   // the blur of the shadow's edge, in map pixels
  return { lit:function (p, nrm) {
    var q = sp(addS(p, nrm, 6)), s = 0, cnt = 0, bias = 12 + 18 * (1 - Math.abs(dot(nrm, L)));
    for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) { var xx = Math.round(q[0] + dx * R * 0.5), yy = Math.round(q[1] + dy * R * 0.5); cnt++;
      if (xx < 0 || yy < 0 || xx >= n || yy >= n) { s++; continue; } if (q[2] - bias <= D[yy * n + xx]) s++; }
    return s / cnt; } };
}
/* darker where the room closes in: from the depth around each pixel (corners, under the wall cabinets, the gaps) */
function occlusion(depth, W, H, C) {
  var AO = new Float32Array(W * H).fill(1), R = 45, dirs = [];   // small and close: corners and gaps, no halo round what stands in front
  for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2 + 0.3; dirs.push([Math.cos(a), Math.sin(a), 0.35 + 0.65 * ((k * 7) % 10) / 10]); }
  for (var y = 0; y < H; y += 1) for (var x = 0; x < W; x += 1) { var idx = y * W + x, z = depth[idx]; if (!isFinite(z)) continue;
    var rp = Math.min(16, Math.max(1.5, R * C.foc / z)), occ = 0;
    for (var k2 = 0; k2 < dirs.length; k2++) { var d = dirs[k2], xx = Math.round(x + d[0] * rp * d[2]), yy = Math.round(y + d[1] * rp * d[2]); if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      var dz = z - depth[yy * W + xx]; if (dz > 4 && dz < 150) occ += 1 - dz / 150; }
    AO[idx] = 1 - 0.45 * occ / dirs.length; }
  return AO;
}

/* ---------------------------------------------------------------- where to look from */
function bboxOf(S, pred) {
  var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (var i = 0; i < S.furn; i++) { var f = S.F[i]; if (pred && !pred(f)) continue; f.p.forEach(function (p) { for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }); }
  return isFinite(lo[0]) ? { lo:lo, hi:hi, c:[(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] } : null;
}
/* the eye on the line from the furniture's middle along dir, at eye height, as near as it can be with all of the box in the picture */
function fit(B, dir, eyeH, fov, aspect) {
  var at = [B.c[0], B.c[1], Math.min(1150, B.c[2])], corners = [];
  [B.lo[0], B.hi[0]].forEach(function (x) { [B.lo[1], B.hi[1]].forEach(function (y) { [B.lo[2], B.hi[2]].forEach(function (z) { corners.push([x, y, z]); }); }); });
  var ok = function (d) { var eye = [at[0] + dir[0] * d, at[1] + dir[1] * d, eyeH], C = camera({ eye:eye, at:at, fov:fov }, 1000 * aspect, 1000);
    return corners.every(function (p) { var c = toCam(C, p); if (c[2] < 60) return false; var sx = C.foc * c[0] / c[2] / (C.w / 2), sy = C.foc * c[1] / c[2] / (C.h / 2); return Math.abs(sx) <= 0.92 && Math.abs(sy) <= 0.9; }); };
  var lo = 300, hi = 40000; for (var k = 0; k < 30; k++) { var mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return { eye:[at[0] + dir[0] * hi, at[1] + dir[1] * hi, eyeH], at:at, fov:fov };
}
function views(S, aspect) {
  var L = S.L, G = S.G, P = S.proj, out = [], all = bboxOf(S); if (!all) return out;
  var T = function (lt, en) { return typeof LANG !== 'undefined' && LANG === 'en' ? en : lt; }, fov = 52;
  var on = G.map(function (g, wi) { return P.cabinets.map(function (c, i) { var it = L.items[c.id]; return it && it.wall === wi ? i : -1; }).filter(function (i) { return i >= 0; }); });
  var nW = function (g) { return [g.n[0], -g.n[1], 0]; }, sum = [0, 0, 0];
  G.forEach(function (g, wi) { if (on[wi].length && !(L.walls[wi] && L.walls[wi].open)) { var n = nW(g); sum[0] += n[0] * on[wi].length; sum[1] += n[1] * on[wi].length; } });
  if (Math.hypot(sum[0], sum[1]) < 1e-6) { var g0 = G[on.findIndex(function (k) { return k.length; })] || G[0]; sum = nW(g0); }
  var base = Math.atan2(sum[1], sum[0]), dirAt = function (a) { return [Math.cos(a), Math.sin(a), 0]; };
  var walls = on.filter(function (k) { return k.length; }).length;
  var off = walls > 1 ? 0.32 : 0.42;
  out.push(Object.assign({ title:T('Bendras vaizdas', 'Overall view'), hide:null }, fit(all, dirAt(base + off), 1650, fov, aspect)));
  out.push(Object.assign({ title:T('Kitu kampu', 'Another angle'), hide:null }, fit(all, dirAt(base - off), 1500, fov, aspect)));
  if (walls > 1) G.forEach(function (g, wi) {
    var ks = on[wi]; if (!ks.length) return; var set = {}; ks.forEach(function (i) { set[i] = 1; });
    var B = bboxOf(S, function (f) { return set[f.cab]; }); if (!B) return; var n = nW(g), front = -Infinity;
    for (var i = 0; i < S.furn; i++) { var f = S.F[i]; if (set[f.cab]) f.p.forEach(function (p) { front = Math.max(front, dot(p, n)); }); }
    var hide = {}; for (var j = 0; j < S.furn; j++) { var f2 = S.F[j]; if (f2.cab == null || set[f2.cab]) continue; if (dot(avg(f2.p), n) > front + 150) hide[f2.cab] = 1; }   // what stands in front of this wall: out of its picture
    var open = L.walls[wi] && L.walls[wi].open;
    out.push(Object.assign({ title:open ? T('Sala', 'Island') : T('Siena', 'Wall') + ' ' + 'ABCDEFGH'.charAt(wi), hide:hide, wall:wi }, fit(B, n, 1450, fov, aspect)));
  });
  return out.slice(0, 7);
}

/* ---------------------------------------------------------------- the pictures */
function ready(S, ms) {   // the texture photos decoded first (DBLook.tex is null while one loads)
  var lk = LK(); if (!lk) return Promise.resolve();
  var names = {}; S.F.forEach(function (f) { if (f.tx && f.tx.name) names[f.tx.name] = 1; });
  var t0 = Date.now();
  return new Promise(function (res) { var check = function () { var all = Object.keys(names).every(function (n) { return lk.tex(n); }); if (all || Date.now() - t0 > (ms || 8000)) res(); else setTimeout(check, 120); }; check(); });
}
function shots(o) {
  var w = o.w || 1920, h = o.h || 1200, S;
  try { S = scene(o.proj, o.infos); } catch (e) { return Promise.reject(e); }
  if (!S.furn) return Promise.reject(new Error(typeof LANG !== 'undefined' && LANG === 'en' ? 'No furniture placed yet' : 'Baldai dar nesustatyti'));
  var V = views(S, w / h), out = [];
  return ready(S).then(function () {
    S = scene(o.proj, o.infos);   // again, now with every photo's frame
    var i = 0;
    return new Promise(function (res, rej) {
      var next = function () {
        if (i >= V.length) { res(out); return; }
        var v = V[i++]; if (o.progress) o.progress(i, V.length, 0, v.title);
        setTimeout(function () {
          try { var cv = render(S, v, w, h, o.ss || 2); out.push({ title:v.title, url:cv.toDataURL('image/jpeg', 0.92), w:w, h:h }); } catch (e) { rej(e); return; }
          if (o.progress) o.progress(i, V.length, 1, v.title);
          setTimeout(next, 30);
        }, 30);
      };
      next();
    });
  });
}
root.DBShot = { scene:scene, views:views, render:render, shots:shots };
})(typeof window !== 'undefined' ? window : this);
