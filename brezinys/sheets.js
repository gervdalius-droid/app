/* =====================================================================
   Dėdės Baldai · Pasiūlymai — FULL SHEETS (sheets.js)
   ---------------------------------------------------------------------
   Boards are bought in full sheets, worktops and wall panels as whole pieces — not by the m². So every part of the
   offer is laid out on the sheet it is cut from, material by material, and the offer pays for the sheets / pieces:

     plokštės     the parts of every cabinet (the STEP's and the builder's real parts, the app's own cabinets' parts)
                  and of "Papildomos plokštės", nested on the material's sheet (MaxRects, CNC kerf + edge trim as the
                  Nesting app: 13 / 15 mm). The cabinets keep their m² price; what the full sheets cost on top of it
                  (the offcuts) is the ladder's "Medžiagos atlieka" — in place of the cost sheet's 25 %.
     stalviršiai  a model's worktop pieces (and boards marked "Stalviršis") laid along the worktop as sold
                  (4200×600 …, € per piece); a piece that fits a shorter one of the same worktop in the price list
                  (2100, 1050) is bought shorter. The pieces + cutting + edges → the ladder's "Stalviršis".
     sienelės     wall panels (HPL sienelė …, and the model's thin loose boards with no material) the same way → "HPL".

   The sheet size and the piece's price come from the price list (kainynas-offer.js keeps L × W of every row);
   a material typed by hand: 2800×2070, a worktop 4100×600, a wall panel 4100×640 — editable in Medžiagos.
   "% atlieka" switches back to the cost sheet's way (m² × price + 25 % of the cabinets).

   API: DBSheets.plan() → { full, groups, board, top, wall } (memoised), rowCls(board row), render()
   Install: after builder-sync.js (and kainynas-offer.js for the pickers).
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || typeof root.calcCabinet !== 'function') return;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  const esc = s => root.escapeHtml(s);
  const r2 = v => Math.round((+v || 0) * 100) / 100;
  const DEFSZ = { board: [2800, 2070], top: [4100, 600], wall: [4100, 640] };
  const DEFP = { top: 60, wall: 42 };   // €/m² with no material picked: a 4100×600 worktop 147.60 €, a 4100×640 wall panel 110.21 €
  const TOP_RE = /stalvir|worktop|arbeitsplatte/i, WALL_RE = /sienel|sienin|skydas|backsplash|fartuk/i;
  const KL = { facade: ['Fasadai', 'Fronts'], carc: ['Karkasas', 'Carcass'], drawer: ['Stalčiai', 'Drawers'], back: ['Nugarėlės', 'Backs'], top: ['Stalviršis', 'Worktop'], board: ['Plokštė', 'Board'], wall: ['Sienelė', 'Wall panel'] };
  const kl = k => L2((KL[k] || KL.board)[0], (KL[k] || KL.board)[1]);
  const pctS = () => String(Math.round(num(S.quote.waste) * 100) / 100);   // the scrap % as typed: 25, 22.5

  function cfg() {
    const q = S.quote || (S.quote = {}), c = q.sheet = q.sheet || {};
    if (c.mode !== 'pct') c.mode = 'full';
    if (!(num(c.kerf) >= 0) || c.kerf === '' || c.kerf == null) c.kerf = 13;
    if (c.trim === '' || c.trim == null) c.trim = 15;
    if (c.kerfTop === '' || c.kerfTop == null) c.kerfTop = 4;
    c.def = c.def || {};
    return c;
  }

  /* ------------------------------------------------------------------ what a material is, the size it is sold in */
  function clsOf(m, kind) {
    if (kind === 'top') return 'top';
    if (m) { if (m.type === 'top' || TOP_RE.test(m.name || '')) return 'top'; if (WALL_RE.test(m.name || '')) return 'wall'; }
    return 'board';
  }
  const matOf = id => !id ? null : id === '__cheap__' ? (root.cheapestNet ? root.cheapestNet('FASADAS') : null) : (S.materials || []).find(x => x.id === id) || null;
  /* a row of "Papildomos plokštės": chosen by hand, else by its material; a thin board of the model with no material (6–13 mm,
     the HPL wall panel and its returns) is a wall panel */
  function rowCls(b) {
    if (b.cls === 'board' || b.cls === 'top' || b.cls === 'wall') return b.cls;
    const m = matOf(b.mat); if (m) return clsOf(m, '');
    const T = num(b.T); return b.bldId && T >= 6 && T <= 13 ? 'wall' : 'board';
  }
  function sizeOf(m, cls) {
    if (m && (m.unit === 'sheet' || m.sz) && num(m.sL) > 0 && num(m.sW) > 0) return [num(m.sL), num(m.sW)];
    const MP = root.MatPick;
    if (m && !m.bldNew && MP && MP.find) {   // a price-list material picked before the sizes were kept: its row has them
      const it = MP.find({ code: m.code, name: m.name }) || MP.find({ name: m.name });
      if (it && +it.L > 0 && +it.W > 0) { m.sL = +it.L; m.sW = +it.W; m.sz = 1; return [m.sL, m.sW]; }
    }
    const d = DEFSZ[cls].slice();
    /* a material of our own (the model's name, typed by hand): the size used is kept, shown (and editable) in Medžiagos; a
       price-list one waits for the list (MatPick may still be loading) — never locked to a default */
    const listed = m && !m.bldNew && (m.kn || m.code || m.supplier);
    if (m && !listed) { m.sL = d[0]; m.sW = d[1]; m.sz = 1; }
    return d;
  }
  /* the same worktop / wall panel in its other sizes (one price-list row each: … 4200x600, … 2100x600, … 1050x600) */
  const sizeless = s => String(s || '').replace(/\s*\d{3,4}\s*[x×]\s*\d{2,4}(?:\s*[x×]\s*[\d.,]+)?\s*$/i, '').trim().toLowerCase();
  function siblings(m) {
    const MP = root.MatPick; if (!m || !MP || !MP.items) return [];
    const base = sizeless(m.name); if (!base || base === String(m.name || '').trim().toLowerCase()) return [];
    let items; try { items = MP.items() || []; } catch (e) { return []; }
    return items.filter(it => it.kind === 'mat' && +it.L > 0 && +it.W > 0 && String(it.supplier || '') === String(m.supplier || '') && sizeless(it.name) === base)
      .map(it => { const net = it.net != null && it.net !== '' ? num(it.net) : num(it.price) * (100 - num(it.disc)) / 100;
        const price = it.unit === 'm2' ? net * it.L * it.W / 1e6 : it.unit === 'm' ? net * it.L / 1000 : net;
        return { L: +it.L, W: +it.W, price: r2(price), name: it.name }; })
      .filter(x => x.price > 0).sort((a, b) => a.price - b.price);
  }

  /* ------------------------------------------------------------------ the packer (MaxRects, as a CNC nests) */
  function fitIn(free, w, h, rot, heur) {
    let best = null;
    const tryO = (f, pw, ph, r) => {
      if (pw > f.w + 1e-6 || ph > f.h + 1e-6) return;
      let s1, s2; const dw = f.w - pw, dh = f.h - ph;
      if (heur === 'baf') { s1 = f.w * f.h - pw * ph; s2 = Math.min(dw, dh); }
      else if (heur === 'bl') { s1 = f.y + ph; s2 = f.x; }
      else { s1 = Math.min(dw, dh); s2 = Math.max(dw, dh); }
      if (!best || s1 < best.s1 - 1e-9 || (Math.abs(s1 - best.s1) <= 1e-9 && s2 < best.s2)) best = { x: f.x, y: f.y, w: pw, h: ph, r, s1, s2 };
    };
    for (let i = 0; i < free.length; i++) { const f = free[i]; tryO(f, w, h, false); if (rot && Math.abs(w - h) > 1e-6) tryO(f, h, w, true); }
    return best;
  }
  function cutFree(free, u, minD) {
    const out = [];
    for (const f of free) {
      if (u.x >= f.x + f.w || u.x + u.w <= f.x || u.y >= f.y + f.h || u.y + u.h <= f.y) { out.push(f); continue; }
      if (u.x > f.x) out.push({ x: f.x, y: f.y, w: u.x - f.x, h: f.h });
      if (u.x + u.w < f.x + f.w) out.push({ x: u.x + u.w, y: f.y, w: f.x + f.w - u.x - u.w, h: f.h });
      if (u.y > f.y) out.push({ x: f.x, y: f.y, w: f.w, h: u.y - f.y });
      if (u.y + u.h < f.y + f.h) out.push({ x: f.x, y: u.y + u.h, w: f.w, h: f.y + f.h - u.y - u.h });
    }
    const big = out.filter(a => a.w >= minD - 1e-6 && a.h >= minD - 1e-6), keep = [];
    const inside = (a, b) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6;
    big.forEach((a, i) => { for (let j = 0; j < big.length; j++) { if (j === i) continue; const b = big[j]; if (inside(a, b) && !(inside(b, a) && j > i)) return; } keep.push(a); });
    return keep;
  }
  function run(items, BW, BH, heur, minD) {
    const bins = [];
    const put = (b, p, it) => { b.used.push({ x: p.x, y: p.y, w: p.w, h: p.h, r: p.r, it }); b.area += it.L * it.W; b.free = cutFree(b.free, p, minD); };
    for (const it of items) {
      let done = false;
      for (const b of bins) { const p = fitIn(b.free, it.w, it.h, it.rot, heur); if (p) { put(b, p, it); done = true; break; } }
      if (!done) { const b = { free: [{ x: 0, y: 0, w: BW, h: BH }], used: [], area: 0 }; bins.push(b); const p = fitIn(b.free, it.w, it.h, it.rot, heur); if (p) put(b, p, it); }
    }
    return bins;
  }
  const MEMO = new Map();
  /* parts [{L, W, n, label}] on sheets SL × SW: kerf between parts, trim off every edge; rot: a part may be turned (no grain) */
  function pack(parts, SL, SW, kerf, trim, rot) {
    const key = JSON.stringify([SL, SW, kerf, trim, rot, parts.map(p => [p.L, p.W, p.n, p.label])]);
    if (MEMO.has(key)) return MEMO.get(key);
    const U1 = SL - 2 * trim, U2 = SW - 2 * trim, BW = U1 + kerf, BH = U2 + kerf, items = [], warn = [];
    parts.forEach(p => {
      const L = num(p.L), W = num(p.W), n = Math.max(0, Math.round(num(p.n) || 0)); if (!(L > 0 && W > 0) || !n) return;
      const fits = (a, b) => (a <= U1 + 0.01 && b <= U2 + 0.01) || (rot && a <= U2 + 0.01 && b <= U1 + 0.01);
      let pl = L, pw = W, k = 1;
      if (!fits(L, W)) {   // longer / wider than the sheet: made of pieces (a worktop joint)
        let a = L, b = W, UA = U1, UB = U2; if (rot) { a = Math.max(L, W); b = Math.min(L, W); UA = Math.max(U1, U2); UB = Math.min(U1, U2); }
        const ka = Math.max(1, Math.ceil(a / UA - 1e-9)), kb = Math.max(1, Math.ceil(b / UB - 1e-9)); pl = a / ka; pw = b / kb; k = ka * kb;
        warn.push(L2(`${p.label || 'Detalė'} ${Math.round(L)}×${Math.round(W)} didesnė už ${SL}×${SW} — iš ${k} dalių`, `${p.label || 'Part'} ${Math.round(L)}×${Math.round(W)} is bigger than ${SL}×${SW} — made of ${k} pieces`));
      }
      for (let i = 0; i < n * k; i++) items.push({ w: pl + kerf, h: pw + kerf, L: pl, W: pw, label: p.label || '', rot });
    });
    let best = null;
    if (items.length) {
      const minD = Math.min.apply(null, items.map(it => Math.min(it.w, it.h)));
      const LB = Math.ceil(items.reduce((s, it) => s + it.w * it.h, 0) / (BW * BH) - 1e-9);
      const ORD = [(a, b) => b.w * b.h - a.w * a.h, (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h, (a, b) => (b.w + b.h) - (a.w + a.h) || b.w * b.h - a.w * a.h];
      outer: for (const o of ORD) {
        const its = items.slice().sort(o);
        for (const h of ['bssf', 'baf', 'bl']) {
          const bins = run(its, BW, BH, h, minD);
          const last = bins.length ? bins[bins.length - 1].area : 0;
          if (!best || bins.length < best.bins.length || (bins.length === best.bins.length && last < best.last)) best = { bins, last };
          if (best.bins.length <= LB) break outer;
        }
      }
    }
    const res = { warn, bins: (best ? best.bins : []).map(b => ({ area: b.area, parts: b.used.map(u => ({ x: trim + u.x, y: trim + u.y, w: u.w - kerf, h: u.h - kerf, r: u.r, L: u.it.L, W: u.it.W, label: u.it.label })) })) };
    if (MEMO.size > 300) MEMO.clear();
    MEMO.set(key, res);
    return res;
  }

  /* ------------------------------------------------------------------ the parts of the offer, by material */
  const BS = () => root.DBBuilderSync || null;
  function kindOfPart(p, B) {
    if (p.kind) return p.kind;
    if (/^(FASADAS|DURYS|PLOKSTE)$/.test(p.role || '')) return 'facade';
    if (p.role === 'PLAUSAS' || /HDF/i.test(p.mat || '')) return 'back';
    if (p.mat && B.mats && p.mat === B.mats.facade) return 'facade';
    return 'carc';
  }
  function collect() {
    const groups = new Map();
    const add = o => {
      const cls = o.cls || clsOf(o.m, o.kind), p = o.m ? root.netM2(o.m) : num(o.p), T = Math.round(num(o.T)) || '';
      /* by material; parts with no material — and the model's names not found in the price list (still at a default price) —
         by price and thickness: nothing says they are different boards, so they share the sheets */
      const key = o.m && !o.m.bldNew ? 'm:' + o.m.id + ':' + cls : 'p:' + cls + ':' + r2(p) + ':' + T;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { key, m: o.m || null, cls, kind: o.kind, p, T: num(o.T), parts: [], names: new Set(), defKinds: new Set(), rows: new Set(), native: false, extra: 0, cabs: new Set(), mnames: new Set() });
      if (o.m) { g.mnames.add(o.m.name); if (!g.m) g.m = o.m; } else g.nomat = true;
      if (g.kind !== o.kind && o.kind === 'carc') g.kind = 'carc';
      g.parts.push({ L: num(o.L), W: num(o.W), n: o.n == null ? 1 : num(o.n), label: o.label || '' });
      if (o.name != null) { if (String(o.name).trim()) g.names.add(o.name); else g.defKinds.add(o.kind); }
      if (o.row) g.rows.add(o.row); if (o.native) g.native = true; if (o.cab) g.cabs.add(o.cab);
      return g;
    };
    (S.cabinets || []).forEach((c, ci) => {
      const tag = c.name || ('#' + (ci + 1)), r = root.calcCabinet(c);
      if (c.bld && c.bldId && BS()) {
        const B = c.bld, bp = (name, kind) => BS().boardPrice(c, name, kind);
        let topG = null;
        (B.parts || []).forEach(p => {
          if (/NEPJAUT/i.test(p.mat || '') || p.kind === 'appliance') return;   // a stand-in (the oven's place): not cut, not bought
          const kind = kindOfPart(p, B), pr = bp(p.mat, kind);
          const g = add({ m: pr.m || null, kind, cls: kind === 'top' ? 'top' : undefined, p: pr.p, T: p.T, L: p.L, W: p.W, n: p.q || 1, label: tag + ' · ' + (p.n || ''), name: p.mat || '', cab: c.id });
          if (kind === 'top' && !topG) topG = g;
        });
        if (!topG && B.top && num(B.top.L) > 0 && num(B.top.W) > 0) { const pr = bp(B.top.mat, 'top'); topG = add({ m: pr.m || null, kind: 'top', cls: 'top', p: pr.p, T: 0, L: B.top.L, W: B.top.W, label: tag + ' · ' + kl('top'), name: B.top.mat || '', cab: c.id }); }
        if (topG) topG.extra += num(r.topExtra);
        const d = B.drawers || {};
        if (num(d.n) > 0 && num(d.m2) > 0) {   // the builder's drawer boxes made besides the parts: their area, one piece a drawer
          const pr = bp(d.mat, 'carc'), a = num(d.m2) * 1e6 / num(d.n);
          add({ m: pr.m || null, kind: 'drawer', cls: 'board', p: pr.p, T: 16, L: 500, W: Math.max(60, a / 500), n: Math.round(num(d.n)), label: tag + ' · ' + kl('drawer'), name: d.mat || '', cab: c.id });
        }
      } else (r.pcs || []).forEach(q => {
        const m = matOf(q.id);
        add({ m, kind: q.kind, cls: 'board', p: q.p, T: q.T, L: q.L, W: q.W, n: q.n, label: tag + (q.lbl ? ' · ' + q.lbl : ''), native: true, cab: c.id });
      });
    });
    const cut = num(S.rates.cut), edge = num(S.rates.edge) + (root.tapeRate ? root.tapeRate() : 0.5);   // edging work + tape
    (S.boards || []).forEach(b => {
      const q = Math.max(0, Math.round(num(b.qty))), L = num(b.L), W = num(b.W); if (!q || !(L > 0 && W > 0)) return;
      const m = matOf(b.mat), cls = rowCls(b);
      const g = add({ m, kind: 'board', cls, p: m ? root.netM2(m) : num(b.m2price), T: b.T, L, W, n: q, label: b.note || kl(cls), row: b.id });
      if (cls !== 'board') g.extra += (2 * (L + W) / 1000) * cut * q + edge * ((L * num(b.lamL) + W * num(b.lamW)) / 1000) * q;   // its cutting and edges
    });
    return [...groups.values()];
  }

  /* per material: 'full' — the full sheets bought, the offcuts charged; 'pct' — the parts' material + the scrap % (Kaštai "Medž. atlieka %"):
     a board used all the time, its offcuts go to the next job. Kept on a price-list material (it goes with it to the next offers),
     else on the offer (S.quote.sheet.per[group]) */
  function scrapOf(g) {
    if (g.cls !== 'board') return 'full';
    if (g.m && !g.m.bldNew && (g.m.scrap === 'pct' || g.m.scrap === 'full')) return g.m.scrap;
    const p = cfg().per || {}; return p[g.key] === 'pct' ? 'pct' : 'full';
  }
  const own = g => g.m && !g.m.bldNew;
  function pctOf(g) {
    const v = own(g) ? g.m.scrapPct : ((cfg().pcts || {})[g.key]);
    return v != null && v !== '' && isFinite(+v) ? Math.max(0, +v) : num(S.quote.waste);
  }
  const pctTxt = v => String(Math.round(num(v) * 100) / 100);
  /* ------------------------------------------------------------------ the plan: sheets per material, what they cost */
  let LAST = null;
  function plan() {
    const C = cfg(), groups = collect(), out = [];
    const sum = { board: { n: 0, cost: 0, used: 0, left: 0, total: 0, npct: 0, lpct: 0, lfull: 0 }, top: { n: 0, cost: 0, used: 0, left: 0, extra: 0, total: 0 }, wall: { n: 0, cost: 0, used: 0, left: 0, extra: 0, total: 0 } };
    groups.forEach(g => {
      const [SL, SW] = sizeOf(g.m, g.cls), area = SL * SW / 1e6, piece = r2(g.p * area);
      const side = g.cls === 'board', kerf = num(side ? C.kerf : C.kerfTop), trim = side ? num(C.trim) : 0;
      const rot = side ? !(g.m && g.m.grain) : true;
      const res = pack(g.parts, SL, SW, kerf, trim, rot);
      let sheets = res.bins.map(b => ({ L: SL, W: SW, price: piece, name: g.m ? g.m.name : '', parts: b.parts }));
      if (!side && g.m) {   // a piece that fits a shorter (cheaper) size of the same worktop / wall panel is bought so
        const sib = siblings(g.m);
        if (sib.length) sheets = sheets.map(sh => {
          for (const s of sib) {
            if (s.price >= sh.price - 0.005) break;
            const rp = pack(sh.parts.map(q => ({ L: q.L, W: q.W, n: 1, label: q.label })), s.L, s.W, kerf, 0, true);
            if (rp.bins.length === 1 && !rp.warn.length) return { L: s.L, W: s.W, price: s.price, name: s.name, parts: rp.bins[0].parts };
          }
          return sh;
        });
      }
      const usedM2 = g.parts.reduce((s, p) => s + num(p.L) * num(p.W) * num(p.n) / 1e6, 0);
      const cost = r2(sheets.reduce((s, sh) => s + sh.price, 0)), usedCost = usedM2 * g.p, stockM2 = sheets.reduce((s, sh) => s + sh.L * sh.W / 1e6, 0);
      const scrap = scrapOf(g), pct = pctOf(g), left = scrap === 'pct' ? usedCost * pct / 100 : cost - usedCost, total = scrap === 'pct' ? usedCost + left : cost;
      const row = Object.assign(g, { SL, SW, piece, kerf, trim, rot, sheets, n: sheets.length, scrap, pct, sheetCost: cost, cost: total, usedM2, usedCost, left, stockM2, eff: stockM2 > 0 ? usedM2 / stockM2 : 0, warn: res.warn });
      const t = sum[g.cls]; t.n += scrap === 'pct' ? 0 : row.n; t.cost += total; t.used += usedCost; t.left += left; if (t.extra != null) t.extra += g.extra;
      if (g.cls === 'board') { if (scrap === 'pct') { t.npct++; t.lpct += left; } else t.lfull += left; }
      out.push(row);
    });
    Object.keys(sum).forEach(k => { const t = sum[k]; t.total = t.cost + (t.extra || 0); });
    const O = { CL: ['board', 'top', 'wall'] };
    out.sort((a, b) => O.CL.indexOf(a.cls) - O.CL.indexOf(b.cls) || b.cost - a.cost);
    LAST = { full: C.mode === 'full', cfg: C, groups: out, board: sum.board, top: sum.top, wall: sum.wall };
    return LAST;
  }

  /* ------------------------------------------------------------------ the card (Pasiūlymas tab) */
  const OPEN = new Set();
  function sheetSVG(sh, i, n, g) {
    const Wpx = 300, k = Wpx / sh.L, Hpx = Math.max(24, sh.W * k), used = sh.parts.reduce((s, q) => s + q.L * q.W, 0) / (sh.L * sh.W);
    let s = `<figure class="shfig"><figcaption>${i + 1}/${n} · ${sh.L}×${sh.W}${sh.name && sh.name !== (g.m && g.m.name) ? ' · ' + esc(sh.name) : ''} · ${Math.round(used * 100)} % · € ${eur(sh.price)}</figcaption>
      <svg viewBox="0 0 ${Wpx} ${Hpx.toFixed(1)}" width="${Wpx}" height="${Hpx.toFixed(1)}"><rect x="0" y="0" width="${Wpx}" height="${Hpx.toFixed(1)}" class="shsheet"/>`;
    if (g.trim > 0) s += `<rect x="${(g.trim * k).toFixed(1)}" y="${(g.trim * k).toFixed(1)}" width="${((sh.L - 2 * g.trim) * k).toFixed(1)}" height="${((sh.W - 2 * g.trim) * k).toFixed(1)}" class="shtrim"/>`;
    sh.parts.forEach(q => {
      const x = q.x * k, y = q.y * k, w = q.w * k, h = q.h * k;
      s += `<g><title>${esc(q.label)} · ${Math.round(q.L)}×${Math.round(q.W)}</title><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" class="shpart"/>`;
      if (w > 34 && h > 9) { const t = String(q.label || '').split(' · ').pop(); s += `<text x="${(x + 2).toFixed(1)}" y="${(y + Math.min(h - 2, 9)).toFixed(1)}" class="shtxt">${esc(t.slice(0, Math.max(3, Math.floor(w / 5))))}</text>`; }
      s += '</g>';
    });
    return s + '</svg></figure>';
  }
  function sizes(g) {
    const m = new Map(); g.sheets.forEach(sh => { const k = sh.L + '×' + sh.W; m.set(k, (m.get(k) || 0) + 1); });
    if (!m.size) return g.SL + '×' + g.SW;
    return [...m.entries()].map(([k, n]) => (m.size > 1 || n > 1 ? n + '× ' : '') + k).join(', ');
  }
  function nameOf(g) {
    if (g.m && !g.m.bldNew) return esc(g.m.name);
    if (g.m) return [...g.mnames].map(esc).join(', ') + (g.nomat ? ' + ' + L2('be medžiagos', 'no material') : '') + ` <span class="shtag">${L2('ne iš kainyno', 'not from the list')} · ${fx(g.p)} €/m²</span>`;
    return `${kl(g.cls === 'board' ? g.kind : g.cls)}${g.T ? ' ' + Math.round(g.T) + ' mm' : ''} <span class="shtag">${L2('be medžiagos', 'no material')} · ${fx(g.p)} €/m²</span>`;
  }
  function render() {
    const host = document.getElementById('p-quote'); if (!host) return;
    let card = document.getElementById('sheetCard');
    if (!card) {
      card = document.createElement('div'); card.className = 'card'; card.id = 'sheetCard';
      const after = host.querySelector('.grid2'); if (after) after.insertAdjacentElement('afterend', card); else host.appendChild(card);
    }
    const P = LAST || plan(), C = P.cfg, full = P.full;
    const head = `<div class="head"><span class="eyebrow">${L2('Medžiagų pirkimas', 'Material purchase')}</span><h2>${L2('Pilni lakštai, stalviršiai ir sienelės', 'Full sheets, worktops and wall panels')}</h2><div class="hspace"></div>
      <div class="shseg"><button class="${full ? 'on' : ''}" onclick="DBSheets.mode('full')">${L2('Pilni lakštai', 'Full sheets')}</button><button class="${full ? '' : 'on'}" onclick="DBSheets.mode('pct')" title="${L2('Kaip kaštų lentelėje: m² × kaina + atlieka % nuo spintelių', 'As the cost sheet: m² × price + waste % of the cabinets')}">${L2('% atlieka', '% waste')}</button></div></div>`;
    const inp = (key, lab, v, t) => `<label title="${t}">${lab} <input type="number" min="0" step="1" value="${v}" data-k="${key}" onchange="DBSheets.set(this.dataset.k,this.value)"> mm</label>`;
    const cfgRow = `<div class="shcfg">${inp('kerf', L2('Pjūvis', 'Kerf'), C.kerf, L2('Tarp detalių (CNC freza su atsarga, kaip Nesting programoje)', 'Between the parts (CNC bit + margin, as the Nesting app)'))}
      ${inp('trim', L2('Apipjovimas', 'Trim'), C.trim, L2('Nuo kiekvieno lakšto krašto', 'Off every sheet edge'))}
      ${inp('kerfTop', L2('Stalviršių pjūvis', 'Worktop kerf'), C.kerfTop, L2('Stalviršiams ir sienelėms (be apipjovimo)', 'For worktops and wall panels (no trim)'))}
      <label title="${L2('Numatyta atlieka medžiagoms su „%“, kurioms savo % neįrašytas (tas pats kaip Kaštai → Medž. atlieka %)', 'The default scrap for materials set to "%" without their own % (the same as Costs → Material waste %)')}">${L2('Atlieka (numatyta)', 'Scrap (default)')} <input type="number" min="0" step="1" value="${pctS()}" data-k="waste" onchange="DBSheets.set(this.dataset.k,this.value)"> %</label></div>`;
    const TH = `<thead><tr><th>${L2('Medžiaga', 'Material')}</th><th>${L2('Lakštas', 'Sheet')}</th><th class="num">€ / ${L2('vnt.', 'pc')}</th><th class="num">${L2('Detalių m²', 'Parts m²')}</th><th class="num">${L2('Pirkti', 'Buy')}</th><th class="num">${L2('Išnaud.', 'Used')}</th><th class="num">${L2('Suma €', 'Total €')}</th><th class="num">${L2('Likutis €', 'Offcut €')}</th></tr></thead>`;
    const sec = (cls, title, note) => {
      const gs = P.groups.filter(g => g.cls === cls); if (!gs.length) return '';
      let h = `<tr class="shsec"><td colspan="8">${title} <span class="muted">${note}</span></td></tr>`;
      gs.forEach(g => {
        const open = OPEN.has(g.key), pick = g.names.size || g.defKinds.size || g.rows.size;
        const src = [g.cabs.size ? g.cabs.size + ' ' + L2('spint.', 'cab.') : '', g.rows.size ? g.rows.size + ' ' + L2('plokšt. eil.', 'board rows') : ''].filter(Boolean).join(' · ');
        h += `<tr class="shrow${open ? ' open' : ''}" onclick="DBSheets.toggle(event,${esc(JSON.stringify(g.key))})">
          <td><div class="shname">${nameOf(g)}</div><div class="shsub">${g.m && g.m.supplier ? esc(g.m.supplier) + ' · ' : ''}${src}${g.parts.length ? ' · ' + g.parts.reduce((s, p) => s + num(p.n), 0) + ' ' + L2('det.', 'parts') : ''}
            ${cls === 'board' ? ` · <span class="shscrap" onclick="event.stopPropagation()" title="${L2('Atlieka: pilnų lakštų likutis arba % nuo detalių medžiagos (kai likučiai naudojami kituose darbuose)', 'Scrap: the full sheets\' offcuts, or a % of the parts\' material (when the offcuts go to other jobs)')}"><button class="${g.scrap !== 'pct' ? 'on' : ''}" onclick="DBSheets.scrap(${esc(JSON.stringify(g.key))},'full')">${L2('pilni lakštai', 'full sheets')}</button>${g.scrap === 'pct' ? `<span class="on shpctseg"><input class="shpctin" type="number" min="0" max="300" step="1" value="${pctTxt(g.pct)}" data-key="${esc(g.key)}" title="${L2('Šios medžiagos atliekos % (tuščia — numatyta)', 'This material\'s scrap % (empty — the default)')}" onchange="DBSheets.pct(this.dataset.key,this.value)"> %</span>` : `<button onclick="DBSheets.scrap(${esc(JSON.stringify(g.key))},'pct')">${pctTxt(g.pct)} %</button>`}</span>` : ''}
            ${cls === 'board' && g.m ? ` · <button class="shgrain" onclick="event.stopPropagation();DBSheets.grain(${esc(JSON.stringify(g.m.id))})" title="${L2('Raštas: detalių nesukti', 'Grain: parts not turned')}">${g.m.grain ? '⇅ ' + L2('raštas', 'grain') : '↻ ' + L2('sukama', 'turns')}</button>` : ''}</div>
            ${pick ? `<input class="shpick" data-key="${esc(g.key)}" placeholder="${L2('keisti medžiagą — rašykite ieškoti kainyne…', 'change material — type to search the list…')}" autocomplete="off" spellcheck="false" onclick="event.stopPropagation()">` : g.native ? `<div class="shsub">${L2('medžiaga — spintelės nustatymuose', 'material — in the cabinet\'s settings')}</div>` : ''}
            ${g.warn.length ? `<div class="shwarn">⚠ ${g.warn.map(esc).join('<br>')}</div>` : ''}</td>
          <td class="mono${g.scrap === 'pct' ? ' muted' : ''}">${sizes(g)}</td><td class="num">${eur(g.piece)}</td><td class="num">${fx(g.usedM2, 2)}</td>
          <td class="num">${g.scrap === 'pct' ? `<span class="muted" title="${L2('Lakštų tiek reikėtų — skaičiuojama % atlieka', 'Sheets it would take — counted with the scrap %')}">(${g.n})</span>` : `<b>${g.n}</b>`}</td><td class="num${g.scrap === 'pct' ? ' muted' : ''}">${Math.round(g.eff * 100)} %</td>
          <td class="num"><b>${eur(g.cost)}</b></td><td class="num">${cls === 'board' ? eur(g.left) + (g.scrap === 'pct' ? `<small class="shpct">${pctTxt(g.pct)} %</small>` : '') : '<span class="muted">—</span>'}</td></tr>`;
        if (open) h += `<tr class="shlay"><td colspan="8">${g.sheets.map((sh, i) => sheetSVG(sh, i, g.sheets.length, g)).join('')}</td></tr>`;
      });
      return h;
    };
    const b = P.board, t = P.top, w = P.wall;
    const foot = `<tfoot><tr><td colspan="4" class="right">${L2('Plokštės', 'Boards')}: ${b.n} ${L2('lakšt.', 'sheets')}${b.npct ? ` + ${b.npct} ${L2('medž. su %', 'mat. at %')}` : ''}</td><td></td><td></td><td class="num">${eur(b.cost)}</td><td class="num"><b>${eur(b.left)}</b></td></tr></tfoot>`;
    const notes = full
      ? `<p class="shnote">${L2(`Plokščių atlieka <b>€ ${eur(b.left)}</b> — kainodaros eilutė „Medžiagos atlieka“: pilnų lakštų likutis € ${eur(b.lfull)}${b.npct ? `, % nuo detalių medžiagos € ${eur(b.lpct)}` : ''}.`, `Boards' scrap <b>€ ${eur(b.left)}</b> — the ladder's "Material waste": the full sheets' offcuts € ${eur(b.lfull)}${b.npct ? `, % of the parts' material € ${eur(b.lpct)}` : ''}.`)}
         ${t.n ? L2(` Stalviršiai: ${t.n} vnt. € ${eur(t.cost)} + pjovimas, briaunos € ${eur(t.extra)} → „Stalviršis“.`, ` Worktops: ${t.n} pcs € ${eur(t.cost)} + cutting, edges € ${eur(t.extra)} → "Countertop".`) : ''}
         ${w.n ? L2(` Sienelės: ${w.n} vnt. € ${eur(w.cost)} + pjovimas € ${eur(w.extra)} → „HPL“.`, ` Wall panels: ${w.n} pcs € ${eur(w.cost)} + cutting € ${eur(w.extra)} → "HPL".`) : ''}</p>`
      : `<p class="shnote">${L2('Skaičiuojama kaip kaštų lentelėje: medžiagos m² × kaina, atlieka % nuo spintelių; stalviršis — m². Lakštų skaičius rodomas tik informacijai.', 'Counted as the cost sheet: material m² × price, waste % of the cabinets; the worktop by the m². The sheet counts are for information only.')}</p>`;
    card.innerHTML = head + `<div class="body">${cfgRow}<div class="tblwrap"><table class="shtbl">${TH}<tbody>
      ${sec('board', L2('Plokštės', 'Boards'), L2('— lakštai, CNC išdėstymas', '— sheets, CNC nesting'))}
      ${sec('top', L2('Stalviršiai', 'Worktops'), L2('— perkami visu ilgiu', '— bought whole'))}
      ${sec('wall', L2('Sienelės', 'Wall panels'), L2('— perkamos visos', '— bought whole'))}
      </tbody>${foot}</table></div>${notes}</div>`;
    bind(card);
  }
  function bind(card) {
    const MP = root.MatPick; if (!MP) return;
    card.querySelectorAll('.shpick').forEach(inp => inp.addEventListener('focus', () => {
      const g = (LAST && LAST.groups || []).find(x => x.key === inp.dataset.key); if (!g) return;
      MP.open(inp, {
        lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: true, free: false,
        filter: it => it.kind === 'mat' && it.type !== 'edge' && (g.cls === 'top' ? it.type === 'top' || TOP_RE.test(it.name) : g.cls === 'wall' ? WALL_RE.test(it.name) || it.type === 'other' || it.type === 'board' : it.type !== 'top'),
        local: () => (S.materials || []).filter(x => x.unit !== 'm' && x.name && clsOf(x, '') === (g.cls === 'board' ? 'board' : g.cls)).map(x => ({ label: x.name, value: x.id, badge: L2('projekte', 'in project') })),
        onPick: sel => {
          let id = '';
          if (sel.local) id = sel.local.value;
          else if (sel.item) { const mm = root.offerMatFromList ? root.offerMatFromList(sel.item.name) : null; id = mm ? mm.id : ''; }
          if (id) API.setMat(g.key, id);
        }
      });
    }));
  }

  const API = {
    plan, rowCls, clsOf, render, pack,
    last: () => LAST,
    mode(v) { cfg().mode = v === 'pct' ? 'pct' : 'full'; refresh(); },
    set(k, v) { const c = cfg(); if (['kerf', 'trim', 'kerfTop'].includes(k)) c[k] = Math.max(0, num(v)); if (k === 'waste') S.quote.waste = Math.max(0, num(v)); refresh(); },
    pct(key, v) {   // a material's own scrap %; empty — back to the default
      const g = (LAST && LAST.groups || []).find(x => x.key === key); if (!g) return;
      const val = String(v).trim() === '' ? null : Math.max(0, num(v));
      if (own(g)) { if (val == null) delete g.m.scrapPct; else g.m.scrapPct = val; }
      else { const c = cfg(); c.pcts = c.pcts || {}; if (val == null) delete c.pcts[key]; else c.pcts[key] = val; }
      refresh();
    },
    scrap(key, mode) {
      const g = (LAST && LAST.groups || []).find(x => x.key === key); if (!g) return; mode = mode === 'pct' ? 'pct' : 'full';
      if (g.m && !g.m.bldNew) g.m.scrap = mode; else { const c = cfg(); c.per = c.per || {}; c.per[key] = mode; }
      refresh();
    },
    grain(id) { const m = matOf(id); if (m) { m.grain = !m.grain; refresh(); } },
    toggle(ev, key) { if (ev && ev.target && /INPUT|BUTTON/.test(ev.target.tagName)) return; if (OPEN.has(key)) OPEN.delete(key); else OPEN.add(key); render(); },
    /* a material for every part of the group: the model's names linked to it, the unnamed parts' default, the board rows */
    setMat(key, id) {
      const g = (LAST && LAST.groups || []).find(x => x.key === key), m = matOf(id); if (!g || !m) return;
      const C = cfg();
      g.defKinds.forEach(k => { C.def[k] = id; });
      g.rows.forEach(rid => { const b = (S.boards || []).find(x => x.id === rid); if (b) { b.mat = id; b.m2price = root.netM2(m); } });
      if (g.names.size && BS()) { S.bldLink = S.bldLink || {}; g.names.forEach(n => { S.bldLink['b:' + BS().nkey(n)] = id; }); }
      if (g.cls === 'top' && !m.type) m.type = 'top';
      OPEN.delete(key);
      try { root.renderMaterials(); root.renderBoards(); root.renderCabinets(); } catch (e) {}
      root.recalc(); root.saveNow();
      root.toast(L2('Medžiaga pakeista: ', 'Material changed: ') + m.name);
    }
  };
  function refresh() { try { root.renderBoards(); root.renderRates(); } catch (e) {} root.recalc(); root.saveNow(); }
  root.DBSheets = API;

  /* the price list arriving (sheet sizes of the materials from it): count again */
  try { if (root.MatPick && root.MatPick.ready) root.MatPick.ready().then(() => { try { root.recalc(); } catch (e) {} }); } catch (e) {}
  /* every recalculation redraws the card (the plan itself is memoised per material) */
  const _recalc = root.recalc;
  if (typeof _recalc === 'function') root.recalc = function () { const v = _recalc.apply(this, arguments); try { render(); } catch (e) { console.warn('[sheets]', e); } return v; };

  const st = document.createElement('style');
  st.textContent = `#sheetCard .shseg{display:inline-flex;border:1px solid var(--line,#d9dde3);border-radius:8px;overflow:hidden}
    #sheetCard .shseg button{border:0;background:transparent;padding:6px 12px;font:inherit;font-size:12.5px;cursor:pointer;color:var(--ink2,#555)}
    #sheetCard .shseg button.on{background:var(--accent,#2f54eb);color:#fff}
    #sheetCard .shcfg{display:flex;gap:16px;flex-wrap:wrap;font-size:12.5px;color:var(--ink2,#555);margin:6px 0 10px}
    #sheetCard .shcfg input{width:58px;padding:3px 5px}
    #sheetCard .shtbl td{vertical-align:top;font-size:12.5px}
    #sheetCard .shsec td{background:var(--bg2,#f4f6f8);font-weight:600;font-size:12px;letter-spacing:.02em}
    #sheetCard .shrow{cursor:pointer}#sheetCard .shrow:hover td{background:rgba(47,84,235,.04)}
    #sheetCard .shrow.open td{background:rgba(47,84,235,.06)}
    #sheetCard .shname{font-weight:600}#sheetCard .shsub{font-size:11.5px;color:var(--ink2,#667)}
    #sheetCard .shtag{font-weight:400;font-size:11px;color:#a15c00;background:#fff4e0;border-radius:4px;padding:0 5px;margin-left:4px}
    #sheetCard .shpick{margin-top:4px;width:100%;max-width:360px;font-size:12px;padding:3px 6px}
    #sheetCard .shscrap{display:inline-flex;border:1px solid var(--line,#d9dde3);border-radius:6px;overflow:hidden;vertical-align:middle}
    #sheetCard .shscrap button{border:0;background:#fff;font:inherit;font-size:11px;padding:1px 7px;cursor:pointer;color:var(--ink2,#555)}
    #sheetCard .shscrap button.on,#sheetCard .shscrap .shpctseg{background:var(--accent,#2f54eb);color:#fff}
    #sheetCard .shscrap .shpctseg{display:inline-flex;align-items:center;gap:1px;font-size:11px;padding:0 6px 0 3px}
    #sheetCard .shscrap .shpctin{width:34px!important;min-width:0!important;height:17px!important;min-height:0!important;border:0!important;box-shadow:none!important;background:rgba(255,255,255,.22)!important;color:#fff!important;font:600 11px/17px inherit!important;padding:0 3px!important;margin:0!important;text-align:right;border-radius:3px!important;-moz-appearance:textfield}
    #sheetCard .shscrap .shpctin:focus{outline:1px solid #fff;background:rgba(255,255,255,.35)!important}
    #sheetCard .shscrap .shpctin::-webkit-inner-spin-button{opacity:.6}
    #sheetCard .shpct{display:block;font-size:10.5px;color:var(--ink2,#667)}#sheetCard td.muted{color:var(--ink2,#8a93a0)}
    #sheetCard .shgrain{border:1px solid var(--line,#d9dde3);background:#fff;border-radius:5px;font-size:11px;padding:0 5px;cursor:pointer}
    #sheetCard .shwarn{font-size:11.5px;color:#b42318;margin-top:3px}
    #sheetCard .shlay td{background:#fafbfc}#sheetCard .shfig{display:inline-block;margin:6px 12px 6px 0;vertical-align:top}
    #sheetCard .shfig figcaption{font-size:11px;color:var(--ink2,#667);margin-bottom:2px}
    #sheetCard .shsheet{fill:#eef0f3;stroke:#9aa3ad;stroke-width:.6}#sheetCard .shtrim{fill:none;stroke:#c3c9d0;stroke-dasharray:2 2;stroke-width:.5}
    #sheetCard .shpart{fill:#cfe0ff;stroke:#2f54eb;stroke-width:.5}#sheetCard .shtxt{font-size:6.5px;fill:#1d2b5c;font-family:Inter,sans-serif}
    #sheetCard .shnote{font-size:12.5px;color:var(--ink2,#555);margin:10px 0 0}`;
  document.head.appendChild(st);
})(window);
