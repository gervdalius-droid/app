/* CNC Studio engine — geometry, toolpaths, G-code post, simulation.
   Internal units: mm. Internal Z: 0 = top of material, cutting depths negative.
   The post converts to machine Z (e.g. Z0 = table) and the chosen XY origin. */
const ENG = (() => {
  const C = typeof ClipperLib !== 'undefined' ? ClipperLib : require('./clipper.min.js');
  const SC = 1000, EPS = 1e-6;
  const lerp = (a, b, t) => a + (b - a) * t;
  const toC = (pts) => pts.map((p) => ({ X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }));
  const fromC = (path) => path.map((p) => [p.X / SC, p.Y / SC]);
  const area = (pts) => { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const ccw = (pts) => (area(pts) < 0 ? pts.slice().reverse() : pts.slice());
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function offset(paths, d, tol = 0.01) {
    if (Math.abs(d) < EPS) return paths.map((p) => p.slice());
    const co = new C.ClipperOffset(2, tol * SC);
    co.AddPaths(paths.map(toC), C.JoinType.jtRound, C.EndType.etClosedPolygon);
    const sol = new C.Paths(); co.Execute(sol, d * SC);
    return sol.map(fromC).filter((p) => p.length > 2 && Math.abs(area(p)) > 1e-4);
  }
  function region(paths) {
    const c = new C.Clipper(); c.AddPaths(paths.map(toC), C.PolyType.ptSubject, true);
    const sol = new C.Paths(); c.Execute(C.ClipType.ctUnion, sol, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
    return sol.map(fromC);
  }
  function inRegion(paths, p) {
    const pt = { X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }; let k = 0;
    for (const q of paths) { const r = C.Clipper.PointInPolygon(pt, toC(q)); if (r === -1) return true; if (r === 1) k++; }
    return k % 2 === 1;
  }

  /* ---------- vectors ---------- */
  const arcN = (r, ang, tol = 0.02) => Math.max(2, Math.ceil(ang / (2 * Math.acos(Math.max(-1, 1 - tol / Math.max(r, tol))))));
  function vecPts(v) {
    if (v.type === 'rect') {
      const r = Math.max(0, Math.min(v.r || 0, v.w / 2, v.h / 2)), pts = [];
      if (r < EPS) return { pts: [[v.x, v.y], [v.x + v.w, v.y], [v.x + v.w, v.y + v.h], [v.x, v.y + v.h]], closed: true };
      const cs = [[v.x + v.w - r, v.y + r, -90], [v.x + v.w - r, v.y + v.h - r, 0], [v.x + r, v.y + v.h - r, 90], [v.x + r, v.y + r, 180]];
      const n = arcN(r, Math.PI / 2);
      for (const [cx, cy, a0] of cs) for (let i = 0; i <= n; i++) { const a = ((a0 + (90 * i) / n) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
      return { pts: dedupe(pts, true), closed: true };
    }
    if (v.type === 'circle') {
      const n = Math.max(24, arcN(v.r, 2 * Math.PI)), pts = [];
      for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; pts.push([v.cx + v.r * Math.cos(a), v.cy + v.r * Math.sin(a)]); }
      return { pts, closed: true };
    }
    if (v.b && v.b.some((x) => Math.abs(x) > 1e-12)) return { pts: G().tessPoly(v), closed: !!v.closed };
    return { pts: v.pts, closed: !!v.closed };
  }
  const G = () => (typeof GEO !== 'undefined' ? GEO : require('./geo.js'));
  function dedupe(pts, closed) {
    const out = [];
    for (const p of pts) if (!out.length || dist(out[out.length - 1], p) > 1e-4) out.push(p);
    if (closed && out.length > 2 && dist(out[0], out[out.length - 1]) < 1e-4) out.pop();
    return out;
  }
  function bbox(list) {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const pts of list) for (const p of pts) { b.x0 = Math.min(b.x0, p[0]); b.y0 = Math.min(b.y0, p[1]); b.x1 = Math.max(b.x1, p[0]); b.y1 = Math.max(b.y1, p[1]); }
    return b;
  }
  function moveVec(v, dx, dy) {
    if (v.type === 'rect') { v.x += dx; v.y += dy; }
    else if (v.type === 'circle') { v.cx += dx; v.cy += dy; }
    else v.pts = v.pts.map((p) => [p[0] + dx, p[1] + dy]);
  }

  /* ---------- DXF import ---------- */
  function parseDXF(text) {
    const L = text.split(/\r?\n/), pairs = [];
    for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);
    let units = 4, i = 0;
    const out = [], segs = [], skipped = {};
    for (let k = 0; k < pairs.length - 1; k++) if (pairs[k][0] === 9 && pairs[k][1] === '$INSUNITS') units = parseInt(pairs[k + 1][1], 10);
    const scale = units === 1 ? 25.4 : units === 5 ? 10 : units === 6 ? 1000 : 1;
    while (i < pairs.length && !(pairs[i][0] === 2 && pairs[i][1] === 'ENTITIES')) i++;
    const ents = [];
    let cur = null;
    for (i++; i < pairs.length; i++) {
      const [c, v] = pairs[i];
      if (c === 0) { if (cur) ents.push(cur); if (v === 'ENDSEC') { cur = null; break; } cur = { type: v, g: [] }; }
      else if (cur) cur.g.push([c, v]);
    }
    if (cur) ents.push(cur);
    const get = (e, c, d = 0) => { const f = e.g.find((x) => x[0] === c); return f ? parseFloat(f[1]) : d; };
    const layer = (e) => (e.g.find((x) => x[0] === 8) || [0, '0'])[1];
    const bulgePts = (a, b, bulge, arr) => {
      if (Math.abs(bulge) < 1e-9) return;
      const th = 4 * Math.atan(bulge), c = dist(a, b), r = c / (2 * Math.sin(Math.abs(th) / 2));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, h = Math.sqrt(Math.max(0, r * r - (c * c) / 4));
      const nx = -(b[1] - a[1]) / c, ny = (b[0] - a[0]) / c, s = (bulge > 0 ? 1 : -1) * (Math.abs(th) > Math.PI ? -1 : 1);
      const cx = mx + nx * h * s, cy = my + ny * h * s;
      const a0 = Math.atan2(a[1] - cy, a[0] - cx), n = arcN(r, Math.abs(th));
      for (let j = 1; j < n; j++) { const t = a0 + (th * j) / n; arr.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    };
    const arcPts = (cx, cy, r, a0, a1) => { let sw = a1 - a0; while (sw <= 0) sw += 2 * Math.PI; const n = arcN(r, sw), p = []; for (let j = 0; j <= n; j++) { const t = a0 + (sw * j) / n; p.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); } return p; };
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k], ly = layer(e);
      if (e.type === 'LWPOLYLINE') {
        const vs = []; let last = null;
        for (const [c, v] of e.g) { if (c === 10) { last = [parseFloat(v), 0, 0]; vs.push(last); } else if (c === 20 && last) last[1] = parseFloat(v); else if (c === 42 && last) last[2] = parseFloat(v); }
        const closed = (get(e, 70) & 1) === 1, pts = vs.map((p) => [p[0], p[1]]), b = vs.map((p) => p[2] || 0).slice(0, closed ? vs.length : vs.length - 1);
        if (closed) out.push({ pts, b, closed: true, layer: ly }); else segs.push({ pts, b, layer: ly });
      } else if (e.type === 'POLYLINE') {
        const closed = (get(e, 70) & 1) === 1, vs = [];
        for (k++; k < ents.length && ents[k].type === 'VERTEX'; k++) vs.push([get(ents[k], 10), get(ents[k], 20), get(ents[k], 42)]);
        const pts = vs.map((p) => [p[0], p[1]]), b = vs.map((p) => p[2] || 0).slice(0, closed ? vs.length : vs.length - 1);
        if (closed) out.push({ pts, b, closed: true, layer: ly }); else segs.push({ pts, b, layer: ly });
      } else if (e.type === 'LINE') segs.push({ pts: [[get(e, 10), get(e, 20)], [get(e, 11), get(e, 21)]], b: [0], layer: ly });
      else if (e.type === 'CIRCLE') out.push({ circle: [get(e, 10), get(e, 20), get(e, 40)], layer: ly });
      else if (e.type === 'ARC') {
        const cx = get(e, 10), cy = get(e, 20), r = get(e, 40), a0 = (get(e, 50) * Math.PI) / 180; let sw = (get(e, 51) * Math.PI) / 180 - a0; while (sw <= 0) sw += 2 * Math.PI;
        const pa = (a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
        if (sw > Math.PI) segs.push({ pts: [pa(a0), pa(a0 + sw / 2), pa(a0 + sw)], b: [Math.tan(sw / 8), Math.tan(sw / 8)], layer: ly });
        else segs.push({ pts: [pa(a0), pa(a0 + sw)], b: [Math.tan(sw / 4)], layer: ly });
      }
      else if (e.type === 'ELLIPSE') {
        const cx = get(e, 10), cy = get(e, 20), mx = get(e, 11), my = get(e, 21), ratio = get(e, 40, 1), t0 = get(e, 41, 0), t1 = get(e, 42, 2 * Math.PI);
        const R = Math.hypot(mx, my), ang = Math.atan2(my, mx), pts = []; let sw = t1 - t0; while (sw <= 0) sw += 2 * Math.PI;
        const n = arcN(R, sw);
        for (let j = 0; j <= n; j++) { const t = t0 + (sw * j) / n, x = R * Math.cos(t), y = R * ratio * Math.sin(t); pts.push([cx + x * Math.cos(ang) - y * Math.sin(ang), cy + x * Math.sin(ang) + y * Math.cos(ang)]); }
        if (Math.abs(sw - 2 * Math.PI) < 1e-6) { pts.pop(); out.push({ pts, b: pts.map(() => 0), closed: true, layer: ly }); } else segs.push({ pts, b: pts.slice(1).map(() => 0), layer: ly });
      } else if (e.type === 'SPLINE') {
        const deg = get(e, 71, 3), knots = [], ctrl = [], fit = []; let lc = null, lf = null;
        for (const [c, v] of e.g) { if (c === 40) knots.push(parseFloat(v)); else if (c === 10) { lc = [parseFloat(v), 0]; ctrl.push(lc); } else if (c === 20 && lc) lc[1] = parseFloat(v); else if (c === 11) { lf = [parseFloat(v), 0]; fit.push(lf); } else if (c === 21 && lf) lf[1] = parseFloat(v); }
        let pts = [];
        if (ctrl.length > deg && knots.length === ctrl.length + deg + 1) {
          const lo = knots[deg], hi = knots[knots.length - deg - 1], N = Math.max(40, ctrl.length * 12);
          for (let j = 0; j <= N; j++) pts.push(deBoor(deg, knots, ctrl, lo + ((hi - lo) * j) / N - (j === N ? 1e-9 : 0)));
        } else pts = fit.length ? fit : ctrl;
        const closed = (get(e, 70) & 1) === 1 || (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 0.01);
        if (closed) { const q = dedupe(pts, true); out.push({ pts: q, b: q.map(() => 0), closed: true, layer: ly }); } else segs.push({ pts, b: pts.slice(1).map(() => 0), layer: ly });
      } else if (e.type !== 'VERTEX' && e.type !== 'SEQEND') skipped[e.type] = (skipped[e.type] || 0) + 1;
    }
    // join open segments end to end (per layer)
    const chains = joinSegments(segs, 0.02);
    for (const ch of chains) out.push(ch);
    const vecs = out.map((o) => {
      if (o.circle) return { type: 'circle', cx: o.circle[0] * scale, cy: o.circle[1] * scale, r: o.circle[2] * scale, layer: o.layer };
      const P = G().clean({ pts: o.pts.map((p) => [p[0] * scale, p[1] * scale]), b: (o.b || []).slice(), closed: o.closed });
      return { type: 'poly', pts: P.pts, b: P.b, closed: o.closed, layer: o.layer };
    }).filter((v) => v.type === 'circle' || v.pts.length > 1);
    return { vecs, skipped, units };
  }
  function deBoor(p, U, P, u) {
    let k = p; while (k < U.length - p - 2 && u >= U[k + 1]) k++;
    const d = []; for (let j = 0; j <= p; j++) d.push(P[j + k - p].slice());
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const i = j + k - p, den = U[i + p - r + 1] - U[i], a = den ? (u - U[i]) / den : 0; d[j] = [lerp(d[j - 1][0], d[j][0], a), lerp(d[j - 1][1], d[j][1], a)]; }
    return d[p];
  }
  function joinSegments(segs, tol) {
    const rev = (x) => ({ ...x, pts: x.pts.slice().reverse(), b: x.b.slice().reverse().map((v) => -v) });
    const left = segs.map((x) => ({ ...x, pts: x.pts.slice(), b: (x.b || x.pts.slice(1).map(() => 0)).slice() })), chains = [];
    while (left.length) {
      let ch = left.shift(), grew = true;
      while (grew) {
        grew = false;
        for (let i = 0; i < left.length; i++) {
          let s2 = left[i]; if (s2.layer !== ch.layer) continue;
          const a = ch.pts[0], b = ch.pts[ch.pts.length - 1], c = s2.pts[0], d = s2.pts[s2.pts.length - 1];
          if (dist(b, c) < tol) { ch.pts.push(...s2.pts.slice(1)); ch.b.push(...s2.b); }
          else if (dist(b, d) < tol) { s2 = rev(s2); ch.pts.push(...s2.pts.slice(1)); ch.b.push(...s2.b); }
          else if (dist(a, d) < tol) { ch.pts.unshift(...s2.pts.slice(0, -1)); ch.b.unshift(...s2.b); }
          else if (dist(a, c) < tol) { s2 = rev(s2); ch.pts.unshift(...s2.pts.slice(0, -1)); ch.b.unshift(...s2.b); }
          else continue;
          left.splice(i, 1); grew = true; break;
        }
      }
      const closed = ch.pts.length > 2 && dist(ch.pts[0], ch.pts[ch.pts.length - 1]) < tol;
      chains.push({ pts: closed ? ch.pts.slice(0, -1) : ch.pts, b: ch.b, closed, layer: ch.layer });
    }
    return chains;
  }

  /* ---------- operation builder ---------- */
  function Op(tool, label, J) {
    const ms = []; let cur = [null, null, null];
    const same = (a, b) => a !== null && Math.abs(a - b) < 5e-4;
    const add = (g, x, y, z, f) => {
      x = x ?? cur[0]; y = y ?? cur[1]; z = z ?? cur[2];
      if (same(cur[0], x) && same(cur[1], y) && same(cur[2], z)) return;
      ms.push([g, x, y, z, f]); cur = [x, y, z];
    };
    const o = {
      tool, label, ms,
      cur: () => cur,
      rapidZ: (z) => add(0, null, null, z, 0),
      rapidXY: (x, y) => add(0, x, y, null, 0),
      feed: (x, y, z, f) => add(1, x, y, z, f),
      // Move to (x,y) above an area already cleared down to zClear, ready to cut.
      travel(x, y, zClear, linkSafe) {
        const c = cur;
        if (c[0] === null) { o.rapidZ(J.safeZ); }
        else if (linkSafe) { o.feed(x, y, Math.max(c[2], zClear), tool.F); return; }
        else if (c[2] < J.clearZ) o.rapidZ(J.clearZ);
        o.rapidXY(x, y);
        o.rapidZ(zClear >= -1e-6 ? J.clearZ : Math.min(J.clearZ, zClear + 2));
      },
      end() { if (cur[2] !== null && cur[2] < J.safeZ) o.rapidZ(J.safeZ); }
    };
    return o;
  }

  // Closed ring: start at the middle of its longest segment (clean, straight entry).
  function rotateStart(ring) {
    let best = 0, bl = -1;
    for (let i = 0; i < ring.length; i++) { const l = dist(ring[i], ring[(i + 1) % ring.length]); if (l > bl) { bl = l; best = i; } }
    const a = ring[best], b = ring[(best + 1) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return [m, ...ring.slice(best + 1), ...ring.slice(0, best + 1)];
  }
  function rotateNearest(ring, p) {
    let best = 0, bd = Infinity;
    ring.forEach((q, i) => { const d = dist(q, p); if (d < bd) { bd = d; best = i; } });
    return [...ring.slice(best), ...ring.slice(0, best)];
  }
  // Orient a ring for climb (or conventional) cutting. wallInside: the finished wall is inside the ring.
  function orient(ring, wallInside, climb) {
    const cw = wallInside === climb; // climb + wall inside => clockwise
    const isCW = area(ring) < 0;
    return cw === isCW ? ring : ring.slice().reverse();
  }

  /* ---- polyline walking helpers ---- */
  const MIN_RAMP = 5;
  const cum = (pts) => { const D = [0]; for (let i = 1; i < pts.length; i++) D.push(D[i - 1] + dist(pts[i - 1], pts[i])); return D; };
  const ptAt = (pts, D, d) => { let i = 1; while (i < D.length - 1 && D[i] < d) i++; const t = Math.max(0, Math.min(1, (d - D[i - 1]) / ((D[i] - D[i - 1]) || 1))); return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)]; };
  // Feed along a polyline from distance d0 to d1 (either direction), height given by zf(d).
  function walk(o, pts, D, d0, d1, zf, F) {
    const fwd = d1 >= d0, lo = Math.min(d0, d1), hi = Math.max(d0, d1);
    const inner = D.filter((d) => d > lo + 1e-9 && d < hi - 1e-9);
    if (!fwd) inner.reverse();
    for (const d of [...inner, d1]) { const p = ptAt(pts, D, d); o.feed(p[0], p[1], zf(d), F); }
  }
  // Tangential arc lead-in on the waste side, ending at ring[0]. Returns points A..S.
  function leadArc(ring, wallInside, len, rad) {
    if (!(len > 0) || ring.length < 2) return null;
    const S = ring[0], L = dist(ring[1], S) || 1, t = [(ring[1][0] - S[0]) / L, (ring[1][1] - S[1]) / L];
    const nInt = area(ring) > 0 ? [-t[1], t[0]] : [t[1], -t[0]], nW = wallInside ? [-nInt[0], -nInt[1]] : nInt;
    const R = Math.max(rad || 50, len * 0.7), fm = Math.min(Math.PI / 2, len / R), n = Math.max(4, Math.ceil(fm / (Math.PI / 72)));
    const C = [S[0] + R * nW[0], S[1] + R * nW[1]], out = [];
    for (let i = n; i >= 0; i--) { const f = (fm * i) / n; out.push([C[0] - R * nW[0] * Math.cos(f) - R * t[0] * Math.sin(f), C[1] - R * nW[1] * Math.cos(f) - R * t[1] * Math.sin(f)]); }
    out[out.length - 1] = S.slice();
    return out;
  }
  // One pass around a closed ring at depth z. The tool must be at lead[0] (or ring[0]) at height zPrev.
  // Entry is a zig-zag ramp along the lead-in and the ring — never a straight plunge.
  function cutLoop(o, ring, z, zPrev, opt) {
    const lead = opt.lead && opt.lead.length > 1 ? opt.lead : [ring[0]];
    const loop = [...ring, ring[0]], E = [...lead, ...loop.slice(1)], DE = cum(E), LE = DE[DE.length - 1];
    if (zPrev > z + 1e-6) {
      const R = Math.min(Math.max(opt.ramp || 0, MIN_RAMP), LE * 0.45), zm = (zPrev + z) / 2;
      walk(o, E, DE, 0, R, (d) => zPrev + ((zm - zPrev) * d) / R, opt.Fz);
      walk(o, E, DE, R, 0, (d) => z + ((zm - z) * d) / R, opt.Fz);
    }
    if (lead.length > 1) walk(o, lead, cum(lead), 0, cum(lead)[lead.length - 1], () => z, opt.F);
    const D = cum(loop), Lt = D[D.length - 1];
    // Tabs are crossed with short ramps (about 27°) so the tool never drops straight down.
    const tabs = opt.tabs && z < opt.zTab - 1e-6 ? opt.tabs : [], w = Math.max(2, (opt.zTab - z) * 2);
    const zAt = (d) => { let zz = z; for (const [a, b] of tabs) { if (d > a - w && d < a) zz = Math.max(zz, z + ((opt.zTab - z) * (d - a + w)) / w); else if (d >= a && d <= b) zz = Math.max(zz, opt.zTab); else if (d > b && d < b + w) zz = Math.max(zz, opt.zTab - ((opt.zTab - z) * (d - b)) / w); } return zz; };
    const brk = new Set(D); for (const [a, b] of tabs) for (const d of [a - w, a, b, b + w]) brk.add(Math.min(Lt, Math.max(0, d)));
    const ds = [...brk].filter((d) => d >= 0 && d <= Lt).sort((a, b) => a - b);
    for (let i = 1; i < ds.length; i++) { const p1 = ptAt(loop, D, ds[i]), z1 = zAt(ds[i]); o.feed(p1[0], p1[1], z1, z1 < o.cur()[2] - 1e-6 ? opt.Fz : opt.F); }
  }
  // Ramp into an open path (zig-zag over its start), then cut it. Tool at pts[0] at zPrev.
  function cutOpen(o, pts, z, zPrev, opt) {
    const D = cum(pts), L = D[D.length - 1];
    if (zPrev > z + 1e-6) {
      const R = Math.min(Math.max(opt.ramp || 0, MIN_RAMP), L * 0.45), zm = (zPrev + z) / 2;
      walk(o, pts, D, 0, R, (d) => zPrev + ((zm - zPrev) * d) / R, opt.Fz);
      walk(o, pts, D, R, 0, (d) => z + ((zm - z) * d) / R, opt.Fz);
    }
    walk(o, pts, D, 0, L, () => z, opt.F);
  }

  const passDepths = (start, depth, step) => { const n = Math.max(1, Math.ceil((depth - start) / Math.max(0.01, step) - 1e-9)); return Array.from({ length: n }, (_, k) => -(start + ((depth - start) * (k + 1)) / n)); };
  function tabsFor(ring, p, r, skip) {
    if (!p.tabs || !p.tabs.on || !(p.tabs.n > 0)) return null;
    let L = 0; for (let i = 0; i < ring.length; i++) L += dist(ring[i], ring[(i + 1) % ring.length]);
    const half = p.tabs.len / 2 + r, w = 2 + Math.max(0, (p.tabs.h || 0) * 2), a = Math.min(L * 0.5, skip + half + w), b = L - half - w, out = [];
    if (b <= a) return null;
    for (let i = 0; i < p.tabs.n; i++) { const c = a + ((b - a) * (i + 0.5)) / p.tabs.n; out.push([c - half, c + half]); }
    return out;
  }

  /* ---------- toolpaths ---------- */
  // Cut a closed ring in several depth passes with lead-in, ramps and optional tabs. Ends with a lead-out.
  function ringPasses(o, ring, zs, zStart, tool, p, wallInside, r) {
    const lead = p.lead && p.lead.on === false ? null : leadArc(ring, wallInside, p.lead ? p.lead.len : 10, p.lead ? p.lead.rad : 50);
    const A = lead ? lead[0] : ring[0], LL = lead ? cum(lead)[lead.length - 1] : 0;
    const tb = tabsFor(ring, p, r, Math.max(0, Math.max(p.ramp || 0, MIN_RAMP) - LL) + 1);
    const zTab = -p.depth + (p.tabs ? p.tabs.h || 0 : 0);
    o.travel(A[0], A[1], zStart);
    o.feed(A[0], A[1], zStart, tool.Fz);
    let zPrev = zStart;
    zs.forEach((z, k) => {
      if (k && lead) walk(o, lead, cum(lead), LL, 0, () => zPrev, tool.F);
      cutLoop(o, ring, z, zPrev, { F: tool.F, Fz: tool.Fz, ramp: p.ramp, lead, tabs: tb, zTab });
      zPrev = z;
    });
    if (lead) walk(o, lead, cum(lead), LL, 0, () => zPrev, tool.F);
  }
  function tpProfile(J, vecs, tool, p) {
    const r = tool.d / 2, o = Op(tool, 'Profile', J), climb = p.dir !== 'conv';
    const items = vecs.map((v) => ({ v, ...vecPts(v) }));
    if (p.order === 'small') items.sort((a, b) => Math.abs(area(a.pts)) - Math.abs(area(b.pts)));
    const zs = passDepths(p.start || 0, p.depth, tool.stepdown), z0 = -(p.start || 0);
    for (const it of items) {
      if (!it.closed) {
        const pts = it.pts; if (pts.length < 2) continue;
        o.travel(pts[0][0], pts[0][1], z0); o.feed(pts[0][0], pts[0][1], z0, tool.Fz);
        let fwd = true, zPrev = z0;
        for (const z of zs) { cutOpen(o, fwd ? pts : pts.slice().reverse(), z, zPrev, { F: tool.F, Fz: tool.Fz, ramp: p.ramp }); fwd = !fwd; zPrev = z; }
        continue;
      }
      const base = ccw(it.pts), dOff = p.side === 'outside' ? r + (p.allow || 0) : p.side === 'inside' ? -(r + (p.allow || 0)) : 0;
      for (let ring of offset([base], dOff)) {
        const hole = area(ring) < 0, wallIn = dOff === 0 && p.wallOut ? hole : (dOff >= 0) !== hole;
        ring = rotateStart(orient(ring, wallIn, climb));
        ringPasses(o, ring, zs, z0, tool, p, wallIn, r);
      }
    }
    o.end(); return [o];
  }

  function tpPocket(J, vecs, tool, p) {
    const r = tool.d / 2, o = Op(tool, 'Pocket', J), climb = p.dir !== 'conv';
    const closed = vecs.map(vecPts).filter((x) => x.closed).map((x) => x.pts);
    const reg = region(closed), so = Math.max(0.05, (tool.stepover / 100) * tool.d);
    const zs = passDepths(p.start || 0, p.depth, tool.stepdown);
    const levels = [];
    for (let i = 0; i < 5000; i++) { const rings = offset(reg, -(r + (p.allow || 0)) - i * so); if (!rings.length) break; levels.push(rings); }
    const safeArea = offset(reg, -r + 0.01);
    let zPrev = -(p.start || 0);
    for (const z of zs) {
      let last = null;
      for (let li = levels.length - 1; li >= 0; li--) {
        for (let ring of levels[li]) {
          ring = orient(ring, area(ring) < 0, climb);
          ring = last ? rotateNearest(ring, last) : rotateStart(ring);
          const s = ring[0];
          let link = false;
          if (last && dist(last, s) <= so * 1.6) {
            link = true;
            for (let t = 0; t <= 1; t += 0.1) if (!inRegion(safeArea, [lerp(last[0], s[0], t), lerp(last[1], s[1], t)])) { link = false; break; }
          }
          if (link) { o.feed(s[0], s[1], z, tool.F); cutLoop(o, ring, z, z, { F: tool.F, Fz: tool.Fz, ramp: p.ramp }); }
          else { o.travel(s[0], s[1], zPrev); o.feed(s[0], s[1], zPrev, tool.Fz); cutLoop(o, ring, z, zPrev, { F: tool.F, Fz: tool.Fz, ramp: p.ramp }); }
          last = ring[0];
        }
      }
      zPrev = z;
    }
    o.end(); return [o];
  }

  // Holes: a drill bit pecks straight down; an end mill bores the hole in a helix (no straight plunge).
  function tpDrill(J, vecs, tool, p) {
    const o = Op(tool, 'Drill', J), r = tool.d / 2, z0 = -(p.start || 0);
    const holes = vecs.map((v) => { if (v.type === 'circle') return [v.cx, v.cy, v.r]; const b = bbox([vecPts(v).pts]); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, Math.min(b.x1 - b.x0, b.y1 - b.y0) / 2]; });
    const order = []; let cur = [0, 0]; const left = holes.slice();
    while (left.length) { let bi = 0, bd = Infinity; left.forEach((q, i) => { const d = dist(q, cur); if (d < bd) { bd = d; bi = i; } }); cur = left.splice(bi, 1)[0]; order.push(cur); }
    for (const [x, y, hr] of order) {
      if (tool.type === 'drill') {
        const peck = p.peck > 0 ? p.peck : p.depth;
        o.travel(x, y, z0); o.feed(x, y, z0, tool.Fz);
        let z = z0;
        while (z > -p.depth + 1e-6) {
          const zn = Math.max(-p.depth, z - peck);
          o.feed(x, y, zn, tool.Fz); z = zn;
          if (z > -p.depth + 1e-6) { o.rapidZ(J.clearZ); o.rapidZ(z + 0.5); }
        }
        o.rapidZ(J.clearZ);
        continue;
      }
      const rh = hr - r;
      if (rh < 0.2) { o.skipped = (o.skipped || 0) + 1; continue; } // hole not bigger than the tool: cannot be bored without plunging
      const pitch = Math.max(0.2, Math.min(p.peck > 0 ? p.peck : 2, tool.stepdown)), seg = Math.max(24, Math.ceil((2 * Math.PI * rh) / 2));
      o.travel(x + rh, y, z0); o.feed(x + rh, y, z0, tool.Fz);
      let z = z0, a = 0;
      const climbSign = p.dir === 'conv' ? -1 : 1; // climb inside a hole = counter-clockwise
      while (z > -p.depth + 1e-6) {
        for (let i = 1; i <= seg; i++) { a += (climbSign * 2 * Math.PI) / seg; const zz = Math.max(-p.depth, z - (pitch * i) / seg); o.feed(x + rh * Math.cos(a), y + rh * Math.sin(a), zz, tool.Fz); }
        z = Math.max(-p.depth, z - pitch);
      }
      for (let i = 1; i <= seg; i++) { a += (climbSign * 2 * Math.PI) / seg; o.feed(x + rh * Math.cos(a), y + rh * Math.sin(a), z, tool.F); }
      o.feed(x, y, z, tool.F);
      o.rapidZ(J.clearZ);
    }
    o.end(); return [o];
  }

  // Parts closer than the tool diameter: an outside profile would cut into the neighbour.
  function tooClose(vecs, D) {
    const polys = vecs.map(vecPts).filter((x) => x.closed).map((x) => ccw(x.pts)), bbs = polys.map((p) => bbox([p])), pairs = [];
    for (let i = 0; i < polys.length; i++) {
      const grown = null; void grown;
      for (let j = i + 1; j < polys.length; j++) {
        const a = bbs[i], b = bbs[j];
        if (a.x0 - D > b.x1 || b.x0 - D > a.x1 || a.y0 - D > b.y1 || b.y0 - D > a.y1) continue;
        const g = offset([polys[i]], D - 0.05), c = new C.Clipper(); c.AddPaths(g.map(toC), C.PolyType.ptSubject, true); c.AddPath(toC(polys[j]), C.PolyType.ptClip, true);
        const sol = new C.Paths(); c.Execute(C.ClipType.ctIntersection, sol, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
        if (sol.some((s) => s.length > 2)) pairs.push([i, j]);
      }
    }
    return pairs.length;
  }

  // Edge profile (round-over / chamfer) with a ball-nose, optional flat roughing and cut-out.
  function edgeSamples(prof, rt) {
    const { type, a, b } = prof, out = [], N = 720;
    const push = (s, z, ns, nz) => out.push({ s, z, cs: s + rt * ns, cz: z + rt * nz });
    if (type === 'round') {
      for (let i = 0; i <= N; i++) { const f = (i / N) * Math.PI / 2, s = -(a - a * Math.sin(f)), z = -b + b * Math.cos(f); const ns = Math.sin(f) / a, nz = Math.cos(f) / b, L = Math.hypot(ns, nz); push(s, z, ns / L, nz / L); }
    } else {
      const L = Math.hypot(a, b), n = [b / L, a / L], tc = Math.atan2(n[0], n[1]), M = 90;
      for (let i = 0; i <= M; i++) { const t = (i / M) * tc; push(-a, 0, Math.sin(t), Math.cos(t)); }
      for (let i = 1; i <= N; i++) { const t = i / N; push(-a + a * t, -b * t, n[0], n[1]); }
      for (let i = 1; i <= M; i++) { const t = tc + (i / M) * (Math.PI / 2 - tc); push(0, -b, Math.sin(t), Math.cos(t)); }
    }
    return out;
  }
  const edgeInset = (prof, z) => { const { type, a, b } = prof, zz = Math.min(0, Math.max(-b, z)); if (type === 'round') { const c = (zz + b) / b; return a - a * Math.sqrt(Math.max(0, 1 - c * c)); } return a * (1 + zz / b); };
  function edgePasses(prof, rt, step) {
    const S = edgeSamples(prof, rt), acc = [0];
    for (let i = 1; i < S.length; i++) acc.push(acc[i - 1] + Math.hypot(S[i].cs - S[i - 1].cs, S[i].cz - S[i - 1].cz));
    const tot = acc[acc.length - 1], n = Math.max(1, Math.ceil(tot / step)), res = []; let j = 0;
    for (let k = 0; k <= n; k++) {
      const d = (tot * k) / n; while (j < S.length - 2 && acc[j + 1] < d) j++;
      const t = Math.min(1, Math.max(0, (d - acc[j]) / ((acc[j + 1] - acc[j]) || 1))), A = S[j], B = S[j + 1];
      const cs = lerp(A.cs, B.cs, t), cz = lerp(A.cz, B.cz, t); res.push({ cs, cz, tip: cz - rt });
    }
    return res;
  }
  function tpEdge(J, vecs, ball, p, rough) {
    const ops = [], rt = ball.d / 2, prof = { type: p.profile, a: p.a, b: p.b }, climb = p.dir !== 'conv';
    const bases = vecs.map(vecPts).filter((x) => x.closed).map((x) => ccw(x.pts));
    if (rough) {
      const o = Op(rough, 'Edge roughing', J), Df = rough.d, n = Math.max(1, Math.ceil(p.b / rough.stepdown - 1e-9)), sOut = Math.max(2 * rt, Df) + 1;
      for (const base of bases) {
        let zPrev = 0, last = null;
        for (let j = 1; j <= n; j++) {
          const z = (-p.b * j) / n, sE = -edgeInset(prof, z) + (p.allow ?? 0.5), c0 = sE + Df / 2, c1 = Math.max(c0, sOut - Df / 2);
          const k = c1 > c0 + 1e-6 ? Math.max(1, Math.ceil((c1 - c0) / (Df * 0.75))) : 0;
          for (let i = 0; i <= k; i++) {
            for (let ring of offset([base], k ? lerp(c0, c1, i / k) : c0)) {
              ring = orient(ring, area(ring) > 0, climb);
              ring = last ? rotateNearest(ring, last) : rotateStart(ring);
              const zIn = i === 0 ? zPrev : z;
              if (!last) { o.travel(ring[0][0], ring[0][1], 0); o.feed(ring[0][0], ring[0][1], 0, rough.Fz); }
              else o.feed(ring[0][0], ring[0][1], zIn, rough.F);
              cutLoop(o, ring, z, zIn, { F: rough.F, Fz: rough.Fz, ramp: p.ramp || 40 });
              last = ring[0];
            }
          }
          zPrev = z;
        }
        o.rapidZ(J.clearZ); last = null;
      }
      o.end(); ops.push(o);
    }
    const o = Op(ball, 'Edge finish', J), passes = edgePasses(prof, rt, p.step || 1);
    for (const base of bases) {
      let last = null;
      passes.forEach((ps) => {
        for (let ring of offset([base], ps.cs)) {
          ring = orient(ring, area(ring) > 0, climb);
          ring = last ? rotateNearest(ring, last) : rotateStart(ring);
          if (last && dist(last, ring[0]) < Math.max(3, 2 * (p.step || 1))) o.feed(ring[0][0], ring[0][1], ps.tip, ball.F);
          else { o.travel(ring[0][0], ring[0][1], ps.tip + 0.01); o.feed(ring[0][0], ring[0][1], ps.tip, ball.Fz); }
          for (const q of ring.slice(1)) o.feed(q[0], q[1], ps.tip, ball.F);
          o.feed(ring[0][0], ring[0][1], ps.tip, ball.F);
          last = ring[0];
        }
      });
      o.rapidZ(J.clearZ);
    }
    o.end(); ops.push(o);
    if (p.cutout && rough) {
      const vecsC = bases.map((pts) => ({ type: 'poly', pts, closed: true }));
      const [c] = tpProfile(J, vecsC, rough, { side: 'outside', start: p.b, depth: J.T + (p.through || 0), ramp: p.ramp || 40, dir: p.dir, tabs: p.tabs, lead: p.lead, order: 'as' });
      c.label = 'Edge cut-out'; ops.push(c);
    }
    return ops;
  }

  // V-bit chamfer of a closed vector edge: tool tip runs on the vector at the chamfer depth.
  function tpChamfer(J, vecs, tool, p) {
    const half = ((tool.angle || 90) / 2) * Math.PI / 180, depth = p.width / Math.tan(half);
    const [o] = tpProfile(J, vecs, { ...tool, d: 0 }, { side: 'on', start: 0, depth, ramp: p.ramp, lead: { on: true, len: 5, rad: 100 }, wallOut: p.side === 'inside', dir: p.dir });
    o.tool = tool; o.label = 'Chamfer'; return [o];
  }

  function compute(J, tp, vecs, tools) {
    const tool = tools.find((t) => t.id === tp.toolId), sel = vecs.filter((v) => tp.vecIds.includes(v.id));
    if (!tool) throw new Error('Choose a tool.');
    if (!sel.length) throw new Error('No vectors selected for this toolpath.');
    const p = tp.p;
    if (tp.kind === 'profile') return tpProfile(J, sel, tool, p);
    if (tp.kind === 'pocket') return tpPocket(J, sel, tool, p);
    if (tp.kind === 'drill') return tpDrill(J, sel, tool, p);
    if (tp.kind === 'chamfer') return tpChamfer(J, sel, tool, p);
    if (tp.kind === 'edge') return tpEdge(J, sel, tool, p, tools.find((t) => t.id === p.roughId) || null);
    throw new Error('Unknown toolpath');
  }

  function stats(op, J) {
    let fl = 0, rl = 0, t = 0, zMin = Infinity, prev = null;
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const m of op.ms) {
      if (prev && prev[0] !== null && m[1] !== null) {
        const d = Math.hypot(m[1] - prev[0], m[2] - prev[1], m[3] - prev[2]);
        if (m[0] === 1) { fl += d; t += d / (m[4] || 1000); } else { rl += d; t += d / (J.rapid || 15000); }
      }
      if (m[0] === 1) { zMin = Math.min(zMin, m[3]); b.x0 = Math.min(b.x0, m[1]); b.y0 = Math.min(b.y0, m[2]); b.x1 = Math.max(b.x1, m[1]); b.y1 = Math.max(b.y1, m[2]); }
      prev = [m[1], m[2], m[3]];
    }
    return { feedLen: fl, rapidLen: rl, time: t, zMin, bb: b };
  }

  /* ---------- post-processor ---------- */
  function origin(J) {
    const o = J.origin || 'bl', ox = o.includes('r') ? J.W : o === 'c' ? J.W / 2 : 0, oy = o.includes('t') ? J.H : o === 'c' ? J.H / 2 : 0;
    return { ox, oy, oz: J.zZero === 'table' ? J.T : 0 };
  }
  function post(J, P, ops, name) {
    const { ox, oy, oz } = origin(J), d = P.decimals ?? 3, out = [];
    let n = P.lineStart || 10, f = null, cur = [null, null, null];
    const num = (v) => { const r = Math.round(v * 10 ** d) / 10 ** d; return (Object.is(r, -0) ? 0 : r).toFixed(d); };
    const sp = P.spaces ? ' ' : '';
    const line = (s) => { if (!s) return; out.push(P.lineNumbers ? `N${n}${sp}${s}` : s); n += P.lineStep || 10; };
    const fill = (tpl, t) => tpl.replace(/\{T\}/g, t.number).replace(/\{S\}/g, t.S).replace(/\{SAFE\}/g, num(J.safeZ + oz)).replace(/\{HOMEX\}/g, num(J.homeX)).replace(/\{HOMEY\}/g, num(J.homeY)).replace(/\{NAME\}/g, name || '').replace(/\{TOOL\}/g, t.name);
    const block = (tpl, t) => fill(tpl, t).split('\n').map((s) => s.trim()).forEach(line);
    const fmtF = (v) => (P.feedDecimals ? Number(v).toFixed(P.feedDecimals) : String(Math.round(v)));
    let prevTool = null;
    ops.forEach((o, i) => {
      if (i === 0) block(P.header, o.tool);
      else if (o.tool.id !== prevTool.id) block(P.toolChange, o.tool);
      if (P.comments) line(`(${String(o.label).replace(/[()]/g, '')} - ${String(o.tool.name).replace(/[()]/g, '')})`);
      for (const m of o.ms) {
        const x = m[1] === null ? null : m[1] - ox, y = m[2] === null ? null : m[2] - oy, z = m[3] === null ? null : m[3] + oz;
        let s = m[0] === 1 ? 'G1' : 'G0';
        const parts = [];
        const ax = (k, v, idx) => { if (v === null) return; if (P.fullXYZ || cur[idx] === null || num(v) !== num(cur[idx])) parts.push(`${k}${num(v)}`); cur[idx] = v; };
        if (P.fullXYZ && x !== null && y !== null) { ax('X', x, 0); ax('Y', y, 1); ax('Z', z, 2); }
        else { ax('X', x, 0); ax('Y', y, 1); ax('Z', z, 2); }
        if (!parts.length) continue;
        if (m[0] === 1 && m[4] !== f) { parts.push(`F${fmtF(m[4])}`); f = m[4]; }
        line(s + sp + parts.join(sp));
      }
      prevTool = o.tool;
    });
    if (ops.length) block(P.footer, prevTool);
    return out.join(P.eol || '\r\n') + (P.eol || '\r\n');
  }

  /* ---------- simulation (height map) ---------- */
  function simulate(J, ops, maxCells = 900) {
    const res = Math.max(0.25, Math.max(J.W, J.H) / maxCells), nx = Math.ceil(J.W / res), ny = Math.ceil(J.H / res);
    const hm = new Float32Array(nx * ny).fill(0);
    for (const o of ops) {
      const t = o.tool, r = Math.max(res * 0.6, t.d / 2), half = ((t.angle || 90) / 2) * Math.PI / 180, ri = Math.ceil(r / res);
      const prof = (dd) => (t.type === 'ball' ? r - Math.sqrt(Math.max(0, r * r - dd * dd)) : t.type === 'vbit' ? dd / Math.tan(half) : 0);
      const k = []; for (let j = -ri; j <= ri; j++) for (let i = -ri; i <= ri; i++) { const dd = Math.hypot(i, j) * res; if (dd <= r) k.push([i, j, prof(dd)]); }
      let prev = null;
      for (const m of o.ms) {
        if (m[0] === 1 && prev) {
          const L = Math.hypot(m[1] - prev[0], m[2] - prev[1]), steps = Math.max(1, Math.ceil(L / (res * 0.7)));
          for (let s = 0; s <= steps; s++) {
            const x = lerp(prev[0], m[1], s / steps), y = lerp(prev[1], m[2], s / steps), z = lerp(prev[2], m[3], s / steps);
            if (z >= 0) continue;
            const ci = Math.floor(x / res), cj = Math.floor(y / res);
            for (const [i, j, dz] of k) {
              const a = ci + i, b = cj + j; if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
              const v = z + dz, idx = b * nx + a; if (v < hm[idx]) hm[idx] = v;
            }
          }
        }
        if (m[1] !== null) prev = [m[1], m[2], m[3]];
      }
    }
    for (let i = 0; i < hm.length; i++) if (hm[i] < -J.T) hm[i] = -J.T;
    return { hm, nx, ny, res };
  }

  return { tooClose, parseDXF, vecPts, bbox, moveVec, compute, stats, post, simulate, offset, area, origin, edgeSamples, edgePasses, edgeInset };
})();
if (typeof module !== 'undefined') module.exports = ENG;
