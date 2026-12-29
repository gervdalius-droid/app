/* CNC Studio — 3D stack: slice a solid into sheet-thick layers, place dowel holes, nest the layers on sheets.
   Units mm. Plan coordinates start at 0,0. Layer 0 is the bottom. */
const STACK = (() => {
  const C = typeof ClipperLib !== 'undefined' ? ClipperLib : require('./clipper.min.js');
  const SC = 1000;
  const toC = (p) => p.map((q) => ({ X: Math.round(q[0] * SC), Y: Math.round(q[1] * SC) }));
  const fromC = (p) => p.map((q) => [q.X / SC, q.Y / SC]);
  const area = (p) => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const u = p[i], v = p[(i + 1) % n]; a += u[0] * v[1] - v[0] * u[1]; } return a / 2; };
  const ccw = (p) => (area(p) < 0 ? p.slice().reverse() : p);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const bbox = (loops) => { const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (const l of loops) for (const p of l) { b.x0 = Math.min(b.x0, p[0]); b.y0 = Math.min(b.y0, p[1]); b.x1 = Math.max(b.x1, p[0]); b.y1 = Math.max(b.y1, p[1]); } return b; };

  function offset(paths, d) {
    if (Math.abs(d) < 1e-9) return paths.map((p) => p.slice());
    const co = new C.ClipperOffset(2, 0.1 * SC); co.AddPaths(paths.map(toC), C.JoinType.jtRound, C.EndType.etClosedPolygon);
    const s = new C.Paths(); co.Execute(s, d * SC); return s.map(fromC).filter((p) => p.length > 2 && Math.abs(area(p)) > 0.01);
  }
  function bool(a, b, type) {
    const c = new C.Clipper(); c.AddPaths(a.map(toC), C.PolyType.ptSubject, true); if (b.length) c.AddPaths(b.map(toC), C.PolyType.ptClip, true);
    const s = new C.Paths(); c.Execute(type, s, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero); return s.map(fromC).filter((p) => p.length > 2);
  }
  const inter = (a, b) => bool(a, b, C.ClipType.ctIntersection), diff = (a, b) => bool(a, b, C.ClipType.ctDifference);
  function inRegion(paths, p) { const pt = { X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }; let k = 0; for (const q of paths) { const r = C.Clipper.PointInPolygon(pt, toC(q)); if (r === -1) return true; if (r === 1) k += area(q) > 0 ? 1 : -1; } return k > 0; }
  const perim = (p) => p.reduce((s, q, i) => s + dist(q, p[(i + 1) % p.length]), 0);
  function along(p, d) { let acc = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], l = dist(a, b); if (acc + l >= d) { const t = l ? (d - acc) / l : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } acc += l; } return p[0].slice(); }

  // Plan outline at 0,0: rounded rectangle, ellipse, or a drawn shape (points)
  function plan(P) {
    let pts;
    if (P.shape === 'ellipse') { const n = 180; pts = []; for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; pts.push([P.W / 2 + (P.W / 2) * Math.cos(a), P.D / 2 + (P.D / 2) * Math.sin(a)]); } }
    else if (P.shape === 'custom' && P.pts && P.pts.length > 2) { const b = bbox([P.pts]); pts = P.pts.map((p) => [p[0] - b.x0, p[1] - b.y0]); }
    else {
      const W = P.W, D = P.D, r = Math.max(0, Math.min(P.R || 0, W / 2, D / 2)); pts = [];
      if (r < 0.01) pts = [[0, 0], [W, 0], [W, D], [0, D]];
      else { const n = Math.max(6, Math.ceil(r / 2)); for (const [cx, cy, a0] of [[W - r, r, -90], [W - r, D - r, 0], [r, D - r, 90], [r, r, 180]]) for (let i = 0; i <= n; i++) { const a = ((a0 + (90 * i) / n) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } }
    }
    return ccw(pts);
  }
  // How far the outline steps in at height z because of the top / bottom edge (round-over or chamfer)
  function insetAt(z, P, H) {
    let s = 0;
    if (P.rTop > 0 && z > H - P.rTop) { const u = H - z; s = Math.max(s, P.topKind === 'chamfer' ? P.rTop - u : P.rTop - Math.sqrt(Math.max(0, P.rTop * P.rTop - (P.rTop - u) * (P.rTop - u)))); }
    if (P.rBot > 0 && z < P.rBot) { const u = z; s = Math.max(s, P.botKind === 'chamfer' ? P.rBot - u : P.rBot - Math.sqrt(Math.max(0, P.rBot * P.rBot - (P.rBot - u) * (P.rBot - u)))); }
    return Math.max(0, s);
  }

  // lines for dowels inside a region that is already set in from its edges:
  // ring = the middle of the band; otherwise a set distance further in
  function centreLoops(Cr, ring, D) {
    if (!Cr.length) return [];
    // deepest inset that still leaves something (to ~0.2 mm); a square-joint offset is enough for the yes/no test and far quicker
    const cb = bbox(Cr); let lo = 0, hi = Math.min(cb.x1 - cb.x0, cb.y1 - cb.y0) / 2 + 1;
    const leaves = (m) => { const co = new C.ClipperOffset(2, 0.5 * SC), out = new C.Paths(); co.AddPaths(Cr.map(toC), C.JoinType.jtSquare, C.EndType.etClosedPolygon); co.Execute(out, -m * SC); return out.some((q) => Math.abs(C.Clipper.Area(q)) > 0.01 * SC * SC); };
    // band of constant width w: area = w × (outer + inner length) / 2, so the centre line is area / (outer + inner) in
    const bandHalf = ring ? Math.abs(Cr.reduce((a, p) => a + area(p), 0)) / Cr.reduce((a, p) => a + perim(p), 0) : 0;
    const want = (ring ? bandHalf : D.inset ?? 30) / (ring ? 0.99 : 0.95); // usually there is room for the wanted line: one test instead of a search
    if (leaves(want)) lo = want; else while (hi - lo > 0.2) { const m = (lo + hi) / 2; if (leaves(m)) lo = m; else hi = m; }
    const delta = ring ? Math.min(bandHalf, lo * 0.99) : Math.min(lo * 0.95, D.inset ?? 30);
    return offset(Cr.filter((p) => area(p) > 0), -delta).filter((p) => area(p) > 0); // a line at this distance in from the outside
  }
  // where the vertical centre line crosses the bottom of a loop, as a length along it
  function bottomMid(L) {
    const b = bbox([L]), mx = (b.x0 + b.x1) / 2; let s0 = 0, by = Infinity, acc = 0;
    for (let i = 0; i < L.length; i++) { const a = L[i], c = L[(i + 1) % L.length], l = dist(a, c); if ((a[0] - mx) * (c[0] - mx) <= 0 && Math.abs(c[0] - a[0]) > 1e-12) { const t = (mx - a[0]) / (c[0] - a[0]), y = a[1] + (c[1] - a[1]) * t; if (y < by) { by = y; s0 = acc + t * l; } } acc += l; }
    return s0;
  }

  /* ---------- brick bond: how split layers are cut, and dowels inside the overlaps ----------
     Every layer is cut into N parts so that each joint sits over the middle of a part in the layers above and below.
     Rings: N cuts straight across the band, half a part further round on every other layer.
     Full layers: rows of bricks or planks; the cut pattern is chosen so neighbouring layers cross or shift by half a part. */
  const splitN = (s) => { if (!s || s === 'none') return 1; if (s === 'alt' || s === 'x' || s === 'y') return 2; if (s === 'cross') return 4; const n = Math.round(+s); return n > 1 ? Math.min(24, n) : 1; };
  const KERF = 0.01; // cuts are drawn as a 0.01 mm slit, so they work on any outline
  const slit = (a, b) => { const l = dist(a, b) || 1, nx = (-(b[1] - a[1]) / l) * KERF / 2, ny = ((b[0] - a[0]) / l) * KERF / 2; return ccw([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]); };
  const inside = (paths, p) => { let w = 0; for (const q of paths) for (let i = 0, n = q.length; i < n; i++) { const a = q[i], b = q[(i + 1) % n]; if (a[1] <= p[1] ? b[1] > p[1] : b[1] <= p[1]) { const c = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]); if (b[1] > a[1] ? c > 0 : c < 0) w += b[1] > a[1] ? 1 : -1; } } return w > 0; };
  // loose pieces of a region: each outside loop with the holes that lie in it
  function islands(reg) { const outs = reg.filter((p) => area(p) > 1), ins = reg.filter((p) => area(p) < -1); return outs.map((o) => [o, ...ins.filter((h) => inside([o], h[0]))]); }
  // a point well inside a piece: the middle of the widest gap on a few scan lines
  function innerPt(reg) {
    const b = bbox(reg); let best = null;
    for (const f of [0.5, 0.31, 0.69, 0.13, 0.87]) {
      const y = b.y0 + (b.y1 - b.y0) * f + 0.00037, xs = [];
      for (const q of reg) for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length]; if ((a[1] > y) !== (c[1] > y)) xs.push(a[0] + ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1])); }
      xs.sort((u, v) => u - v);
      for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best.w) best = { w: xs[i + 1] - xs[i], p: [(xs[i] + xs[i + 1]) / 2, y] };
    }
    return best ? best.p : reg[0][0];
  }
  const light = (reg) => reg.map((p) => fromC(C.Clipper.CleanPolygon(toC(p), 0.15 * SC))).filter((p) => p.length > 2); // fewer points on curves, to 0.15 mm
  const sigOf = (reg) => reg.map((p) => { const b = bbox([p]); return [p.length, area(p), b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 50)).join(','); }).join(';');

  // 2N points round the middle of the band, evenly spaced and kept away from the corners; odd / even layers take turns
  function ringJoints(base, wall, N) {
    const L = offset([base], -wall / 2).filter((p) => area(p) > 0).sort((a, b) => area(b) - area(a))[0]; if (!L) return null;
    const len = perim(L), at = (s) => along(L, ((s % len) + len) % len), half = len / (2 * N);
    const corners = []; { let acc = 0; for (let i = 0; i < L.length; i++) { const o = L[(i - 1 + L.length) % L.length], a = L[i], b = L[(i + 1) % L.length], t = Math.atan2((a[0] - o[0]) * (b[1] - a[1]) - (a[1] - o[1]) * (b[0] - a[0]), (a[0] - o[0]) * (b[0] - a[0]) + (a[1] - o[1]) * (b[1] - a[1])); if (Math.abs(t) > 1e-4) corners.push([acc, Math.abs(t)]); acc += dist(a, b); } }
    const bend = (s, w) => { let k = 0; for (const [c, t] of corners) { let d = Math.abs(((s - c) % len + len) % len); d = Math.min(d, len - d); if (d < 3 * w) k += t * Math.exp(-((d / w) ** 2)); } return k; };
    // the best start: every joint as far from the corners as it can be
    const bx = bbox([L]), mid = (bx.x0 + bx.x1) / 2; let s0 = 0, by = Infinity; for (let s = 0, st = len / 720; s < len; s += st) { const p = at(s); if (Math.abs(p[0] - mid) <= st && p[1] < by) { by = p[1]; s0 = s; } }
    let best = null; const w1 = half / 2;
    for (let i = 0; i <= 40; i++) { const f = (half * i) / 40; let k = 0; for (let j = 0; j < 2 * N; j++) k += bend(s0 + f + j * half, w1); if (!best || k < best.k - 1e-3) best = { k, f }; }
    const w2 = Math.min(wall / 2 + 10, half / 2), out = [];
    for (let j = 0; j < 2 * N; j++) {
      const s = s0 + best.f + j * half; let g = null;
      for (let i = -20; i <= 20; i++) { const d = (i / 20) * half * 0.22, k = bend(s + d, w2) + Math.abs(i / 20) * 0.12; if (!g || k < g.k - 1e-6) g = { k, s: s + d }; }
      const p = at(g.s), a = at(g.s - 4), b = at(g.s + 4), l = dist(a, b) || 1; out.push({ p, n: [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] });
    }
    return out;
  }
  // a cut straight across the band at p, from edge to edge of this layer
  function acrossBand(region, j) {
    const ts = [];
    for (const q of region) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], ex = b[0] - a[0], ey = b[1] - a[1], d = j.n[0] * ey - j.n[1] * ex; if (Math.abs(d) < 1e-12) continue; const wx = a[0] - j.p[0], wy = a[1] - j.p[1], t = (wx * ey - wy * ex) / d, u = (wx * j.n[1] - wy * j.n[0]) / d; if (u >= 0 && u < 1) ts.push(t); }
    ts.sort((a, b) => a - b); let best = null;
    for (let i = 0; i + 1 < ts.length; i++) { const m = (ts[i] + ts[i + 1]) / 2; if (ts[i + 1] - ts[i] < 0.01 || !inside(region, [j.p[0] + j.n[0] * m, j.p[1] + j.n[1] * m])) continue; const d = ts[i] <= 0 && ts[i + 1] >= 0 ? 0 : Math.min(Math.abs(ts[i]), Math.abs(ts[i + 1])); if (!best || d < best.d) best = { d, a: ts[i] - 0.5, b: ts[i + 1] + 0.5 }; }
    return best ? slit([j.p[0] + j.n[0] * best.a, j.p[1] + j.n[1] * best.a], [j.p[0] + j.n[0] * best.b, j.p[1] + j.n[1] * best.b]) : null;
  }
  // ways to cut a full layer into N: planks (one row) or two rows of bricks, in both directions, moved a quarter part either way
  function plateCuts(b, N) {
    const out = [], W = b.x1 - b.x0, D = b.y1 - b.y0, far = Math.max(W, D) + 1000;
    for (const rows of N >= 4 && N % 2 === 0 ? [1, 2] : [1]) for (const ax of ['x', 'y']) for (const sh of rows === 1 ? [0, -1, 1] : [-1, 1]) {
      const n = N / rows, A = ax === 'x' ? W : D, B = ax === 'x' ? D : W, a0 = ax === 'x' ? b.x0 : b.y0, b0 = ax === 'x' ? b.y0 : b.x0, pt = (u, v) => (ax === 'x' ? [u, v] : [v, u]), cuts = [];
      for (let r = 0; r < rows; r++) {
        const v0 = r ? b0 + (B * r) / rows : b0 - far, v1 = r < rows - 1 ? b0 + (B * (r + 1)) / rows : b0 + B + far;
        for (let i = 1; i < n; i++) { const u = a0 + (A / n) * (i + (r % 2 ? -sh : sh) / 4); cuts.push(slit(pt(u, v0), pt(u, v1))); }
        if (r) cuts.push(slit(pt(a0 - far, b0 + (B * r) / rows), pt(a0 + A + far, b0 + (B * r) / rows)));
      }
      out.push({ id: `${rows}${ax}${sh}`, cuts });
    }
    return out;
  }
  // how much of the joints in one layer runs along (within 25 mm of) a joint in the other layer: 0 = none, 1 = all
  function alignedPart(region, cuts, other) {
    const ends = (c) => [[(c[0][0] + c[3][0]) / 2, (c[0][1] + c[3][1]) / 2], [(c[1][0] + c[2][0]) / 2, (c[1][1] + c[2][1]) / 2]], o = other.map(ends); let n = 0, k = 0;
    for (const [a, b] of cuts.map(ends)) {
      const l = dist(a, b), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      for (let s = 5; s < l; s += 10) { const p = [a[0] + u[0] * s, a[1] + u[1] * s]; if (!inside(region, p)) continue; n++;
        if (o.some(([c, d]) => { const m = dist(c, d), v = [(d[0] - c[0]) / m, (d[1] - c[1]) / m], w = [p[0] - c[0], p[1] - c[1]], t = w[0] * v[0] + w[1] * v[1]; return Math.abs(u[0] * v[0] + u[1] * v[1]) > 0.8 && t > -25 && t < m + 25 && Math.abs(w[0] * v[1] - w[1] * v[0]) < 25; })) k++; }
    }
    return n ? k / n : 0;
  }
  const minis = new Map(), memo = (k, f) => { if (minis.has(k)) return minis.get(k); if (minis.size > 4000) minis.clear(); const v = f(); minis.set(k, v); return v; };

  // choose the cuts of every layer → L.cuts (slits), L.pieces
  function brickCut(layers, P, base, warn) {
    const N = splitN(P.split); if (N < 2) return;
    const last = layers.length - 1, whole = (i) => P.splitWhole !== false && layers.length > 2 && (i === 0 || i === last);
    const bs = `${sigOf([base])}|${N}|${P.wall}`, joints = layers.some((L) => L.inner.length) ? memo('J' + bs, () => ringJoints(base, P.wall, N)) : null;
    const plates = memo('C' + bs, () => plateCuts(bbox([base]), N));
    const cutUp = (L, cuts) => islands(diff(L.region, cuts));
    const states = layers.map((L, i) => {
      if (whole(i)) return [{ id: 'w', cuts: [] }];
      L.sig = sigOf(L.region);
      if (L.inner.length && joints) { const cuts = joints.filter((_, j) => j % 2 === i % 2).map((j) => acrossBand(L.region, j)).filter(Boolean); if (cuts.length === N && cutUp(L, cuts).length === N) return [{ id: `r${i % 2}`, cuts }]; }
      return plates;
    });
    // how well two neighbouring layers bond: no slivers, and every part lies over a joint of the other layer
    const pair = (i, p, q) => (!p.cuts.length || !q.cuts.length ? 0 : memo(`P${bs}|${layers[i].sig}|${layers[i + 1].sig}|${p.id}|${q.id}`, () => {
      const c = inter(layers[i].region, layers[i + 1].region), A = cutUp(layers[i], p.cuts), B = cutUp(layers[i + 1], q.cuts), na = A.map(() => new Set()), nb = B.map(() => new Set()); let k = 0, wide = 300;
      for (const r of islands(diff(c, [...p.cuts, ...q.cuts]))) { const w = (2 * r.reduce((s, l) => s + area(l), 0)) / r.reduce((s, l) => s + perim(l), 0), m = innerPt(r), a = A.findIndex((x) => inside(x, m)), b = B.findIndex((x) => inside(x, m)); k += Math.max(0, 1 - w / 40); wide = Math.min(wide, w); if (a >= 0 && b >= 0 && w > 8) { na[a].add(b); nb[b].add(a); } }
      return k + 4 * alignedPart(c, p.cuts, q.cuts) + 0.3 * (1 - wide / 300) + 0.5 * [...na, ...nb].filter((s) => s.size < 2).length;
    }));
    const alone = (i, p) => (!p.cuts.length || p.id[0] === 'r' ? 0 : memo(`A${bs}|${layers[i].sig}|${p.id}`, () => {
      const A = cutUp(layers[i], p.cuts), ar = Math.max(...A.map((x) => { const b = bbox(x), w = b.x1 - b.x0, h = b.y1 - b.y0; return Math.max(w, h) / Math.max(1, Math.min(w, h)); }));
      const len = A.reduce((s, x) => s + x.reduce((t, l) => t + perim(l), 0), 0) / perim(base); return Math.max(0, ar - 4) * 0.5 + Math.abs(A.length - N) * 2 + len * 0.05;
    }));
    // best chain of patterns from the bottom layer to the top one; all full layers use one style (planks, or two rows of bricks)
    const chain = (style) => {
      const st = states.map((l) => l.filter((p) => !/^\d/.test(p.id) || p.id[0] === style));
      let row = st[0].map((p) => ({ k: alone(0, p), way: [p] }));
      for (let i = 1; i <= last; i++) row = st[i].map((q) => { let b = null; for (const s of row) { const k = s.k + pair(i - 1, s.way[i - 1], q); if (!b || k < b.k - 1e-9) b = { k, s }; } return { k: b.k + alone(i, q), way: [...b.s.way, q] }; });
      return row.sort((a, b) => a.k - b.k)[0];
    };
    const way = [...new Set(plates.map((p) => p.id[0]))].map(chain).sort((a, b) => a.k - b.k)[0].way, bb = bbox([base]), cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    layers.forEach((L, i) => {
      L.cuts = way[i].cuts; L.cutId = way[i].id; if (!L.cuts.length) return;
      const ang = (r) => { const b = bbox(r); return (Math.atan2((b.y0 + b.y1) / 2 - cy, (b.x0 + b.x1) / 2 - cx) + 2 * Math.PI + 0.01) % (2 * Math.PI); };
      L.pieces = cutUp(L, L.cuts).sort((a, b) => ang(a) - ang(b)).map((reg, j) => ({ k: L.k, solid: L.solid, edges: L.edges, region: reg, outer: [reg[0]], inner: reg.slice(1).map((p) => p.slice().reverse()), holes: [], tag: j < 26 ? 'abcdefghijklmnopqrstuvwxyz'[j] : `p${j + 1}` }));
    });
  }

  // dowels of a split stack: for each joint between two layers, dowels go only into areas where a part lies on a part,
  // at least `edge` of wood away from every edge and every cut of both layers
  function bondDowels(layers, D, warn) {
    const d = D.d || 8, r = d / 2 + (D.clear || 0) / 2, margin = r + (D.edge || 6), sp = Math.max(D.spacing || 300, 3 * d), pitch = 3 * d, joints = [];
    let prev = []; const thin = new Set(), none = new Set();
    for (let j = 0; j < layers.length - 1; j++) {
      const A = layers[j], B = layers[j + 1], pa = A.pieces || [A], pb = B.pieces || [B];
      const key = `D${[A, B].map((L) => sigOf(L.region) + (L.cutId || 'w') + (L.cuts || []).length).join('|')}|${j % 2}|${[d, r, margin, sp, D.inset].join()}|${prev.map((p) => p.map(Math.round).join()).join(' ')}`;
      const res = memo(key, () => {
        const c = inter(A.region, B.region), mine = [], cnt = [pa.map(() => 0), pb.map(() => 0)], tied = [pa.map(() => new Set()), pb.map(() => new Set())];
        const areas = islands(diff(c, [...(A.cuts || []), ...(B.cuts || [])])).map((reg) => { const m = innerPt(reg); return { reg, a: pa.findIndex((x) => inside(x.region, m)), b: pb.findIndex((x) => inside(x.region, m)), size: area(reg[0]), m }; });
        const ring = c.some((p) => area(p) < 0), lines = ring ? centreLoops(offset(light(c), -margin), true, D) : [];
        const free = (p) => prev.every((q) => dist(p, q) >= pitch) && mine.every((h) => dist(p, h.p) >= pitch);
        const put = (ar, p) => { mine.push({ p }); cnt[0][ar.a]++; cnt[1][ar.b]++; tied[0][ar.a].add(ar.b); tied[1][ar.b].add(ar.a); };
        // nearest free spot to s on a line (between lo and hi, or all the way round a loop)
        const slide = (ar, L, s, lo, hi, step = 4) => { const len = perim(L), max = hi === undefined ? len / 2 : hi - lo; for (let e = 0; e <= max; e += step) for (const g of e ? [s + e, s - e] : [s]) { if (hi !== undefined && (g < lo - 1e-6 || g > hi + 1e-6)) continue; const p = along(L, ((g % len) + len) % len); if (inside(ar.safe, p) && free(p)) { put(ar, p); return true; } } return false; };
        for (const ar of areas) { ar.safe = ar.a < 0 || ar.b < 0 ? [] : offset(ar.reg, -margin); ar.runs = []; }
        // as few dowels as hold the stack: first the overlaps whose parts still need a dowel (two per part, into two different parts), the farthest from the
        // others first; after that only overlaps with no dowel of this joint within the spacing
        const left = new Set(areas.filter((x) => x.safe.length)), lone = (ar) => (pa.length > 1 && areas.filter((x) => x.a === ar.a && x.safe.length).length < 2) || (pb.length > 1 && areas.filter((x) => x.b === ar.b && x.safe.length).length < 2);
        // a part still needs a dowel here if it has fewer than two, or holds on to one neighbour only and this is another one
        const wants = (k, i, o) => Math.max(0, 2 - cnt[k][i], tied[k][i].size === 1 && !tied[k][i].has(o) ? 1 : 0);
        while (left.size) {
          let ar = null, top = null; for (const x of left) { const need = wants(0, x.a, x.b) + wants(1, x.b, x.a), far = mine.length ? Math.min(...mine.map((h) => dist(h.p, x.m))) : x.size / 1e6, v = [need, far]; if (!top || v[0] > top[0] || (v[0] === top[0] && v[1] > top[1] + 1e-6)) { top = v; ar = x; } }
          left.delete(ar); if (!top[0] && top[1] < sp) continue;
          const least = lone(ar) ? 2 : 1;
          // where the middle line of the band runs through this overlap
          const runs = [];
          for (const L of lines) {
            const len = perim(L), n = Math.max(24, Math.ceil(len / 3)), st = len / n, on = []; for (let i = 0; i < n; i++) on.push(inside(ar.safe, along(L, i * st)));
            if (on.every(Boolean)) { runs.push({ L, lo: 0, hi: len, loop: true }); continue; }
            const z = on.indexOf(false); for (let i = 1, a = -1; i <= n; i++) { const k = on[(z + i) % n]; if (k && a < 0) a = z + i; if (!k && a >= 0) { runs.push({ L, lo: a * st, hi: (z + i - 1) * st }); a = -1; } }
          }
          ar.runs = runs.filter((q) => q.hi - q.lo > pitch); if (!ar.runs.length && runs.length) ar.runs = [runs.sort((a, b) => b.hi - b.lo - a.hi + a.lo)[0]];
          for (const q of ar.runs) {
            const l = q.hi - q.lo;
            if (q.loop) { const n = Math.max(4, 2 * Math.round(l / sp / 2)); for (let i = j % 2; i < n; i += 2) slide(ar, q.L, ((i + 0.5) * l) / n); continue; }
            const m = Math.max(l > 3 * pitch ? least : 1, Math.round((l + 2 * margin) / (2 * sp))), slots = 2 * m, tr = Math.min(l * 0.12, 40);
            for (let i = 0; i < slots; i++) { const set = m === 2 ? [0, 1, 1, 0][i] : i % 2; if (set === j % 2) slide(ar, q.L, q.lo + (m === 1 ? l * (i ? 0.75 : 0.25) : tr + ((l - 2 * tr) * i) / (slots - 1)), q.lo, q.hi); }
          }
          if (!ar.runs.length) {
            // full on full: holes round the inside of the overlap, the two sets on opposite corners
            ar.loops = centreLoops(ar.safe, false, D);
            for (const L of ar.loops) { const len = perim(L), n = 2 * Math.max(least, Math.round(ar.size / (1.5 * sp * sp))), s0 = bottomMid(L); for (let i = j % 2; i < n; i += 2) slide(ar, L, s0 + ((i + 0.5) * len) / n); }
          }
        }
        // a part held by fewer than two dowels gets more where there is room
        for (const [side, k] of [['a', 0], ['b', 1]]) cnt[k].forEach((v, i) => { for (const ar of areas.filter((x) => x[side] === i && x.safe.length).sort((x, y) => y.size - x.size)) { if (cnt[k][i] >= 2) break; for (const q of ar.runs) if (cnt[k][i] < 2) slide(ar, q.L, (q.lo + q.hi) / 2, q.lo, q.hi); for (const L of ar.loops || (ar.runs.length ? centreLoops(ar.safe, false, D) : [])) if (cnt[k][i] < 2) slide(ar, L, 0); } });
        return { holes: mine.map((h) => h.p), few: [cnt[0].map((v, i) => [v, i]).filter((x) => x[0] < 2), cnt[1].map((v, i) => [v, i]).filter((x) => x[0] < 2)] };
      });
      res.few.forEach((f, k) => f.forEach(([v, i]) => { const L = k ? B : A, pc = (L.pieces || [L])[i]; (v ? thin : none).add(`${L.k + 1}${pc.tag || ''}`); }));
      const topBlind = j + 1 === layers.length - 1;
      for (const p of res.holes) { const add = (L, blind) => { const h = { p, set: j % 2, joint: j, blind, r }; L.holes.push(h); if (L.pieces) { const pc = L.pieces.find((x) => inside(x.region, p)); if (pc) pc.holes.push(h); } }; add(A, false); add(B, topBlind); }
      joints.push(res.holes); prev = res.holes;
    }
    const list = (s) => { const a = [...s]; return a.slice(0, 8).join(', ') + (a.length > 8 ? ` and ${a.length - 8} more` : ''); };
    none.forEach((x) => thin.delete(x));
    if (none.size) warn.push(`No room for dowels between some layers in part${none.size > 1 ? 's' : ''} ${list(none)}: use fewer parts, wider contours or a smaller dowel.`);
    if (thin.size) warn.push(`Only one dowel fits between some layers in part${thin.size > 1 ? 's' : ''} ${list(thin)}: use fewer parts to hold them better.`);
    return joints;
  }


  /* ---------- slicing + dowels ---------- */
  function build(P) {
    const warn = [], t = P.t;
    if (!(t > 0) || !(P.H > 0)) return { layers: [], warn: ['Height and material thickness must be above 0.'], n: 0, H: 0 };
    const n = Math.max(1, Math.round(P.H / t)), H = n * t, base = plan(P), b0 = bbox([base]);
    if (Math.abs(H - P.H) > 0.01) warn.push(`Height becomes ${H} mm (${n} layers × ${t} mm) instead of ${P.H} mm.`);
    if ((P.rTop || 0) + (P.rBot || 0) > H) warn.push('Top and bottom edges are bigger than the height.');
    const layers = [], fill = P.fill || (P.wall > 0 ? 'contour' : 'full'), over = P.layerFill || {};
    // side shape: straight, tapered (top smaller by sideAmt) or curved (middle bulges out by sideAmt; negative = waist)
    const sideAt = (z) => (P.side === 'taper' ? (P.sideAmt || 0) * (z / H) : P.side === 'curve' ? -(P.sideAmt || 0) * (1 - (2 * z / H - 1) ** 2) : 0);
    // an edge no bigger than one layer is machined on that layer (Edge round toolpath) instead of stepping the layers
    const faceDown = !!(P.dowel && P.dowel.on !== false && n > 1 && (!P.sheet || P.sheet.mirrorTop !== false));
    const mTop = P.rTop > 0 && P.rTop <= t + 1e-9, mBot = P.rBot > 0 && P.rBot <= t + 1e-9;
    const PE = { ...P, rTop: mTop ? 0 : P.rTop, rBot: mBot ? 0 : P.rBot }, edgeNotes = [];
    const totAt = (z) => sideAt(z) + insetAt(z, PE, H);
    for (let k = 0; k < n; k++) {
      const z0 = k * t, z1 = z0 + t, zs = [z0, (z0 + z1) / 2, z1].map(totAt);
      const tot = P.steps === 'in' ? Math.max(...zs) : P.steps === 'mid' ? zs[1] : Math.min(...zs);
      const side = P.steps === 'in' ? Math.max(sideAt(z0), sideAt(z1)) : P.steps === 'mid' ? sideAt((z0 + z1) / 2) : Math.min(sideAt(z0), sideAt(z1));
      const inset = tot - side; // part caused by the top / bottom edges
      const outer = offset([base], -tot);
      let solid = fill === 'full' || k < (P.solidBot || 0) || k >= n - (P.solidTop || 0), inner = [];
      if (over[k] === 'full') solid = true; else if (over[k] === 'contour') solid = false;
      if (!solid) {
        if (!(P.wall > 0)) { solid = true; if (!warn.includes('Contour width is 0 — layers made full.')) warn.push('Contour width is 0 — layers made full.'); }
        else {
          inner = offset([base], -(side + P.wall)).map((p) => ccw(p));
          if (!inner.length) { solid = true; }
          else if (P.wall - inset < (P.minWall || 12)) { solid = true; inner = []; warn.push(`Layer ${k + 1}: the edge takes too much of the contour here — made full.`); }
        }
      }
      if (!outer.length) { warn.push(`Layer ${k + 1} has nothing left — the edges are too big for the size.`); continue; }
      const region = inner.length ? diff(outer, inner) : outer;
      layers.push({ k, z0, z1, inset: tot, outer, inner, region, solid, holes: [], forced: over[k] || null });
    }
    brickCut(layers, P, base, warn);
    // dowels: two staggered sets so every joint is pinned; through holes, top layer blind from below
    const D = P.dowel || {}, positions = [], isSplit = layers.some((L) => L.pieces); let perJoint = [];
    if (D.on && layers.length >= 2 && isSplit) {
      perJoint = bondDowels(layers, D, warn);
      perJoint.forEach((l, j) => l.forEach((p) => positions.push({ p, set: j % 2, joint: j })));
      if (!positions.length) warn.push('Could not place dowels.');
    } else if (D.on && layers.length >= 2) {
      const r = (D.d || 8) / 2 + (D.clear || 0) / 2, margin = r + (D.edge || 6);
      let common = layers[0].region; for (const L of layers.slice(1)) common = inter(common, L.region);
      const Cr = offset(common, -margin);
      if (!Cr.length) warn.push('No room for dowels: the walls are too thin for the dowel size.');
      else {
        // contour layers: holes on the centre line of the band; full layers: a set distance in from the edge
        const loops = centreLoops(Cr, common.some((p) => area(p) < 0), D);
        const sp = Math.max(D.spacing || 300, 3 * (D.d || 8)), dd = D.d || 8;
        for (const L of loops) {
          // a multiple of 4 holes, started half a step from the middle of the bottom side: symmetric left/right and front/back
          const len = perim(L), s0 = bottomMid(L); let cnt = Math.max(4, Math.round(len / sp / 4) * 4);
          while (cnt > 4 && len / cnt < 3 * dd) cnt -= 4;
          for (let i = 0; i < cnt; i++) { const p = along(L, (s0 + ((i + 0.5) * len) / cnt) % len); if (inRegion(Cr, p)) positions.push({ p, set: i % 2 }); }
        }
        if (!positions.length) warn.push('Could not place dowels.');
      }
      const nL = layers.length;
      layers.forEach((L, i) => {
        const sets = new Set(); if (i > 0) sets.add((i - 1) % 2); if (i < nL - 1) sets.add(i % 2);
        const blind = i === nL - 1;
        for (const q of positions) if (sets.has(q.set)) L.holes.push({ p: q.p, set: q.set, blind, r });
      });
      const per = [0, 1].map((k) => positions.filter((q) => q.set === k).map((q) => q.p));
      for (let j = 0; j < nL - 1; j++) perJoint.push(per[j % 2]);
    }
    // the edge each outer layer carries
    if (layers.length) {
      const top = layers[layers.length - 1], bot = layers[0], kind = (k) => (k === 'chamfer' ? 'chamfer' : 'round-over');
      if (P.rTop > 0) {
        if (!mTop) edgeNotes.push(`Top ${kind(P.topKind)} ${P.rTop} mm is taller than one layer: the top ${Math.ceil(P.rTop / t)} layers step in — sand the steps smooth.`);
        else if (faceDown && top !== bot) { (top.edges = top.edges || []).push({ face: 'top', kind: P.topKind, r: P.rTop, cnc: false }); edgeNotes.push(`Top ${kind(P.topKind)} ${P.rTop} mm: the top layer is cut face down for its blind dowel holes, so route this edge by hand after gluing (or untick “Cut the top layer face down” to cut it on the CNC).`); }
        else { (top.edges = top.edges || []).push({ face: 'top', kind: P.topKind, r: P.rTop, cnc: true }); edgeNotes.push(`Top ${kind(P.topKind)} ${P.rTop} mm: cut on the CNC on the top layer (Edge round toolpath, ball nose).`); }
      }
      if (P.rBot > 0) {
        if (!mBot) edgeNotes.push(`Bottom ${kind(P.botKind)} ${P.rBot} mm is taller than one layer: the bottom ${Math.ceil(P.rBot / t)} layers step in — sand the steps smooth.`);
        else if (bot === top) edgeNotes.push(`Bottom ${kind(P.botKind)} ${P.rBot} mm: one layer only — route it by hand.`);
        else { (bot.edges = bot.edges || []).push({ face: 'bottom', kind: P.botKind, r: P.rBot, cnc: true }); edgeNotes.push(`Bottom ${kind(P.botKind)} ${P.rBot} mm: the bottom layer is cut face down and gets an Edge round toolpath.`); }
      }
    }
    for (const L of layers) for (const pc of L.pieces || []) pc.edges = L.edges;
    // dowel list, joint by joint (joint j is between layer j and j+1)
    const bom = [];
    if (positions.length) {
      const nL = layers.length, blind = Math.min(D.blind || 10, t - 3), add = (len, cnt) => { const f = bom.find((x) => x.len === len); if (f) f.cnt += cnt; else if (cnt) bom.push({ len, cnt }); };
      perJoint.forEach((l, j) => add(j + 1 === nL - 1 ? Math.round(t + blind - 2) : Math.round(2 * t - 2), l.length));
    }
    return { layers, n, H, warn, edgeNotes, positions, bom, base, bb: layers.length ? bbox(layers.flatMap((L) => L.outer)) : b0 };
  }

  /* ---------- DXF (R12, mm) of loose parts: outlines, ring insides, dowel holes ---------- */
  // parts: [{ name, outer:[loop], inner:[loop], holes:[{p,r,blind}] }], already placed where they should be in the file
  function dxf(parts, o = {}) {
    const out = [], f = (v) => (Math.round(v * 1e4) / 1e4).toString(), add = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]), String(a[i + 1])); };
    const HOLE = o.holes || 'DOWEL', LAY = ['OUTSIDE', 'INSIDE', `${HOLE}_THROUGH`, `${HOLE}_BLIND`, 'LABEL'], COL = [7, 3, 1, 5, 8];
    const own = (h) => (h.dowel ? 'DOWEL_THROUGH' : LAY[2]); if (HOLE !== 'DOWEL' && parts.some((p) => (p.holes || []).some((h) => h.dowel))) { LAY.push('DOWEL_THROUGH'); COL.push(6); }
    if (parts.some((p) => (p.marks || []).length)) { LAY.push('SAW'); COL.push(2); }
    add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
    add(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, LAY.length);
    LAY.forEach((n, i) => add(0, 'LAYER', 2, n, 70, 0, 62, COL[i], 6, 'CONTINUOUS'));
    add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    const loop = (l, lay) => { add(0, 'POLYLINE', 8, lay, 66, 1, 10, 0, 20, 0, 30, 0, 70, 1); for (const q of l) add(0, 'VERTEX', 8, lay, 10, f(q[0]), 20, f(q[1]), 30, 0); add(0, 'SEQEND', 8, lay); };
    for (const p of parts) {
      for (const l of p.outer) loop(l, 'OUTSIDE');
      for (const l of p.inner) loop(l, 'INSIDE');
      for (const h of p.holes || []) add(0, 'CIRCLE', 8, h.blind ? LAY[3] : own(h), 10, f(h.p[0]), 20, f(h.p[1]), 30, 0, 40, f(o.hd ? o.hd / 2 : h.r));
      for (const l of p.marks || []) { add(0, 'LINE', 8, 'SAW', 10, f(l[0][0]), 20, f(l[0][1]), 30, 0, 11, f(l[1][0]), 21, f(l[1][1]), 31, 0); }
      if (o.labels && p.name) { const b = bbox(p.outer), th = Math.max(8, Math.min(40, (b.x1 - b.x0) * 0.06)); add(0, 'TEXT', 8, 'LABEL', 10, f(b.x0), 20, f(b.y1 + th * 0.6), 30, 0, 40, f(th), 1, p.name); }
    }
    add(0, 'ENDSEC', 0, 'EOF');
    return out.join('\r\n') + '\r\n';
  }

  /* ---------- nesting (bounding boxes, max-rects, parts inside ring holes) ---------- */
  function partOf(L, mirror) {
    const b = bbox(L.outer);
    const tf = (p) => { let x = p[0] - b.x0, y = p[1] - b.y0; if (mirror) x = b.x1 - b.x0 - x; return [x, y]; };
    return { k: L.k, tag: L.tag || '', w: b.x1 - b.x0, h: b.y1 - b.y0, outer: L.outer.map((l) => l.map(tf)), inner: L.inner.map((l) => l.map(tf)), holes: L.holes.map((h) => ({ ...h, p: tf(h.p) })), marks: (L.marks || []).map((l) => l.map(tf)), mirror, solid: L.solid, edges: L.edges || [] };
  }
  function place(part, x, y, rot) {
    const h = part.h, tf = (p) => (rot ? [x + (h - p[1]), y + p[0]] : [x + p[0], y + p[1]]);
    return { k: part.k, tag: part.tag, rot, x, y, w: rot ? part.h : part.w, h: rot ? part.w : part.h, mirror: part.mirror, edges: part.edges, outer: part.outer.map((l) => l.map(tf)), inner: part.inner.map((l) => l.map(tf)), holes: part.holes.map((q) => ({ ...q, p: tf(q.p) })), marks: (part.marks || []).map((l) => l.map(tf)) };
  }
  function innerRect(loop, gap) {
    const g = offset([ccw(loop)], -gap); if (!g.length) return null;
    const poly = g.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0], b = bbox([poly]);
    let x0 = b.x0, y0 = b.y0, x1 = b.x1, y1 = b.y1;
    for (let i = 0; i < 80; i++) {
      const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]];
      if (pts.every((p) => inRegion([poly], p))) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const dx = (x1 - x0) * 0.015, dy = (y1 - y0) * 0.015; x0 += dx; x1 -= dx; y0 += dy; y1 -= dy;
    }
    return null;
  }
  function nest(layers, S) {
    const gap = S.gap ?? 15, m = S.margin ?? 10, topK = layers.length ? layers[layers.length - 1].k : -1;
    const parts = layers.flatMap((L) => L.pieces || Array(L.qty || 1).fill(L)).map((L) => partOf(L, (S.mirrorTop !== false && L.k === topK && L.holes.some((h) => h.blind)) || (L.edges || []).some((e) => e.face === 'bottom' && e.cnc))).sort((a, b) => b.w * b.h - a.w * a.h);
    const sheets = [], fail = [];
    const newSheet = () => ({ free: [{ x: m, y: m, w: S.W - 2 * m + gap, h: S.H - 2 * m + gap }], parts: [] });
    const tryFit = (sh, w, h) => { let best = null; for (const f of sh.free) for (const rot of S.rot === false ? [false] : [false, true]) { const pw = (rot ? h : w) + gap, ph = (rot ? w : h) + gap; if (pw <= f.w + 1e-6 && ph <= f.h + 1e-6) { const sc = Math.min(f.w - pw, f.h - ph); if (!best || sc < best.sc || (sc === best.sc && f.y + f.x * 1e-3 < best.f.y + best.f.x * 1e-3)) best = { f, rot, sc, pw, ph }; } } return best; };
    const split = (sh, R) => {
      const out = [];
      for (const f of sh.free) {
        if (R.x >= f.x + f.w || R.x + R.w <= f.x || R.y >= f.y + f.h || R.y + R.h <= f.y) { out.push(f); continue; }
        if (R.x > f.x) out.push({ x: f.x, y: f.y, w: R.x - f.x, h: f.h });
        if (R.x + R.w < f.x + f.w) out.push({ x: R.x + R.w, y: f.y, w: f.x + f.w - R.x - R.w, h: f.h });
        if (R.y > f.y) out.push({ x: f.x, y: f.y, w: f.w, h: R.y - f.y });
        if (R.y + R.h < f.y + f.h) out.push({ x: f.x, y: R.y + R.h, w: f.w, h: f.y + f.h - R.y - R.h });
      }
      sh.free = out.filter((a, i) => a.w > 1 && a.h > 1 && !out.some((b, j) => j !== i && b.x <= a.x && b.y <= a.y && b.x + b.w >= a.x + a.w && b.y + b.h >= a.y + a.h && (j < i || b.w * b.h > a.w * a.h)));
    };
    for (const part of parts) {
      const fits = (part.w + 2 * m <= S.W && part.h + 2 * m <= S.H) || (S.rot !== false && part.h + 2 * m <= S.W && part.w + 2 * m <= S.H);
      if (!fits) { if (!fail.includes(part.k)) fail.push(part.k); continue; }
      let sh = null, fit = null;
      for (const s of sheets) { fit = tryFit(s, part.w, part.h); if (fit) { sh = s; break; } }
      if (!fit) { sh = newSheet(); sheets.push(sh); fit = tryFit(sh, part.w, part.h); if (!fit) { fail.push(part.k); sheets.pop(); continue; } }
      const P = place(part, fit.f.x, fit.f.y, fit.rot); sh.parts.push(P);
      split(sh, { x: fit.f.x, y: fit.f.y, w: fit.pw, h: fit.ph });
      for (const loop of P.inner) { const r = innerRect(loop, gap); if (r && r.w > 50 && r.h > 50) sh.free.push({ x: r.x, y: r.y, w: r.w + gap, h: r.h + gap }); }
    }
    for (const s of sheets) { const a = s.parts.reduce((t, p) => t + p.outer.reduce((u, l) => u + Math.abs(area(l)), 0) - p.inner.reduce((u, l) => u + Math.abs(area(l)), 0), 0); s.use = a / (S.W * S.H); delete s.free; }
    return { sheets, fail };
  }

  return { build, nest, plan, insetAt, offset, area, bbox, inRegion, dxf, partOf, splitN, alignedPart, inside };
})();
if (typeof module !== 'undefined') module.exports = STACK;
