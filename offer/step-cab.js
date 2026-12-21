/* =====================================================================
   Dėdės Baldai · STEP → Builder cabinets with their exact boards (pure logic)
   ---------------------------------------------------------------------
   DBStepCab.build(cls, picks, o) → { cabs: [{ key, def, r }], layout, looks }
     cls   — DBStepQ.classify(model): the STEP's parts by cabinet, Y up
     picks — Map(keyOf(item) → { mat, edges:[front, back, left, right], code })
   Each cabinet as the Builder engine would give it (def = its definition, r = buildCabinet's result:
   panels with their place, doors / drawers, legs, fittings), but every board is the STEP's own board
   in its own place — the same thing the drawings program (db_drawings builder_sheets.py) feeds the
   Builder's drawings.js. Used for the offer's front / 3-D / room views and for the drawings PDF.
   Cabinet axes (the engine's): x right from the carcass left side, y from the carcass front to the
   back, z up from the underside of the carcass bottom.
   ===================================================================== */
(function (root) {
  'use strict';
  const CARC = ['side', 'top', 'bottom', 'back', 'hdf', 'shelf'];
  const DRAWER_WORDS = ['TANDEMBOX', 'MERIVOBOX', 'TANDEM', 'RUNNER', 'LEGRABOX', 'MOVENTO', 'KULKIN', 'BEGEL', 'BĖGEL'];
  const HINGE_WORDS = ['CLIP', 'HINGE', 'LANKST', 'MODUL', 'SENSYS', 'VYRIS', 'VYRIAI', 'SALICE'];
  const isHinge = nm => { const u = String(nm || '').toUpperCase(); return HINGE_WORDS.some(w => u.includes(w)) || /(^|[^0-9])7[15-9][BTMZ]\d{3}/.test(u); };
  const r1 = v => Math.round(v * 10) / 10;
  const keyOf = it => it.bb.map(v => Math.round(v)).join(',');
  const union = bs => bs.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.min(u[2], b[2]), Math.max(u[3], b[3]), Math.max(u[4], b[4]), Math.max(u[5], b[5])],
    [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const uid = () => Math.random().toString(36).slice(2, 10);

  /* which way the cabinet looks: its fronts lie on that side of the carcass (else away from its back); world, Y up */
  function normalOf(g) {
    const carc = g.items.filter(it => it.kind === 'board' && CARC.includes(it.role));
    const cb = union((carc.length ? carc : g.items.filter(it => it.kind === 'board')).map(it => it.bb));
    const votes = {}, vote = (k, s, w) => { const key = k + ':' + s; votes[key] = (votes[key] || 0) + w; };
    const thinH = b => { const d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]]; return d[0] <= d[2] ? 0 : 2; };
    g.items.filter(it => it.kind === 'board' && it.role === 'front').forEach(it => {
      const d = [it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]]; if (d[1] < d[0] && d[1] < d[2]) return;   // lying flat
      const k = thinH(it.bb), c = (it.bb[k] + it.bb[k + 3]) / 2, cc = (cb[k] + cb[k + 3]) / 2; if (Math.abs(c - cc) < 1) return;
      vote(k, c > cc ? 1 : -1, d[1] * (k === 0 ? d[2] : d[0]));
    });
    if (!Object.keys(votes).length) g.items.filter(it => it.kind === 'board' && (it.role === 'back' || it.role === 'hdf')).forEach(it => {
      const k = thinH(it.bb), c = (it.bb[k] + it.bb[k + 3]) / 2, cc = (cb[k] + cb[k + 3]) / 2; if (Math.abs(c - cc) < 1) return;
      vote(k, c > cc ? -1 : 1, 1);
    });
    let best = null; Object.keys(votes).forEach(k => { if (!best || votes[k] > votes[best]) best = k; });
    if (!best) return (cb[3] - cb[0]) >= (cb[5] - cb[2]) ? [0, 0, 1] : [1, 0, 0];
    const [k, s] = best.split(':').map(Number); return k === 0 ? [s, 0, 0] : [0, 0, s];
  }
  /* a world box turned so the cabinet's front faces +z (x right as seen from the front) */
  function turner(n) {
    if (n[2] === 1) return b => b.slice();
    if (n[2] === -1) return b => [-b[3], b[1], -b[5], -b[0], b[4], -b[2]];
    if (n[0] === 1) return b => [-b[5], b[1], b[0], -b[2], b[4], b[3]];
    return b => [b[2], b[1], -b[3], b[5], b[4], -b[0]];
  }
  /* a part in cabinet axes */
  function Box(it, cb, X0, ZF, Y0) {
    this.it = it; this.role = it.role; this.nm = String(it.name || '').toUpperCase();
    this.x0 = cb[0] - X0; this.x1 = cb[3] - X0; this.y0 = ZF - cb[5]; this.y1 = ZF - cb[2]; this.z0 = cb[1] - Y0; this.z1 = cb[4] - Y0;
  }
  Box.prototype.dx = function () { return this.x1 - this.x0; };
  Box.prototype.dy = function () { return this.y1 - this.y0; };
  Box.prototype.dz = function () { return this.z1 - this.z0; };
  Box.prototype.thin = function () { const d = [this.dx(), this.dy(), this.dz()]; return d.indexOf(Math.min(d[0], d[1], d[2])); };
  Box.prototype.t = function () { return Math.min(this.dx(), this.dy(), this.dz()); };
  Box.prototype.cx = function () { return (this.x0 + this.x1) / 2; };
  Box.prototype.cz = function () { return (this.z0 + this.z1) / 2; };
  /* a box → L, W, T and the engine's place: point = o + a·u + b·v − c·n */
  function place(b) {
    const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1], d = [0, 1, 2].map(k => hi[k] - lo[k]);
    const kt = d.indexOf(Math.min(d[0], d[1], d[2])), rest = [0, 1, 2].filter(k => k !== kt).sort((a, c) => d[c] - d[a]);
    const ax = k => [0, 1, 2].map(i => i === k ? 1 : 0), o = lo.slice(); o[kt] = hi[kt];
    return { L: r1(d[rest[0]]), W: r1(d[rest[1]]), T: r1(d[kt]), place: { o: o.map(r1), u: ax(rest[0]), v: ax(rest[1]), n: ax(kt) } };
  }
  function drawerHw(names) {
    const s = names.join(' ');
    if (s.includes('MERIVOBOX')) return 'BLUM MERIVOBOX'; if (s.includes('TANDEMBOX')) return 'BLUM TANDEMBOX';
    if (s.includes('TANDEM') || s.includes('MOVENTO')) return 'BLUM TANDEM'; if (s.includes('KULKIN')) return 'GTV KULKINIAI H45';
    return 'BLUM TANDEMBOX';
  }
  const RAILS = { 'BLUM MERIVOBOX': [270, 300, 350, 400, 450, 500, 550, 600], 'BLUM TANDEMBOX': [270, 300, 350, 400, 450, 500, 550, 600, 650],
    'BLUM TANDEM': [250, 270, 300, 350, 400, 450, 500, 550, 600], 'GTV KULKINIAI H45': [300, 350, 400, 450, 500, 550] };
  function railLen(names, hw, depth) {
    for (const n of names) { const m = /(?:^|[^\d])(2[5-9]0|[3-6][05]0)(?!\d)/.exec(n); if (m) return +m[1]; }
    const opts = RAILS[hw] || [500], fit = opts.filter(v => v <= depth - 10); return fit.length ? fit[fit.length - 1] : opts[0];
  }
  /* a fitting's line in the drawings' list (as the SolidWorks BOM names it; db_drawings sheets.hw_item) */
  function hwItem(it) {
    const n = String(it.name || ''), u = n.toUpperCase();
    if (u.startsWith('OVAL TUBE SUPPORT')) return ['Vamzdžio laikiklis', 1];
    if (u.startsWith('OVAL TUBE')) return ['Drabužių vamzdis ' + Math.round(Math.max(it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2])) + ' mm', 1];
    if (it.role === 'legs') return ['Reg. kojelė 100 mm', 1];
    if (n.startsWith('TANDEMBOX Runner')) return ['TANDEMBOX stalčių komplektas', 0.5];
    if (n.startsWith('TANDEMBOX') || n.startsWith('Longside')) return null;
    if (u.startsWith('MERIVOBOX RUNNER')) return ['MERIVOBOX stalčių komplektas', 0.5];
    if (u.startsWith('MERIVOBOX')) return null;
    if (n.startsWith('Konfirmatas')) return ['Konfirmatas 5x40', 1];
    if (n.startsWith('WoodScrew') || n.startsWith('MEDSRAIGTIS')) return ['Medsraigčiai', 1];
    if (/^(DU232T|15_18|Hettich|Rastex)/.test(n)) return ['Ekscentrikas Rastex 15/18 + DU232T', 0.5];
    if (n.startsWith('Dowel')) return ['Kaištis 8x30', 1];
    if (u.startsWith('CLIP TOP')) return ['Lankstas Blum CLIP top', 1];
    if (u.startsWith('CLIP')) return ['Plokštelė Blum CLIP', 1];
    if (n.startsWith('MODUL')) return null;
    if (/^LENT_DIGIS|LENT.*HOLES/i.test(n)) return ['Lentynų laikikliai', 1];
    return [it.short || n.split('_')[0], 1];
  }

  /* ------------------------------------------------------------------ one cabinet */
  function cabinet(g, ci, picks, o) {
    const n = normalOf(g), T = turner(n);
    const items = g.items.filter(it => it.kind !== 'room' && it.kind !== 'skip' && it.bb);
    const tb = new Map(items.map(it => [it, T(it.bb)]));
    const body = items.filter(it => it.kind === 'board' && CARC.includes(it.role));
    if (body.length < 2) return null;
    const bb = union(body.map(it => tb.get(it)));
    let X0 = bb[0], ZF = bb[5]; const Y0 = bb[1];
    const nt = body.filter(it => it.role !== 'top');
    if (nt.length) { const zf2 = Math.max(...nt.map(it => tb.get(it)[5])); if (zf2 < ZF - 1) ZF = zf2; bb[2] = Math.min(...nt.map(it => tb.get(it)[2])); bb[5] = ZF; }
    let B = items.map(it => new Box(it, tb.get(it), X0, ZF, Y0));
    let W = bb[3] - bb[0]; const H = bb[4] - bb[1], D = bb[5] - bb[2];
    let xshift = 0;
    const tall = B.filter(b => b.role === 'side' && b.thin() === 0 && b.dz() > 0.5 * H);
    if (tall.length >= 2) { const xs0 = Math.min(...tall.map(b => b.x0)), xs1 = Math.max(...tall.map(b => b.x1));
      if ((xs0 > 1 || xs1 < W - 1) && xs1 - xs0 > 0.6 * W) { B.forEach(b => { b.x0 -= xs0; b.x1 -= xs0; }); W = xs1 - xs0; xshift = xs0; } }
    const sides = B.filter(b => b.role === 'side' && b.thin() === 0);
    const t = sides.length ? Math.min(...sides.map(b => b.t())) : 18;
    const xl = sides.length ? Math.min(...sides.map(b => b.x0)) : 0, xr = sides.length ? Math.max(...sides.map(b => b.x1)) : W;
    const legsB = B.filter(b => b.role === 'legs');
    const legH = legsB.length ? r1(-Math.min(...legsB.map(b => b.z0))) : 0;
    const dish = /INDAPLOV|DISHWASH/i.test(String(g.short || '') + ' ' + String(g.name || ''));   // the dishwasher's place: rails (surišimas) up under the worktop, the machine under them
    const hang = !legsB.length && !!g.hung && !dish;
    const type = hang ? 'PAKABINAMOS' : H > 1000 ? 'ŪKINĖ' : 'PASTATOMOS';
    const matOf = it => { const pk = picks.get(keyOf(it)) || {}; return pk.mat || pk.code || ''; };
    const pick = it => picks.get(keyOf(it)) || {};
    const cname = String(g.short || g.name || 'SP').replace(/[^A-Za-z0-9_\-ĄČĘĖĮŠŲŪŽąčęėįšųūž]+/g, '_').replace(/^_+|_+$/g, '');
    const pname = o.project || 'STEP', base = pname + '_' + (ci + 1) + '_' + cname;

    const fronts = B.filter(b => b.role === 'front');
    const gear = B.filter(b => (b.role === 'drawer_wood' || ((b.role === 'metal' || b.role === 'other') && DRAWER_WORDS.some(w => b.nm.includes(w)))) && !b.nm.includes('CARGO'));
    const hparts = B.filter(b => (b.role === 'hw' || b.role === 'metal') && isHinge(b.nm));
    const hinges = [];
    hparts.slice().sort((a, b) => a.cx() - b.cx() || a.cz() - b.cz()).forEach(h => { if (!hinges.some(q => Math.abs(q[0] - h.cx()) < 45 && Math.abs(q[1] - h.cz()) < 45)) hinges.push([h.cx(), h.cz()]); });
    const gearOf = b => gear.filter(q => q.z0 < b.z1 - 5 && q.z1 > b.z0 + 5 && q.x1 > b.x0 && q.x0 < b.x1 && (q.y1 > 50 || q.role === 'drawer_wood') && q.y0 >= b.y1 - 2);
    const hingesOf = b => hinges.filter(h => b.x0 - 8 <= h[0] && h[0] <= b.x1 + 8 && b.z0 - 8 <= h[1] && h[1] <= b.z1 + 8);
    // doors with no hinges modelled (none in the cabinet): the Builder's 'auto' rule — a row left → right hinged on the left but the last
    const auto = new Map();
    const free = fronts.filter(b => !hinges.length && b.dz() > 250 && !gearOf(b).length && !(b.y1 > 2)).sort((a, b) => a.x0 - b.x0), rows = [];
    free.forEach(b => { const row = rows.find(rw => { const a = rw[rw.length - 1]; return b.x0 - a.x1 < 12 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.5 * Math.min(a.dz(), b.dz()); });
      if (row) row.push(b); else rows.push([b]); });
    rows.forEach(rw => rw.forEach((b, k) => auto.set(b, k < rw.length - 1 ? 'left' : 'right')));

    const panels = [], names = new Set();
    const add = (b, role, key, extra) => {
      const pl = place(b); let name = base + '_' + key; while (names.has(name)) name += '_'; names.add(name);
      const pk = pick(b.it), e = pk.edges || ['', '', '', ''];
      const p = { _it: b.it, name, role, L: pl.L, W: pl.W, T: pl.T, mat: matOf(b.it), place: pl.place, holes: [], edges: [], warnings: [],
        eb: { y0: e[0] || '', y1: e[1] || '', x0: e[2] || '', x1: e[3] || '' }, key, cab: ci + 1, short: (ci + 1) + '-' + key.replace(/_/g, '-'), stepKey: keyOf(b.it), code: pk.code || '', solid: String(b.it.name || ''), detale: String(b.it.short || '') };
      if (extra) Object.assign(p, extra);
      panels.push(p); b.panel = p; return p;
    };
    const roleOrder = { back: 1, bottom: 2, hdf: 3, other: 4, shelf: 5, side: 6, top: 7 };
    const used = {};
    B.slice().sort((a, b) => (roleOrder[a.role] || 9) - (roleOrder[b.role] || 9) || a.z0 - b.z0 || a.x0 - b.x0).forEach(b => {
      const r_ = b.role; let role;
      if (b.it.kind !== 'board') return;
      if (r_ === 'side') {
        if (b.thin() === 0) role = sides.length === 1 ? (b.cx() < W / 2 ? 'KAIRE' : 'DESINE')   // one side only (an open end): the half it stands in
          : b.x0 <= xl + 1 && !sides.some(q => q.x0 < b.x0 - 1) ? 'KAIRE' : b.x1 >= xr - 1 ? 'DESINE' : 'PERTVARA';
        else role = b.y0 > D / 2 ? 'NUGARA' : 'PRIEKIS';
      } else if (r_ === 'bottom') role = b.z0 < t + 5 ? 'DUGNAS' : 'LENTYNA';
      else if (r_ === 'top') {
        if (b.thin() === 2 && b.dy() > 0.5 * D) role = b.z1 > H - t - 5 ? 'VIRSUS' : 'LENTYNA';
        else if (b.z1 < H / 2) role = 'JUOSTA_APACIA_V';
        else if (b.y0 < D / 2) role = 'JUOSTA_PRIEKIS';
        else role = b.thin() === 2 ? 'JUOSTA_GALAS_H' : 'JUOSTA_GALAS_V';
      } else if (r_ === 'shelf') role = ['PERTVARA', 'NUGARA', 'LENTYNA'][b.thin()];
      else if (r_ === 'back') role = b.t() <= 6 ? 'PLAUSAS' : 'NUGARA';
      else if (r_ === 'hdf') role = 'PLAUSAS';
      else if (r_ === 'other' && !DRAWER_WORDS.some(w => b.nm.includes(w)) && b.t() <= 40 && !b.nm.includes('IMITAC') && !b.nm.includes('DONAR')) role = ['PERTVARA', 'NUGARA', 'LENTYNA'][b.thin()];
      else return;
      used[role] = (used[role] || 0) + 1;
      add(b, role, used[role] === 1 ? role : role + used[role]);
    });
    const cnt = {}; panels.forEach(p => { cnt[p.role] = (cnt[p.role] || 0) + 1; });
    const seen = {};
    panels.forEach(p => { if (cnt[p.role] > 1 && p.role !== 'KAIRE' && p.role !== 'DESINE') { seen[p.role] = (seen[p.role] || 0) + 1; p.key = p.role + seen[p.role]; p.short = (ci + 1) + '-' + p.key.replace(/_/g, '-'); p.name = base + '_' + p.key; } });

    // fronts: drawers (a drawer box / runners behind), doors (hinges, or the Builder's rule), inner fronts
    const doors = [], drawers = [], fT = 18; let nf = 0;
    fronts.slice().sort((a, b) => b.z1 - a.z1 || a.x0 - b.x0).forEach(b => {
      const gq = gearOf(b), hs = hingesOf(b); let inner = b.y1 > 2;
      if (inner && gq.length && !hs.length && b.y0 > -2 && b.y1 <= fT + 4) inner = false;
      nf++;
      if (gq.length && !hs.length && !inner) {
        const p = add(b, 'FASADAS', 'FASADAS' + nf, { drawer: true }), nms = gq.map(q => q.nm), hw = drawerHw(nms);
        drawers.push({ w: r1(b.dx()), h: r1(b.dz()), bottom: r1(b.z0), x: r1(b.x0), hw, sec: 0, idx: drawers.length, col: 0, pname: p.name, box: true, rail: railLen(nms, hw, D) });
        gq.forEach(q => { if ((q.role === 'drawer_wood' || q.role === 'other') && q.it.kind === 'board' && q.t() >= 8 && !q.panel) {
          const role = q.thin() === 2 ? 'STALC_DUGNAS' : q.thin() === 1 && q.y0 > 50 ? 'STALC_GALAS' : q.thin() === 1 ? 'STALC_PRIEKIS' : 'STALC_SONAS';
          add(q, role, 'STALC' + drawers.length + '_' + role.slice(6), { drawerOf: p.name }); } });
      } else if (inner) add(b, 'PRIEKIS', 'PRIEKIS' + nf);
      else {
        let side = null;
        if (hs.length) { const hx = hs.reduce((s, h) => s + h[0], 0) / hs.length, hz = hs.reduce((s, h) => s + h[1], 0) / hs.length;
          side = Math.abs(hz - b.cz()) / Math.max(b.dz(), 1) > Math.abs(hx - b.cx()) / Math.max(b.dx(), 1) + 0.15 ? null : hx < b.cx() ? 'left' : 'right'; }
        else side = auto.get(b) || null;
        const isDoor = side != null || hs.length > 0;
        const p = add(b, isDoor ? 'DURYS' : 'FASADAS', (isDoor ? 'DURYS' : 'FASADAS') + nf);
        if (side != null) p.hingeLeft = side === 'left';
        if (isDoor) doors.push({ w: r1(b.dx()), h: r1(b.dz()), x: r1(b.x0), z: r1(b.z0), sec: 0, col: 0, hingeLeft: side === 'left', hinged: hs.length > 0 && side != null,
          ys: hs.slice().sort((a, c) => a[1] - c[1]).map(h => r1(h[1] - b.z0)), fridge: false, cargo: false });
      }
    });
    ['FASADAS', 'DURYS', 'PRIEKIS'].forEach(role => {
      const ps = panels.filter(p => p.role === role);
      ps.forEach((p, k) => { const old = p.name, kk = ps.length === 1 ? role : role + (k + 1);
        p.key = kk; p.short = (ci + 1) + '-' + kk; p.name = base + '_' + kk;
        panels.forEach(q => { if (q.drawerOf === old) q.drawerOf = p.name; }); drawers.forEach(d => { if (d.pname === old) d.pname = p.name; }); });
    });
    drawers.forEach((d, k) => panels.forEach(q => { if (q.drawerOf === d.pname) { const sub = q.key.includes('_') ? q.key.split('_').slice(1).join('_') : q.key;
      q.key = 'STALC' + (k + 1) + '_' + sub; q.short = (ci + 1) + '-STALC' + (k + 1) + '-' + sub; q.name = base + '_STALC' + (k + 1) + '_' + sub; } }));
    // boards left over (imitation fronts, fillers): drawn as they are, listed with the cabinet
    B.filter(b => b.it.kind === 'board' && !b.panel && b.t() >= 3 && b.t() <= 45 && b.role !== 'worktop' && b.role !== 'plinth').forEach(b => {
      used.X = (used.X || 0) + 1; const nm = (b.it.short || 'DETALE').toUpperCase().replace(/[^A-Z0-9ĄČĘĖĮŠŲŪŽ]+/g, '_').slice(0, 24) || 'DETALE';
      add(b, /IMITAC|FASAD/.test(b.nm) ? 'FASADAS' : 'PRIEKIS', nm + (used.X > 1 ? used.X : ''), { extraBoard: true }); });
    // legs
    const legs = [];
    legsB.forEach(b => { if (b.z1 > 1) return; const x = b.cx(), y = (b.y0 + b.y1) / 2;
      const l = legs.find(q => Math.abs(q.x - x) < 30 && Math.abs(q.y - y) < 30);
      if (l) { l.h = Math.max(l.h, -b.z0); l.d = Math.max(l.d, b.dx()); } else legs.push({ x: r1(x), y: r1(y), d: r1(Math.min(60, b.dx())), h: r1(-b.z0) }); });
    legs.forEach(l => { if (l.h <= 15) l.feet = true; });
    // connectors → edge bores on the board they go into (the coloured lines of the exploded view)
    const bx = B.filter(b => b.panel);
    B.filter(b => b.role === 'hw').forEach(h => {
      const u = h.nm; let d = 0, depth = 0;
      if (u.startsWith('KONFIRMAT') || u.includes('CONFIRMAT')) { d = 5; depth = 50; } else if (u.startsWith('DOWEL') || u.includes('KAIST')) { d = 8; depth = 27; }
      else if (/^(DU232|15_18|HETTICH|RASTEX)/.test(u) && u.includes('DU232')) { d = 8; depth = 34; } else return;
      const c = [(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2, (h.z0 + h.z1) / 2], ext = [h.dx(), h.dy(), h.dz()], ax = ext.indexOf(Math.max(...ext));
      for (const b of bx) {
        const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1]; if (![0, 1, 2].every(k => lo[k] - 1 <= c[k] && c[k] <= hi[k] + 1)) continue;
        const p = b.panel, ku = p.place.u.indexOf(1), kv = p.place.v.indexOf(1); if (ax !== ku && ax !== kv) continue;
        if (Math.min(c[ax] - lo[ax], hi[ax] - c[ax]) > 70) continue;
        const near0 = c[ax] - lo[ax] < hi[ax] - c[ax];
        p.edges.push(ax === ku ? { edge: near0 ? 'x0' : 'x1', pos: r1(c[kv] - lo[kv]), d, depth } : { edge: near0 ? 'y0' : 'y1', pos: r1(c[ku] - lo[ku]), d, depth });
        break;
      }
    });
    const kinds = {}; panels.forEach(p => p.edges.forEach(e => { const k = e.d === 5 ? 'confirmat' : Math.abs(e.depth - 27) < 0.5 ? 'dowel' : 'cam'; kinds[k] = 1; }));
    /* LEDs: the grooves cut for them in the boards (step-quote groovesOf) → the part's grooves (drawn and routed as the Builder's
       LED_PROFILE_DRAG_ON_EDGE) and a glowing strip in the pictures; a model with no groove but LED parts: those parts */
    const ledVis = [], ledDefs = [], ledM = {}, X1 = X0 + xshift;
    const toC = wb => { const q = T(wb); return [[q[0] - X1, q[3] - X1], [ZF - q[5], ZF - q[2]], [q[1] - Y0, q[4] - Y0]]; };
    const ledAt = p => /^DUGNAS/.test(p.role) ? 'bottom' : /^(VIRSUS|STOGAS|SURISIMAS)/.test(p.role) ? 'top' : /^KAIRE/.test(p.role) ? 'L' : /^DESINE/.test(p.role) ? 'R' : 'bottom';
    const ledName = w => w > 0 && w < 10 ? 'LED juosta neon flex (griovelis ' + Math.round(w) + ' mm)' : 'LED profilis 16 mm (įleidžiamas)';
    panels.forEach(p => { const gs = p._it && p._it.grooves; if (!gs || !p.place) return;
      const P = p.place, ku = P.u.indexOf(1), kv = P.v.indexOf(1), kn = P.n.indexOf(1); if (ku < 0 || kv < 0 || kn < 0) return;
      gs.forEach(q => { const e = toC(q.bb);
        const a0 = Math.max(0, e[ku][0] - P.o[ku]), a1 = Math.min(p.L, e[ku][1] - P.o[ku]), b0 = Math.max(0, e[kv][0] - P.o[kv]), b1 = Math.min(p.W, e[kv][1] - P.o[kv]);
        const c0 = P.o[kn] - e[kn][1], c1 = P.o[kn] - e[kn][0]; if (!(a1 - a0 > 1 && b1 - b0 > 0.5)) return;
        const face = c0 < p.T - c1 ? 'A' : 'B', g = { x0: r1(a0), x1: r1(a1), y0: r1(b0), y1: r1(b1), face, depth: r1(c1 - c0), led: true, name: 'LED_PROFILE_DRAG_ON_EDGE' };
        (p.grooves = p.grooves || []).push(g); p.note = (p.note ? p.note + ', ' : '') + 'LED griovelis ' + r1(b1 - b0) + '×' + g.depth + (face === 'A' ? '' : ' (kitoje pusėje)');
        const nm = ledName(b1 - b0); ledM[nm] = (ledM[nm] || 0) + (a1 - a0);
        const tA = face === 'A' ? 0 : p.T, tB = face === 'A' ? Math.min(2, g.depth) : p.T - Math.min(2, g.depth), pts = [];
        [a0, a1].forEach(a => [b0 + 1, b1 - 1].forEach(b => [tA, tB].forEach(c => pts.push([0, 1, 2].map(k => P.o[k] + a * P.u[k] + b * P.v[k] - c * P.n[k])))));
        const ev = [0, 1, 2].map(k => [Math.min(...pts.map(v => v[k])), Math.max(...pts.map(v => v[k]))]), at = ledAt(p);
        ledVis.push({ at, e: ev });
        // the same LED as the Builder keeps it (c.leds): which part, into the cabinet or out, from the front edge, open or closed ends
        const pc = [0, 1, 2].map(k => P.o[k] + p.L / 2 * P.u[k] + p.W / 2 * P.v[k] - p.T / 2 * P.n[k]), mid = [W / 2, D / 2, H / 2];
        const openDir = face === 'A' ? P.n : P.n.map(v => -v), inward = [0, 1, 2].reduce((s2, k) => s2 + openDir[k] * (mid[k] - pc[k]), 0) > 0;
        const closed = a0 > 1 || p.L - a1 > 1;
        ledDefs.push({ at, side: inward ? 'in' : 'out', from: r1(Math.max(0, e[1][0] - Math.min(P.o[1], P.o[1] + p.L * P.u[1] + p.W * P.v[1]))), ends: closed ? 'closed' : 'open',
          end: closed ? r1(Math.min(a0, p.L - a1)) : undefined, w: r1(b1 - b0), depth: g.depth, step: true }); }); });
    if (!ledVis.length) {
      const kept = [];
      B.filter(b => b.role === 'led').sort((a, b) => (b.dx() * b.dy() * b.dz()) - (a.dx() * a.dy() * a.dz())).forEach(b => {
        const len = Math.max(b.dx(), b.dy(), b.dz()); if (len < 60) return;
        if (kept.some(k2 => k2.x0 < b.x1 && b.x0 < k2.x1 && k2.y0 < b.y1 && b.y0 < k2.y1 && k2.z0 < b.z1 && b.z0 < k2.z1)) return;   // the strip inside its profile
        kept.push(b); const nm = ledName([b.dx(), b.dy(), b.dz()].sort((x, y) => y - x)[1]); ledM[nm] = (ledM[nm] || 0) + len;
        ledVis.push({ at: b.z1 < H / 2 ? 'bottom' : 'top', e: [[b.x0, b.x1], [b.y0, b.y1], [b.z0, b.z1]] }); });
    }
    // fittings as the SolidWorks BOM names them
    const hw = new Map(), sets = {};
    B.forEach(b => { if (b.role !== 'hw' && b.role !== 'metal' && b.role !== 'legs') return;   // (an LED part: role 'led', in metres above)
      const tm = /TANDEM (\d+) ?MM/.exec(b.nm);
      if (tm) { const k = 'BLUM TANDEM L=' + tm[1], zs = sets[k] = sets[k] || []; if (!zs.some(z => Math.abs(z - b.cz()) < 30)) { zs.push(b.cz()); hw.set(k, (hw.get(k) || 0) + 1); } return; }
      const x = hwItem(b.it); if (!x) return; hw.set(x[0], (hw.get(x[0]) || 0) + x[1]); });
    const hardware = [...hw.entries()].filter(e => Math.round(e[1]) > 0).map(e => ({ item: e[0], qty: Math.round(e[1]), unit: /komplekt/.test(e[0]) || sets[e[0]] ? 'kompl.' : 'vnt.' }));
    Object.keys(ledM).forEach(k => hardware.push({ item: k, qty: Math.round(ledM[k]) / 1000, unit: 'm' }));
    const firstMat = role => { const p = panels.find(q => q.role === role && q.mat); return p ? p.mat : ''; };
    const def = { id: 'stp' + uid(), name: g.short || g.name, type, W: r1(W), H: r1(H), D: r1(D), thick: r1(t), cols: 1, colW: [], dishwasher: false, dishWidth: r1(W), legH: legH || 100,
      mat: { carc: firstMat('KAIRE') || firstMat('DESINE') || firstMat('DUGNAS'), facade: firstMat('DURYS') || firstMat('FASADAS'), back: firstMat('PLAUSAS') || firstMat('NUGARA') },
      edge: { carc: '', facade: '' }, cnc: { joinery: 'confirmat', joints: {}, legs: legsB.length > 0, feet: legs.length > 0 && legs.every(l => l.feet), runnerMarks: true, tbFront: 'mark', hinges: true, hingeFix: 'screw', pins: 'shelf', railW: 100, top: 'full', backs: ['none'] },
      sections: [], extras: [], worktop: { on: false, mat: '', T: 38, over: 20, left: 0, right: 0, edge: '' }, vis: { L: false, R: false, B: false }, leds: ledDefs, hang };
    const r = { panels, warnings: [], hardware, legs, joints: Object.keys(kinds).map(k => ({ type: k })), seams: [],
      visual: { doors, drawers, hb: 0, leds: ledVis }, shelfInfo: [], dims: { W: r1(W), H: r1(H), D: r1(D), t: r1(t) }, fgaps: {} };
    return { key: g.key, no: g.no, dish, def, r, n, bbw: union(body.map(it => it.bb)), bbAll: union(items.filter(it => it.kind === 'board').map(it => it.bb)), xshift, legH, tf: { T, X0: X0 + xshift, ZF, Y0 }, picks };
  }

  /* ------------------------------------------------------------------ the room: walls from the way the cabinets look */
  function layout(cabs, extra, things) {
    if (!cabs.length) return null;
    const nk = n => n.join(',');
    /* an island: the cabinets facing one way whose backs stand well inside the room the other cabinets make (a kitchen island,
       a bar with its seating overhang behind) — no wall behind them. They go on that side's wall, which is open (not drawn),
       with the free floor behind them as their gap. */
    const backOf = (c, n) => n[0] === 1 ? c.bbw[0] : n[0] === -1 ? c.bbw[3] : n[2] === 1 ? c.bbw[2] : c.bbw[5];
    const isl = new Set(), byN = {}; cabs.forEach(c => { (byN[nk(c.n)] = byN[nk(c.n)] || []).push(c); });
    Object.keys(byN).forEach(k => { const n = byN[k][0].n, others = cabs.filter(c => nk(c.n) !== k); if (!others.length) return;
      const back = n[0] === 1 || n[2] === 1 ? Math.min(...byN[k].map(c => backOf(c, n))) : Math.max(...byN[k].map(c => backOf(c, n)));
      const ax = n[0] ? 0 : 2, lo = Math.min(...others.map(c => c.bbw[ax])), hi = Math.max(...others.map(c => c.bbw[ax + 3]));
      if ((n[0] === 1 || n[2] === 1) ? back > lo + 150 : back < hi - 150) byN[k].forEach(c => isl.add(c)); });
    const wallCabs = cabs.filter(c => !isl.has(c)), have = new Set(wallCabs.map(c => nk(c.n)));
    const order = [[0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 0]];
    let start = 0;
    for (let s = 0; s < 4; s++) { const seq = [0, 1, 2, 3].map(i => order[(s + i) % 4]); let k = -1; seq.forEach((n, i) => { if (have.has(nk(n))) k = i; });
      if (seq.slice(0, k + 1).every(n => have.has(nk(n)))) { start = s; break; } }
    const seq = [0, 1, 2, 3].map(i => order[(start + i) % 4]); let nw = 0; seq.forEach((n, i) => { if (have.has(nk(n)) || [...isl].some(c => nk(c.n) === nk(n))) nw = i + 1; });
    const rot = { '0,0,1': (x, z) => [x, z], '-1,0,0': (x, z) => [z, -x], '0,0,-1': (x, z) => [-x, -z], '1,0,0': (x, z) => [-z, x] }[nk(seq[0])];
    const wi = {}; seq.slice(0, nw).forEach((n, i) => { wi[nk(n)] = i; });
    const floor = Math.min(...cabs.map(c => c.bbw[1] - (c.legH || 0)));
    const foot = cabs.map(c => { const b = c.bbw, pts = [[b[0], b[2]], [b[0], b[5]], [b[3], b[2]], [b[3], b[5]]].map(p => rot(p[0], p[1]));
      return { c, x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1])) }; });
    const line = i => { const fs = foot.filter(q => wi[nk(q.c.n)] === i && !isl.has(q.c)); if (!fs.length) return null;
      return [Math.min(...fs.map(q => q.y0)), Math.max(...fs.map(q => q.x1)), Math.max(...fs.map(q => q.y1)), Math.min(...fs.map(q => q.x0))][i]; };
    const allx = foot.flatMap(q => [q.x0, q.x1]), ally = foot.flatMap(q => [q.y0, q.y1]);
    // the row's ends: every board of the cabinets (an imitation front, a filler) and the boards by them (worktop, plinth, end panels)
    cabs.map(c => c.bbAll).concat(extra || []).forEach(b => { if (!b) return; [[b[0], b[2]], [b[0], b[5]], [b[3], b[2]], [b[3], b[5]]].forEach(p => { const q = rot(p[0], p[1]); allx.push(q[0]); ally.push(q[1]); }); });
    let xmin = line(3), xmax = line(1), ymin = line(0), ymax = line(2);
    if (xmin == null) xmin = Math.min(...allx); if (xmax == null) xmax = Math.max(...allx); if (ymin == null) ymin = Math.min(...ally); if (ymax == null) ymax = Math.max(...ally);
    const P = [[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]], d = [[1, 0], [0, 1], [-1, 0], [0, -1]], lens = [xmax - xmin, ymax - ymin, xmax - xmin, ymax - ymin];
    const walls = []; for (let i = 0; i < nw; i++) { walls.push({ len: Math.max(300, Math.round(lens[i])) }); if (line(i) == null) walls[i].open = true; }   // no cabinet against it: an open side of the room
    const items = {}, hung = [];
    foot.forEach(q => { const i = wi[nk(q.c.n)];
      const a = Math.min(...[[q.x0, q.y0], [q.x0, q.y1], [q.x1, q.y0], [q.x1, q.y1]].map(p => (p[0] - P[i][0]) * d[i][0] + (p[1] - P[i][1]) * d[i][1]));
      const it = { wall: i, x: r1(a + (q.c.xshift || 0)) };
      if (q.c.def.hang) { it.z = r1(q.c.bbw[1] - floor); hung.push(it.z); }
      /* off the wall: a cabinet that stands in front of it in the model (fronts in line with deeper ones) keeps that gap behind
         its back — the room's "Atitraukta nuo sienos" (layout item gap), as the builder has it */
      const gap = [q.y0 - ymin, xmax - q.x1, ymax - q.y1, q.x0 - xmin][i];
      if (gap > 3 && (gap < 1000 || isl.has(q.c))) it.gap = r1(gap);
      if (isl.has(q.c)) it.island = true;
      if (q.c.dish && !q.c.def.hang) { const up = r1(q.c.bbw[1] - floor);   // the rails where they are: the unit from the floor up to them
        if (up > 5) { q.c.def.H = r1(q.c.def.H + up); q.c.def.legH = 0; q.c.def.cnc.legs = false; q.c.def.cnc.feet = false;
          (q.c.r.panels || []).forEach(p => { if (p.place && p.place.o) p.place.o[2] = r1(p.place.o[2] + up); });
          ((q.c.r.visual && q.c.r.visual.doors) || []).forEach(d => { d.z = r1((+d.z || 0) + up); });
          ((q.c.r.visual && q.c.r.visual.drawers) || []).forEach(d => { d.bottom = r1((+d.bottom || 0) + up); });
          if (q.c.r.dims) q.c.r.dims.H = q.c.def.H; q.c.tf.Y0 -= up; q.c.legH = 0; } }
      items[q.c.key] = it; });
    const tops = cabs.map(c => c.bbw[4] - floor).concat((extra || []).map(b => b[4] - floor));   // a loose board above the cabinets (a filler to the ceiling) is in the room too
    const cnt = {}; hung.forEach(z => { cnt[z] = (cnt[z] || 0) + 1; });
    const wallZ = hung.length ? +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] : 1450;
    const W = wallThings(things || [], rot, P, d, nw, floor, lens);
    return { walls, wallZ, roomH: Math.max(2600, Math.round(Math.max(...tops) + 100)), worktop: true, items, openings: [], points: W.points, stepObjs: W.objs };
  }
  /* the model's things on the walls — utilities (KOM_*), sockets, pipes, drains, radiators… and anything else small standing on a
     wall outside the cabinets (as db_drawings to_builder.wall_objects) — in the walls' coordinates: a along the wall from its
     start, z from the floor, d how far it comes out of the wall. Sockets, water and drains are the Builder's points too. */
  function wallThings(things, rot, P, d, nw, floor, lens) {
    const objs = [], points = [];
    things.forEach(it => {
      const k = it.wk || null, bb = it.bb; if (!bb) return;
      const pl = [[bb[0], bb[2]], [bb[0], bb[5]], [bb[3], bb[2]], [bb[3], bb[5]]].map(p => rot(p[0], p[1]));
      let best = null;
      for (let i = 0; i < nw; i++) {
        const nr = [-d[i][1], d[i][0]], b = pl.map(p => (p[0] - P[i][0]) * nr[0] + (p[1] - P[i][1]) * nr[1]), a = pl.map(p => (p[0] - P[i][0]) * d[i][0] + (p[1] - P[i][1]) * d[i][1]);
        const b0 = Math.min(...b), b1 = Math.max(...b), a0 = Math.min(...a), a1 = Math.max(...a);
        if (a1 < -150 || a0 > lens[i] + 150) continue;                 // not along this wall
        if (b0 < -200 || b0 > (k ? 300 : 80)) continue;                // not starting at this wall
        if (!k && b1 - b0 > 400) continue;                             // sticks far into the room: a free-standing thing
        if (!best || Math.abs(b0) < Math.abs(best.b0)) best = { b0, b1, i, a0, a1 };
      }
      if (!best) return;
      const kk = k || { tag: 'KT', name: 'Kita', color: '#6b4fa0', pt: null }, z0 = bb[1] - floor, z1 = bb[4] - floor;
      const o = { id: 'w' + (objs.length + 1), wall: best.i, a0: r1(best.a0), a1: r1(best.a1), z0: r1(z0), z1: r1(z1), d: r1(Math.max(0, best.b1)),
        kind: kk.tag, kname: kk.name, name: String(it.short || it.name || '').slice(0, 40), color: kk.color, pt: null };
      if (kk.pt) { const type = kk.pt === 'socket' && best.a1 - best.a0 > 120 ? 'socket2' : kk.pt, id = 'k' + (points.length + 1);
        points.push({ id, type, wall: best.i, x: r1((best.a0 + best.a1) / 2), z: r1((z0 + z1) / 2), step: true }); o.pt = id; }
      objs.push(o);
    });
    return { objs, points };
  }

  /* a world box in a cabinet's axes */
  function toCab(c, wb) { const b = c.tf.T(wb); return { x0: b[0] - c.tf.X0, x1: b[3] - c.tf.X0, y0: c.tf.ZF - b[5], y1: c.tf.ZF - b[2], z0: b[1] - c.tf.Y0, z1: b[4] - c.tf.Y0 }; }
  const thinOf = b => { const d = [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0]; return d.indexOf(Math.min(d[0], d[1], d[2])); };
  /* the boards of the model outside the cabinets: the worktop over them, the plinth under them (as db_drawings loose_extras) */
  function looseExtras(cabs, loose, picks) {
    const matOf = it => { const pk = picks.get(keyOf(it)) || {}; return pk.mat || pk.code || ''; };
    cabs.forEach(c => {
      const W = c.def.W, H = c.def.H;
      const others = cabs.filter(c2 => c2 !== c && c2.n.join() === c.n.join() && !c2.def.hang).map(c2 => { const b = toCab(c, c2.bbw); return [b.x0, b.x1]; });
      const bare = (a0, a1) => !others.some(q => Math.min(a1, q[1]) - Math.max(a0, q[0]) > 5);
      loose.forEach(it => {
        const b = toCab(c, it.bb), ov = Math.min(b.x1, W) - Math.max(b.x0, 0); if (ov < 30) return;
        const u = String(it.name || '').toUpperCase(), th = thinOf(b), flat = th === 2 && b.y1 - b.y0 > 250;
        if ((u.includes('STALVIRS') || u.includes('WORKTOP') || it.role === 'worktop' || flat) && b.z0 - H > -5 && b.z0 - H < 60 && b.y1 > 100 && !c.def.hang) {
          const left = b.x0 < -1 && bare(b.x0, 0) ? -b.x0 : 0, right = b.x1 > W + 1 && bare(W, b.x1) ? b.x1 - W : 0, mat = matOf(it);
          c.def.worktop = { on: true, mat: mat || 'STALVIRŠIS', T: r1(b.z1 - b.z0), over: r1(Math.max(0, -b.y0 - 18)), left: r1(left), right: r1(right), edge: mat || 'STALVIRŠIO KRAŠTAS' };
          c.wtp = it;
        }
      });
    });
    /* the plinth: a board at the floor along the cabinets' fronts — every cabinet standing over it (with legs or not: the dishwasher too)
       takes the stretch from its left side to the next one's, the first from the plinth's start, the last to its end, so the whole
       board is drawn where the model has it, gaps included; listed once at its real length with the first cabinet */
    loose.forEach(it => {
      const u = String(it.name || '').toUpperCase(), isP = u.includes('PLINT') || u.includes('COKOL') || it.role === 'plinth';
      const hits = cabs.filter(c => !c.def.hang).map(c => ({ c, b: toCab(c, it.bb) })).filter(q => {
        const b = q.b, W = q.c.def.W, ov = Math.min(b.x1, W) - Math.max(b.x0, 0), th = thinOf(b);
        if (ov < 30 || b.y0 > q.c.def.D || b.y1 < -80) return false;   // not under it
        if (!(b.z0 < 20 && b.z1 < 200 && b.z1 - b.z0 < 250)) return false;   // not at the floor
        return isP || (th === 1 && b.z1 <= 5);
      });
      if (!hits.length) return;
      const c0 = hits[0].c, at = q => toCab(c0, q.c.bbw).x0;   // along the plinth: in the first one's axis (they stand in one row)
      hits.sort((p, q) => at(p) - at(q));
      const d3 = [it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]].sort((a, b) => b - a);
      hits.forEach((q, k) => {
        const b = q.b, nx = hits[k + 1], x0 = k === 0 ? b.x0 : Math.max(b.x0, 0), x1 = nx ? Math.min(b.x1, toCab(q.c, nx.c.bbw).x0) : b.x1;
        const x = { kind: 'plinth', name: 'COKOLIS', L: r1(k === 0 ? d3[0] : Math.max(0, x1 - x0)), W: r1(d3[1]), T: r1(d3[2]), qty: k === 0 ? 1 : 0, mat: matOf(it), edgeMat: matOf(it),
          e1: true, e2: false, e3: false, e4: false, between: false, yf: r1(Math.max(0, b.y0)), solid: String(it.name || ''), _it: it, _vx0: r1(x0), _vx1: r1(x1) };
        if (k === 0 && hits.length > 1) x.name = 'COKOLIS (' + hits.map(h => cabs.indexOf(h.c) + 1).join(', ') + ')';
        q.c.def.extras.push(x); (q.c.plinthOf = q.c.plinthOf || []).push([it, x]);
      });
    });
  }
  /* a worktop's openings (sink, hob, tap holes) — from the model's inner face boundaries, measured as the workshop marks them:
     from the piece's left end (looking at its front) and from its front edge; named by the cabinet under them */
  function cutsOf(it, cs, model) {
    if (!model || typeof model.inner !== 'function' || it.i == null) return [];
    let loops = []; try { loops = model.inner(it.i); } catch (e) { return []; }
    const c0 = cs[0], P = toCab(c0, it.bb), out = [];
    loops.forEach(pts => {
      const bb = [0, 1, 2].map(k => Math.min(...pts.map(p => p[k]))).concat([0, 1, 2].map(k => Math.max(...pts.map(p => p[k]))));
      const q = toCab(c0, bb);
      if (q.z1 - q.z0 > 1) return;   // a boundary on an edge face, not an opening through the top
      const w = q.x1 - q.x0, dd = q.y1 - q.y0; if (w < 8 || dd < 8) return;
      const x = q.x0 - P.x0, y = q.y0 - P.y0, z = r1(Math.max(0, P.z1 - q.z1));   // z: how deep under the top the boundary is
      const same = out.find(o => Math.abs(o.x - x) < 1 && Math.abs(o.y - y) < 1 && Math.abs(o.w - w) < 1 && Math.abs(o.d - dd) < 1);
      if (same) { same.z = Math.min(same.z, z); return; }   // top and bottom face: one opening
      const round = Math.abs(w - dd) < 1 && pts.length > 8 && w < 80;
      const under = cs.find(c => { const u = toCab(c, bb); return (u.x0 + u.x1) / 2 >= 0 && (u.x0 + u.x1) / 2 <= c.def.W; });
      const nm = String(under ? under.def.name : '').toUpperCase();
      const kind = w < 150 || dd < 150 ? 'hole' : /KRIAUK|PLAUT|SINK/.test(nm) ? 'sink' : /KAIT|VIRYK|HOB|PLIT/.test(nm) ? 'hob' : 'cut';
      out.push({ kind, x: r1(x), y: r1(y), w: r1(w), d: r1(dd), z, round });
    });
    /* an opening around another one, starting lower: a rebate (the hob sits flush) — its depth is where the inner one starts */
    out.forEach(o => { const i = out.find(p => p !== o && p.x > o.x - 0.5 && p.y > o.y - 0.5 && p.x + p.w < o.x + o.w + 0.5 && p.y + p.d < o.y + o.d + 0.5 && p.z > o.z + 0.5);
      if (i) { o.rebate = r1(i.z - o.z); i.inner = true; } });
    return out.sort((a, b) => a.x - b.x || b.w - a.w);
  }
  /* a board's real outline (shaped shelves, rounded or notched panels): the model's largest face lying in the board's plane, as a
     polygon in the board's own frame — a along u (its length), b along v (its width); null for a plain rectangle */
  let MODEL = null;
  const ptCab = (c, p) => { const b = c.tf.T([p[0], p[1], p[2], p[0], p[1], p[2]]); return [b[0] - c.tf.X0, c.tf.ZF - b[2], b[1] - c.tf.Y0]; };
  const area2 = P => { let A = 0; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; } return A / 2; };
  function outlineOf(c, it, fr, L, W) {
    if (!MODEL || typeof MODEL.faces !== 'function' || it == null || it.i == null || !(L > 0 && W > 0)) return null;
    let F; try { F = MODEL.faces(it.i); } catch (e) { return null; }
    const loc = p => { const q = ptCab(c, p), d = [q[0] - fr.o[0], q[1] - fr.o[1], q[2] - fr.o[2]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; return [dt(d, fr.u), dt(d, fr.v), dt(d, fr.n)]; };
    let best = null, ba = 0;
    F.forEach(f => { if (!f.outer || f.outer.length < 3) return; const P = f.outer.map(loc), t = P.map(q => q[2]);
      if (Math.max(...t) - Math.min(...t) > 0.5) return;   // not a face in the board's plane
      const a = Math.abs(area2(P)); if (a > ba) { ba = a; best = P; } });
    if (!best || ba < 0.25 * L * W) return null;
    let pts = best.map(q => [Math.round(Math.min(L, Math.max(0, q[0])) * 10) / 10, Math.round(Math.min(W, Math.max(0, q[1])) * 10) / 10]);
    pts = pts.filter((q, k) => { const r = pts[(k + 1) % pts.length]; return Math.hypot(q[0] - r[0], q[1] - r[1]) > 0.05; });   // repeated points
    pts = pts.filter((q, k) => { const a = pts[(k - 1 + pts.length) % pts.length], b = pts[(k + 1) % pts.length];   // points on a straight line
      return Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) > 0.05 * Math.hypot(b[0] - a[0], b[1] - a[1]); });
    if (pts.length < 3) return null;
    if (pts.length === 4 && Math.abs(area2(pts)) > 0.995 * L * W) return null;   // a plain rectangle (a rounded corner keeps its arc's points)
    if (area2(pts) < 0) pts.reverse();   // counter-clockwise in (a, b)
    return pts;
  }
  const axv = k => [0, 1, 2].map(i => i === k ? 1 : 0);
  function build(cls, picks, o) {
    o = o || {}; picks = picks || new Map(); MODEL = o.model || null;
    const cabs = [];
    cls.groups.forEach((g, ci) => { if (g.loose) return; try { const c = cabinet(g, cabs.length, picks, o); if (c) cabs.push(c); } catch (e) { if (root.console) console.warn('STEP cabinet', g.name, e); } });
    cabs.forEach(c => (c.r.panels || []).forEach(p => { if (p._it && p.place) { const ol = outlineOf(c, p._it, p.place, p.L, p.W); if (ol) p.outline = ol; } delete p._it; }));
    const loose = []; cls.groups.forEach(g => { g.items.forEach(it => { if (it.kind === 'board' && (g.loose || it.role === 'plinth')) loose.push(it); }); });
    try { looseExtras(cabs, loose, picks); } catch (e) { if (root.console) console.warn('STEP worktop / plinth', e); }
    const near = it => cabs.some(c => { const b = c.bbAll; return it.bb[0] < b[3] + 600 && it.bb[3] > b[0] - 600 && it.bb[2] < b[5] + 600 && it.bb[5] > b[2] - 600; });
    const things = cls.items.filter(it => it.kind === 'wall' || ((it.path || []).length <= 1 && it.bb && it.role !== 'appliance'   // the things on the walls (wallThings):
      && (it.kind === 'other' || (it.kind === 'board' && it.role === 'other' && (it.T > 45 || it.W < 60)))   // named ones, or a small block / rod that is no board
      && Math.max(it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]) >= 15));
    const lay = layout(cabs, loose.filter(it => it.bb[4] - it.bb[1] > 30 && near(it)).map(it => it.bb), things);
    const pos = c => { const q = lay && lay.items[c.key]; return q ? q.wall * 1e6 + q.x : 0; };
    // a plinth under several cabinets: one piece at its real length with the first cabinet (named with their numbers), a part under each
    cabs.forEach(c => { const x = c.def.extras.find(e => e.kind === 'plinth' && e._vx1 - e._vx0 > 0.5); if (!x) return; const b = toCab(c, x._it.bb);
      c.r.visual.plinth = { x0: x._vx0, x1: x._vx1, z0: r1(b.z0), z1: r1(b.z1), y0: r1(b.y0), t: r1(b.y1 - b.y0), mat: x.mat, fit: false, between: false, top: 0, floor: r1(b.z0), sideIn: 0 }; });
    // the worktop pieces: drawn whole with the first cabinet under them (as the model has it), listed once
    const pieces = [], byW = new Map();
    cabs.forEach(c => { if (c.wtp) { if (!byW.has(c.wtp)) byW.set(c.wtp, []); byW.get(c.wtp).push(c); } });
    byW.forEach((cs, it) => {
      cs.sort((a, b) => pos(a) - pos(b));
      cs.forEach((c, k) => { const w = c.def.worktop, W = c.def.W, D = c.def.D, H = c.def.H, b = toCab(c, it.bb);
        c.r.worktop = { mat: w.mat, edge: w.edge, T: w.T, over: w.over, left: w.left, right: w.right, L: r1(W + w.left + w.right), W: r1(D + 18 + w.over),
          x0: -w.left, x1: r1(W + w.right), y0: -(18 + w.over), y1: D, z0: H, z1: r1(H + w.T), room: k === 0 ? { x0: r1(b.x0), x1: r1(b.x1), y0: r1(b.y0), y1: r1(b.y1), z0: H, z1: r1(H + w.T) } : null }; });
      const d = [it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]].sort((a, b) => b - a), w0 = cs[0].def.worktop;
      pieces.push({ name: String(it.short || 'STALVIRŠIS').slice(0, 40), solid: String(it.name || ''), ids: cs.map(c => c.key), cab: cabs.indexOf(cs[0]) + 1, mat: w0.mat, L: r1(d[0]), W: r1(d[1]), T: r1(d[2]), qty: 1, worktop: true,
        eb: { eb1: w0.edge !== w0.mat ? w0.edge : '', eb2: '', eb3: '', eb4: '' }, cuts: cutsOf(it, cs, o.model) });
    });
    // every other loose board (a wall panel between the worktop and the wall cabinets, fillers, imitation fronts, covers, end strips):
    // drawn where the model has it, with the cabinet nearest to it (DBEngine.sidePanels → the room views and the drawings' room sheets)
    const taken = new Set(); cabs.forEach(c => { if (c.wtp) taken.add(c.wtp); (c.plinthOf || []).forEach(q => taken.add(q[0])); });
    const gap = (a, b) => Math.hypot(...[0, 1, 2].map(k => Math.max(0, a[k] - b[k + 3], b[k] - a[k + 3])));
    loose.filter(it => !taken.has(it)).forEach(it => {
      const d3 = [it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]], ds = d3.slice().sort((a, b) => b - a);
      if (ds[2] < 2 || ds[2] > 60 || ds[1] < 20) return;
      let host = null, best = Infinity;
      cabs.forEach(c => { const g = gap(it.bb, c.bbAll); if (g < best - 0.5) { best = g; host = c; } });
      if (!host || best > 1500) return;
      const b = toCab(host, it.bb), e = [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0], th = e.indexOf(Math.min(...e));
      const pk = picks.get(keyOf(it)) || {}, eg = pk.edges || ['', '', '', ''];
      const la = [0, 1, 2].filter(k => k !== th).sort((p, q) => e[q] - e[p]), lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1], fo = lo.slice(); fo[th] = hi[th];
      const fr = { o: fo.map(r1), u: axv(la[0]), v: axv(la[1]), n: axv(th) }, ol = outlineOf(host, it, fr, e[la[0]], e[la[1]]);
      (host.loose = host.loose || []).push({ name: String(it.short || it.name || 'PLOKŠTĖ').slice(0, 40), solid: String(it.name || ''), key: keyOf(it),
        x0: r1(b.x0), x1: r1(b.x1), y0: r1(b.y0), y1: r1(b.y1), z0: r1(b.z0), z1: r1(b.z1), fr: ol ? fr : undefined, outline: ol || undefined,
        L: r1(ds[0]), W: r1(ds[1]), T: r1(ds[2]), g: [0, 1, 2].filter(k => k !== th).sort((p, q) => e[q] - e[p])[0],   // its grain: its length
        mat: pk.mat || pk.code || '', code: pk.code || '', eb: { y0: eg[0] || '', y1: eg[1] || '', x0: eg[2] || '', x1: eg[3] || '' } });
    });
    cabs.forEach(c => { if (c.loose) c.loose.sort((p, q) => q.y1 - p.y1); });   // the farthest from the front first: a front view paints the nearest last
    cabs.forEach(c => { c.def.extras.forEach(x => { delete x._full; delete x._it; }); delete c.plinthOf; delete c.wtp; delete c.picks; });
    return { cabs, layout: lay, worktops: pieces };
  }
  const API = { build, cabinet, layout, normalOf, place, isHinge };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.DBStepCab = API;
})(typeof window !== 'undefined' ? window : this);
