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
    // dowels: two staggered sets so every joint is pinned; through holes, top layer blind from below
    const D = P.dowel || {}, positions = [];
    if (D.on && layers.length >= 2) {
      const r = (D.d || 8) / 2 + (D.clear || 0) / 2, margin = r + (D.edge || 6);
      let common = layers[0].region; for (const L of layers.slice(1)) common = inter(common, L.region);
      const Cr = offset(common, -margin);
      if (!Cr.length) warn.push('No room for dowels: the walls are too thin for the dowel size.');
      else {
        // deepest inset that still leaves something (to ~0.2 mm); a square-joint offset is enough for the yes/no test and far quicker
        const cb = bbox(Cr); let lo = 0, hi = Math.min(cb.x1 - cb.x0, cb.y1 - cb.y0) / 2 + 1;
        const leaves = (m) => { const co = new C.ClipperOffset(2, 0.5 * SC), out = new C.Paths(); co.AddPaths(Cr.map(toC), C.JoinType.jtSquare, C.EndType.etClosedPolygon); co.Execute(out, -m * SC); return out.some((q) => Math.abs(C.Clipper.Area(q)) > 0.01 * SC * SC); };
        while (hi - lo > 0.2) { const m = (lo + hi) / 2; if (leaves(m)) lo = m; else hi = m; }
        // contour layers: holes on the centre line of the band; full layers: a set distance in from the edge
        const ring = common.some((p) => area(p) < 0);
        // band of constant width w: area = w × (outer + inner length) / 2, so the centre line is area / (outer + inner) in
        const bandHalf = ring ? Math.abs(Cr.reduce((a, p) => a + area(p), 0)) / Cr.reduce((a, p) => a + perim(p), 0) : 0;
        const delta = ring ? Math.min(bandHalf, lo * 0.99) : Math.min(lo * 0.95, D.inset ?? 30), loops = offset(Cr.filter((p) => area(p) > 0), -delta).filter((p) => area(p) > 0); // a line at this distance in from the outside
        const sp = Math.max(D.spacing || 200, 3 * (D.d || 8)), dd = D.d || 8;
        for (const L of loops) {
          // a multiple of 4 holes, started half a step from the middle of the bottom side: symmetric left/right and front/back
          const len = perim(L), b = bbox([L]); let cnt = Math.max(4, Math.round(len / sp / 4) * 4);
          while (cnt > 4 && len / cnt < 3 * dd) cnt -= 4;
          // exact start: where the vertical centre line crosses the bottom of the loop
          const mx = (b.x0 + b.x1) / 2; let s0 = 0, by = Infinity, acc = 0;
          for (let i = 0; i < L.length; i++) { const a = L[i], c = L[(i + 1) % L.length], l = dist(a, c); if ((a[0] - mx) * (c[0] - mx) <= 0 && Math.abs(c[0] - a[0]) > 1e-12) { const t = (mx - a[0]) / (c[0] - a[0]), y = a[1] + (c[1] - a[1]) * t; if (y < by) { by = y; s0 = acc + t * l; } } acc += l; }
          for (let i = 0; i < cnt; i++) { const p = along(L, (s0 + ((i + 0.5) * len) / cnt) % len); if (inRegion(Cr, p)) positions.push({ p, set: i % 2 }); }
        }
        // keep holes off the lines where layers are cut in half
        const cuts = cutLines(layers, P);
        for (let i = positions.length - 1; i >= 0; i--) { const p = positions[i].p; if (cuts.some((c) => Math.abs((c.ax === 'x' ? p[0] : p[1]) - c.v) < r + 5)) positions.splice(i, 1); }
        if (!positions.length) warn.push('Could not place dowels.');
      }
      const nL = layers.length;
      layers.forEach((L, i) => {
        const sets = new Set(); if (i > 0) sets.add((i - 1) % 2); if (i < nL - 1) sets.add(i % 2);
        const blind = i === nL - 1;
        for (const q of positions) if (sets.has(q.set)) L.holes.push({ p: q.p, set: q.set, blind, r });
      });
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
    // cut layers in half (alternating direction, or one direction with staggered joints) or in quarters (a cross)
    // the top and bottom layers stay whole (they are the faces you see) unless asked otherwise
    const keepWhole = (L) => P.splitWhole !== false && layers.length > 2 && (L === layers[0] || L === layers[layers.length - 1]);
    if (P.split && P.split !== 'none') for (const L of layers) {
      if (keepWhole(L)) continue;
      const cs = cutOf(L.k, layers, P), B = 1e5;
      let cells = [[[-B, -B], [B, -B], [B, B], [-B, B]]];
      for (const c of cs) cells = cells.flatMap(([a, , b2]) => {
        const [x0, y0] = a, [x1, y1] = b2;
        return c.ax === 'x' ? [[[x0, y0], [c.v, y0], [c.v, y1], [x0, y1]], [[c.v, y0], [x1, y0], [x1, y1], [c.v, y1]]]
          : [[[x0, y0], [x1, y0], [x1, c.v], [x0, c.v]], [[x0, c.v], [x1, c.v], [x1, y1], [x0, y1]]];
      });
      L.pieces = cells.map((hp) => {
        const reg = inter(L.region, [hp]); if (!reg.length) return null;
        return { k: L.k, solid: L.solid, edges: L.edges, region: reg, outer: reg.filter((p) => area(p) > 0), inner: reg.filter((p) => area(p) < 0).map((p) => p.slice().reverse()), holes: L.holes.filter((h) => inRegion(reg, h.p)) };
      }).filter((x) => x && x.outer.length);
      L.pieces.forEach((pc, j) => (pc.tag = 'abcdefgh'[j]));
    }
    // dowel list: each joint j (between layer j and j+1) gets the dowels of set j%2
    const bom = [];
    if (positions.length && layers.length >= 2) {
      const nL = layers.length, per = [0, 0]; positions.forEach((q) => per[q.set]++);
      const blind = Math.min(D.blind || 10, t - 3), add = (len, cnt) => { const f = bom.find((x) => x.len === len); if (f) f.cnt += cnt; else bom.push({ len, cnt }); };
      for (let j = 0; j < nL - 1; j++) add(j + 1 === nL - 1 ? Math.round(t + blind - 2) : Math.round(2 * t - 2), per[j % 2]);
    }
    return { layers, n, H, warn, edgeNotes, positions, bom, base, bb: layers.length ? bbox(layers.flatMap((L) => L.outer)) : b0 };
  }

  // where each layer is cut: halves (one line) or quarters (a cross of two lines)
  function cutOf(k, layers, P) {
    const b = bbox(layers.flatMap((L) => L.outer)), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, st = P.splitStagger ?? 40;
    if (P.split === 'alt') return [k % 2 ? { ax: 'y', v: cy } : { ax: 'x', v: cx }];
    if (P.split === 'x') return [{ ax: 'x', v: cx + (k % 2 ? st : -st) }];
    if (P.split === 'y') return [{ ax: 'y', v: cy + (k % 2 ? st : -st) }];
    // cross: four quarters; the cross moves diagonally from layer to layer so no joint lines up with the one above
    if (P.split === 'cross') { const s = k % 2 ? st : -st; return [{ ax: 'x', v: cx + s }, { ax: 'y', v: cy + s }]; }
    return [];
  }
  function cutLines(layers, P) { if (!P.split || P.split === 'none') return []; const out = []; for (const L of layers) for (const c of cutOf(L.k, layers, P)) { if (!out.some((o) => o.ax === c.ax && Math.abs(o.v - c.v) < 1e-6)) out.push(c); } return out; }

  /* ---------- DXF (R12, mm) of loose parts: outlines, ring insides, dowel holes ---------- */
  // parts: [{ name, outer:[loop], inner:[loop], holes:[{p,r,blind}] }], already placed where they should be in the file
  function dxf(parts, o = {}) {
    const out = [], f = (v) => (Math.round(v * 1e4) / 1e4).toString(), add = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]), String(a[i + 1])); };
    const LAY = ['OUTSIDE', 'INSIDE', 'DOWEL_THROUGH', 'DOWEL_BLIND', 'LABEL'], COL = [7, 3, 1, 5, 8];
    add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
    add(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, LAY.length);
    LAY.forEach((n, i) => add(0, 'LAYER', 2, n, 70, 0, 62, COL[i], 6, 'CONTINUOUS'));
    add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    const loop = (l, lay) => { add(0, 'POLYLINE', 8, lay, 66, 1, 10, 0, 20, 0, 30, 0, 70, 1); for (const q of l) add(0, 'VERTEX', 8, lay, 10, f(q[0]), 20, f(q[1]), 30, 0); add(0, 'SEQEND', 8, lay); };
    for (const p of parts) {
      for (const l of p.outer) loop(l, 'OUTSIDE');
      for (const l of p.inner) loop(l, 'INSIDE');
      for (const h of p.holes || []) add(0, 'CIRCLE', 8, h.blind ? 'DOWEL_BLIND' : 'DOWEL_THROUGH', 10, f(h.p[0]), 20, f(h.p[1]), 30, 0, 40, f(o.hd ? o.hd / 2 : h.r));
      if (o.labels && p.name) { const b = bbox(p.outer), th = Math.max(8, Math.min(40, (b.x1 - b.x0) * 0.06)); add(0, 'TEXT', 8, 'LABEL', 10, f(b.x0), 20, f(b.y1 + th * 0.6), 30, 0, 40, f(th), 1, p.name); }
    }
    add(0, 'ENDSEC', 0, 'EOF');
    return out.join('\r\n') + '\r\n';
  }

  /* ---------- nesting (bounding boxes, max-rects, parts inside ring holes) ---------- */
  function partOf(L, mirror) {
    const b = bbox(L.outer);
    const tf = (p) => { let x = p[0] - b.x0, y = p[1] - b.y0; if (mirror) x = b.x1 - b.x0 - x; return [x, y]; };
    return { k: L.k, tag: L.tag || '', w: b.x1 - b.x0, h: b.y1 - b.y0, outer: L.outer.map((l) => l.map(tf)), inner: L.inner.map((l) => l.map(tf)), holes: L.holes.map((h) => ({ ...h, p: tf(h.p) })), mirror, solid: L.solid, edges: L.edges || [] };
  }
  function place(part, x, y, rot) {
    const h = part.h, tf = (p) => (rot ? [x + (h - p[1]), y + p[0]] : [x + p[0], y + p[1]]);
    return { k: part.k, tag: part.tag, rot, x, y, w: rot ? part.h : part.w, h: rot ? part.w : part.h, mirror: part.mirror, edges: part.edges, outer: part.outer.map((l) => l.map(tf)), inner: part.inner.map((l) => l.map(tf)), holes: part.holes.map((q) => ({ ...q, p: tf(q.p) })) };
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
    const parts = layers.flatMap((L) => L.pieces || [L]).map((L) => partOf(L, (S.mirrorTop !== false && L.k === topK && L.holes.some((h) => h.blind)) || (L.edges || []).some((e) => e.face === 'bottom' && e.cnc))).sort((a, b) => b.w * b.h - a.w * a.h);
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

  return { build, nest, plan, insetAt, offset, area, bbox, inRegion, dxf, partOf };
})();
if (typeof module !== 'undefined') module.exports = STACK;
