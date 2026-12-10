/* CNC Studio — drawing geometry (works on the shape list S.vecs).
   Shapes: rect {x,y,w,h,r}, circle {cx,cy,r}, poly {pts:[[x,y]..], b:[bulge per segment], closed}.
   A bulge is tan(sweep/4) of the arc from pts[i] to pts[i+1] (DXF LWPOLYLINE convention, + = counter-clockwise). */
const GEO = (() => {
  const E = 1e-9, TAU = Math.PI * 2;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
  const len = (a) => Math.hypot(a[0], a[1]), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
  const normA = (a) => ((a % TAU) + TAU) % TAU;
  const clone = (v) => JSON.parse(JSON.stringify(v));

  /* ---------- shapes as polylines ---------- */
  function toPoly(v) {
    if (v.type === 'poly') { const n = v.pts.length, ns = v.closed ? n : n - 1, b = (v.b || []).slice(0, ns); while (b.length < ns) b.push(0); return { ...v, pts: v.pts.map((p) => p.slice()), b, closed: !!v.closed }; }
    if (v.type === 'circle') return { id: v.id, layer: v.layer, type: 'poly', pts: [[v.cx + v.r, v.cy], [v.cx - v.r, v.cy]], b: [1, 1], closed: true };
    const r = Math.max(0, Math.min(v.r || 0, v.w / 2, v.h / 2)), { x, y, w, h } = v;
    if (r < E) return { id: v.id, layer: v.layer, type: 'poly', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], b: [0, 0, 0, 0], closed: true };
    const t = Math.tan(Math.PI / 8);
    return { id: v.id, layer: v.layer, type: 'poly', pts: [[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]], b: [0, t, 0, t, 0, t, 0, t], closed: true };
  }
  // Arc from p0 to p1 with bulge b: centre, radius, start angle, signed sweep
  function arcOf(p0, p1, b) {
    const c = dist(p0, p1), m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], n = [-(p1[1] - p0[1]) / (c || 1), (p1[0] - p0[0]) / (c || 1)];
    const k = (c * (1 - b * b)) / (4 * b), C = [m[0] + n[0] * k, m[1] + n[1] * k];
    return { c: C, r: (c * (1 + b * b)) / (4 * Math.abs(b)), a0: Math.atan2(p0[1] - C[1], p0[0] - C[0]), sw: 4 * Math.atan(b) };
  }
  function segsOf(v) {
    const P = toPoly(v), n = P.pts.length, out = [];
    for (let i = 0; i < (P.closed ? n : n - 1); i++) {
      const p0 = P.pts[i], p1 = P.pts[(i + 1) % n], b = P.b[i] || 0;
      if (Math.abs(b) < 1e-9) out.push({ i, kind: 'line', p0, p1 });
      else out.push({ i, kind: 'arc', p0, p1, b, ...arcOf(p0, p1, b) });
    }
    return out;
  }
  const arcN = (r, ang, tol = 0.02) => Math.max(2, Math.ceil(Math.abs(ang) / (2 * Math.acos(Math.max(-1, 1 - tol / Math.max(r, tol))))));
  function segPt(s, t) { if (s.kind === 'line') return [s.p0[0] + (s.p1[0] - s.p0[0]) * t, s.p0[1] + (s.p1[1] - s.p0[1]) * t]; const a = s.a0 + s.sw * t; return [s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]; }
  function segLen(s) { return s.kind === 'line' ? dist(s.p0, s.p1) : Math.abs(s.sw) * s.r; }
  function tessPoly(v, tol) {
    const ss = segsOf(v), out = [];
    for (const s of ss) { out.push(s.p0.slice()); if (s.kind === 'arc') { const n = arcN(s.r, s.sw, tol); for (let j = 1; j < n; j++) out.push(segPt(s, j / n)); } }
    if (!v.closed && ss.length) out.push(ss[ss.length - 1].p1.slice());
    return out;
  }
  function fromPoly(P) { const n = P.pts.length, ns = P.closed ? n : n - 1; return { ...P, type: 'poly', b: P.b.slice(0, ns) }; }
  function clean(P) { // drop zero-length segments, keep bulges aligned
    const pts = [], b = [], n = P.pts.length, ns = P.closed ? n : n - 1;
    for (let i = 0; i < n; i++) { if (pts.length && dist(pts[pts.length - 1], P.pts[i]) < 1e-6) { if (i < ns) b[b.length - 1] = P.b[i] || 0; continue; } pts.push(P.pts[i]); if (i < ns) b.push(P.b[i] || 0); }
    if (P.closed && pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-6) { pts.pop(); b.splice(b.length - 2, 1); }
    return { ...P, pts, b: b.slice(0, P.closed ? pts.length : pts.length - 1) };
  }
  function reverse(P) { const p = toPoly(P), n = p.pts.length; if (p.closed) { const pts = [p.pts[0], ...p.pts.slice(1).reverse()], b = []; for (let i = 0; i < n; i++) b.push(-(p.b[(n - 1 - i + n) % n] || 0)); return { ...p, pts, b }; } return { ...p, pts: p.pts.slice().reverse(), b: p.b.slice().reverse().map((x) => -x) }; }

  /* ---------- snapping ---------- */
  // snap points; each carries a ref so a dimension placed on it can follow the shape later (refPoint)
  function keyPoints(v) {
    const out = [];
    if (v.type === 'circle') { out.push({ p: [v.cx, v.cy], k: 'cen', ref: { t: 'cc' } }); for (let i = 0; i < 4; i++) out.push({ p: [v.cx + v.r * Math.cos((i * Math.PI) / 2), v.cy + v.r * Math.sin((i * Math.PI) / 2)], k: 'qua', ref: { t: 'cq', i } }); return out; }
    const ss = segsOf(v);
    for (const s of ss) {
      out.push({ p: s.p0, k: 'end', ref: { t: 'pv', i: s.i } }, { p: segPt(s, 0.5), k: 'mid', ref: { t: 'pm', i: s.i } });
      if (s.kind === 'arc') { out.push({ p: s.c, k: 'cen', ref: { t: 'pc', i: s.i } }); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; if (onArc(s, a)) out.push({ p: [s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)], k: 'qua' }); } }
    }
    if (!v.closed && v.type === 'poly' && ss.length) out.push({ p: ss[ss.length - 1].p1, k: 'end', ref: { t: 'pv', i: ss.length } });
    if (v.type === 'rect') out.push({ p: [v.x + v.w / 2, v.y + v.h / 2], k: 'cen', ref: { t: 'rc' } });
    return out;
  }
  function refPoint(v, ref) {
    if (!v || !ref) return null;
    if (ref.t === 'cc') return v.type === 'circle' ? [v.cx, v.cy] : null;
    if (ref.t === 'cq') return v.type === 'circle' ? [v.cx + v.r * Math.cos((ref.i * Math.PI) / 2), v.cy + v.r * Math.sin((ref.i * Math.PI) / 2)] : null;
    if (ref.t === 'rc') return v.type === 'rect' ? [v.x + v.w / 2, v.y + v.h / 2] : null;
    // middle of a rectangle side: 0 bottom, 1 right, 2 top, 3 left (still found after it was turned into an outline)
    if (ref.t === 'rs') {
      if (v.type === 'rect') return [[v.x + v.w / 2, v.y], [v.x + v.w, v.y + v.h / 2], [v.x + v.w / 2, v.y + v.h], [v.x, v.y + v.h / 2]][ref.i] || null;
      const ss = segsOf(v), s = ss.length === 4 ? ss[ref.i] : ss.length === 8 ? ss[ref.i * 2] : null; return s ? segPt(s, 0.5) : null;
    }
    if (v.type === 'circle') return null;
    const P = toPoly(v);
    if (ref.t === 'pv') return P.pts[ref.i] ? P.pts[ref.i].slice() : null;
    const s = segsOf(v)[ref.i]; if (!s) return null;
    if (ref.t === 'pm') return segPt(s, 0.5);
    if (ref.t === 'pc') return s.kind === 'arc' ? s.c.slice() : null;
    return null;
  }
  function onArc(s, ang, tol = 1e-9) { const d = s.sw >= 0 ? normA(ang - s.a0) : normA(s.a0 - ang); return d <= Math.abs(s.sw) + tol || d >= TAU - tol; }
  function arcT(s, p) { const a = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]); let d = s.sw >= 0 ? normA(a - s.a0) : normA(s.a0 - a); if (d > Math.abs(s.sw) + 1e-9 && d > TAU - 1e-6) d = 0; return d / Math.abs(s.sw); }
  function nearest(s, q) {
    if (s.kind === 'line') { const d = sub(s.p1, s.p0), L2 = dot(d, d), t = L2 ? Math.max(0, Math.min(1, dot(sub(q, s.p0), d) / L2)) : 0, p = segPt(s, t); return { p, t, d: dist(p, q) }; }
    const a = Math.atan2(q[1] - s.c[1], q[0] - s.c[0]);
    if (onArc(s, a)) { const p = [s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]; return { p, t: arcT(s, p), d: dist(p, q) }; }
    const d0 = dist(s.p0, q), d1 = dist(s.p1, q); return d0 < d1 ? { p: s.p0, t: 0, d: d0 } : { p: s.p1, t: 1, d: d1 };
  }
  function lineCircle(p0, p1, c, r) {
    const d = sub(p1, p0), f = sub(p0, c), A = dot(d, d), B = 2 * dot(f, d), Cc = dot(f, f) - r * r, D = B * B - 4 * A * Cc;
    if (A < E || D < -1e-9) return [];
    const sq = Math.sqrt(Math.max(0, D)); return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].filter((t, i, a) => i === 0 || Math.abs(t - a[0]) > 1e-9);
  }
  function inter(s1, s2) {
    const out = [], ok = (t) => t >= -1e-9 && t <= 1 + 1e-9;
    if (s1.kind === 'line' && s2.kind === 'line') {
      const d1 = sub(s1.p1, s1.p0), d2 = sub(s2.p1, s2.p0), den = cross(d1, d2); if (Math.abs(den) < E) return out;
      const w = sub(s2.p0, s1.p0), t = cross(w, d2) / den, u = cross(w, d1) / den;
      if (ok(t) && ok(u)) out.push({ p: segPt(s1, t), t1: t, t2: u }); return out;
    }
    if (s1.kind === 'arc' && s2.kind === 'line') return inter(s2, s1).map((o) => ({ p: o.p, t1: o.t2, t2: o.t1 }));
    if (s1.kind === 'line') {
      for (const t of lineCircle(s1.p0, s1.p1, s2.c, s2.r)) { if (!ok(t)) continue; const p = segPt(s1, t), a = Math.atan2(p[1] - s2.c[1], p[0] - s2.c[0]); if (onArc(s2, a, 1e-7)) out.push({ p, t1: t, t2: arcT(s2, p) }); }
      return out;
    }
    const d = dist(s1.c, s2.c); if (d < E || d > s1.r + s2.r + 1e-9 || d < Math.abs(s1.r - s2.r) - 1e-9) return out;
    const a = (s1.r * s1.r - s2.r * s2.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, s1.r * s1.r - a * a)), m = add(s1.c, mul(sub(s2.c, s1.c), a / d)), n = [-(s2.c[1] - s1.c[1]) / d, (s2.c[0] - s1.c[0]) / d];
    for (const p of h < 1e-9 ? [m] : [add(m, mul(n, h)), sub(m, mul(n, h))]) {
      const a1 = Math.atan2(p[1] - s1.c[1], p[0] - s1.c[0]), a2 = Math.atan2(p[1] - s2.c[1], p[0] - s2.c[0]);
      if (onArc(s1, a1, 1e-7) && onArc(s2, a2, 1e-7)) out.push({ p, t1: arcT(s1, p), t2: arcT(s2, p) });
    }
    return out;
  }
  const segBox = (s) => { if (s.kind === 'line') return [Math.min(s.p0[0], s.p1[0]), Math.min(s.p0[1], s.p1[1]), Math.max(s.p0[0], s.p1[0]), Math.max(s.p0[1], s.p1[1])]; return [s.c[0] - s.r, s.c[1] - s.r, s.c[0] + s.r, s.c[1] + s.r]; };
  const boxHit = (a, b, m = 0) => a[0] - m <= b[2] && b[0] - m <= a[2] && a[1] - m <= b[3] && b[1] - m <= a[3];

  // Snap candidates near q (world units), best first. rad = search radius in mm.
  function snapsNear(vecs, q, rad, opt = {}) {
    const c = [], qb = [q[0] - rad, q[1] - rad, q[0] + rad, q[1] + rad], segs = [];
    const pri = { end: 0, cen: 0, int: 0, mid: 1, qua: 1, near: 3 };
    for (const v of vecs) {
      if (opt.skip && opt.skip.has(v.id)) continue;
      for (const k of keyPoints(v)) { const d = dist(k.p, q); if (d <= rad) c.push({ ...k, d, id: v.id }); }
      for (const s of segsOf(v)) if (boxHit(segBox(s), qb)) segs.push({ s, id: v.id });
    }
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      if (segs[i].id === segs[j].id && Math.abs(segs[i].s.i - segs[j].s.i) <= 1) continue;
      for (const x of inter(segs[i].s, segs[j].s)) { const d = dist(x.p, q); if (d <= rad) c.push({ p: x.p, k: 'int', d }); }
    }
    if (!opt.noNear) for (const { s, id } of segs) { const n = nearest(s, q); if (n.d <= rad) c.push({ p: n.p, k: 'near', d: n.d, id }); }
    c.sort((a, b) => pri[a.k] - pri[b.k] || a.d - b.d);
    const out = []; for (const x of c) if (!out.some((o) => dist(o.p, x.p) < 1e-6)) out.push(x);
    return out;
  }

  /* ---------- hit testing ---------- */
  function distTo(v, q) { let best = Infinity; for (const s of segsOf(v)) best = Math.min(best, nearest(s, q).d); return best; }
  function inside(v, q) { if (v.type === 'poly' && !v.closed) return false; const pts = tessPoly(toPoly(v), 0.5); let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

  /* ---------- transforms ---------- */
  // T: {kind:'move',d} | {kind:'rot',c,a} | {kind:'scale',c,k} | {kind:'mirror',a,b}
  function apply(T, p) {
    if (T.kind === 'move') return [p[0] + T.d[0], p[1] + T.d[1]];
    if (T.kind === 'rot') { const s = Math.sin(T.a), co = Math.cos(T.a), x = p[0] - T.c[0], y = p[1] - T.c[1]; return [T.c[0] + x * co - y * s, T.c[1] + x * s + y * co]; }
    if (T.kind === 'scale') return [T.c[0] + (p[0] - T.c[0]) * T.k, T.c[1] + (p[1] - T.c[1]) * T.k];
    const d = unit(sub(T.b, T.a)), w = sub(p, T.a), pr = add(T.a, mul(d, dot(w, d))); return [2 * pr[0] - p[0], 2 * pr[1] - p[1]];
  }
  function transform(v, T) {
    const o = clone(v);
    if (v.type === 'circle') { const c = apply(T, [v.cx, v.cy]); o.cx = c[0]; o.cy = c[1]; if (T.kind === 'scale') o.r = v.r * Math.abs(T.k); return o; }
    if (v.type === 'rect') {
      const quarter = T.kind === 'rot' && Math.abs(Math.round(T.a / (Math.PI / 2)) * (Math.PI / 2) - T.a) < 1e-9;
      const axis = T.kind === 'mirror' && (Math.abs(T.a[0] - T.b[0]) < 1e-9 || Math.abs(T.a[1] - T.b[1]) < 1e-9);
      if (T.kind === 'move' || T.kind === 'scale' || quarter || axis) {
        const a = apply(T, [v.x, v.y]), b = apply(T, [v.x + v.w, v.y + v.h]);
        const rn = (x) => Math.round(x * 1e9) / 1e9; o.x = rn(Math.min(a[0], b[0])); o.y = rn(Math.min(a[1], b[1])); o.w = rn(Math.abs(b[0] - a[0])); o.h = rn(Math.abs(b[1] - a[1])); if (T.kind === 'scale') o.r = (v.r || 0) * Math.abs(T.k); return o;
      }
    }
    const P = toPoly(v); P.pts = P.pts.map((p) => apply(T, p)); if (T.kind === 'mirror' || (T.kind === 'scale' && T.k < 0 && false)) P.b = P.b.map((x) => -x);
    P.id = v.id; P.layer = v.layer; return fromPoly(P);
  }
  function scaleXY(v, c, kx, ky) { // non-uniform: arcs become point lists
    if (Math.abs(kx - ky) < 1e-12) return transform(v, { kind: 'scale', c, k: kx });
    if (v.type === 'rect') return { ...clone(v), x: c[0] + (v.x - c[0]) * kx, y: c[1] + (v.y - c[1]) * ky, w: v.w * kx, h: v.h * ky, r: (v.r || 0) * Math.min(kx, ky) };
    const P = toPoly(v), pts = P.b.some((b) => Math.abs(b) > 1e-12) ? tessPoly(P, 0.01) : P.pts;
    const ptsC = P.closed && P.b.some((b) => Math.abs(b) > 1e-12) ? pts : pts;
    const np = ptsC.map((p) => [c[0] + (p[0] - c[0]) * kx, c[1] + (p[1] - c[1]) * ky]);
    return { id: v.id, layer: v.layer, type: 'poly', pts: np, b: np.map(() => 0).slice(0, P.closed ? np.length : np.length - 1), closed: P.closed };
  }

  /* ---------- corners: fillet / chamfer ---------- */
  // Nearest corner of v to q that sits between two straight edges.
  function cornerAt(v, q, tol) {
    const P = toPoly(v), n = P.pts.length; let best = null;
    for (let i = 0; i < n; i++) {
      if (!P.closed && (i === 0 || i === n - 1)) continue;
      const ip = (i - 1 + n) % n; if (Math.abs(P.b[ip] || 0) > 1e-9 || Math.abs(P.b[i] || 0) > 1e-9) continue;
      const d = dist(P.pts[i], q); if (d <= tol && (!best || d < best.d)) best = { i, d };
    }
    return best ? best.i : -1;
  }
  function corner(v, i, R, chamfer, R2) {
    const P = toPoly(v), n = P.pts.length, ip = (i - 1 + n) % n, inx = (i + 1) % n;
    const V = P.pts[i], u1 = unit(sub(P.pts[ip], V)), u2 = unit(sub(P.pts[inx], V)), L1 = dist(P.pts[ip], V), L2 = dist(P.pts[inx], V);
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
    if (ang < 1e-6 || Math.abs(ang - Math.PI) < 1e-6) return { err: 'This corner is straight.' };
    let t1, t2, bul = 0;
    if (chamfer) { t1 = R; t2 = R2 ?? R; }
    else { t1 = t2 = R / Math.tan(ang / 2); const sweep = Math.PI - ang, turn = Math.sign(cross(sub(V, P.pts[ip]), sub(P.pts[inx], V))); bul = turn * Math.tan(sweep / 4); }
    if (t1 > L1 + 1e-6 || t2 > L2 + 1e-6) return { err: `Too big for this corner (max ${chamfer ? Math.min(L1, L2).toFixed(1) : (Math.min(L1, L2) * Math.tan(ang / 2)).toFixed(1)} mm).` };
    const T1 = add(V, mul(u1, t1)), T2 = add(V, mul(u2, t2));
    P.pts.splice(i, 1, T1, T2); P.b.splice(i, 1, bul, 0);
    if (!P.closed && P.b.length > P.pts.length - 1) P.b.length = P.pts.length - 1;
    const out = clean(P); out.id = v.id; out.layer = v.layer; return { v: fromPoly(out) };
  }
  function roundAll(v, R, chamfer) {
    if (v.type === 'rect' && !chamfer) return { v: { ...clone(v), r: R }, n: 4 };
    let cur = toPoly(v), n = 0;
    for (let i = cur.pts.length - 1; i >= 0; i--) {
      if (!cur.closed && (i === 0 || i === cur.pts.length - 1)) continue;
      const m = cur.pts.length, ip = (i - 1 + m) % m; if (Math.abs(cur.b[ip] || 0) > 1e-9 || Math.abs(cur.b[i] || 0) > 1e-9) continue;
      const r = corner(cur, i, R, chamfer); if (r.v) { cur = toPoly(r.v); n++; }
    }
    return { v: fromPoly({ ...cur, id: v.id, layer: v.layer }), n };
  }

  /* ---------- offset ---------- */
  function offsetVec(v, d, side, C) {
    if (v.type === 'circle') { const r = v.r + (side > 0 ? d : -d); return r > 1e-6 ? [{ type: 'circle', cx: v.cx, cy: v.cy, r }] : []; }
    if (v.type === 'rect') { const s = side > 0 ? d : -d, w = v.w + 2 * s, h = v.h + 2 * s; if (w <= 1e-6 || h <= 1e-6) return []; return [{ type: 'rect', x: v.x - s, y: v.y - s, w, h, r: (v.r || 0) > 0 ? Math.max(0, v.r + s) : 0 }]; }
    const P = toPoly(v);
    if (P.closed) {
      let pts = tessPoly(P, 0.01); if (ENG_area(pts) < 0) pts = pts.reverse();
      const co = new C.ClipperOffset(10, 10); co.AddPath(pts.map((p) => ({ X: Math.round(p[0] * 1000), Y: Math.round(p[1] * 1000) })), C.JoinType.jtMiter, C.EndType.etClosedPolygon);
      const sol = new C.Paths(); co.Execute(sol, (side > 0 ? d : -d) * 1000);
      return sol.map((q) => q.map((p) => [p.X / 1000, p.Y / 1000])).filter((q) => q.length > 2).map((q) => ({ type: 'poly', pts: simplify(q), b: q.map(() => 0), closed: true })).map((o) => ({ ...o, b: o.pts.map(() => 0) }));
    }
    // open: offset each segment to one side and join with mitres; arcs keep their bulge
    const ss = segsOf(P), s = side > 0 ? 1 : -1, segs = [];
    for (const g of ss) {
      if (g.kind === 'line') { const n = mul(unit([-(g.p1[1] - g.p0[1]), g.p1[0] - g.p0[0]]), d * s); segs.push({ kind: 'line', p0: add(g.p0, n), p1: add(g.p1, n) }); }
      else { const dir = g.sw > 0 ? -1 : 1, r = g.r + dir * d * s; if (r <= 1e-6) return []; const k = r / g.r; segs.push({ kind: 'arc', p0: add(g.c, mul(sub(g.p0, g.c), k)), p1: add(g.c, mul(sub(g.p1, g.c), k)), b: g.b }); }
    }
    const pts = [segs[0].p0], b = [];
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i], nx = segs[i + 1];
      if (nx && a.kind === 'line' && nx.kind === 'line') {
        const x = inter({ kind: 'line', p0: add(a.p0, mul(sub(a.p0, a.p1), 1e4)), p1: add(a.p1, mul(sub(a.p1, a.p0), 1e4)) }, { kind: 'line', p0: add(nx.p0, mul(sub(nx.p0, nx.p1), 1e4)), p1: add(nx.p1, mul(sub(nx.p1, nx.p0), 1e4)) });
        b.push(0); pts.push(x.length ? x[0].p : a.p1); nx.p0 = x.length ? x[0].p : nx.p0; continue;
      }
      b.push(a.kind === 'arc' ? a.b : 0); pts.push(a.p1);
      if (nx && dist(a.p1, nx.p0) > 1e-6) { b.push(0); pts.push(nx.p0); }
    }
    return [{ type: 'poly', pts, b, closed: false }];
  }
  function ENG_area(pts) { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
  function simplify(pts) { const out = []; const n = pts.length; for (let i = 0; i < n; i++) { const a = pts[(i - 1 + n) % n], p = pts[i], c = pts[(i + 1) % n]; if (Math.abs(cross(sub(p, a), sub(c, p))) > 1e-6 * Math.max(1, dist(a, p) * dist(p, c))) out.push(p); } return out.length > 2 ? out : pts; }

  /* ---------- join / explode / close ---------- */
  function join(vs, tol = 0.01) {
    const open = vs.filter((v) => v.type === 'poly' && !v.closed).map((v) => toPoly(v)), out = [];
    while (open.length) {
      let ch = open.shift(), grew = true;
      while (grew) {
        grew = false;
        for (let i = 0; i < open.length; i++) {
          let s = open[i]; const a = ch.pts[0], b = ch.pts[ch.pts.length - 1], c = s.pts[0], d = s.pts[s.pts.length - 1];
          if (dist(b, c) < tol) { ch = { ...ch, pts: [...ch.pts, ...s.pts.slice(1)], b: [...ch.b, ...s.b] }; }
          else if (dist(b, d) < tol) { s = reverse(s); ch = { ...ch, pts: [...ch.pts, ...s.pts.slice(1)], b: [...ch.b, ...s.b] }; }
          else if (dist(a, d) < tol) { ch = { ...ch, pts: [...s.pts, ...ch.pts.slice(1)], b: [...s.b, ...ch.b] }; }
          else if (dist(a, c) < tol) { s = reverse(s); ch = { ...ch, pts: [...s.pts, ...ch.pts.slice(1)], b: [...s.b, ...ch.b] }; }
          else continue;
          open.splice(i, 1); grew = true; break;
        }
      }
      if (ch.pts.length > 2 && dist(ch.pts[0], ch.pts[ch.pts.length - 1]) < tol) ch = { ...ch, pts: ch.pts.slice(0, -1), closed: true };
      out.push(fromPoly(ch));
    }
    return out;
  }
  function explode(v) { return segsOf(v).map((s) => ({ type: 'poly', pts: [s.p0.slice(), s.p1.slice()], b: [s.kind === 'arc' ? s.b : 0], closed: false, layer: v.layer })); }

  /* ---------- trim ---------- */
  // Remove the piece of shape v around q, up to the nearest crossings with other shapes (across corners, like CAD trim).
  // Returns the remaining pieces ([] = the shape had no crossings and is removed).
  function trim(vecs, v, q) {
    const ss = segsOf(v), ns = ss.length; if (!ns) return null;
    const closed = v.type !== 'poly' || !!v.closed;
    let uq = 0, bd = Infinity;
    ss.forEach((s, i) => { const n = nearest(s, q); if (n.d < bd) { bd = n.d; uq = i + n.t; } });
    const us = [];
    for (const s of ss) for (const o of vecs) for (const g of segsOf(o)) {
      if (o.id === v.id && (g.i === s.i || (Math.abs(g.i - s.i) === 1) || (closed && Math.abs(g.i - s.i) === ns - 1))) continue;
      for (const x of inter(s, g)) { const u = s.i + Math.min(1, Math.max(0, x.t1)); if (!closed && (u < 1e-6 || u > ns - 1e-6)) continue; us.push(u); }
    }
    const sub2 = (g, t0, t1) => ({ p0: segPt(g, t0), p1: segPt(g, t1), b: g.kind === 'arc' ? Math.tan((g.sw * (t1 - t0)) / 4) : 0 });
    const piece = (uA, uB) => {
      const pts = [], b = []; let u = uA, guard = 0;
      while (u < uB - 1e-9 && guard++ < 10000) { const f = Math.floor(u + 1e-12), k = ((f % ns) + ns) % ns, t0 = Math.max(0, u - f), e = Math.min(f + 1, uB), t1 = e - f, p = sub2(ss[k], t0, t1); if (t1 - t0 > 1e-9) { pts.push(p.p0); b.push(p.b); } u = e; }
      const fe = Math.floor(uB - 1e-12), ke = ((fe % ns) + ns) % ns; pts.push(segPt(ss[ke], uB - fe));
      return pts.length >= 2 ? fromPoly(clean({ type: 'poly', pts, b, closed: false, layer: v.layer })) : null;
    };
    if (!us.length) return [];
    let lo = -Infinity, hi = Infinity;
    for (const u of us) { if (u < uq - 1e-9 && u > lo) lo = u; if (u > uq + 1e-9 && u < hi) hi = u; }
    if (closed) {
      if (lo === -Infinity) lo = Math.max(...us) - ns;
      if (hi === Infinity) hi = Math.min(...us) + ns;
      if (hi - lo >= ns - 1e-9) return [];
      const p = piece(hi, lo + ns); return p ? [p] : [];
    }
    const out = [];
    if (lo > -Infinity) { const p = piece(0, lo); if (p) out.push(p); }
    if (hi < Infinity) { const p = piece(hi, ns); if (p) out.push(p); }
    return out;
  }

  /* ---------- measures ---------- */
  function measure(v) {
    const ss = segsOf(v); let L = 0; for (const s of ss) L += segLen(s);
    const closed = v.type !== 'poly' || v.closed;
    return { length: L, area: closed ? Math.abs(ENG_area(tessPoly(toPoly(v), 0.02))) : 0, closed };
  }

  return { refPoint, toPoly, fromPoly, segsOf, segPt, segLen, tessPoly, arcOf, keyPoints, snapsNear, nearest, inter, distTo, inside, transform, scaleXY, apply, cornerAt, corner, roundAll, offsetVec, join, explode, trim, reverse, measure, clean, dist };
})();
if (typeof module !== 'undefined') module.exports = GEO;
