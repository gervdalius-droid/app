/* CNC Studio — 3D stack window. Needs window.CNC (from index.html), STACK, ENG. */
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r1 = (v) => Math.round(v * 10) / 10;
  const DEF = { name: 'Coffee table', shape: 'rrect', W: 800, D: 800, R: 80, H: 400, rTop: 30, topKind: 'round', rBot: 30, botKind: 'round', wall: 120, solidTop: 2, solidBot: 0, t: 18, steps: 'out', fill: 'contour', layerFill: {}, side: 'straight', sideAmt: 40, customPts: null, split: 'none', splitStagger: 40,
    dowel: { on: true, d: 8, clear: 0, spacing: 200, edge: 6, blind: 10, inset: 30 }, sheet: { W: 2800, H: 2070, gap: 15, margin: 10, rot: true, mirrorTop: true } };
  let P = null, R = null, N = null, tab = '3d', sheetI = 0, view = { yaw: -0.65, pitch: 0.62, zoom: 1, px: 0, py: 0, explode: 0 }, confirmSend = false, custom = null, selPts = null, lastN = null;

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
    P = JSON.parse(JSON.stringify({ ...DEF, ...old, dowel: { ...DEF.dowel, ...(old.dowel || {}) }, sheet: { ...DEF.sheet, W: S.job.W, H: S.job.H, ...(old.sheet || {}) } }));
    if (!old.fill && old.wall !== undefined) P.fill = old.wall > 0 ? 'contour' : 'full';
    const sel = S.vecs.filter((v) => S.sel.has(v.id) && (v.type !== 'poly' || v.closed));
    selPts = sel.length === 1 ? ENG.vecPts(sel[0]).pts.map((p) => p.slice()) : null;
    if (opts.useSel && selPts) { P.customPts = selPts; P.shape = 'custom'; P.layerFill = {}; }
    custom = P.customPts;
    if (P.shape === 'custom' && !custom) P.shape = 'rrect';
    lastN = null;
    confirmSend = false; sheetI = 0;
    dlg.innerHTML = `<div class="stw"><header><h2>3D stack</h2><span class="hint" style="margin:0">Design a solid, slice it into sheet layers, pin them with dowels, nest them on sheets.</span><span style="flex:1"></span><button class="sm" id="stClose">Close</button></header>
      <aside class="sts" id="stSide"></aside>
      <section class="stm"><div class="stbar"><div class="seg" id="stTabs"><button data-tab="3d">3D model</button><button data-tab="layers">Layers</button><button data-tab="sheets">Sheets</button></div>
        <label class="chk" id="stExp" style="gap:6px">Explode <input type="range" min="0" max="40" value="${view.explode}" id="stExplode" style="width:120px"></label><span style="flex:1"></span><span id="stSheetSel" class="row"></span></div>
        <div class="stview" id="stView"><canvas id="stCv"></canvas><div class="stlist" id="stList" hidden></div><div class="hintv" id="stHint"></div></div>
        <div class="stfoot" id="stFoot"></div></section></div>`;
    renderSide(); calc(); dlg.showModal(); requestAnimationFrame(draw);
  }
  function renderSide() {
    const sel = !!custom;
    const cb = custom ? STACK.bbox([custom]) : null;
    $('stSide').innerHTML = `<section class="card"><h2>Shape from above</h2>
      ${seg('shape', [['rrect', 'Box'], ['ellipse', 'Oval'], ['custom', 'My shape']], P.shape)}
      ${P.shape === 'custom' ? `<p class="hint">${custom ? `Your shape: ${r1(cb.x1 - cb.x0)} × ${r1(cb.y1 - cb.y0)} mm.` : 'No shape yet.'}</p>` : ''}
      <div class="row" style="margin-top:6px"><button class="sm" id="stDraw">${custom ? 'Draw a new shape…' : 'Draw a shape…'}</button>${selPts ? '<button class="sm" id="stUseSel">Use selected shape</button>' : ''}</div>
      <div class="g3" style="margin-top:8px">${P.shape !== 'custom' ? num('W', 'Width X', P.W) + num('D', 'Depth Y', P.D) : ''}${num('H', 'Height', P.H)}${P.shape === 'rrect' ? num('R', 'Corner R', P.R) : ''}</div>
      <label style="margin-top:8px">Name<input type="text" data-s="name" value="${esc(P.name)}"></label></section>
    <section class="card"><h2>Shape from the side</h2>
      ${seg('side', [['straight', 'Straight'], ['taper', 'Tapered'], ['curve', 'Curved']], P.side)}
      ${P.side !== 'straight' ? `<div class="g2" style="margin-top:8px">${num('sideAmt', P.side === 'taper' ? 'Top smaller by' : 'Middle bulges out by', P.sideAmt)}<div></div></div><p class="hint">${P.side === 'taper' ? 'mm all round at the top. Negative = top bigger than the bottom.' : 'mm all round at half height. Negative = a waist (narrower middle).'}</p>` : ''}
      <h3>Edges</h3>
      <div class="g2">${num('rTop', 'Top edge size', P.rTop)}<div><span class="hint" style="display:block;margin:0 0 3px">Top edge</span>${seg('topKind', [['round', 'Round'], ['chamfer', 'Chamfer']], P.topKind)}</div>
      ${num('rBot', 'Bottom edge size', P.rBot)}<div><span class="hint" style="display:block;margin:0 0 3px">Bottom edge</span>${seg('botKind', [['round', 'Round'], ['chamfer', 'Chamfer']], P.botKind)}</div></div>
      <h3>Layer outlines on curves</h3>${seg('steps', [['out', 'Bigger'], ['mid', 'Middle'], ['in', 'Smaller']], P.steps)}<p class="hint">Bigger leaves wood to sand smooth; Smaller gives visible steps.</p></section>
    <section class="card"><h2>Layers: full or contour</h2>
      ${seg('fill', [['contour', 'Contour only'], ['full', 'Full']], P.fill)}
      ${P.fill === 'contour' ? `<div class="g3" style="margin-top:8px">${num('wall', 'Contour width', P.wall, 'min="1"')}${num('solidTop', 'Full layers top', P.solidTop, 'min="0" step="1"')}${num('solidBot', 'Full layers bottom', P.solidBot, 'min="0" step="1"')}</div>` : ''}
      <p class="hint">${P.fill === 'contour' ? 'Contour layers are rings of this width — lighter, less material and glue. ' : ''}Switch any single layer in the <b>Layers</b> tab.${Object.keys(P.layerFill || {}).length ? ` <button class="sm ghost" id="stResetLF">Reset ${Object.keys(P.layerFill).length} layer choice${Object.keys(P.layerFill).length > 1 ? 's' : ''}</button>` : ''}</p></section>
    <section class="card"><h2>Material</h2>
      <div class="g2">${num('t', 'Sheet thickness', P.t, 'min="1"')}<div></div></div>
      <div class="row" style="margin-top:6px">${[12, 15, 16, 18, 22, 25].map((v) => `<button class="sm" data-t="${v}" ${P.t === v ? 'aria-pressed="true" style="background:var(--accent);color:var(--accent-fg);border-color:var(--accent)"' : ''}>${v}</button>`).join('')}</div></section>
    <section class="card"><h2>Dowels</h2>
      <label class="chk"><input type="checkbox" data-s="dowel.on" ${P.dowel.on ? 'checked' : ''}>Dowel holes to align and hold the layers</label>
      ${P.dowel.on ? `<div class="g3" style="margin-top:8px">${num('dowel.d', 'Dowel Ø', P.dowel.d)}${num('dowel.clear', 'Hole extra', P.dowel.clear)}${num('dowel.spacing', 'Spacing', P.dowel.spacing)}${num('dowel.edge', 'Min wall', P.dowel.edge)}${num('dowel.inset', 'In from edge', P.dowel.inset)}${num('dowel.blind', 'Top: blind depth', P.dowel.blind)}</div>
      <p class="hint">Two staggered sets: each dowel joins two layers and the next joint uses the other set, so every joint is pinned. Holes go through, except the top layer: blind from below, so the top stays clean.</p>` : ''}</section>
    <section class="card"><h2>Sheets</h2>
      <div class="g2">${num('sheet.W', 'Sheet X', P.sheet.W)}${num('sheet.H', 'Sheet Y', P.sheet.H)}${num('sheet.gap', 'Gap between parts', P.sheet.gap)}${num('sheet.margin', 'Sheet edge margin', P.sheet.margin)}</div>
      <h3>Cut layers in half (better nesting)</h3><div id="stSplit"></div>
      ${P.split === 'x' || P.split === 'y' ? `<div class="g2" style="margin-top:6px">${num('splitStagger', 'Shift joints by', P.splitStagger)}<div></div></div><p class="hint">The joint moves this much from layer to layer so the joints don't line up.</p>` : P.split === 'alt' ? '<p class="hint">Odd layers are cut left/right, even layers front/back, so every joint is covered by the layers above and below. No dowel holes sit on a joint.</p>' : ''}
      <label class="chk" style="margin-top:6px"><input type="checkbox" data-s="sheet.rot" ${P.sheet.rot ? 'checked' : ''}>Allow turning parts 90°</label>
      <label class="chk" style="margin-top:6px"><input type="checkbox" data-s="sheet.mirrorTop" ${P.sheet.mirrorTop ? 'checked' : ''}>Cut the top layer face down (blind holes on its underside)</label></section>`;
  }
  function calc() {
    const Q = { ...P, pts: custom, shape: P.shape === 'custom' && custom ? 'custom' : P.shape === 'custom' ? 'rrect' : P.shape };
    R = STACK.build(Q);
    if (lastN !== null && R.n !== lastN && Object.keys(P.layerFill || {}).length) { P.layerFill = {}; R = STACK.build(Q); CNC.toast('Layer count changed — single-layer choices were reset'); }
    lastN = R.n;
    N = R.layers.length ? STACK.nest(R.layers, P.sheet) : { sheets: [], fail: [] };
    if (sheetI >= N.sheets.length) sheetI = 0;
    try { CNC.S.job.stack = P; CNC.persist(); } catch (e) {}
    const score = (ns) => ({ n: ns.sheets.length, last: ns.sheets.length ? ns.sheets[ns.sheets.length - 1].use : 0 });
    variants = {}; variants[P.split || 'none'] = score(N);
    for (const m of ['none', 'alt', 'x', 'y']) if (variants[m] === undefined) { const r2 = STACK.build({ ...Q, split: m }); variants[m] = r2.layers.length ? score(STACK.nest(r2.layers, P.sheet)) : { n: 0, last: 0 }; }
    renderSplit(); renderFoot(); renderTabs(); draw();
  }
  let variants = {};
  function renderSplit() {
    const el = $('stSplit'); if (!el) return;
    const opt = [['none', 'Whole layers'], ['alt', 'Halves, alternating'], ['x', 'Halves left + right'], ['y', 'Halves front + back']];
    const key = (v) => v.n + v.last * 0.999, best = Math.min(...Object.values(variants).map(key));
    el.innerHTML = `<div class="g2">${opt.map(([k, l]) => `<button class="sm" data-sv="split" data-v="${k}" style="display:grid;justify-items:start;min-height:48px;text-align:left;white-space:normal;${(P.split || 'none') === k ? 'background:var(--accent);color:var(--accent-fg);border-color:var(--accent)' : ''}">${l}<span style="font-size:12px;opacity:.75">${variants[k].n} sheet${variants[k].n === 1 ? '' : 's'}${variants[k].n > 1 ? `, last ${Math.round(variants[k].last * 100)}% used` : ''}${key(variants[k]) === best ? ' · best' : ''}</span></button>`).join('')}</div>`;
  }
  function tools() {
    const T = CNC.S.tools, hd = P.dowel.d + (P.dowel.clear || 0);
    const prof = T.find((t) => t.id === 'leitz12') || T.find((t) => t.type === 'flat');
    const drill = T.find((t) => t.type === 'drill' && Math.abs(t.d - hd) <= 0.6) || T.filter((t) => t.type === 'flat' && t.d < hd - 0.4).sort((a, b) => b.d - a.d)[0] || T.find((t) => t.type === 'drill');
    return { prof, drill };
  }
  function renderFoot() {
    const tl = tools(), warn = [...R.warn];
    if (N.fail.length) warn.push(`Layer${N.fail.length > 1 ? 's' : ''} ${N.fail.map((k) => k + 1).join(', ')} do${N.fail.length > 1 ? '' : 'es'} not fit on the sheet.`);
    if (tl.prof && P.sheet.gap < tl.prof.d + 1) warn.push(`Gap ${P.sheet.gap} mm is too small for the ${tl.prof.name} — use at least ${tl.prof.d + 2} mm.`);
    if (P.dowel.on && tl.drill && tl.drill.type !== 'drill') warn.push(`No Ø${P.dowel.d} drill in the tool library — holes will be bored with the ${tl.drill.name} in a spiral.`);
    if (P.dowel.on && !tl.drill) warn.push('No tool in the library can make the dowel holes.');
    const dw = R.bom.map((b) => `${b.cnt} × Ø${P.dowel.d}×${b.len} mm`).join(' + ');
    $('stFoot').innerHTML = `<div class="stat"><b>${R.n}</b><span>layers × ${P.t} mm</span></div><div class="stat"><b>${R.H} mm</b><span>height</span></div>
      <div class="stat"><b>${N.sheets.length}</b><span>sheet${N.sheets.length === 1 ? '' : 's'} ${P.sheet.W}×${P.sheet.H}</span></div>
      <div class="stat"><b>${R.bom.reduce((s, b) => s + b.cnt, 0)}</b><span>dowels${dw ? ': ' + esc(dw) : ''}</span></div>
      <span style="flex:1"></span>
      ${N.sheets.length ? (confirmSend ? `<span class="hint" style="margin:0">This replaces the shapes and toolpaths in the current job.</span><button class="pri" id="stSendGo">Replace with sheet ${sheetI + 1}</button><button id="stSendNo">Cancel</button>`
        : `<button id="stSaveAll">Save all sheets as job files</button><button class="pri" id="stSend">Send sheet ${sheetI + 1} to CNC Studio</button>`) : ''}
      ${warn.length ? `<ul class="msgs" style="flex-basis:100%">${warn.slice(0, 3).map((w) => `<li>${esc(w)}</li>`).join('')}${warn.length > 3 ? `<li><details><summary style="cursor:pointer">${warn.length - 3} more</summary>${warn.slice(3).map((w) => `<div>${esc(w)}</div>`).join('')}</details></li>` : ''}</ul>` : ''}`;
  }
  function renderTabs() {
    document.querySelectorAll('#stTabs [data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab));
    $('stExp').style.display = tab === '3d' ? '' : 'none';
    $('stSheetSel').innerHTML = tab === 'sheets' ? N.sheets.map((s, i) => `<button class="sm" data-sheet="${i}" style="${i === sheetI ? 'background:var(--accent);color:var(--accent-fg);border-color:var(--accent)' : ''}">Sheet ${i + 1} · ${s.parts.length} · ${Math.round(s.use * 100)}%</button>`).join('') : '';
    const list = $('stList'); list.hidden = tab !== 'layers'; $('stCv').style.display = tab === 'layers' ? 'none' : '';
    $('stHint').textContent = tab === '3d' ? 'Drag to turn · wheel to zoom · right-drag to pan' : tab === 'sheets' ? 'Numbers = layer (1 = bottom). TOP is cut face down.' : '';
    if (tab === 'layers') {
      const where = {}; N.sheets.forEach((s, i) => s.parts.forEach((p) => (where[p.k] = i + 1)));
      list.innerHTML = `<table><thead><tr><th>Layer</th><th>Height</th><th>Outline</th><th>Type (click to switch)</th><th>Dowel holes</th><th>Sheet</th><th></th></tr></thead><tbody>${R.layers.slice().reverse().map((L) => {
        const b = STACK.bbox(L.outer), th = L.holes.filter((h) => !h.blind).length, bl = L.holes.length - th;
        return `<tr><td><b>${L.k + 1}</b>${L.k === R.layers.length - 1 ? ' top' : L.k === 0 ? ' bottom' : ''}</td><td>${r1(L.z0)}–${r1(L.z1)}</td><td>${r1(b.x1 - b.x0)} × ${r1(b.y1 - b.y0)}${L.inset > 0.05 ? ` <span class="hint">(−${r1(L.inset)})</span>` : ''}</td><td><button class="sm" data-lf="${L.k}" style="${L.forced ? 'border-color:var(--accent)' : ''}">${L.solid ? 'Full' : 'Contour'}</button>${L.pieces ? ` <span class="hint">· ${L.pieces.length} pieces</span>` : ''}</td><td>${th ? th + ' through' : ''}${bl ? (th ? ' + ' : '') + bl + ' blind' : ''}</td><td>${where[L.k] || '—'}</td><td>${L.k === R.layers.length - 1 && P.sheet.mirrorTop && bl ? 'cut face down' : ''}</td></tr>`;
      }).join('')}</tbody></table>`;
    }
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
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch), bb = R.bb, cx0 = (bb.x0 + bb.x1) / 2, cy0 = (bb.y0 + bb.y1) / 2;
    const Hs = R.H + view.explode * (R.layers.length - 1), ext = Math.max(Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0) / 2, Hs * 0.8) + 20;
    const sc = (Math.min(w, h) / (2.3 * ext)) * view.zoom, ox = w / 2 + view.px, oy = h / 2 + view.py + Hs * sp * sc * 0.35;
    const pr = (x, y, z) => { x -= cx0; y -= cy0; const X = x * cy - y * sy, Y = x * sy + y * cy; return [ox + X * sc, oy + (-(Y * cp) - z * sp) * sc, Y]; };
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    const top = dark ? [176, 152, 118] : [222, 200, 164], side = dark ? [120, 98, 72] : [190, 160, 120];
    const shade = (c, k) => `rgb(${c.map((v) => Math.round(v * k)).join(',')})`;
    const L3 = [0.5, -0.8];
    R.layers.forEach((L, i) => {
      const z0 = L.z0 + i * view.explode, z1 = z0 + (L.z1 - L.z0);
      for (const pc of L.pieces || [L]) drawPiece(pc, i, z0, z1);
    });
    function drawPiece(L, i, z0, z1) {
      const walls = [];
      // outer loops counter-clockwise, ring holes clockwise: the right-hand normal then points out of the material
      for (const pts of [...L.outer.map((l) => (STACK.area(l) < 0 ? l.slice().reverse() : l)), ...L.inner.map((l) => (STACK.area(l) > 0 ? l.slice().reverse() : l))]) {
        for (let j = 0; j < pts.length; j++) {
          const a = pts[j], b = pts[(j + 1) % pts.length], nx = b[1] - a[1], ny = -(b[0] - a[0]), nl = Math.hypot(nx, ny) || 1;
          const nyR = (nx * sy + ny * cy) / nl; if (nyR >= 0) continue;
          const k = 0.72 + 0.28 * Math.max(0, (nx * L3[0] + ny * L3[1]) / nl);
          const A = pr(a[0], a[1], z0), B = pr(b[0], b[1], z0);
          walls.push({ d: (A[2] + B[2]) / 2, q: [A, B, pr(b[0], b[1], z1), pr(a[0], a[1], z1)], k });
        }
      }
      walls.sort((p, q) => q.d - p.d);
      for (const wl of walls) { g.beginPath(); wl.q.forEach((p, n) => (n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = shade(side, wl.k); g.fill(); g.strokeStyle = shade(side, wl.k * 0.98); g.lineWidth = 0.6; g.stroke(); }
      // top face with ring hole and dowel holes
      g.beginPath();
      for (const loop of [...L.outer, ...L.inner]) { loop.forEach((p, n) => { const q = pr(p[0], p[1], z1); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); }
      const showHoles = view.explode > 4 || i === R.layers.length - 1;
      if (showHoles) for (const hl of L.holes) if (!hl.blind) { for (let n = 0; n <= 16; n++) { const a = (n / 16) * Math.PI * 2, q = pr(hl.p[0] + hl.r * Math.cos(a), hl.p[1] + hl.r * Math.sin(a), z1); n ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.closePath(); }
      g.fillStyle = shade(top, 1); g.fill('evenodd');
      g.strokeStyle = shade(side, 0.75); g.lineWidth = 0.8; g.stroke();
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
      g.fillStyle = p.k === top ? '#f3d9b8' : '#efe3cf'; g.fill('evenodd'); g.strokeStyle = '#2f2a24'; g.lineWidth = 1; g.stroke();
      for (const hl of p.holes) { g.beginPath(); g.arc(X(hl.p[0]), Y(hl.p[1]), Math.max(1.5, hl.r * sc), 0, Math.PI * 2); g.fillStyle = hl.blind ? cssVar('--win') : cssVar('--hot'); g.fill(); }
      const bb = STACK.bbox(p.outer), cx = X((bb.x0 + bb.x1) / 2), cyy = Y(bb.y0) - Math.min(26, (bb.y1 - bb.y0) * sc * 0.12) - 4;
      const lab = `${p.k + 1}${p.tag || ''}${p.k === top ? ' TOP' : ''}${p.mirror ? ' ↓' : ''}`;
      g.font = `600 ${Math.max(11, Math.min(20, (bb.x1 - bb.x0) * sc * 0.08))}px ${cssVar('--ui') || 'sans-serif'}`; g.textAlign = 'center'; g.fillStyle = '#2f2a24'; g.fillText(lab, cx, cyy); g.textAlign = 'left';
    }
  }

  /* ---------- send / save ---------- */
  function sheetJob(i) {
    const s = N.sheets[i], uid = CNC.uid, vecs = [], ids = { out: [], inn: [], thr: [], bl: [] }, hd = P.dowel.d + (P.dowel.clear || 0);
    const poly = (pts, layer) => ({ id: uid(), type: 'poly', pts: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), b: pts.map(() => 0), closed: true, layer });
    for (const p of s.parts) {
      for (const l of p.outer) { const v = poly(STACK.area(l) < 0 ? l.slice().reverse() : l, 'STACK outside'); v.part = `${p.k + 1}${p.tag || ''}`; vecs.push(v); ids.out.push(v.id); }
      for (const l of p.inner) { const v = poly(STACK.area(l) < 0 ? l.slice().reverse() : l, 'STACK inside'); v.part = `${p.k + 1}${p.tag || ''}`; vecs.push(v); ids.inn.push(v.id); }
      for (const hl of p.holes) { const v = { id: uid(), type: 'circle', cx: hl.p[0], cy: hl.p[1], r: hd / 2, layer: hl.blind ? `DOWEL Ø${hd} blind` : `DOWEL Ø${hd} through`, part: `${p.k + 1}${p.tag || ''}` }; vecs.push(v); (hl.blind ? ids.bl : ids.thr).push(v.id); }
    }
    const tl = tools(), tps = [];
    const tp = (kind, name, toolId, vecIds, p) => vecIds.length && toolId && tps.push({ id: uid(), kind, name, toolId, vecIds, p });
    tp('drill', `Dowel holes Ø${hd} through`, tl.drill && tl.drill.id, ids.thr, { depth: P.t + 0.5, start: 0, peck: tl.drill && tl.drill.type === 'drill' ? 6 : 2, dir: 'climb' });
    tp('drill', `Dowel holes Ø${hd} blind ${Math.min(P.dowel.blind, P.t - 3)} mm`, tl.drill && tl.drill.id, ids.bl, { depth: Math.min(P.dowel.blind, P.t - 3), start: 0, peck: tl.drill && tl.drill.type === 'drill' ? 6 : 2, dir: 'climb' });
    const prof = { depth: P.t, start: 0, ramp: 30, dir: 'climb', allow: 0, lead: { on: true, len: 10, rad: 50 }, tabs: { on: false, n: 4, len: 8, h: 3 } };
    tp('profile', 'Ring insides', tl.prof && tl.prof.id, ids.inn, { ...prof, side: 'inside', order: 'small' });
    tp('profile', 'Layer outsides', tl.prof && tl.prof.id, ids.out, { ...prof, side: 'outside', order: 'small' });
    const job = { ...CNC.S.job, W: P.sheet.W, H: P.sheet.H, T: P.t, name: `${P.name} – sheet ${i + 1} of ${N.sheets.length}`, stack: P };
    return { job, vecs, tps };
  }
  function send() {
    const { job, vecs, tps } = sheetJob(sheetI), S = CNC.S;
    CNC.snap(); S.job = job; S.vecs = vecs; S.tps = tps; S.dims = []; S.sel = new Set(); S.editing = null; S.step = 'tp';
    dlg.close(); CNC.changed({ now: true }); CNC.renderAll(); CNC.fitView();
    CNC.toast(`Sheet ${sheetI + 1}: ${N.sheets[sheetI].parts.length} layers and ${tps.length} toolpaths ready — check them, then Export`);
  }
  async function saveAll() {
    for (let i = 0; i < N.sheets.length; i++) {
      const j = sheetJob(i), data = JSON.stringify({ app: 'cnc-studio', v: 1, job: j.job, vecs: j.vecs, tps: j.tps, tools: CNC.S.tools }, null, 1);
      await CNC.saveFile(`${(P.name || 'stack').replace(/[^\w.-]+/g, '_')}_sheet${i + 1}of${N.sheets.length}.cncjob`, data);
    }
  }

  /* ---------- events ---------- */
  let t0 = 0;
  dlg.addEventListener('input', (e) => {
    const k = e.target.dataset.s; if (!k) return;
    let v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? parseFloat(e.target.value) : e.target.value;
    if (e.target.type === 'number' && !Number.isFinite(v)) return;
    set(P, k, v); clearTimeout(t0); t0 = setTimeout(() => { confirmSend = false; calc(); if (e.target.type === 'checkbox') renderSide(); }, e.target.type === 'checkbox' ? 0 : 250);
  });
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button, input[type=range]'); if (!b) return;
    if (b.id === 'stClose') { dlg.close(); return; }
    if (b.dataset.sv) { set(P, b.dataset.sv, b.dataset.v); if (b.dataset.sv === 'shape' && b.dataset.v === 'custom' && !custom && selPts) { P.customPts = selPts; custom = selPts; } renderSide(); calc(); return; }
    if (b.dataset.t) { P.t = +b.dataset.t; renderSide(); calc(); return; }
    if (b.dataset.lf !== undefined) { const k = +b.dataset.lf, L = R.layers.find((x) => x.k === k); P.layerFill = { ...(P.layerFill || {}) }; P.layerFill[k] = L && L.solid ? 'contour' : 'full'; if (!(P.wall > 0)) P.wall = 120; renderSide(); calc(); return; }
    if (b.id === 'stResetLF') { P.layerFill = {}; renderSide(); calc(); return; }
    if (b.id === 'stUseSel') { P.customPts = selPts; custom = selPts; P.shape = 'custom'; P.layerFill = {}; renderSide(); calc(); return; }
    if (b.id === 'stDraw') { CNC.S.job.stack = P; CNC.persist(); dlg.close(); CNC.startStackDraw(); return; }
    if (b.dataset.tab) { tab = b.dataset.tab; renderTabs(); draw(); return; }
    if (b.dataset.sheet) { sheetI = +b.dataset.sheet; confirmSend = false; renderTabs(); renderFoot(); draw(); return; }
    if (b.id === 'stSend') { confirmSend = true; renderFoot(); return; }
    if (b.id === 'stSendNo') { confirmSend = false; renderFoot(); return; }
    if (b.id === 'stSendGo') { send(); return; }
    if (b.id === 'stSaveAll') { saveAll(); return; }
  });
  dlg.addEventListener('input', (e) => { if (e.target.id === 'stExplode') { view.explode = +e.target.value; draw(); } });
  let drag = null;
  dlg.addEventListener('pointerdown', (e) => { if (e.target.id !== 'stCv' || tab !== '3d') return; e.target.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; });
  dlg.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; if (drag.pan) { view.px += dx; view.py += dy; } else { view.yaw += dx * 0.008; view.pitch = Math.max(0.05, Math.min(1.5, view.pitch + dy * 0.006)); } draw(); });
  dlg.addEventListener('pointerup', () => { drag = null; });
  dlg.addEventListener('contextmenu', (e) => { if (e.target.id === 'stCv') e.preventDefault(); });
  dlg.addEventListener('wheel', (e) => { if (e.target.id !== 'stCv' || tab !== '3d') return; e.preventDefault(); view.zoom = Math.max(0.3, Math.min(8, view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); draw(); }, { passive: false });
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  new ResizeObserver(() => draw()).observe(dlg);

  window.STACKUI = { open };
})();
