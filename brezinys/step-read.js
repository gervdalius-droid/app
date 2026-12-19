/* =====================================================================
   Dėdės Baldai · STEP reader (browser, no SolidWorks, no install)
   ---------------------------------------------------------------------
   Reads a SolidWorks STEP AP214 / AP203 / AP242 assembly in plain JS:
   the product tree (assembly → sub-assembly → part), every solid's name,
   path and its box in the STEP's own coordinates (mm) — the same
   coordinates the DB_STEP macro writes in panels.txt and the drawings
   program (db_drawings) uses, so a panel is found by its place.

   DBStep.read(text) → { root, unit, solids:[{i, name, path:[assembly names], pid, bb:[x0,y0,z0,x1,y1,z1], verts}], warnings }
   Works in Node too (tests): module.exports = DBStep.
   ===================================================================== */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ 1. Part 21 text → entities */
  function Ref(n) { this.r = n; }
  function decodeStr(s) {
    // \X2\00e9\X0\ (UTF-16 hex), \X\hh (latin-1), \S\c, '' → '
    s = s.replace(/''/g, "'");
    s = s.replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (m, h) => { let o = ''; for (let k = 0; k + 4 <= h.length; k += 4) o += String.fromCharCode(parseInt(h.substr(k, 4), 16)); return o; });
    s = s.replace(/\\X4\\([0-9A-Fa-f]+)\\X0\\/g, (m, h) => { let o = ''; for (let k = 0; k + 8 <= h.length; k += 8) o += String.fromCodePoint(parseInt(h.substr(k, 8), 16)); return o; });
    s = s.replace(/\\X\\([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
    s = s.replace(/\\S\\(.)/g, (m, c) => String.fromCharCode(c.charCodeAt(0) + 128));
    return s;
  }
  /* parse "TYPE ( args ) " or "( TYPE(args) TYPE(args) )" */
  function parseEntity(src) {
    let i = 0; const n = src.length;
    const ws = () => { while (i < n && src.charCodeAt(i) <= 32) i++; };
    function value() {
      ws(); const c = src[i];
      if (c === '(') { i++; const out = []; ws(); if (src[i] === ')') { i++; return out; }
        for (;;) { out.push(value()); ws(); if (src[i] === ',') { i++; continue; } if (src[i] === ')') { i++; return out; } throw new Error('bad list at ' + i); } }
      if (c === "'") { let j = i + 1, s = ''; for (;;) { const k = src.indexOf("'", j); if (k < 0) throw new Error('string'); if (src[k + 1] === "'") { s += src.slice(j, k) + "''"; j = k + 2; continue; } s += src.slice(j, k); i = k + 1; return decodeStr(s); } }
      if (c === '#') { let j = i + 1; while (j < n && src.charCodeAt(j) >= 48 && src.charCodeAt(j) <= 57) j++; const r = new Ref(+src.slice(i + 1, j)); i = j; return r; }
      if (c === '.') { const k = src.indexOf('.', i + 1); const e = src.slice(i + 1, k); i = k + 1; return { e }; }
      if (c === '$') { i++; return null; }
      if (c === '*') { i++; return '*'; }
      if (c === '"') { const k = src.indexOf('"', i + 1); i = k + 1; return null; }   // binary
      // number or typed parameter TYPE(...)
      let j = i; while (j < n && /[A-Za-z0-9_+\-.eE]/.test(src[j])) j++;
      const tok = src.slice(i, j); i = j; ws();
      if (/^[A-Za-z_]/.test(tok)) { if (src[i] === '(') { const a = value(); return { t: tok.toUpperCase(), a }; } return { e: tok }; }
      return +tok;
    }
    ws();
    if (src[i] === '(') {        // complex entity
      i++; const parts = {};
      for (;;) { ws(); if (src[i] === ')') { i++; break; }
        let j = i; while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
        const t = src.slice(i, j).toUpperCase(); i = j; ws(); const a = value(); parts[t] = a; }
      return { t: 'COMPLEX', parts };
    }
    let j = i; while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
    const t = src.slice(i, j).toUpperCase(); i = j; ws();
    const a = src[i] === '(' ? value() : [];
    return { t, a };
  }
  /* the DATA section → Map id → {t, a | parts}; only the record text is kept for types we never need */
  const NEED = new Set(['PRODUCT', 'PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE', 'PRODUCT_DEFINITION',
    'PRODUCT_DEFINITION_SHAPE', 'SHAPE_DEFINITION_REPRESENTATION', 'SHAPE_REPRESENTATION', 'ADVANCED_BREP_SHAPE_REPRESENTATION',
    'MANIFOLD_SURFACE_SHAPE_REPRESENTATION', 'FACETED_BREP_SHAPE_REPRESENTATION', 'SHAPE_REPRESENTATION_RELATIONSHIP',
    'NEXT_ASSEMBLY_USAGE_OCCURRENCE', 'CONTEXT_DEPENDENT_SHAPE_REPRESENTATION', 'ITEM_DEFINED_TRANSFORMATION', 'AXIS2_PLACEMENT_3D',
    'CARTESIAN_POINT', 'DIRECTION', 'MANIFOLD_SOLID_BREP', 'BREP_WITH_VOIDS', 'FACETED_BREP', 'CLOSED_SHELL', 'OPEN_SHELL',
    'ORIENTED_CLOSED_SHELL', 'SHELL_BASED_SURFACE_MODEL', 'ADVANCED_FACE', 'FACE_SURFACE', 'FACE_BOUND', 'FACE_OUTER_BOUND', 'EDGE_LOOP',
    'VERTEX_LOOP', 'POLY_LOOP', 'ORIENTED_EDGE', 'EDGE_CURVE', 'VERTEX_POINT', 'MAPPED_ITEM', 'REPRESENTATION_MAP', 'CIRCLE', 'COMPLEX',
    'B_SPLINE_CURVE_WITH_KNOTS', 'ELLIPSE', 'SURFACE_CURVE', 'SEAM_CURVE']);
  function entities(text) {
    const start = text.indexOf('DATA;');
    if (start < 0) throw new Error('Ne STEP failas (nėra DATA sekcijos)');
    const E = new Map();
    let end = text.indexOf('ENDSEC', start); if (end < 0) end = text.length;
    let i = start + 5;
    while (i < end) {
      const h = text.indexOf('#', i); if (h < 0 || h >= end) break;
      // the record ends at the next ';' outside a string ('' inside a string toggles twice)
      let j = h, inStr = false;
      for (; j < text.length; j++) { const c = text.charCodeAt(j); if (c === 39) inStr = !inStr; else if (c === 59 && !inStr) break; }
      const rec = text.slice(h, j); i = j + 1;
      if (j > end) end = text.indexOf('ENDSEC', j) < 0 ? text.length : text.indexOf('ENDSEC', j);   // an ENDSEC inside a string
      const eq = rec.indexOf('='); if (eq < 0) continue;
      const id = +rec.slice(1, eq); if (!isFinite(id)) continue;
      const body = rec.slice(eq + 1);
      const m = /^\s*([A-Za-z0-9_]+|\()/.exec(body); if (!m) continue;
      const t = m[1] === '(' ? 'COMPLEX' : m[1].toUpperCase();
      if (!NEED.has(t)) continue;
      try { E.set(id, parseEntity(body)); } catch (e) { /* a record we cannot read: skipped */ }
    }
    return E;
  }

  /* ------------------------------------------------------------------ 2. small vector maths (4×3 affine) */
  const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];      // [r00 r01 r02 r10 r11 r12 r20 r21 r22 tx ty tz], columns = axes
  function mul(A, B) {      // A∘B
    const r = new Array(12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    for (let i = 0; i < 3; i++) r[9 + i] = A[i * 3] * B[9] + A[i * 3 + 1] * B[10] + A[i * 3 + 2] * B[11] + A[9 + i];
    return r;
  }
  function inv(A) {         // rigid: transpose the rotation
    const r = [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8], 0, 0, 0];
    for (let i = 0; i < 3; i++) r[9 + i] = -(r[i * 3] * A[9] + r[i * 3 + 1] * A[10] + r[i * 3 + 2] * A[11]);
    return r;
  }
  const app = (A, p) => [A[0] * p[0] + A[1] * p[1] + A[2] * p[2] + A[9], A[3] * p[0] + A[4] * p[1] + A[5] * p[2] + A[10], A[6] * p[0] + A[7] * p[1] + A[8] * p[2] + A[11]];
  const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  /* ------------------------------------------------------------------ 3. the model */
  function read(text) {
    const E = entities(text), warnings = [];
    const get = r => (r instanceof Ref ? E.get(r.r) : null);
    const idOf = r => (r instanceof Ref ? r.r : null);
    const byType = {};
    E.forEach((e, id) => {
      if (e.t === 'COMPLEX') { Object.keys(e.parts).forEach(t => { (byType[t] = byType[t] || []).push(id); }); }
      else (byType[e.t] = byType[e.t] || []).push(id);
    });
    const all = t => byType[t] || [];
    const args = (id, t) => { const e = E.get(id); if (!e) return null; return e.t === 'COMPLEX' ? e.parts[t] || null : e.a; };

    // unit: mm unless the length unit says metre / inch
    let scale = 1;
    all('LENGTH_UNIT').forEach(id => { const e = E.get(id); if (!e || e.t !== 'COMPLEX') return;
      const si = e.parts.SI_UNIT; if (si) { const pre = si[0] && si[0].e; scale = pre === 'MILLI' ? 1 : pre === 'CENTI' ? 10 : pre ? 1 : 1000; }
      if (e.parts.CONVERSION_BASED_UNIT) { const nm = String(e.parts.CONVERSION_BASED_UNIT[0] || '').toUpperCase(); if (/INCH/.test(nm)) scale = 25.4; if (/FOOT/.test(nm)) scale = 304.8; } });

    const point = r => { const e = get(r); return e && e.t === 'CARTESIAN_POINT' ? e.a[1].map(v => v * scale) : [0, 0, 0]; };
    const dir = (r, d) => { const e = get(r); return e && e.t === 'DIRECTION' ? nrm(e.a[1]) : d; };
    function place(r) {      // AXIS2_PLACEMENT_3D → matrix (local → parent)
      const e = get(r); if (!e || e.t !== 'AXIS2_PLACEMENT_3D') return I3();
      const o = point(e.a[1]); const z = dir(e.a[2], [0, 0, 1]); let x = dir(e.a[3], null);
      if (!x) x = Math.abs(z[0]) < 0.9 ? nrm(cross([0, 1, 0], z)) : nrm(cross(z, [0, 0, 1]));
      x = nrm([x[0] - z[0] * (x[0] * z[0] + x[1] * z[1] + x[2] * z[2]), x[1] - z[1] * (x[0] * z[0] + x[1] * z[1] + x[2] * z[2]), x[2] - z[2] * (x[0] * z[0] + x[1] * z[1] + x[2] * z[2])]);
      const y = cross(z, x);
      return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2], o[0], o[1], o[2]];
    }

    // products
    const pdName = {}, pdOfProduct = {};
    all('PRODUCT_DEFINITION').forEach(id => {
      const a = args(id, 'PRODUCT_DEFINITION'); const f = get(a[2]); if (!f) return;
      const fa = f.t === 'COMPLEX' ? (f.parts.PRODUCT_DEFINITION_FORMATION || f.parts.PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE) : f.a;
      const p = fa && get(fa[2]); const pa = p && (p.t === 'COMPLEX' ? p.parts.PRODUCT : p.a);
      pdName[id] = pa ? String(pa[1] || pa[0] || '') : '#' + id;
      if (pa) pdOfProduct[idOf(fa[2])] = id;
    });
    // PRODUCT_DEFINITION_SHAPE → what it defines (a PD or a NAUO)
    const pdsOf = {};       // definition id → [pds ids]
    all('PRODUCT_DEFINITION_SHAPE').forEach(id => { const a = args(id, 'PRODUCT_DEFINITION_SHAPE'); const d = idOf(a[2]); if (d != null) (pdsOf[d] = pdsOf[d] || []).push(id); });
    const repsOfPD = {};    // PD → shape representations
    all('SHAPE_DEFINITION_REPRESENTATION').forEach(id => { const a = args(id, 'SHAPE_DEFINITION_REPRESENTATION'); const pds = get(a[0]); if (!pds) return;
      const pa = pds.t === 'COMPLEX' ? pds.parts.PRODUCT_DEFINITION_SHAPE : pds.a; const d = pa && idOf(pa[2]); if (d == null) return;
      (repsOfPD[d] = repsOfPD[d] || []).push(idOf(a[1])); });
    // representation links without a transformation (shape rep ↔ brep rep): same coordinates
    const linked = {};
    const link = (a, b) => { (linked[a] = linked[a] || []).push(b); (linked[b] = linked[b] || []).push(a); };
    all('SHAPE_REPRESENTATION_RELATIONSHIP').forEach(id => { const e = E.get(id); if (e.t === 'COMPLEX' && e.parts.REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION) return;
      const a = args(id, 'SHAPE_REPRESENTATION_RELATIONSHIP') || args(id, 'REPRESENTATION_RELATIONSHIP'); if (!a || a.length < 4) return; link(idOf(a[2]), idOf(a[3])); });
    all('REPRESENTATION_RELATIONSHIP').forEach(id => { const e = E.get(id); if (e.t !== 'COMPLEX' || e.parts.REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION) return;
      const a = e.parts.REPRESENTATION_RELATIONSHIP; if (a && a.length >= 4) link(idOf(a[2]), idOf(a[3])); });
    // NAUO with their placement (CDSR)
    const nauoOf = {}, kids = {}, parentsOf = {};
    all('NEXT_ASSEMBLY_USAGE_OCCURRENCE').forEach(id => { const a = args(id, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE'); const up = idOf(a[3]), dn = idOf(a[4]);
      nauoOf[id] = { up, dn, name: String(a[1] || a[0] || '') }; (kids[up] = kids[up] || []).push(id); (parentsOf[dn] = parentsOf[dn] || []).push(id); });
    const trsfOf = {};
    all('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION').forEach(id => {
      const a = args(id, 'CONTEXT_DEPENDENT_SHAPE_REPRESENTATION'); const rr = E.get(idOf(a[0])), pds = get(a[1]); if (!rr || !pds) return;
      const pa = pds.t === 'COMPLEX' ? pds.parts.PRODUCT_DEFINITION_SHAPE : pds.a; const nau = idOf(pa && pa[2]); if (!nauoOf[nau]) return;
      let r1, r2, tr;
      if (rr.t === 'COMPLEX') { const b = rr.parts.REPRESENTATION_RELATIONSHIP || rr.parts.SHAPE_REPRESENTATION_RELATIONSHIP; r1 = idOf(b[2]); r2 = idOf(b[3]); tr = rr.parts.REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION[0]; }
      else return;
      const it = get(tr); if (!it || it.t !== 'ITEM_DEFINED_TRANSFORMATION') return;
      const A1 = place(it.a[2]), A2 = place(it.a[3]);
      // rep_1 is normally the child's: child → parent = A2 ∘ A1⁻¹; reversed if rep_1 belongs to the parent
      const childReps = new Set(repClosure(repsOfPD[nauoOf[nau].dn] || []));
      trsfOf[nau] = childReps.has(r1) || !childReps.has(r2) ? mul(A2, inv(A1)) : mul(A1, inv(A2));
    });
    function repClosure(reps) {
      const seen = new Set(), st = reps.slice();
      while (st.length) { const r = st.pop(); if (r == null || seen.has(r)) continue; seen.add(r); (linked[r] || []).forEach(x => st.push(x)); }
      return [...seen];
    }
    // solids of a PD (in its own coordinates)
    const SOLID = new Set(['MANIFOLD_SOLID_BREP', 'BREP_WITH_VOIDS', 'FACETED_BREP', 'SHELL_BASED_SURFACE_MODEL']);
    const solidsCache = {};
    function solidsOfPD(pd) {
      if (solidsCache[pd]) return solidsCache[pd];
      const out = [];
      repClosure(repsOfPD[pd] || []).forEach(rid => {
        const e = E.get(rid); if (!e) return; const a = e.t === 'COMPLEX' ? (e.parts.SHAPE_REPRESENTATION || e.parts.ADVANCED_BREP_SHAPE_REPRESENTATION || Object.values(e.parts)[0]) : e.a;
        (a && a[1] || []).forEach(it => { const ie = get(it); if (!ie) return;
          if (SOLID.has(ie.t)) out.push({ id: it.r, M: I3() });
          else if (ie.t === 'MAPPED_ITEM') {           // a representation placed inside another one
            const map = get(ie.a[1]), target = place(ie.a[2]); if (!map) return; const origin = place(map.a[0]);
            const sub = get(map.a[1]); const sa = sub && (sub.t === 'COMPLEX' ? Object.values(sub.parts)[0] : sub.a);
            (sa && sa[1] || []).forEach(s2 => { const se = get(s2); if (se && SOLID.has(se.t)) out.push({ id: s2.r, M: mul(target, inv(origin)) }); });
          }
        });
      });
      // de-duplicate (a brep reached through two linked reps)
      const seen = new Set(); return (solidsCache[pd] = out.filter(s => !seen.has(s.id) && seen.add(s.id)));
    }
    // vertex points of a solid (topology only: never a plane's / axis's origin, which may lie anywhere)
    const vertCache = {};
    /* an edge's curve: a SURFACE_CURVE / SEAM_CURVE (OpenCascade's STEP) wraps the 3-D curve (a CIRCLE…) */
    function curveOf(r) { let cv = get(r); if (cv && (cv.t === 'SURFACE_CURVE' || cv.t === 'SEAM_CURVE')) cv = get(cv.a[1]); return cv; }
    function verts(sid) {
      if (vertCache[sid]) return vertCache[sid];
      const pts = [], seen = new Set(), st = [sid];
      while (st.length) {
        const id = st.pop(); if (seen.has(id)) continue; seen.add(id); const e = E.get(id); if (!e) continue;
        switch (e.t) {
          case 'VERTEX_POINT': pts.push(point(e.a[1])); break;
          case 'POLY_LOOP': (e.a[1] || []).forEach(p => pts.push(point(p))); break;
          case 'MANIFOLD_SOLID_BREP': case 'FACETED_BREP': st.push(idOf(e.a[1])); break;
          case 'BREP_WITH_VOIDS': st.push(idOf(e.a[1])); (e.a[2] || []).forEach(r => st.push(idOf(r))); break;
          case 'SHELL_BASED_SURFACE_MODEL': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
          case 'ORIENTED_CLOSED_SHELL': st.push(idOf(e.a[2])); break;
          case 'CLOSED_SHELL': case 'OPEN_SHELL': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
          case 'ADVANCED_FACE': case 'FACE_SURFACE': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
          case 'FACE_BOUND': case 'FACE_OUTER_BOUND': st.push(idOf(e.a[1])); break;
          case 'EDGE_LOOP': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
          case 'VERTEX_LOOP': st.push(idOf(e.a[1])); break;
          case 'ORIENTED_EDGE': st.push(idOf(e.a[3])); break;
          case 'EDGE_CURVE': {
            st.push(idOf(e.a[1])); st.push(idOf(e.a[2]));
            const cv = curveOf(e.a[3]);
            if (cv && cv.t === 'CIRCLE') {       // an arc bulges past its two vertices: points along it every 15°
              const P = place(cv.a[1]), r = cv.a[2] * scale, v1 = get(e.a[1]), v2 = get(e.a[2]);
              const c = [P[9], P[10], P[11]], X = [P[0], P[3], P[6]], Y = [P[1], P[4], P[7]];
              const ang = v => { const p = v && v.t === 'VERTEX_POINT' ? point(v.a[1]) : null; if (!p) return null; const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
                return Math.atan2(d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2], d[0] * X[0] + d[1] * X[1] + d[2] * X[2]); };
              let a1 = ang(v1), a2 = ang(v2); if (a1 == null || a2 == null) break;
              if (!(e.a[4] && e.a[4].e === 'T')) { const t = a1; a1 = a2; a2 = t; }     // same_sense .F.: the arc runs the other way
              let sweep = a2 - a1; while (sweep <= 1e-9) sweep += 2 * Math.PI;
              const nS = Math.max(1, Math.ceil(sweep / (Math.PI / 12)));
              for (let k = 1; k < nS; k++) { const a = a1 + sweep * k / nS, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
                pts.push([c[0] + X[0] * ca + Y[0] * sa, c[1] + X[1] * ca + Y[1] * sa, c[2] + X[2] * ca + Y[2] * sa]); }
            }
            break; }
          default: break;
        }
      }
      return (vertCache[sid] = pts);
    }
    // the tree: roots = PDs used by no NAUO and that have children or solids
    const pds = Object.keys(pdName).map(Number);
    let roots = pds.filter(p => !parentsOf[p] && (kids[p] || solidsOfPD(p).length));
    if (!roots.length) roots = pds.slice(0, 1);
    const solids = [];
    function walk(pd, M, path, depth, inst) {
      if (depth > 40) return;
      const ss = solidsOfPD(pd);
      if (ss.length) {          // one part instance = all its bodies (its box, as the part's box in SolidWorks)
        let b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        ss.forEach(s => { const T = mul(M, s.M); verts(s.id).forEach(p => { const q = app(T, p); for (let k = 0; k < 3; k++) { if (q[k] < b[k]) b[k] = q[k]; if (q[k] > b[k + 3]) b[k + 3] = q[k]; } }); });
        if (isFinite(b[0])) solids.push({ i: solids.length, name: pdName[pd], path: path.slice(), inst: inst.slice(), pid: pd, bodies: ss.length, bb: b.map(v => Math.round(v * 1000) / 1000), T: M });
      }
      (kids[pd] || []).forEach(nid => {
        const nu = nauoOf[nid], t = trsfOf[nid];
        if (!t) warnings.push('be vietos: ' + (pdName[nu.dn] || nid));
        walk(nu.dn, mul(M, t || I3()), path.concat([pdName[pd]]), depth + 1, inst.concat([nid]));
      });
    }
    roots.forEach(r => walk(r, I3(), [], 0, []));
    /* the openings of a solid (a worktop's sink / hob cut-outs, holes): every inner boundary (FACE_BOUND, not the outer one) of its
       faces, as points in the STEP's coordinates — a through cut-out shows on the top face and on the bottom one */
    function loopPts(lid) {   // the points of one loop: its vertices and the arcs between them (verts walks the same topology)
      return verts(lid);
    }
    /* one loop as an ordered polygon: its edges one after another (an arc in 15° steps, a spline by its control points) */
    function vpt(r) { const v = get(r); return v && v.t === 'VERTEX_POINT' ? point(v.a[1]) : null; }
    function edgePts(ec, fwd) {   // the points of an EDGE_CURVE from its start to its end (fwd) or back
      const a = vpt(ec.a[1]), b = vpt(ec.a[2]); if (!a || !b) return [];
      const cv = curveOf(ec.a[3]), same = !(ec.a[4] && ec.a[4].e === 'F');
      let pts = [a];
      if (cv && cv.t === 'CIRCLE') {
        const P = place(cv.a[1]), r = cv.a[2] * scale, c = [P[9], P[10], P[11]], X = [P[0], P[3], P[6]], Y = [P[1], P[4], P[7]];
        const ang = p => { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2(d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2], d[0] * X[0] + d[1] * X[1] + d[2] * X[2]); };
        let a1 = ang(a), a2 = ang(b), sweep = same ? a2 - a1 : a1 - a2; while (sweep <= 1e-9) sweep += 2 * Math.PI;
        const nS = Math.max(1, Math.ceil(sweep / (Math.PI / 36)), Math.ceil(r * sweep / 25)), dir = same ? 1 : -1;   // every 5° and at most 25 mm apart: a smooth outline
        for (let k = 1; k < nS; k++) { const t = a1 + dir * sweep * k / nS, ca = Math.cos(t) * r, sa = Math.sin(t) * r;
          pts.push([c[0] + X[0] * ca + Y[0] * sa, c[1] + X[1] * ca + Y[1] * sa, c[2] + X[2] * ca + Y[2] * sa]); }
      } else if (cv && cv.t === 'ELLIPSE') {   // an ellipse arc: along it as a circle's
        const P = place(cv.a[1]), r1 = cv.a[2] * scale, r2 = cv.a[3] * scale, c = [P[9], P[10], P[11]], X = [P[0], P[3], P[6]], Y = [P[1], P[4], P[7]];
        const ang = p => { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2((d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2]) / r2, (d[0] * X[0] + d[1] * X[1] + d[2] * X[2]) / r1); };
        let a1 = ang(a), a2 = ang(b), sweep = same ? a2 - a1 : a1 - a2; while (sweep <= 1e-9) sweep += 2 * Math.PI;
        const nS = Math.max(1, Math.ceil(sweep / (Math.PI / 24))), dir = same ? 1 : -1;
        for (let k = 1; k < nS; k++) { const t = a1 + dir * sweep * k / nS, ca = Math.cos(t) * r1, sa = Math.sin(t) * r2;
          pts.push([c[0] + X[0] * ca + Y[0] * sa, c[1] + X[1] * ca + Y[1] * sa, c[2] + X[2] * ca + Y[2] * sa]); }
      } else if (cv && (cv.t === 'B_SPLINE_CURVE_WITH_KNOTS' || (cv.t === 'COMPLEX' && cv.parts.B_SPLINE_CURVE_WITH_KNOTS))) {   // a spline: points ON it (not its control polygon)
        const smp = splinePts(cv);
        if (smp.length > 2) {
          const near = q => { let bi = 0, bd = Infinity; smp.forEach((s2, k) => { const d = Math.hypot(s2[0] - q[0], s2[1] - q[1], s2[2] - q[2]); if (d < bd) { bd = d; bi = k; } }); return bi; };
          const ia = near(a), ib = near(b);
          const mid = ia <= ib ? smp.slice(ia + 1, ib) : smp.slice(ib + 1, ia).reverse();
          pts = pts.concat(mid);
        }
      }
      pts.push(b);
      return fwd ? pts : pts.reverse();
    }
    /* a B-spline curve (rational or not) sampled along its parameter: de Boor in homogeneous coordinates */
    const splCache = {};
    function splinePts(cv) {
      let deg, cps, mults, knots, w = null;
      if (cv.t === 'COMPLEX') { const b = cv.parts.B_SPLINE_CURVE, k = cv.parts.B_SPLINE_CURVE_WITH_KNOTS, r = cv.parts.RATIONAL_B_SPLINE_CURVE; if (!b || !k) return [];
        deg = +b[0]; cps = b[1]; mults = k[0]; knots = k[1]; w = r ? r[0] : null; }
      else { deg = +cv.a[1]; cps = cv.a[2]; mults = cv.a[6]; knots = cv.a[7]; }
      if (!Array.isArray(cps) || !Array.isArray(mults) || !Array.isArray(knots) || !(deg >= 1)) return [];
      const P = cps.map(point), U = []; knots.forEach((kv, i) => { for (let m = 0; m < (+mults[i] || 1); m++) U.push(+kv); });
      const n = P.length - 1, W = P.map((_, i) => w ? +w[i] || 1 : 1);
      if (U.length !== n + deg + 2) return P;   // not a curve we can read: its control points
      const t0 = U[deg], t1 = U[n + 1], N = Math.max(16, Math.min(96, P.length * 8)), out = [];
      for (let s2 = 0; s2 <= N; s2++) {
        const t = s2 === N ? t1 - 1e-12 * Math.max(1, Math.abs(t1)) : t0 + (t1 - t0) * s2 / N;
        let k = deg; while (k < n && U[k + 1] <= t) k++;
        const d = []; for (let j = 0; j <= deg; j++) { const q = P[k - deg + j], wj = W[k - deg + j]; d.push([q[0] * wj, q[1] * wj, q[2] * wj, wj]); }
        for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) { const i = k - deg + j, den = U[i + deg - r + 1] - U[i], al = den ? (t - U[i]) / den : 0;
          for (let c = 0; c < 4; c++) d[j][c] = (1 - al) * d[j - 1][c] + al * d[j][c]; }
        const h = d[deg]; out.push([h[0] / h[3], h[1] / h[3], h[2] / h[3]]);
      }
      return out;
    }
    function loopPoly(lid) {
      const lp = E.get(lid); if (!lp) return [];
      if (lp.t === 'POLY_LOOP') return (lp.a[1] || []).map(point);
      if (lp.t !== 'EDGE_LOOP') return [];
      const out = [];
      (lp.a[1] || []).forEach(r => { const oe = get(r); if (!oe || oe.t !== 'ORIENTED_EDGE') return; const ec = get(oe.a[3]); if (!ec || ec.t !== 'EDGE_CURVE') return;
        const pts = edgePts(ec, !(oe.a[4] && oe.a[4].e === 'F')); (out.length ? pts.slice(1) : pts).forEach(p => out.push(p)); });
      return out;
    }
    /* every face of a solid: its outer boundary and its openings as ordered polygons (the STEP's coordinates) */
    function faces(i) {
      const so = solids[i]; if (!so) return [];
      const out = [];
      solidsOfPD(so.pid).forEach(sv => {
        const T = mul(so.T, sv.M), st = [sv.id], seen = new Set();
        while (st.length) {
          const id = st.pop(); if (seen.has(id)) continue; seen.add(id); const e = E.get(id); if (!e) continue;
          switch (e.t) {
            case 'MANIFOLD_SOLID_BREP': case 'FACETED_BREP': case 'BREP_WITH_VOIDS': st.push(idOf(e.a[1])); break;
            case 'ORIENTED_CLOSED_SHELL': st.push(idOf(e.a[2])); break;
            case 'CLOSED_SHELL': case 'OPEN_SHELL': case 'SHELL_BASED_SURFACE_MODEL': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
            case 'ADVANCED_FACE': case 'FACE_SURFACE': {
              const bs = (e.a[1] || []).map(r => ({ b: get(r) })).filter(q => q.b);
              const polys = bs.map(q => ({ outer: q.b.t === 'FACE_OUTER_BOUND', pts: loopPoly(idOf(q.b.a[1])).map(p => app(T, p)) })).filter(q => q.pts.length >= 2);
              if (!polys.length) break;
              let oi = polys.findIndex(q => q.outer);
              if (oi < 0) { const span = q => { let s = 0; for (let k = 0; k < 3; k++) { const vs = q.pts.map(p => p[k]); s += Math.max(...vs) - Math.min(...vs); } return s; };
                oi = polys.reduce((bi, q, k) => span(q) > span(polys[bi]) ? k : bi, 0); }
              const sf = get(e.a[2]);
              out.push({ plane: !!(sf && sf.t === 'PLANE'), outer: polys[oi].pts, inner: polys.filter((q, k) => k !== oi).map(q => q.pts) });
              break; }
            default: break;
          }
        }
      });
      return out;
    }
    function inner(i) {
      const so = solids[i]; if (!so) return [];
      const out = [];
      solidsOfPD(so.pid).forEach(sv => {
        const T = mul(so.T, sv.M), st = [sv.id], seen = new Set();
        while (st.length) {
          const id = st.pop(); if (seen.has(id)) continue; seen.add(id); const e = E.get(id); if (!e) continue;
          switch (e.t) {
            case 'MANIFOLD_SOLID_BREP': case 'FACETED_BREP': st.push(idOf(e.a[1])); break;
            case 'BREP_WITH_VOIDS': st.push(idOf(e.a[1])); break;
            case 'ORIENTED_CLOSED_SHELL': st.push(idOf(e.a[2])); break;
            case 'CLOSED_SHELL': case 'OPEN_SHELL': case 'SHELL_BASED_SURFACE_MODEL': (e.a[1] || []).forEach(r => st.push(idOf(r))); break;
            case 'ADVANCED_FACE': case 'FACE_SURFACE': (e.a[1] || []).forEach(r => { const b = E.get(idOf(r)); if (b && b.t === 'FACE_BOUND') out.push(loopPts(idOf(b.a[1])).map(p => app(T, p))); }); break;
            default: break;
          }
        }
      });
      return out.filter(l => l.length >= 2);
    }
    return { root: roots.length ? pdName[roots[0]] : '', unit: scale, solids, warnings, verts, inner, faces };
  }

  const API = { read, parseEntity, decodeStr };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DBStep = API;
})(typeof window !== 'undefined' ? window : this);
