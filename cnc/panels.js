/* CNC Studio — box built from flat panels with rounded corners between them. Needs STACK (stack.js).
   Units mm. The outline of a body (seen from above) becomes straight wall panels, shortened at both ends to make
   room for a rounded corner piece, plus a full top and bottom. Every panel comes back as a flat part in the same
   form as a layer of the 3D stack, so nesting, DXF and toolpaths work the same way.
   The corner piece is the "DB kampas R25" design (v3): solid between the panels, with an arm behind each panel that
   takes the screws. v3 measures 75 mm from the sharp corner to the panel: R 25 + leg 50.
   It is cut from sheet as a stack of equal layers (make 'sheet', layer thickness ct) or 3D printed (make 'print').
   Cut from sheet it gets a filled inside corner (fill), so the vacuum holds the small pieces, and two
   layers are routed as one part, back to back (join), with a strip as wide as a saw cut (saw) between them.
   The step where a panel sits is cut deeper than the panel is thick, by tol, so a 16 mm panel gets 16.5 mm. */
const PANELS = (() => {
  const ST = typeof STACK !== 'undefined' ? STACK : require('./stack.js');
  const DEF = { v: 3, R: null, leg: 50, arm: 60, armT: 12, rod: 8, gap: 0, off: {}, print: 200, per: 2, from: 'inside', sx: 30, pilot: 5, pdepth: 12, thr: 5, topScrew: true, botScrew: true, capSp: 200, make: 'sheet', ct: 18, armS: null, fill: true, join: true, saw: 3, relief: true, cutter: 12, tol: 0.5 };
  const CT = [15, 25]; // corner layers: thinnest and thickest sheet
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(v[0], v[1]), deg = 180 / Math.PI;
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const at = (p, v, d) => [p[0] + v[0] * d, p[1] + v[1] * d], r1 = (v) => Math.round(v * 10) / 10;

  // the straight sides of an outline; runs of short segments between them are rounded corners
  function sides(outline) {
    let p = (ST.area(outline) < 0 ? outline.slice().reverse() : outline).filter((q, i, a) => len(sub(q, a[(i + 1) % a.length])) > 1e-6);
    const turn = (a, b, c) => { const u = sub(b, a), v = sub(c, b); return Math.atan2(cross(u, v), dot(u, v)) * deg; };
    p = p.filter((q, i, a) => Math.abs(turn(a[(i - 1 + a.length) % a.length], q, a[(i + 1) % a.length])) > 0.02); // points on a straight line
    const n = p.length, L = p.map((q, i) => len(sub(p[(i + 1) % n], q))), T = p.map((q, i) => turn(p[(i - 1 + n) % n], q, p[(i + 1) % n])), out = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, sharp = Math.abs(T[i]) >= 20 && Math.abs(T[j]) >= 20, longer = L[i] > 3 * Math.min(L[(i - 1 + n) % n], L[j]);
      if (L[i] >= 25 && (sharp || longer)) { const u = sub(p[j], p[i]); out.push({ a: p[i], b: p[j], u: [u[0] / L[i], u[1] / L[i]] }); }
    }
    return out;
  }
  // corners between neighbouring sides, as if they were sharp; null when the shape can't be made from panels
  function corners(sd) {
    const n = sd.length; if (n < 3) return null; let sum = 0; const out = [];
    for (let i = 0; i < n; i++) {
      const s = sd[i], q = sd[(i + 1) % n], a = Math.atan2(cross(s.u, q.u), dot(s.u, q.u)) * deg; if (a < 10 || a > 150) return null; sum += a;
      const t = cross(sub(q.a, s.a), q.u) / cross(s.u, q.u), c = at(s.a, s.u, t), k = Math.tan(a / 2 / deg);
      out.push({ c, turn: a, k, u0: s.u, u1: q.u, bodyR: Math.max(0, len(sub(c, s.b)) / k) });
    }
    return Math.abs(sum - 360) < 1 ? out : null;
  }
  // rounded outline points of one corner, from the side before it to the side after it
  function arc(c, R) {
    if (R < 0.01) return [c.c]; const s = at(c.c, c.u0, -R * c.k), m = [-c.u0[1], c.u0[0]], o = at(s, m, R), n = Math.max(4, Math.ceil(c.turn / deg / (2 * Math.acos(Math.max(0, 1 - 0.03 / R))))), out = [];
    for (let i = 0; i <= n; i++) { const a = (c.turn / deg) * (i / n), v = [-m[0] * R, -m[1] * R]; out.push([o[0] + v[0] * Math.cos(a) - v[1] * Math.sin(a), o[1] + v[0] * Math.sin(a) + v[1] * Math.cos(a)]); }
    return out;
  }
  // Front = the side nearest to you in the plan (lowest Y)
  function names(sd) {
    const by = sd.map((s) => { const nx = s.u[1], ny = -s.u[0]; return Math.abs(ny) >= Math.abs(nx) ? (ny < 0 ? 'Front' : 'Back') : nx > 0 ? 'Right' : 'Left'; });
    return new Set(by).size === sd.length ? by : sd.map((s, i) => `Side ${i + 1}`);
  }

  // layers of ct that fill the height h: n whole ones, then what is missing as thinner layers milled from the same
  // sheet. Less than 6 mm would be too thin for a layer, so then the last whole layer is shared out over two.
  const stackFit = (h, ct) => {
    const n = Math.floor(h / ct + 1e-6), rest = h - n * ct;
    return rest < 0.05 ? { n, thin: [] } : rest >= 6 || !n ? { n, thin: [rest] } : { n: n - 1, thin: [(ct + rest) / 2, (ct + rest) / 2] };
  };

  function build(P) {
    const Q = { ...DEF, ...(P.panel || {}) }; for (const [k, lo] of [['leg', 0], ['arm', 10], ['armT', 2], ['saw', 0], ['tol', 0], ['rod', 0], ['gap', 0], ['sx', 5], ['pilot', 1], ['pdepth', 1], ['thr', 1]]) Q[k] = Math.max(lo, +Q[k] || 0);
    // cut from sheet: arms as drawn when two pieces are joined (that part is big enough and takes less sheet), else wider
    const pairs = Q.fill && Q.join && (Q.from === 'through' || Q.sx - 12 >= Q.arm);
    if (Q.make !== 'print') Q.armT = Q.armS > 0 ? Math.max(2, +Q.armS) : pairs ? 12 : 25; else { Q.fill = false; Q.tol = 0; }
    const t = P.t, seat = t + Q.tol, H = P.H, warn = [], edgeNotes = [], none = (w) => ({ panels: null, layers: [], warn: [w], edgeNotes: [], bom: [], n: 0, H, all: [], corner: null, screws: { corner: 0, cap: 0 } });
    if (!(t > 0) || !(H > 0)) return none('Height and material thickness must be above 0.');
    const base = ST.plan(P), sd = sides(base), cs = corners(sd);
    if (!cs) return none('This shape can’t be built from flat panels: it needs straight sides with corners that all point outwards. Slice it into layers instead.');
    const n = sd.length, nm = names(sd), off = Q.off || {}, all = ['Bottom', ...nm, 'Top'], on = (x) => !off[x];
    const own = Math.min(...cs.map((c) => c.bodyR)), autoR = own > 1 ? r1(own) : 25, R = Q.R > 0 ? Q.R : autoR;
    if (P.side && P.side !== 'straight') warn.push('The body has shaped sides. Panels are flat, so the sides are made straight, at the size of the outline.');
    if (cs.some((c) => c.bodyR > 1 && Math.abs(c.bodyR - R) > 0.5)) warn.push(`The body has corners of R${r1(own)}. Top and bottom follow the corner piece instead: R${r1(R)}.`);
    if (cs.some((c) => Math.abs(c.turn - 90) > 0.5)) warn.push(`Not every corner is square (${[...new Set(cs.map((c) => Math.round(180 - c.turn) + '°'))].join(', ')}). Each angle needs its own corner piece.`);
    const zb = on('Bottom') ? t : 0, zt = on('Top') ? t : 0, h = H - zb - zt;
    if (h < 20) return none('The body is too low for walls between the top and bottom.');
    // how much each side gives up at a corner, measured from the sharp corner point
    const need = R * Math.max(...cs.map((c) => c.k)) + (Q.leg || 0);
    if (cs.some((c) => R * c.k + (Q.leg || 0) < seat * c.k - 1e-9)) warn.push(`A corner piece of ${r1(need)} mm is smaller than the ${t} mm panel, so the walls would run into each other. They are shortened to clear each other; use a radius of at least ${r1(seat)} mm.`);
    // biggest radius that still leaves a usable panel on every side
    const maxR = Math.floor(Math.min(...sd.map((s, i) => { const c0 = cs[(i - 1 + n) % n], c1 = cs[i]; return (len(sub(c1.c, c0.c)) - 2 * ((Q.leg || 0) + (Q.gap || 0) + Q.sx + 10)) / (c0.k + c1.k); })) + 1e-6);
    const cut = cs.map((c) => Math.max(R * c.k + (Q.leg || 0), seat * c.k));
    const sheet = Q.make !== 'print', ct = Math.min(CT[1], Math.max(CT[0], +Q.ct || 18)), fit = stackFit(h, ct), per = Math.max(1, Math.round(Q.per || 1));
    const pieces = sheet ? fit.n + fit.thin.length : Math.max(1, Math.ceil(h / Math.max(20, Q.print || 200) - 1e-9)), ph = sheet ? ct : h / pieces;
    const slabs = []; { let z = 0; for (let k = 0; k < pieces; k++) { const d = !sheet || k < fit.n ? ph : fit.thin[k - fit.n]; slabs.push([z, z + d]); z += d; } }
    // heights of the corner screws; in a stack each one goes into the middle of a whole layer, never into a glue joint
    const whole = sheet && fit.n ? fit.n : pieces, rows = sheet ? Math.min(whole, per * Math.max(1, Math.ceil(h / 200 - 1e-9))) : pieces * per, drilled = Array.from({ length: rows }, (_, j) => Math.floor(((j + 0.5) * whole) / rows + 1e-9));
    const ys = drilled.map((k, j) => (sheet ? (slabs[k][0] + slabs[k][1]) / 2 : (h * (j + 0.5)) / rows));
    const inside = Q.from !== 'through', wallHole = inside ? { d: Q.pilot, r: Q.pilot / 2, blind: true } : { d: Q.thr, r: Q.thr / 2, blind: false }, capHole = { d: Q.thr, r: Q.thr / 2, blind: false };
    if (inside && Q.pdepth > t - 3) warn.push(`Screw holes ${Q.pdepth} mm deep are too deep for a ${t} mm panel. They are drilled ${Math.max(1, t - 3)} mm.`);
    if (Q.sx > Q.arm - 5) warn.push(`The screws sit ${r1(Q.sx)} mm from the panel end, but the arm of the corner piece is only ${r1(Q.arm)} mm long. Use ${r1(Math.max(5, Q.arm / 2))} mm to hit its middle.`);
    const walls = [], capPts = [], meet = []; let short = [];
    for (let i = 0; i < n; i++) {
      const c0 = cs[(i - 1 + n) % n], c1 = cs[i], s = sd[i], full = len(sub(c1.c, c0.c)), g = Q.gap || 0, a = at(c0.c, s.u, cut[(i - 1 + n) % n] + g), L = full - cut[(i - 1 + n) % n] - cut[i] - 2 * g;
      if (L < 2 * Q.sx + 20) { short.push(nm[i]); continue; }
      if (on(nm[i]) && L + 2 * g < 2 * Q.arm) meet.push([nm[i], L + 2 * g]);
      const holes = []; for (const x of [Q.sx, L - Q.sx]) for (const y of ys) holes.push({ p: [x, y], ...wallHole });
      // long screws through the top and bottom into the middle of this wall's edge, clear of the corner screws
      const m = Math.min(Math.max(50, Q.sx + 25), L / 2 - 1), cnt = Math.max(L < 120 ? 1 : 2, Math.ceil((L - 2 * m) / Math.max(40, Q.capSp || 200) - 1e-9) + 1), xs = cnt === 1 ? [L / 2] : Array.from({ length: cnt }, (_, k) => m + ((L - 2 * m) * k) / (cnt - 1));
      const w = { name: nm[i], i, a, u: s.u, m: [-s.u[1], s.u[0]], L, full, holes, on: on(nm[i]) }; walls.push(w);
      if (w.on) for (const x of xs) capPts.push(at(at(a, s.u, x), w.m, t / 2));
    }
    if (short.length) return { ...none(`${short.join(', ')}: too short for a panel between two corner pieces. ${maxR >= t ? `The biggest radius that fits is R${maxR}.` : 'Use a shorter straight part or a bigger body.'}`), maxR, autoR, all };
    if (meet.length) warn.push(`${meet.map((x) => x[0]).join(', ')}: the arms of the two corner pieces run into each other. Make the arms ${Math.floor(Math.min(...meet.map((x) => x[1])) / 2)} mm or shorter.`);
    const outline = cs.flatMap((c) => arc(c, R)), kind = (k) => (k === 'chamfer' ? 'chamfer' : 'round-over'), layers = [];
    const rect = (w, hh) => [[0, 0], [w, 0], [w, hh], [0, hh]];
    const push = (name, outer, holes, edges, z0, z1) => layers.push({ k: layers.length, name, outer: [outer], inner: [], region: [outer], solid: true, holes, edges, z0, z1, inset: 0, forced: null, t, qty: 1 });
    const capEdge = (face, r, k) => {
      if (!(r > 0)) return []; const has = face === 'top' ? on('Top') : on('Bottom'), F = face === 'top' ? 'Top' : 'Bottom';
      if (!has) { edgeNotes.push(`${F} ${kind(k)} ${r} mm: left out, because there is no ${face} panel.`); return []; }
      const rr = Math.min(r, t); if (r > t) warn.push(`${F} ${kind(k)} ${r} mm is bigger than the panel. It is cut at ${t} mm.`);
      if ((face === 'top' ? Q.topScrew : Q.botScrew) && rr + Q.thr / 2 > t / 2) warn.push(`The ${face} edge ${kind(k)} of ${rr} mm reaches the screw holes, which sit ${t / 2} mm from the edge. Use a smaller edge or turn the ${face} screw holes off.`);
      edgeNotes.push(`${F} ${kind(k)} ${rr} mm: cut on the CNC on the ${face} panel${face === 'bottom' ? ', which lies face down' : ''}.`);
      return [{ face, kind: k || 'round', r: rr, cnc: true }];
    };
    const eTop = capEdge('top', P.rTop, P.topKind), eBot = capEdge('bottom', P.rBot, P.botKind), caps = (x) => (x ? capPts.map((p) => ({ p, ...capHole })) : []);
    if (on('Bottom')) push('Bottom', outline, caps(Q.botScrew), eBot, 0, t);
    for (const w of walls) if (w.on) push(w.name, rect(w.L, h), w.holes, [], zb, zb + h);
    if (on('Top')) push('Top', outline, caps(Q.topScrew), eTop, H - t, H);
    const nPanels = layers.length, panels = { walls, corners: cs, cut, R, h, zb, pieces, ph, slabs, Q, inside, sheet, hasTop: on('Top'), hasBottom: on('Bottom') };
    const big = Math.max(0, Math.floor(Math.min(...cs.map((c, i) => rodMax(panels, i, t))) + 1e-6));
    if (Q.rod > big) warn.push(`Dowel holes of Ø${r1(Q.rod)} don’t fit into the corner piece, so they are left out. ${big >= 3 ? `The biggest that fits is Ø${big}.` : 'Make the straight part after the curve longer.'}`);
    // corner layers: one part per angle, laid with its first side along X, with the number needed for the whole box
    if (sheet) {
      const by = new Map(); cs.forEach((c, i) => { const k = Math.round(c.turn * 10); by.set(k, [...(by.get(k) || []), i]); });
      for (const is of by.values()) {
        const c = cs[is[0]], q = post(panels, is[0], t), tf = (p) => { const d = sub(p, c.c); return [dot(d, c.u0), cross(c.u0, d)]; }, o = (Q.relief ? relieved(q, Q.cutter / 2 + 0.25) : q.full).map(tf);
        const nm = by.size > 1 ? `Corner ${r1(180 - c.turn)}°` : 'Corner', hs = q.holes.map((x) => ({ p: tf(x.p), r: x.r })), two = Q.join && q.back ? joined(o, hs, q.back.map(tf), Q.saw) : null;
        const part = (name, shape, holes, qty, of, mill, z0) => {
          if (!qty) return;
          push(name, shape, holes.map((x) => ({ ...x, d: 2 * x.r, blind: false, dowel: true })), [], z0, z0 + ct - mill);
          Object.assign(layers[layers.length - 1], { t: ct, qty, of, places: is.length, corner: true, mill, marks: of > 1 ? [two.cut] : [] });
        };
        // pairs first; an odd layer that is left over is cut on its own
        const add = (x, per, mill, z0) => { const all = is.length * per, pairs = two ? Math.floor(all / 2) : 0; part(`${nm} pair${x}`, two && two.outer, two ? two.holes : [], pairs, 2, mill, z0); part(nm + x, o, hs, all - 2 * pairs, 1, mill, z0); };
        if (fit.n) add('', fit.n, 0, zb);
        // the same shape, milled down on the CNC before it is cut out
        if (fit.thin.length) add(` top, mill to ${r1(fit.thin[0])} mm`, fit.thin.length, ct - fit.thin[0], zb + fit.n * ct);
      }
    }
    const nCaps = (on('Top') && Q.topScrew ? 1 : 0) + (on('Bottom') && Q.botScrew ? 1 : 0);
    return { panels, layers, warn, edgeNotes, bom: [], n: nPanels, H, all, base, bb: ST.bbox([outline]), autoR, maxR,
      corner: { R, places: n, pieces, h: ph, count: n * pieces, sheet, thin: sheet ? fit.thin : [], drilled: sheet ? drilled.map((k) => k + 1) : [] }, screws: { corner: walls.reduce((s, w) => s + (w.on ? w.holes.length : 0), 0), cap: capPts.length * nCaps } };
  }
  // biggest hole along the height of the corner piece: 3 mm of material along the panel side, 2 mm across it
  const rodMax = (p, i, t) => Math.min(p.cut[i] - p.R * p.corners[i].k - 6, t + p.Q.tol + p.Q.armT - 4);
  // plan of the corner piece at corner i: its whole outline, the same split into the solid part between the panels
  // and the two arms behind them (for drawing), and the holes that run along its height
  function post(p, i, t) {
    const c = p.corners[i], { arm, armT, rod, tol } = p.Q, T = t + tol, D = T + armT, m0 = [-c.u0[1], c.u0[0]], m1 = [-c.u1[1], c.u1[0]], back = [-c.u0[0], -c.u0[1]];
    const a = at(c.c, c.u0, -p.cut[i]), b = at(c.c, c.u1, p.cut[i]), tidy = (l) => l.filter((q, k) => len(sub(q, l[(k + 1) % l.length])) > 1e-3);
    // the inside stays a sharp corner, unless the radius is so big that the piece would get thinner in the bend
    const ci = at(at(c.c, c.u0, -D * c.k), m0, D), inn = arc({ ...c, c: ci }, Math.max(0, p.R - D)).reverse(), out = [a, ...arc(c, p.R), b];
    // the inside corner filled up to a straight line between the arms: from end to end when the screws come from
    // outside, else only so far that a drill and a screw still reach the arms at a right angle
    const reach = p.cut[i] + (p.inside ? Math.min(arm, p.Q.sx - 12) : arm), filled = p.Q.fill && reach > Math.max(D * c.k, p.R * c.k) + 5;
    const f1 = at(at(c.c, c.u1, reach), m1, D), f0 = at(at(c.c, back, reach), m0, D), mid = filled ? [f1, f0] : inn;
    const wing = (o, u, m) => { const q = at(o, m, T), e = at(q, u, arm), w = [q, e, at(e, m, armT), at(q, m, armT)]; return ST.area(w) < 0 ? w.reverse() : w; };
    const eb = at(at(b, m1, T), c.u1, arm), ea = at(at(a, m0, T), back, arm), d = (p.R * c.k + p.cut[i]) / 2, room = rod <= rodMax(p, i, t) + 1e-9;
    return { full: tidy([...out, at(b, m1, T), eb, at(eb, m1, armT), ...mid, at(ea, m0, armT), ea, at(a, m0, T)]), poly: tidy([...out, at(b, m1, D), ...inn, at(a, m0, D)]),
      // the back: one straight line from arm end to arm end, so two pieces can lie back to back
      back: filled && reach > p.cut[i] + arm - 1e-6 ? [f1, f0] : null, fill: filled ? tidy([f1, ...inn, f0]) : null, seats: [at(b, m1, T), at(a, m0, T)], before: wing(a, back, m0), after: wing(b, c.u1, m1), holes: rod > 0 && room ? [at(at(c.c, back, d), m0, D / 2), at(at(c.c, c.u1, d), m1, D / 2)].map((q) => ({ p: q, r: rod / 2 })) : [] };
  }
  // outline with a round relief of radius r in the two inside corners where the panels sit: a round cutter can't
  // reach into them, and what it leaves would hold the panel's edge off the corner piece
  function relieved(q, r) {
    const l = q.full, n = l.length, out = [];
    l.forEach((p, i) => {
      if (!q.seats.some((x) => len(sub(x, p)) < 1e-6)) { out.push(p); return; }
      const a = l[(i - 1 + n) % n], b = l[(i + 1) % n], d = r * Math.SQRT2, la = len(sub(a, p)), lb = len(sub(b, p));
      if (la < d + 0.5 || lb < d + 0.5) { out.push(p); return; } // no room for it
      const s = at(p, sub(a, p), d / la), e = at(p, sub(b, p), d / lb), o = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2], v = sub(s, o), dir = cross(v, sub(p, o)) > 0 ? 1 : -1;
      for (let k = 0; k <= 24; k++) { const w = (dir * Math.PI * k) / 24; out.push([o[0] + v[0] * Math.cos(w) - v[1] * Math.sin(w), o[1] + v[0] * Math.sin(w) + v[1] * Math.cos(w)]); }
    });
    return out;
  }
  // two pieces as one part, back to back: the second is the first turned by 180°, a saw cut away from it
  function joined(l, holes, [f1, f0], saw) {
    const d = sub(f0, f1), L = len(d), n = [d[1] / L, -d[0] / L], m = at([(f1[0] + f0[0]) / 2, (f1[1] + f0[1]) / 2], n, saw / 2), turn = (p) => [2 * m[0] - p[0], 2 * m[1] - p[1]];
    const i = l.findIndex((p) => len(sub(p, f0)) < 1e-6), run = [...l.slice(i), ...l.slice(0, i)]; // from f0 round to f1
    return { outer: [...run, ...run.map(turn)].filter((p, k, a) => len(sub(p, a[(k + 1) % a.length])) > 1e-3), holes: [...holes, ...holes.map((h) => ({ ...h, p: turn(h.p) }))], cut: [at(f1, n, saw / 2), at(f0, n, saw / 2)] };
  }
  return { build, post, stackFit, CT, sides, corners, DEF };
})();
if (typeof module !== 'undefined') module.exports = PANELS;
