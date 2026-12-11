/* bodies.js — 3D bodies made by extruding closed shapes (Extrude / Cut extrude), as in a CAD.
   A body: { id, name, vecIds, h, z0, side: 'straight'|'taper'|'curve', sideAmt, rTop, topKind, rBot, botKind }
   A cut:  { id, name, vecIds, cut: true, depth }  — removes material from the top of the bodies it overlaps.
   Geometry is returned as horizontal slabs [{ za, zb, loops }] (z from the body's base), which the 3D view,
   the toolpath maker and the 3D stack all use. Pure functions; needs ClipperLib and ENG/GEO for shapes. */
(function (root) {
  const CL = root.ClipperLib || (typeof require !== 'undefined' ? require('./clipper.min.js') : null);
  const SC = 1000, BODY = {};
  const toC = (pts) => pts.map((p) => ({ X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }));
  const fromC = (q) => q.map((p) => [p.X / SC, p.Y / SC]);
  const area = (pts) => { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  BODY.area = area;

  // the region inside the closed shapes (shapes inside shapes are holes)
  BODY.region = function (vecs, vecPts) {
    const c = new CL.Clipper();
    for (const v of vecs) { const r = vecPts(v); if (r.closed && r.pts.length > 2) c.AddPath(toC(r.pts), CL.PolyType.ptSubject, true); }
    const out = new CL.Paths(); c.Execute(CL.ClipType.ctUnion, out, CL.PolyFillType.pftEvenOdd, CL.PolyFillType.pftEvenOdd);
    return out.map(fromC);
  };
  BODY.offset = function (loops, d) {
    if (Math.abs(d) < 1e-6) return loops.map((l) => l.map((p) => p.slice()));
    const co = new CL.ClipperOffset(2, 0.02 * SC); co.AddPaths(loops.map(toC), CL.JoinType.jtRound, CL.EndType.etClosedPolygon);
    const out = new CL.Paths(); co.Execute(out, d * SC); return out.map(fromC);
  };
  function bool(a, b, type) { const c = new CL.Clipper(); c.AddPaths(a.map(toC), CL.PolyType.ptSubject, true); c.AddPaths(b.map(toC), CL.PolyType.ptClip, true); const out = new CL.Paths(); c.Execute(type, out, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero); return out.map(fromC); }
  BODY.diff = (a, b) => bool(a, b, CL.ClipType.ctDifference);
  BODY.inter = (a, b) => bool(a, b, CL.ClipType.ctIntersection);
  BODY.bbox = (loops) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const l of loops) for (const p of l) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return { x0, y0, x1, y1 }; };

  // how far the outline steps in at height z (0 = base): sides (taper / curve) + edges (round / chamfer)
  BODY.insetAt = function (b, z) {
    const h = b.h, side = b.side === 'taper' ? (b.sideAmt || 0) * (z / h) : b.side === 'curve' ? -(b.sideAmt || 0) * (1 - (2 * z / h - 1) ** 2) : 0;
    let e = 0;
    const rT = Math.min(b.rTop || 0, h), rB = Math.min(b.rBot || 0, h);
    if (rT > 0 && z > h - rT) { const u = h - z; e = Math.max(e, b.topKind === 'chamfer' ? rT - u : rT - Math.sqrt(Math.max(0, rT * rT - (rT - u) * (rT - u)))); }
    if (rB > 0 && z < rB) { const u = z; e = Math.max(e, b.botKind === 'chamfer' ? rB - u : rB - Math.sqrt(Math.max(0, rB * rB - (rB - u) * (rB - u)))); }
    return side + e;
  };
  // heights where the outline changes enough to need its own slab
  function breaks(b, cuts) {
    const h = b.h, zs = new Set([0, h]);
    const rT = Math.min(b.rTop || 0, h), rB = Math.min(b.rBot || 0, h);
    const zone = (a, c, r) => { const n = Math.max(3, Math.min(14, Math.ceil(r / 1.5))); for (let i = 1; i < n; i++) zs.add(a + ((c - a) * i) / n); zs.add(a); zs.add(c); };
    if (rT > 0) zone(h - rT, h, rT);
    if (rB > 0) zone(0, rB, rB);
    if (b.side !== 'straight' && b.side && b.sideAmt) for (let i = 1; i < 18; i++) zs.add((h * i) / 18);
    for (const c of cuts) { const z = h - c.depth; if (z > 1e-6 && z < h - 1e-6) zs.add(z); }
    return [...zs].filter((z) => z >= -1e-9 && z <= h + 1e-9).sort((a, b) => a - b).filter((z, i, a) => !i || z - a[i - 1] > 0.05);
  }
  // cuts: [{ loops, depth }] already limited to this body
  BODY.slabs = function (b, region, cuts = []) {
    const zs = breaks(b, cuts), out = [];
    for (let i = 0; i + 1 < zs.length; i++) {
      const za = zs[i], zb = zs[i + 1], zm = (za + zb) / 2;
      let loops = BODY.offset(region, -BODY.insetAt(b, zm));
      const take = cuts.filter((c) => zm > b.h - c.depth);
      if (take.length && loops.length) loops = BODY.diff(loops, take.flatMap((c) => c.loops));
      if (loops.length) out.push({ za, zb, loops });
    }
    return out;
  };
  // everything a body needs: its region and the cuts that reach it
  BODY.solve = function (S, vecPts) {
    const byId = new Map(S.vecs.map((v) => [v.id, v])), res = new Map();
    const bodies = (S.bodies || []).filter((b) => !b.cut), cuts = (S.bodies || []).filter((b) => b.cut);
    const regionOf = (b) => BODY.region(b.vecIds.map((id) => byId.get(id)).filter(Boolean), vecPts);
    const cutR = cuts.map((c) => ({ c, loops: regionOf(c) }));
    for (const x of cutR) res.set(x.c.id, { region: x.loops, slabs: [], cuts: [], cut: true });
    for (const b of bodies) {
      const region = regionOf(b); if (!region.length) { res.set(b.id, { region, slabs: [], cuts: [], missing: true }); continue; }
      const mine = cutR.map((x) => ({ c: x.c, loops: BODY.inter(x.loops, region) })).filter((x) => x.loops.length && (!x.c.target || x.c.target === b.id)).map((x) => ({ id: x.c.id, depth: Math.min(x.c.depth, b.h), loops: x.loops }));
      res.set(b.id, { region, cuts: mine, slabs: BODY.slabs(b, region, mine) });
    }
    return res;
  };

  root.BODY = BODY;
  if (typeof module !== 'undefined') module.exports = BODY;
})(typeof window !== 'undefined' ? window : globalThis);
