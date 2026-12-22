/* =====================================================================
   Dėdės Baldai · Pasiūlymai — SPINTELIŲ KŪRĖJO PROJEKTAS (sinchronizuotas)
   ---------------------------------------------------------------------
   An offer linked to a project of the cabinet builder (/builder/) takes
   its cabinets from there and keeps them up to date: while the builder
   is open in this browser the offer follows within a second or two
   (localStorage 'dbKurejas.offerFeed' + the storage event); on another
   computer from the workspaces row 'builder-offer-<project id>' (checked
   on opening, on returning to the tab and every 30 s).

   The builder publishes quantities only (builder: src/ui/67-offerfeed.js):
   every board by material and m² (a visible side in the front material is
   a front board; backs and the worktop are outside the m² the overheads
   follow), cutting metres, banding metres per edge material (karkaso /
   PAGAL FASADA …), the drawer boxes made besides the parts, the worktop
   and every fitting. Prices are the offer's own: a material by its name
   in Medžiagos (a new name is added there once, at the default price for
   its kind, marked), an edge by its name (unit €/m), a fitting in
   Įkainiai (fasteners are in the "tvirtinimo €/m²" line, as before), then
   the usual ladder. Sizes, parts and fittings are changed in the builder.

   A project FILE of the builder (.json, "app":"db-kurejas" — what the SolidWorks macro writes, or the builder's own
   export) is read the same way: builder-feed.js runs the builder's own engine on it here and makes the same quantities;
   the cabinets keep their builder definition (c.bldDef), so their pictures, the 3D view and Baldai show the real cabinet,
   and a size changed in Baldai is counted again by the engine. The file's room (walls, places) comes with it; its notes
   (what the model has that the builder does not draw) are shown over the cabinets. Such an offer is not synced: a newer
   file is loaded again (same cabinets, same places, by the builder ids).

   Install: after import-module.js:
       <script src="builder-feed.js"></script>
       <script src="builder-sync.js"></script>
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || typeof root.calcCabinet !== 'function') return;
  const L2 = (lt, en) => (LANG === 'lt' ? lt : en);
  const esc = s => root.escapeHtml(s);
  const isBld = c => !!(c && c.bld && c.bldId);
  const FD = () => root.DBFeed || null;
  const hasDef = c => isBld(c) && !!c.bldDef && !!FD();
  const isFile = () => !!(S.bld && S.bld.src === 'file');
  const FEED = 'dbKurejas.offerFeed';
  const CONNECTOR = /konfirmat|confirmat|ekscentrik|minifix|kaišč|kaisc|dowel|varžt|varzt|laikikl|sraig|kojel/i;   // in the "tvirtinimai €/m²" (legs too, as the cost sheet) unless priced in Įkainiai
  /* door fittings are priced per door, as the cost sheet (Excel INFO: "BLUM LANKSTAI 13" × the fronts): the hinges are counted for the list */
  const DOOR_HW_RE = /^(BLUM LANKSTAI|BLUM TIP-ON|KT\. LANKSTAI|KT\. TIP-ON)$/i;
  const KIND = { facade: ['Fasadas', 'Front'], carc: ['Karkasas', 'Carcass'], drawer: ['Stalčiai', 'Drawers'], back: ['Nugara', 'Back'], top: ['Stalviršis', 'Worktop'] };
  const DEF = { facade: 29, carc: 8, drawer: 8, back: 5, top: 60, wall: 42 };   // wall: a 4100×640 HPL panel ≈ 110 € (sheets.js)
  const nkey = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const r3 = v => Math.round((+v || 0) * 1000) / 1000;

  /* ------------------------------------------------------------------ prices */
  const catOf = kind => kind === 'facade' ? 'FASADAS' : (kind === 'carc' || kind === 'drawer') ? 'KARKASAS' : 'KITA';
  /* a board and its edge band are usually named the same in the builder ("KARKASAI 18mm" board, "KARKASAI 18mm" edge):
     the board is the material sold by the m² / sheet, the edge the one sold by the metre — an edge whose name is taken by a
     board is kept as "<name> · briauna" */
  const EDGE_SFX = ' · briauna';
  const linked = (pre, name) => { const id = (S.bldLink || {})[pre + nkey(name)]; return id ? (S.materials || []).find(x => x.id === id) || null : null; };
  const findBoard = name => {
    const k = nkey(name); if (!k) return null;
    const lk = linked('b:', name); if (lk && lk.unit !== 'm') return lk;
    const m = (S.materials || []).find(x => nkey(x.name) === k && x.unit !== 'm'); if (m) return m;
    const l = root.offerMatFromList ? root.offerMatFromList(name) : null; return l && l.unit !== 'm' ? l : null;
  };
  const findEdge = name => {
    const k = nkey(name); if (!k) return null; const all = S.materials || [];
    const lk = linked('e:', name); if (lk && lk.unit === 'm') return lk;
    const m = all.find(x => x.unit === 'm' && nkey(x.name) === k) || all.find(x => x.unit === 'm' && nkey(x.name) === nkey(name + EDGE_SFX)); if (m) return m;
    if (all.some(x => nkey(x.name) === k)) return null;   // the name is a board's: not the list's board either
    const l = root.offerMatFromList ? root.offerMatFromList(name) : null; return l && l.unit === 'm' ? l : null;
  };
  /* the price-list row for a model's material name by its decor code (S128 Pembroke → "LMDP 18 S128 Pembroke", S032 18mm → "MDF … 18
     S032D …"): the code in the row's name or code, the board's thickness, the decor's words, a front board for a front; taken only
     when that leaves one row (or rows of one price) — a name with no code (KARKASAI 18mm) stays at the default for its kind */
  function listMatch(name, kind, t) {
    const MP = root.MatPick, items = MP && MP.items ? MP.items() : null; if (!items || !items.length) return null;
    const U = String(name || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const codes = (U.match(/\b[A-Z]{1,3}\d{3,5}\b/g) || []); if (!codes.length) return null;
    const tm = /(\d+(?:[.,]\d+)?)\s*MM\b/.exec(U), th = num(t) > 0 ? num(t) : tm ? parseFloat(tm[1].replace(',', '.')) : 0;
    const words = U.replace(/\d+(?:[.,]\d+)?\s*MM\b/g, ' ').split(/[^A-Z0-9]+/).filter(w => w.length >= 3 && !codes.includes(w) && !/^\d+$/.test(w));
    const up = it => (String(it.name || '') + ' ' + String(it.code || '')).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let cand = items.filter(it => it.kind === 'mat' && it.type !== 'edge' && (it.unit === 'm2' || it.unit === 'sheet') &&
      codes.every(c => new RegExp('(^|[^A-Z0-9])' + c + '[A-Z]?($|[^A-Z0-9])').test(up(it))));
    if (th) cand = cand.filter(it => Math.abs(num(it.t) - th) < 0.6);
    if (words.length && cand.length > 1) { const w = cand.filter(it => words.every(x => up(it).includes(x))); if (w.length) cand = w; }
    if (kind === 'facade' && cand.length > 1) { const f = cand.filter(it => it.use === 'front'); if (f.length) cand = f; }
    if (!cand.length) return null;
    const net = it => num(it.netM2) || num(it.net) || num(it.price), p0 = net(cand[0]);
    return cand.every(it => Math.abs(net(it) - p0) < 0.005) ? cand[0] : null;
  }
  /* a part with no material name: the material picked for that use in "Medžiagų pirkimas" (sheets.js), else the cabinet's default */
  const defMat = (name, kind) => { if (String(name || '').trim()) return null; const id = (((S.quote || {}).sheet || {}).def || {})[kind];
    return id ? (S.materials || []).find(x => x.id === id) || null : null; };
  function boardPrice(c, name, kind) {
    const m = findBoard(name) || defMat(name, kind);
    if (m && m.unit !== 'm') return { p: root.netM2(m), ok: !m.bldNew, m };
    const d = kind === 'facade' ? +c.defFacadePrice : kind === 'back' ? +c.backPrice : kind === 'top' ? DEF.top : +c.carcPrice;
    return { p: isFinite(d) && d > 0 ? d : DEF[kind] || 0, ok: false };
  }
  /* an edge metre = the TAPE (its material: picked from the price list / typed, else Kaštai's default tape) + the edging WORK
     (Kaštai: Laminavimas — darbas €/m). An edge of the model not priced yet was once made at the work rate (1.7): it is a tape now */
  const tapeDef = () => (typeof root.tapeRate === 'function' ? root.tapeRate() : 0.5);
  function edgePrice(name) {
    const work = num(S.rates.edge), m = findEdge(name);
    if (m) {
      if (m.bldNew && !m.tape) { m.price = tapeDef(); m.tape = 1; }
      const tape = num(m.price) * (100 - num(m.disc)) / 100;
      return { p: tape + work, tape, work, ok: !m.bldNew, m };
    }
    const tape = tapeDef();
    return { p: tape + work, tape, work, ok: !name };
  }
  const hwBase = item => String(item || '').replace(/[,\s]+[LW]{1,2}=\d+.*$/, '').replace(/\s+[LW]=\d+.*$/, '').trim();
  function hwPrice(item) {
    const hw = S.rates.hw || {};
    const fresh = k => (S.rates.hwCustom || []).some(h => h.name === k && h.bldNew);
    if (hw[item] != null && hw[item] !== '') return { key: item, p: num(hw[item]), ok: !fresh(item) };
    const b = hwBase(item);
    if (hw[b] != null && hw[b] !== '') return { key: b, p: num(hw[b]), ok: !fresh(b) };
    if (CONNECTOR.test(item)) return { key: b, p: 0, ok: true, incl: true };
    // an LED groove's profile / strip (per metre) with no price of its own: the offer's LED rate (Priedai → LED juosta, €/m)
    const ledR = num(((S.rates || {}).accUnit || {}).led);
    if (/^LED\b/i.test(item) && ledR > 0) return { key: b, p: ledR, ok: true };
    return { key: b, p: 0, ok: false };
  }
  const hwCat = k => /TANDEM|MERIVO|GUOLIN|STALČ|STALC|CARGO|PASLĖPTO/i.test(k) ? 'drawer' : /LANKST|TIP-ON|VYR/i.test(k) ? 'door' : 'other';

  /* one cabinet from the builder → the same result shape as calcCabinet / calcParts */
  function calcBld(c) {
    const B = c.bld, cut = num(S.rates.cut), W = num(c.W);
    const G = {}; ['facade', 'box', 'part', 'drawer', 'shelf', 'back', 'top'].forEach(k => G[k] = { m2: 0, cut: 0, band: 0, mat: 0, edge: 0 });
    const gOf = kind => kind === 'facade' ? G.facade : kind === 'drawer' ? G.drawer : kind === 'back' ? G.back : kind === 'top' ? G.top : G.box;
    const missing = [];
    let facadeM2 = 0, carcM2 = 0, drawerM2 = 0, mat = 0, edgeCost = 0, cutLen = num(B.cutM), bandLen = 0;
    (B.boards || []).forEach(b => {
      const pr = boardPrice(c, b.mat, b.kind), g = gOf(b.kind), m2 = num(b.m2);
      if (!pr.ok) missing.push(L2('medžiaga „', 'material “') + (b.mat || L2('be pavadinimo', 'no name')) + L2('“ — kaina numatyta', '” — default price'));
      g.m2 += m2; g.mat += m2 * pr.p; mat += m2 * pr.p;
      if (b.basis) { if (b.kind === 'facade') facadeM2 += m2; else if (b.kind === 'drawer') drawerM2 += m2; else carcM2 += m2; }
    });
    // cutting belongs to the board groups in proportion to their area (for the breakdown only — the sum is exact)
    const totM2 = Object.values(G).reduce((s, g) => s + g.m2, 0) || 1;
    Object.values(G).forEach(g => { g.cut = num(B.cutM) * g.m2 / totM2; });
    Object.keys(B.edges || {}).forEach(name => {
      const m = num(B.edges[name]), pr = edgePrice(name); bandLen += m; edgeCost += m * pr.p;
      if (!pr.ok && name) missing.push(L2('briauna „', 'edge “') + name + L2('“ — kaina numatyta', '” — default price'));
    });
    const d = B.drawers || {};
    if (num(d.n) > 0) {
      const pr = boardPrice(c, d.mat, 'carc'), m2 = num(d.m2);
      G.drawer.m2 += m2; G.drawer.mat += m2 * pr.p; mat += m2 * pr.p; drawerM2 += m2;
      G.drawer.cut += num(d.cutM); cutLen += num(d.cutM); bandLen += num(d.bandM); edgeCost += num(d.bandM) * (num(S.rates.edge) + tapeDef());
    }
    /* the worktop: its own line of the offer ("Stalviršis", as the cost sheet) — not in the cabinet's price, so the cabinets'
       markup, defects and material waste are not counted on it */
    let topCost = 0, topM2 = 0, topExtra = 0;
    if (B.top) {
      const pr = boardPrice(c, B.top.mat, 'top'), m2 = num(B.top.m2);
      if (!pr.ok) missing.push(L2('stalviršis „', 'worktop “') + (B.top.mat || '—') + L2('“ — kaina numatyta', '” — default price'));
      G.top.m2 += m2; G.top.mat += m2 * pr.p; G.top.cut += num(B.top.cutM); topM2 = m2; topCost = m2 * pr.p + num(B.top.cutM) * cut;
      if (num(B.top.edgeM) > 0) { const ep = edgePrice(B.top.edge); G.top.edge += num(B.top.edgeM) * ep.p; topCost += num(B.top.edgeM) * ep.p; }
      topExtra = topCost - m2 * pr.p;   // its cutting and edges (sheets.js buys the whole pieces)
    }
    const hwBreak = {}; let hwCost = 0;
    const doorHw = (B.hw || []).filter(h => num(h.qty) > 0 && DOOR_HW_RE.test(hwPrice(h.item).key));
    (B.hw || []).forEach(h => {
      const q = num(h.qty); if (q <= 0) return; const hp = hwPrice(h.item);
      if (!hp.ok) missing.push(L2('furnitūra „', 'fitting “') + hp.key + L2('“ — kaina nenurodyta (Įkainiai)', '” — no price (Rates)'));
      const k = hp.incl ? h.item : hp.key, e = hwBreak[k] = hwBreak[k] || { n: 0, cost: 0, cat: hwCat(k), incl: !!hp.incl, unit: h.unit || '', price: hp.p };
      let cost = q * hp.p;
      if (!hp.incl && DOOR_HW_RE.test(hp.key)) {   // per door: the cabinet's doors (one kind of door fitting), else a door per 2 hinges
        const d = num(B.doors) > 0 && doorHw.length === 1 ? num(B.doors) : Math.max(1, Math.round(q / 2));
        cost = d * hp.p; e.doors = (e.doors || 0) + d; }
      e.n = r3(e.n + q); e.cost += cost; hwCost += cost;
    });
    const net = mat + cutLen * cut, withLam = net + edgeCost;
    return { G, hwCost, hwBreak, secOut: [], cols: 1, colW: [W], colUsed: [], perPart: [], bld: true, missing, edgeCost, cutCost: cutLen * cut, matCost: mat, topCost, topM2, topExtra,
      coverM2: 0, facadeM2, carcM2, drawerM2, cutLen, bandLen, net, withLam, withHw: withLam + hwCost, valid: true, over: false };
  }

  /* ------------------------------------------------------------------ app hooks */
  const OB = root.DBOfferBuild;
  if (OB && FD()) {   // the 3D view (render-module.js) of a cabinet from a file: its own builder definition and the current engine
    const _tb = OB.toBuilder, _b = OB.build;
    OB.toBuilder = function (c) { return c && c.bldDef && FD() ? FD().engineDef(FD().norm(c.bldDef)) : _tb.apply(this, arguments); };
    OB.build = function (c) { if (c && c.bldDef && FD()) { const def = OB.toBuilder(c); return { def, r: FD().engine.buildCabinet(def, 0, 'OFFER') }; } return _b.apply(this, arguments); };
  }
  const _calc = root.calcCabinet;
  root.calcCabinet = function (c) { return isBld(c) ? calcBld(c) : _calc.apply(this, arguments); };
  const _sec = root.sectionsHTML;
  root.sectionsHTML = function (i, c, r) { return isBld(c) ? '' : _sec.apply(this, arguments); };
  const _svg = root.cabinetSVG;
  root.cabinetSVG = function (c, r) { return isBld(c) && !hasDef(c) ? bldSVG(c) : _svg.apply(this, arguments); };
  const _desc = root.quoteItemDesc;
  if (_desc) root.quoteItemDesc = function (c) {
    if (!isBld(c)) return _desc.apply(this, arguments);
    const B = c.bld, bits = [];
    if (B.drawerN) bits.push(L2(`stalčiai ${B.drawerN}`, `${B.drawerN} drawers`));
    if (B.doors) bits.push(L2(`durys ${B.doors}`, `${B.doors} doors`));
    return `${c.W}×${c.H}×${c.D}${bits.length ? ' · ' + bits.join(', ') : ''}`;
  };
  const _brk = root.cabBreakdown;
  root.cabBreakdown = function (c, r) {
    if (!isBld(c) || !r || !r.bld) return _brk.apply(this, arguments);
    const row = (l, m, v, cls) => `<div class="br ${cls || ''}"><div class="bl">${l}</div><div class="bm">${m}</div><div class="bv">€ ${eur(v)}</div></div>`;
    let h = '';
    ['facade', 'box', 'drawer', 'back', 'top'].forEach(k => { const g = r.G[k]; if (g.m2 > 0) h += row(L2(...(KIND[k === 'box' ? 'carc' : k])), fx(g.m2, 3) + ' m²', g.mat); });
    h += row(L2('Pjovimas', 'Cutting'), fx(r.cutLen, 1) + ' m', r.cutCost);
    h += row(L2('Briaunos', 'Edging'), fx(r.bandLen, 1) + ' m', r.edgeCost);
    h += row(t('grpHw'), '', r.hwCost);
    h += row(t('oNet'), '', r.net, 'tot') + row(t('oLam'), '', r.withLam) + row(t('oHw'), '', r.withHw, 'grand');
    return h;
  };

  function bldSVG(c) {
    const B = c.bld, W = +c.W || 600, H = +c.H || 720, sc = Math.min(200 / W, 190 / H), w = W * sc, h = H * sc, x = (230 - w) / 2, y = (215 - h) / 2;
    let lines = '';
    if (B.drawerN && !B.doors) for (let k = 1; k < B.drawerN; k++) lines += `<line x1="${x}" x2="${x + w}" y1="${y + h * k / B.drawerN}" y2="${y + h * k / B.drawerN}" stroke="currentColor" stroke-opacity=".5"/>`;
    else if (B.doors > 1) for (let k = 1; k < B.doors; k++) lines += `<line y1="${y}" y2="${y + h}" x1="${x + w * k / B.doors}" x2="${x + w * k / B.doors}" stroke="currentColor" stroke-opacity=".5"/>`;
    return `<svg viewBox="0 0 230 250" width="100%" style="max-height:250px;color:var(--ink)"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--bench)" stroke="currentColor" stroke-width="1.5"/>${lines}
      <text x="115" y="${y + h + 16}" text-anchor="middle" font-size="11" fill="var(--ink2)" font-family="var(--mono)">${c.W}×${c.H}×${c.D}</text>
      <text x="115" y="${y + h + 31}" text-anchor="middle" font-size="11" fill="var(--ink2)">${(B.parts || []).length} ${L2('detalių', 'parts')} · ${B.drawerN || 0} ${L2('stalč.', 'dr.')} · ${B.doors || 0} ${L2('dur.', 'doors')}</text></svg>`;
  }

  /* a material search field (the shared price list + the project's materials, /hub/shared/matpick.js); edges search edges */
  const qa = v => JSON.stringify(String(v == null ? '' : v)).replace(/"/g, '&quot;');
  function pickHTML(cat, edge, sel, onSel, ph, nameCb, cur) {
    const m = sel ? (S.materials || []).find(x => x.id === sel) : null;
    if (DRW() && nameCb) {   // the drawings app: the material is just its name (as on the drawings) — typed, no price list
      return `<span class="mpf"><input type="text" class="drw-mname" value="${esc(m ? m.name.replace(EDGE_SFX, '') : cur || '')}" placeholder="${esc(L2('Pavadinimas brėžiniams', 'Name for the drawings'))}" autocomplete="off" spellcheck="false"
        onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}" onchange="${nameCb}"></span>`;
    }
    return `<span class="mpf"><input type="text" class="mp-in" data-mp-cat="${edge ? '' : cat}"${edge ? ' data-mp-unit="m"' : ''} value="${esc(m ? m.name : '')}" placeholder="${esc(ph || L2('Rašykite ieškoti kainyne…', 'Type to search the price list…'))}" autocomplete="off" spellcheck="false"><input type="hidden" class="mp-val" value="${esc(sel || '')}" onchange="${onSel}"></span>`;
  }
  const linkKey = (kind, name) => (kind === 'edge' ? 'e:' : 'b:') + nkey(name);
  const linkOf = (kind, name) => { const id = (S.bldLink || {})[linkKey(kind, name)]; return id && (S.materials || []).some(x => x.id === id) ? id : ''; };

  const DRW = () => typeof DRAW_ONLY !== 'undefined' && DRAW_ONLY;   // the drawings app (/brezinys/): materials without prices
  function bldMainHTML(i, c, r) {
    const B = c.bld, types = { 'PASTATOMOS': L2('Pastatoma', 'Base'), 'PAKABINAMOS': L2('Pakabinama', 'Wall'), 'ŪKINĖ': L2('Aukšta', 'Tall') };
    /* one row per material of the model (same name + use merged): what it is · the material from the price list · €/m² · amount */
    const row = (name, kind, qty, sub) => {
      const edge = kind === 'edge', pr = edge ? edgePrice(name) : boardPrice(c, name, kind);
      /* the material in use: a link picked here, or a real catalog / price-list material of that very name (not one typed by hand) */
      const real = m => m && !m.bldNew && !m.byHand && !!(m.code || m.supplier || m.kn);
      const lk = name ? (linkOf(kind, name) || (real(pr.m) ? pr.m.id : '')) : '';
      const what = edge ? esc(name || L2('Briauna', 'Edge')) : L2(...KIND[kind]), unit = edge ? 'm' : 'm²';
      const own = edge ? pr.tape : pr.p;   // an edge: its tape here, the edging work from Kaštai on top
      const price = DRW() ? '' : (lk ? `<span class="mpr mono">€${fx(own, 2)}<small>/${unit}</small></span>`
        : `<input type="number" step="0.01" value="${fx(own, 2)}" onchange="DBBuilderSync.setPrice('${kind}',${qa(name)},this.value,${i})" title="${edge ? L2('Briaunos juosta €/m', 'Edge tape €/m') : '€/' + unit}">`)
        + (edge ? `<small class="muted mono" title="${L2('Laminavimo darbas (Kaštai)', 'Edging work (Costs)')}">+${L2('darbas', 'work')} ${fx(pr.work, 2)}</small>` : '');
      return `<div class="bmr${pr.ok ? '' : ' new'}">
        <div class="bmh"><span><b>${what}</b>${sub ? ' · ' + sub : ''}${pr.ok || DRW() ? '' : ` <span class="impflag" title="${L2('Pasirinkite medžiagą iš kainyno arba įrašykite kainą', 'Pick the material from the price list or type the price')}">${L2('be kainos', 'no price')}</span>`}</span><span class="mono">${fx(qty, edge ? 1 : 2)} ${unit}${DRW() ? '' : ` · <b>€ ${eur(qty * pr.p)}</b>`}</span></div>
        ${name && !edge ? `<div class="bmm muted">${L2('Modelyje', 'In the model')}: ${esc(name)}${root.DBStepViews && S.bld && S.bld.step ? root.DBStepViews.lookBtn(name) : ''}</div>` : ''}
        <div class="matf">${name ? pickHTML('', edge, lk, `DBBuilderSync.linkMat('${kind}',${qa(name)},this.value)`, L2('Kaina ranka · rašykite ieškoti kainyne…', 'Price by hand · type to search…'), `DBBuilderSync.nameMat('${kind}',${qa(name)},this.value)`, name) : `<span class="muted" style="flex:1;font-size:12px">${L2('be pavadinimo', 'no name')}</span>`}${price}</div></div>`;
    };
    const merged = {}; const order = [];
    (B.boards || []).forEach(b => { const k = b.kind + '|' + nkey(b.mat); if (!merged[k]) { merged[k] = { mat: b.mat, kind: b.kind, m2: 0 }; order.push(k); } merged[k].m2 += num(b.m2); });
    const rank = { facade: 0, carc: 1, drawer: 2, back: 3, top: 4 };
    order.sort((x, y) => (rank[merged[x].kind] ?? 9) - (rank[merged[y].kind] ?? 9));
    let mats = order.map(k => row(merged[k].mat, merged[k].kind, merged[k].m2)).join('');
    if (num((B.drawers || {}).n) > 0) mats += row(B.drawers.mat, 'drawer', num(B.drawers.m2), L2('dėžės', 'boxes') + ' ×' + B.drawers.n);
    if (B.top) mats += row(B.top.mat, 'top', num(B.top.m2));
    let edges = Object.keys(B.edges || {}).map(e => row(e, 'edge', num(B.edges[e]))).join('');
    if (B.top && B.top.edgeM > 0) edges += row(B.top.edge, 'edge', num(B.top.edgeM), L2('stalviršio', 'worktop'));

    /* parts: click one (here or on the picture) — its material can be changed in the bar above the list */
    const pick = !!c.bldDef, hi = typeof WS !== 'undefined' && WS.sel === c.id ? WS.part : null;
    const selP = hi ? (B.parts || []).find(p => p.key === hi) : null;
    const byName = n => (S.materials || []).find(m => m.unit !== 'm' && nkey(m.name) === nkey(n));
    const selBar = pick ? (selP ? `<div class="bldsel"><div class="bmh"><span>${L2('Pažymėta', 'Selected')}: <b>${esc(selP.n)}</b> <span class="muted mono">${selP.L}×${selP.W}×${selP.T}</span></span><button type="button" class="icon-btn" onclick="DBBuilderSync.hiPart(${i},${qa(selP.key)})" title="${L2('Atžymėti', 'Clear')}">✕</button></div>
        <div class="matf">${pickHTML('', false, selP.own ? ((byName(selP.mat) || {}).id || '') : '', `DBBuilderSync.setPartMatId(${i},${qa(selP.key)},this.value)`, L2('Kaip modelyje', 'As in the model') + ' (' + (selP.mat || '—') + ') · ' + L2('rašykite ieškoti…', 'type to search…'), `DBBuilderSync.setPartMat(${i},${qa(selP.key)},this.value)`, selP.own ? selP.mat : '')}${selP.own ? `<button type="button" class="btn sm" onclick="DBBuilderSync.setPartMat(${i},${qa(selP.key)},'')">${L2('Kaip modelyje', 'As in the model')}</button>` : ''}</div></div>`
      : `<p class="og-hint">${L2('Spustelėkite detalę sąraše ar paveiksle — galėsite pakeisti jos medžiagą.', 'Click a part in the list or on the picture to change its material.')}</p>`) : '';
    const parts = (B.parts || []).map(p => `<tr class="${p.vis ? 'bldvis' : ''}${pick && p.key ? ' bldpick' : ''}${hi && p.key === hi ? ' on' : ''}"${pick && p.key ? ` onclick="DBBuilderSync.hiPart(${i},${qa(p.key)})"` : ''}><td>${esc(p.n)}</td><td class="${p.own ? 'bldown' : 'muted'}">${esc(p.mat || '')}</td><td class="num mono">${p.L}×${p.W}×${p.T}</td><td class="mono">${esc(p.eb || '')}</td></tr>`).join('');
    const hw = Object.keys(r.hwBreak || {}).map(k => { const e = r.hwBreak[k];
      const nw = !e.incl && !hwPrice(k).ok; return `<tr class="${nw ? 'bldnew' : ''}"><td>${esc(k)}${nw ? ` <span class="impflag">${L2('be kainos', 'no price')}</span>` : ''}</td><td class="num mono">${e.n} ${esc(e.unit || '')}${e.doors ? ` · ${e.doors} ${L2('dur.', 'doors')}` : ''}</td><td class="num"${e.doors ? ` title="${L2('Kaina už duris (su jų lankstais), kaip skaičiuoklėje', 'Price per door (with its hinges), as the cost sheet')}"` : ''}>${e.incl ? `<span class="muted" title="${L2('Įskaičiuota į tvirtinimo €/m²', 'In the fasteners €/m²')}">${L2('tvirt. €/m²', 'fast. €/m²')}</span>` : `<input type="number" step="0.01" value="${fx(e.price, 2)}" onchange="DBBuilderSync.setHw(${qa(k)},this.value)" style="width:70px">`}</td><td class="num mono">€ ${eur(e.cost)}</td></tr>`; }).join('');
    const nNew = new Set(r.missing || []).size;
    const openP = OPEN.has('bldP_' + c.id) ? 'open' : '', openH = OPEN.has('bldH_' + c.id) ? 'open' : '';
    const useB = (v, l) => `<button type="button" class="${c.use === v || (!c.use && v === 'VIRTUVĖ') ? 'on' : ''}" onclick="upCab(${i},'use','${v}')">${l}</button>`;
    return `
      <section class="og"><h4>${DRW() ? L2('Medžiagos', 'Materials') : L2('Medžiagos ir kainos', 'Materials and prices')}</h4><p class="og-hint" style="margin:-4px 0 8px">${L2('Pasirinkta medžiaga galioja visoms spintelėms su tuo pačiu pavadinimu modelyje.', 'A material picked here is used by every cabinet with the same name in the model.')}</p>
        ${nNew ? `<div class="note impwarn">⚠ ${L2(`${nNew} kain${nNew === 1 ? 'a' : 'os'} dar nepasirinkt${nNew === 1 ? 'a' : 'os'} — pasirinkite medžiagą iš kainyno arba įrašykite kainą (pažymėta „be kainos“)`, `${nNew} price${nNew === 1 ? '' : 's'} not set — pick the material from the price list or type the price (marked “no price”)`)}</div>` : ''}
        <div class="bmlist">${mats}</div>
        ${edges ? `<h5 class="bmsub">${L2('Briaunos', 'Edges')} <small>€/m</small></h5><div class="bmlist">${edges}</div>` : ''}
        <div class="muted mono" style="font-size:11px;margin-top:8px">${L2('pjovimas', 'cutting')} ${fx(r.cutLen, 1)} m · ${L2('briaunos', 'edging')} ${fx(r.bandLen, 1)} m · ${L2('skaičiuojami m²', 'm² counted')} ${fx(r.carcM2 + r.facadeM2 + r.drawerM2, 2)}</div>
      </section>
      <section class="og"><h4>${L2('Detalės', 'Parts')} <small>${(B.parts || []).length}</small></h4>
        ${selBar}
        <details class="more" ${openP || selP ? 'open' : ''} ontoggle="tglOpen('bldP_${c.id}',this.open)"><summary>${L2('Detalių sąrašas', 'Parts list')}</summary>
        <div class="tblwrap"><table class="imptbl bldparts"><thead><tr><th>${L2('Detalė', 'Part')}</th><th>${L2('Medžiaga', 'Material')}</th><th class="num">L×W×T</th><th>${L2('Briaunos', 'Edges')}</th></tr></thead><tbody>${parts}</tbody></table></div></details>
      </section>
      <section class="og${DRW() ? ' drw-hide' : ''}"><details class="more" ${openH} ontoggle="tglOpen('bldH_${c.id}',this.open)"><summary>${L2('Furnitūra', 'Fittings')} (${Object.keys(r.hwBreak || {}).length}) · € ${eur(r.hwCost)}</summary>
        <div class="tblwrap"><table class="imptbl"><thead><tr><th>${L2('Furnitūra', 'Fitting')}</th><th class="num">${L2('Kiekis', 'Qty')}</th><th class="num">€/vnt</th><th class="num">€</th></tr></thead><tbody>${hw}</tbody></table></div></details></section>
      <section class="og bldfoot"><div class="bmh"><span class="muted">${L2('Projektavimas ir surinkimas kaip', 'Design and assembly as')}</span><span class="bmseg">${useB('VIRTUVĖ', t('useKitchen'))}${useB('SPINTA', t('useWardrobe'))}</span></div>
        <div class="impsrc" style="margin-top:8px">${B.step ? '🧊 ' + esc((S.bld && S.bld.file) || 'STEP') + ' · ' + L2('tikros modelio detalės', 'the model\'s real parts') : c.bldDef ? '📄 ' + esc((S.bld && S.bld.file) || L2('Failas', 'File')) : '🔗 ' + L2('Spintelių kūrėjas', 'Cabinet builder')} · SP-${B.no} · ${B.kind === 'panel' ? L2('Plokštė', 'Panel') : types[c.type] || esc(c.type || '')}${B.legH ? ' · ' + L2('kojelės ', 'legs ') + B.legH : ''}</div></section>`;
  }

  const _render = root.renderCabinets;
  root.renderCabinets = function () {
    bldSync();
    _render.apply(this, arguments);
    const list = document.getElementById('cabList'); if (!list) return;
    const cards = list.querySelectorAll(':scope > .card.cab');
    S.cabinets.forEach((c, i) => {
      if (!isBld(c)) return; const card = cards[i]; if (!card) return;
      const r = root.calcCabinet(c), main = card.querySelector('.bldmain') || card.querySelector('.cabgrid > div:first-child'); if (main) main.innerHTML = bldMainHTML(i, c, r);
      const nm = card.querySelector('.cname'); if (nm) { nm.readOnly = true; nm.title = L2('Pavadinimas — iš Spintelių kūrėjo', 'Name — from the cabinet builder'); }
      const pill = card.querySelector('.head .pill'); if (pill) pill.textContent = 'SP-' + c.bld.no;
    });
    bar();
  };

  /* ------------------------------------------------------------------ price edits (one place: the catalog / the rates) */
  function ensureMat(name, kind, price) {
    if (kind === 'edge') {
      let m = findEdge(name);
      if (!m) { m = { id: root.uid(), name: findBoard(name) || (S.materials || []).some(x => nkey(x.name) === nkey(name)) ? name + EDGE_SFX : name, code: '', supplier: '', cat: 'KITA', unit: 'm', price: price, sL: 2800, sW: 2070, disc: 0, bldNew: true, byHand: true }; S.materials.push(m); }
      return m;
    }
    let m = findBoard(name);
    if (!m) { m = { id: root.uid(), name: name, code: '', supplier: '', cat: catOf(kind), unit: 'm2', price: price, sL: kind === 'top' ? 4100 : 2800, sW: kind === 'top' ? 600 : 2070, sz: 1, disc: 0, bldNew: true, byHand: true }; if (kind === 'top') m.type = 'top'; S.materials.push(m); }
    return m;
  }
  const API = {};
  API.listMatch = listMatch;
  API.boardPrice = boardPrice; API.nkey = nkey; API.repairLoose = repairLoose;   // sheets.js: the price / material of a model part
  API.setPrice = function (kind, name, v, ci) {
    const p = num(v);
    if (!name) {   // a board without a material name: the cabinet's own default for that kind
      const c = S.cabinets[ci]; if (!c) return;
      if (kind === 'facade') c.defFacadePrice = p; else if (kind === 'back') c.backPrice = p; else if (kind === 'edge') S.rates.edgeTape = p; else c.carcPrice = p;   // an unnamed edge: the default tape (the work stays in Kaštai)
    } else {
      const m = ensureMat(name, kind, p);
      m.price = m.unit === 'sheet' ? p * (num(m.sL) * num(m.sW) / 1e6) / ((100 - num(m.disc)) / 100 || 1) : p / ((100 - num(m.disc)) / 100 || 1);
      m.price = Math.round(m.price * 100) / 100; delete m.bldNew;
    }
    if (root.renderMaterials) root.renderMaterials();
    root.renderCabinets(); root.recalc(); root.saveNow();
  };
  API.setHw = function (key, v) {
    S.rates.hw = S.rates.hw || {}; S.rates.hw[key] = num(v);
    (S.rates.hwCustom || []).forEach(h => { if (h.name === key) delete h.bldNew; });
    if (root.renderRates) root.renderRates();
    root.renderCabinets(); root.recalc(); root.saveNow();
  };

  /* ------------------------------------------------------------------ the link */
  function feedsLocal() { try { return JSON.parse(localStorage.getItem(FEED) || '{}') || {}; } catch (e) { return {}; } }
  const W = () => root.WorkshopAuth;
  const signed = () => { const w = W(); return !!(w && w.signedIn && w.signedIn()); };
  function feedCloud(pid) {
    if (!signed()) return Promise.resolve(null);
    return W().rest('workspaces?select=data&id=eq.' + encodeURIComponent('builder-offer-' + pid)).then(rows => (rows && rows[0] && rows[0].data) || null).catch(() => null);
  }
  function listCloud() {
    if (!signed()) return Promise.resolve([]);
    return W().rest('workspaces?select=id,updated_at,name:data->>name,at:data->>at,n:data->cabinets&id=like.builder-offer-*&order=updated_at.desc&limit=80')
      .then(rows => (rows || []).map(x => ({ pid: x.id.replace(/^builder-offer-/, ''), name: x.name || '', at: +x.at || Date.parse(x.updated_at) || 0, n: Array.isArray(x.n) ? x.n.length : 0, cloud: true }))).catch(() => []);
  }
  function apply(feed, quiet, before) {
    if (!feed || !Array.isArray(feed.cabinets)) return;
    const defs = {}; (feed.defs || []).forEach(d => { if (d && d.id) defs[d.id] = d; });
    const keep = {}; S.cabinets.forEach(c => { if (c.bldId) keep[c.bldId] = c; });
    /* loose boards of the model (fillers, end / side panels) are not cabinets: they go to "Papildomos plokštės" */
    const panels = feed.cabinets.filter(fc => fc && fc.kind === 'panel');
    const kept = KEEP ? S.cabinets.filter(c => c.bldId && KEEP(c.bldId)) : [];   // cabinets from the project's other STEP files stay
    const out = feed.cabinets.filter(fc => !(fc && fc.kind === 'panel')).map(fc => {
      const c = keep[fc.id] || newCabinet();
      Object.assign(c, { bldId: fc.id, bld: fc, name: fc.name, W: fc.W, H: fc.H, D: fc.D, type: fc.type || c.type, dishwasher: false, cols: 1, colW: [], sections: [], hasBack: false });
      const oldPM = c.bldDef && c.bldDef.partMat;   // part materials chosen here stay when the file is loaded again
      delete c.parts; delete c.bldDef; delete c._bldSig;
      if (defs[fc.id]) {
        c.bldDef = defs[fc.id];
        if (oldPM && Object.keys(oldPM).length && !c.bldDef.partMat) { c.bldDef.partMat = oldPM; API.refeed(c); }
        mirror(c);
      }
      if (!keep[fc.id] && fc.type === 'ŪKINĖ' && /spint|drabu/i.test(fc.name || '')) c.use = 'SPINTA';
      return c;
    });
    S.cabinets = kept.concat(out).concat(S.cabinets.filter(c => !c.bldId));
    newNames(feed.cabinets);
    panelBoards(panels);
    S.bld = { pid: feed.pid, name: feed.name, at: feed.at, sig: feed.sig, updated: feed.updated };
    if (!S.projectName) { S.projectName = feed.name; const pn = document.getElementById('projName'); if (pn) pn.value = feed.name; }
    if (before) before();
    if (root.renderMaterials) root.renderMaterials();
    if (root.renderRates) root.renderRates();
    root.renderCabinets(); root.recalc(); root.saveNow();
    if (!quiet) root.toast(L2(`Atnaujinta iš Spintelių kūrėjo: ${out.length} spint.`, `Updated from the cabinet builder: ${out.length} cabinets`) + (panels.length ? L2(` · ${panels.length} plokšt. → Papildomos plokštės`, ` · ${panels.length} panels → Extra boards`) : ''));
  }
  /* a loose board from the file as a row of the extra boards (kept by its id: what was changed there stays, the size follows the file) */
  function panelBoards(panels) {
    S.boards = S.boards || [];
    const old = {}; S.boards.forEach(b => { if (b.bldId) old[b.bldId] = b; });
    const rows = [];
    panels.forEach(fc => {   // every board of it (a STEP's loose parts: wall panel, fillers, covers, plinth…), the worktop is priced with a cabinet
      const all = (fc.parts && fc.parts.length ? fc.parts : [{ L: fc.H, W: fc.D, T: fc.W, mat: '', eb: '' }]).filter(p => p.kind !== 'top');
      all.forEach((p, k) => {
        const id = all.length === 1 ? fc.id : fc.id + '#' + (p.key || k);
        const cnt = ch => { const m = String(p.eb || '').match(new RegExp('(\\d)' + ch)); return m ? +m[1] : 0; };
        const m = p.mat ? findBoard(p.mat) : null, fac = !!p.front || p.kind === 'facade' || !!(m && String(m.cat || '').toUpperCase() === 'FASADAS');
        const wall = !m && !fac && num(p.T) >= 6 && num(p.T) <= 13;   // a thin board with no material: the HPL wall panel (sheets.js: bought whole)
        const b = old[id] || { id: root.uid(), bldId: id, qty: 1, waste: 20, markup: 5, mat: m ? m.id : '', m2price: m ? root.netM2(m) : (fac ? DEF.facade : wall ? DEF.wall : DEF.carc) };
        if (p.mat) b.smat = p.mat;   // the model's material of it (the drawings: what it was assigned in Medžiagos, else this)
        if (p.solid) b.solid = p.solid;   // the model's name of the board (SWOOD SOLIDNAME): the drawings name it as its label
        Object.assign(b, { T: num(p.T), L: num(p.L), W: num(p.W), lamL: cnt('L'), lamW: cnt('W'), note: (all.length > 1 ? (p.n || L2('Plokštė', 'Panel')) : (fc.name || p.n || L2('Plokštė', 'Panel'))) + ' · ' + num(p.T) + ' mm' });
        if (!b.mat && m) { b.mat = m.id; b.m2price = root.netM2(m); }
        rows.push(b);
      });
    });
    S.boards = S.boards.filter(b => !b.bldId || (KEEP && KEEP(b.bldId))).concat(rows);
    if (S.bld) S.bld.looseRows = 1;
    if (rows.length && root.renderBoards) root.renderBoards();
  }
  /* every loose board the views draw (a STEP cabinet's geo.loose: wall panel, fillers, covers, imitation fronts) has its own row in
     "Papildomos plokštės". An offer imported before the boards were listed one by one kept one summed row ("Atskiros detalės"):
     its boards come back as rows, the summed row goes. Once per offer (a row deleted by hand later stays deleted). */
  function repairLoose() {
    if (typeof S === 'undefined' || !S || !S.bld || S.bld.looseRows || !Array.isArray(S.cabinets)) return 0;
    S.boards = S.boards || [];
    const have = new Set(S.boards.map(b => b.bldId).filter(Boolean)), olds = new Set(); let n = 0;
    const perPart = new Set(S.boards.map(b => String(b.bldId || '')).filter(id => id.includes('-loose#')).map(id => id.replace(/#.*$/, '')));
    S.cabinets.forEach(c => {
      if (!(c.bld && c.bld.step && c.bld.geo) || !/^step-/.test(c.bldId || '')) return;
      const pre = String(c.bldId).replace(/-[^-]*$/, '') + '-loose';
      if (!perPart.has(pre)) (((c.bld.geo.def || {}).extras) || []).forEach(x => {   // its plinth (drawn under the cabinets, listed with the loose boards)
        if (x.kind !== 'plinth' || !(num(x.qty) > 0) || !(num(x.L) > 0)) return;
        const id = pre + '#plinth-' + c.bldId; if (have.has(id)) return;
        const m = x.mat ? findBoard(x.mat) : null;
        S.boards.push({ id: root.uid(), bldId: id, qty: 1, waste: 20, markup: 5, mat: m ? m.id : '', m2price: m ? root.netM2(m) : DEF.facade, T: num(x.T), L: num(x.L), W: num(x.W),
          lamL: x.e1 ? 1 : 0, lamW: 0, note: (x.name || 'COKOLIS') + ' · ' + num(x.T) + ' mm' });
        have.add(id); olds.add(pre); n++;
      });
      const L = c.bld.geo.loose; if (!Array.isArray(L) || !L.length) return;
      L.forEach(q => {
        if (/NEPJAUT/i.test(q.mat || '') || !(num(q.L) > 0 && num(q.W) > 0)) return;
        const id = pre + '#' + q.key; if (have.has(id)) return;
        const m = q.mat ? findBoard(q.mat) : null, fac = !!(m && String(m.cat || '').toUpperCase() === 'FASADAS') || /IMITAC|FASAD/i.test(q.name || '');
        const wall = !m && !fac && num(q.T) >= 6 && num(q.T) <= 13, e = q.eb || {};
        S.boards.push({ id: root.uid(), bldId: id, qty: 1, waste: 20, markup: 5, mat: m ? m.id : '', m2price: m ? root.netM2(m) : (fac ? DEF.facade : wall ? DEF.wall : DEF.carc),
          T: num(q.T), L: num(q.L), W: num(q.W), lamL: (e.y0 ? 1 : 0) + (e.y1 ? 1 : 0), lamW: (e.x0 ? 1 : 0) + (e.x1 ? 1 : 0), note: (q.name || L2('Plokštė', 'Panel')) + ' · ' + num(q.T) + ' mm', solid: q.solid || undefined });
        have.add(id); olds.add(pre); n++;
      });
    });
    if (n) S.boards = S.boards.filter(b => !(b.bldId && olds.has(b.bldId)));   // the old summed row of that model
    S.bld.looseRows = 1;
    return n;
  }
  /* names the catalog / the rates do not know yet: added once, at the default price for their kind, marked "nauja" */
  function newNames(list) {
    /* the cheapest board of that use already priced in the project (backs / worktops: their usual default) */
    const cheap = kind => { if (kind === 'back' || kind === 'top') return null; const cat = catOf(kind);
      const l = (S.materials || []).filter(m => m.unit !== 'm' && !m.bldNew && String(m.cat || '').trim().toUpperCase() === cat).map(m => root.netM2(m)).filter(v => v > 0);
      return l.length ? Math.min.apply(null, l) : null; };
    /* a name used on any front is a front material (its default is the fronts' price — an imitation side or a plinth seen
       first must not make it a carcass board); the price list is tried first, by the decor's code and the thickness */
    const uses = new Map();
    list.forEach(fc => (fc.boards || []).forEach(b => { if (!b.mat) return; const k = nkey(b.mat), u = uses.get(k) || { name: b.mat, kind: b.kind, t: 0, m2: 0 };
      if (b.kind === 'facade') u.kind = 'facade'; if (num(b.m2) > u.m2 && num(b.t) > 0) { u.t = num(b.t); u.m2 = num(b.m2); } uses.set(k, u); }));
    [...uses.values()].sort((a, b) => (b.kind === 'facade') - (a.kind === 'facade')).forEach(u => {
      if (findBoard(u.name)) return;
      const it = listMatch(u.name, u.kind, u.t), m = it && root.offerMatFromList ? root.offerMatFromList(it.name) : null;
      if (m) { S.bldLink = S.bldLink || {}; S.bldLink[linkKey('carc', u.name)] = m.id; S.bldAuto = S.bldAuto || {}; S.bldAuto[nkey(u.name)] = m.name; if (u.kind === 'facade' && !m.cat) m.cat = 'FASADAS'; return; }
      ensureMat(u.name, u.kind, cheap(u.kind) || DEF[u.kind] || 8);
    });
    (S.materials || []).forEach(m => {   // made by an earlier import as a carcass board, still at that default: a front material now
      const u = uses.get(nkey(m.name)); if (!m.bldNew || !u || u.kind !== 'facade' || String(m.cat || '').toUpperCase() === 'FASADAS') return;
      m.cat = 'FASADAS'; if (num(m.price) === DEF.carc && !num(m.disc)) m.price = cheap('facade') || DEF.facade; });
    list.forEach(fc => {
      if (fc.top && fc.top.mat && !findBoard(fc.top.mat)) ensureMat(fc.top.mat, 'top', DEF.top);
      Object.keys(fc.edges || {}).concat(fc.top && fc.top.edge ? [fc.top.edge] : []).forEach(e => { if (e && !findEdge(e)) { const m = ensureMat(e, 'edge', tapeDef()); m.tape = 1; } });
      (fc.hw || []).forEach(h => {
        const hp = hwPrice(h.item); if (hp.ok || hp.incl) return;
        S.rates.hwCustom = S.rates.hwCustom || []; S.rates.hw = S.rates.hw || {};
        if (!S.rates.hwCustom.some(x => x.name === hp.key)) S.rates.hwCustom.push({ name: hp.key, cat: hwCat(hp.key), bldNew: true });
        if (S.rates.hw[hp.key] === undefined) S.rates.hw[hp.key] = 0;
      });
    });
  }
  let busy = false, KEEP = null;   // KEEP(bldId): a cabinet / board of the offer that an import leaves as it is (another STEP file's)
  API.sync = function (force) {
    if (!S.bld || !S.bld.pid || busy || isFile()) return Promise.resolve();
    const pid = S.bld.pid, loc = feedsLocal()[pid] || null;
    busy = true;
    return feedCloud(pid).then(cl => {
      busy = false;
      const f = [loc, cl].filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      if (!f || !S.bld || S.bld.pid !== pid) return;
      if (!force && f.sig === S.bld.sig) return;
      apply(f, false);
    }, () => { busy = false; });
  };
  API.link = function (pid) {
    const loc = feedsLocal()[pid] || null;
    return feedCloud(pid).then(cl => {
      const f = [loc, cl].filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      if (!f) { root.toast(L2('Šio projekto duomenų nerasta — atidarykite jį Spintelių kūrėjuje.', 'No data for this project — open it in the cabinet builder.')); return; }
      const manual = S.cabinets.filter(c => !c.bldId).length;
      if (manual && !confirm(L2(`Pasiūlyme yra ${manual} spintelės ne iš Spintelių kūrėjo — jos liks. Tęsti?`, `The offer has ${manual} cabinets not from the builder — they stay. Continue?`))) return;
      API.close(); apply(f, false);
    });
  };
  API.unlink = function () {
    if (!S.bld) return;
    if (!confirm(isFile() ? L2('Atsieti nuo failo? Spintelės liks tokios, kokios yra dabar.', 'Unlink from the file? The cabinets stay as they are now.')
      : L2('Atsieti nuo Spintelių kūrėjo? Spintelės liks tokios, kokios yra dabar, bet nebeatsinaujins.', 'Unlink from the cabinet builder? The cabinets stay as they are now, but no longer update.'))) return;
    S.bld = null; root.renderCabinets(); root.saveNow();
  };

  /* ------------------------------------------------------------------ a project file (.json: the SolidWorks macro, the builder's export) */
  /* the file's room → S.layout: its walls and places (builder ids → this offer's cabinets); cabinets of this offer that
     are not from a file keep their places, on the offer's own walls */
  function takeLayout(fl, idMap) {
    if (!fl || typeof fl !== 'object' || !Array.isArray(fl.walls)) return;
    const items = {}, mine = {}, cur = S.layout;
    Object.keys(fl.items || {}).forEach(k => { const it = fl.items[k]; if (idMap[k] && it && typeof it === 'object') items[idMap[k]] = Object.assign({}, it); });
    if (cur && cur.items) Object.keys(cur.items).forEach(id => { if (S.cabinets.some(c => c.id === id && !c.bldId)) mine[id] = cur.items[id]; });
    S.layout = Object.keys(mine).length && cur ? Object.assign({}, cur, { items: Object.assign(mine, items) })
      : Object.assign(JSON.parse(JSON.stringify(fl)), { items });
    roomy(S.layout);
  }
  /* the walls a little longer than what stands at them: the free ends (the first wall's start, the last wall's end) get
     WALL_M mm past the furniture, the cabinets on the first wall move along with its start; the room as high as the tallest
     cabinet (and its fronts) and more. Corners between walls stay as they are. */
  const WALL_M = 300;
  function roomy(L) {
    if (!L || !Array.isArray(L.walls) || !L.walls.length) return;
    const byId = {}; S.cabinets.forEach(c => byId[c.id] = c);
    const wOf = c => num(c.bld && c.bld.W) || num(c.dishwasher ? c.dishWidth : c.W);
    const on = w => Object.keys(L.items || {}).filter(id => byId[id] && L.items[id] && +L.items[id].wall === w);
    const last = L.walls.length - 1;
    const ids0 = on(0), pad = { s: 0, e: 0 };
    if (ids0.length) {
      const min0 = Math.min.apply(null, ids0.map(id => num(L.items[id].x)));
      const shift = WALL_M - Math.min(0, min0) - Math.max(0, Math.min(min0, WALL_M));
      if (shift > 0) {
        pad.s = shift;
        Object.keys(L.items || {}).forEach(id => { const it = L.items[id]; if (it && +it.wall === 0) it.x = num(it.x) + shift; });
        (L.openings || []).forEach(o => { if (+o.wall === 0 && o.x != null) o.x = num(o.x) + shift; });
        (L.points || []).forEach(o => { if (+o.wall === 0 && o.x != null) o.x = num(o.x) + shift; });
        (L.stepObjs || []).forEach(o => { if (+o.wall === 0) { o.a0 = num(o.a0) + shift; o.a1 = num(o.a1) + shift; } });
        L.walls[0].len = num(L.walls[0].len) + shift;
      }
    }
    const idsL = on(last);
    if (idsL.length) { const end = Math.max.apply(null, idsL.map(id => num(L.items[id].x) + wOf(byId[id]))), l0 = num(L.walls[last].len); L.walls[last].len = Math.max(l0, Math.ceil(end + WALL_M)); pad.e = L.walls[last].len - l0; }
    L.pad = { s: pad.s, e: pad.e, len0: num(L.walls[0].len), lenL: num(L.walls[last].len), last };   // what was added for editing — the drawings show the room as in the file
    let top = 0; Object.keys(L.items || {}).forEach(id => { const c = byId[id], it = L.items[id]; if (!c) return;
      const up = c.bldDef && c.bldDef.cnc && c.bldDef.cnc.fg && num(c.bldDef.cnc.fg.top) < 0 ? -num(c.bldDef.cnc.fg.top) : 0;
      top = Math.max(top, (it.z != null ? num(it.z) : num(c.bldDef && c.bldDef.legH) || 0) + num(c.H) + up); });
    const h0 = num(L.roomH);
    if (top > 0 && !(num(L.roomH) >= top + 100)) L.roomH = Math.ceil((top + 150) / 10) * 10;
    if (L.pad && num(L.roomH) !== h0) { L.pad.h0 = h0; L.pad.h = num(L.roomH); }
  }
  API.importJSON = function (obj, fname) {
    const F = FD();
    if (!F) { root.toast(L2('Failo skaitymo modulis neįkeltas (builder-feed.js)', 'The file reader is not loaded (builder-feed.js)')); return false; }
    if (!obj || obj.app !== 'db-kurejas' || !Array.isArray(obj.cabinets)) { root.toast(L2('Tai ne Spintelių kūrėjo projekto failas', 'Not a cabinet builder project file')); return false; }
    if (!obj.cabinets.length) { root.toast(L2('Faile nėra spintelių', 'No cabinets in the file')); return false; }
    let feed; try { feed = F.feed(obj); } catch (e) { console.error(e); root.toast(L2('Failo suskaičiuoti nepavyko', 'The file could not be counted')); return false; }
    if (!feed.cabinets.length) { root.toast(L2('Nė vienos spintelės suskaičiuoti nepavyko', 'No cabinet could be counted')); console.warn(feed.errors); return false; }
    const same = !!(S.bld && S.bld.pid && S.bld.pid === feed.pid), had = S.cabinets.filter(c => c.bldId).length, manual = S.cabinets.length - had;
    const from = S.bld ? (isFile() ? L2(`failo „${S.bld.file}“`, `the file “${S.bld.file}”`) : L2('Spintelių kūrėjo', 'the cabinet builder')) : L2('kito projekto', 'another project');
    if (had && !same && !confirm(L2(`Pasiūlyme jau yra ${had} spint. iš ${from} — jas pakeis šio failo spintelės${manual ? `, kitos ${manual} liks` : ''}. Tęsti?`,
                                   `The offer already has ${had} cabinets from ${from} — this file’s cabinets replace them${manual ? `, the other ${manual} stay` : ''}. Continue?`))) return false;
    if (!had && manual && !confirm(L2(`Pasiūlyme yra ${manual} spintelės ne iš failo — jos liks. Tęsti?`, `The offer has ${manual} cabinets not from the file — they stay. Continue?`))) return false;
    feed.sig = 'file:' + (obj.updated || '') + ':' + feed.cabinets.length;
    const fresh = !had || !same;
    apply(feed, true, () => {
      S.bld.src = 'file'; S.bld.file = String(fname || (obj.name || 'projektas') + '.json');
      S.bld.notes = (Array.isArray(obj.notes) ? obj.notes : []).map(String).slice(0, 80)
        .map(n => n.replace(/\s*—\s*Builder juos nukerpa iki korpuso\s*$/i, ' — pasiūlyme skaičiuojami visi'));   // taller fronts: the offer counts and draws them whole
      S.bld.errors = feed.errors.slice(0, 40);
      const defs = {}; (feed.defs || []).forEach(d => { if (d && d.id) defs[d.id] = d; });
      S.bld.panels = feed.cabinets.filter(fc => fc && fc.kind === 'panel' && defs[fc.id]).map(fc => ({ id: fc.id, no: fc.no, def: JSON.parse(JSON.stringify(defs[fc.id])),
        item: obj.layout && obj.layout.items && obj.layout.items[fc.id] ? JSON.parse(JSON.stringify(obj.layout.items[fc.id])) : null }));
      if (obj.look && typeof obj.look === 'object') { S.looks = S.looks || {};   // the model's colours / photos per material, unless set here already
        Object.keys(obj.look).forEach(n => { const l = obj.look[n]; if (!l || S.looks[n]) return; const o = {};
          if (/^#[0-9a-f]{6}$/i.test(l.color || '')) o.color = l.color; if (typeof l.tex === 'string' && /^data:image\//.test(l.tex)) o.tex = l.tex; if (+l.mm > 0) o.mm = +l.mm; if (l.rot) o.rot = true;
          if (o.color || o.tex) S.looks[n] = o; }); }
      if (same || !S.projectName) { S.projectName = obj.name || S.projectName; const pn = document.getElementById('projName'); if (pn) pn.value = S.projectName || ''; }
      const idMap = {}; S.cabinets.forEach(c => { if (c.bldId) idMap[c.bldId] = c.id; });
      takeLayout(obj.layout, idMap);
      if (S.layout && S.layout.items) Object.keys(S.layout.items).forEach(id => { if (!S.cabinets.some(c => c.id === id)) delete S.layout.items[id]; });
      if (fresh && typeof WS !== 'undefined') { const c0 = S.cabinets.find(c => c.bldId); if (c0) { WS.sel = c0.id; WS.sec = null; WS.pick = false; } }
      if (typeof WS !== 'undefined') { WS.view = 'front'; WS.part = null; }   // straight into the editable front view
    });
    if (typeof root.renderTabs === 'function') root.renderTabs();
    if (typeof activeTab !== 'undefined' && activeTab === 'room' && typeof root.roomMount === 'function') root.roomMount(true);
    const nb = feed.errors.length;
    root.toast(L2(`Įkelta iš failo: ${feed.cabinets.filter(x => x && x.kind !== 'panel').length} spint.`, `Loaded from the file: ${feed.cabinets.filter(x => x && x.kind !== 'panel').length} cabinets`) + (feed.cabinets.some(x => x && x.kind === 'panel') ? L2(` · ${feed.cabinets.filter(x => x && x.kind === 'panel').length} plokšt. → Papildomos plokštės`, ` · ${feed.cabinets.filter(x => x && x.kind === 'panel').length} panels → Extra boards`) : '') + (nb ? L2(` · ${nb} nepavyko`, ` · ${nb} failed`) : ''));
    return true;
  };
  /* exact quantities read from a STEP (step-module.js: every real panel in the material picked for it) — no builder engine,
     the cabinets are their part lists; a newer STEP of the same project replaces them (same cabinets by their place in the model) */
  API.importFeed = function (feed, fname, notes, o) {
    o = o || {};
    if (!feed || !Array.isArray(feed.cabinets) || !feed.cabinets.length) { root.toast(L2('STEP faile spintelių nerasta', 'No cabinets in the STEP')); return false; }
    const pre = o.key ? 'step-' + o.key + '-' : '', mine = id => !!pre && String(id || '').startsWith(pre);
    const same = !!(S.bld && S.bld.pid && S.bld.pid === feed.pid), had = S.cabinets.filter(c => c.bldId && !(o.add && !mine(c.bldId))).length, manual = S.cabinets.filter(c => !c.bldId).length;
    if (had && !same && !o.add && !confirm(L2(`Pasiūlyme jau yra ${had} spint. iš kito failo — jas pakeis šio STEP spintelės${manual ? `, kitos ${manual} liks` : ''}. Tęsti?`,
                                   `The offer already has ${had} cabinets from another file — this STEP's cabinets replace them${manual ? `, the other ${manual} stay` : ''}. Continue?`))) return false;
    feed.sig = 'step:' + feed.at;
    const oldBld = S.bld ? JSON.parse(JSON.stringify(S.bld)) : null;
    /* another STEP of the project (o.add): the cabinets and loose boards from the other files stay, this file's are replaced */
    KEEP = o.add && pre ? (id => /^step-/.test(String(id || '')) && !mine(id)) : null;
    if (o.add) feed.stepAdd = true;
    const files = (o.add && oldBld && oldBld.step ? (oldBld.files || [{ key: '', file: oldBld.file || '' }]) : []).filter(f => f.key !== o.key && f.file !== fname);
    files.push({ key: o.key || '', file: String(fname || feed.name || 'modelis.step') });
    try { apply(feed, true, () => {
      S.bld.src = 'file'; S.bld.step = true; S.bld.files = files; S.bld.file = files.map(f => f.file).join(' + ');
      S.bld.notes = (o.add && oldBld && oldBld.notes ? oldBld.notes : []).concat((notes || []).map(String)).slice(0, 80); S.bld.errors = [];
      if (o.add && oldBld && oldBld.stepWorktops) S.bld.stepWorktops = oldBld.stepWorktops;
      if (same || !S.projectName) { S.projectName = feed.name || S.projectName; const pn = document.getElementById('projName'); if (pn) pn.value = S.projectName || ''; }
      if (S.layout && S.layout.items) Object.keys(S.layout.items).forEach(id => { if (!S.cabinets.some(c => c.id === id)) delete S.layout.items[id]; });
      if (typeof WS !== 'undefined') { const c0 = S.cabinets.find(c => c.bldId && (!pre || mine(c.bldId))) || S.cabinets.find(c => c.bldId); if (c0) { WS.sel = c0.id; WS.sec = null; WS.pick = false; WS.part = null; } }
    }); } finally { KEEP = null; }
    if (typeof root.renderTabs === 'function') root.renderTabs();
    const nC = feed.cabinets.filter(fc => fc && fc.kind !== 'panel').length, nAll = S.cabinets.filter(c => c.bldId).length;
    root.toast(o.add ? L2(`Pridėta iš ${fname || 'STEP'}: ${nC} spint. — pasiūlyme iš STEP failų ${nAll} spint.`, `Added from ${fname || 'the STEP'}: ${nC} cabinets — ${nAll} from STEP files in the offer`)
      : L2(`Iš STEP: ${nC} spint., kainos pagal tikras detales`, `From the STEP: ${nC} cabinets, priced from the real parts`));
    return true;
  };
  API.file = function (f) {
    if (f && /\.(step|stp|txt)$/i.test(f.name) && root.DBStepImport) { root.DBStepImport.open([f]); return Promise.resolve(true); }
    if (!f) return Promise.resolve(false);
    return f.text().then(txt => { let o; try { o = JSON.parse(txt); } catch (e) { root.toast(L2('Failo nepavyko perskaityti — tai ne .json', 'The file could not be read — not .json')); return false; } return API.importJSON(o, f.name); });
  };
  API.pick = function () {
    let inp = document.getElementById('bldFile');
    if (!inp) {
      inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json,.step,.stp,.txt'; inp.multiple = true; inp.id = 'bldFile'; inp.hidden = true;
      inp.onchange = () => { const fs = [...(inp.files || [])]; inp.value = ''; if (!fs.length) return; API.close();
        if (fs.some(f => /\.(step|stp)$/i.test(f.name)) && root.DBStepImport) { root.DBStepImport.open(fs); return; }
        API.file(fs[0]); };
      document.body.appendChild(inp);
    }
    inp.click();
  };
  /* ---- a file cabinet edited here: the offer's editor works on c.W / H / D / type / cols / colW / sections (copies of its
     builder definition, the sections whole, so what the editor does not know is kept); a change goes back into c.bldDef and
     the engine counts the cabinet again */
  const editable = c => hasDef(c) && !c.bldDef.kind && !c.bldDef.dishwasher;
  const sigOf = c => JSON.stringify([c.W, c.H, c.D, c.type, c.cols, c.colW, c.sections]);
  const OFFER_ONLY = ['facadeMat', 'facadePrice'];
  function mirror(c) {
    if (!editable(c)) return; const d = c.bldDef;
    c.W = num(d.W); c.H = num(d.H); c.D = num(d.D); c.type = d.type || c.type; c.cols = Math.max(1, num(d.cols) || 1); c.colW = (d.colW || []).slice();
    c.sections = JSON.parse(JSON.stringify(d.sections || [])).map(x => { if (!x.id) x.id = root.uid(); return x; });
    c._bldSig = sigOf(c);
  }
  function bldSync() {
    (S.cabinets || []).forEach(c => {
      if (!editable(c)) return;
      if (!c._bldSig) { mirror(c); return; }
      if (sigOf(c) === c._bldSig) return;
      const d = c.bldDef, oW = num(d.W);
      d.W = num(c.W); d.H = num(c.H); d.D = num(c.D); d.type = c.type || d.type; d.cols = Math.max(1, num(c.cols) || 1);
      d.colW = (c.colW || []).slice(); if (d.cols > 1 && d.colW.length && oW > 0 && d.W !== oW && JSON.stringify(c.colW) === JSON.stringify(d.colW)) d.colW = d.colW.map(w => Math.round(num(w) * d.W / oW));
      d.sections = (c.sections || []).map(x => { const o = JSON.parse(JSON.stringify(x)); OFFER_ONLY.forEach(k => delete o[k]); return o; });
      API.refeed(c);
    });
  }
  API.sync2 = bldSync;
  const _soft = root.softCab;
  if (typeof _soft === 'function') root.softCab = function () { bldSync(); return _soft.apply(this, arguments); };
  /* a part picked in the parts table: marked on the picture */
  API.hiPart = function (ci, key) { const c = S.cabinets[ci]; if (!c || typeof WS === 'undefined') return; WS.sel = c.id; WS.part = WS.part === key ? null : key; root.renderCabinets(); };
  API.linkMat = function (kind, name, val) {
    S.bldLink = S.bldLink || {}; const k = linkKey(kind, name);
    if (val === '__cheap__') { const m = root.cheapestNet ? root.cheapestNet(catOf(kind)) : null; val = m ? m.id : ''; }
    if (val) S.bldLink[k] = val; else delete S.bldLink[k];
    root.renderCabinets(); root.recalc(); root.saveNow();
  };
  /* the drawings app: a model material named by hand (panels.txt / SWOOD templates: "AKMUO20" → what it really is) — a material of
     that name (no price) linked to it, so every list and drawing shows the new name; empty = as in the model */
  API.nameMat = function (kind, name, v) {
    v = String(v || '').trim(); S.bldLink = S.bldLink || {}; const k = linkKey(kind, name);
    if (!v || nkey(v) === nkey(name)) delete S.bldLink[k];
    else { const m = ensureMat(v, kind === 'edge' ? 'edge' : kind, 0); if (kind === 'edge' && m.name !== v) m.name = v; S.bldLink[k] = m.id; }
    root.renderCabinets(); root.recalc(); root.saveNow();
    root.toast(v && nkey(v) !== nkey(name) ? L2(`„${name}“ brėžiniuose: „${v}“`, `“${name}” on the drawings: “${v}”`) : L2(`„${name}“ — kaip modelyje`, `“${name}” — as in the model`));
  };
  API.setPartMatId = function (ci, key, id) {
    if (id === '__cheap__') { const m = root.cheapestNet ? root.cheapestNet('KARKASAS') : null; id = m ? m.id : ''; }
    const m = id ? (S.materials || []).find(x => x.id === id) : null; API.setPartMat(ci, key, m ? m.name : '');
  };
  API.setPartMat = function (ci, key, name) {
    const c = S.cabinets[ci]; if (!c || !c.bldDef) return;
    const pm = Object.assign({}, c.bldDef.partMat || {}); if (name) pm[key] = name; else delete pm[key];
    c.bldDef.partMat = pm; if (typeof WS !== 'undefined') { WS.sel = c.id; WS.part = key; }
    API.refeed(c); root.renderCabinets(); root.recalc(); root.saveNow();
    root.toast(name ? L2('Detalei priskirta medžiaga: ', 'Part material: ') + name : L2('Detalės medžiaga — kaip modelyje', 'Part material — as in the model'));
  };
  /* one file cabinet counted again from its builder definition (a size changed in Baldai) */
  API.refeed = function (c) {
    const F = FD(); if (!F || !c || !c.bldDef) return false;
    const no = num(c.bld && c.bld.no) || (S.cabinets.indexOf(c) + 1) || 1;
    let fc, d;
    try { d = F.norm(c.bldDef); fc = F.cab(d, no - 1, S.projectName || ''); } catch (e) { console.warn('refeed', e); return false; }
    fc.no = no; c.bldDef = d; c.bld = fc; c.W = fc.W; c.H = fc.H; c.D = fc.D; newNames([fc]); mirror(c);
    return true;
  };
  const isJsonDrag = e => [...(e.dataTransfer && e.dataTransfer.items || [])].some(i => i.kind === 'file' && (i.type === 'application/json' || i.type === '' || /step|stp|octet/i.test(i.type)));
  const onTab = () => ['p-cabinets', 'p-room'].some(id => { const p = document.getElementById(id); return p && p.classList.contains('on'); });
  document.addEventListener('dragover', e => { if (onTab() && isJsonDrag(e)) e.preventDefault(); });
  document.addEventListener('drop', e => {
    const fs = [...(e.dataTransfer && e.dataTransfer.files || [])], f = fs[0];
    if (f && fs.some(x => /\.(step|stp)$/i.test(x.name)) && onTab() && root.DBStepImport) { e.preventDefault(); API.close(); root.DBStepImport.open(fs); return; }
    if (!f || !/\.json$/i.test(f.name) || !onTab()) return;
    const imp = document.getElementById('dbImpModal'); if (imp && imp.classList.contains('on')) return;
    e.preventDefault(); API.close(); API.file(f);
  });

  /* ------------------------------------------------------------------ UI: the bar over the cabinets, the project picker */
  function ago(at) { if (!at) return ''; const d = new Date(+at); return d.toLocaleString(LANG === 'lt' ? 'lt-LT' : 'en-GB', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  function bar() {
    const list = document.getElementById('cabList'); if (!list) return;
    let el = document.getElementById('bldBar');
    if (!el) { el = document.createElement('div'); el.id = 'bldBar'; list.parentNode.insertBefore(el, list); }
    if (!S.bld) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    el.className = 'bldbar';
    if (isFile()) {
      const notes = S.bld.notes || [], errs = S.bld.errors || [];
      el.innerHTML = `<span class="bldsrc">📄 <b>${esc(S.bld.file || '')}</b> <span class="muted">· ${esc(S.bld.name || '')} · ${L2('įkelta', 'loaded')} ${ago(S.bld.at)}</span></span>
        <span class="hspace"></span>
        ${S.bld.step ? `<button class="btn sm" onclick="DBStepImport.open()" title="${L2('Grįžti į medžiagų langą — parinktos medžiagos, briaunos, kainos', 'Back to the materials window — the materials, edges and prices picked')}">🧊 ${L2('Medžiagos (STEP)', 'Materials (STEP)')}</button>` : ''}
        ${S.bld.step ? `<button class="btn sm" onclick="DBStepViews.drawings()" title="${L2('Brėžiniai kaip Spintelių kūrėjo — iš tikrų STEP detalių, PDF atsisiunčiamas', 'Drawings as the builder makes them — from the real STEP parts, the PDF downloads')}">📐 ${L2('Brėžiniai (PDF)', 'Drawings (PDF)')}</button>` : ''}
        <button class="btn sm" onclick="DBBuilderSync.pick()" title="${L2('Tas pats projektas — spintelės ir jų vietos atsinaujins', 'The same project — the cabinets and their places update')}">⟳ ${L2('Įkelti naujesnį', 'Load newer')}</button>
        <button class="btn sm ghost" onclick="DBBuilderSync.unlink()">${L2('Atsieti', 'Unlink')}</button>
        ${notes.length || errs.length ? `<details class="bldnotes"${OPEN.has('bldNotes') ? ' open' : ''} ontoggle="tglOpen('bldNotes',this.open)"><summary>⚠ ${errs.length ? L2(`${errs.length} nesuskaičiuota`, `${errs.length} not counted`) + (notes.length ? ' · ' : '') : ''}${notes.length ? L2(`${notes.length} pastabos iš modelio`, `${notes.length} notes from the model`) : ''}</summary>
          <ul>${errs.map(x => `<li class="err">${esc(x)}</li>`).join('')}${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          ${notes.some(x => /nebraižo|neturi|nerodo|nukerpa/i.test(x)) ? `<p class="bldhint">${L2('Ko failas neperdavė — pridėkite patys: spustelėkite sekciją paveiksle ir pasirinkite Stalčiai / Durys / Lentynos („+“ prideda naują), daiktus be spintelės (pvz. pakabos strypą) — Pasiūlyme, „Priedai ir paslaugos“.', 'What the file did not bring, add yourself: click a section on the picture and choose Drawers / Doors / Shelves (“+” adds one); things outside a cabinet (e.g. a hanging rail) — in Quote, “Extras & services”.')}</p>` : ''}</details>` : ''}`;
      return;
    }
    el.innerHTML = `<span>🔗 ${L2('Susieta su Spintelių kūrėjo projektu', 'Linked to the cabinet builder project')} <b>${esc(S.bld.name || '')}</b> · ${L2('atnaujinta', 'updated')} ${ago(S.bld.at)}</span>
      <span class="hspace"></span>
      <a class="btn sm" href="/builder/" target="_blank" rel="noopener">↗ ${L2('Atidaryti kūrėją', 'Open the builder')}</a>
      <button class="btn sm" onclick="DBBuilderSync.sync(true)">⟳ ${L2('Atnaujinti', 'Update')}</button>
      <button class="btn sm ghost" onclick="DBBuilderSync.unlink()">${L2('Atsieti', 'Unlink')}</button>`;
  }
  function ensureModal() {
    let m = document.getElementById('bldModal'); if (m) return m;
    m = document.createElement('div'); m.id = 'bldModal'; m.className = 'modal';
    m.onclick = e => { if (e.target === m) API.close(); };
    document.body.appendChild(m); return m;
  }
  API.open = function () {
    const m = ensureModal(); m.classList.add('on');
    const loc = feedsLocal(), rows = Object.keys(loc).map(pid => ({ pid, name: loc[pid].name, at: loc[pid].at, n: (loc[pid].cabinets || []).length }));
    const draw = (cl, loading) => {
      const all = {}; rows.concat(cl).forEach(x => { if (!all[x.pid] || (x.at || 0) > (all[x.pid].at || 0)) all[x.pid] = x; });
      const list = Object.values(all).sort((a, b) => (b.at || 0) - (a.at || 0));
      m.innerHTML = `<div class="box" style="max-width:640px"><div class="mh"><h2 style="margin:0;font-size:17px">${L2('Spintelių kūrėjo projektas', 'Cabinet builder project')}</h2><div style="flex:1"></div><button class="icon-btn" onclick="DBBuilderSync.close()">✕</button></div>
        <div class="mb"><p class="muted" style="margin:0 0 10px">${L2('Pasirinkite projektą — jo spintelės, medžiagos, briaunos ir furnitūra ateis čia ir atsinaujins, kai projektas keisis kūrėjuje.', 'Pick a project — its cabinets, materials, edges and fittings come here and update when the project changes in the builder.')}</p>
        ${list.length ? `<div class="bldlist">${list.map(x => `<button class="bldrow${S.bld && S.bld.pid === x.pid ? ' on' : ''}" onclick="DBBuilderSync.link('${esc(x.pid)}')"><b>${esc(x.name || x.pid)}</b><span class="muted">${x.n} ${L2('spint.', 'cab.')} · ${ago(x.at)}</span></button>`).join('')}</div>`
          : `<div class="emptyq">${loading ? L2('Ieškoma…', 'Looking…') : L2('Projektų nerasta. Atidarykite projektą Spintelių kūrėjuje (tame pačiame kompiuteryje arba prisijungę) — jis atsiras čia.', 'No projects found. Open a project in the cabinet builder (on this computer, or signed in) — it appears here.')}</div>`}
        ${loading ? `<p class="muted" style="font-size:12px">${L2('Ieškoma debesyje…', 'Looking in the cloud…')}</p>` : ''}
        <div class="bldfile"><div><b>${L2('Arba projekto failas (.json)', 'Or a project file (.json)')}</b><span class="muted">${L2('Iš SolidWorks makro arba eksportuotas iš kūrėjo — spintelės suskaičiuojamos taip pat, su jų vietomis Balduose. Failą galima ir nutempti ant puslapio.', 'From the SolidWorks macro or exported from the builder — the cabinets are counted the same way, with their places in Baldai. The file can also be dropped on the page.')}</span></div>
          <button class="btn sm" onclick="DBBuilderSync.pick()">📄 ${L2('Pasirinkti failą', 'Choose a file')}</button></div></div></div>`;
    };
    draw([], signed());
    listCloud().then(cl => { if (m.classList.contains('on')) draw(cl, false); });
  };
  API.close = function () { const m = document.getElementById('bldModal'); if (m) m.classList.remove('on'); };

  const JSON_LBL = () => '📄 ' + L2('Projekto failas (.json)', 'Project file (.json)');
  function addButtons() {
    const head = document.querySelector('#p-cabinets .card > .head');
    if (head && !document.getElementById('bldBtn')) {
      const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'bldBtn'; b.onclick = API.open;
      b.innerHTML = '🔗 ' + L2('Iš Spintelių kūrėjo', 'From the cabinet builder');
      const anchor = head.querySelector('.hspace'); head.insertBefore(b, anchor ? anchor.nextSibling : head.firstChild);
    }
    if (head && !document.getElementById('bldBtn4')) {
      const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'bldBtn4'; b.onclick = API.pick; b.innerHTML = JSON_LBL();
      b.title = L2('Spintelių kūrėjo projekto failas — pvz. iš SolidWorks makro. Galima ir nutempti ant puslapio.', 'A cabinet builder project file — e.g. from the SolidWorks macro. It can also be dropped on the page.');
      const anchor = head.querySelector('.hspace'); head.insertBefore(b, anchor ? anchor.nextSibling : head.firstChild);
    }
    const eqb = document.querySelector('#cabEmpty .eqb');
    if (eqb && !document.getElementById('bldBtn2')) { const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'bldBtn2'; b.onclick = API.open; b.innerHTML = '🔗 ' + L2('Iš Spintelių kūrėjo', 'From the cabinet builder'); eqb.insertBefore(b, eqb.firstChild); }
    if (eqb && !document.getElementById('bldBtn3')) { const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'bldBtn3'; b.onclick = API.pick; b.innerHTML = JSON_LBL(); eqb.insertBefore(b, eqb.firstChild); }
  }
  const css = document.createElement('style');
  css.textContent = `.bldbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 12px;margin:0 0 12px;border:1px solid var(--line2);border-radius:10px;background:var(--bench);font-size:13px}
    .bldbar .hspace{flex:1}.bldlist{display:flex;flex-direction:column;gap:6px;max-height:60vh;overflow:auto}
    .bldrow{display:flex;justify-content:space-between;gap:10px;text-align:left;padding:10px 12px;border:1px solid var(--line2);border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
    .bldrow:hover,.bldrow.on{border-color:var(--accent,#2f54eb)}tr.bldnew td:first-child{font-weight:600}.imptbl .impflag{font-size:10.5px;font-weight:600;color:#b42318;background:#fef3f2;border:1px solid #fecdca;border-radius:8px;padding:1px 6px;margin-left:4px}tr.bldvis td{color:var(--accent,#2f54eb)}
    .bldmats td small.bldwhere{display:block;font-size:11px;color:var(--ink2);font-weight:400;margin-top:1px}.bldmats td{vertical-align:middle}
    tr.bldpick{cursor:pointer}tr.bldpick:hover td{background:var(--sunk)}tr.bldpick.on td{background:#eef2ff}tr.bldpick.on td:first-child{box-shadow:inset 3px 0 0 var(--accent,#2f54eb);font-weight:600}
    select.bldpm{font-size:12px;padding:3px 6px;min-height:28px;max-width:170px}select.bldpm.own{border-color:var(--accent,#2f54eb);font-weight:600}
    .bldbar .bldsrc{min-width:0;overflow-wrap:anywhere}.bldnotes{flex-basis:100%;font-size:12.5px}.bldnotes summary{cursor:pointer;color:#b54708;font-weight:600}
    .bldnotes ul{margin:6px 0 0;padding-left:18px;color:var(--ink2)}.bldnotes li{margin:2px 0}.bldnotes li.err{color:#b42318}.bldnotes .bldhint{margin:8px 0 0;color:var(--ink);background:#eef2ff;border-radius:8px;padding:7px 9px}
    .bmlist{display:flex;flex-direction:column}.bmr{padding:9px 0;border-bottom:1px solid var(--line)}.bmr:last-child{border-bottom:0}
    .bmh{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px}.bmh>span:last-child{white-space:nowrap;font-size:12.5px}
    .bmm{font-size:11.5px;margin:1px 0 6px;overflow-wrap:anywhere}.bmh b{overflow-wrap:anywhere}.bmr .matf{margin-top:4px}.bmr.new .mp-in{border-color:#fecdca}
    .bmr .mpr small{font-weight:400;opacity:.7}.bmsub{margin:14px 0 2px;font-size:13px}.bmsub small{font-weight:400;color:var(--muted)}
    .bldsel{padding:10px 12px;margin:0 0 10px;border:1px solid var(--accent,#2f54eb);border-radius:10px;background:#f5f7ff}.bldsel .matf{margin-top:8px}
    .bldparts td.bldown{color:var(--accent,#2f54eb);font-weight:600}.bldparts td{font-size:12.5px}
    .bmseg{display:inline-flex;border:1px solid var(--line2);border-radius:9px;padding:2px;gap:2px}.bmseg button{border:0;background:transparent;font:inherit;font-size:12.5px;padding:5px 10px;border-radius:7px;cursor:pointer;color:var(--ink2)}.bmseg button.on{background:var(--paper,#fff);color:var(--ink);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.12)}
    .bldfile{display:flex;align-items:center;gap:12px;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}.bldfile>div{flex:1;display:flex;flex-direction:column;gap:2px;font-size:13px}`;
  document.head.appendChild(css);
  const _lang = root.setLang;
  if (typeof _lang === 'function') root.setLang = function () { const r = _lang.apply(this, arguments); ['bldBtn', 'bldBtn2'].forEach(id => { const b = document.getElementById(id); if (b) b.innerHTML = '🔗 ' + L2('Iš Spintelių kūrėjo', 'From the cabinet builder'); }); ['bldBtn3', 'bldBtn4'].forEach(id => { const b = document.getElementById(id); if (b) b.innerHTML = JSON_LBL(); }); return r; };

  /* ------------------------------------------------------------------ staying in step */
  window.addEventListener('storage', e => { if (e.key === FEED && S.bld && !isFile()) { const f = feedsLocal()[S.bld.pid]; if (f && f.sig !== S.bld.sig) apply(f, false); } });
  const wake = () => { if (document.visibilityState === 'visible' && S.bld && !isFile()) API.sync(false); };
  document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake);
  let lastS = null;
  const fixLoose = () => { try { const n = repairLoose(); if (n) { if (root.renderBoards) root.renderBoards(); root.recalc(); root.saveNow();
    root.toast(L2(`Papildomos plokštės: pridėta atskirų modelio plokščių — ${n}`, `Extra boards: the model's loose boards added — ${n}`)); } } catch (e) { console.warn('[loose]', e); } };
  setInterval(() => { if (S !== lastS) { lastS = S; fixLoose(); if (S.bld) { API.sync(false); } root.renderCabinets && bar(); } }, 1500);   // an offer opened / switched
  setInterval(() => { if (S.bld && document.visibilityState === 'visible' && signed()) API.sync(false); }, 30000);

  root.DBBuilderSync = API;
  addButtons();
  try { root.renderCabinets(); root.recalc(); } catch (e) { console.error(e); }
})(typeof window !== 'undefined' ? window : globalThis);
