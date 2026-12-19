/* =====================================================================
   Dėdės Baldai · STEP → exact quantities for the offer (pure logic)
   ---------------------------------------------------------------------
   DBStepQ.classify(model)     → { items, groups }   every part of the STEP: board / fitting / room,
                                 its role (front, side, back, shelf…), L×W×T and the cabinet it belongs to
   DBStepQ.feed(cls, picks, o) → the same quantities the cabinet builder publishes for the offer
                                 (offer/builder-sync.js prices them): boards m² by material, cutting
                                 metres, banding metres per edge material, fittings — counted from the
                                 real panels, each in the material picked for it
   DBStepQ.panelsTxt / readPanels / matchPanels — panels.txt as written by the DB_STEP macro
                                 (component, part, DB_PART, material, 4 edges, box mm): read to prefill
                                 the materials, written so the drawings program (db_drawings) gets the
                                 materials picked here — each panel found by its place.
   The rules follow db_drawings (geo.py / config.json): names → roles, small parts are fittings.
   ===================================================================== */
(function (root) {
  'use strict';
  const HW_PREFIX = ['Konfirmatas', 'WoodScrew', 'MEDSRAIGTIS', 'DU232T', '15_18', 'Dowel', 'CLIP', 'MODUL', 'Longside', 'DB_HINGES', 'DB_BLUM', 'Hettich', 'Rastex',
    'TANDEMBOX Front Connector', 'TANDEMBOX Back Connector', 'TANDEMBOX Locking', 'Screw'];
  const ROLES = [
    ['drawer_wood', ['Bottom_TANDEMBOX', 'Back_TANDEMBOX', 'Front_TANDEMBOX', 'DUGNAS_Tandem', 'KAIRE_Tandem', 'DESINE_Tandem', 'PRIEKIS_Tandem', 'NUGARA_Tandem']],
    ['metal', ['TANDEMBOX', 'MERIVOBOX', 'TANDEM ', 'Oval Tube']],
    ['legs', ['Reg. Koj']],
    ['top', ['INDAPLOVES SURISIMO PRIEKIS', 'GARTRAUKIO', 'GERTRAUKIO']],
    ['front', ['FASADAS', 'PRIEKIS', 'PAP.PRIEKIS', 'Front']],
    ['side', ['KAIRE', 'KAIRĖ', 'DESINE', 'DEŠINĖ', 'K.P', 'D.P', 'PERTVARA', 'SONAS']],
    ['hdf', ['PLAUSAS', 'PLAUŠAS']],
    ['top', ['STOGAS', 'SURISIMAS', 'SURISMAS', 'SURISIAMS']],
    ['bottom', ['DUGNAS', 'INDAPLOVES SURISIMO DUGNAS']],
    ['back', ['NUGARA']],
    ['shelf', ['LENTYNA', 'LENT']],
    ['worktop', ['STALVIRS', 'STALVIRŠ', 'WORKTOP']]];
  const ROOM_HAS = ['BAZE', '_ROOM', 'PATALPA'], ROOM_START = ['BAZE', 'ROOM', 'PATALPA', 'SIENOS', 'WALL'];
  const APPLIANCE = ['ŠALDYTUV', 'SALDYTUV', 'INDAPLOV', 'KAITLENT', 'PLAUTUV', 'GARTRAUK', 'ORKAIT', 'MIKROBANG', 'SKALBYKL', 'DŽIOVYKL', 'DZIOVYKL', 'BUITINE'];
  const SMALL = 60;
  /* the things on the walls (as db_drawings to_builder.WALL_KINDS): KOM_<type>_<n> utilities and parts named as sockets, pipes, drains…
     [name pattern, tag, name, colour, the Builder's point type] — the drawings' "Siena už spintelės" and the wall elevations show them */
  const WALL_KINDS = [
    [/KOM_SV|KOM_SALT|KOM_COLD|SALT.*VAND|COLD.?WATER/, 'ŠV', 'Šaltas vanduo', '#1d70d6', 'cold'],
    [/KOM_KV|KOM_KARST|KOM_HOT|KARST.*VAND|HOT.?WATER/, 'KV', 'Karštas vanduo', '#d62828', 'hot'],
    [/KOM_KAN|KOM_NUOT|KOM_SEW|KANALIZ|NUOTEK|DRAIN|SEWER/, 'KAN', 'Kanalizacija', '#60606a', 'drain'],
    [/KOM_EL|KOM_ROZ|KOM_ELEK|ROZET|LIZD|SOCKET|OUTLET|JUNGIK|SWITCH|KABEL|CABLE|LAIDAS|DEZUT|DĖŽUT|SKYDEL/, 'EL', 'Elektra', '#e89600', 'socket'],
    [/KOM_DUJ|KOM_GAS|(^|[_ -])DUJ|(^|[_ -])GAS([_ -]|$)/, 'DUJ', 'Dujos', '#c4aa00', null],
    [/KOM_VENT|KOM_ORT|VENTIL|(^|[_ -])VENT([_ -]|$)|ORTAKI/, 'VENT', 'Ventiliacija', '#3c9650', null],
    [/RADIAT|TERMOST|SILDYM|ŠILDYM|HEATING/, 'ŠILD', 'Šildymas', '#b4502a', null],
    [/VAMZD|PIPE|(^|[_ -])KRAN|VALVE|CIAUP|ČIAUP|VANDENTIEK/, 'VAMZ', 'Vamzdis', '#1d70d6', null],
    [/^KOM_/, 'KOM', 'Komunikacija', '#aa28a0', null]];
  const wallKind = nm => { const u = String(nm || '').toUpperCase().split('^')[0]; const k = WALL_KINDS.find(w => w[0].test(u)); return k ? { tag: k[1], name: k[2], color: k[3], pt: k[4] } : null; };
  const BODY = ['side', 'top', 'bottom', 'back', 'hdf', 'shelf', 'other'];
  const CARC = ['side', 'top', 'bottom', 'back', 'hdf', 'shelf'];     // the carcass: what the cabinet's size is measured on (not an imitation front or a filler)
  const LBL = { plinth: 'Cokolis', front: 'Fasadas', side: 'Šonas', top: 'Viršus', bottom: 'Dugnas', back: 'Nugara', hdf: 'Plaušas', shelf: 'Lentyna', drawer_wood: 'Stalčiaus dėžė', worktop: 'Stalviršis', other: 'Kita' };

  const dims = b => [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
  const r1 = v => Math.round(v * 10) / 10;
  const gap = (a, b) => Math.max(a[0] - b[3], b[0] - a[3], a[1] - b[4], b[1] - a[4], a[2] - b[5], b[2] - a[5]);   // < 0: overlap
  const union = bs => bs.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.min(u[2], b[2]), Math.max(u[3], b[3]), Math.max(u[4], b[4]), Math.max(u[5], b[5])],
    [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const isRoom = u => ROOM_HAS.some(k => u.includes(k)) || ROOM_START.some(k => u.startsWith(k));

  /* "LED" as a word of its own (LED_PROFILIS, Led juosta, PROFILIS-LED…), or the Lithuanian words for lighting; not inside another word (NUGARA_LEDINE…) */
  const isLedName = nm => /(^|[^A-Z])LED(?![A-Z])/i.test(String(nm || '')) || /APŠVIET|APSVIET|NEON.?FLEX/i.test(String(nm || ''));
  function roleOf(nm, rootName, topLevel) {
    const u = nm.toUpperCase();
    if (u.startsWith('KOM_') || u.startsWith('KOLIZIJ')) return 'skip';
    if (u.includes('NEPJAUT')) return 'appliance';     // "not cut": a stand-in for an appliance (an oven's face in its niche) — not a board to price or draw
    if (HW_PREFIX.some(p => nm.startsWith(p))) return 'hw';
    if (isLedName(nm)) return 'led';     // an LED profile / strip modelled as a part: a fitting, not a board
    for (const [k, pref] of ROLES) if (pref.some(p => nm.startsWith(p) || u.startsWith(p.toUpperCase()))) return k;
    const bare = rootName ? u.split('_' + rootName.toUpperCase()).join('') : u;
    if (topLevel && APPLIANCE.some(k => bare.includes(k))) return 'appliance';
    return 'other';
  }
  /* a readable name: the panel's own word(s) without the cabinet / project it carries (KAIRE_1_DAL_KOJOS_PL_DiG_x_1 → KAIRE) */
  function shortName(nm, cabName, rootName) {
    let n = nm;
    [cabName, rootName].forEach(s => { if (s) { const k = n.toUpperCase().indexOf('_' + s.toUpperCase()); if (k > 0) n = n.slice(0, k); } });
    if (/^Bottom_TANDEMBOX/.test(nm)) return 'STALČIAUS DUGNAS';
    if (/^Back_TANDEMBOX/.test(nm)) return 'STALČIAUS NUGARA';
    n = n.replace(/_(FASADAI|DB_HINGES)\w*$/i, '').replace(/^(.+)_\1$/, '$1');
    return n.replace(/_D[ÉE]FAUT$/i, '').replace(/_+$/, '') || nm;
  }

  /* which way is up: each bottom board votes for the side of it its cabinet's body lies on (as db_drawings _make_y_up) */
  function upAxis(items) {
    const body = items.filter(it => it.kind === 'board' && BODY.includes(it.role)); if (!body.length) return null;
    const votes = {};
    items.filter(it => it.kind === 'board' && it.role === 'bottom').forEach(p => {
      const d = dims(p.bb), k = d.indexOf(Math.min(d[0], d[1], d[2])), g0 = (p.inst || [])[0];
      let grp = g0 == null ? [] : body.filter(q => (q.inst || [])[0] === g0); if (grp.length < 2) grp = body;
      const gb = union(grp.map(q => q.bb)), cg = (gb[k] + gb[k + 3]) / 2, cb = (p.bb[k] + p.bb[k + 3]) / 2;
      if (Math.abs(cg - cb) < 1) return; const key = k + ':' + (cg > cb ? 1 : -1); votes[key] = (votes[key] || 0) + 1;
    });
    let best = null; Object.keys(votes).forEach(key => { if (!best || votes[key] > votes[best]) best = key; });
    if (!best || best === '1:1') return null;
    const [k, s] = best.split(':').map(Number); return { k, s };
  }
  /* a box turned so that up becomes +Y (the same turns as db_drawings) */
  function turn(b, u) {
    if (u.k === 2 && u.s > 0) return [b[0], b[2], -b[4], b[3], b[5], -b[1]];     // +Z up: (x, z, -y)
    if (u.k === 2) return [b[0], -b[5], b[1], b[3], -b[2], b[4]];                // -Z up: (x, -z, y)
    if (u.k === 0 && u.s > 0) return [-b[4], b[0], b[2], -b[1], b[3], b[5]];     // +X up: (-y, x, z)
    if (u.k === 0) return [b[1], -b[3], b[2], b[4], -b[0], b[5]];                // -X up: (y, -x, z)
    return [b[0], -b[4], -b[5], b[3], -b[1], -b[2]];                             // -Y up: (x, -y, -z)
  }

  /* ------------------------------------------------------------------ LED grooves */
  /* a board's grooves from its faces (the STEP's own coordinates, it.raw / it.bb before turning): a plane face across the board's
     thickness, strictly inside it, narrow (2–30 mm) and long (≥ 100 mm, ≥ 5× its width), not at the board's edge (that is a rebate),
     and open to one face only (that face has no material over it). → [{ bb: the groove's room (floor → open face), w, len, depth }] */
  function groovesOf(model, it) {
    const B = it.raw || it.bb, d = dims(B), k = d.indexOf(Math.min(d[0], d[1], d[2])), lo = B[k], hi = B[k + 3], T = hi - lo; if (!(T > 3)) return [];
    const ax = [0, 1, 2].filter(q => q !== k), F = model.faces(it.i), sides = { lo: [], hi: [] }, floors = [];
    F.forEach(f => { if (!f.outer || f.outer.length < 3) return; const ts = f.outer.map(p => p[k]), t0 = Math.min(...ts), t1 = Math.max(...ts); if (t1 - t0 > 0.05) return;
      const P = f.outer.map(p => [p[ax[0]], p[ax[1]]]), I = (f.inner || []).map(l => l.map(p => [p[ax[0]], p[ax[1]]]));
      if (Math.abs(t0 - lo) < 0.05) sides.lo.push({ P, I }); else if (Math.abs(t0 - hi) < 0.05) sides.hi.push({ P, I });
      else if (t0 > lo + 0.5 && t0 < hi - 0.5) floors.push({ t: t0, P }); });
    const inPoly = (P, x, y) => { let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) { const A = P[a], C = P[b];
      if ((A[1] > y) !== (C[1] > y) && x < (C[0] - A[0]) * (y - A[1]) / (C[1] - A[1]) + A[0]) c = !c; } return c; };
    const covered = (L, x, y) => L.some(f => inPoly(f.P, x, y) && !f.I.some(h => inPoly(h, x, y)));
    const out = [];
    floors.forEach(fl => {
      const xs = fl.P.map(p => p[0]), ys = fl.P.map(p => p[1]), b2 = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const e2 = [b2[2] - b2[0], b2[3] - b2[1]], la = e2[0] >= e2[1] ? 0 : 1, w = Math.min(e2[0], e2[1]), len = Math.max(e2[0], e2[1]);
      if (!(w >= 2 && w <= 30 && len >= 100 && len >= 5 * w)) return;
      const nb = 1 - la, eLo = B[ax[nb]], eHi = B[ax[nb] + 3];
      if (b2[nb] - eLo < 1 || eHi - b2[nb + 2] < 1) return;     // at the board's edge: a rebate
      const cx = (b2[0] + b2[2]) / 2, cy = (b2[1] + b2[3]) / 2, cLo = covered(sides.lo, cx, cy), cHi = covered(sides.hi, cx, cy);
      if (cLo === cHi) return;                                     // closed both sides (a hidden face) or open both (a slot)
      const openHi = !cHi, depth = openHi ? hi - fl.t : fl.t - lo;
      const bb = [0, 0, 0, 0, 0, 0]; bb[ax[0]] = b2[0]; bb[ax[0] + 3] = b2[2]; bb[ax[1]] = b2[1]; bb[ax[1] + 3] = b2[3]; bb[k] = openHi ? fl.t : lo; bb[k + 3] = openHi ? hi : fl.t;
      out.push({ bb, w: r1(w), len: r1(len), depth: r1(depth) });
    });
    return out;
  }

  /* ------------------------------------------------------------------ classify */
  function classify(model) {
    const rootName = model.root || '';
    const items = model.solids.map(s => {
      const u = s.name.toUpperCase(), d = dims(s.bb), srt = d.slice().sort((a, b) => b - a);
      const it = { i: s.i, name: s.name, path: s.path, inst: s.inst || [], bb: s.bb, top: (s.path || []).length <= 1 };
      if (isRoom(u)) { it.kind = 'room'; return it; }
      const wk = (u.startsWith('KOM_') || (s.path || []).length <= 1) ? wallKind(s.name) : null;   // a utility, or a socket / pipe… set in the room (not a cabinet's part)
      if (wk) { it.kind = 'wall'; it.wk = wk; it.short = shortName(s.name, null, rootName); return it; }
      let role = roleOf(s.name, rootName, it.top);
      if (role === 'skip') { it.kind = 'skip'; return it; }
      if (!['hw', 'legs', 'metal', 'appliance', 'led'].includes(role) && srt[0] < SMALL) role = 'hw';
      it.role = role;
      if (role === 'hw' || role === 'legs' || role === 'metal' || role === 'led') { it.kind = 'hw'; return it; }
      if (role === 'appliance' || srt[2] > 60) { it.kind = 'other'; return it; }     // a block, not a board (appliance, sink…)
      it.kind = 'board';
      it.T = r1(srt[2]); it.L = r1(srt[0]); it.W = r1(srt[1]);
      it.thin = d.indexOf(Math.min(d[0], d[1], d[2]));
      if (role === 'back' && it.T <= 6) it.role = 'hdf';
      return it;
    });
    // up axis: the Offer works Y-up like the drawings; a SWOOD cabinet saved on its own is Z-up — its bottoms (DUGNAS)
    // tell which way is up.  The boxes are turned; it.raw keeps the STEP's own box (panels.txt is in those coordinates).
    const up = upAxis(items);
    if (up) items.forEach(it => { if (!it.bb) return; it.raw = it.bb; it.bb = turn(it.bb, up);
      if (it.kind === 'board') { const d = dims(it.bb); it.thin = d.indexOf(Math.min(d[0], d[1], d[2])); } });
    // LED grooves cut in the boards (an empty channel along a board — its floor a narrow strip inside the board)
    if (model && typeof model.faces === 'function') {
      items.forEach(it => { if (it.kind !== 'board' || !it.bb || it.role === 'drawer_wood' || it.role === 'worktop') return;
        let gs; try { gs = groovesOf(model, it); } catch (e) { gs = []; }
        gs = gs.map(q => Object.assign(q, { bb: up ? turn(q.bb, up) : q.bb }));
        // a groove that holds another board (an HDF back, a drawer bottom) is not for a LED
        gs = gs.filter(q => !items.some(o2 => o2 !== it && (o2.kind === 'board' || o2.kind === 'other') && o2.bb && o2.role !== 'led' && gap(o2.bb, q.bb) < -0.3));
        if (gs.length) it.grooves = gs; });
    }
    // first-level groups (one per instance under the root): a cabinet when it has ≥ 2 carcass boards
    const byInst = new Map();
    items.forEach(it => { if (it.kind === 'room' || it.kind === 'skip' || it.kind === 'wall') return; const k = it.inst.length >= 2 || (it.inst.length === 1 && it.path.length >= 2) ? String(it.inst[0]) : null;
      if (k == null) return; if (!byInst.has(k)) byInst.set(k, []); byInst.get(k).push(it); });
    const groups = [], loose = [];
    items.forEach(it => { if ((it.kind === 'board' || it.kind === 'hw' || it.kind === 'other') && it.path.length <= 1) loose.push(it); });
    byInst.forEach((list, k) => {
      const body = list.filter(it => it.kind === 'board' && BODY.includes(it.role));
      if (body.length >= 2) { const nm = list[0].path[1] || list[0].name; groups.push({ key: 'g' + k, name: nm, items: list }); }
      else list.forEach(it => loose.push(it));       // a group of fronts / of hinges (FASADAI_…, DB_HINGES_…) or a single board
    });
    // loose fronts → the cabinet they cover (touching its front within 80 mm, overlapping it across);
    // loose hinges → the cabinet of the door they are set in, else of the side they are screwed to
    const gb = g => union(g.items.filter(it => it.kind === 'board' && BODY.includes(it.role)).map(it => it.bb));
    groups.forEach(g => { g.bb = gb(g); });
    const owner = new Map();
    loose.filter(it => it.kind === 'board' && it.role === 'front').forEach(it => {
      let best = null, bv = 0;
      groups.forEach(g => { const b = g.bb; if (gap(it.bb, b) > 80) return;
        const ov = [0, 1, 2].map(k => Math.max(0, Math.min(it.bb[k + 3], b[k + 3]) - Math.max(it.bb[k], b[k])));
        const v = ov.filter(x => x > 0).length >= 2 ? ov.reduce((s, x) => s + x, 0) : 0; if (v > bv) { bv = v; best = g; } });
      if (best) owner.set(it, best);
    });
    owner.forEach((g, it) => g.items.push(it));
    loose.filter(it => it.kind === 'hw').forEach(it => {
      let best = null, bd = 1e9;
      groups.forEach(g => g.items.forEach(q => { if (q.kind !== 'board') return; const d = gap(it.bb, q.bb);
        const pri = q.role === 'front' && d < -0.2 ? d - 1000 : d; if (d <= 1.5 && pri < bd) { bd = pri; best = g; } }));
      if (best) { best.items.push(it); owner.set(it, best); }
    });
    const rest = loose.filter(it => !owner.has(it) && (it.kind === 'board' || it.kind === 'hw'));
    groups.forEach(g => { const cb = g.items.filter(it => it.kind === 'board' && CARC.includes(it.role)); if (cb.length) g.bb = union(cb.map(it => it.bb)); });
    // order as the drawings number them: standing first, then hung; each left to right
    const minY = Math.min(...groups.map(g => g.bb[1]), Infinity);
    groups.forEach(g => {
      const legs = g.items.some(it => it.role === 'legs');
      g.hung = !legs && g.bb[1] > minY + 200;
      const fr = g.items.filter(it => it.kind === 'board' && it.role === 'front'), bk = g.items.filter(it => it.kind === 'board' && (it.role === 'back' || it.role === 'hdf'));
      const ref = fr.length ? fr : bk;
      let nAx = ref.length ? ref.map(it => it.thin).sort((a, b) => ref.filter(x => x.thin === b).length - ref.filter(x => x.thin === a).length)[0] : null;
      if (nAx === 1 || nAx == null) { const d = dims(g.bb); nAx = d[0] >= d[2] ? 2 : 0; }
      const d = dims(g.bb);
      g.normalAxis = nAx; g.W = Math.round(nAx === 2 ? d[0] : d[2]); g.D = Math.round(nAx === 2 ? d[2] : d[0]); g.H = Math.round(d[1]);
      const lb = g.items.filter(it => it.role === 'legs').map(it => it.bb); g.legH = lb.length ? Math.round(g.bb[1] - Math.min(...lb.map(b => b[1]))) : 0;
      g.type = g.H >= 1500 ? 'ŪKINĖ' : g.hung ? 'PAKABINAMOS' : 'PASTATOMOS';
    });
    groups.sort((a, b) => (a.hung - b.hung) || ((a.bb[0] + a.bb[3]) - (b.bb[0] + b.bb[3])) || ((a.bb[2] + a.bb[5]) - (b.bb[2] + b.bb[5])));
    groups.forEach((g, k) => { g.no = k + 1; g.short = shortName(g.name, null, rootName); });
    if (rest.length) {
      const g = { key: 'loose', name: 'Atskiros detalės', short: 'Atskiros detalės', items: rest, loose: true, no: groups.length + 1 };
      g.bb = union(rest.map(it => it.bb)); const d = dims(g.bb); g.W = Math.round(Math.max(d[0], d[2])); g.D = Math.round(Math.min(d[0], d[2])); g.H = Math.round(d[1]); g.type = 'ŪKINĖ'; g.legH = 0;
      groups.push(g);
    }
    // a model of loose boards only (one cabinet saved as boards at the top): that is the cabinet
    if (groups.length === 1 && groups[0].loose && groups[0].items.filter(it => it.kind === 'board' && BODY.includes(it.role)).length >= 2) {
      const g = groups[0]; g.loose = false; g.name = g.short = rootName || g.name; g.key = 'all';
      const fr = g.items.filter(it => it.kind === 'board' && it.role === 'front'); const d = dims(g.bb);
      const nAx = fr.length && fr.filter(it => it.thin === 0).length > fr.length / 2 ? 0 : 2;
      g.W = Math.round(nAx === 2 ? d[0] : d[2]); g.D = Math.round(nAx === 2 ? d[2] : d[0]); g.type = g.H >= 1500 ? 'ŪKINĖ' : 'PASTATOMOS';
    }
    // a "front" lying under the carcass is the plinth (cokolis)
    groups.forEach(g => { if (g.loose) return; const bodyY = Math.min(...g.items.filter(it => it.kind === 'board' && BODY.includes(it.role)).map(it => it.bb[1]));
      g.items.forEach(it => { if (it.kind === 'board' && it.role === 'front' && it.bb[4] <= bodyY + 5 && it.bb[4] - it.bb[1] <= 200) it.role = 'plinth'; }); });
    groups.forEach(g => g.items.forEach(it => { it.g = g; it.short = shortName(it.name, g.loose ? null : g.name, rootName); }));
    return { root: rootName, items, groups };
  }

  /* ------------------------------------------------------------------ fittings → the offer's / builder's names */
  /* the LEDs of a group: its boards' LED grooves; when it has none, the LED parts modelled (a profile and the strip in it count once).
     → [{ len (mm), w (mm), bb (world box), it (the board, for a groove) }] */
  function ledsOf(g) {
    const gr = []; g.items.forEach(it => (it.grooves || []).forEach(q => gr.push({ len: q.len, w: q.w, bb: q.bb, it, q })));
    if (gr.length) return gr;
    const bodies = g.items.filter(it => it.role === 'led' && it.bb).map(it => { const d = dims(it.bb); return { len: r1(Math.max(...d)), w: r1(d.slice().sort((a, b) => b - a)[1]), bb: it.bb, body: it }; })
      .filter(q => q.len >= 60).sort((a, b) => b.len * b.w - a.len * a.w), kept = [];
    bodies.forEach(q => { if (!kept.some(k2 => gap(k2.bb, q.bb) < -0.1 && Math.abs(k2.len - q.len) < 40)) kept.push(q); });
    return kept;
  }
  const LED_ITEM = w => w > 0 && w < 10 ? 'LED juosta neon flex (griovelis ' + Math.round(w) + ' mm)' : 'LED profilis 16 mm (įleidžiamas)';
  function hwList(g) {
    const out = new Map(), add = (item, q, unit) => { const e = out.get(item) || { item, qty: 0, unit }; e.qty += q; out.set(item, e); };
    ledsOf(g).forEach(q => add(LED_ITEM(q.w), q.len / 1000, 'm'));
    const sets = {};
    // a drawer set is counted on its runners (a pair at one height) when the model has them — not on every side / cap / element
    const runs = { TANDEMBOX: g.items.some(it => it.kind === 'hw' && /TANDEMBOX RUNNER/i.test(it.name)), MERIVOBOX: g.items.some(it => it.kind === 'hw' && /MERIVOBOX RUNNER/i.test(it.name)) };
    g.items.filter(it => it.kind === 'hw').forEach(it => {
      if (it.role === 'led') return;     // counted in metres above
      const n = it.name, u = n.toUpperCase(), d = dims(it.bb), cy = (it.bb[1] + it.bb[4]) / 2;
      if (it.role === 'legs' || /^REG\. ?KOJ|KOJEL/.test(u)) { add('Kojelės', 1, 'vnt.'); return; }
      if (/TANDEMBOX|MERIVOBOX|LONGSIDE/.test(u) && /CONNECTOR|LOCKING|COVER|LONGSIDE/.test(u)) return;     // a piece of the drawer set
      if (/TANDEMBOX/.test(u) && !/CONNECTOR|LOCKING/.test(u)) {
        if (runs.TANDEMBOX && !/RUNNER/.test(u)) return;
        const L = (/(\d{3})/.exec(n) || [])[1] || String(Math.round(Math.max(...d) / 50) * 50); const k = 'BLUM TANDEMBOX L=' + L;
        const zs = sets[k] = sets[k] || []; if (!zs.some(z => Math.abs(z - cy) < 40)) { zs.push(cy); add(k, 1, 'kompl.'); } return; }
      if (/^TANDEM\b/.test(u) || /^TANDEM /.test(u)) {
        const L = (/TANDEM\s*(\d{3})/.exec(u) || /(\d{3})/.exec(n) || [])[1] || String(Math.round(Math.max(...d) / 50) * 50); const k = 'BLUM TANDEM L=' + L;
        const zs = sets[k] = sets[k] || []; if (!zs.some(z => Math.abs(z - cy) < 30)) { zs.push(cy); add(k, 1, 'kompl.'); } return; }
      if (/MERIVOBOX/.test(u)) { if (runs.MERIVOBOX && !/RUNNER/.test(u)) return; const L = (/(\d{3})/.exec(n) || [])[1] || ''; const k = 'BLUM MERIVOBOX' + (L ? ' L=' + L : '');
        const zs = sets[k] = sets[k] || []; if (!zs.some(z => Math.abs(z - cy) < 40)) { zs.push(cy); add(k, 1, 'kompl.'); } return; }
      if (/173H|PLOK[SŠ]TEL|MOUNTING ?PLATE|\bPLATES?\b/.test(u)) return;                // hinge plate: with the hinge ("NICKEL PLATED" is a hinge)
      if (/CLIP|HINGE|LANKST|MODUL|SENSYS/.test(u)) { add('BLUM LANKSTAI', 1, 'vnt.'); return; }
      if (/TIP-ON|TIPON/.test(u)) { add('BLUM TIP-ON', 1, 'vnt.'); return; }
      if (/KONFIRMAT/.test(u)) { const m = /(\d+)\s*[X×]\s*(\d+)/i.exec(n); add('Konfirmatai ' + (m ? m[1] + '×' + m[2] : '7×50'), 1, 'vnt.'); return; }
      if (/RASTEX|MINIFIX|^15_18|EKSCENTR/.test(u)) { add('Ekscentrikai', 1, 'vnt.'); return; }
      if (/DU232|BOLT/.test(u)) { add('Ekscentrikų varžtai', 1, 'vnt.'); return; }
      if (/DOWEL|KAIŠT|KAIST/.test(u)) { add('Kaiščiai 8×30', 1, 'vnt.'); return; }
      if (/MEDSRAIG|WOODSCREW|SCREW/.test(u)) { add('Medsraigčiai', 1, 'vnt.'); return; }
      if (/DIGIS|LAIKIKL|SHELF ?SUP/.test(u)) { add('Lentynų laikikliai', 1, 'vnt.'); return; }
      if (/^DB_HINGES|^DB_BLUM/.test(u)) return;
      add(shortName(n, g.loose ? null : g.name, '').replace(/_D[ÉE]FAUT$/i, ''), 1, 'vnt.');
    });
    out.forEach(e => { if (e.unit === 'm') e.qty = Math.round(e.qty * 100) / 100; });
    return [...out.values()];
  }

  /* ------------------------------------------------------------------ picks: material + edges of a panel, by place */
  const keyOf = it => it.bb.map(v => Math.round(v)).join(',');
  /* edges: [front, back, left, right] = SWOOD's: front / back run along L, left / right along W */
  function feed(cls, picks, o) {
    o = o || {};
    const n3 = v => Math.round((+v || 0) * 1000) / 1000;
    const cabinets = cls.groups.map(g => {
      const out = { id: 'step-' + (o.pid || '') + '-' + g.key, no: g.no, name: g.short || g.name, kind: g.loose ? 'panel' : '', type: g.type, dish: false,
        W: g.W, H: g.H, D: g.D, legH: g.legH || 0, mats: { carc: '', facade: '', back: '', drawer: '' }, edgesDef: { carc: '', facade: '' },
        boards: [], cutM: 0, edges: {}, drawers: { n: 0, m2: 0, cutM: 0, bandM: 0, mat: '' }, top: null, hw: hwList(g), parts: [], doors: 0, drawerN: 0, step: true };
      const bmap = {};
      const board = (mat, kind, m2, basis, T) => { const k = mat + '|' + kind + '|' + (basis ? 1 : 0); const b = bmap[k] || (bmap[k] = { mat, kind, m2: 0, basis: !!basis, t: {} }); b.m2 += m2;
        if (T > 0) { const tk = String(Math.round(T * 10) / 10); b.t[tk] = (b.t[tk] || 0) + m2; } };
      const facMats = new Set(g.items.filter(it => it.role === 'front').map(it => (picks.get(keyOf(it)) || {}).mat).filter(Boolean));
      g.items.filter(it => it.kind === 'board').sort((a, b) => ROLE_ORDER(a) - ROLE_ORDER(b) || a.bb[1] - b.bb[1]).forEach(it => {
        const pk = picks.get(keyOf(it)) || {}, mat = pk.mat || '';
        if (/NEPJAUT/i.test(mat)) return;     // the material says "not cut": an appliance's stand-in
        const kind = it.role === 'front' || (it.role === 'plinth' && facMats.has(mat)) ? 'facade' : it.role === 'hdf' ? 'back' : it.role === 'drawer_wood' ? 'drawer' : it.role === 'worktop' ? 'top' : 'carc';
        const m2 = it.L * it.W / 1e6, cut = 2 * (it.L + it.W) / 1000;
        if (kind === 'top') {
          const ed = (pk.edges || []).filter(Boolean)[0] || ''; let em = 0; (pk.edges || []).forEach((e, k) => { if (e) em += (k < 2 ? it.L : it.W) / 1000; });
          if (!out.top) out.top = { mat, L: it.L, W: it.W, m2: 0, cutM: 0, edge: ed, edgeM: 0 };
          out.top.m2 = n3(out.top.m2 + m2); out.top.cutM = n3(out.top.cutM + cut); out.top.edgeM = n3(out.top.edgeM + em);
        } else {
          board(mat, kind, m2, kind !== 'back', it.T);
          out.cutM += cut;
          (pk.edges || []).forEach((e, k) => { if (!e) return; out.edges[e] = (out.edges[e] || 0) + (k < 2 ? it.L : it.W) / 1000; });
        }
        const cnt = { L: 0, W: 0 }; (pk.edges || []).forEach((e, k) => { if (e) cnt[k < 2 ? 'L' : 'W']++; });
        out.parts.push({ n: it.short, solid: it.name, role: LBL[it.role] || it.role, kind, mat, L: it.L, W: it.W, T: it.T, eb: (cnt.L ? cnt.L + 'L ' : '') + (cnt.W ? cnt.W + 'W' : ''), vis: false, key: keyOf(it), front: it.role === 'front' || /IMITAC|FASAD/i.test(it.name || '') });
        if (kind === 'facade') out.mats.facade = out.mats.facade || mat; else if (kind === 'carc') out.mats.carc = out.mats.carc || mat; else if (kind === 'back') out.mats.back = out.mats.back || mat;
      });
      out.boards = Object.values(bmap).map(b => { b.m2 = n3(b.m2); const ts = Object.keys(b.t); b.t = ts.length ? +ts.sort((x, y) => b.t[y] - b.t[x])[0] : 0; return b; });   // t: the thickness most of it has
      out.cutM = n3(out.cutM); Object.keys(out.edges).forEach(k => { out.edges[k] = n3(out.edges[k]); });
      const fronts = g.items.filter(it => it.kind === 'board' && it.role === 'front');
      out.drawerN = out.hw.filter(h => /^BLUM (TANDEM|MERIVO)|BĖGEL|BEGEL/.test(h.item)).reduce((s, h) => s + h.qty, 0);
      out.doors = out.hw.some(h => h.item === 'BLUM LANKSTAI') ? Math.max(0, fronts.length - out.drawerN) : 0;
      return out;
    });
    return { v: 1, pid: 'step:' + (o.pid || ''), name: o.name || cls.root || '', updated: o.updated || '', cabinets, at: Date.now(), src: 'step' };
  }
  const ORDER = { plinth: 9.5, front: 9, side: 1, top: 2, bottom: 3, shelf: 4, back: 5, hdf: 6, drawer_wood: 7, worktop: 10, other: 8 };
  const ROLE_ORDER = it => ORDER[it.role] || 8;

  /* ------------------------------------------------------------------ panels.txt (DB_STEP) */
  function readPanels(text) {
    const out = [];
    String(text || '').split(/\r?\n/).forEach(line => {
      const f = line.split('\t'); if (f.length < 14 || !f[0].trim() || f[0].startsWith('#')) return;
      const v = f.slice(8, 14).map(x => parseFloat(String(x).replace(',', '.'))); if (v.some(x => !isFinite(x))) return;
      out.push({ comp: f[0].trim(), name: f[1].trim(), code: f[2].trim(), mat: f[3].trim(), edges: f.slice(4, 8).map(x => x.trim()),
        bb: [Math.min(v[0], v[3]), Math.min(v[1], v[4]), Math.min(v[2], v[5]), Math.max(v[0], v[3]), Math.max(v[1], v[4]), Math.max(v[2], v[5])] });
    });
    return out;
  }
  /* each board gets the panels.txt line in the same place (±2.5 mm, as db_drawings) */
  function matchPanels(cls, list, picks) {
    let n = 0;
    cls.items.forEach(it => {
      if (it.kind !== 'board') return; let best = null, bd = 1e9, second = 1e9;
      const ib = it.raw || it.bb;
      list.forEach(q => { const d = Math.max(...q.bb.map((v, k) => Math.abs(v - ib[k]))); if (d < bd) { second = bd; bd = d; best = q; } else if (d < second) second = d; });
      if (best && (bd <= 2.5 || (bd <= 8 && second > 3 * bd + 5))) {
        const k = keyOf(it), cur = picks.get(k) || {};
        /* sw: the material SolidWorks gave it (panels.txt), kept when it is renamed here; a saved pick carries its own */
        picks.set(k, { mat: best.mat || cur.mat || '', edges: best.edges.some(Boolean) ? best.edges.slice() : (cur.edges || ['', '', '', '']), code: best.code || '', sw: best.sw != null ? best.sw : (best.mat || cur.sw || '') }); n++;
      }
    });
    return n;
  }
  function panelsTxt(cls, picks, project) {
    const L = ['# DB_STEP panels (Pasiūlymai, ' + (project || '') + '): component, part, DB_PART, material, edge front, back, left, right, box mm'];
    cls.items.forEach(it => {
      if (it.kind !== 'board') return; const pk = picks.get(keyOf(it)); if (!pk || !(pk.mat || (pk.edges || []).some(Boolean))) return;
      const comp = (it.path.slice(1).concat([it.name])).join('/');
      L.push([comp, it.name, pk.code || '', pk.mat || ''].concat((pk.edges || ['', '', '', '']).slice(0, 4).map(e => e || ''))
        .concat((it.raw || it.bb).map(v => (Math.round(v * 1000) / 1000).toString())).join('\t'));
    });
    return L.join('\r\n') + '\r\n';
  }

  const API = { classify, feed, readPanels, matchPanels, panelsTxt, keyOf, hwList, ledsOf, LED_ITEM, isLedName, LBL };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DBStepQ = API;
})(typeof window !== 'undefined' ? window : this);
