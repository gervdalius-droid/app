/* mesh.js — read a 3D part (STL or OBJ, e.g. exported from SolidCraft, SketchUp or SolidWorks) and
   find what a 3-axis router can cut from the top of the sheet:
     · the outline of each part (cut through),
     · holes and cut-outs that go through,
     · pockets: every flat floor below the top, with its depth (stepped pockets become several levels),
     · what can't be cut from the top (sloped or curved faces, features on the underside) — as warnings.
   Pure functions on ClipperLib; no DOM. Coordinates in mm. */
(function (root) {
  const C = root.ClipperLib || (typeof require !== 'undefined' ? require('./clipper.min.js') : null);
  const SC = 1000; // Clipper works in µm
  const MESH = {};

  /* ---------- reading ---------- */
  // returns Float64Array of triangles: x0 y0 z0 x1 y1 z1 x2 y2 z2 per triangle
  MESH.parse = function (buf, name) {
    const u8 = new Uint8Array(buf), ext = (/\.(\w+)$/.exec(name || '') || [])[1];
    if (/^obj$/i.test(ext)) return parseOBJ(new TextDecoder().decode(u8));
    if (u8.length >= 84) {
      const dv = new DataView(buf instanceof ArrayBuffer ? buf : u8.buffer, u8.byteOffset), n = dv.getUint32(80, true);
      if (84 + n * 50 === u8.length) { // binary STL
        const t = new Float64Array(n * 9);
        for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) t[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
        return t;
      }
    }
    const txt = new TextDecoder().decode(u8);
    if (/^\s*solid/.test(txt) && /vertex/.test(txt)) {
      const v = [], re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g; let m;
      while ((m = re.exec(txt))) v.push(+m[1], +m[2], +m[3]);
      v.length -= v.length % 9; return new Float64Array(v);
    }
    if (/^\s*(v|f|o|g|#)\s/m.test(txt)) return parseOBJ(txt);
    throw new Error('Not an STL or OBJ file');
  };
  function parseOBJ(txt) {
    const V = [], T = [];
    for (const line of txt.split(/\r?\n/)) {
      const s = line.trim().split(/\s+/);
      if (s[0] === 'v') V.push([+s[1], +s[2], +s[3]]);
      else if (s[0] === 'f') {
        const ix = s.slice(1).map((w) => { const i = parseInt(w, 10); return i < 0 ? V.length + i : i - 1; });
        for (let k = 1; k + 1 < ix.length; k++) for (const j of [ix[0], ix[k], ix[k + 1]]) { const p = V[j]; if (!p) throw new Error('Bad OBJ face'); T.push(p[0], p[1], p[2]); }
      }
    }
    return new Float64Array(T);
  }

  /* ---------- geometry helpers ---------- */
  const toC = (pts) => pts.map((p) => ({ X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }));
  const fromC = (path) => path.map((q) => [q.X / SC, q.Y / SC]);
  const area = (pts) => { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  function unionC(paths) { // paths already in Clipper units, all counter-clockwise
    if (!paths.length) return new C.PolyTree();
    // in batches, so tens of thousands of triangles stay quick
    let cur = paths;
    while (cur.length > 4000) {
      const next = [];
      for (let i = 0; i < cur.length; i += 4000) { const c = new C.Clipper(); c.AddPaths(cur.slice(i, i + 4000), C.PolyType.ptSubject, true); const s = new C.Paths(); c.Execute(C.ClipType.ctUnion, s, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero); next.push(...s); }
      if (next.length >= cur.length) break; cur = next;
    }
    const c = new C.Clipper(); c.AddPaths(cur, C.PolyType.ptSubject, true); const tree = new C.PolyTree();
    c.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    return tree;
  }
  const treePaths = (tree) => C.Clipper.PolyTreeToPaths(tree);
  function boolC(a, b, type) { const c = new C.Clipper(); c.AddPaths(a, C.PolyType.ptSubject, true); c.AddPaths(b, C.PolyType.ptClip, true); const s = new C.Paths(); c.Execute(type, s, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero); return s; }
  // tidy a loop: drop the tiny steps a triangle mesh leaves, and straight-line midpoints
  function tidy(path) {
    let p = C.Clipper.CleanPolygon(path, 0.004 * SC);
    if (p.length < 3) return null;
    const out = [];
    for (let i = 0, n = p.length; i < n; i++) {
      const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
      const cr = (b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X), la = Math.hypot(b.X - a.X, b.Y - a.Y), lc = Math.hypot(c.X - b.X, c.Y - b.Y);
      if (Math.abs(cr) / (la + lc || 1) > 0.5) out.push(b); // keep corners (sagitta over 0.5 µm)
    }
    return out.length >= 3 ? out : null;
  }
  // a loop whose corners all sit on one circle becomes a true circle (holes, round parts)
  function asCircle(pts) {
    if (pts.length < 12) return null;
    let cx = 0, cy = 0; for (const p of pts) { cx += p[0]; cy += p[1]; } cx /= pts.length; cy /= pts.length;
    const rs = pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)), r = rs.reduce((a, b) => a + b, 0) / rs.length;
    if (!(r > 0.3) || rs.some((x) => Math.abs(x - r) > 0.02 + r * 0.004)) return null;
    // evenly round all the way: no long straight runs
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) > r * 0.8) return null; }
    const R = (v) => Math.round(v * 1000) / 1000;
    return { cx: R(cx), cy: R(cy), r: Math.round(r * 100) / 100 };
  }
  MESH.asCircle = asCircle;

  /* ---------- turning the part so its thickness is upright ---------- */
  function bounds(t) { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { if (t[i + k] < b[k]) b[k] = t[i + k]; if (t[i + k] > b[k + 3]) b[k + 3] = t[i + k]; } return b; }
  MESH.bounds = bounds;
  // up: which axis of the file points up ('auto' = the thinnest one); flip: turn it over (machine the other face); rot: quarter turn flat
  MESH.orient = function (tris, o) {
    o = o || {}; const unit = o.unit || 1, b = bounds(tris), ext = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
    let up = o.up && o.up !== 'auto' ? 'xyz'.indexOf(o.up) : ext.indexOf(Math.min(...ext));
    // keep a right-handed frame: (a, b, up) cyclic
    const ax = [[1, 2, 0], [2, 0, 1], [0, 1, 2]][up], t = new Float64Array(tris.length);
    for (let i = 0; i < tris.length; i += 3) {
      let x = tris[i + ax[0]], y = tris[i + ax[1]], z = tris[i + ax[2]];
      if (o.flip) { y = -y; z = -z; }
      if (o.rot) { const tx = x; x = -y; y = tx; } // a quarter turn on the sheet
      t[i] = x * unit; t[i + 1] = y * unit; t[i + 2] = z * unit;
    }
    const nb = bounds(t);
    for (let i = 0; i < t.length; i += 3) { t[i] -= nb[0]; t[i + 1] -= nb[1]; t[i + 2] -= nb[2]; }
    return { tris: t, up: 'xyz'[up], size: [nb[3] - nb[0], nb[4] - nb[1], nb[5] - nb[2]] };
  };

  /* ---------- what to cut ---------- */
  // tris: oriented (z up, min at 0). Returns parts with outline, through holes and pocket levels.
  MESH.analyse = function (tris) {
    const n = tris.length / 9, all = [], up = new Map(), downZ = new Map(), FLAT = 0.9995, ZQ = 0.02;
    let slopeUp = 0, slopeDown = 0, T = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 9, ax = tris[o], ay = tris[o + 1], az = tris[o + 2], bx = tris[o + 3], by = tris[o + 4], bz = tris[o + 5], cx = tris[o + 6], cy = tris[o + 7], cz = tris[o + 8];
      if (az > T) T = az; if (bz > T) T = bz; if (cz > T) T = cz;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
      if (!(len > 1e-12)) continue;
      const c = nz / len, pa = Math.abs(nz) / 2; // projected area
      if (Math.abs(c) < 0.02) continue; // walls
      let path = [{ X: Math.round(ax * SC), Y: Math.round(ay * SC) }, { X: Math.round(bx * SC), Y: Math.round(by * SC) }, { X: Math.round(cx * SC), Y: Math.round(cy * SC) }];
      if (nz < 0) path = [path[0], path[2], path[1]];
      if (Math.abs((path[1].X - path[0].X) * (path[2].Y - path[0].Y) - (path[1].Y - path[0].Y) * (path[2].X - path[0].X)) < 1) continue;
      all.push(path);
      const z = (az + bz + cz) / 3, k = Math.round(z / ZQ);
      if (c > FLAT) { if (!up.has(k)) up.set(k, []); up.get(k).push(path); }
      else if (c < -FLAT) downZ.set(k, (downZ.get(k) || 0) + pa);
      else if (c > 0) slopeUp += pa; else slopeDown += pa;
    }
    if (!all.length) throw new Error('The file has no faces');
    // the outline seen from above, with the holes that go right through
    const sil = unionC(all);
    // flat floors, top down; each level clears everything at or below its height
    const levels = [...up.entries()].map(([k, ps]) => ({ z: k * ZQ, paths: ps })).sort((a, b) => b.z - a.z);
    const top = levels.length ? levels[0].z : T, warnings = [];
    if (T - top > 0.05) warnings.push(`The highest point (${fmt(T)} mm) is not flat — the top of the part is shaped. Only flat floors are cut; use the Edge or Chamfer toolpath for the shape.`);
    const floors = levels.filter((l) => l.z > 0.05 && T - l.z > 0.05);
    const P = [];
    let acc = [];
    for (const l of floors.slice().reverse()) { // from the deepest up, so each level knows everything below it
      const u = treePaths(unionC(l.paths));
      acc = acc.length ? treePaths(unionC([...acc, ...u])) : u; // holes keep their direction, so islands stay
      l.clear = acc;
    }
    let prev = 0;
    for (const l of floors) { // shallow to deep
      const depth = T - l.z;
      P.push({ depth: round2(depth), start: round2(prev), z: l.z, clear: l.clear });
      prev = depth;
    }
    // underside features and slopes
    const under = [...downZ.entries()].filter(([k, a]) => k * ZQ > 0.05 && a > 1).map(([k]) => k * ZQ);
    if (under.length) warnings.push(`There are flat faces on the underside at ${under.slice(0, 4).map((z) => fmt(z) + ' mm').join(', ')} — they can't be reached from the top. Tick Turn over to cut that side as a second job.`);
    if (slopeUp > 50) warnings.push(`${fmt(slopeUp / 100)} cm² of sloped or curved faces (round-overs, chamfers, 3D shapes) are not cut by these toolpaths — add an Edge or Chamfer toolpath for them.`);
    if (slopeDown > 50 && !under.length) warnings.push(`${fmt(slopeDown / 100)} cm² of faces lean outwards underneath (undercuts) — a 3-axis router can't cut them.`);
    // parts: each outer loop of the outline with the loops inside it
    const parts = [];
    const walk = (node) => {
      for (const ch of node.Childs()) {
        if (ch.IsHole()) continue;
        const outer = tidy(ch.Contour()); if (!outer) continue;
        const holes = ch.Childs().map((h) => tidy(h.Contour())).filter(Boolean);
        const partC = [outer, ...holes];
        const pockets = P.map((l) => ({ depth: l.depth, start: l.start, loops: boolC(l.clear, partC, C.ClipType.ctIntersection).map(tidy).filter((x) => x && Math.abs(C.Clipper.Area(x)) > 0.25 * SC * SC) })).filter((l) => l.loops.length);
        parts.push({ outer: fromC(outer), holes: holes.map(fromC), pockets: pockets.map((l) => ({ depth: l.depth, start: l.start, loops: l.loops.map(fromC) })) });
        for (const h of ch.Childs()) walk(h); // parts sitting inside a hole
      }
    };
    walk(sil);
    for (const p of parts) { if (area(p.outer) < 0) p.outer.reverse(); }
    parts.sort((a, b) => Math.min(...a.outer.map((q) => q[1])) - Math.min(...b.outer.map((q) => q[1])) || Math.min(...a.outer.map((q) => q[0])) - Math.min(...b.outer.map((q) => q[0])));
    return { T: round2(T), parts, levels: P.map((l) => ({ depth: l.depth, start: l.start })), warnings, tris: n };
  };
  const round2 = (v) => Math.round(v * 100) / 100;
  const fmt = (v) => String(Math.round(v * 10) / 10);

  root.MESH = MESH;
  if (typeof module !== 'undefined') module.exports = MESH;
})(typeof window !== 'undefined' ? window : globalThis);
