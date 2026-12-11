/* sketch-ui.js — parametric sketching in CNC Studio's Draw step, the way Fusion 360, SolidWorks and SolidCraft work.
   Every line, arc and circle lives in one sketch (S.sk, solved by sketch.js):
   · shapes share their end points where they meet (coincident), snapping to a middle or an edge adds the constraint
   · near-horizontal / near-vertical lines get a Horizontal / Vertical constraint, typed sizes become dimensions
   · Dimension (D) measures anything against anything — a line, two points, a point and a line, two lines (distance
     or angle), a circle (Ø) or an arc (R); the value box opens straight away and the geometry follows the number
   · blue = can still move, white / black = fully defined; drag a point and everything stays constrained
   · the closed regions become the shapes (vecs 'sk_…') used by Extrude and the toolpaths, with ids that stay
     the same when a size changes, so bodies and toolpaths follow the dimensions.
   Loaded after the main script: uses its globals (S, CAD, V, C, T_, tx, ty, snap, done, …). */
(function () {
  'use strict';
  const { TOOLHINT, TOOLNAME, S, CAD, V, C, T_, tx, ty, ix, iy, snap, hist, done, toast, setTool, refreshCad, renderSide, draw, label, rubber, strokeVec, hudTake, hudSync, evalNum, store, addCmd, TABS, RI, CMD, renderChrome, vecById, side, selVecs, num, esc, cv, updateSnap, hitTest } = window.__cncCtx;
  const SKU = (window.SKU = { sel: new Set(), dirty: true, info: null, labels: [], glyphs: [], hover: null, hoverFace: null, showCons: store.get('cnc.skCons', true) });
  const TAU = Math.PI * 2;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1], crs = (a, b) => a[0] * b[1] - a[1] * b[0], len = (a) => Math.hypot(a[0], a[1]), D = (a, b) => len(sub(a, b));
  const unit = (d) => { const l = len(d); return l > 1e-12 ? [d[0] / l, d[1] / l] : [1, 0]; }, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], perp = (u) => [-u[1], u[0]];
  const P = (id) => SK.P(S.sk, id);
  const Eid = (id) => S.sk.ents.find((e) => e.id === id);
  const Cid = (id) => S.sk.cons.find((c) => c.id === id);
  const isDim = (c) => SK.DIMS.has(c.t);
  const inDraw = () => S.step === 'vec' && V.mode === '2d';
  const foot = (p, a, b) => { const u = unit(sub(b, a)); return add(a, mul(u, dot(sub(p, a), u))); };
  const nearSeg = (a, b, p) => { const d = sub(b, a), L2 = dot(d, d), t = L2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / L2)) : 0; return add(a, mul(d, t)); };
  const lineX = (a1, b1, a2, b2) => { const d1 = sub(b1, a1), d2 = sub(b2, a2), den = crs(d1, d2); if (Math.abs(den) < 1e-12 * len(d1) * len(d2)) return null; return add(a1, mul(d1, crs(sub(a2, a1), d2) / den)); };
  const fmt = (v) => { const r = Math.round(v * 100) / 100; return String(Object.is(r, -0) ? 0 : r); };
  const newName = () => 'd' + (S.sk.dn = (S.sk.dn || 0) + 1);
  const STRONGK = new Set(['end', 'cen', 'mid', 'int', 'qua']);
  const KN = { coin: 'Coincident', hv: 'Horizontal / Vertical', h: 'Horizontal', v: 'Vertical', par: 'Parallel', perp: 'Perpendicular', tan: 'Tangent', eq: 'Equal', col: 'Collinear', conc: 'Concentric', mid: 'Midpoint', sym: 'Symmetric', fix: 'Fix', on: 'On curve' };
  const ensure = () => { if (!S.sk || !S.sk.pts) S.sk = SK.empty(); return S.sk; };

  /* ---------- what is still free (blue) ---------- */
  function info() {
    ensure();
    if (!SKU.dirty && SKU.info) return SKU.info;
    let a; try { a = SK.analyse(S.sk); } catch (e) { console.error(e); a = { free: new Set(), dof: 0 }; }
    const free = a.free, fp = (pid) => free.has('x:' + pid) || free.has('y:' + pid);
    SKU.info = { dof: a.dof, fp, fe: (e) => SK.entPts(e).some(fp) || (e.t === 'circle' && free.has('r:' + e.id)) };
    SKU.dirty = false; return SKU.info;
  }
  SKU.status = () => { const n = S.sk && S.sk.ents.length; if (!n) return ''; const d = info().dof; return d ? `Sketch: ${d} degree${d > 1 ? 's' : ''} of freedom left (blue can still move)` : 'Sketch: fully defined'; };

  /* ---------- sketch → shapes for toolpaths and bodies ---------- */
  function sync() {
    let PR; try { PR = SK.profiles(S.sk); } catch (e) { console.error(e); return; }
    const E = SK.index(S.sk), old = S.vecs.filter((v) => v.sk), nv = [];
    for (const l of PR.loops) {
      const v = l.circle ? { type: 'circle', cx: l.circle.cx, cy: l.circle.cy, r: l.circle.r } : { type: 'poly', pts: l.pts.map((p) => p.slice()), b: l.b.slice(), closed: true };
      Object.assign(v, { id: 'sk_' + SK.hash(l.key), sk: true, layer: 'Sketch', skEnts: l.ents }); nv.push(v);
    }
    for (const eid of PR.open) {
      const e = E.get(eid); if (!e) continue;
      const bl = e.t === 'arc' ? Math.tan(SK.arcSweep(P(e.c), P(e.a), P(e.b)) / 4) : 0;
      nv.push({ type: 'poly', pts: [P(e.a), P(e.b)], b: [bl], closed: false, id: 'sko_' + eid, sk: true, layer: 'Sketch', skEnts: [eid] });
    }
    const ids = new Set(nv.map((v) => v.id)), remap = new Map();
    for (const o of old) if (!ids.has(o.id) && o.skEnts) {
      const oe = new Set(o.skEnts); let best = null, bs = 0;
      for (const v of nv) { const n = v.skEnts.filter((x) => oe.has(x)).length; if (!n) continue; const sc = n / new Set([...o.skEnts, ...v.skEnts]).size; if (sc > bs) { bs = sc; best = v; } }
      if (best && bs >= 0.34) remap.set(o.id, best.id);
    }
    remapIds(remap, ids);
    S.vecs = S.vecs.filter((v) => !v.sk).concat(nv);
  }
  function remapIds(remap, keep) {
    const fix = (arr) => [...new Set(arr.map((id) => remap.get(id) || id))];
    for (const tp of S.tps) tp.vecIds = fix(tp.vecIds);
    if (S.editing && S.editing.vecIds) S.editing.vecIds = fix(S.editing.vecIds);
    for (const b of S.bodies || []) b.vecIds = fix(b.vecIds);
    S.sel = new Set(fix([...S.sel]).filter((id) => !/^sko?_/.test(id) || !keep || keep.has(id)));
  }
  SKU.sync = sync;
  function commit(msg) { sync(); SKU.dirty = true; done(msg || undefined); }
  // dimensions written as d1*2 etc. follow the others
  function evalSk(s) {
    s = String(s).trim().replace(/^=\s*/, '').replace(/^[øØ⌀]\s*/, '').replace(/^[rR]\s*(?=[\d.(])/, '').replace(/\s*(mm|°)$/i, ''); if (!s) return null; let bad = false;
    const x = s.replace(/\b(d\d+)\b/gi, (_, n) => { const c = S.sk.cons.find((k) => k.name && k.name.toLowerCase() === n.toLowerCase()); if (!c) { bad = true; return '0'; } return '(' + c.v + ')'; });
    return bad ? null : evalNum(x);
  }
  SKU.eval = evalSk;
  function reval() { for (let k = 0; k < 3; k++) for (const c of S.sk.cons) if (c.expr && !c.driven) { const v = evalSk(c.expr); if (v !== null) c.v = v; } }
  /* run fn on the sketch as one undo step, solve, and put everything back if it can't be solved */
  function edit(fn, msg, o = {}) {
    ensure(); const before = JSON.stringify(S.sk); if (!o.noSnap) snap();
    let r; try { r = fn(S.sk); } catch (e) { console.error(e); r = false; }
    const back = (m) => { S.sk = JSON.parse(before); if (!o.noSnap) hist.pop(); SKU.dirty = true; if (m) toast(m); draw(); return false; };
    if (r === false) return back(o.why);
    SK.clean(S.sk); reval();
    const res = SK.solve(S.sk, o.solve || {});
    if (!res.ok) return back(o.fail || 'That conflicts with the dimensions and constraints already there — nothing changed');
    commit(typeof msg === 'function' ? msg(r) : msg);
    return r === undefined ? true : r;
  }
  SKU.edit = edit;
  // add a constraint only when it says something new (no redundant ones)
  function tryAdd(sk, c) { if (SK.adds(sk, c)) { SK.addCon(sk, c); return true; } return false; }
  function addDim(sk, c) { c.name = newName(); if (c.v == null) c.v = SK.measure(sk, c); if (!SK.adds(sk, c)) { c.driven = true; c.v = SK.measure(sk, c); } SK.addCon(sk, c); return c; }

  /* ---------- curves ---------- */
  function nearestOn(c, q) {
    if (c.k === 'line') { const d = sub(c.p1, c.p0), L2 = dot(d, d), t = L2 ? Math.max(0, Math.min(1, dot(sub(q, c.p0), d) / L2)) : 0, p = SK.curveAt(c, t); return { p, t, d: D(p, q) }; }
    let a = Math.atan2(q[1] - c.c[1], q[0] - c.c[0]) - c.a0; while (a < 0) a += TAU; while (a >= TAU) a -= TAU;
    let t = a / c.sw;
    if (!c.full && t > 1) t = D(SK.curveAt(c, 0), q) < D(SK.curveAt(c, 1), q) ? 0 : 1;
    const p = SK.curveAt(c, t); return { p, t, d: D(p, q) };
  }
  function pathEnt(g, e) {
    g.beginPath();
    if (e.t === 'line') { const a = P(e.a), b = P(e.b); g.moveTo(tx(a[0]), ty(a[1])); g.lineTo(tx(b[0]), ty(b[1])); }
    else if (e.t === 'circle') { const c = P(e.c); g.arc(tx(c[0]), ty(c[1]), Math.max(0.5, e.r * V.s), 0, TAU); }
    else if (e.t === 'arc') { const c = P(e.c), a = P(e.a), b = P(e.b), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), sw = SK.arcSweep(c, a, b); g.arc(tx(c[0]), ty(c[1]), Math.max(0.5, D(a, c) * V.s), -a0, -(a0 + sw), true); }
  }
  const entMid = (e) => (e.t === 'line' ? mid(P(e.a), P(e.b)) : e.t === 'arc' ? SK.arcMid(S.sk, e) : e.t === 'circle' ? add(P(e.c), [0, e.r]) : P(e.p));

  /* ---------- snapping onto the sketch ---------- */
  SKU.snaps = function (q, tol) {
    const sk = ensure(), out = [], cen = new Set(sk.ents.filter((e) => e.t === 'arc' || e.t === 'circle').map((e) => e.c)), skip = SKU.snapSkip;
    for (const [id, p] of Object.entries(sk.pts)) { if (skip && skip.has(id)) continue; const d = D([p.x, p.y], q); if (d <= tol) out.push({ p: [p.x, p.y], k: cen.has(id) ? 'cen' : 'end', d, pid: id, sk: true }); }
    for (const e of sk.ents) if (e.t === 'line') { const m = mid(P(e.a), P(e.b)), d = D(m, q); if (d <= tol) out.push({ p: m, k: 'mid', d, mid: e.id, sk: true }); }
    const near = [];
    for (const c of SK.curves(sk, true)) {
      if (c.bb[0] > q[0] + tol || c.bb[2] < q[0] - tol || c.bb[1] > q[1] + tol || c.bb[3] < q[1] - tol) continue;
      const n = nearestOn(c, q); if (n.d <= tol) { near.push(c); out.push({ p: n.p, k: 'near', d: n.d, on: [c.e.id], sk: true }); }
    }
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) for (const m of SK.meet(near[i], near[j])) { const d = D(m.p, q); if (d <= tol) out.push({ p: m.p, k: 'int', d, on: [near[i].e.id, near[j].e.id], sk: true }); }
    return out;
  };
  SKU.mergeSnaps = function (a, b) {
    const pri = { end: 0, cen: 0, int: 1, mid: 1, qua: 2, near: 3 };
    const all = a.concat(b).sort((x, y) => (pri[x.k] ?? 4) - (pri[y.k] ?? 4) || (x.d || 0) - (y.d || 0)), out = [];
    for (const x of all) if (!out.some((o) => D(o.p, x.p) < 1e-6)) out.push(x);
    return out;
  };
  const candAt = (p) => { const c = CAD.cands[CAD.ci]; return c && D(c.p, p) < 1e-7 ? c : null; };
  // the point for a click: an existing sketch point, or a new one tied to what it snapped to
  function resolve(sk, p, cand) {
    if (cand && cand.sk) {
      if (cand.pid && sk.pts[cand.pid]) return cand.pid;
      const id = SK.addPt(sk, p[0], p[1]);
      if (cand.mid && Eid(cand.mid)) SK.addCon(sk, { t: 'mid', p: id, e: cand.mid });
      for (const e of cand.on || []) if (Eid(e)) SK.addCon(sk, { t: 'on', p: id, e });
      return id;
    }
    return SK.addPt(sk, p[0], p[1]);
  }

  /* ---------- picking ---------- */
  function pick(X, Y, o = {}) {
    if (!o.geomOnly) {
      for (const L of SKU.labels) if (X >= L.x0 - 2 && X <= L.x1 + 2 && Y >= L.y0 - 2 && Y <= L.y1 + 2) return { k: 'con', id: L.id };
      if (SKU.showCons) for (const G of SKU.glyphs) if (Math.abs(X - G.x) <= 8 && Math.abs(Y - G.y) <= 8) return { k: 'con', id: G.id };
    }
    let best = null;
    if (!o.entOnly) for (const [id, p] of Object.entries(S.sk.pts)) { const d = Math.hypot(tx(p.x) - X, ty(p.y) - Y); if (d <= 7 && (!best || d < best.d)) best = { k: 'pt', id, d }; }
    if (best) return best;
    const q = [ix(X), iy(Y)];
    for (const c of SK.curves(S.sk, true)) { const n = nearestOn(c, q), d = n.d * V.s; if (d <= 6 && (!best || d < best.d)) best = { k: 'ent', id: c.e.id, d, t: n.t, p: n.p }; }
    return best;
  }
  SKU.pick = pick;
  const keyOf = (h) => (h.k === 'pt' ? 'P:' + h.id : h.id);
  const selEnts = () => S.sk.ents.filter((e) => SKU.sel.has(e.id));
  const selPts = () => [...SKU.sel].filter((k) => k.startsWith('P:')).map((k) => k.slice(2)).filter((id) => S.sk.pts[id]);
  SKU.has = () => [...SKU.sel].some((k) => (k.startsWith('P:') ? S.sk.pts[k.slice(2)] : Eid(k) || Cid(k)));
  // closed region under a point: the smallest loop around it, with the separate loops inside it as holes
  function faceAt(q) {
    const loops = S.vecs.filter((v) => v.sk && ENG.vecPts(v).closed); if (!loops.length) return null;
    const vp = (v) => ENG.vecPts(v).pts, area = (v) => Math.abs(ENG.area(vp(v)));
    const ins = (v, p) => { if (v.type === 'circle') return D([v.cx, v.cy], p) < v.r; const pts = vp(v); let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    const sample = (v) => { if (v.type === 'circle') return [v.cx, v.cy]; const pts = vp(v), a = pts[0], b = pts[1] || pts[0], u = unit(sub(b, a)), A = ENG.area(pts); return add(mid(a, b), mul(perp(u), (A >= 0 ? 1 : -1) * Math.max(1e-3, 0.5 / V.s))); };
    let best = null; for (const v of loops) if (ins(v, q) && (!best || area(v) < area(best))) best = v;
    if (!best) return null;
    const A = area(best), kids = loops.filter((v) => v !== best && area(v) < A && ins(best, sample(v)));
    const top = kids.filter((k) => !kids.some((j) => j !== k && area(j) > area(k) && ins(j, sample(k))));
    return [best.id, ...top.map((v) => v.id)];
  }
  SKU.faceAt = faceAt;
  // after drawing a closed shape, its profile is selected (ready for Extrude or a toolpath), as the old shapes were
  function pickLoopOf(eids) {
    const set = new Set(eids); let best = null;
    for (const v of S.vecs) if (v.sk && ENG.vecPts(v).closed && v.skEnts.length && v.skEnts.every((x) => set.has(x))) { const a = Math.abs(ENG.area(ENG.vecPts(v).pts)); if (!best || a > best.a) best = { v, a }; }
    if (!best) return false;
    const v = best.v, pts = ENG.vecPts(v).pts, A = ENG.area(pts);
    let q = v.type === 'circle' ? [v.cx, v.cy] : null;
    if (!q) for (let i = 0; i < pts.length && !q; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if (D(a, b) < 1e-6) continue; const c = add(mid(a, b), mul(perp(unit(sub(b, a))), (A >= 0 ? 1 : -1) * 1e-3)); const f = faceAt(c); if (f && f[0] === v.id) q = c; }
    const f = q ? faceAt(q) : null; S.sel = new Set(f && f[0] === v.id ? f : [v.id]); SKU.sel = new Set(); return true;
  }
  SKU.pickLoopOf = pickLoopOf;
  SKU.autoProfile = function () { // Extrude with nothing picked: the biggest closed profile
    let best = null; for (const v of S.vecs) if (v.sk && ENG.vecPts(v).closed) { const a = Math.abs(ENG.area(ENG.vecPts(v).pts)); if (!best || a > best.a) best = { v, a }; }
    return best ? pickLoopOf(best.v.skEnts) : false;
  };
  // the closed loop (or open curve) a sketch curve belongs to
  function vecOfEnt(eid) {
    let best = null; for (const v of S.vecs) if (v.sk && v.skEnts && v.skEnts.includes(eid)) { const a = ENG.vecPts(v).closed ? Math.abs(ENG.area(ENG.vecPts(v).pts)) : Infinity; if (!best || a < best.a) best = { v, a }; }
    return best ? best.v.id : null;
  }
  SKU.vecOfEnt = vecOfEnt;

  /* ---------- drawing ---------- */
  function glyph(g, t, X, Y, col, bg) {
    g.save(); g.translate(X, Y);
    g.fillStyle = bg || C.panel; g.globalAlpha = 0.92; g.fillRect(-7.5, -7.5, 15, 15); g.globalAlpha = 1;
    g.strokeStyle = col; g.lineWidth = 1; g.strokeRect(-7.5, -7.5, 15, 15);
    g.lineWidth = 1.4; g.lineCap = 'round'; g.beginPath();
    const L = (a, b, c, d) => { g.moveTo(a, b); g.lineTo(c, d); };
    switch (t) {
      case 'h': L(-4.5, 0, 4.5, 0); break;
      case 'v': L(0, -4.5, 0, 4.5); break;
      case 'par': L(-4.5, 3.5, -0.5, -4); L(0.5, 4, 4.5, -3.5); break;
      case 'perp': L(-4.5, 4, 4.5, 4); L(0, 4, 0, -4.5); break;
      case 'col': L(-5, 2.5, -1.5, 1); L(1.5, -1, 5, -2.5); break;
      case 'eq': L(-4.5, -2, 4.5, -2); L(-4.5, 2, 4.5, 2); break;
      case 'tan': g.moveTo(3, 2); g.arc(0, 2, 3, 0, TAU); L(-5, -1.5, 5, -1.5); break;
      case 'mid': g.moveTo(-4.5, 3.5); g.lineTo(4.5, 3.5); g.lineTo(0, -4.5); g.closePath(); break;
      case 'on': g.moveTo(3.5, 0); g.arc(0, 0, 3.5, 0, TAU); break;
      case 'sym': L(-2, -4.5, -4.5, -4.5); L(-4.5, -4.5, -4.5, 4.5); L(-4.5, 4.5, -2, 4.5); L(2, -4.5, 4.5, -4.5); L(4.5, -4.5, 4.5, 4.5); L(4.5, 4.5, 2, 4.5); break;
      case 'fix': g.rect(-4, -0.5, 8, 5); g.moveTo(-2.5, -0.5); g.lineTo(-2.5, -2.5); g.arc(0, -2.5, 2.5, Math.PI, 0); g.lineTo(2.5, -0.5); break;
    }
    g.stroke(); if (t === 'on') { g.fillStyle = col; g.beginPath(); g.arc(0, 0, 1.3, 0, TAU); g.fill(); }
    g.restore();
  }
  SKU.glyph = glyph;
  function glyphSpots() {
    const out = [], perE = new Map(), perP = new Map();
    const atE = (id, eid) => {
      const e = Eid(eid); if (!e) return; const k = perE.get(eid) || 0; perE.set(eid, k + 1);
      const m = entMid(e); let u = [1, 0];
      if (e.t === 'line') u = unit(sub(P(e.b), P(e.a))); else if (e.t === 'arc') u = perp(unit(sub(m, P(e.c))));
      let n = perp(u); if (e.t !== 'line') n = e.t === 'circle' ? [0, 1] : unit(sub(m, P(e.c)));
      const su = [u[0], -u[1]], sn = [n[0], -n[1]], X = tx(m[0]) + sn[0] * 14 + su[0] * (k * 17 + 10), Y = ty(m[1]) + sn[1] * 14 + su[1] * (k * 17 + 10);
      out.push({ id, x: X, y: Y });
    };
    const atP = (id, pid) => { const p = P(pid); if (!p) return; const k = perP.get(pid) || 0; perP.set(pid, k + 1); out.push({ id, x: tx(p[0]) + 12 + k * 17, y: ty(p[1]) - 13 }); };
    for (const c of S.sk.cons) {
      if (isDim(c)) continue;
      if (c.t === 'h' || c.t === 'v') { if (c.e) atE(c.id, c.e); else { atP(c.id, c.p1); atP(c.id, c.p2); } }
      else if (c.t === 'tan') { const a = Eid(c.e1), b = Eid(c.e2), sh = a && b && [a.a, a.b].find((p) => p && [b.a, b.b].includes(p)); if (sh) atP(c.id, sh); else { atE(c.id, c.e1); atE(c.id, c.e2); } }
      else if (['par', 'perp', 'col', 'eq'].includes(c.t)) { atE(c.id, c.e1); atE(c.id, c.e2); }
      else if (c.t === 'mid' || c.t === 'on' || c.t === 'fix') atP(c.id, c.p);
      else if (c.t === 'sym') { atP(c.id, c.p1); atP(c.id, c.p2); atE(c.id, c.e); }
    }
    return out;
  }
  SKU.draw = function (g) {
    SKU.labels = []; SKU.glyphs = [];
    if (!inDraw()) return;
    const sk = ensure(), I = info(), sel = SKU.sel, hov = SKU.hover;
    const fill = (vs, col, a) => { if (!vs.length) return; g.beginPath(); for (const v of vs) { const { pts } = ENG.vecPts(v); pts.forEach((p, i) => (i ? g.lineTo(tx(p[0]), ty(p[1])) : g.moveTo(tx(p[0]), ty(p[1])))); g.closePath(); } g.fillStyle = col; g.globalAlpha = a; g.fill('evenodd'); g.globalAlpha = 1; };
    fill(S.vecs.filter((v) => v.sk && S.sel.has(v.id) && ENG.vecPts(v).closed), C.sel, 0.16);
    if (SKU.hoverFace) fill(SKU.hoverFace.map(vecById).filter(Boolean), C.accent, 0.08);
    for (const e of sk.ents) {
      const on = sel.has(e.id), hv = hov && hov.k === 'ent' && hov.id === e.id;
      g.save(); pathEnt(g, e);
      if (e.cons) g.setLineDash([7, 4]);
      g.strokeStyle = on ? C.sel : e.cons ? C.measure : I.fe(e) ? C.accent : C.fg;
      g.lineWidth = on ? 2.4 : e.cons ? 1 : 1.6; g.stroke();
      if (hv) { g.setLineDash([]); g.strokeStyle = C.accent; g.globalAlpha = 0.35; g.lineWidth = 7; g.stroke(); }
      g.restore();
    }
    const used = new Set(); for (const e of sk.ents) SK.entPts(e).forEach((p) => used.add(p)); for (const c of sk.cons) for (const k of ['p', 'p1', 'p2']) if (c[k]) used.add(c[k]);
    for (const id of used) {
      if (id === 'O') continue; const p = P(id); if (!p) continue;
      const on = sel.has('P:' + id), hv = hov && hov.k === 'pt' && hov.id === id, X = tx(p[0]), Y = ty(p[1]);
      g.fillStyle = on ? C.sel : I.fp(id) ? C.accent : C.fg; g.beginPath(); g.arc(X, Y, on || hv ? 4 : 2.6, 0, TAU); g.fill();
      if (hv) { g.strokeStyle = C.accent; g.lineWidth = 1.5; g.beginPath(); g.arc(X, Y, 7, 0, TAU); g.stroke(); }
    }
    { const X = tx(0), Y = ty(0), on = sel.has('P:O'), hv = hov && hov.k === 'pt' && hov.id === 'O'; g.fillStyle = on ? C.sel : C.hot; g.beginPath(); g.arc(X, Y, 4, 0, TAU); g.fill(); if (hv || on) { g.strokeStyle = on ? C.sel : C.accent; g.lineWidth = 1.5; g.beginPath(); g.arc(X, Y, 8, 0, TAU); g.stroke(); } }
    if (SKU.showCons) {
      SKU.glyphs = glyphSpots();
      const hl = hov && hov.k === 'con' ? hov.id : null;
      SKU.glyphs = SKU.glyphs.filter((G) => { const c = Cid(G.id); return c.t !== 'on' || sel.has(G.id) || sel.has('P:' + c.p) || sel.has(c.e) || (hov && hov.k === 'pt' && hov.id === c.p); });
      for (const G of SKU.glyphs) { const c = Cid(G.id), on = sel.has(G.id); glyph(g, c.t, G.x, G.y, on ? C.sel : G.id === hl ? C.accent : C.muted); }
      // what a hovered / selected constraint ties together
      for (const id of [hl, ...[...sel].filter((k) => !k.startsWith('P:'))]) { const c = id && Cid(id); if (c && !isDim(c)) for (const k of ['e', 'e1', 'e2']) { const e = c[k] && Eid(c[k]); if (e) { g.save(); pathEnt(g, e); g.strokeStyle = C.accent; g.globalAlpha = 0.3; g.lineWidth = 6; g.stroke(); g.restore(); } } }
    }
    if (CAD.showDims) for (const c of sk.cons) if (isDim(c)) drawDimC(g, c);
  };

  /* ---------- dimensions on the drawing ---------- */
  function dimAnchor(c) {
    try {
      switch (c.t) {
        case 'dist': return mid(P(c.p1), P(c.p2));
        case 'dpl': { const p = P(c.p), e = Eid(c.e); return mid(p, foot(p, P(e.a), P(e.b))); }
        case 'dll': { const e1 = Eid(c.e1), e2 = Eid(c.e2), m = mid(P(e2.a), P(e2.b)); return mid(m, foot(m, P(e1.a), P(e1.b))); }
        case 'ang': { const e1 = Eid(c.e1), e2 = Eid(c.e2); return lineX(P(e1.a), P(e1.b), P(e2.a), P(e2.b)) || mid(P(e1.b), P(e2.a)); }
        case 'angx': return P(Eid(c.e).a);
        case 'rad': case 'dia': return P(Eid(c.e).c);
      }
    } catch (er) { /* a dimension whose geometry is gone */ }
    return null;
  }
  SKU.dimAnchor = dimAnchor;
  function dimGeom(c) {
    const A0 = dimAnchor(c); if (!A0) return null;
    const L = add(A0, c.lp || [0, 0]), G = { L, lines: [], ext: [], arrows: [], arcs: [] };
    const dimLine = (A, B) => {
      G.lines.push([A, B]); const u = unit(sub(B, A)), l = D(A, B), t = dot(sub(L, A), u);
      if (t < 0) G.lines.push([A, add(A, mul(u, t))]); else if (t > l) G.lines.push([B, add(A, mul(u, t))]);
      if (l > 1e-9) G.arrows.push([A, mul(u, -1)], [B, u]);
    };
    if (c.t === 'dist') {
      const p1 = P(c.p1), p2 = P(c.p2), u = c.dir === 'h' ? [1, 0] : c.dir === 'v' ? [0, 1] : unit(sub(p2, p1)), n = perp(u);
      const A = add(p1, mul(n, dot(sub(L, p1), n))), B = add(p2, mul(n, dot(sub(L, p2), n)));
      G.ext.push([p1, A], [p2, B]); dimLine(A, B);
    } else if (c.t === 'dpl' || c.t === 'dll') {
      const e = Eid(c.t === 'dpl' ? c.e : c.e1), a = P(e.a), b = P(e.b), t = unit(sub(b, a));
      const A = add(a, mul(t, dot(sub(L, a), t)));
      let q, B;
      if (c.t === 'dpl') { q = P(c.p); B = add(q, mul(t, dot(sub(L, q), t))); G.ext.push([q, B]); }
      else { const e2 = Eid(c.e2), a2 = P(e2.a), b2 = P(e2.b); B = foot(L, a2, b2); G.ext.push([nearSeg(a2, b2, B), B]); }
      G.ext.push([nearSeg(a, b, A), A]); dimLine(A, B);
    } else if (c.t === 'ang' || c.t === 'angx') {
      let u1, u2, s1 = null, s2;
      if (c.t === 'ang') { const e1 = Eid(c.e1), e2 = Eid(c.e2); u1 = mul(unit(sub(P(e1.b), P(e1.a))), c.f1 || 1); u2 = mul(unit(sub(P(e2.b), P(e2.a))), c.f2 || 1); s1 = [P(e1.a), P(e1.b)]; s2 = [P(e2.a), P(e2.b)]; }
      else { const e = Eid(c.e); u1 = [1, 0]; u2 = unit(sub(P(e.b), P(e.a))); s2 = [P(e.a), P(e.b)]; }
      const R = Math.max(D(L, A0), 10 / V.s), a1 = Math.atan2(u1[1], u1[0]); let sw = Math.atan2(u2[1], u2[0]) - a1; while (sw > Math.PI) sw -= TAU; while (sw < -Math.PI) sw += TAU;
      G.arcs.push({ c: A0, r: R, a0: a1, sw });
      const E1 = add(A0, mul(u1, R)), E2 = add(A0, mul(u2, R));
      if (s1) G.ext.push([nearSeg(s1[0], s1[1], E1), E1]); else G.ext.push([A0, E1]);
      G.ext.push([nearSeg(s2[0], s2[1], E2), E2]);
      const tng = (a) => [-Math.sin(a), Math.cos(a)];
      if (Math.abs(sw) > 1e-6) G.arrows.push([E1, mul(tng(a1), -Math.sign(sw))], [E2, mul(tng(a1 + sw), Math.sign(sw))]);
      const am = add(A0, mul([Math.cos(a1 + sw / 2), Math.sin(a1 + sw / 2)], R)); if (D(L, am) > 1e-9 && D(L, A0) > R * 1.02) G.lines.push([am, L]);
    } else {
      const e = Eid(c.e), Cc = A0, r = SK.radius(S.sk, e); const w = D(L, Cc) > 1e-9 ? unit(sub(L, Cc)) : [Math.SQRT1_2, Math.SQRT1_2];
      const tip = add(Cc, mul(w, r));
      if (c.t === 'dia') { const t2 = sub(Cc, mul(w, r)); G.lines.push([t2, tip]); G.arrows.push([t2, mul(w, -1)], [tip, w]); } else { G.lines.push([Cc, tip]); G.arrows.push([tip, w]); }
      if (D(L, Cc) > r) G.lines.push([tip, L]);
    }
    return G;
  }
  const dimText = (c, v = c.v) => { let s = c.t === 'dia' ? 'Ø' + fmt(v) : c.t === 'rad' ? 'R' + fmt(v) : c.t === 'ang' ? fmt(Math.abs(v)) + '°' : c.t === 'angx' ? fmt(v) + '°' : fmt(Math.abs(v)); if (c.expr && !c.driven) s = 'ƒ ' + s; return c.driven ? '(' + s + ')' : s; };
  SKU.dimText = dimText;
  function drawDimC(g, c, o = {}) {
    const G = dimGeom(c); if (!G) return;
    const on = SKU.sel.has(c.id), hv = SKU.hover && SKU.hover.k === 'con' && SKU.hover.id === c.id;
    const col = o.col || (on ? C.sel : hv ? C.accent : c.driven ? C.muted : C.fg), lc = o.col || (on ? C.sel : hv ? C.accent : C.muted);
    const Sx = (p) => [tx(p[0]), ty(p[1])];
    g.save(); g.lineWidth = 1; g.strokeStyle = lc; g.fillStyle = lc;
    g.globalAlpha = 0.75; g.beginPath();
    for (const [a, b] of G.ext) { const A = Sx(a), B = Sx(b), d = sub(B, A), l = len(d); if (l < 1) continue; const u = mul(d, 1 / l), s = add(A, mul(u, Math.min(3, l / 2))), e = add(B, mul(u, 4)); g.moveTo(s[0], s[1]); g.lineTo(e[0], e[1]); }
    g.stroke(); g.globalAlpha = 1; g.beginPath();
    for (const [a, b] of G.lines) { const A = Sx(a), B = Sx(b); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); }
    for (const A of G.arcs) { const X = Sx(A.c); g.moveTo(X[0] + A.r * V.s * Math.cos(A.a0), X[1] - A.r * V.s * Math.sin(A.a0)); g.arc(X[0], X[1], A.r * V.s, -A.a0, -(A.a0 + A.sw), A.sw > 0); }
    g.stroke();
    for (const [p, d] of G.arrows) { const T = Sx(p), u = unit([d[0], -d[1]]), b = sub(T, mul(u, 8)), n = perp(u); g.beginPath(); g.moveTo(T[0], T[1]); g.lineTo(b[0] + n[0] * 3, b[1] + n[1] * 3); g.lineTo(b[0] - n[0] * 3, b[1] - n[1] * 3); g.closePath(); g.fill(); }
    const txt = o.text || dimText(c); g.font = '600 12px ' + C.mono; const w = g.measureText(txt).width, X = tx(G.L[0]), Y = ty(G.L[1]);
    g.fillStyle = C.panel; g.globalAlpha = 0.94; g.fillRect(X - w / 2 - 4, Y - 9, w + 8, 18); g.globalAlpha = 1;
    if (on || hv) { g.strokeStyle = col; g.strokeRect(X - w / 2 - 4 + 0.5, Y - 9 + 0.5, w + 7, 17); }
    g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, X, Y + 0.5);
    g.restore();
    if (!o.preview) SKU.labels.push({ id: c.id, x0: X - w / 2 - 4, y0: Y - 9, x1: X + w / 2 + 4, y1: Y + 9 });
  }

  /* ---------- changing a dimension ---------- */
  // which geometry stays put when a size changes: the first thing picked (as in SolidWorks)
  // which geometry stays put when a size changes: what is already fixed, else the left / lower end, else the first thing picked
  function keepFor(c) {
    const w = {}, keep = (pids) => pids.forEach((p) => p && (w[p] = 1e3));
    const ep = (id) => { const e = Eid(id); return e ? SK.entPts(e) : []; };
    if (c.t === 'dist') {
      const I = info(), a = P(c.p1), b = P(c.p2), fa = I.fp(c.p1), fb = I.fp(c.p2);
      if (fa !== fb) keep([fa ? c.p2 : c.p1]);
      else { const u = c.dir === 'v' ? 1 : c.dir === 'h' ? 0 : Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1; keep([a[u] <= b[u] ? c.p1 : c.p2]); }
    } else if (c.t === 'dpl') keep(ep(c.e)); else if (c.t === 'dll' || c.t === 'ang') keep(ep(c.e1)); else if (c.t === 'angx') keep([Eid(c.e) && Eid(c.e).a]); else keep([Eid(c.e) && Eid(c.e).c]);
    return w;
  }
  SKU.setDim = function (id, v, expr) {
    const c0 = Cid(id); if (!c0) return false;
    if (!(c0.t === 'ang' || c0.t === 'angx') && !(v > 1e-9)) { toast('The size must be above 0'); return false; }
    if (c0.t === 'ang' && !(v > 0 && v < 180)) { toast('The angle must be between 0 and 180°'); return false; }
    const before = JSON.stringify(S.sk), pref = keepFor(c0), v0 = c0.v; snap();
    // the stiffest change that works: first keep every radius and line direction, then only radii, then anything
    const mine = new Set(['e', 'e1', 'e2'].map((k) => c0[k]).filter(Boolean)), tiers = [{ r: true, dir: true, except: mine }, { r: true, except: mine }, null];
    const sweeps = (sk) => sk.ents.filter((e) => e.t === 'arc').map((e) => SK.arcSweep(SK.P(sk, e.c), SK.P(sk, e.a), SK.P(sk, e.b)));
    const sw0 = sweeps(JSON.parse(before));
    let ok = false;
    for (const keep of tiers) {
      for (const n of keep ? [1, 6] : [1, 6, 30]) {
        S.sk = JSON.parse(before); const c = Cid(id); if (expr) c.expr = expr; else delete c.expr;
        ok = true; for (let i = 1; i <= n && ok; i++) { c.v = v0 + ((v - v0) * i) / n; if (i === n) reval(); ok = SK.solve(S.sk, { prefer: pref, keep }).ok; }
        // an arc that turned inside out is not what anyone wants
        if (ok) { const sw = sweeps(S.sk); if (sw.some((a, i) => Math.abs(a - sw0[i]) > Math.PI * 0.9)) ok = false; }
        if (ok) break;
      }
      if (ok) break;
    }
    if (!ok) { S.sk = JSON.parse(before); hist.pop(); SKU.dirty = true; toast(`Can't make ${c0.name || 'it'} ${fmt(v)} — the other dimensions and constraints don't allow that shape`); draw(); return false; }
    commit(`${c0.name || 'Dimension'} = ${fmt(v)}${expr ? ' (' + expr + ')' : ''}`); return true;
  };
  SKU.setDriven = function (id, drv) {
    const c = Cid(id); if (!c) return;
    if (!drv && !SK.adds({ ...S.sk, cons: S.sk.cons.filter((k) => k.id !== id) }, { ...c, driven: false })) { toast('Over-defined: this size is already set by other dimensions or constraints — it stays a reference (in brackets)'); return; }
    edit((sk) => { const k = sk.cons.find((x) => x.id === id); k.driven = drv; if (drv) delete k.expr; }, drv ? 'Now a reference dimension — it only shows the size' : 'Now a driving dimension');
  };
  // value box right on the dimension, as in Fusion
  const ed = document.createElement('input');
  ed.id = 'skEdit'; ed.setAttribute('aria-label', 'Dimension value'); ed.autocomplete = 'off'; ed.spellcheck = false;
  ed.style.cssText = 'position:fixed;z-index:60;width:120px;font:600 13px var(--mono,monospace);padding:4px 7px;border:1.5px solid var(--accent);border-radius:5px;background:var(--panel);color:var(--fg);box-shadow:0 4px 14px rgba(0,0,0,.25);display:none';
  document.body.appendChild(ed);
  SKU.openEdit = function (id) {
    const c = Cid(id); if (!c) return;
    if (c.driven) { toast('A reference dimension (in brackets) only shows the size — make it driving in the panel to type a value'); return; }
    draw(); const L = SKU.labels.find((l) => l.id === id), r = cv.getBoundingClientRect();
    const X = L ? (L.x0 + L.x1) / 2 : cv.clientWidth / 2, Y = L ? (L.y0 + L.y1) / 2 : cv.clientHeight / 2;
    ed.style.left = Math.round(r.left + X - 60) + 'px'; ed.style.top = Math.round(r.top + Y - 14) + 'px';
    ed.value = c.expr || fmt(Math.abs(c.v)); ed.dataset.id = id; ed.style.display = 'block'; ed.focus(); ed.select();
    SKU.sel = new Set([id]); draw();
  };
  const closeEd = () => { ed.style.display = 'none'; ed.dataset.id = ''; };
  ed.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { closeEd(); draw(); return; }
    if (e.key === 'Tab') { e.preventDefault(); }
    if (e.key !== 'Enter' && e.key !== 'Tab') return;
    e.preventDefault(); const id = ed.dataset.id, s = ed.value.trim(), v = evalSk(s);
    if (v === null) { toast('Could not read that — type a number like 450, or 900/2, or d1+20'); return; }
    closeEd(); SKU.setDim(id, v, /\bd\d+\b/i.test(s) ? s.replace(/^=\s*/, '') : null);
  });
  ed.addEventListener('blur', () => setTimeout(closeEd, 0));

  /* ---------- drawing tools ---------- */
  const accent = (g, f) => { g.save(); g.strokeStyle = C.accent; g.lineWidth = 1.6; f(); g.restore(); };
  const segPrev = (g, a, b) => accent(g, () => { g.beginPath(); g.moveTo(tx(a[0]), ty(a[1])); g.lineTo(tx(b[0]), ty(b[1])); g.stroke(); });
  const infGlyph = (g, t) => { if (t && CAD.mouse) glyph(g, t, CAD.mouse[0] + 16, CAD.mouse[1] - 18, C.accent); };
  function hvInfer(T) { // H / V inference while drawing, as in Fusion
    T.inf = null; const b = T.base(); if (!b) return;
    const d = sub(CAD.pt, b);
    if (CAD.kind === 'ortho') { T.inf = Math.abs(d[1]) < 1e-9 ? 'h' : 'v'; return; }
    if (STRONGK.has(CAD.kind) || CAD.kind === 'near') { if (Math.abs(d[1]) < 1e-7 && Math.abs(d[0]) > 1e-6) T.inf = 'h'; else if (Math.abs(d[0]) < 1e-7 && Math.abs(d[1]) > 1e-6) T.inf = 'v'; return; }
    const lk = (CAD.hud && CAD.hud.lock) || {}; if (lk.A != null) return;
    const tol = 9 / V.s;
    if (Math.abs(d[1]) < tol && Math.abs(d[0]) > tol) { const L = lk.L != null ? lk.L : Math.abs(d[0]); CAD.pt = [b[0] + Math.sign(d[0]) * L, b[1]]; T.inf = 'h'; }
    else if (Math.abs(d[0]) < tol && Math.abs(d[1]) > tol) { const L = lk.L != null ? lk.L : Math.abs(d[1]); CAD.pt = [b[0], b[1] + Math.sign(d[1]) * L]; T.inf = 'v'; }
  }
  const gap = () => 26 / V.s;
  function tanArc(p1, t, q) { // tangent arc from p1 (direction t) to q
    const n = perp(t), w = sub(q, p1), den = 2 * dot(n, w); if (Math.abs(den) < 1e-9) return null;
    const s = dot(w, w) / den, c = add(p1, mul(n, s)), r = sub(q, c);
    return s > 0 ? { c, ccw: true, end: unit(perp(r)) } : { c, ccw: false, end: unit(mul(perp(r), -1)) };
  }
  T_.line = () => ({ name: 'line', last: null, pend: null, start: null, prevE: null, tan: null, arc: false, inf: null, n: 0,
    base() { return this.last ? P(this.last) : this.pend ? this.pend.p : null; },
    prompt() { return !this.base() ? 'Line — click the start point (snaps to points, middles and edges)' : this.arc ? 'Line · tangent arc — click the end · A = straight again · Enter / Esc = finish' : 'Line — click the next point, or type the length (Tab for the angle) · near-level lines become Horizontal / Vertical · A = tangent arc · click the start point to close · Enter = finish'; },
    adjust() { if (!this.arc) hvInfer(this); else this.inf = null; },
    point(p) {
      const cand = candAt(p);
      if (!this.base()) { this.pend = { p: p.slice(), cand }; return; }
      const lk = hudTake(), inf = this.inf, arc = this.arc && this.tan;
      const a = this.last ? { pid: this.last } : this.pend;
      if (D(a.pid ? P(a.pid) : a.p, p) < 1e-9) return;
      let geo = null; if (arc) { geo = tanArc(a.pid ? P(a.pid) : a.p, this.tan, p); if (!geo) { toast('That point is straight ahead — press A for a straight line'); return; } }
      const r = edit((sk) => {
        const pa = a.pid && sk.pts[a.pid] ? a.pid : resolve(sk, a.p, a.cand), pb = resolve(sk, p, cand);
        if (pa === pb) return false;
        let e;
        if (geo) { const pc = SK.addPt(sk, geo.c[0], geo.c[1]); e = geo.ccw ? SK.arc(sk, pc, pa, pb) : SK.arc(sk, pc, pb, pa); if (this.prevE && Eid(this.prevE)) SK.addCon(sk, { t: 'tan', e1: this.prevE, e2: e.id }); }
        else {
          e = SK.line(sk, pa, pb);
          if (inf) tryAdd(sk, { t: inf, e: e.id });
          // a straight line leaving an arc along its tangent stays tangent (as in Fusion)
          const pe = this.prevE && Eid(this.prevE);
          if (pe && pe.t === 'arc' && this.tan && pa === this.last && Math.abs(crs(this.tan, unit(sub(P(pb), P(pa))))) < 0.05 && dot(this.tan, unit(sub(P(pb), P(pa)))) > 0) tryAdd(sk, { t: 'tan', e1: pe.id, e2: e.id });
          if (lk && CAD.opts.autoDim) {
            const A = P(pa), B = P(pb), n = perp(unit(sub(B, A)));
            if (lk.L != null) addDim(sk, { t: 'dist', p1: pa, p2: pb, dir: 'a', v: lk.L, lp: mul(n, gap()) });
            if (lk.A != null) { const m = Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI; addDim(sk, { t: 'angx', e: e.id, s: 1, v: m, lp: [gap() * 1.6, gap() * 0.4] }); }
          }
        }
        // closing smoothly onto the first piece: tangent there too
        const fe = this.firstE && Eid(this.firstE);
        if (fe && pb === this.start && this.tan0 && (fe.t === 'arc' || e.t === 'arc')) { const endT = geo ? geo.end : unit(sub(P(pb), P(pa))); if (Math.abs(crs(endT, this.tan0)) < 0.05 && dot(endT, this.tan0) > 0) tryAdd(sk, { t: 'tan', e1: e.id, e2: fe.id }); }
        return { pa, pb, e: e.id };
      }, null);
      if (!r) return;
      this.n++; this.prevE = r.e; this.start = this.start || r.pa; this.pend = null; (this.ents = this.ents || []).push(r.e);
      if (!this.firstE) { this.firstE = r.e; const rr = geo && perp(unit(sub(P(r.pa), geo.c))); this.tan0 = geo ? (geo.ccw ? rr : mul(rr, -1)) : unit(sub(P(r.pb), P(r.pa))); }
      this.tan = geo ? geo.end : unit(sub(P(r.pb), P(r.pa)));
      if (r.pb === this.start) { const es = this.ents; this.reset(); if (pickLoopOf(es)) { renderSide(); draw(); } toast('Closed — the profile is selected (Extrude, or a toolpath)'); return; }
      this.last = r.pb;
    },
    reset() { this.last = this.pend = this.start = this.prevE = this.tan = this.firstE = this.tan0 = null; this.arc = false; this.n = 0; this.ents = []; },
    key(k) { if (k === 'a') { if (!this.last) { toast('Draw a line first, then A continues with a tangent arc'); return true; } this.arc = !this.arc; return true; } if (k === 'c' && this.start && this.last && this.n >= 2) { const s = this.start; this.close(s); return true; } return false; },
    close(s) { const a = this.last, es = this.ents || []; this.reset(); const r = edit((sk) => { if (a === s) return false; return SK.line(sk, a, s).id; }, 'Closed — the profile is selected'); if (r) { pickLoopOf([...es, r]); renderSide(); draw(); } },
    enter() { if (this.base()) this.reset(); else setTool('select'); },
    esc() { if (this.base()) this.reset(); else setTool('select'); },
    preview(g, cur) {
      const b = this.base(); if (!b) return;
      if (this.arc && this.tan) { const geo = tanArc(b, this.tan, cur); if (geo) accent(g, () => { const r = D(b, geo.c), a0 = Math.atan2(b[1] - geo.c[1], b[0] - geo.c[0]), a1 = Math.atan2(cur[1] - geo.c[1], cur[0] - geo.c[0]); g.beginPath(); g.arc(tx(geo.c[0]), ty(geo.c[1]), r * V.s, -a0, -a1, geo.ccw); g.stroke(); }); label(g, cur, 'tangent arc'); }
      else segPrev(g, b, cur);
      infGlyph(g, this.inf);
    }
  });
  T_.rect = (arg) => ({ name: arg === 'c' ? 'crect' : 'rect', center: arg === 'c', a: null, ca: null,
    base() { return this.a; },
    prompt() { return this.center ? (!this.a ? 'Centre rectangle — click the centre (e.g. the origin)' : 'Centre rectangle — type the width, Tab, the height, Enter (or click a corner)') : (!this.a ? 'Rectangle — click the first corner (e.g. the origin)' : 'Rectangle — type the width, Tab, the height, Enter (or click the opposite corner, or type 600,400)'); },
    typed(s) {
      if (!this.a || !/^[-+\d.*/() d]+[,;][-+\d.*/() d]+$/i.test(s.trim())) return false; const [w, h] = s.split(/[,;]/).map(evalSk); if (w === null || h === null) return false;
      hudSync(); CAD.hud.lock = { W: Math.abs(w), H: Math.abs(h) }; updateSnap(); this.point(CAD.pt.slice()); return true;
    },
    corners(p) { const a = this.a; if (this.center) { const d = [Math.abs(p[0] - a[0]), Math.abs(p[1] - a[1])]; return [[a[0] - d[0], a[1] - d[1]], [a[0] + d[0], a[1] - d[1]], [a[0] + d[0], a[1] + d[1]], [a[0] - d[0], a[1] + d[1]]]; } return [a, [p[0], a[1]], p, [a[0], p[1]]]; },
    point(p) {
      if (!this.a) { this.a = p.slice(); this.ca = candAt(p); return; }
      const lk = hudTake(), q = this.corners(p), w = Math.abs(q[1][0] - q[0][0]), h = Math.abs(q[2][1] - q[1][1]);
      if (w < 1e-6 || h < 1e-6) { toast('Width and height must be above 0'); return; }
      const ca = this.ca, cb = this.center ? null : candAt(p), center = this.center, a = this.a;
      this.a = null; this.ca = null;
      const made = edit((sk) => {
        const n0 = sk.ents.length; let pc = null; if (center) pc = resolve(sk, a, ca);
        const id = [center ? SK.addPt(sk, q[0][0], q[0][1]) : resolve(sk, q[0], ca), SK.addPt(sk, q[1][0], q[1][1]), center ? SK.addPt(sk, q[2][0], q[2][1]) : resolve(sk, q[2], cb), SK.addPt(sk, q[3][0], q[3][1])];
        if (new Set(id).size < 4) return false;
        const L = [0, 1, 2, 3].map((i) => SK.line(sk, id[i], id[(i + 1) % 4]));
        const exist = !center && (ca || cb);
        L.forEach((e, i) => (exist ? tryAdd(sk, { t: i % 2 ? 'v' : 'h', e: e.id }) : SK.addCon(sk, { t: i % 2 ? 'v' : 'h', e: e.id })));
        if (center) { const dg = SK.line(sk, id[0], id[2], true); SK.addCon(sk, { t: 'mid', p: pc, e: dg.id }); }
        if (lk && CAD.opts.autoDim) {
          const bot = q[0][1] <= q[2][1], right = q[1][0] >= q[0][0];
          if (lk.W != null) addDim(sk, { t: 'dist', p1: id[0], p2: id[1], dir: 'h', s: Math.sign(q[1][0] - q[0][0]) || 1, v: w, lp: [0, (bot ? -1 : 1) * gap()] });
          if (lk.H != null) addDim(sk, { t: 'dist', p1: id[1], p2: id[2], dir: 'v', s: Math.sign(q[2][1] - q[1][1]) || 1, v: h, lp: [(right ? 1 : -1) * gap(), 0] });
        }
        // rounded corners after the dimensions, so the dimensioned corners stay as virtual sharps
        const rr = Math.min(CAD.opts.rectR || 0, w / 2 - 1e-3, h / 2 - 1e-3);
        if (rr > 0) { let first = null; for (const c of id) { const f = filletCore(sk, c, rr, false, first); if (f.err) return false; first = first || f.arc; } }
        return sk.ents.slice(n0).filter((e) => !e.cons).map((e) => e.id);
      }, `Rectangle ${fmt(w)} × ${fmt(h)}`);
      if (made && pickLoopOf(made)) { renderSide(); draw(); }
    },
    enter() { setTool('select'); }, esc() { if (this.a) this.a = null; else setTool('select'); },
    preview(g, cur) { if (!this.a) return; const q = this.corners(cur); accent(g, () => { const rr = Math.min(CAD.opts.rectR || 0, Math.abs(q[1][0] - q[0][0]) / 2, Math.abs(q[2][1] - q[1][1]) / 2); if (rr > 0) strokeVec(g, { type: 'rect', x: Math.min(q[0][0], q[2][0]), y: Math.min(q[0][1], q[2][1]), w: Math.abs(q[1][0] - q[0][0]), h: Math.abs(q[2][1] - q[1][1]), r: rr }); else { g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(tx(p[0]), ty(p[1])) : g.moveTo(tx(p[0]), ty(p[1])))); g.closePath(); g.stroke(); } if (this.center) { g.setLineDash([5, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(tx(q[0][0]), ty(q[0][1])); g.lineTo(tx(q[2][0]), ty(q[2][1])); g.stroke(); } }); }
  });
  T_.crect = () => T_.rect('c');
  T_.circle = () => ({ name: 'circle', c: null, cc: null,
    base() { return this.c; }, wantsValue() { return !!this.c; },
    prompt() { return !this.c ? 'Circle — click the centre (snaps to points; a centre on another circle makes them concentric)' : `Circle — type the ${CAD.opts.circDia ? 'diameter' : 'radius'} and press Enter, or click a point on it`; },
    typedPrefix(k) { return !!this.c && /^[dø]$/i.test(k); },
    value(v, raw) { if (!(v > 0)) return; const t = String(raw || '').trim(), dia = /^[dDøØ]/.test(t) ? true : /^[rR]/.test(t) ? false : CAD.opts.circDia; this.make(dia ? v / 2 : v, true, dia, null); },
    point(p) { if (!this.c) { this.c = p.slice(); this.cc = candAt(p); return; } const lk = hudTake(); const r = lk && lk.D != null ? (CAD.opts.circDia ? lk.D / 2 : lk.D) : D(p, this.c); this.make(r, !!(lk && lk.D != null), CAD.opts.circDia, lk ? null : candAt(p)); },
    make(r, dim, dia, rc) {
      if (!(r > 1e-6)) return; const c = this.c, cc = this.cc; this.c = this.cc = null;
      const made = edit((sk) => {
        const pc = resolve(sk, c, cc), e = SK.circle(sk, pc, r);
        if (rc && rc.pid && rc.pid !== pc) SK.addCon(sk, { t: 'on', p: rc.pid, e: e.id });
        if (dim && CAD.opts.autoDim) addDim(sk, { t: dia ? 'dia' : 'rad', e: e.id, v: dia ? 2 * r : r, lp: mul([Math.SQRT1_2, Math.SQRT1_2], r + gap()) });
        return e.id;
      }, `Circle Ø${fmt(2 * r)}`);
      if (made) { const v = S.vecs.find((x) => x.sk && x.skEnts.length === 1 && x.skEnts[0] === made); if (v) { S.sel = new Set([v.id]); SKU.sel = new Set(); renderSide(); draw(); } }
    },
    enter() { setTool('select'); }, esc() { if (this.c) this.c = null; else setTool('select'); },
    preview(g, cur) { if (!this.c) return; const r = D(cur, this.c); accent(g, () => { g.beginPath(); g.arc(tx(this.c[0]), ty(this.c[1]), r * V.s, 0, TAU); g.stroke(); }); rubber(g, this.c, cur); }
  });
  T_.arc = () => ({ name: 'arc', c: null, s: null, cc: null, cs: null,
    base() { return this.s || this.c; }, wantsValue() { return !!this.s; },
    prompt() { return !this.c ? 'Centre arc — click the centre' : !this.s ? 'Centre arc — click the start point (sets the radius)' : 'Centre arc — click the end point (counter-clockwise), or type the angle in degrees'; },
    value(v) { const a0 = Math.atan2(this.s[1] - this.c[1], this.s[0] - this.c[0]) + (v * Math.PI) / 180, r = D(this.s, this.c); this.make([this.c[0] + r * Math.cos(a0), this.c[1] + r * Math.sin(a0)], null); },
    point(p) { if (!this.c) { this.c = p.slice(); this.cc = candAt(p); return; } if (!this.s) { if (D(p, this.c) < 1e-6) return; this.s = p.slice(); this.cs = candAt(p); return; } this.make(p, candAt(p)); },
    make(p, ce) {
      const c = this.c, s = this.s, r = D(s, c), a = Math.atan2(p[1] - c[1], p[0] - c[0]), q = ce && ce.pid ? p : [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
      if (D(q, s) < 1e-6) return; const cc = this.cc, cs = this.cs; this.c = this.s = this.cc = this.cs = null;
      edit((sk) => { const pc = resolve(sk, c, cc), pa = resolve(sk, s, cs), pb = resolve(sk, q, ce && ce.pid ? ce : null); if (new Set([pc, pa, pb]).size < 3) return false; SK.arc(sk, pc, pa, pb); }, 'Arc');
    },
    enter() { setTool('select'); }, esc() { if (this.s) this.s = null; else if (this.c) this.c = null; else setTool('select'); },
    preview(g, cur) {
      if (!this.c) return; rubber(g, this.c, cur); if (!this.s) { label(g, cur, `R ${fmt(D(cur, this.c))}`); return; }
      const r = D(this.s, this.c), a0 = Math.atan2(this.s[1] - this.c[1], this.s[0] - this.c[0]); let sw = Math.atan2(cur[1] - this.c[1], cur[0] - this.c[0]) - a0; while (sw <= 1e-9) sw += TAU;
      accent(g, () => { g.beginPath(); g.arc(tx(this.c[0]), ty(this.c[1]), r * V.s, -a0, -(a0 + sw), true); g.stroke(); }); label(g, cur, `${fmt((sw * 180) / Math.PI)}°`);
    }
  });
  function circ3(a, b, c) { const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-12) return null; const A = dot(a, a), B = dot(b, b), Cc = dot(c, c); return [(A * (b[1] - c[1]) + B * (c[1] - a[1]) + Cc * (a[1] - b[1])) / d, (A * (c[0] - b[0]) + B * (a[0] - c[0]) + Cc * (b[0] - a[0])) / d]; }
  T_.arc3 = () => ({ name: 'arc3', a: null, b: null, ca: null, cb: null,
    base() { return this.b ? null : this.a; },
    prompt() { return !this.a ? '3-point arc — click the start' : !this.b ? '3-point arc — click the end' : '3-point arc — click a point the arc goes through'; },
    point(p) {
      if (!this.a) { this.a = p.slice(); this.ca = candAt(p); return; }
      if (!this.b) { if (D(p, this.a) < 1e-6) return; this.b = p.slice(); this.cb = candAt(p); return; }
      const c = circ3(this.a, this.b, p); if (!c) { toast('The three points are in a line'); return; }
      const A = this.a, B = this.b, ca = this.ca, cb = this.cb, ccw = crs(sub(B, A), sub(p, A)) < 0; this.a = this.b = this.ca = this.cb = null;
      edit((sk) => { const pa = resolve(sk, A, ca), pb = resolve(sk, B, cb); if (pa === pb) return false; const pc = SK.addPt(sk, c[0], c[1]); if (ccw) SK.arc(sk, pc, pa, pb); else SK.arc(sk, pc, pb, pa); }, 'Arc');
    },
    enter() { setTool('select'); }, esc() { if (this.b) this.b = null; else if (this.a) this.a = null; else setTool('select'); },
    preview(g, cur) {
      if (!this.a) return; if (!this.b) { segPrev(g, this.a, cur); return; }
      const c = circ3(this.a, this.b, cur); if (!c) { segPrev(g, this.a, this.b); return; }
      const ccw = crs(sub(this.b, this.a), sub(cur, this.a)) < 0, s = ccw ? this.a : this.b, e = ccw ? this.b : this.a, a0 = Math.atan2(s[1] - c[1], s[0] - c[0]), sw = SK.arcSweep(c, s, e);
      accent(g, () => { g.beginPath(); g.arc(tx(c[0]), ty(c[1]), D(s, c) * V.s, -a0, -(a0 + sw), true); g.stroke(); });
    }
  });

  /* ---------- smart dimension (D) ---------- */
  function zoneDir(p1, p2, q) {
    const dx = Math.abs(p2[0] - p1[0]), dy = Math.abs(p2[1] - p1[1]);
    if (dx < 1e-6) return 'v'; if (dy < 1e-6) return 'h';
    const x0 = Math.min(p1[0], p2[0]), x1 = Math.max(p1[0], p2[0]), y0 = Math.min(p1[1], p2[1]), y1 = Math.max(p1[1], p2[1]);
    const inX = q[0] > x0 && q[0] < x1, inY = q[1] > y0 && q[1] < y1;
    if (inX && !inY) return 'h'; if (inY && !inX) return 'v'; return 'a';
  }
  // the dimension two picked items make (Fusion / SolidWorks rules)
  function dimOf(items, q, force) {
    const it = items.map((h) => ({ ...h, e: h.k === 'ent' ? Eid(h.id) : null }));
    const ptOf = (h) => (h.k === 'pt' ? h.id : h.e && h.e.t !== 'line' ? h.e.c : null);
    const distPts = (a, b) => { if (a === b) return null; const p1 = P(a), p2 = P(b), dir = force !== undefined ? force : zoneDir(p1, p2, q); const c = { t: 'dist', p1: a, p2: b, dir: dir || 'a' }; if (c.dir === 'h') c.s = Math.sign(p2[0] - p1[0]) || 1; if (c.dir === 'v') c.s = Math.sign(p2[1] - p1[1]) || 1; return c; };
    if (it.length === 1) {
      const h = it[0]; if (!h.e) return null;
      if (h.e.t === 'circle') return { t: 'dia', e: h.e.id };
      if (h.e.t === 'arc') return { t: 'rad', e: h.e.id };
      if (h.e.t === 'line') return distPts(h.e.a, h.e.b);
      return null;
    }
    const [A, B] = it, la = A.e && A.e.t === 'line', lb = B.e && B.e.t === 'line';
    if (la && lb) {
      const u1 = unit(sub(P(A.e.b), P(A.e.a))), u2 = unit(sub(P(B.e.b), P(B.e.a)));
      if (Math.abs(crs(u1, u2)) < 1e-6) { const c = { t: 'dll', e1: A.e.id, e2: B.e.id }; const m = mid(P(B.e.a), P(B.e.b)); c.s = Math.sign(crs(sub(m, P(A.e.a)), u1)) || 1; return c; }
      const X = lineX(P(A.e.a), P(A.e.b), P(B.e.a), P(B.e.b)), w = sub(q, X);
      const f1 = Math.sign(dot(w, u1)) || 1, f2 = Math.sign(dot(w, u2)) || 1, s = Math.sign(crs(mul(u1, f1), mul(u2, f2))) || 1;
      return { t: 'ang', e1: A.e.id, e2: B.e.id, f1, f2, s };
    }
    if (la || lb) {
      const L = la ? A : B, O = la ? B : A, p = ptOf(O); if (!p) return null;
      const e = L.e; if (SK.entPts(e).includes(p)) return distPts(e.a, e.b);
      return { t: 'dpl', p, e: e.id, s: Math.sign(crs(sub(P(p), P(e.a)), unit(sub(P(e.b), P(e.a))))) || 1 };
    }
    const pa = ptOf(A), pb = ptOf(B); if (!pa || !pb) return null;
    return distPts(pa, pb);
  }
  SKU.dimOf = dimOf;
  T_.dim = () => ({ name: 'dim', items: [], force: undefined, noSnap: true,
    prompt() { return !this.items.length ? 'Dimension — click a line, circle, arc or point · a second line / point / circle sizes the distance or angle between them' : this.items.length === 1 && this.cand() === null ? 'Dimension — click a second line, point or circle' : 'Dimension — move to place it and click · or click another line / point / circle to measure between them' + (this.cand() && this.cand().t === 'dist' ? ' · H / V / A = horizontal / vertical / aligned' : ''); },
    hov() { const h = pick(CAD.mouse ? CAD.mouse[0] : tx(CAD.raw[0]), CAD.mouse ? CAD.mouse[1] : ty(CAD.raw[1]), { geomOnly: true }); if (h) return h; const vid = hitTest(CAD.raw[0], CAD.raw[1], true); return vid && !vecById(vid).sk ? { k: 'vec', id: vid } : null; },
    cand(q = CAD.raw) { return this.items.length ? dimOf(this.items, q, this.force) : null; },
    key(k) { const f = { h: 'h', v: 'v', a: 'a' }[k]; if (f === undefined || !this.cand() || this.cand().t !== 'dist') return false; this.force = this.force === f ? undefined : f; return true; },
    point() {
      const h = this.hov(), q = CAD.raw.slice();
      if (h && h.k === 'vec') { const vs = [vecById(h.id)]; if (SKU.convert(vs)) toast('Turned into sketch geometry — now dimension it'); return; }
      const fresh = h && !this.items.some((x) => x.k === h.k && x.id === h.id);
      if (fresh && this.items.length < 2 && (this.items.length === 0 || dimOf([...this.items, h], q) !== null)) { this.items.push(h); this.force = undefined; return; }
      const c = this.cand(q); if (!c) return;
      const A = (() => { const tmp = { ...c, id: 'tmp' }; S.sk.cons.push(tmp); const a = dimAnchor(tmp); S.sk.cons.pop(); return a; })();
      c.lp = A ? sub(q, A) : [0, 0];
      this.items = []; this.force = undefined;
      const r = edit((sk) => addDim(sk, c), (k) => (k.driven ? `${k.name}: already set by other constraints — added as a reference (in brackets)` : null));
      if (r && !r.driven) requestAnimationFrame(() => SKU.openEdit(r.id));
    },
    enter() { setTool('select'); }, esc() { if (this.items.length) { this.items = []; this.force = undefined; } else setTool('select'); },
    preview(g, cur) {
      const h = this.hov(), q = CAD.raw;
      const hl = (x) => { if (x.k === 'ent') { const e = Eid(x.id); if (e) { g.save(); pathEnt(g, e); g.strokeStyle = C.accent; g.lineWidth = 3; g.stroke(); g.restore(); } } else if (x.k === 'pt') { const p = P(x.id); g.save(); g.strokeStyle = C.accent; g.lineWidth = 2; g.beginPath(); g.arc(tx(p[0]), ty(p[1]), 6, 0, TAU); g.stroke(); g.restore(); } else if (x.k === 'vec') { g.save(); g.strokeStyle = C.accent; g.lineWidth = 3; g.globalAlpha = 0.6; strokeVec(g, vecById(x.id)); g.restore(); } };
      this.items.forEach(hl); if (h) hl(h);
      if (h && h.k === 'vec') { label(g, cur, 'click: turn this shape into sketch geometry to dimension it'); return; }
      if (!this.items.length) { if (h && h.k === 'ent') { const c = dimOf([h], q); if (c) label(g, cur, `${dimText({ ...c, v: SK.measure(S.sk, c) })} — click`); } return; }
      if (this.items.length === 1 && this.items[0].k === 'pt') { rubber(g, P(this.items[0].id), cur); }
      const c = this.cand(q); if (!c) return;
      const tmp = { ...c, id: '__tmp' }; S.sk.cons.push(tmp);
      try { const A = dimAnchor(tmp); tmp.lp = A ? sub(q, A) : [0, 0]; tmp.v = SK.measure(S.sk, tmp); drawDimC(g, tmp, { col: C.accent, preview: true }); } finally { S.sk.cons.pop(); }
    }
  });

  /* ---------- constraints ---------- */
  const NEED = { coin: 'two points, or a point and a line / circle', hv: 'a line (or two points)', par: 'two lines', perp: 'two lines', tan: 'a line and an arc / circle, or two arcs / circles', eq: 'two lines, or two circles / arcs', col: 'two lines', conc: 'two circles / arcs', mid: 'a point and a line', sym: 'two points and the line between them', fix: 'points or curves to lock' };
  // build the constraint(s) for picked items, or null when they don't fit (yet)
  function consFor(kind, items) {
    const it = items.map((h) => ({ ...h, e: h.k === 'ent' ? Eid(h.id) : null })), pts = it.filter((h) => h.k === 'pt'), es = it.filter((h) => h.e), lines = es.filter((h) => h.e.t === 'line'), rounds = es.filter((h) => h.e.t !== 'line');
    const hvOf = (a, b) => (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'h' : 'v');
    switch (kind) {
      case 'hv': if (lines.length && lines.length === it.length) return lines.map((h) => ({ t: hvOf(P(h.e.a), P(h.e.b)), e: h.e.id })); if (pts.length === 2 && it.length === 2) return [{ t: hvOf(P(pts[0].id), P(pts[1].id)), p1: pts[0].id, p2: pts[1].id }]; return null;
      case 'par': case 'perp': case 'col': if (lines.length >= 2 && lines.length === it.length) return lines.slice(1).map((h) => ({ t: kind, e1: lines[0].e.id, e2: h.e.id })); return null;
      case 'eq': if (es.length >= 2 && es.length === it.length && (lines.length === es.length || rounds.length === es.length)) return es.slice(1).map((h) => ({ t: 'eq', e1: es[0].e.id, e2: h.e.id })); return null;
      case 'tan': if (es.length === 2 && it.length === 2 && rounds.length >= 1) return [{ t: 'tan', e1: es[0].e.id, e2: es[1].e.id }]; return null;
      case 'mid': if (pts.length === 1 && lines.length === 1 && it.length === 2) return [{ t: 'mid', p: pts[0].id, e: lines[0].e.id }]; return null;
      case 'coin': if (pts.length === 2 && it.length === 2) return [{ t: 'merge', a: pts[0].id, b: pts[1].id }]; if (pts.length === 1 && es.length === 1 && it.length === 2) return [{ t: 'on', p: pts[0].id, e: es[0].e.id }]; return null;
      case 'conc': if (rounds.length === 2 && it.length === 2) return [{ t: 'merge', a: rounds[0].e.c, b: rounds[1].e.c }]; return null;
      case 'sym': if (pts.length === 2 && lines.length === 1 && it.length === 3) return [{ t: 'sym', p1: pts[0].id, p2: pts[1].id, e: lines[0].e.id }]; return null;
      case 'fix': { const ps = new Set(pts.map((h) => h.id)); es.forEach((h) => SK.entPts(h.e).forEach((p) => ps.add(p))); ps.delete('O'); return ps.size ? [...ps].map((p) => ({ t: 'fix', p })) : null; }
    }
    return null;
  }
  function applyCons(kind, items) {
    const cs = consFor(kind, items); if (!cs) return false;
    const I = info();
    return edit((sk) => {
      let n = 0;
      for (const c of cs) {
        if (c.t === 'merge') { // coincident / concentric: the points become one (the first picked moves to the second)
          if (c.a === c.b) continue;
          if (sk.ents.some((e) => SK.entPts(e).includes(c.a) && SK.entPts(e).includes(c.b))) { toast('Those two points belong to the same line or arc'); return false; }
          let keep = c.b, drop = c.a;
          if (drop === 'O' || (!I.fp(drop) && I.fp(keep))) [keep, drop] = [drop, keep];
          SK.merge(sk, keep, drop); n++; continue;
        }
        if (tryAdd(sk, c)) { n++; if (c.t === 'mid' || c.t === 'sym') sk.cons = sk.cons.filter((k) => !(k.t === 'on' && k.p === c.p && k.e === c.e)); }
      }
      if (!n) { toast('Already set — that constraint would add nothing'); return false; }
      return n;
    }, `${KN[kind]} added`, { fail: `${KN[kind]} conflicts with the dimensions and constraints already there — nothing changed` });
  }
  SKU.applyCons = applyCons;
  SKU.consKinds = () => { const it = [...SKU.sel].map((k) => (k.startsWith('P:') ? { k: 'pt', id: k.slice(2) } : Eid(k) ? { k: 'ent', id: k } : null)).filter(Boolean); return it.length ? Object.keys(NEED).filter((k) => consFor(k, it)) : []; };
  for (const kind of Object.keys(NEED)) {
    T_['kc_' + kind] = () => ({ name: 'kc_' + kind, items: [], noSnap: true,
      prompt() { return `${KN[kind]} — pick ${NEED[kind]}${this.items.length ? ` (${this.items.length} picked)` : ''} · Esc to stop`; },
      point() {
        const h = pick(CAD.mouse[0], CAD.mouse[1], { geomOnly: true }); if (!h) return;
        if (this.items.some((x) => x.k === h.k && x.id === h.id)) return;
        this.items.push(h);
        const ready = consFor(kind, this.items), need = kind === 'sym' ? 3 : (kind === 'hv' && this.items[0].k === 'ent') || kind === 'fix' ? 1 : 2;
        if (this.items.length >= need) { if (ready) applyCons(kind, this.items); else toast(`${KN[kind]} needs ${NEED[kind]}`); this.items = []; }
      },
      enter() { if (this.items.length && consFor(kind, this.items)) { applyCons(kind, this.items); this.items = []; } else setTool('select'); },
      esc() { if (this.items.length) this.items = []; else setTool('select'); },
      preview(g, cur) {
        const h = pick(CAD.mouse ? CAD.mouse[0] : 0, CAD.mouse ? CAD.mouse[1] : 0, { geomOnly: true });
        for (const x of [...this.items, h].filter(Boolean)) { if (x.k === 'ent') { const e = Eid(x.id); if (e) { g.save(); pathEnt(g, e); g.strokeStyle = this.items.includes(x) ? C.sel : C.accent; g.lineWidth = 3; g.stroke(); g.restore(); } } else { const p = P(x.id); g.save(); g.strokeStyle = this.items.includes(x) ? C.sel : C.accent; g.lineWidth = 2; g.beginPath(); g.arc(tx(p[0]), ty(p[1]), 6, 0, TAU); g.stroke(); g.restore(); } }
        if (CAD.mouse) glyph(g, kind === 'hv' ? 'h' : kind === 'coin' ? 'on' : kind === 'conc' ? 'on' : kind, CAD.mouse[0] + 16, CAD.mouse[1] - 18, C.accent);
        void cur;
      }
    });
  }

  /* ---------- trim, fillet, chamfer on the sketch ---------- */
  function cutPt(sk, x) { // a point where a curve is cut: an existing point there, or a new one on the cutting curve
    for (const [id, p] of Object.entries(sk.pts)) if (D([p.x, p.y], x.p) < 1e-6) return id;
    const id = SK.addPt(sk, x.p[0], x.p[1]); if (x.by) SK.addCon(sk, { t: 'on', p: id, e: x.by }); return id;
  }
  function trimInfo(q) {
    const all = SK.curves(S.sk, true); let c = null, best = Infinity;
    for (const o of all) { const n = nearestOn(o, q); if (n.d < best) { best = n.d; c = o; } }
    if (!c || best * V.s > 8) return null;
    const t = nearestOn(c, q).t, L = SK.curveLen(c), xs = [];
    for (const o of all) if (o !== c) for (const m of SK.meet(c, o)) xs.push({ t: m.t1, p: m.p, by: o.e.id });
    let lo = null, hi = null;
    if (c.full) {
      if (xs.length < 2) return { c, del: true };
      const ts = xs.slice().sort((a, b) => a.t - b.t);
      lo = ts.filter((x) => x.t < t).pop() || ts[ts.length - 1]; hi = ts.find((x) => x.t > t) || ts[0];
      if (Math.abs(((hi.t - lo.t + 1) % 1)) * L < 1e-6) return { c, del: true };
      return { c, lo, hi };
    }
    for (const x of xs) { if (x.t * L < 1e-6 || (1 - x.t) * L < 1e-6) continue; if (x.t < t && (!lo || x.t > lo.t)) lo = x; if (x.t > t && (!hi || x.t < hi.t)) hi = x; }
    if (!lo && !hi) return { c, del: true };
    return { c, lo, hi };
  }
  function trimAt(q) {
    const T = trimInfo(q); if (!T) return false;
    const id = T.c.e.id;
    return edit((sk) => {
      const e = sk.ents.find((x) => x.id === id); if (!e) return false;
      if (T.del) { SK.remove(sk, [id]); return 'Removed'; }
      const dropOn = (eid) => { sk.cons = sk.cons.filter((c) => !((c.t === 'mid' || c.t === 'eq') && (c.e === eid || c.e1 === eid || c.e2 === eid))); };
      if (e.t === 'circle') { const a = cutPt(sk, T.hi), b = cutPt(sk, T.lo); e.t = 'arc'; e.a = a; e.b = b; delete e.r; return 'Trimmed'; }
      const lo = T.lo ? cutPt(sk, T.lo) : null, hi = T.hi ? cutPt(sk, T.hi) : null;
      if (e.t === 'line') {
        dropOn(id);
        if (lo && hi) { const e2 = SK.line(sk, hi, e.b, e.cons); e.b = lo; for (const c of sk.cons.slice()) if ((c.t === 'h' || c.t === 'v') && c.e === id) SK.addCon(sk, { t: c.t, e: e2.id }); if (!sk.cons.some((c) => (c.t === 'h' || c.t === 'v') && c.e === id)) SK.addCon(sk, { t: 'col', e1: id, e2: e2.id }); }
        else if (lo) e.b = lo; else e.a = hi;
      } else if (e.t === 'arc') {
        if (lo && hi) { const e2 = SK.arc(sk, e.c, hi, e.b, e.cons); e.b = lo; SK.addCon(sk, { t: 'eq', e1: id, e2: e2.id }); }
        else if (lo) e.b = lo; else e.a = hi;
      }
      return 'Trimmed';
    }, (m) => m);
  }
  // round (or chamfer) the corner where two lines meet at point pid
  function cornerOf(pid) { const ls = S.sk.ents.filter((e) => e.t === 'line' && !e.cons && (e.a === pid || e.b === pid)); return ls.length === 2 && S.sk.ents.filter((e) => SK.entPts(e).includes(pid)).length === 2 ? ls : null; }
  function filletCore(sk, pid, R, cham, eqTo) {
    const ls = sk.ents.filter((e) => e.t === 'line' && (e.a === pid || e.b === pid)); if (ls.length !== 2) return { err: 'Click a corner where two lines meet' };
    const Pc = SK.P(sk, pid), oth = (l) => (l.a === pid ? l.b : l.a), u1 = unit(sub(SK.P(sk, oth(ls[0])), Pc)), u2 = unit(sub(SK.P(sk, oth(ls[1])), Pc));
    const th = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2)))); if (th < 1e-3 || th > Math.PI - 1e-3) return { err: 'The lines are in line — nothing to round' };
    const d = cham ? R : R / Math.tan(th / 2);
    if (d >= D(SK.P(sk, oth(ls[0])), Pc) - 1e-6 || d >= D(SK.P(sk, oth(ls[1])), Pc) - 1e-6) return { err: `${cham ? 'Chamfer' : 'Radius'} ${fmt(R)} is too big for these lines` };
    const T1 = SK.addPt(sk, ...add(Pc, mul(u1, d))), T2 = SK.addPt(sk, ...add(Pc, mul(u2, d)));
    const used = sk.cons.some((c) => c.p === pid || c.p1 === pid || c.p2 === pid) || pid === 'O';
    for (const [l, t] of [[ls[0], T1], [ls[1], T2]]) { if (l.a === pid) l.a = t; else l.b = t; }
    const keep = used || cham;
    if (keep) { SK.addCon(sk, { t: 'on', p: pid, e: ls[0].id }); SK.addCon(sk, { t: 'on', p: pid, e: ls[1].id }); }
    if (cham) {
      SK.line(sk, T1, T2);
      const k1 = addDim(sk, { t: 'dist', p1: pid, p2: T1, dir: 'a', v: d, lp: mul(u2, -gap()) }), k2 = addDim(sk, { t: 'dist', p1: pid, p2: T2, dir: 'a', v: d, lp: mul(u1, -gap()) });
      if (!k2.driven && k1.name) k2.expr = k1.name;
      return { ok: 1 };
    }
    const bis = unit(add(u1, u2)), Cc = add(Pc, mul(bis, R / Math.sin(th / 2))), pc = SK.addPt(sk, ...Cc);
    const p1 = SK.P(sk, T1), p2 = SK.P(sk, T2), arc = crs(sub(p1, Cc), sub(p2, Cc)) > 0 ? SK.arc(sk, pc, T1, T2) : SK.arc(sk, pc, T2, T1);
    SK.addCon(sk, { t: 'tan', e1: ls[0].id, e2: arc.id }); SK.addCon(sk, { t: 'tan', e1: ls[1].id, e2: arc.id });
    if (eqTo) SK.addCon(sk, { t: 'eq', e1: eqTo, e2: arc.id }); else addDim(sk, { t: 'rad', e: arc.id, v: R, lp: mul(bis, -(R + gap())) });
    return { ok: 1, arc: arc.id };
  }
  function cornerNear(q) { let best = null; for (const [id, p] of Object.entries(S.sk.pts)) { const d = D([p.x, p.y], q) * V.s; if (d <= 16 && cornerOf(id) && (!best || d < best.d)) best = { id, d }; } return best && best.id; }
  SKU.roundCorners = function (cham) {
    const R = cham ? CAD.opts.C : CAD.opts.R; if (!(R > 0)) { toast('Set the radius first'); return; }
    let ents = selEnts().filter((e) => e.t === 'line' && !e.cons);
    if (!ents.length) { const ids = new Set(); for (const v of S.vecs) if (v.sk && S.sel.has(v.id)) v.skEnts.forEach((x) => ids.add(x)); ents = S.sk.ents.filter((e) => ids.has(e.id) && e.t === 'line'); }
    const set = new Set(ents.map((e) => e.id)), corners = [];
    for (const id of Object.keys(S.sk.pts)) { const ls = cornerOf(id); if (ls && ls.every((l) => set.has(l.id))) corners.push(id); }
    if (!corners.length) { toast('Select the lines (or click inside the shape) whose corners to round'); return; }
    edit((sk) => { let first = null, n = 0; for (const id of corners) { const r = filletCore(sk, id, R, cham, cham ? null : first); if (r.err) { toast(r.err); return false; } if (!cham && !first) first = r.arc; n++; } return n; }, (n) => `${cham ? 'Chamfered' : 'Rounded'} ${n} corner${n > 1 ? 's' : ''} — ${cham ? 'C' : 'R'}${fmt(R)}, one dimension drives them all`);
  };

  /* ---------- move / copy / rotate / scale / mirror on the sketch ---------- */
  function xp(T, p) {
    if (T.kind === 'move') return add(p, T.d);
    if (T.kind === 'rot') { const c = Math.cos(T.a), s = Math.sin(T.a), d = sub(p, T.c); return [T.c[0] + d[0] * c - d[1] * s, T.c[1] + d[0] * s + d[1] * c]; }
    if (T.kind === 'scale') return add(T.c, mul(sub(p, T.c), T.k));
    if (T.kind === 'mirror') { const u = unit(sub(T.b, T.a)), d = sub(p, T.a), f = add(T.a, mul(u, dot(d, u))); return sub(mul(f, 2), p); }
    return p;
  }
  SKU.xform = function (T, copy, noSnap) {
    if (!selEnts().length) return false;
    const before = JSON.stringify(S.sk); if (!noSnap) snap();
    const sk = S.sk; let ids = selEnts().map((e) => e.id);
    if (copy) ids = [...SK.copyEnts(sk, ids).em.values()];
    const set = new Set(ids), ents = sk.ents.filter((e) => set.has(e.id)), pids = new Set(); ents.forEach((e) => SK.entPts(e).forEach((p) => pids.add(p)));
    if (pids.has('O') && !copy) { S.sk = JSON.parse(before); if (!noSnap) hist.pop(); toast('This is tied to the origin — it can\'t move. Delete the constraint at the origin first'); return false; }
    pids.delete('O');
    const target = {}; for (const id of pids) { const p = xp(T, SK.P(sk, id)); sk.pts[id].x = p[0]; sk.pts[id].y = p[1]; target[id] = p; }
    const rot90 = T.kind === 'rot' ? Math.round(((T.a * 180) / Math.PI) / 90) : 0, isRight = T.kind === 'rot' && Math.abs((T.a * 180) / Math.PI - rot90 * 90) < 1e-6;
    const mirAxis = T.kind === 'mirror' ? (Math.abs(T.b[1] - T.a[1]) < 1e-9 || Math.abs(T.b[0] - T.a[0]) < 1e-9) : false;
    for (const e of ents) { if (e.t === 'circle' && T.kind === 'scale') e.r *= T.k; if (e.t === 'arc' && T.kind === 'mirror') { const a = e.a; e.a = e.b; e.b = a; } }
    const touches = (c) => ['e', 'e1', 'e2'].some((k) => c[k] && set.has(c[k])) || ['p', 'p1', 'p2'].some((k) => c[k] && pids.has(c[k]));
    sk.cons = sk.cons.filter((c) => {
      if (!touches(c)) return true;
      if ((c.t === 'h' || c.t === 'v') && T.kind === 'rot') { if (!isRight) return false; if (Math.abs(rot90) % 2 === 1) c.t = c.t === 'h' ? 'v' : 'h'; }
      if ((c.t === 'h' || c.t === 'v') && T.kind === 'mirror' && !mirAxis) return false;
      if ((c.t === 'angx') && T.kind !== 'move' && T.kind !== 'scale') return false;
      if (c.t === 'ang' && T.kind === 'mirror') return false;
      if (T.kind === 'scale' && ['dist', 'dpl', 'dll', 'rad', 'dia'].includes(c.t) && ['e', 'e1', 'e2'].every((k) => !c[k] || set.has(c[k])) && ['p', 'p1', 'p2'].every((k) => !c[k] || pids.has(c[k]))) c.v *= T.k;
      if (c.t === 'dist' && c.s && T.kind === 'mirror') return false;
      return true;
    });
    SK.clean(sk); reval();
    const prefer = {}; for (const id of pids) prefer[id] = 1e3;
    const r = SK.solve(sk, { prefer });
    const off = [...pids].some((id) => sk.pts[id] && D(SK.P(sk, id), target[id]) > 1e-3);
    if (!r.ok || off) { S.sk = JSON.parse(before); if (!noSnap) hist.pop(); SKU.dirty = true; toast('Dimensions or constraints to other geometry hold this in place — delete them first, or move what it is attached to'); draw(); return false; }
    SKU.sel = new Set(ids); commit(); return true;
  };
  SKU.ghost = function (g, T) {
    const es = selEnts(); if (!es.length) return;
    g.save(); g.setLineDash([5, 4]); g.strokeStyle = C.sel; g.lineWidth = 1.2;
    for (const e of es) {
      g.beginPath();
      if (e.t === 'line') { const a = xp(T, P(e.a)), b = xp(T, P(e.b)); g.moveTo(tx(a[0]), ty(a[1])); g.lineTo(tx(b[0]), ty(b[1])); }
      else if (e.t === 'circle') { const c = xp(T, P(e.c)); g.arc(tx(c[0]), ty(c[1]), e.r * (T.kind === 'scale' ? T.k : 1) * V.s, 0, TAU); }
      else { const c = xp(T, P(e.c)), a = xp(T, P(e.a)), b = xp(T, P(e.b)), [s, t] = T.kind === 'mirror' ? [b, a] : [a, b], a0 = Math.atan2(s[1] - c[1], s[0] - c[0]), sw = SK.arcSweep(c, s, t); g.arc(tx(c[0]), ty(c[1]), D(s, c) * V.s, -a0, -(a0 + sw), true); }
      g.stroke();
    }
    g.restore();
  };

  /* ---------- plain shapes (imported DXF, old drawings) → sketch ---------- */
  SKU.convert = function (vs, o = {}) {
    vs = vs.filter((v) => v && !v.sk); if (!vs.length) return false;
    const sk = ensure(); if (!o.noSnap) snap();
    const made = new Map(), ptKey = new Map();
    const pid = (p) => { const k = Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5); if (ptKey.has(k)) return ptKey.get(k); for (const [id, q] of Object.entries(sk.pts)) if (D([q.x, q.y], p) < 1e-6) { ptKey.set(k, id); return id; } const id = SK.addPt(sk, p[0], p[1]); ptKey.set(k, id); return id; };
    for (const v of vs) {
      const ents = [];
      if (v.type === 'circle') { ents.push(SK.circle(sk, pid([v.cx, v.cy]), v.r).id); made.set(v.id, ents); continue; }
      const pl = GEO.toPoly(v), n = pl.pts.length, closed = v.type === 'rect' || pl.closed, segs = closed ? n : n - 1, list = [];
      for (let i = 0; i < segs; i++) {
        const a = pl.pts[i], b = pl.pts[(i + 1) % n], bl = (pl.b || [])[i] || 0, pa = pid(a), pb = pid(b); if (pa === pb) continue;
        let e; if (Math.abs(bl) < 1e-9) e = SK.line(sk, pa, pb); else { const A = GEO.arcOf(a, b, bl), pc = pid(A.c); e = bl > 0 ? SK.arc(sk, pc, pa, pb) : SK.arc(sk, pc, pb, pa); }
        list.push({ e, a, b, bl }); ents.push(e.id);
      }
      if (v.type === 'rect' || segs <= 400) {
        for (const s of list) if (s.e.t === 'line' && v.type === 'rect') { if (Math.abs(s.a[1] - s.b[1]) < 1e-9) SK.addCon(sk, { t: 'h', e: s.e.id }); else if (Math.abs(s.a[0] - s.b[0]) < 1e-9) SK.addCon(sk, { t: 'v', e: s.e.id }); }
        const dirAt = (s, end) => { if (s.e.t === 'line') return unit(sub(s.b, s.a)); const A = GEO.arcOf(s.a, s.b, s.bl), ang = end ? A.a0 + A.sw : A.a0, sg = Math.sign(A.sw); return [-Math.sin(ang) * sg, Math.cos(ang) * sg]; };
        for (let i = 0; i < list.length; i++) { const s = list[i], t = list[(i + 1) % list.length]; if ((!closed && i === list.length - 1) || s === t) continue; if (s.e.t === 'line' && t.e.t === 'line') continue; if (Math.abs(crs(dirAt(s, true), dirAt(t, false))) < 1e-6 && dot(dirAt(s, true), dirAt(t, false)) > 0) SK.addCon(sk, { t: 'tan', e1: s.e.id, e2: t.e.id }); }
      }
      made.set(v.id, ents);
    }
    const gone = new Set(vs.map((v) => v.id));
    S.vecs = S.vecs.filter((v) => !gone.has(v.id)); S.dims = (S.dims || []).filter((m) => !(m.a && gone.has(m.a.id)) && !(m.b && gone.has(m.b.id)));
    SK.solve(sk, {}); sync();
    const remap = new Map();
    for (const [vid, ents] of made) { const es = new Set(ents); let best = null; for (const w of S.vecs) if (w.sk && w.skEnts.every((x) => es.has(x))) { const a = ENG.vecPts(w).closed ? Math.abs(ENG.area(ENG.vecPts(w).pts)) : 0; if (!best || a > best.a) best = { w, a }; } if (best) remap.set(vid, best.w.id); }
    remapIds(remap); SKU.sel = new Set([...made.values()].flat()); S.sel = new Set([...S.sel].filter((id) => !gone.has(id)));
    SKU.dirty = true; done(o.msg === undefined ? `${vs.length} shape${vs.length > 1 ? 's' : ''} turned into sketch geometry` : o.msg);
    return true;
  };

  /* ---------- wrapping the existing modify tools so they work on the sketch too ---------- */
  const wrap = (name, f) => { const o = T_[name]; T_[name] = (...a) => f(o(...a)); };
  for (const nmT of ['move']) wrap(nmT, (t) => {
    const pt = t.point.bind(t), pv = t.preview.bind(t);
    t.point = function (p) { if (this.b) { const T = { kind: 'move', d: sub(p, this.b) }, cp = this.copy, had = SKU.has(); pt(p); if (had) SKU.xform(T, cp, true); return; } pt(p); };
    t.preview = function (g, cur) { pv(g, cur); if (this.b) SKU.ghost(g, { kind: 'move', d: sub(cur, this.b) }); };
    return t;
  });
  wrap('rotate', (t) => { const go = t.go.bind(t), pv = t.preview.bind(t); t.go = function (a) { const T = { kind: 'rot', c: this.b, a }, had = SKU.has(); go(a); if (had) SKU.xform(T, false, true); }; t.preview = function (g, cur) { pv(g, cur); if (this.b) SKU.ghost(g, { kind: 'rot', c: this.b, a: Math.atan2(cur[1] - this.b[1], cur[0] - this.b[0]) }); }; return t; });
  wrap('scale', (t) => { const val = t.value.bind(t); t.value = function (k) { const T = { kind: 'scale', c: this.b, k }, had = SKU.has(); val(k); if (had && k > 0) SKU.xform(T, false, true); }; return t; });
  wrap('mirror', (t) => { const pt = t.point.bind(t), pv = t.preview.bind(t); t.point = function (p) { if (this.a && D(p, this.a) > 1e-9) { const T = { kind: 'mirror', a: this.a, b: p }, had = SKU.has(); pt(p); if (had) SKU.xform(T, CAD.opts.keep, true); return; } pt(p); }; t.preview = function (g, cur) { pv(g, cur); if (this.a) SKU.ghost(g, { kind: 'mirror', a: this.a, b: cur }); }; return t; });
  wrap('offset', (t) => {
    const pt = t.point.bind(t);
    t.point = function (p) {
      if (!this.id && inDraw()) { const h = pick(tx(p[0]), ty(p[1]), { geomOnly: true, entOnly: true }); if (h && h.k === 'ent') { const vid = vecOfEnt(h.id); if (vid) { this.id = vid; return; } } }
      const was = new Set(S.vecs.map((v) => v.id)); pt(p);
      if (inDraw()) { const add_ = S.vecs.filter((v) => !was.has(v.id) && !v.sk); if (add_.length) SKU.convert(add_, { noSnap: true, msg: 'Offset added' }); }
    };
    return t;
  });
  wrap('trim', (t) => {
    const pt = t.point.bind(t), pv = t.preview.bind(t);
    t.prompt = () => 'Trim — click the piece to cut away (back to the nearest crossings; a piece that crosses nothing is removed). Esc to stop';
    t.point = function (p) { if (inDraw() && trimInfo(p)) { trimAt(p); return; } pt(p); };
    t.preview = function (g, cur) {
      const T = inDraw() && trimInfo(cur); if (!T) { pv(g, cur); return; }
      const c = T.c, seg = []; let t0 = 0, t1 = 1;
      if (!T.del) { if (c.full) { t0 = T.lo.t; t1 = T.hi.t; if (t1 < t0) t1 += 1; } else { t0 = T.lo ? T.lo.t : 0; t1 = T.hi ? T.hi.t : 1; } }
      for (let i = 0; i <= 32; i++) seg.push(SK.curveAt(c, t0 + ((t1 - t0) * i) / 32));
      g.save(); g.strokeStyle = C.warn; g.lineWidth = 4; g.globalAlpha = 0.7; g.beginPath(); seg.forEach((p, i) => (i ? g.lineTo(tx(p[0]), ty(p[1])) : g.moveTo(tx(p[0]), ty(p[1])))); g.stroke(); g.restore();
    };
    return t;
  });
  wrap('fillet', (t) => {
    const pt = t.point.bind(t), pv = t.preview.bind(t);
    t.point = function (p) {
      const id = inDraw() && cornerNear(p);
      if (id) { const R = this.cham ? CAD.opts.C : CAD.opts.R; edit((sk) => { const r = filletCore(sk, id, R, this.cham, null); if (r.err) { toast(r.err); return false; } }, `${this.cham ? 'Chamfer' : 'Fillet'} ${this.cham ? '' : 'R'}${fmt(R)} — double-click its dimension to change it`); return; }
      pt(p);
    };
    t.preview = function (g, cur) { const id = inDraw() && cornerNear(cur); if (id) { const p = P(id); g.save(); g.strokeStyle = C.sel; g.lineWidth = 2; g.beginPath(); g.arc(tx(p[0]), ty(p[1]), 9, 0, TAU); g.stroke(); g.restore(); } else pv(g, cur); };
    return t;
  });

  /* ---------- select, drag, delete ---------- */
  SKU.down = function (e, X, Y, q) {
    if (!inDraw()) return false;
    const h = pick(X, Y); if (!h) return false;
    const key = keyOf(h), mod = e.shiftKey || e.ctrlKey || e.metaKey;
    CAD.selDim = null;
    if (mod) { if (SKU.sel.has(key)) SKU.sel.delete(key); else SKU.sel.add(key); } else if (!SKU.sel.has(key)) SKU.sel = new Set([key]);
    if (S.sel.size) S.sel = new Set();
    renderSide(); refreshCad();
    return { k: 'sk', h, key, sx: X, sy: Y, q0: q.slice(), moved: false, mod };
  };
  SKU.move = function (d, X, Y, q) {
    if (!d || d.k !== 'sk' || d.mod) return;
    if (!d.moved) { if (Math.hypot(X - d.sx, Y - d.sy) < 4) return; d.moved = true; d.before = JSON.stringify(S.sk); d.start = {}; for (const [id, p] of Object.entries(S.sk.pts)) d.start[id] = [p.x, p.y]; }
    if (d.h.k === 'con') { const c = Cid(d.h.id); if (c && isDim(c)) { const A = dimAnchor(c); if (A) c.lp = sub(q, A); } return; }
    const dq = sub(q, d.q0), tg = {}, tr = {};
    if (d.h.k === 'pt') { if (d.h.id === 'O') return; tg[d.h.id] = q; }
    else {
      const ents = SKU.sel.has(d.key) && SKU.sel.size > 1 ? selEnts() : [Eid(d.h.id)].filter(Boolean);
      if (ents.length === 1 && ents[0].t === 'circle') tr[ents[0].id] = Math.max(1e-3, D(q, P(ents[0].c)));
      else for (const en of ents) for (const pid of SK.entPts(en)) if (pid !== 'O' && d.start[pid]) tg[pid] = add(d.start[pid], dq);
    }
    SK.solve(S.sk, { drag: tg, dragR: tr });
  };
  SKU.up = function (d) {
    if (!d.moved) { if (!d.mod) SKU.sel = new Set([d.key]); renderSide(); refreshCad(); return; }
    if (d.before && JSON.stringify(S.sk) !== d.before) { const now = S.sk; S.sk = JSON.parse(d.before); snap(); S.sk = now; commit(); } else refreshCad();
  };
  SKU.hoverAt = function (X, Y) {
    if (!inDraw() || CAD.tool) { if (SKU.hover || SKU.hoverFace) { SKU.hover = SKU.hoverFace = null; SKU._hk = SKU._fk = ''; return true; } return false; }
    const h = pick(X, Y), q = [ix(X), iy(Y)], f = !h && !hitTest(q[0], q[1], true) ? faceAt(q) : null, hk = h ? h.k + h.id : '', fk = f ? f.join() : '';
    if (hk === SKU._hk && fk === SKU._fk) return false;
    SKU.hover = h; SKU.hoverFace = f; SKU._hk = hk; SKU._fk = fk; cv.style.cursor = h ? 'pointer' : 'default'; return true;
  };
  SKU.click = function (q, add_) { // a click on empty space: pick the closed region (profile) under it
    if (!inDraw()) return false;
    if (!add_) SKU.sel = new Set();
    const f = faceAt(q); if (!f) return false;
    if (add_) f.forEach((id) => (S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id))); else S.sel = new Set(f);
    return true;
  };
  SKU.boxSel = function (x0, y0, x1, y1, cross, add_) {
    if (!inDraw()) return; if (!add_) SKU.sel = new Set();
    const inb = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    for (const c of SK.curves(S.sk, true)) {
      const n = Math.max(16, Math.min(400, Math.ceil((SK.curveLen(c) * V.s) / 4))), pts = []; for (let i = 0; i <= n; i++) pts.push(SK.curveAt(c, i / n));
      if (pts.every(inb) || (cross && pts.some(inb))) SKU.sel.add(c.e.id);
    }
  };
  SKU.dbl = function (X, Y) {
    if (!inDraw()) return false; const h = pick(X, Y); if (!h) return false;
    if (h.k === 'con') { const c = Cid(h.id); if (c && isDim(c)) { SKU.openEdit(c.id); return true; } return false; }
    if (h.k === 'ent') { // the whole connected chain, as in Fusion
      const seen = new Set([h.id]), st = [Eid(h.id)];
      while (st.length) { const e = st.pop(); for (const p of SK.entPts(e)) if (p !== e.c) for (const o of S.sk.ents) if (!seen.has(o.id) && o.t !== 'circle' && [o.a, o.b].includes(p)) { seen.add(o.id); st.push(o); } }
      SKU.sel = new Set(seen); renderSide(); refreshCad(); return true;
    }
    return false;
  };
  SKU.del = function () {
    const ids = [...SKU.sel]; if (!ids.length) return false;
    const pts = ids.filter((k) => k.startsWith('P:')).map((k) => k.slice(2)), rest = ids.filter((k) => !k.startsWith('P:'));
    const n = rest.length + pts.length;
    edit((sk) => {
      for (const p of pts) { sk.cons = sk.cons.filter((c) => !((c.t === 'fix' || c.t === 'on' || c.t === 'mid') && c.p === p)); }
      SK.remove(sk, rest);
    }, `Deleted ${n}`);
    SKU.sel = new Set(); renderSide(); refreshCad(); return true;
  };
  SKU.toggleCons = function () { const es = selEnts(); if (!es.length) return false; const to = !es.every((e) => e.cons); edit((sk) => { for (const e of sk.ents) if (SKU.sel.has(e.id)) e.cons = to; }, to ? 'Construction — guides only, not cut' : 'Normal geometry'); return true; };
  SKU.key = function (e, k, mod) {
    if (!inDraw()) return false;
    if (mod && k === 'a') { e.preventDefault(); SKU.sel = new Set(S.sk.ents.map((x) => x.id)); S.sel = new Set(S.vecs.filter((v) => !v.sk).map((v) => v.id)); renderSide(); refreshCad(); return true; }
    if (mod) return false;
    if (CAD.tool) return false;
    if (!SKU.sel.size) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return SKU.del(); }
    if (e.key === 'Escape') { SKU.sel = new Set(); renderSide(); refreshCad(); return true; }
    if (k === 'x') return SKU.toggleCons();
    const ar = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (ar && selEnts().length) { e.preventDefault(); const st = e.shiftKey ? 10 : 1; SKU.xform({ kind: 'move', d: [ar[0] * st, ar[1] * st] }); return true; }
    return false;
  };
  SKU.pickToggle = function (q) {
    if (!inDraw()) return false; const h = pick(tx(q[0]), ty(q[1]), { geomOnly: true, entOnly: true }); if (!h) return false;
    if (SKU.sel.has(h.id)) SKU.sel.delete(h.id); else SKU.sel.add(h.id); renderSide(); return true;
  };

  /* ---------- side panel ---------- */
  SKU.side = function () {
    const sk = ensure(), I = info(), dims = sk.cons.filter(isDim), n = sk.ents.length, plain = S.vecs.filter((v) => !v.sk).length;
    if (!n) return `<section class="card"><h2>Sketch</h2><p class="hint" style="margin:0">Draw with <b>Line</b> (L), <b>Rectangle</b> (R) or <b>Circle</b> (C) — start at the red origin to tie it down. Typed sizes become dimensions. Then <b>Dimension</b> (D) anything to anything and add <b>constraints</b> until the sketch turns from blue to ${document.documentElement.dataset.theme === 'light' ? 'black' : 'white'} (fully defined), as in Fusion 360.</p>${plain ? '<div class="row" style="margin-top:8px"><button class="sm" data-ska="convertAll">Turn the plain shapes into sketch geometry</button></div>' : ''}</section>`;
    const status = I.dof ? `<b style="color:var(--accent)">${I.dof} degree${I.dof > 1 ? 's' : ''} of freedom left</b> — blue geometry can still move. Dimension it (D) or add constraints.` : '<b style="color:var(--ok)">Fully defined</b> — every size and position is set.';
    let selHtml = '';
    if (SKU.sel.size) {
      const es = selEnts(), ks = SKU.consKinds(), one = SKU.sel.size === 1 ? [...SKU.sel][0] : null, oc = one && Cid(one);
      if (oc && isDim(oc)) selHtml = `<h3>${esc(oc.name || 'Dimension')} · ${esc({ dist: 'distance', dpl: 'point to line', dll: 'between lines', ang: 'angle', angx: 'angle to X', rad: 'radius', dia: 'diameter' }[oc.t])}</h3>
        <div class="g2"><label>Value<input data-skdim="${oc.id}" value="${esc(oc.driven ? fmt(Math.abs(oc.v)) : oc.expr || fmt(Math.abs(oc.v)))}" ${oc.driven ? 'disabled' : ''}></label><label class="chk" style="align-self:end"><input type="checkbox" data-skdrv="${oc.id}" ${oc.driven ? 'checked' : ''}>Reference only</label></div>
        <p class="hint">Type a number, or a formula with other dimensions (d1/2, d3+18). Double-click a dimension on the drawing to change it there.</p>`;
      else if (oc) selHtml = `<h3>${esc(KN[oc.t] || oc.t)} constraint</h3>`;
      else {
        const e1 = es.length === 1 ? es[0] : null;
        let m = '';
        if (e1 && e1.t === 'line') { const a = P(e1.a), b = P(e1.b); m = `Line · ${fmt(D(a, b))} mm · ${fmt((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI)}°`; }
        else if (e1 && e1.t === 'circle') m = `Circle · Ø${fmt(2 * e1.r)} · centre ${fmt(P(e1.c)[0])}, ${fmt(P(e1.c)[1])}`;
        else if (e1 && e1.t === 'arc') m = `Arc · R${fmt(SK.radius(sk, e1))}`;
        else m = `${SKU.sel.size} selected`;
        selHtml = `<h3>${esc(m)}</h3>${ks.length ? `<div class="row">${ks.map((k) => `<button class="sm" data-skc="${k}" title="${esc(NEED[k])}">${svgK(k)}${esc(KN[k])}</button>`).join('')}</div>` : '<p class="hint" style="margin:0">Pick more items (Shift+click) to see the constraints that fit.</p>'}
        <div class="row" style="margin-top:6px">${es.length ? `<button class="sm" data-ska="cons">${es.every((e) => e.cons) ? 'Normal geometry' : 'Construction'} (X)</button>` : ''}${es.some((e) => e.t === 'line') ? '<button class="sm" data-ska="round">Round corners</button>' : ''}<button class="sm" data-ska="del" style="color:var(--bad)">Delete</button></div>`;
      }
    }
    const rows = dims.map((c) => `<div class="item ${SKU.sel.has(c.id) ? 'on' : ''}" data-skpick="${c.id}"><span style="font:600 12px var(--mono);min-width:30px">${esc(c.name || '')}</span><span class="grow">${esc(dimText(c))}${c.expr && !c.driven ? ` <small style="color:var(--muted)">= ${esc(c.expr)}</small>` : ''}</span><small>${esc({ dist: c.dir === 'h' ? 'horizontal' : c.dir === 'v' ? 'vertical' : 'aligned', dpl: 'point–line', dll: 'lines', ang: 'angle', angx: 'angle', rad: 'radius', dia: 'diameter' }[c.t])}</small></div>`).join('');
    return `<section class="card"><h2>Sketch <small style="color:var(--muted);font-weight:400">${n} curve${n > 1 ? 's' : ''} · ${sk.cons.length - dims.length} constraints</small></h2>
      <p class="hint" style="margin:0 0 6px">${status}</p>
      ${selHtml}
      <h3>Fillet / chamfer size</h3><div class="g3">${num('opt.R', 'Fillet R', CAD.opts.R)}${num('opt.C', 'Chamfer', CAD.opts.C)}<label class="chk" style="align-self:end"><input type="checkbox" data-ska="showcons" ${SKU.showCons ? 'checked' : ''}>Constraints</label></div>
      ${dims.length ? `<h3>Dimensions <small style="color:var(--muted);font-weight:400">— click to change</small></h3><div class="list">${rows}</div>` : ''}
      ${plain ? '<div class="row" style="margin-top:8px"><button class="sm" data-ska="convertAll">Turn plain shapes into sketch geometry</button></div>' : ''}
    </section>`;
  };
  SKU.sideProfile = function () {
    const vs = selVecs(), A = vs.reduce((s, v) => s + Math.abs(ENG.area(ENG.vecPts(v).pts)), 0), loops = vs.length;
    return `<section class="card"><h2>Profile${loops > 1 ? ` <small style="color:var(--muted);font-weight:400">${loops} loops (holes cut out)</small>` : ''}</h2>
      <p class="hint" style="margin:0 0 8px">A closed region of the sketch. Extrude makes a body from it; in Toolpaths it is the shape to cut. It follows every dimension change.</p>
      <div class="row"><button class="pri" data-cmd2="extrude">Extrude</button><button class="sm" data-cmd2="cutx">Cut extrude</button><button class="sm" data-ska="round">Round corners R${fmt(CAD.opts.R)}</button></div>
      <p class="hint">Outline area ${fmt(A / 100)} cm²</p></section>`;
  };
  const svgK = (k) => `<svg viewBox="-8 -8 16 16" width="15" height="15" style="vertical-align:-3px;margin-right:4px" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${{ coin: '<circle r="3.5"/><circle r="1.2" fill="currentColor"/>', hv: '<path d="M-5 2h10M0-5v10"/>', par: '<path d="M-4.5 3.5-.5-4M.5 4l4-7.5"/>', perp: '<path d="M-4.5 4h9M0 4v-8.5"/>', tan: '<circle cy="2" r="3"/><path d="M-5-1.5h10"/>', eq: '<path d="M-4.5-2h9M-4.5 2h9"/>', col: '<path d="M-5 2.5l3.5-1.5M1.5-1l3.5-1.5"/>', conc: '<circle r="4.5"/><circle r="2"/>', mid: '<path d="M-4.5 3.5h9L0-4.5z"/>', sym: '<path d="M-2-4.5h-2.5v9H-2M2-4.5h2.5v9H2"/>', fix: '<path d="M-4-.5h8v5h-8zM-2.5-.5v-2a2.5 2.5 0 0 1 5 0v2"/>' }[k] || ''}</svg>`;
  side.addEventListener('click', (e) => {
    const p = e.target.closest('[data-skpick]'); if (p) { SKU.sel = new Set([p.dataset.skpick]); S.sel = new Set(); renderSide(); refreshCad(); requestAnimationFrame(() => SKU.openEdit(p.dataset.skpick)); return; }
    const b = e.target.closest('[data-skc],[data-ska]'); if (!b) return;
    if (b.dataset.skc) { const it = [...SKU.sel].map((k) => (k.startsWith('P:') ? { k: 'pt', id: k.slice(2) } : Eid(k) ? { k: 'ent', id: k } : null)).filter(Boolean); applyCons(b.dataset.skc, it); return; }
    const a = b.dataset.ska;
    if (a === 'cons') SKU.toggleCons(); else if (a === 'del') SKU.del(); else if (a === 'round') SKU.roundCorners(false);
    else if (a === 'showcons') { SKU.showCons = b.checked; store.set('cnc.skCons', SKU.showCons); draw(); }
    else if (a === 'convertAll') SKU.convert(S.vecs.filter((v) => !v.sk));
  });
  side.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.skdim) { const s = t.value.trim(), v = evalSk(s); if (v === null) { toast('Could not read that number'); renderSide(); return; } SKU.setDim(t.dataset.skdim, v, /\bd\d+\b/i.test(s) ? s : null); renderSide(); }
    if (t.dataset.skdrv) SKU.setDriven(t.dataset.skdrv, t.checked);
  });
  side.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.skdim) { e.target.blur(); e.stopPropagation(); } });

  /* ---------- ribbon ---------- */
  Object.assign(RI, {
    crect: '<rect class="s" x="3.5" y="6" width="17" height="12" rx="1"/><path class="a" d="M3.5 6l17 12" stroke-dasharray="2 2"/><circle class="f" cx="12" cy="12" r="1.9"/>',
    arc3: '<path d="M4 17a9 9 0 0 1 16 0"/><circle class="f" cx="4" cy="17" r="1.7"/><circle class="f" cx="20" cy="17" r="1.7"/><circle class="f" cx="12" cy="8.3" r="1.7"/>',
    cons: '<path class="a" d="M4 20 20 4" stroke-dasharray="3 2.5"/><circle class="f" cx="4" cy="20" r="1.7"/><circle class="f" cx="20" cy="4" r="1.7"/>',
    tosketch: '<path class="s" d="M4 18l5-12 5 7 3-4 3 9z"/><path d="M4 18l5-12 5 7 3-4 3 9z"/><circle class="f" cx="9" cy="6" r="1.7"/><circle class="f" cx="14" cy="13" r="1.7"/>',
    kc_coin: '<circle cx="12" cy="12" r="5.5"/><circle class="f" cx="12" cy="12" r="2"/>', kc_hv: '<path d="M4 15h16"/><path class="a" d="M12 4v16"/>',
    kc_par: '<path d="M5 18 12 5"/><path class="a" d="M12 19l7-13"/>', kc_perp: '<path d="M4 19h16"/><path class="a" d="M12 19V4"/>',
    kc_tan: '<circle class="s" cx="12" cy="14" r="6"/><circle cx="12" cy="14" r="6"/><path class="a" d="M3 8h18"/>', kc_eq: '<path d="M5 9h14"/><path class="a" d="M5 15h14"/>',
    kc_col: '<path d="M3 17l7-4"/><path class="a" d="M14 11l7-4"/>', kc_conc: '<circle cx="12" cy="12" r="8"/><circle class="a" cx="12" cy="12" r="4"/>',
    kc_mid: '<path d="M3 18h18"/><path class="s" d="M8 17l4-8 4 8z"/><path d="M8 17l4-8 4 8z"/>', kc_sym: '<path class="a" d="M12 3v18" stroke-dasharray="2 2"/><circle class="f" cx="6" cy="12" r="2"/><circle class="f" cx="18" cy="12" r="2"/>',
    kc_fix: '<rect class="s" x="6" y="11" width="12" height="9" rx="1"/><rect x="6" y="11" width="12" height="9" rx="1"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>'
  });
  addCmd('crect', 'Centre Rect', 'crect', () => setTool('crect'), { tool: 'crect', tip: 'Centre rectangle — from its middle (e.g. centred on the origin)' });
  addCmd('arc3', '3-Point Arc', 'arc3', () => setTool('arc3'), { tool: 'arc3', tip: 'Arc through three points' });
  addCmd('consTog', 'Construction', 'cons', () => { if (!SKU.toggleCons()) toast('Select sketch lines first — construction lines guide but are not cut'); }, { key: 'X', tip: 'Construction geometry: guides and references, not cut' });
  addCmd('tosketch', 'To Sketch', 'tosketch', () => { const vs = selVecs().filter((v) => !v.sk); if (!SKU.convert(vs.length ? vs : S.vecs.filter((v) => !v.sk))) toast('No plain shapes to convert'); }, { tip: 'Turn imported / plain shapes into sketch geometry you can dimension and constrain' });
  addCmd('roundSel', 'Round Corners', 'fillet', () => SKU.roundCorners(false), { tip: 'Round every corner of the selected lines or profile with one radius dimension' });
  for (const k of Object.keys(NEED)) addCmd('kc_' + k, KN[k], 'kc_' + k, () => { const it = [...SKU.sel].map((x) => (x.startsWith('P:') ? { k: 'pt', id: x.slice(2) } : Eid(x) ? { k: 'ent', id: x } : null)).filter(Boolean); if (it.length && consFor(k, it)) { applyCons(k, it); return; } setTool('kc_' + k); }, { tool: 'kc_' + k, tip: `${KN[k]} — pick ${NEED[k]}` });
  CMD.dim.label = 'Dimension'; CMD.dim.tip = 'Smart dimension: a line, a circle, an arc, two points, a point and a line, two lines (distance or angle)';
  CMD.line.tip = 'Line — near-level lines become horizontal / vertical; A for a tangent arc'; CMD.arc.label = 'Centre Arc';
  TABS.vec = [['Select', ['select']], ['Create', ['line', 'rect', 'circle', 'arc3'], ['crect', 'arc', 'tosketch', 'import']], ['Modify', ['trim', 'fillet', 'offset', 'mirror'], ['move', 'copy', 'rotate', 'scale', 'chamfer', 'roundSel', 'consTog', 'join', 'explode', 'del']],
    ['Constraints', ['kc_coin', 'kc_hv', 'kc_par', 'kc_perp', 'kc_tan'], ['kc_eq', 'kc_col', 'kc_conc', 'kc_mid', 'kc_sym', 'kc_fix']], ['Dimension', ['dim']], ['Solid', ['extrude', 'cutx'], ['stack', 'import']]];
  CMD.kc_hv.label = 'Horiz / Vert'; CMD.arc3.label = 'Arc';
  Object.assign(TOOLNAME, { crect: ['Centre rectangle', ''], arc3: ['3-point arc', ''], arc: ['Centre arc', 'A'], dim: ['Dimension', 'D'] });
  for (const k of Object.keys(NEED)) { TOOLNAME['kc_' + k] = [KN[k], '']; TOOLHINT['kc_' + k] = `Pick ${NEED[k]}. The geometry moves to obey it; if it clashes with the dimensions already there, nothing changes.`; }

  // a fresh job keeps the old plain shapes; make the derived shapes match the stored sketch
  if (S.sk && S.sk.ents && S.sk.ents.length) sync();
  SKU.dirty = true;
  if (window.__chromeReady) renderChrome();
  requestAnimationFrame(() => { renderSide(); draw(); });
})();
