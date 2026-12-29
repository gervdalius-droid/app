/* CNC Studio — 3D stack window: build a body from stacked layers (STACK) or from flat panels with rounded corner
   pieces (PANELS). Needs window.CNC (from index.html), STACK, PANELS, ENG. */
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r1 = (v) => Math.round(v * 10) / 10;
  const DEF = { name: 'Coffee table', shape: 'rrect', W: 800, D: 800, R: 80, H: 400, rTop: 30, topKind: 'round', rBot: 30, botKind: 'round', wall: 120, solidTop: 2, solidBot: 0, t: 18, steps: 'out', fill: 'contour', layerFill: {}, side: 'straight', sideAmt: 40, customPts: null, split: 'none', splitWhole: true, method: 'layers', panel: { ...PANELS.DEF },
    dowel: { on: true, d: 8, clear: 0, spacing: 300, v: 2, edge: 6, blind: 10, inset: 30 }, sheet: { W: 2800, H: 2070, gap: 15, margin: 10, rot: true, mirrorTop: true } };
  let body = null;
  // take shape, height, sides and edges from the body; returns false when the body has no outline
  function fromBody(b) {
    const RB = CNC.bodySolve().get(b.id); if (!RB || !RB.region.length) return false;
    const outer = RB.region.filter((l) => STACK.area(l) > 0).sort((a, c) => STACK.area(c) - STACK.area(a))[0]; if (!outer) return false;
    if (P.bodyId !== b.id) { P.layerFill = {}; P.panel.off = {}; }
    Object.assign(P, { bodyId: b.id, name: b.name, shape: 'custom', customPts: outer.map((q) => q.slice()), H: b.h, side: b.side || 'straight', sideAmt: b.sideAmt || 0, rTop: b.rTop || 0, topKind: b.topKind || 'round', rBot: b.rBot || 0, botKind: b.botKind || 'round' });
    P._holes = RB.region.length - 1; P._cuts = RB.cuts.length;
    return true;
  }
  // panels: true when the body is built from flat panels instead of layers
  const flat = () => P.method === 'panels';
  const partName = (L, pc) => (flat() ? L.name : `${L.k + 1}${(pc && pc.tag) || ''}`);
  // parts that lie face down on the CNC
  const faceDown = (L, pc) => (!flat() && P.sheet.mirrorTop !== false && L.k === R.layers.length - 1 && pc.holes.some((h) => h.blind)) || (pc.edges || L.edges || []).some((e) => e.face === 'bottom' && e.cnc);
  let P = null, R = null, N = null, tab = '3d', sheetI = 0, view = { yaw: -0.65, pitch: 0.62, zoom: 1, px: 0, py: 0, explode: 0, upto: null, noTop: false }, confirmSend = false, custom = null, selPts = null, lastN = null;

  const css = `
  #dlgStack{width:min(1400px,98vw);height:min(920px,96vh);max-height:96vh}
  #dlgStack .stw{display:grid;grid-template-columns:minmax(300px,360px) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);height:100%}
  #dlgStack header{grid-column:1/-1;display:flex;gap:12px;align-items:center;padding:12px 16px;border-bottom:1px solid var(--line)}
  #dlgStack header h2{margin:0;font-size:14px}
  #dlgStack .sts{overflow:auto;padding:12px;display:grid;gap:10px;align-content:start;border-right:1px solid var(--line)}
  #dlgStack .stm{display:grid;grid-template-rows:auto minmax(0,1fr) auto;min-height:0}
  #dlgStack .stbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-bottom:1px solid var(--line)}
  #dlgStack .stview{position:relative;min-height:300px;overflow:auto}
  #dlgStack .stview canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
  #dlgStack .stfoot{display:flex;gap:10px 16px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-top:1px solid var(--line)}
  #dlgStack .stat b{font:600 17px var(--mono);display:block;line-height:1.1}#dlgStack .stat span{font-size:12px;color:var(--mute)}
  #dlgStack table td,#dlgStack table th{padding:5px 8px;border-bottom:1px solid var(--line);font-size:12px;text-align:left;white-space:nowrap}
  #dlgStack .stlist{padding:12px;overflow:auto;position:absolute;inset:0}
  #dlgStack .hintv{position:absolute;right:10px;bottom:8px;font-size:12px;color:var(--mute);background:var(--panel);padding:2px 6px;border-radius:5px}
  @media(max-width:900px){#dlgStack .stw{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(420px,1fr);height:auto}#dlgStack .sts{border-right:0}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const dlg = document.createElement('dialog'); dlg.id = 'dlgStack'; dlg.setAttribute('aria-label', '3D stack'); document.body.appendChild(dlg);

  const num = (k, lab, v, x = '') => `<label>${lab}<input type="number" data-s="${k}" value="${v}" step="any" ${x}></label>`;
  const seg = (k, opts, v) => `<div class="seg">${opts.map(([a, b]) => `<button type="button" data-sv="${k}" data-v="${a}" aria-pressed="${v === a}">${b}</button>`).join('')}</div>`;
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const get = (o, k) => k.split('.').reduce((a, b) => a[b], o);
  const set = (o, k, v) => { const ks = k.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) a = a[ks[i]]; a[ks[ks.length - 1]] = v; };

  function open(opts = {}) {
    const S = CNC.S, old = S.job.stack || {};
    P = JSON.parse(JSON.stringify({ ...DEF, ...old, dowel: { ...DEF.dowel, ...(old.dowel || {}) }, panel: { ...DEF.panel, ...(old.panel || {}) }, sheet: { ...DEF.sheet, W: S.job.W, H: S.job.H, ...(old.sheet || {}) } }));
    { const n = STACK.splitN(P.split); P.split = n > 1 ? n : 'none'; delete P.splitStagger; if (old.panel && !old.panel.v) { Object.assign(P.panel, { v: PANELS.DEF.v, leg: PANELS.DEF.leg, sx: PANELS.DEF.sx }); } if (old.panel && old.panel.join === undefined && old.panel.armS === 25) P.panel.armS = null; if (old.dowel && !old.dowel.v) { if (P.dowel.spacing === 200) P.dowel.spacing = 300; P.dowel.v = 2; } } // older jobs: halves / quarters → number of parts
    if (opts.method) P.method = opts.method;
    if (!old.fill && old.wall !== undefined) P.fill = old.wall > 0 ? 'contour' : 'full';
    // the 3D stack slices a body made in the drawing (Extrude); its shape, height, sides and edges come from the body
    const bodies = (S.bodies || []).filter((b) => !b.cut);
    body = bodies.find((b) => b.id === opts.bodyId) || bodies.find((b) => b.id === P.bodyId) || bodies[0] || null;
    if (body && !fromBody(body)) body = null;
    custom = body ? P.customPts : null;
    lastN = null;
    confirmSend = false; sheetI = 0;
    dlg.innerHTML = `<div class="stw"><header><h2>3D stack</h2><span class="hint" style="margin:0">Build a body from sheet layers or from flat panels with rounded corner pieces, then nest the parts on sheets.</span><span style="flex:1"></span><button class="sm" id="stClose">Close</button></header>
      <aside class="sts" id="stSide"></aside>
      <section class="stm"><div class="stbar"><div class="seg" id="stTabs"><button data-tab="3d">3D model</button><button data-tab="layers" id="stTabL">Layers</button><button data-tab="sheets">Sheets</button></div>
        <span id="stExp" class="row" style="gap:14px"><label class="chk" style="gap:6px" title="Pulls the layers apart and the pieces of each layer away from each other">Explode <input type="range" min="0" max="150" value="${view.explode}" id="stExplode" style="width:140px"></label><label class="chk" style="gap:6px" id="stNoTopL"><input type="checkbox" id="stNoTop" ${view.noTop ? 'checked' : ''}>Hide the top</label><label class="chk" id="stUptoL" style="gap:6px" title="Hide the layers above, to look inside">Layers 1–<b id="stUptoN"></b> <input type="range" min="1" max="99" value="99" id="stUpto" style="width:140px"></label><button class="sm" id="stViewReset" title="Back to the starting view">Reset view</button></span><span style="flex:1"></span><span id="stSheetSel" class="row"></span></div>
        <div class="stview" id="stView"><canvas id="stCv"></canvas><div class="stlist" id="stList" hidden></div><div class="hintv" id="stHint"></div></div>
        <div class="stfoot" id="stFoot"></div></section></div>`;
    if (!body) {
      const sel = S.vecs.filter((v) => S.sel.has(v.id) && (v.type !== 'poly' || v.closed));
      dlg.innerHTML = `<div class="dlg" style="max-width:520px"><h2>3D stack — build a body from sheet material</h2>
        <p class="hint" style="margin:0">Make the body first: draw its outline as seen from above, select it and press <b>Extrude</b> (Draw tab). Set the height, sides and round edges on the body, then come back here.</p>
        <div class="row" style="justify-content:flex-end;margin-top:6px"><button id="stClose">Close</button>${sel.length ? '<button class="pri" id="stExtrude">Extrude the selected shape</button>' : ''}</div></div>`;
      dlg.showModal(); return;
    }
    renderSide(); calc(); dlg.showModal(); requestAnimationFrame(draw);
  }
  function renderSide() {
    const bs = (CNC.S.bodies || []).filter((x) => !x.cut), bb = STACK.bbox([custom]), kind = (k) => (k === 'chamfer' ? 'chamfer' : 'round');
    $('stSide').innerHTML = `<section class="card hl"><h2>Body <em>${esc(P.name)}</em></h2>
      ${bs.length > 1 ? `<label>Body to slice<select id="stBody">${bs.map((x) => `<option value="${x.id}" ${x.id === body.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
      <div class="kv" style="margin-top:6px"><span>size</span><span>${r1(bb.x1 - bb.x0)} × ${r1(bb.y1 - bb.y0)} × ${r1(P.H)} mm</span><span>sides</span><span>${P.side === 'straight' ? 'straight' : `${P.side === 'taper' ? 'tapered' : 'curved'} ${r1(P.sideAmt)} mm`}</span><span>edges</span><span>${P.rTop ? `top ${kind(P.topKind)} ${r1(P.rTop)}` : 'top sharp'} · ${P.rBot ? `bottom ${kind(P.botKind)} ${r1(P.rBot)}` : 'bottom sharp'}</span></div>
      <div id="stEdgeNotes"></div>
      ${P._holes || P._cuts ? `<p class="hint">Holes and cut extrudes in the body are left out: only its outside is built.</p>` : ''}
      <div class="row" style="margin-top:8px"><button class="sm" id="stEditBody">Change the body…</button></div></section>
    <section class="card"><h2>How to build it</h2>${seg('method', [['layers', 'Stacked layers'], ['panels', 'Panels + corners']], P.method)}
      <p class="hint">${flat() ? 'Flat sides, front and back, cut shorter so a rounded corner fits between them, with a full top and bottom.' : 'Sheet layers glued on top of each other.'}</p></section>
    ${flat() ? panelCards() : `    <section class="card"><h2>Layers: full or contour</h2>
      ${P.side !== 'straight' || P.rTop > P.t || P.rBot > P.t ? `<h3 style="margin-top:0">Layer outlines on curves</h3>${seg('steps', [['out', 'Bigger'], ['mid', 'Middle'], ['in', 'Smaller']], P.steps)}<p class="hint">Bigger leaves wood to sand smooth; Smaller gives visible steps.</p><h3>Full or contour</h3>` : ''}
      ${seg('fill', [['contour', 'Contour only'], ['full', 'Full']], P.fill)}
      ${P.fill === 'contour' ? `<div class="g3" style="margin-top:8px">${num('wall', 'Contour width', P.wall, 'min="1"')}${num('solidTop', 'Full layers top', P.solidTop, 'min="0" step="1"')}${num('solidBot', 'Full layers bottom', P.solidBot, 'min="0" step="1"')}</div>` : ''}
      <p class="hint">${P.fill === 'contour' ? 'Contour layers are rings of this width — lighter, less material and glue. ' : ''}Switch any single layer in the <b>Layers</b> tab.${Object.keys(P.layerFill || {}).length ? ` <button class="sm ghost" id="stResetLF">Reset ${Object.keys(P.layerFill).length} layer choice${Object.keys(P.layerFill).length > 1 ? 's' : ''}</button>` : ''}</p></section>
    `}<section class="card"><h2>Material</h2>
      <div class="g2">${num('t', 'Sheet thickness', P.t, 'min="1"')}<div></div></div>
      <div class="row" style="margin-top:6px">${[12, 15, 16, 18, 22, 25].map((v) => `<button class="sm" data-t="${v}" ${P.t === v ? 'aria-pressed="true" style="background:var(--accent);color:var(--accent-fg);border-color:var(--accent)"' : ''}>${v}</button>`).join('')}</div></section>
    ${flat() ? '' : `<section class="card"><h2>Dowels</h2>
      <label class="chk"><input type="checkbox" data-s="dowel.on" ${P.dowel.on ? 'checked' : ''}>Dowel holes to align and hold the layers</label>
      ${P.dowel.on ? `<div class="g3" style="margin-top:8px">${num('dowel.d', 'Dowel Ø', P.dowel.d)}${num('dowel.clear', 'Hole extra', P.dowel.clear)}${num('dowel.spacing', 'Spacing', P.dowel.spacing)}${num('dowel.edge', 'Min wall', P.dowel.edge)}${num('dowel.inset', 'In from edge', P.dowel.inset)}${num('dowel.blind', 'Top: blind depth', P.dowel.blind)}</div>
      <p class="hint">Each dowel joins two layers, and the next pair of layers uses other places, so every layer is pinned to the next.${STACK.splitN(P.split) > 1 ? ' In cut layers dowels sit only where two parts overlap, at least two per part where they fit.' : ''} Holes go through, except the top layer: blind from below, so the top stays clean.</p>` : ''}</section>`}
    <section class="card"><h2>Sheets</h2>
      <div class="g2">${num('sheet.W', 'Sheet X', P.sheet.W)}${num('sheet.H', 'Sheet Y', P.sheet.H)}${num('sheet.gap', 'Gap between parts', P.sheet.gap)}${num('sheet.margin', 'Sheet edge margin', P.sheet.margin)}</div>
      ${flat() ? '' : `<h3>Cut each layer into parts (better nesting)</h3><div id="stSplit"></div>
      <div class="g2" style="margin-top:6px">${num('split', 'Parts per layer', STACK.splitN(P.split), 'min="1" max="24" step="1"')}<div></div></div>
      ${STACK.splitN(P.split) > 1 ? `<p class="hint">Laid like bricks: the joints shift from layer to layer, so parts overlap the parts above and below.${P.dowel.on ? ' Dowels stay clear of all joints.' : ''}</p>` : ''}
      ${STACK.splitN(P.split) > 1 ? `<label class="chk" style="margin-top:6px"><input type="checkbox" data-s="splitWhole" ${P.splitWhole !== false ? 'checked' : ''}>Keep the top and bottom layers in one piece</label>` : ''}`}
      <label class="chk" style="margin-top:6px"><input type="checkbox" data-s="sheet.rot" ${P.sheet.rot ? 'checked' : ''}>Allow turning parts 90°</label>
      ${flat() ? '' : `<label class="chk" style="margin-top:6px"><input type="checkbox" data-s="sheet.mirrorTop" ${P.sheet.mirrorTop ? 'checked' : ''}>Cut the top layer face down (blind holes on its underside)</label>`}</section>`;
  }
  // settings of the panel construction: the corner piece, which panels to make, screw holes
  function panelCards() {
    const q = P.panel, b = PANELS.build(panelInput()), R0 = q.R > 0 ? q.R : b.autoR || 25, off = q.off || {};
    const cut = q.make !== 'print', armS = q.armS > 0 ? q.armS : b.panels ? b.panels.Q.armT : 12;
    return `<section class="card"><h2>Rounded corner piece</h2>
      ${seg('panel.make', [['sheet', 'Cut from sheet'], ['print', '3D printed']], cut ? 'sheet' : 'print')}
      ${cut ? `<div style="margin:8px 0 10px">${num('panel.ct', `Layer thickness, ${PANELS.CT.join(' to ')} mm`, q.ct, `min="${PANELS.CT[0]}" max="${PANELS.CT[1]}"`)}
        <div id="stCt" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;margin-top:6px">${CTS.map((v) => `<button type="button" class="sm" data-ct="${v}" style="display:grid;justify-items:start;justify-content:start;text-align:left;padding:4px 8px"><b>${v}</b><span style="font-size:12px;opacity:.8"></span></button>`).join('')}</div><p class="hint" id="stCtNote" style="margin:6px 0 0"></p></div>` : '<div style="height:8px"></div>'}
      <div style="display:grid;grid-template-columns:96px minmax(0,1fr);gap:4px 12px;align-items:end">${num('panel.R', 'Radius R', R0, 'min="1"')}<div><input type="range" id="stR" aria-label="Radius R" min="1" max="${Math.max(R0, 100)}" step="1" value="${R0}" style="width:100%"><div class="hint" style="display:flex;justify-content:space-between;margin:0"><span id="stRlo"></span><span id="stRhi"></span></div></div></div>
      <button type="button" class="sm" id="stRback" style="margin-top:6px" hidden></button>
      <div id="stPanSize" style="margin:10px 0"></div>
      <div class="g2">${num('panel.leg', 'Straight part after the curve', q.leg, 'min="0"')}${num('panel.arm', 'Arm behind the panel', q.arm, 'min="10"')}${cut ? num('panel.armS', 'Arm thickness', armS, 'min="2"') : num('panel.armT', 'Arm thickness', q.armT, 'min="2"')}${num('panel.gap', 'Gap at each joint', q.gap, 'min="0"')}${cut ? '' : num('panel.print', 'Longest piece you print', q.print, 'min="20"')}</div>
      ${cut ? `<div class="g2" style="margin-top:8px">${num('panel.tol', 'Extra depth for the panel', q.tol, 'min="0"')}<div></div></div><p class="hint" id="stTol" style="margin:6px 0 0"></p>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-s="panel.fill" ${q.fill ? 'checked' : ''}>Fill the inside corner, so the vacuum holds the piece better</label>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-s="panel.join" ${q.join ? 'checked' : ''}>Join two corners back to back, to saw apart later</label>
      ${q.join ? `<div class="g2" style="margin-top:6px">${num('panel.saw', 'Left between them for the saw', q.saw, 'min="0"')}<div></div></div>` : ''}
      <p class="hint" id="stArea" style="margin:6px 0 0"></p>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-s="panel.relief" ${q.relief ? 'checked' : ''}>Clear the two inside corners for the cutter, so the panels sit tight</label>` : ''}
      <p class="hint">Made after your corner DB kampas R25, v3: solid between the panels, with an arm behind each panel for the screws. ${cut ? `The layers are glued on top of each other; two holes through all of them take rods or dowels.` : 'Print the corner with the same radius as here.'}</p></section>
    <section class="card"><h2>Panels to make</h2><div class="g2">${(b.all || []).slice().reverse().map((x) => `<label class="chk"><input type="checkbox" data-pn="${x}" ${off[x] ? '' : 'checked'}>${x}</label>`).join('')}</div></section>
    <section class="card"><h2>Hole sizes</h2>
      <h3 style="margin-top:0">Screws</h3>
      <div class="g2">${q.from === 'through' ? '' : num('panel.pilot', 'Blind, in the panels Ø', q.pilot, 'min="1"')}${num('panel.thr', q.from === 'through' ? 'Through panels, top, bottom Ø' : 'Through top and bottom Ø', q.thr, 'min="1"')}</div>
      <h3>Dowels or rods</h3>
      <div class="g2">${num('panel.rod', 'Along the corner pieces Ø', q.rod, 'min="0"')}<div></div></div>
      <p class="hint">0 = no dowel holes.</p>
      <div id="stHoleTools"></div></section>
    <section class="card"><h2>Screws</h2>
      <h3 style="margin-top:0">Corner piece to panel</h3>${seg('panel.from', [['inside', 'From inside'], ['through', 'Through the panel']], q.from)}
      <div class="g3" style="margin-top:8px">${q.from === 'through' ? '' : num('panel.pdepth', 'Hole depth', q.pdepth, 'min="1"')}${num('panel.sx', 'From panel end', q.sx, 'min="5"')}${num('panel.per', cut ? 'Screws per 200 mm of height' : 'Screws per piece, each panel', q.per, 'min="1" step="1"')}</div>
      <p class="hint">${q.from === 'through' ? 'The screw goes through the panel into the corner piece, so its head shows outside.' : 'The screw goes through the corner piece into a blind hole on the inside of the panel. Nothing shows outside.'}${cut ? ' Every screw meets the middle of a layer, not a glue joint. Drill the arms by hand; the Panels tab lists the layers.' : ''} Screw length: up to ${r1(q.from === 'through' ? P.t + +(cut ? armS : q.armT) : +(cut ? armS : q.armT) + Math.min(+q.pdepth, P.t - 3))} mm.</p>
      <h3>Top and bottom to the sides</h3>
      <label class="chk"><input type="checkbox" data-s="panel.topScrew" ${q.topScrew ? 'checked' : ''}>Holes through the top</label>
      <label class="chk" style="margin-top:6px"><input type="checkbox" data-s="panel.botScrew" ${q.botScrew ? 'checked' : ''}>Holes through the bottom</label>
      <div class="g2" style="margin-top:8px">${num('panel.capSp', 'Spacing', q.capSp, 'min="40"')}<div></div></div>
      <p class="hint">These screws go into the edges of the sides. Drill the edges by hand while the box is held together.</p></section>`;
  }
  const CTS = [15, 16, 18, 19, 20, 22, 25];
  const panelInput = () => ({ ...P, pts: custom, shape: 'custom', panel: { ...P.panel, cutter: (tools().prof || {}).d || 12 } });
  // sheet thickness of a part: corner layers can be of another sheet than the panels
  const thickOf = (L) => L.t || P.t, thicks = () => [...new Set(N.sheets.map((s) => s.t))];
  // nesting: every thickness on its own sheets
  function nestAll() {
    if (!R.layers.length) return { sheets: [], fail: [] };
    if (!flat()) { const n = STACK.nest(R.layers, P.sheet); n.sheets.forEach((s) => (s.t = P.t)); return n; }
    const out = { sheets: [], fail: [] };
    for (const t of new Set(R.layers.map(thickOf))) { const n = STACK.nest(R.layers.filter((L) => thickOf(L) === t), { ...P.sheet, mirrorTop: false }); n.sheets.forEach((s) => (s.t = t)); out.sheets.push(...n.sheets); out.fail.push(...n.fail); }
    return out;
  }
  function calc() {
    const Q = { ...P, pts: custom, shape: P.shape === 'custom' && custom ? 'custom' : P.shape === 'custom' ? 'rrect' : P.shape };
    R = flat() ? PANELS.build(panelInput()) : STACK.build(Q);
    if (!flat() && lastN !== null && R.n !== lastN && Object.keys(P.layerFill || {}).length) { P.layerFill = {}; R = STACK.build(Q); CNC.toast('Layer count changed — single-layer choices were reset'); }
    lastN = flat() ? null : R.n;
    { const ks = pieceList().map((x) => x.key).join(); if (ks !== dxfKeys) { dxfSel = null; dxfKeys = ks; } } // other parts than before: tick them all again
    N = nestAll();
    if (sheetI >= N.sheets.length) sheetI = 0;
    try { CNC.S.job.stack = P; CNC.persist(); } catch (e) {}
    const score = (ns) => ({ n: ns.sheets.length, last: ns.sheets.length ? ns.sheets[ns.sheets.length - 1].use : 0 });
    // sheets needed for the other part counts: worked out one by one after the picture is shown
    const now = STACK.splitN(P.split), run = ++variantRun; variants = { [now]: score(N) };
    const todo = flat() ? [] : OPTS.filter((m) => m !== now), next = () => {
      if (run !== variantRun || !dlg.open) return; const m = todo.shift(); if (m === undefined) return;
      const r2 = STACK.build({ ...Q, split: m, dowel: { ...Q.dowel, on: false } }); variants[m] = r2.layers.length ? score(STACK.nest(r2.layers, P.sheet)) : { n: 0, last: 0 }; renderSplit(); setTimeout(next, 15);
    };
    setTimeout(next, 150);
    const en = $('stEdgeNotes'); if (en) en.innerHTML = R.edgeNotes && R.edgeNotes.length ? `<ul class="msgs" style="margin-top:8px">${R.edgeNotes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
    renderSizes(); renderHoleTools(); renderSplit(); renderFoot(); renderTabs(); draw();
  }
  // panel sizes next to the radius, so they can be seen changing with it; equal panels share a line
  function renderSizes() {
    const el = $('stPanSize'); if (!el) return;
    // the slider runs from the panel thickness to the biggest radius that fits this body
    const s = $('stR'), now = P.panel.R > 0 ? P.panel.R : R.autoR || 25, lo = Math.min(P.t, now), hi = Math.max(P.t, now, R.maxR || 0), bk = $('stRback');
    s.min = lo; s.max = hi; s.value = now; $('stRlo').textContent = `R${r1(lo)}`; $('stRhi').textContent = `R${r1(hi)}`;
    bk.hidden = !R.autoR || r1(now) === R.autoR; bk.textContent = `Back to R${R.autoR}`;
    if ($('stCt') && R.panels) for (const b of $('stCt').children) {
      const v = +b.dataset.ct, f = PANELS.stackFit(R.panels.h, v), on = R.panels.ph === v;
      b.setAttribute('aria-pressed', on); b.style.background = on ? 'var(--accent)' : ''; b.style.color = on ? 'var(--accent-fg)' : ''; b.style.borderColor = on ? 'var(--accent)' : '';
      b.lastChild.textContent = f.thin.length ? `top ${f.thin.length > 1 ? '2 × ' : ''}${r1(f.thin[0])}` : 'fits'; b.title = `${f.n + f.thin.length} layers per corner${f.thin.length ? `, the top ${f.thin.length > 1 ? 'two' : 'one'} milled to ${r1(f.thin[0])} mm` : ''}`;
    }
    if ($('stArea') && R.panels) {
      const L = R.layers.find((x) => x.corner), b = STACK.bbox(L.outer), cm = (n) => Math.round(n / 100);
      $('stArea').textContent = `Each routed part is ${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)} mm with ${cm(Math.abs(STACK.area(L.outer[0])))} cm² lying on the table.${P.panel.join && L.of < 2 ? ` Not joined: the back has to be one straight line for the saw. ${!P.panel.fill ? 'Tick “Fill the inside corner”.' : R.panels.inside ? 'Set the corner screws to “Through the panel” for that.' : ''}` : ''}`;
    }
    if ($('stTol') && R.panels) $('stTol').textContent = `The cutout is ${+(P.t + R.panels.Q.tol).toFixed(2)} mm deep for a ${+(+P.t).toFixed(2)} mm panel.`;
    if ($('stCtNote') && R.panels) {
      const p = R.panels, th = R.corner.thin, k = Math.floor(p.h / p.ph + 1e-6), hs = [k, k + 1].filter((x) => x).map((x) => r1(P.H - p.h + x * p.ph));
      $('stCtNote').textContent = th.length ? `${th.length > 1 ? 'The top two layers' : 'The top layer'} of each corner ${th.length > 1 ? 'are' : 'is'} milled from ${r1(p.ph)} to ${r1(th[0])} mm on the CNC, so the corner reaches the top. No milling at a body height of ${hs.join(' or ')} mm.` : 'Whole layers fill the height exactly.';
    }
    if (!R.panels) { el.innerHTML = `<ul class="msgs">${R.warn.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`; return; }
    const by = new Map(), p = R.panels;
    for (const L of R.layers.filter((x) => !x.corner)) { const b = STACK.bbox(L.outer), k = `${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)}${/^(Top|Bottom)$/.test(L.name) ? `, R${r1(p.R)}` : ''}`; by.set(k, [...(by.get(k) || []), L.name]); }
    const cuts = [...new Set(p.cut.map((c) => r1(c + (p.Q.gap || 0))))];
    el.innerHTML = `<table style="width:100%"><tbody>${[...by].map(([k, ns]) => `<tr><td>${ns.map(esc).join(', ')}</td><td style="text-align:right"><b>${k}</b></td></tr>`).join('')}${R.corner.sheet ? `<tr><td>Corner layers, ${r1(p.ph)} mm thick</td><td style="text-align:right"><b>${R.corner.places} × ${p.pieces}</b></td></tr>` : ''}</tbody></table><p class="hint" style="margin:6px 0 0">Each side is ${cuts.join(' or ')} mm shorter at each end.</p>`;
  }
  const OPTS = [1, 2, 3, 4, 6, 8]; let variants = {}, variantRun = 0;
  function renderSplit() {
    const el = $('stSplit'); if (!el) return;
    const now = STACK.splitN(P.split), done = OPTS.every((m) => variants[m]), key = (v) => v.n + v.last * 0.999, best = Math.min(...Object.values(variants).map(key));
    el.innerHTML = `<div class="g2">${OPTS.map((k) => { const v = variants[k]; return `<button class="sm" data-sv="split" data-v="${k}" aria-pressed="${now === k}" style="display:grid;justify-items:start;min-height:48px;text-align:left;white-space:normal;${now === k ? 'background:var(--accent);color:var(--accent-fg);border-color:var(--accent)' : ''}">${k === 1 ? 'Whole layers' : `${k} parts`}<span style="font-size:12px;opacity:.75">${v ? `${v.n} sheet${v.n === 1 ? '' : 's'}${v.n > 1 ? `, last ${Math.round(v.last * 100)}% used` : ''}${done && key(v) === best ? ' · best' : ''}` : '…'}</span></button>`; }).join('')}</div>`;
  }
  function tools() {
    const T = CNC.S.tools, hd = P.dowel.d + (P.dowel.clear || 0);
    const prof = T.find((t) => t.id === 'leitz12') || T.find((t) => t.type === 'flat');
    const drill = holeTool(hd, true);
    return { prof, drill };
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const msgList = (warn) => (warn.length ? `<ul class="msgs" style="flex-basis:100%">${warn.slice(0, 3).map((w) => `<li>${esc(w)}</li>`).join('')}${warn.length > 3 ? `<li><details><summary style="cursor:pointer">${warn.length - 3} more</summary>${warn.slice(3).map((w) => `<div>${esc(w)}</div>`).join('')}</details></li>` : ''}</ul>` : '');
  function footPanels() {
    const warn = [...R.warn], prof = tools().prof, c = R.corner, hs = new Map();
    if (N.fail.length) warn.push(`${N.fail.map((k) => R.layers[k].name).join(', ')}: too big for the sheet.`);
    if (prof && P.sheet.gap < prof.d + 1) warn.push(`Gap ${P.sheet.gap} mm is too small for the ${prof.name} — use at least ${prof.d + 2} mm.`);
    for (const L of R.layers) for (const h of L.holes) hs.set(`${h.d}|${h.dowel ? 'dowel' : 'screw'}`, h);
    for (const h of hs.values()) if (!holeTool(h.d, h.dowel)) warn.push(`No drill for the Ø${h.d} ${h.dowel ? 'dowel' : 'screw'} holes in the tool library. They are drawn, but not drilled.`);
    $('stFoot').innerHTML = `<div class="stat"><b>${R.n}</b><span>panels × ${P.t} mm</span></div><div class="stat"><b>${r1(R.H)} mm</b><span>height</span></div>
      <div class="stat"><b>${N.sheets.length}</b><span>sheet${N.sheets.length === 1 ? '' : 's'} ${P.sheet.W}×${P.sheet.H}</span></div>
      ${c ? `<div class="stat"><b>${c.count}</b><span>${c.sheet ? `corner layers R${r1(c.R)} × ${r1(c.h)} mm, ${c.pieces} per corner` : `corner pieces R${r1(c.R)} × ${r1(c.h)} mm`}</span></div><div class="stat"><b>${R.screws.corner + R.screws.cap}</b><span>screws: ${R.screws.corner} in corners${R.screws.cap ? `, ${R.screws.cap} in top and bottom` : ''}</span></div>` : ''}
      <span style="flex:1"></span>
      ${N.sheets.length ? `<button id="stDxfOpen" title="Pick panels and save them as DXF">Export DXF parts…</button>${window.CNCCLOUD ? '<button id="stSheetsCloud" title="One job per sheet in the cloud, with its toolpaths">Save sheets to cloud</button>' : ''}<button id="stSaveAll" title="One CNC Studio job file per sheet">Download sheets</button><button id="stSend" title="Opens this sheet's parts with their toolpaths in CNC Studio (replaces the current job; Undo brings it back)">Open sheet ${sheetI + 1} here</button><button class="pri" id="stNest" title="Sends every panel${c && c.sheet ? ' and corner layer' : ''} as a real shape to the Nesting app">True-shape nest in Nesting app ↗</button>` : ''}
      ${msgList(warn)}`;
  }
  // what each hole size of the panel construction is made with
  function renderHoleTools() {
    const el = $('stHoleTools'); if (!el) return; const hs = new Map();
    for (const L of R.layers) for (const h of L.holes) hs.set(`${h.dowel ? 'Dowels' : h.blind ? 'Screws, blind' : 'Screws, through'} Ø${h.d}`, h);
    el.innerHTML = hs.size ? `<table style="width:100%"><tbody>${[...hs].map(([k, h]) => { const t = holeTool(h.d, h.dowel); return `<tr><td>${k}</td><td style="text-align:right;white-space:normal">${t ? esc(t.name) + (t.type === 'drill' ? '' : ', in a spiral') : '<b>no drill in the library</b>'}</td></tr>`; }).join('')}</tbody></table>` : '';
  }
  // tool for a hole: dowel holes may be 0.6 mm off the drill size, screw holes 0.3 mm
  const holeTool = (d, dowel) => (dowel ? CNC.S.tools.filter((t) => t.type === 'drill' && Math.abs(t.d - d) <= 0.6).sort((a, b) => Math.abs(a.d - d) - Math.abs(b.d - d))[0] : null) || drillFor(d);
  // tool for a screw hole: a drill of that size, or a smaller end mill that bores it
  const drillFor = (d) => CNC.S.tools.find((t) => t.type === 'drill' && Math.abs(t.d - d) <= 0.3) || CNC.S.tools.filter((t) => t.type === 'flat' && t.d < d - 0.4).sort((a, b) => b.d - a.d)[0];
  function renderFoot() {
    const tl = tools(), warn = flat() ? [] : [...R.warn].sort((a, b) => /dowel/.test(b) - /dowel/.test(a));
    if (N.fail.length) warn.push(`Layer${N.fail.length > 1 ? 's' : ''} ${N.fail.map((k) => k + 1).join(', ')} do${N.fail.length > 1 ? '' : 'es'} not fit on the sheet.`);
    if (tl.prof && P.sheet.gap < tl.prof.d + 1) warn.push(`Gap ${P.sheet.gap} mm is too small for the ${tl.prof.name} — use at least ${tl.prof.d + 2} mm.`);
    if (P.dowel.on && tl.drill && tl.drill.type !== 'drill') warn.push(`No Ø${P.dowel.d} drill in the tool library — holes will be bored with the ${tl.drill.name} in a spiral.`);
    if (P.dowel.on && !tl.drill) warn.push(`No tool in the tool library can make the Ø${r1(P.dowel.d + (P.dowel.clear || 0))} dowel holes. They are drawn, but not drilled. Add a drill of that size.`);
    if (flat()) return footPanels();
    const dw = R.bom.map((b) => `${b.cnt} × Ø${P.dowel.d}×${b.len} mm`).join(' + ');
    $('stFoot').innerHTML = `<div class="stat"><b>${R.n}</b><span>layers × ${P.t} mm</span></div><div class="stat"><b>${R.H} mm</b><span>height</span></div>
      <div class="stat"><b>${N.sheets.length}</b><span>sheet${N.sheets.length === 1 ? '' : 's'} ${P.sheet.W}×${P.sheet.H}</span></div>
      <div class="stat"><b>${R.bom.reduce((s, b) => s + b.cnt, 0)}</b><span>dowels${dw ? ': ' + esc(dw) : ''}</span></div>
      <span style="flex:1"></span>
      ${N.sheets.length ? (false ? `<span class="hint" style="margin:0">This replaces the shapes and toolpaths in the current job.</span><button class="pri" id="stSendGo">Replace with sheet ${sheetI + 1}</button><button id="stSendNo">Cancel</button>`
        : `<button id="stDxfOpen" title="Pick layer parts and save them as DXF">Export DXF parts…</button>${window.CNCCLOUD ? '<button id="stSheetsCloud" title="One job per sheet in the cloud, with its toolpaths">Save sheets to cloud</button>' : ''}<button id="stSaveAll" title="One CNC Studio job file per sheet">Download sheets</button><button id="stSend" title="Opens this sheet's parts with their toolpaths in CNC Studio (replaces the current job; Undo brings it back)">Open sheet ${sheetI + 1} here</button><button class="pri" id="stNest" title="Sends every layer as a real shape to the Nesting app">True-shape nest in Nesting app ↗</button>`) : ''}
      ${msgList(warn)}`;
  }
  function renderTabs() {
    document.querySelectorAll('#stTabs [data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab));
    $('stExp').style.display = tab === '3d' ? '' : 'none'; $('stTabL').textContent = flat() ? 'Panels' : 'Layers';
    $('stUptoL').style.display = flat() ? 'none' : ''; $('stNoTopL').style.display = flat() ? '' : 'none';
    $('stSheetSel').innerHTML = tab === 'sheets' ? N.sheets.map((s, i) => `<button class="sm" data-sheet="${i}" style="${i === sheetI ? 'background:var(--accent);color:var(--accent-fg);border-color:var(--accent)' : ''}">Sheet ${i + 1}${thicks().length > 1 ? ` · ${s.t} mm` : ''} · ${s.parts.length} · ${Math.round(s.use * 100)}%</button>`).join('') : '';
    const list = $('stList'); list.hidden = tab !== 'layers'; $('stCv').style.display = tab === 'layers' ? 'none' : '';
    $('stHint').textContent = tab === '3d' ? 'Drag to turn · wheel to zoom · right-drag to pan' : tab === 'sheets' ? flat() ? '↓ = cut face down' : 'Numbers = layer (1 = bottom). TOP is cut face down.' : '';
    if (tab === 'layers') {
      const where = {}; N.sheets.forEach((s, i) => s.parts.forEach((p) => (where[p.k] = where[p.k] || new Set()).add(i + 1)));
      if (flat()) { list.innerHTML = dxfPanel() + panelTable(where); return; }
      list.innerHTML = dxfPanel() + `<table><thead><tr><th>Layer</th><th>Height</th><th>Outline</th><th>Type (click to switch)</th><th>Dowel holes</th><th>Sheet</th><th></th></tr></thead><tbody>${R.layers.slice().reverse().map((L) => {
        const b = STACK.bbox(L.outer), th = L.holes.filter((h) => !h.blind).length, bl = L.holes.length - th;
        return `<tr><td><b>${L.k + 1}</b>${L.k === R.layers.length - 1 ? ' top' : L.k === 0 ? ' bottom' : ''}</td><td>${r1(L.z0)}–${r1(L.z1)}</td><td>${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)}${L.inset > 0.05 ? ` <span class="hint">(−${r1(L.inset)})</span>` : ''}</td><td><button class="sm" data-lf="${L.k}" style="${L.forced ? 'border-color:var(--accent)' : ''}">${L.solid ? 'Full' : 'Contour'}</button>${L.pieces ? ` <span class="hint">· ${L.pieces.length} pieces</span>` : ''}</td><td>${th ? th + ' through' : ''}${bl ? (th ? ' + ' : '') + bl + ' blind' : ''}</td><td>${where[L.k] ? [...where[L.k]].join(', ') : '—'}</td><td>${L.k === R.layers.length - 1 && P.sheet.mirrorTop && bl ? 'cut face down' : ''}</td></tr>`;
      }).join('')}</tbody></table>`;
    }
  }

  function panelTable(where) {
    const c = R.corner; if (!c) return '';
    return `<table><thead><tr><th>Panel</th><th>Size</th><th>Screw holes</th><th>Sheet</th><th></th></tr></thead><tbody>${R.layers.filter((L) => !L.corner).reverse().map((L) => {
      const b = STACK.bbox(L.outer), bl = L.holes.filter((h) => h.blind).length, th = L.holes.length - bl, w = R.panels.walls.find((x) => x.name === L.name);
      return `<tr><td><b>${L.name}</b></td><td>${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)}${w ? ` <span class="hint">(${r1(w.full)} − ${r1(w.full - w.L)})</span>` : ''}</td><td>${[th ? `${th} × Ø${P.panel.thr} through` : '', bl ? `${bl} × Ø${P.panel.pilot} blind` : ''].filter(Boolean).join(' + ') || '—'}</td><td>${where[L.k] ? [...where[L.k]].join(', ') : '—'}</td><td>${faceDown(L, L) ? 'cut face down' : bl ? 'inside face up' : ''}</td></tr>`;
    }).join('')}${c.sheet ? R.layers.filter((L) => L.corner).map((L) => { const b = STACK.bbox(L.outer); return `<tr><td><b>${L.mill ? L.name.split(',')[0] : L.name}</b> × ${L.qty}</td><td>${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)}, R${r1(c.R)}, ${r1(L.t)} mm sheet${L.mill ? `, <b>milled to ${r1(L.t - L.mill)} mm</b>` : ''}</td><td>${L.holes.length ? `${L.holes.length} × Ø${L.holes[0].d} through, for rods or dowels` : '—'}</td><td>${where[L.k] ? [...where[L.k]].join(', ') : '—'}</td><td>${L.of > 1 ? `2 layers each, ${L.qty * 2} in all; saw apart` : plural(L.qty, 'layer')}</td></tr>`; }).join('') + `</tbody></table><p class="hint">Drill the arms by hand for the screws, in the middle of layer ${c.drilled.join(', ')} of each corner (1 = lowest), ${P.panel.sx} mm from the panel end.${R.layers.some((L) => L.of > 1) ? ` Saw the pairs apart along the line between them, with a ${r1(P.panel.saw)} mm cut.` : ''}</p>` : `<tr><td><b>Corner piece</b></td><td>R${r1(c.R)}, ${r1(c.h)} mm high</td><td></td><td>3D print</td><td>${c.count} pieces: ${plural(c.places, 'corner')} × ${c.pieces}</td></tr></tbody></table>`}`;
  }

  /* ---------- DXF export of chosen parts ---------- */
  // every piece of every layer, with the key used for ticking it (“5”, “5a”…)
  const pieceList = () => R.layers.flatMap((L) => (L.pieces || [L]).map((pc) => ({ key: partName(L, pc), L, pc })));
  let dxfSel = null, dxfKeys = '', dxfOpt = { mode: 'one', holes: true, faceDown: true, same: true };
  // shape signature, so identical parts can be saved once
  const sig = (part) => [...part.outer, ...part.inner].map((l) => `${l.length}:${Math.round(Math.abs(STACK.area(l)))}`).sort().join('|') + `#${part.holes.length}:${part.holes.filter((h) => h.blind).length}:${Math.round(part.w)}x${Math.round(part.h)}:${part.mill || 0}`;
  function dxfPanel() {
    const all = pieceList(); if (!dxfSel) dxfSel = new Set(all.map((x) => x.key));
    for (const k of [...dxfSel]) if (!all.some((x) => x.key === k)) dxfSel.delete(k);
    const n = all.filter((x) => dxfSel.has(x.key)).length;
    return `<section class="card" id="stDxf" style="margin-bottom:12px"><h2>Export DXF parts</h2>
      <p class="hint" style="margin-top:0">Tick the parts you need. Each part is saved flat at 0,0 with its outline (layer OUTSIDE)${flat() ? ' and holes (SCREW_THROUGH / SCREW_BLIND, DOWEL_THROUGH in corner layers); SAW is the line to saw corner pairs apart' : ', ring insides (INSIDE) and dowel holes (DOWEL_THROUGH / DOWEL_BLIND)'}.</p>
      <div class="row" style="flex-wrap:wrap;gap:4px;margin:6px 0">${R.layers.slice().reverse().map((L) => `<span style="display:inline-flex;gap:2px;align-items:center;border:1px solid var(--line);border-radius:6px;padding:2px 4px"><button class="sm ghost" data-dxl="${L.k}" title="Tick or untick ${flat() ? 'this part' : 'the whole layer'}">${flat() ? `${L.name}${L.qty > 1 ? ` ×${L.qty}` : ''}` : `L${L.k + 1}`}</button>${(L.pieces || [L]).map((pc) => { const k = partName(L, pc); return `<label class="chk" style="gap:3px;margin:0 3px"><input type="checkbox" data-dxk="${k}" ${dxfSel.has(k) ? 'checked' : ''}>${pc.tag || (flat() ? '' : 'whole')}</label>`; }).join('')}</span>`).join('')}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="sm" data-dxall="1">All</button><button class="sm" data-dxall="0">None</button>
        <span class="seg">${[['one', 'One DXF, parts in a row'], ['each', 'A DXF per part']].map(([a, b]) => `<button type="button" data-dxm="${a}" aria-pressed="${dxfOpt.mode === a}">${b}</button>`).join('')}</span></div>
      <label class="chk" style="margin-top:6px"><input type="checkbox" data-dxo="holes" ${dxfOpt.holes ? 'checked' : ''}>Include ${flat() ? '' : 'dowel '}holes</label>
      <label class="chk"><input type="checkbox" data-dxo="faceDown" ${dxfOpt.faceDown ? 'checked' : ''}>Mirror the parts that are cut face down (as they lie on the CNC)</label>
      <label class="chk"><input type="checkbox" data-dxo="same" ${dxfOpt.same ? 'checked' : ''}>Save identical parts once (the name says how many)</label>
      <div class="row" style="justify-content:flex-end;margin-top:6px">${window.CNCCLOUD ? `<button class="pri" id="stDxfCloud" ${n ? '' : 'disabled'}>Save ${n} part${n === 1 ? '' : 's'} to cloud</button>` : ''}<button ${window.CNCCLOUD ? '' : 'class="pri"'} id="stDxfGo" ${n ? '' : 'disabled'}>Download DXF</button></div></section>`;
  }
  async function exportDxf(cloud) {
    const top = R.layers.length - 1, dxfO = flat() ? { holes: 'SCREW' } : { hd: P.dowel.d + (P.dowel.clear || 0) }, safe = (x) => String(x).replace(/[^\w.-]+/g, '_');
    let parts = pieceList().filter((x) => dxfSel.has(x.key)).map(({ key, L, pc }) => {
      const mirror = dxfOpt.faceDown && faceDown(L, pc);
      const part = STACK.partOf({ ...pc, k: L.k, tag: pc.tag || '' }, mirror);
      if (!dxfOpt.holes) part.holes = [];
      return { ...part, mill: L.mill, key, name: `${flat() ? key : `L${key}${L.k === top ? ' TOP' : ''}`}${mirror ? ' face down' : ''}`, cnt: L.qty || 1 };
    });
    if (!parts.length) { CNC.toast('Tick at least one part'); return; }
    if (!dxfOpt.same) parts = parts.flatMap((p) => (p.cnt > 1 ? Array.from({ length: p.cnt }, (_, i) => ({ ...p, name: `${p.name} ${i + 1}`, cnt: 1 })) : [p]));
    else { const m = new Map(); for (const p of parts) { const k = sig(p) + (p.mirror ? 'm' : ''); if (m.has(k)) { const q = m.get(k); q.cnt += p.cnt; q.also.push(p.key); } else { p.also = []; m.set(k, p); } } parts = [...m.values()]; parts.forEach((p) => { if (p.cnt > 1) p.name += ` x${p.cnt}${p.also.length ? ` (also ${p.also.map((k) => (flat() ? k : 'L' + k)).join(', ')})` : ''}`; }); }
    const base = safe(P.name || 'stack');
    if (dxfOpt.mode === 'each') {
      const fs = parts.map((p) => ({ kind: 'dxf', name: `${base}_${safe(p.name.split(' (')[0].replace(' x', '_x'))}.dxf`, text: STACK.dxf([p], { ...dxfO, labels: false }) }));
      if (cloud) { await CNCCLOUD.saveFiles(fs); return; }
      for (const f of fs) await CNC.saveFile(f.name, f.text);
      CNC.toast(`${parts.length} DXF file${parts.length === 1 ? '' : 's'} saved`); return;
    }
    // one file: parts side by side with a 50 mm gap, a label above each (layer LABEL)
    let x = 0; const placed = parts.map((p) => { const dx = x; x += p.w + 50; const tf = (q) => [q[0] + dx, q[1]]; return { ...p, outer: p.outer.map((l) => l.map(tf)), inner: p.inner.map((l) => l.map(tf)), holes: p.holes.map((h) => ({ ...h, p: tf(h.p) })), marks: p.marks.map((l) => l.map(tf)) }; });
    const text = STACK.dxf(placed, { ...dxfO, labels: true });
    if (cloud) { await CNCCLOUD.saveFiles([{ kind: 'dxf', name: `${base}_parts.dxf`, text }]); return; }
    await CNC.saveFile(`${base}_parts.dxf`, text);
    CNC.toast(`${parts.length} part${parts.length === 1 ? '' : 's'} saved in one DXF`);
  }

  /* ---------- drawing ---------- */
  const cv = () => $('stCv');
  function draw() {
    const c = cv(); if (!c || !dlg.open || tab === 'layers') return;
    const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    if (tab === '3d') draw3d(g, w, h); else drawSheet(g, w, h);
  }
  function draw3d(g, w, h) {
    if (!R.layers.length) return;
    const pan = R.panels, hideTop = pan && view.noTop && R.layers.length > 1;
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch), bb = R.bb, cx0 = (bb.x0 + bb.x1) / 2, cy0 = (bb.y0 + bb.y1) / 2;
    // fit the whole exploded stack (the layers shown) into the view: project its box corners, then scale and centre
    const nShow = Math.min(R.layers.length, view.upto || R.layers.length), Hs = pan ? R.H + view.explode * 2 : (R.layers[nShow - 1].z1) + view.explode * (nShow - 1), sp2 = view.explode * (pan ? 1 : 0.8);
    const raw = (x, y, z) => { x -= cx0; y -= cy0; const X = x * cy - y * sy, Y = x * sy + y * cy; return [X, -(Y * cp) - z * sp, Y]; };
    let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
    for (const x of [bb.x0 - sp2, bb.x1 + sp2]) for (const y of [bb.y0 - sp2, bb.y1 + sp2]) for (const z of [0, Hs]) { const q = raw(x, y, z); fx0 = Math.min(fx0, q[0]); fx1 = Math.max(fx1, q[0]); fy0 = Math.min(fy0, q[1]); fy1 = Math.max(fy1, q[1]); }
    const sc = Math.min((w - 40) / (fx1 - fx0 || 1), (h - 40) / (fy1 - fy0 || 1)) * view.zoom, ox = w / 2 + view.px - ((fx0 + fx1) / 2) * sc, oy = h / 2 + view.py - ((fy0 + fy1) / 2) * sc;
    const pr = (x, y, z) => { const q = raw(x, y, z); return [ox + q[0] * sc, oy + q[1] * sc, q[2]]; };
    const dark = document.documentElement.dataset.theme !== 'light';
    const topC = dark ? [176, 152, 118] : [222, 200, 164], sideC = dark ? [120, 98, 72] : [190, 160, 120];
    const shade = (c, k) => `rgb(${c.map((v) => Math.round(v * k)).join(',')})`;
    const L3 = [0.5, -0.8];
    const nL = R.layers.length, upto = Math.min(nL, view.upto || nL), ue = $('stUpto'), un = $('stUptoN');
    if (ue) { ue.max = nL; ue.value = upto; } if (un) un.textContent = upto;
    const pcx = (pc) => { const b = STACK.bbox(pc.outer); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
    if (pan) { drawPanels(); return; }
    R.layers.slice(0, upto).forEach((L, i) => {
      const z0 = L.z0 + i * view.explode, z1 = z0 + (L.z1 - L.z0), pcs = L.pieces || [L];
      // pieces of a cut layer move apart from its middle, so the joints show
      const lc = pcx({ outer: pcs.flatMap((pc) => pc.outer) }), spread = pcs.length > 1 ? view.explode * 0.8 : 0;
      if (pcs.length > 1 && !spread) { drawTogether(pcs, i, z0, z1); return; }
      const items = pcs.map((pc, j) => {
        const c = pcx(pc), dx = c[0] - lc[0], dy = c[1] - lc[1], dl = Math.hypot(dx, dy) || 1, off = [spread * dx / dl, spread * dy / dl];
        return { pc, j, off, d: pr(c[0] + off[0], c[1] + off[1], 0)[2] };
      }).sort((a, b) => b.d - a.d);
      for (const it of items) drawPiece(it.pc, i, z0, z1, it.off, pcs.length > 1 ? it.j : -1);
    });
    // parts of one layer sitting together: first all outside walls, then the tops, so the joints show as clean lines
    function drawTogether(pcs, i, z0, z1) {
      const all = []; pcs.forEach((pc, j) => { for (const w of wallsOf(pc, z0, z1, R.layers[i].region)) all.push({ ...w, j }); });
      all.sort((p, q) => q.d - p.d).forEach((w) => paintWall(w, tintOf(i, w.j)));
      pcs.forEach((pc, j) => paintTop(pc, i, z1, tintOf(i, j)));
    }
    // every other layer a touch darker, each piece of a cut layer its own tint: layers and joints read apart
    function tintOf(i, pj) { return (i % 2 ? 0.93 : 1) * (pj < 0 ? 1 : [1, 0.86, 0.95, 0.81][pj % 4]); }
    function drawPiece(L0, i, z0, z1, off = [0, 0], pj = -1) {
      const mv = (l) => l.map((q) => [q[0] + off[0], q[1] + off[1]]);
      const L = off[0] || off[1] ? { ...L0, outer: L0.outer.map(mv), inner: L0.inner.map(mv), holes: L0.holes.map((h) => ({ ...h, p: [h.p[0] + off[0], h.p[1] + off[1]] })) } : L0;
      const tint = tintOf(i, pj);
      wallsOf(L, z0, z1).sort((p, q) => q.d - p.d).forEach((w) => paintWall(w, tint));
      paintTop(L, i, z1, tint);
    }
    // walls facing the viewer; with a whole-layer region given, faces inside it (the joints) are left out
    function wallsOf(L, z0, z1, whole) {
      const walls = [];
      // outer loops counter-clockwise, ring holes clockwise: the right-hand normal then points out of the material
      for (const pts of [...L.outer.map((l) => (STACK.area(l) < 0 ? l.slice().reverse() : l)), ...L.inner.map((l) => (STACK.area(l) > 0 ? l.slice().reverse() : l))]) {
        for (let j = 0; j < pts.length; j++) {
          const a = pts[j], b = pts[(j + 1) % pts.length], nx = b[1] - a[1], ny = -(b[0] - a[0]), nl = Math.hypot(nx, ny) || 1;
          const nyR = (nx * sy + ny * cy) / nl; if (nyR >= 0) continue;
          if (whole && nl > 1 && STACK.inside(whole, [(a[0] + b[0]) / 2 + (nx / nl) * 0.3, (a[1] + b[1]) / 2 + (ny / nl) * 0.3])) continue;
          const k = 0.72 + 0.28 * Math.max(0, (nx * L3[0] + ny * L3[1]) / nl);
          const A = pr(a[0], a[1], z0), B = pr(b[0], b[1], z0);
          walls.push({ d: (A[2] + B[2]) / 2, q: [A, B, pr(b[0], b[1], z1), pr(a[0], a[1], z1)], k });
        }
      }
      return walls;
    }
    function paintWall(wl, tint, side = sideC) { g.beginPath(); wl.q.forEach((p, n) => (n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = shade(side, wl.k * tint); g.fill(); g.strokeStyle = shade(side, wl.k * tint * 0.98); g.lineWidth = 0.6; g.stroke(); }
    // box from panels: bottom, then sides and corner pieces from the back to the front, then the top.
    // Seen from above, that order is right for any shape whose corners all point outwards.
    function drawPanels() {
      const e = view.explode, toMe = [-sy, -cy], dk = dark ? [58, 84, 116] : [86, 118, 156], lt = dark ? [104, 134, 170] : [140, 170, 204], dotC = dark ? '#1c1712' : '#3a2c1c';
      const mv = (l, o) => l.map((q) => [q[0] + o[0], q[1] + o[1]]);
      const slab = (poly, z0, z1, tint, cs, ct, edge) => {
        wallsOf({ outer: [poly], inner: [] }, z0, z1).sort((p, q) => q.d - p.d).forEach((wl) => paintWall(wl, tint, cs));
        g.beginPath(); poly.forEach((p, n) => { const q = pr(p[0], p[1], z1); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fillStyle = shade(ct, tint); g.fill(); g.strokeStyle = shade(edge || cs, 0.6); g.lineWidth = 1; g.stroke();
      };
      // a hole drawn on a face: c = centre in 3D, u and v = directions along the face
      const dot = (c, u, v, r) => { g.beginPath(); for (let n = 0; n < 16; n++) { const a = (n / 8) * Math.PI, k = r * Math.cos(a), l = r * Math.sin(a), q = pr(c[0] + u[0] * k + v[0] * l, c[1] + u[1] * k + v[1] * l, c[2] + u[2] * k + v[2] * l); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.closePath(); g.fillStyle = dotC; g.fill(); };
      const cap = (L, dz) => { const o = L.outer[0]; slab(o, L.z0 + dz, L.z1 + dz, 1, sideC, topC); for (const hl of L.holes) dot([hl.p[0], hl.p[1], L.z1 + dz], [1, 0, 0], [0, 1, 0], hl.r); };
      const bot = R.layers.find((L) => L.name === 'Bottom'), topL = R.layers.find((L) => L.name === 'Top');
      if (bot) cap(bot, 0);
      const z0 = pan.zb + e, t = P.t, items = [], n = pan.corners.length;
      const posts = pan.corners.map((c, i) => { const m = [c.u0[1] + c.u1[1], -c.u0[0] - c.u1[0]], l = Math.hypot(m[0], m[1]) || 1; return { ...PANELS.post(pan, i, t), off: [(m[0] / l) * e * 0.7, (m[1] / l) * e * 0.7] }; }), armT = pan.Q.tol + pan.Q.armT;
      const stackOf = (poly, tint, ct = pan.sheet ? topC : lt, cs = pan.sheet ? sideC : dk) => { for (let k = 0; k < pan.pieces; k++) slab(poly, z0 + pan.slabs[k][0], z0 + pan.slabs[k][1], tint * (pan.sheet ? (k % 2 ? 0.82 : 0.9) : 1), cs, ct); };
      // far side first, then the filled inside corners, then the side nearest to you; within a step from back to front
      const depth = (poly) => { const b = STACK.bbox([poly]); return pr((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0)[2]; };
      posts.forEach((p, i) => { if (p.fill) { const poly = mv(p.fill, p.off); items.push({ step: 1, d: depth(poly), f: () => stackOf(poly, 0.96) }); } const c = pan.corners[i], poly = mv(p.poly, p.off); items.push({ step: (c.u0[1] + c.u1[1]) * toMe[0] - (c.u0[0] + c.u1[0]) * toMe[1] > 0 ? 2 : 0, d: depth(poly), f: () => { stackOf(poly, 1); } }); });
      for (const wl of pan.walls) {
        const o = [-wl.m[0] * e, -wl.m[1] * e], a = [wl.a[0] + o[0], wl.a[1] + o[1]], at = (x, y) => [a[0] + wl.u[0] * x + wl.m[0] * y, a[1] + wl.u[1] * x + wl.m[1] * y], mid = at(wl.L / 2, t / 2);
        const inner = wl.m[0] * toMe[0] + wl.m[1] * toMe[1] > 0, prev = posts[(wl.i - 1 + n) % n], next = posts[wl.i], wings = [[prev.after, prev.off], [next.before, next.off]];
        const U = [wl.u[0], wl.u[1], 0], V = [0, 0, 1];
        const panel = () => { if (!wl.on) return; slab([at(0, 0), at(wl.L, 0), at(wl.L, t), at(0, t)], z0, z0 + pan.h, wl.i % 2 ? 0.94 : 1, sideC, topC); if (inner || !pan.inside) for (const hl of wl.holes) { const q = at(hl.p[0], inner ? t : 0); dot([q[0], q[1], z0 + hl.p[1]], U, V, hl.r); } };
        // the arms of the corner pieces sit on the inside of the panel; the screws go through them
        const wing = () => { wings.forEach(([poly, off], k) => { stackOf(mv(poly, off), 0.92); if (!inner || !wl.on) return; for (const hl of wl.holes.filter((x) => (x.p[0] > wl.L / 2 ? 1 : 0) === k)) { const q = [wl.a[0] + wl.u[0] * hl.p[0] + wl.m[0] * (t + armT) + off[0], wl.a[1] + wl.u[1] * hl.p[0] + wl.m[1] * (t + armT) + off[1]]; dot([q[0], q[1], z0 + hl.p[1]], U, V, 3.5); } }); };
        items.push({ step: inner ? 0 : 2, d: pr(mid[0], mid[1], 0)[2], f: () => { if (inner) { panel(); wing(); } else { wing(); panel(); } } });
      }
      items.sort((p, q) => p.step - q.step || q.d - p.d).forEach((it) => it.f());
      // tops of the corner pieces in one go, so they don't look like loose parts; nothing but the top panel lies higher
      for (const p of posts) {
        g.beginPath(); mv(p.full, p.off).forEach((v, k) => { const q = pr(v[0], v[1], z0 + pan.h); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath();
        g.fillStyle = shade(pan.sheet ? topC : lt, pan.sheet ? 0.9 : 1); g.fill(); g.strokeStyle = shade(pan.sheet ? sideC : dk, 0.6); g.lineWidth = 1; g.stroke();
        for (const hl of p.holes) dot([hl.p[0] + p.off[0], hl.p[1] + p.off[1], z0 + pan.h], [1, 0, 0], [0, 1, 0], hl.r);
      }
      if (topL && !hideTop) cap(topL, 2 * e);
    }
    // top face with ring hole and dowel holes
    function paintTop(L, i, z1, tint) {
      g.beginPath();
      for (const loop of [...L.outer, ...L.inner]) { loop.forEach((p, n) => { const q = pr(p[0], p[1], z1); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); }
      const showHoles = view.explode > 4 || i === upto - 1;
      if (showHoles) for (const hl of L.holes) if (!hl.blind) { for (let n = 0; n <= 16; n++) { const a = (n / 16) * Math.PI * 2, q = pr(hl.p[0] + hl.r * Math.cos(a), hl.p[1] + hl.r * Math.sin(a), z1); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.closePath(); }
      g.fillStyle = shade(topC, tint); g.fill('evenodd');
      g.strokeStyle = shade(sideC, 0.6); g.lineWidth = 1; g.stroke();
    }
  }
  function drawSheet(g, w, h) {
    const s = N.sheets[sheetI]; const W = P.sheet.W, H = P.sheet.H, sc = Math.min((w - 40) / W, (h - 40) / H), ox = (w - W * sc) / 2, oy = (h + H * sc) / 2;
    const X = (x) => ox + x * sc, Y = (y) => oy - y * sc;
    g.fillStyle = '#d9c4a4'; g.globalAlpha = 0.55; g.fillRect(X(0), Y(H), W * sc, H * sc); g.globalAlpha = 1; g.strokeStyle = '#b49d7a'; g.strokeRect(X(0), Y(H), W * sc, H * sc);
    if (!s) { g.fillStyle = '#888'; g.fillText('Nothing to nest', w / 2 - 40, h / 2); return; }
    const top = R.layers.length - 1;
    for (const p of s.parts) {
      g.beginPath(); for (const loop of [...p.outer, ...p.inner]) { loop.forEach((q, n) => (n ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1])))); g.closePath(); }
      g.fillStyle = p.k === top && !flat() ? '#f3d9b8' : '#efe3cf'; g.fill('evenodd'); g.strokeStyle = '#2f2a24'; g.lineWidth = 1; g.stroke();
      for (const hl of p.holes) { g.beginPath(); g.arc(X(hl.p[0]), Y(hl.p[1]), Math.max(1.5, hl.r * sc), 0, Math.PI * 2); g.fillStyle = hl.blind ? cssVar('--win') : cssVar('--hot'); g.fill(); }
      for (const l of p.marks) { g.beginPath(); g.moveTo(X(l[0][0]), Y(l[0][1])); g.lineTo(X(l[1][0]), Y(l[1][1])); g.setLineDash([5, 3]); g.strokeStyle = cssVar('--hot'); g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); g.lineWidth = 1; }
      if (R.layers[p.k].corner) continue; // many small, unmistakable pieces: a name would only cover them
      const bb = STACK.bbox(p.outer), cx = X((bb.x0 + bb.x1) / 2), cyy = Y(bb.y0) - Math.min(26, (bb.y1 - bb.y0) * sc * 0.12) - 4;
      const lab = `${flat() ? R.layers[p.k].name : `${p.k + 1}${p.tag || ''}${p.k === top ? ' TOP' : ''}`}${p.mirror ? ' ↓' : ''}`;
      g.font = `600 ${Math.max(11, Math.min(20, (bb.x1 - bb.x0) * sc * 0.08))}px ${cssVar('--ui') || 'sans-serif'}`; g.textAlign = 'center'; g.fillStyle = '#2f2a24'; g.fillText(lab, cx, cyy); g.textAlign = 'left';
    }
  }

  /* ---------- send / save ---------- */
  // shapes + toolpaths for a sheet of placed layer parts: dowel drills, ring insides, edges, outsides
  // parts: [{ name, outer:[loop], inner:[loop], holes:[{p,r?,d?,blind}], edges:[{face,kind,r,cnc}], tag }]
  function jobFromParts(parts, o) {
    const uid = CNC.uid, vecs = [], word = o.holes === 'screw' ? 'Screw' : 'Dowel', drills = new Map(), ids = { out: [], inn: [] }, wordOf = (hl) => (hl.dowel ? 'Dowel' : word), edgeIds = new Map(), hd = o.hd, T = CNC.S.tools;
    const poly = (pts, layer) => ({ id: uid(), type: 'poly', pts: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), b: pts.map(() => 0), closed: true, layer });
    for (const p of parts) {
      const outs = [];
      for (const l of p.outer) { const v = poly(STACK.area(l) < 0 ? l.slice().reverse() : l, 'STACK outside'); v.part = p.name; vecs.push(v); ids.out.push(v.id); outs.push(v.id); }
      for (const l of p.inner) { const v = poly(STACK.area(l) < 0 ? l.slice().reverse() : l, 'STACK inside'); v.part = p.name; vecs.push(v); ids.inn.push(v.id); }
      for (const hl of p.holes) { const d = hl.d || hd, k = `${hl.blind ? 1 : 0}|${d}|${wordOf(hl)}`, v = { id: uid(), type: 'circle', cx: hl.p[0], cy: hl.p[1], r: d / 2, layer: `${wordOf(hl).toUpperCase()} Ø${d} ${hl.blind ? 'blind' : 'through'}`, part: p.name }; vecs.push(v); if (!drills.has(k)) drills.set(k, { d, blind: !!hl.blind, word: wordOf(hl), ids: [] }); drills.get(k).ids.push(v.id); }
      for (const e of p.edges || []) if (e.cnc && !p.tag) { const k = `${e.kind === 'chamfer' ? 'chamfer' : 'round'}|${Math.min(e.r, o.t)}`; if (!edgeIds.has(k)) edgeIds.set(k, []); edgeIds.get(k).push(...outs); }
    }
    const prof = T.find((t) => t.id === 'leitz12') || T.find((t) => t.type === 'flat');
    const drillOf = (d, w) => holeTool(d, w !== 'Screw');
    const ball = T.find((t) => t.type === 'ball'), tps = [], notes = [];
    const tp = (kind, name, toolId, vecIds, p) => vecIds.length && toolId && tps.push({ id: uid(), kind, name, toolId, vecIds, p });
    const blindD = Math.min(o.blind || 10, o.t - 3);
    for (const g of [...drills.values()].sort((a, b) => a.blind - b.blind)) {
      const drill = drillOf(g.d, g.word); if (!drill) { notes.push(`no drill for the Ø${g.d} holes`); continue; }
      tp('drill', `${g.word} holes Ø${g.d} ${g.blind ? `blind ${blindD} mm` : 'through'}`, drill.id, g.ids, { depth: g.blind ? blindD : o.t + 0.5, start: 0, peck: drill.type === 'drill' ? 6 : 2, dir: 'climb' });
    }
    // parts milled thinner: their outline grown by the tool radius, so the tool goes over the edges of the part
    const mills = new Map(); for (const p of parts) if (p.mill > 0) { const k = Math.round(p.mill * 100) / 100; if (!mills.has(k)) mills.set(k, []); mills.get(k).push(p); }
    for (const [d, ps] of mills) {
      if (!prof) { notes.push('no flat end mill to thin the top corner layers'); break; }
      const vs = ps.flatMap((p) => STACK.offset(p.outer.map((l) => (STACK.area(l) < 0 ? l.slice().reverse() : l)), prof.d / 2).map((l) => { const v = poly(l, 'MILL thinner'); v.part = p.name; vecs.push(v); return v.id; }));
      tp('pocket', `Mill corner tops to ${r1(o.t - d)} mm`, prof.id, vs, { depth: d, start: 0, ramp: 30, dir: 'climb', allow: 0 });
    }
    const lead = () => ({ on: true, len: 10, rad: 50 }), tabs = () => ({ on: false, n: 4, len: 8, h: 3 });
    const pr = { depth: o.t, start: 0, ramp: 30, dir: 'climb', allow: 0 };
    tp('profile', 'Ring insides', prof && prof.id, ids.inn, { ...pr, side: 'inside', order: 'small', lead: lead(), tabs: tabs() });
    for (const [k, vs] of edgeIds) { const [kind, r] = k.split('|'); if (ball) tp('edge', `Edge ${kind === 'chamfer' ? 'chamfer' : 'R'}${r}`, ball.id, vs, { profile: kind, a: +r, b: +r, step: 1, allow: 0.5, roughId: prof && prof.id, ramp: 40, cutout: false, through: 0, dir: 'climb', lead: lead(), tabs: tabs() }); else notes.push('add a ball-nose tool for the edge'); }
    tp('profile', word === 'Screw' ? (parts.some((p) => !p.corner) ? 'Panel outsides' : 'Corner outsides') : 'Layer outsides', prof && prof.id, ids.out, { ...pr, side: 'outside', order: 'small', lead: lead(), tabs: tabs() });
    return { vecs, tps, notes };
  }
  // hole sizes of the chosen construction
  const holeSpec = (T = P.t) => (flat() ? { hd: P.panel.thr, t: T, blind: Math.max(1, Math.min(P.panel.pdepth, P.t - 3)), holes: 'screw' } : { hd: P.dowel.d + (P.dowel.clear || 0), t: T, blind: P.dowel.blind });
  function sheetJob(i) {
    const s = N.sheets[i];
    const parts = s.parts.map((p) => ({ name: partName(R.layers[p.k], p), tag: p.tag, outer: p.outer, inner: p.inner, holes: p.holes, edges: p.edges, corner: R.layers[p.k].corner, mill: R.layers[p.k].mill }));
    const { vecs, tps } = jobFromParts(parts, holeSpec(s.t));
    const job = { ...CNC.S.job, jid: window.CNCCLOUD ? CNCCLOUD.newId() : undefined, W: P.sheet.W, H: P.sheet.H, T: s.t, name: `${P.name} – sheet ${i + 1} of ${N.sheets.length}${thicks().length > 1 ? `, ${s.t} mm` : ''}`, stack: P };
    return { job, vecs, tps };
  }
  // every layer as a real shape → the Nesting app (true-shape nesting); its sheets come back with “→ CNC Studio”
  function nestInApp() {
    const spec = holeSpec(), hd = spec.hd, list = [];
    for (const L of R.layers) for (const pc of L.pieces || [L]) {
      const outer = pc.outer.slice().sort((a, b) => STACK.area(b) - STACK.area(a))[0]; if (!outer) continue;
      const mirror = faceDown(L, pc);
      const bb = STACK.bbox([outer]), tf = (q) => [mirror ? bb.x1 - q[0] : q[0] - bb.x0, q[1] - bb.y0];
      for (let i = 0; i < (L.qty || 1); i++) list.push({ thick: thickOf(L), corner: !!L.corner, mill: L.mill || 0, name: `${P.name} ${flat() ? L.name : `L${L.k + 1}${pc.tag || ''}${L.k === R.layers.length - 1 ? ' TOP' : ''}`}${mirror ? ' ↓' : ''}`, shape: outer.map(tf), holes: pc.inner.map((l) => l.map(tf)),
        drills: pc.holes.map((h) => { const q = tf(h.p); return { x: q[0], y: q[1], d: h.d || hd, blind: !!h.blind, dowel: !!h.dowel }; }), edges: pc.tag ? [] : (pc.edges || L.edges || []) });
    }
    const data = { kind: 'parts', at: Date.now(), name: P.name, thick: P.t, sheet: { W: P.sheet.W, H: P.sheet.H }, dowelD: hd, blind: spec.blind, holes: spec.holes, parts: list };
    const sameSite = /(^|\.)dedesbaldai\.lt$/.test(location.hostname) || location.hostname === 'localhost';
    if (sameSite) {
      CNC.S.job.stack = P; try { CNC.persist(); } catch (e) {}
      // open the tab now (still inside the click, so it isn't blocked); the Nesting app waits a few seconds for the parts
      const w = window.open('../nesting/?from=cnc', '_blank');
      const go = () => { if (!w) location.href = '../nesting/?from=cnc'; };
      (window.HANDOFF ? HANDOFF.put('dbNestHandoff', data) : Promise.resolve(localStorage.setItem('dbNestHandoff', JSON.stringify(data))))
        .then(go, (e) => { try { w && w.close(); } catch (x) {} CNC.toast('Could not hand the parts over: ' + (e && e.message || e)); });
    }
    else { const w = window.open('https://app.dedesbaldai.lt/nesting/?from=cnc', '_blank'); if (!w) { CNC.toast('The browser blocked the new tab — open CNC Studio on app.dedesbaldai.lt and try again'); return; } const on = (ev) => { if (ev.data && ev.data.type === 'db-nest-ready' && ev.source === w) { w.postMessage({ type: 'db-nest-handoff', data }, '*'); removeEventListener('message', on); } }; addEventListener('message', on); }
    CNC.toast(`${list.length} parts sent to the Nesting app — true-shape nesting starts there by itself; then “→ CNC Studio” for each sheet`);
  }
  function send() {
    const { job, vecs, tps } = sheetJob(sheetI), S = CNC.S;
    S.bodies = [];
    CNC.snap(); S.job = job; S.vecs = vecs; S.tps = tps; S.dims = []; S.sel = new Set(); S.editing = null; S.step = 'tp';
    dlg.close(); CNC.changed({ now: true }); CNC.renderAll(); CNC.fitView();
    CNC.toast(`Sheet ${sheetI + 1}: ${N.sheets[sheetI].parts.length} ${flat() ? 'parts' : 'layers'} and ${tps.length} toolpaths ready — check them, then Export (Undo brings the body back)`);
  }
  async function saveAll() {
    for (let i = 0; i < N.sheets.length; i++) {
      const j = sheetJob(i), data = JSON.stringify({ app: 'cnc-studio', v: 1, job: { ...j.job, jid: undefined }, vecs: j.vecs, tps: j.tps, tools: CNC.S.tools }, null, 1);
      await CNC.saveFile(`${(P.name || 'stack').replace(/[^\w.-]+/g, '_')}_sheet${i + 1}of${N.sheets.length}.cncjob`, data);
    }
  }

  /* ---------- events ---------- */
  let t0 = 0;
  dlg.addEventListener('input', (e) => {
    const k = e.target.dataset.s; if (!k) return;
    let v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? parseFloat(e.target.value) : e.target.value;
    if (e.target.type === 'number' && !Number.isFinite(v)) return;
    set(P, k, v); clearTimeout(t0); t0 = setTimeout(() => { confirmSend = false; if (e.target.type === 'checkbox') renderSide(); calc(); }, e.target.type === 'checkbox' ? 0 : 250);
  });
  // the radius slider: the number box, panel sizes and 3D view follow while it moves
  dlg.addEventListener('input', (e) => {
    const n = dlg.querySelector('[data-s="panel.R"]'), s = $('stR'); if (!n || !s) return;
    if (e.target === n) { if (+n.value > 0) s.value = n.value; return; }
    if (e.target !== s) return; P.panel.R = +s.value; n.value = s.value; confirmSend = false; clearTimeout(t0); t0 = setTimeout(calc, 30);
  });
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button, input[type=range]'); if (!b) return;
    if (b.id === 'stRback') { P.panel.R = null; renderSide(); calc(); return; }
    if (b.id === 'stClose') { dlg.close(); return; }
    if (b.id === 'stExtrude') { dlg.close(); document.querySelector('[data-cmd="extrude"]') ? document.querySelector('[data-cmd="extrude"]').click() : null; return; }
    if (b.id === 'stEditBody') { CNC.S.job.stack = P; CNC.persist(); dlg.close(); CNC.selectBody(body.id); return; }
    if (b.id === 'stNest') { nestInApp(); return; }
    if (b.dataset.sv) { set(P, b.dataset.sv, b.dataset.sv === 'split' ? STACK.splitN(b.dataset.v) : b.dataset.v); if (b.dataset.sv === 'shape' && b.dataset.v === 'custom' && !custom && selPts) { P.customPts = selPts; custom = selPts; } renderSide(); calc(); return; }
    if (b.dataset.t) { P.t = +b.dataset.t; renderSide(); calc(); return; }
    if (b.dataset.ct) { P.panel.ct = +b.dataset.ct; dlg.querySelector('[data-s="panel.ct"]').value = b.dataset.ct; clearTimeout(t0); calc(); return; }
    if (b.dataset.lf !== undefined) { const k = +b.dataset.lf, L = R.layers.find((x) => x.k === k); P.layerFill = { ...(P.layerFill || {}) }; P.layerFill[k] = L && L.solid ? 'contour' : 'full'; if (!(P.wall > 0)) P.wall = 120; renderSide(); calc(); return; }
    if (b.id === 'stResetLF') { P.layerFill = {}; renderSide(); calc(); return; }
    if (b.id === 'stUseSel') { P.customPts = selPts; custom = selPts; P.shape = 'custom'; P.layerFill = {}; renderSide(); calc(); return; }
    if (b.id === 'stDraw') { CNC.S.job.stack = P; CNC.persist(); dlg.close(); CNC.startStackDraw(); return; }
    if (b.dataset.tab) { tab = b.dataset.tab; renderTabs(); draw(); return; }
    if (b.dataset.sheet) { sheetI = +b.dataset.sheet; confirmSend = false; renderTabs(); renderFoot(); draw(); return; }
    if (b.id === 'stSend') { send(); return; }
    if (b.id === 'stSendNo') { confirmSend = false; renderFoot(); return; }
    if (b.id === 'stSendGo') { send(); return; }
    if (b.id === 'stSaveAll') { saveAll(); return; }
    if (b.id === 'stDxfOpen') { tab = 'layers'; renderTabs(); $('stList').scrollTop = 0; return; }
    if (b.id === 'stDxfGo') { exportDxf(); return; }
    if (b.id === 'stDxfCloud') { exportDxf(true); return; }
    if (b.id === 'stSheetsCloud') { CNCCLOUD.saveSheets(N.sheets.map((_, i) => sheetJob(i))); return; }
    if (b.id === 'stViewReset') { Object.assign(view, { yaw: -0.65, pitch: 0.62, zoom: 1, px: 0, py: 0, explode: 0, upto: null, noTop: false }); $('stExplode').value = 0; $('stNoTop').checked = false; draw(); return; }
    if (b.dataset.dxall !== undefined) { dxfSel = new Set(b.dataset.dxall === '1' ? pieceList().map((x) => x.key) : []); renderTabs(); return; }
    if (b.dataset.dxl !== undefined) { const ks = pieceList().filter((x) => x.L.k === +b.dataset.dxl).map((x) => x.key), on = ks.every((k) => dxfSel.has(k)); ks.forEach((k) => (on ? dxfSel.delete(k) : dxfSel.add(k))); renderTabs(); return; }
    if (b.dataset.dxm) { dxfOpt.mode = b.dataset.dxm; renderTabs(); return; }
  });
  dlg.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'stNoTop') { view.noTop = t.checked; draw(); return; }
    if (t.dataset.s === 'panel.ct') { const v = Math.min(PANELS.CT[1], Math.max(PANELS.CT[0], parseFloat(t.value) || PANELS.DEF.ct)); if (v !== +t.value) CNC.toast(`Corner layers can be ${PANELS.CT.join(' to ')} mm thick`); t.value = P.panel.ct = v; clearTimeout(t0); calc(); return; }
    if (t.dataset.pn) { P.panel.off = { ...(P.panel.off || {}), [t.dataset.pn]: !t.checked }; renderSide(); calc(); return; }
    if (t.dataset.dxk) { t.checked ? dxfSel.add(t.dataset.dxk) : dxfSel.delete(t.dataset.dxk); const sc = $('stList').scrollTop; renderTabs(); $('stList').scrollTop = sc; return; }
    if (t.dataset.s === 'split') { P.split = STACK.splitN(t.value); clearTimeout(t0); renderSide(); calc(); return; }
    if (t.dataset.dxo) { dxfOpt[t.dataset.dxo] = t.checked; return; }
  });
  dlg.addEventListener('input', (e) => { if (e.target.id === 'stExplode') { view.explode = +e.target.value; draw(); } if (e.target.id === 'stUpto') { view.upto = +e.target.value; draw(); } });
  dlg.addEventListener('change', (e) => { if (e.target.id === 'stBody') { const nb = (CNC.S.bodies || []).find((x) => x.id === e.target.value); if (nb && fromBody(nb)) { body = nb; custom = P.customPts; lastN = null; renderSide(); calc(); } } });
  let drag = null;
  dlg.addEventListener('pointerdown', (e) => { if (e.target.id !== 'stCv' || tab !== '3d') return; e.target.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; });
  dlg.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; if (drag.pan) { view.px += dx; view.py += dy; } else { view.yaw += dx * 0.008; view.pitch = Math.max(0.05, Math.min(1.5, view.pitch + dy * 0.006)); } draw(); });
  dlg.addEventListener('pointerup', () => { drag = null; });
  dlg.addEventListener('contextmenu', (e) => { if (e.target.id === 'stCv') e.preventDefault(); });
  dlg.addEventListener('wheel', (e) => { if (e.target.id !== 'stCv' || tab !== '3d') return; e.preventDefault(); view.zoom = Math.max(0.3, Math.min(8, view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); draw(); }, { passive: false });
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  new ResizeObserver(() => draw()).observe(dlg);

  window.STACKUI = { jobFromParts, open, nest: () => nestInApp() };
})();
