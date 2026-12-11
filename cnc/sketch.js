/* sketch.js — parametric 2D sketch, as in Fusion / SolidWorks / SolidCraft.
   Geometry:  points { id: {x, y} } · entities: line {a,b} · arc {c,a,b} (counter-clockwise a→b) · circle {c, r} · point {p}
              any entity may be construction (cons: true) — it guides but is not cut.
   Coincident = shared point ids (merge). Other constraints and dimensions live in sk.cons:
     h, v (line or two points) · par · perp · col (collinear) · eq · tan · mid (point at middle of line) · on (point on curve)
     sym (two points symmetric about a line) · fix (point) ·
     dimensions: dist {p1,p2,dir:'a'|'h'|'v',s} · dpl {p,e,s} (point–line) · dll {e1,e2,s} (parallel lines)
                 ang {e1,e2,f1,f2,s} (degrees) · angx {e,s} (line to X axis, degrees) · rad {e} · dia {e}
     a dimension can be driven (reference only, shown in brackets).
   The solver moves as little geometry as possible (weighted minimum-norm Newton), dragging keeps constraints,
   analyse() tells which points are still free (blue) and which are fully defined, profiles() finds the closed
   regions to cut or extrude. Pure functions, no DOM. */
(function (root) {
  const SK = {};
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (a) => Math.hypot(a[0], a[1]);
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const TAU = Math.PI * 2, D2R = Math.PI / 180;
  SK.DIMS = new Set(['dist', 'dpl', 'dll', 'ang', 'angx', 'rad', 'dia']);

  /* ---------- building ---------- */
  SK.empty = () => ({ pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 });
  const nid = (sk, pre) => pre + (++sk.n).toString(36);
  SK.addPt = (sk, x, y) => { const id = nid(sk, 'p'); sk.pts[id] = { x, y }; return id; };
  SK.addEnt = (sk, e) => { e.id = nid(sk, 'e'); sk.ents.push(e); return e; };
  SK.addCon = (sk, c) => { c.id = nid(sk, 'k'); sk.cons.push(c); return c; };
  SK.line = (sk, a, b, cons) => SK.addEnt(sk, { t: 'line', a, b, cons: !!cons });
  SK.circle = (sk, c, r, cons) => SK.addEnt(sk, { t: 'circle', c, r, cons: !!cons });
  SK.arc = (sk, c, a, b, cons) => SK.addEnt(sk, { t: 'arc', c, a, b, cons: !!cons });
  SK.index = (sk) => { const E = new Map(); for (const e of sk.ents) E.set(e.id, e); return E; };
  SK.P = (sk, id) => { const p = sk.pts[id]; return p ? [p.x, p.y] : null; };
  SK.entPts = (e) => (e.t === 'line' ? [e.a, e.b] : e.t === 'arc' ? [e.c, e.a, e.b] : e.t === 'circle' ? [e.c] : [e.p]);
  SK.fixed = (sk) => { const f = new Set(['O']); for (const c of sk.cons) if (c.t === 'fix') f.add(c.p); return f; };
  // keep point `keep`, drop `drop` (coincident). Removes what becomes degenerate.
  SK.merge = function (sk, keep, drop) {
    if (keep === drop || !sk.pts[drop] || !sk.pts[keep]) return;
    if (drop === 'O') { [keep, drop] = [drop, keep]; }
    const rp = (o, ks) => { for (const k of ks) if (o[k] === drop) o[k] = keep; };
    for (const e of sk.ents) rp(e, ['a', 'b', 'c', 'p']);
    for (const c of sk.cons) rp(c, ['p', 'p1', 'p2']);
    delete sk.pts[drop];
    SK.clean(sk);
  };
  // drop degenerate entities and constraints that point at missing things, and unused points
  SK.clean = function (sk) {
    sk.ents = sk.ents.filter((e) => SK.entPts(e).every((p) => sk.pts[p]) && !(e.t === 'line' && e.a === e.b) && !(e.t === 'arc' && (e.a === e.b || e.c === e.a || e.c === e.b)));
    const E = SK.index(sk), okE = (id) => !id || E.has(id), okP = (id) => !id || !!sk.pts[id];
    sk.cons = sk.cons.filter((c) => okE(c.e) && okE(c.e1) && okE(c.e2) && okP(c.p) && okP(c.p1) && okP(c.p2) && !(c.p1 && c.p1 === c.p2) && !(c.e1 && c.e1 === c.e2) && !(c.t === 'on' && c.e && SK.entPts(E.get(c.e)).includes(c.p) && E.get(c.e).t !== 'circle'));
    const used = new Set(['O']);
    for (const e of sk.ents) for (const p of SK.entPts(e)) used.add(p);
    for (const c of sk.cons) for (const k of ['p', 'p1', 'p2']) if (c[k]) used.add(c[k]);
    for (const id of Object.keys(sk.pts)) if (!used.has(id)) delete sk.pts[id];
  };
  SK.remove = function (sk, ids) { // entities and constraints by id
    const s = new Set(ids);
    sk.ents = sk.ents.filter((e) => !s.has(e.id)); sk.cons = sk.cons.filter((c) => !s.has(c.id));
    for (const id of ids) if (sk.pts[id] && id !== 'O') { sk.ents = sk.ents.filter((e) => !SK.entPts(e).includes(id)); delete sk.pts[id]; }
    SK.clean(sk);
  };

  /* ---------- geometry of the current state ---------- */
  SK.radius = (sk, e) => (e.t === 'circle' ? e.r : e.t === 'arc' ? len(sub(SK.P(sk, e.a), SK.P(sk, e.c))) : 0);
  SK.arcSweep = (c, a, b) => { let s = Math.atan2(b[1] - c[1], b[0] - c[0]) - Math.atan2(a[1] - c[1], a[0] - c[0]); while (s <= 1e-12) s += TAU; while (s > TAU) s -= TAU; return s; };
  SK.arcMid = (sk, e) => { const c = SK.P(sk, e.c), a = SK.P(sk, e.a), b = SK.P(sk, e.b), r = len(sub(a, c)), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]) + SK.arcSweep(c, a, b) / 2; return [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)]; };

  /* ---------- residuals ---------- */
  // ctx: P(pid) → [x,y], R(e) → radius. Each builder returns [fn, ...] using ctx; deps lists point/entity ids touched.
  function resOf(c, E) {
    const L = (id) => E.get(id), out = [];
    const dirOf = (x, e) => sub(x.P(e.b), x.P(e.a));
    const unit = (d) => { const l = len(d) || 1e-12; return [d[0] / l, d[1] / l]; };
    const pts = [], ents = [];
    const usePt = (p) => p && pts.push(p), useE = (id) => { const e = L(id); if (!e) return; ents.push(e); SK.entPts(e).forEach(usePt); };
    switch (c.t) {
      case 'h': case 'v': {
        const k = c.t === 'h' ? 1 : 0;
        if (c.e) { useE(c.e); const e = L(c.e); out.push((x) => x.P(e.b)[k] - x.P(e.a)[k]); }
        else { usePt(c.p1); usePt(c.p2); out.push((x) => x.P(c.p2)[k] - x.P(c.p1)[k]); }
        break;
      }
      case 'par': case 'perp': case 'col': {
        useE(c.e1); useE(c.e2); const e1 = L(c.e1), e2 = L(c.e2);
        if (c.t === 'perp') out.push((x) => dot(unit(dirOf(x, e1)), unit(dirOf(x, e2))));
        else out.push((x) => cross(unit(dirOf(x, e1)), unit(dirOf(x, e2))));
        if (c.t === 'col') out.push((x) => cross(sub(x.P(e2.a), x.P(e1.a)), unit(dirOf(x, e1))));
        break;
      }
      case 'eq': {
        useE(c.e1); useE(c.e2); const e1 = L(c.e1), e2 = L(c.e2);
        const size = (x, e) => (e.t === 'line' ? len(dirOf(x, e)) : x.R(e));
        out.push((x) => size(x, e1) - size(x, e2));
        break;
      }
      case 'tan': {
        useE(c.e1); useE(c.e2); let e1 = L(c.e1), e2 = L(c.e2);
        if (e1.t !== 'line' && e2.t === 'line') [e1, e2] = [e2, e1];
        const shared = (A, B) => { const pa = SK.entPts(A).slice(A.t === 'arc' ? 1 : 0), pb = SK.entPts(B).slice(B.t === 'arc' ? 1 : 0); return pa.find((p) => pb.includes(p)); };
        const sh = e1.t !== 'circle' && e2.t !== 'circle' ? shared(e1, e2) : null;
        if (e1.t === 'line') {
          if (sh) out.push((x) => dot(unit(dirOf(x, e1)), unit(sub(x.P(sh), x.P(e2.c)))));
          else out.push((x) => Math.abs(cross(sub(x.P(e2.c), x.P(e1.a)), unit(dirOf(x, e1)))) - x.R(e2));
        } else {
          if (sh) out.push((x) => cross(unit(sub(x.P(sh), x.P(e1.c))), unit(sub(x.P(sh), x.P(e2.c)))));
          else out.push((x) => len(sub(x.P(e1.c), x.P(e2.c))) - (c.inner ? Math.abs(x.R(e1) - x.R(e2)) : x.R(e1) + x.R(e2)));
        }
        break;
      }
      case 'mid': { usePt(c.p); useE(c.e); const e = L(c.e); out.push((x) => x.P(c.p)[0] - (x.P(e.a)[0] + x.P(e.b)[0]) / 2, (x) => x.P(c.p)[1] - (x.P(e.a)[1] + x.P(e.b)[1]) / 2); break; }
      case 'on': {
        usePt(c.p); useE(c.e); const e = L(c.e);
        if (e.t === 'line') out.push((x) => cross(sub(x.P(c.p), x.P(e.a)), unit(dirOf(x, e))));
        else out.push((x) => len(sub(x.P(c.p), x.P(e.c))) - x.R(e));
        break;
      }
      case 'sym': {
        usePt(c.p1); usePt(c.p2); useE(c.e); const e = L(c.e);
        out.push((x) => { const m = [(x.P(c.p1)[0] + x.P(c.p2)[0]) / 2, (x.P(c.p1)[1] + x.P(c.p2)[1]) / 2]; return cross(sub(m, x.P(e.a)), unit(dirOf(x, e))); },
          (x) => dot(sub(x.P(c.p2), x.P(c.p1)), unit(dirOf(x, e))));
        break;
      }
      case 'dist': {
        usePt(c.p1); usePt(c.p2);
        if (c.dir === 'h') out.push((x) => (c.s || 1) * (x.P(c.p2)[0] - x.P(c.p1)[0]) - c.v);
        else if (c.dir === 'v') out.push((x) => (c.s || 1) * (x.P(c.p2)[1] - x.P(c.p1)[1]) - c.v);
        else out.push((x) => len(sub(x.P(c.p2), x.P(c.p1))) - c.v);
        break;
      }
      case 'dpl': { usePt(c.p); useE(c.e); const e = L(c.e); out.push((x) => (c.s || 1) * cross(sub(x.P(c.p), x.P(e.a)), unit(dirOf(x, e))) - c.v); break; }
      case 'dll': { useE(c.e1); useE(c.e2); const e1 = L(c.e1), e2 = L(c.e2); out.push((x) => { const m = [(x.P(e2.a)[0] + x.P(e2.b)[0]) / 2, (x.P(e2.a)[1] + x.P(e2.b)[1]) / 2]; return (c.s || 1) * cross(sub(m, x.P(e1.a)), unit(dirOf(x, e1))) - c.v; }); break; }
      case 'ang': {
        useE(c.e1); useE(c.e2); const e1 = L(c.e1), e2 = L(c.e2);
        out.push((x) => { const u = dirOf(x, e1).map((v) => v * (c.f1 || 1)), w = dirOf(x, e2).map((v) => v * (c.f2 || 1)); let a = Math.atan2(cross(u, w), dot(u, w)) * (c.s || 1); return wrap(a - c.v * D2R); });
        break;
      }
      case 'angx': { useE(c.e); const e = L(c.e); out.push((x) => { const d = dirOf(x, e); return wrap(Math.atan2(d[1], d[0]) * (c.s || 1) - c.v * D2R); }); break; }
      case 'rad': { useE(c.e); const e = L(c.e); out.push((x) => x.R(e) - c.v); break; }
      case 'dia': { useE(c.e); const e = L(c.e); out.push((x) => 2 * x.R(e) - c.v); break; }
    }
    return { fns: out, pts, ents };
  }
  const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

  /* ---------- the system: variables, residual rows, clusters ---------- */
  function system(sk, opts = {}) {
    const E = SK.index(sk), fixed = SK.fixed(sk), vars = [], vi = new Map(), X = [];
    const addVar = (key, val) => { if (!vi.has(key)) { vi.set(key, vars.length); vars.push(key); X.push(val); } return vi.get(key); };
    for (const [id, p] of Object.entries(sk.pts)) if (!fixed.has(id)) { addVar('x:' + id, p.x); addVar('y:' + id, p.y); }
    for (const e of sk.ents) if (e.t === 'circle') addVar('r:' + e.id, e.r);
    const ctx = (Xv) => {
      const o = {
        P: (id) => { const i = vi.get('x:' + id); if (i === undefined) { const p = sk.pts[id]; return [p.x, p.y]; } return [Xv[i], Xv[i + 1]]; },
        R: (e) => (e.t === 'circle' ? Xv[vi.get('r:' + e.id)] : len(sub(o.P(e.a), o.P(e.c))))
      };
      return o;
    };
    const rows = [];
    const depsOf = (pts, ents) => { const d = new Set(); for (const p of pts) { const i = vi.get('x:' + p); if (i !== undefined) { d.add(i); d.add(i + 1); } } for (const e of ents) if (e.t === 'circle') d.add(vi.get('r:' + e.id)); return [...d]; };
    for (const c of sk.cons) {
      if (c.t === 'fix' || c.driven || opts.skip === c.id) continue;
      const r = resOf(c, E); const deps = depsOf(r.pts, r.ents);
      for (const f of r.fns) rows.push({ f, deps, c: c.id });
    }
    for (const e of sk.ents) if (e.t === 'arc') rows.push({ f: (x) => len(sub(x.P(e.b), x.P(e.c))) - len(sub(x.P(e.a), x.P(e.c))), deps: depsOf([e.a, e.b, e.c], []), c: null });
    // opts.keep: hold radii and line directions where they are (a stiffer, more natural change), except opts.keep.except
    const K = opts.keep;
    if (K) for (const e of sk.ents) {
      if (K.except && K.except.has(e.id)) continue;
      if (K.r && e.t === 'arc') { const r0 = len(sub(SK.P(sk, e.a), SK.P(sk, e.c))); rows.push({ f: (x) => len(sub(x.P(e.a), x.P(e.c))) - r0, deps: depsOf([e.a, e.c], []), c: null }); }
      if (K.r && e.t === 'circle') { const r0 = e.r; rows.push({ f: (x) => x.R(e) - r0, deps: depsOf([], [e]), c: null }); }
      if (K.dir && e.t === 'line') { const d0 = sub(SK.P(sk, e.b), SK.P(sk, e.a)), l0 = len(d0) || 1, u0 = [d0[0] / l0, d0[1] / l0]; rows.push({ f: (x) => { const d = sub(x.P(e.b), x.P(e.a)), l = len(d) || 1e-12; return cross([d[0] / l, d[1] / l], u0); }, deps: depsOf([e.a, e.b], []), c: null }); }
    }
    return { E, vars, vi, X, rows, ctx, fixed };
  }
  function clusters(sys, extra) {
    const n = sys.vars.length, par = [...Array(n).keys()], find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    const join = (d) => { for (let k = 1; k < d.length; k++) par[find(d[k])] = find(d[0]); };
    for (const r of sys.rows) join(r.deps);
    if (extra) join(extra);
    const g = new Map();
    for (let i = 0; i < n; i++) { const k = find(i); if (!g.has(k)) g.set(k, { vars: [], rows: [] }); g.get(k).vars.push(i); }
    for (const r of sys.rows) if (r.deps.length) g.get(find(r.deps[0])).rows.push(r); else g.set('const' + Math.random(), { vars: [], rows: [r] });
    return [...g.values()];
  }
  // dense helpers
  function solveSym(A, b) { // Gaussian elimination with partial pivoting (A small, symmetric-ish)
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let k = 0; k < n; k++) {
      let p = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
      if (Math.abs(M[p][k]) < 1e-14) { M[p][k] = 1e-14; }
      [M[k], M[p]] = [M[p], M[k]];
      for (let i = k + 1; i < n; i++) { const f = M[i][k] / M[k][k]; if (!f) continue; for (let j = k; j <= n; j++) M[i][j] -= f * M[k][j]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
  }
  function jacobian(sys, rows, vars, X) {
    const col = new Map(vars.map((v, j) => [v, j])), J = rows.map(() => new Array(vars.length).fill(0));
    rows.forEach((r, i) => {
      for (const v of r.deps) {
        const j = col.get(v); if (j === undefined) continue;
        const h = 1e-7 * Math.max(1, Math.abs(X[v])), o = X[v];
        X[v] = o + h; const fp = r.f(sys.ctx(X)); X[v] = o - h; const fm = r.f(sys.ctx(X)); X[v] = o;
        J[i][j] = (fp - fm) / (2 * h);
      }
    });
    return J;
  }
  // Newton steps of minimum weighted change: δ = −W⁻¹Jᵀ (J W⁻¹ Jᵀ + μI)⁻¹ r
  function solveCluster(sys, cl, W, tol) {
    const X = sys.X, rows = cl.rows, vars = cl.vars;
    if (!rows.length) return true;
    const res = () => rows.map((r) => r.f(sys.ctx(X)));
    let r = res(), nr = Math.max(...r.map(Math.abs));
    for (let it = 0; it < 80 && nr > tol; it++) {
      const J = jacobian(sys, rows, vars, X), m = rows.length, n = vars.length;
      const A = []; for (let i = 0; i < m; i++) { A.push(new Array(m).fill(0)); }
      for (let i = 0; i < m; i++) for (let k = i; k < m; k++) { let s = 0; for (let j = 0; j < n; j++) if (J[i][j] && J[k][j]) s += (J[i][j] * J[k][j]) / W[vars[j]]; A[i][k] = A[k][i] = s; }
      for (let i = 0; i < m; i++) A[i][i] += 1e-10;
      const y = solveSym(A, r), d = new Array(n).fill(0);
      for (let j = 0; j < n; j++) { let s = 0; for (let i = 0; i < m; i++) s += J[i][j] * y[i]; d[j] = -s / W[vars[j]]; }
      const old = vars.map((v) => X[v]), n0 = r.reduce((s, v) => s + v * v, 0);
      let step = 1, ok = false;
      for (let ls = 0; ls < 12; ls++) {
        vars.forEach((v, j) => { X[v] = old[j] + step * d[j]; });
        const r2 = res(), n2 = r2.reduce((s, v) => s + v * v, 0);
        if (n2 < n0 || n2 < tol * tol) { r = r2; ok = true; break; }
        step /= 2;
      }
      if (!ok) { vars.forEach((v, j) => { X[v] = old[j] + d[j] * 1e-3; }); r = res(); }
      nr = Math.max(...r.map(Math.abs));
    }
    return nr <= tol * 10;
  }
  /* solve: opts.drag = { pid: [x,y] } targets for dragged points (they move as little as the constraints allow),
     opts.prefer = { pid: weight } heavier = moves less. Returns { ok }. On failure the sketch is left unchanged. */
  SK.solve = function (sk, opts = {}) {
    const sys = system(sk, opts), W = sys.vars.map(() => 1), keepX = sys.X.slice(), drag = [];
    for (const [pid, w] of Object.entries(opts.prefer || {})) { const i = sys.vi.get('x:' + pid); if (i !== undefined) { W[i] = W[i + 1] = w; } }
    for (const [pid, q] of Object.entries(opts.drag || {})) { const i = sys.vi.get('x:' + pid); if (i === undefined) continue; sys.X[i] = q[0]; sys.X[i + 1] = q[1]; W[i] = W[i + 1] = 1e4; drag.push(i, i + 1); }
    for (const [eid, r] of Object.entries(opts.dragR || {})) { const i = sys.vi.get('r:' + eid); if (i !== undefined) { sys.X[i] = r; W[i] = 1e4; } }
    const cls = clusters(sys, null);
    let ok = true;
    for (const cl of cls) if (!solveCluster(sys, cl, W, 1e-9)) ok = false;
    for (const e of sk.ents) if (e.t === 'circle' && !(sys.X[sys.vi.get('r:' + e.id)] > 1e-6)) ok = false;
    if (!ok && !opts.loose) { sys.X = keepX; return { ok: false }; }
    for (const [key, i] of sys.vi) { const [k, id] = [key[0], key.slice(2)]; if (k === 'x') sk.pts[id].x = sys.X[i]; else if (k === 'y') sk.pts[id].y = sys.X[i]; else { const e = sys.E.get(id); e.r = sys.X[i]; } }
    SK.measureDriven(sk);
    return { ok };
  };
  // rank of the rows' Jacobian (Gaussian elimination)
  function rankOf(J, tol = 1e-7) {
    const M = J.map((r) => r.slice()), m = M.length, n = m ? M[0].length : 0; let rank = 0; const pivCols = [];
    for (let c = 0; c < n && rank < m; c++) {
      let p = rank; for (let i = rank + 1; i < m; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
      if (Math.abs(M[p][c]) < tol) continue;
      [M[rank], M[p]] = [M[p], M[rank]];
      for (let i = 0; i < m; i++) if (i !== rank) { const f = M[i][c] / M[rank][c]; if (f) for (let j = c; j < n; j++) M[i][j] -= f * M[rank][j]; }
      pivCols.push(c); rank++;
    }
    return { rank, M: M.slice(0, rank), pivCols };
  }
  /* which variables are still free: null space of the Jacobian. Returns { free:Set('x:pid'|'y:pid'|'r:eid'), dof } */
  SK.analyse = function (sk) {
    const sys = system(sk), free = new Set(); let dof = 0;
    for (const cl of clusters(sys, null)) {
      const vars = cl.vars; if (!vars.length) continue;
      if (!cl.rows.length) { vars.forEach((v) => free.add(sys.vars[v])); dof += vars.length; continue; }
      const J = jacobian(sys, cl.rows, vars, sys.X), { rank, M, pivCols } = rankOf(J), n = vars.length;
      dof += n - rank;
      if (rank === n) continue;
      // null space from the reduced rows: free columns → basis vectors
      const piv = new Set(pivCols), freeCols = [...Array(n).keys()].filter((c) => !piv.has(c));
      const touched = new Set();
      for (const fc of freeCols) {
        touched.add(fc);
        M.forEach((row, ri) => { const pc = pivCols[ri]; if (Math.abs(row[fc] / row[pc]) > 1e-6) touched.add(pc); });
      }
      for (const c of touched) free.add(sys.vars[vars[c]]);
    }
    return { free, dof };
  };
  // would constraint c add a new condition? (false = redundant or conflicting at the current geometry)
  SK.adds = function (sk, c) {
    const tmp = JSON.parse(JSON.stringify(sk)); tmp.cons.push({ ...c, id: '__new', driven: false });
    const before = system(sk), after = system(tmp);
    const rk = (sys) => rankOf(jacobian(sys, sys.rows, [...Array(sys.vars.length).keys()], sys.X)).rank;
    const r0 = rk(before), r1 = rk(after);
    return r1 > r0; // says at least one new thing (a partly redundant one, like a midpoint on a point already on the line, is fine)
  };
  // current value of a dimension (driven ones show this; new ones start with it)
  SK.measure = function (sk, c) {
    const E = SK.index(sk), P = (id) => SK.P(sk, id), L = (id) => E.get(id);
    const dirOf = (e) => sub(P(e.b), P(e.a)), unit = (d) => { const l = len(d) || 1e-12; return [d[0] / l, d[1] / l]; };
    switch (c.t) {
      case 'dist': { const d = sub(P(c.p2), P(c.p1)); return c.dir === 'h' ? (c.s || 1) * d[0] : c.dir === 'v' ? (c.s || 1) * d[1] : len(d); }
      case 'dpl': { const e = L(c.e); return (c.s || 1) * cross(sub(P(c.p), P(e.a)), unit(dirOf(e))); }
      case 'dll': { const e1 = L(c.e1), e2 = L(c.e2), m = [(P(e2.a)[0] + P(e2.b)[0]) / 2, (P(e2.a)[1] + P(e2.b)[1]) / 2]; return (c.s || 1) * cross(sub(m, P(e1.a)), unit(dirOf(e1))); }
      case 'ang': { const u = dirOf(L(c.e1)).map((v) => v * (c.f1 || 1)), w = dirOf(L(c.e2)).map((v) => v * (c.f2 || 1)); return (Math.atan2(cross(u, w), dot(u, w)) * (c.s || 1)) / D2R; }
      case 'angx': { const d = dirOf(L(c.e)); return (Math.atan2(d[1], d[0]) * (c.s || 1)) / D2R; }
      case 'rad': return SK.radius(sk, L(c.e));
      case 'dia': return 2 * SK.radius(sk, L(c.e));
    }
    return 0;
  };
  SK.measureDriven = (sk) => { for (const c of sk.cons) if (c.driven && SK.DIMS.has(c.t)) c.v = SK.measure(sk, c); };

  /* ---------- profiles: the closed regions (faces) formed by the curves, like Fusion's sketch profiles ----------
     Curves are split where they cross or touch (T-junctions, crossings), then the faces of that planar graph
     are traced. Each face keeps a stable key: the curves it uses and their direction, so a dimension change
     keeps the same key (toolpaths and bodies stay attached). */
  SK.curves = function (sk, all) {
    const out = [];
    for (const e of sk.ents) {
      if (e.cons && !all) continue;
      if (e.t === 'line') out.push({ e, k: 'line', p0: SK.P(sk, e.a), p1: SK.P(sk, e.b) });
      else if (e.t === 'arc') { const c = SK.P(sk, e.c), a = SK.P(sk, e.a), b = SK.P(sk, e.b); out.push({ e, k: 'arc', c, r: len(sub(a, c)), a0: Math.atan2(a[1] - c[1], a[0] - c[0]), sw: SK.arcSweep(c, a, b), pa: a, pb: b }); }
      else if (e.t === 'circle') out.push({ e, k: 'arc', c: SK.P(sk, e.c), r: e.r, a0: 0, sw: TAU, full: true });
    }
    for (const c of out) c.bb = c.k === 'line' ? [Math.min(c.p0[0], c.p1[0]), Math.min(c.p0[1], c.p1[1]), Math.max(c.p0[0], c.p1[0]), Math.max(c.p0[1], c.p1[1])] : [c.c[0] - c.r, c.c[1] - c.r, c.c[0] + c.r, c.c[1] + c.r];
    return out;
  };
  SK.curveAt = (c, t) => (c.k === 'line' ? [c.p0[0] + (c.p1[0] - c.p0[0]) * t, c.p0[1] + (c.p1[1] - c.p0[1]) * t] : [c.c[0] + c.r * Math.cos(c.a0 + c.sw * t), c.c[1] + c.r * Math.sin(c.a0 + c.sw * t)]);
  SK.curveLen = (c) => (c.k === 'line' ? len(sub(c.p1, c.p0)) : c.r * c.sw);
  // parameter of a point on an arc (0..1 along its sweep), or null when outside
  const arcParam = (c, p, tol) => { let a = Math.atan2(p[1] - c.c[1], p[0] - c.c[0]) - c.a0; while (a < 0) a += TAU; while (a >= TAU) a -= TAU; if (c.full) return a / TAU; const t = a / c.sw, tt = (a - TAU) / c.sw; if (t <= 1 + tol) return Math.min(1, t); if (tt >= -tol) return 0; return null; };
  // where two curves meet: [{p, t1, t2}]
  SK.meet = function (c1, c2, tolLen = 1e-6) {
    const out = [], b1 = c1.bb, b2 = c2.bb, m = 1e-4;
    if (b1[0] > b2[2] + m || b2[0] > b1[2] + m || b1[1] > b2[3] + m || b2[1] > b1[3] + m) return out;
    if (c1.k === 'arc' && c2.k === 'line') return SK.meet(c2, c1, tolLen).map((o) => ({ p: o.p, t1: o.t2, t2: o.t1 }));
    const tl = (c) => tolLen / Math.max(1e-9, SK.curveLen(c));
    if (c1.k === 'line' && c2.k === 'line') {
      const d1 = sub(c1.p1, c1.p0), d2 = sub(c2.p1, c2.p0), den = cross(d1, d2);
      if (Math.abs(den) < 1e-12 * len(d1) * len(d2)) { // parallel: touching ends of collinear lines
        for (const [p, a, b] of [[c1.p0, 0, null], [c1.p1, 1, null], [c2.p0, null, 0], [c2.p1, null, 1]]) {
          const t1 = a !== null ? a : dot(sub(p, c1.p0), d1) / dot(d1, d1), t2 = b !== null ? b : dot(sub(p, c2.p0), d2) / dot(d2, d2);
          const q1 = SK.curveAt(c1, t1), q2 = SK.curveAt(c2, t2);
          if (t1 >= -tl(c1) && t1 <= 1 + tl(c1) && t2 >= -tl(c2) && t2 <= 1 + tl(c2) && len(sub(q1, q2)) < tolLen * 10) out.push({ p, t1: Math.max(0, Math.min(1, t1)), t2: Math.max(0, Math.min(1, t2)) });
        }
        return out;
      }
      const w = sub(c2.p0, c1.p0), t = cross(w, d2) / den, u = cross(w, d1) / den;
      if (t >= -tl(c1) && t <= 1 + tl(c1) && u >= -tl(c2) && u <= 1 + tl(c2)) out.push({ p: SK.curveAt(c1, Math.max(0, Math.min(1, t))), t1: Math.max(0, Math.min(1, t)), t2: Math.max(0, Math.min(1, u)) });
      return out;
    }
    if (c1.k === 'line') {
      const d = sub(c1.p1, c1.p0), f = sub(c1.p0, c2.c), A = dot(d, d), B = 2 * dot(f, d), Cc = dot(f, f) - c2.r * c2.r;
      let disc = B * B - 4 * A * Cc; const dl = Math.sqrt(A);
      if (disc < 0) { const dmin = Math.abs(cross(f, d)) / dl; if (dmin - c2.r > tolLen) return out; disc = 0; }
      const sq = Math.sqrt(disc), ts = disc === 0 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
      for (const t of ts) { if (t < -tl(c1) || t > 1 + tl(c1)) continue; const tc = Math.max(0, Math.min(1, t)), p = SK.curveAt(c1, tc), u = arcParam(c2, p, tl(c2)); if (u !== null) out.push({ p, t1: tc, t2: u }); }
      return out;
    }
    const d = len(sub(c2.c, c1.c));
    if (d < 1e-12) return out;
    if (d > c1.r + c2.r + tolLen || d < Math.abs(c1.r - c2.r) - tolLen) return out;
    const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, c1.r * c1.r - a * a)), ux = (c2.c[0] - c1.c[0]) / d, uy = (c2.c[1] - c1.c[1]) / d;
    const m0 = [c1.c[0] + a * ux, c1.c[1] + a * uy], ps = h < tolLen ? [m0] : [[m0[0] - h * uy, m0[1] + h * ux], [m0[0] + h * uy, m0[1] - h * ux]];
    for (const p of ps) { const t1 = arcParam(c1, p, tl(c1)), t2 = arcParam(c2, p, tl(c2)); if (t1 !== null && t2 !== null) out.push({ p, t1, t2 }); }
    return out;
  };
  SK.profiles = function (sk) {
    const CV = SK.curves(sk), out = { loops: [], open: [] }, TOL = 1e-5;
    // split parameters of every curve
    const cuts = CV.map((c) => (c.full ? [] : [0, 1]));
    for (let i = 0; i < CV.length; i++) for (let j = i + 1; j < CV.length; j++) for (const m of SK.meet(CV[i], CV[j])) { cuts[i].push(m.t1); cuts[j].push(m.t2); }
    // vertices: points closer than TOL are one
    const V = [], cell = new Map(), ck = (x, y) => Math.round(x / 1e-3) + ',' + Math.round(y / 1e-3);
    const vtx = (p) => {
      const gx = Math.round(p[0] / 1e-3), gy = Math.round(p[1] / 1e-3);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = cell.get((gx + dx) + ',' + (gy + dy)); if (l) for (const k of l) if (len(sub(V[k], p)) < TOL) return k; }
      const k = V.length; V.push(p); const key = ck(p[0], p[1]); if (!cell.has(key)) cell.set(key, []); cell.get(key).push(k); return k;
    };
    const H = [], lone = [];
    CV.forEach((c, i) => {
      let ts = [...new Set(cuts[i].map((t) => Math.round(t * 1e9) / 1e9))].sort((a, b) => a - b);
      const L = SK.curveLen(c), uniq = [];
      for (const t of ts) if (!uniq.length || (t - uniq[uniq.length - 1]) * L > TOL) uniq.push(t);
      ts = uniq;
      if (c.full) {
        if (ts.length && (1 + ts[0] - ts[ts.length - 1]) * L <= TOL) ts.pop();
        if (!ts.length) { lone.push(c); return; }
        ts.push(ts[0] + 1);
      }
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k], t1 = ts[k + 1];
        const p0 = c.k === 'line' && t0 === 0 ? c.p0 : c.k === 'arc' && !c.full && t0 === 0 ? c.pa : SK.curveAt(c, t0);
        const p1 = c.k === 'line' && t1 === 1 ? c.p1 : c.k === 'arc' && !c.full && t1 === 1 ? c.pb : SK.curveAt(c, t1);
        const u = vtx(p0), v = vtx(p1); if (u === v && !c.full) continue;
        if (c.k === 'line') { const d = sub(p1, p0), a = Math.atan2(d[1], d[0]); H.push({ e: c.e, u, v, ang: a, k: 0, bulge: 0, dir: '+' }, { e: c.e, u: v, v: u, ang: Math.atan2(-d[1], -d[0]), k: 0, bulge: 0, dir: '-' }); }
        else { const s = c.sw * (t1 - t0), A0 = c.a0 + c.sw * t0, A1 = A0 + s, bl = Math.tan(s / 4), nrm = (a) => Math.atan2(Math.sin(a), Math.cos(a)); H.push({ e: c.e, u, v, ang: nrm(A0 + Math.PI / 2), k: 1 / c.r, bulge: bl, dir: '+' }, { e: c.e, u: v, v: u, ang: nrm(A1 - Math.PI / 2), k: -1 / c.r, bulge: -bl, dir: '-' }); }
      }
    });
    H.forEach((h, i) => { h.i = i; h.twin = i ^ 1; });
    const outAt = new Map();
    for (const h of H) { if (!outAt.has(h.u)) outAt.set(h.u, []); outAt.get(h.u).push(h); }
    for (const l of outAt.values()) l.sort((a, b) => (Math.abs(a.ang - b.ang) > 1e-9 ? a.ang - b.ang : a.k - b.k));
    const next = (h) => { const l = outAt.get(h.v), k = l.indexOf(H[h.twin]); return l[(k - 1 + l.length) % l.length]; };
    const seen = new Set(), inFace = new Set(), keys = new Map();
    for (const h0 of H) {
      if (seen.has(h0.i)) continue;
      let loop = [], h = h0, guard = 0;
      while (!seen.has(h.i) && guard++ < 100000) { seen.add(h.i); loop.push(h); h = next(h); }
      if (h !== h0) continue;
      let changed = true;
      while (changed && loop.length > 1) { changed = false; for (let i = 0; i < loop.length; i++) { const j = (i + 1) % loop.length; if (loop[j].i === loop[i].twin) { if (j > i) loop.splice(i, 2); else { loop.splice(i, 1); loop.splice(0, 1); } changed = true; break; } } }
      if (!loop.length) continue;
      const pts = loop.map((x) => V[x.u]), b = loop.map((x) => x.bulge);
      let A = 0;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += (p[0] * q[1] - q[0] * p[1]) / 2; const bl = b[i]; if (bl) { const ch = len(sub(q, p)), sw = 4 * Math.atan(bl), r = ch / (2 * Math.abs(Math.sin(sw / 2)) || 1); A += Math.sign(bl) * (r * r * (Math.abs(sw) - Math.sin(Math.abs(sw)))) / 2; if (!ch) A += Math.sign(bl) * Math.PI * r * r; } }
      if (A <= 1e-6) continue;
      const ids = [...new Set(loop.map((x) => x.e.id))].sort();
      let key = [...new Set(loop.map((x) => x.e.id + x.dir))].sort().join(',');
      const n = keys.get(key) || 0; keys.set(key, n + 1); if (n) key += '#' + n;
      loop.forEach((x) => inFace.add(x.e.id));
      out.loops.push({ key, ents: ids, pts, b, area: A });
    }
    for (const c of lone) out.loops.push({ key: c.e.id, ents: [c.e.id], circle: { cx: c.c[0], cy: c.c[1], r: c.r }, area: Math.PI * c.r * c.r });
    for (const c of CV) if (!c.full && !inFace.has(c.e.id)) out.open.push(c.e.id);
    return out;
  };
  // copy entities (and the constraints that only use them) — returns the id maps
  SK.copyEnts = function (sk, eids) {
    const E = SK.index(sk), set = new Set(eids), pm = new Map(), em = new Map();
    const P = (id) => { if (!pm.has(id)) { const p = sk.pts[id]; pm.set(id, SK.addPt(sk, p.x, p.y)); } return pm.get(id); };
    for (const id of eids) { const e = E.get(id); if (!e) continue; const o = JSON.parse(JSON.stringify(e)); for (const k of ['a', 'b', 'c', 'p']) if (o[k]) o[k] = P(o[k]); SK.addEnt(sk, o); em.set(id, o.id); }
    for (const c of sk.cons.slice()) {
      const es = ['e', 'e1', 'e2'].map((k) => c[k]).filter(Boolean), ps = ['p', 'p1', 'p2'].map((k) => c[k]).filter(Boolean);
      if (c.t === 'fix' || !es.every((x) => set.has(x)) || !ps.every((x) => pm.has(x))) continue;
      if (!es.length && !ps.length) continue;
      const o = JSON.parse(JSON.stringify(c)); delete o.name; for (const k of ['e', 'e1', 'e2']) if (o[k]) o[k] = em.get(o[k]); for (const k of ['p', 'p1', 'p2']) if (o[k]) o[k] = pm.get(o[k]);
      SK.addCon(sk, o);
    }
    return { pm, em };
  };
  // a short stable id for a set of entity ids
  SK.hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

  root.SK = SK;
  if (typeof module !== 'undefined') module.exports = SK;
})(typeof window !== 'undefined' ? window : globalThis);
