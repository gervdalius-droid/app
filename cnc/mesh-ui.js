/* mesh-ui.js — "3D part → toolpaths": open an STL/OBJ (e.g. exported from SolidCraft), see what the
   router will cut from the top, and add the shapes and toolpaths to the job. Uses MESH (mesh.js) and
   the CNC Studio API (window.CNC). */
(function () {
  const CNC = window.CNC, M = window.MESH, $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (v) => String(Math.round(v * 10) / 10), f2 = (v) => String(Math.round(v * 100) / 100);
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  const css = document.createElement('style');
  css.textContent = `
  #dlgMesh{width:min(1100px,96vw)}
  #dlgMesh header{display:flex;align-items:baseline;gap:10px;padding:10px 14px;border-bottom:1px solid var(--line)}
  #dlgMesh header h2{margin:0;font-size:14px}
  #dlgMesh header .grow{flex:1}
  #dlgMesh .mgrid{display:grid;grid-template-columns:minmax(0,1fr) 360px;min-height:min(560px,70vh)}
  #dlgMesh .mview{position:relative;background:var(--canvas);border-right:1px solid var(--line)}
  #dlgMesh .mview canvas{position:absolute;inset:0;width:100%;height:100%}
  #dlgMesh .mside{overflow:auto;max-height:76vh}
  #dlgMesh .feat{display:grid;grid-template-columns:14px minmax(0,1fr);gap:2px 8px;align-items:start;font-size:12px;margin:0 0 8px}
  #dlgMesh .feat i{width:12px;height:12px;border-radius:2px;margin-top:2px;border:1px solid var(--line)}
  #dlgMesh .feat b{font-weight:600}
  #dlgMesh .feat small{grid-column:2;color:var(--muted)}
  #dlgMesh .feat select{grid-column:2;height:26px;margin-top:2px}
  #dlgMesh footer{display:flex;gap:8px;align-items:center;padding:10px 14px;border-top:1px solid var(--line)}
  #dlgMesh footer .grow{flex:1}
  @media (max-width:860px){#dlgMesh .mgrid{grid-template-columns:1fr}#dlgMesh .mview{height:300px;border-right:0;border-bottom:1px solid var(--line)}}`;
  document.head.appendChild(css);
  const dlg = document.createElement('dialog'); dlg.id = 'dlgMesh'; dlg.setAttribute('aria-label', '3D part to toolpaths');
  document.body.appendChild(dlg);

  let file = null, raw = null, R = null, err = '';
  const o = { up: 'auto', flip: false, rot: false, unit: 1, setT: true, makeTp: true, mode: 'add', profId: '', pockId: '' };

  function analyse() {
    err = ''; R = null;
    try { const O = M.orient(raw, o); R = M.analyse(O.tris); R.size = O.size; R.up = O.up; }
    catch (e) { err = e.message || String(e); }
  }
  // lay the long side of the part along the long side of the sheet
  function fitSheet() { const J = CNC.S.job; if (R && R.size && (R.size[1] > R.size[0] + 0.01) === (J.W > J.H)) { o.rot = !o.rot; analyse(); } }
  const tools = () => CNC.S.tools;
  const flats = () => tools().filter((t) => t.type !== 'drill' && t.type !== 'vbit' && t.type !== 'ball');
  const toolOf = (id) => tools().find((t) => t.id === id);
  const drillFor = (d) => tools().find((t) => t.type === 'drill' && Math.abs(t.d - d) < 0.06);
  function defaults() {
    const F = flats().sort((a, b) => b.d - a.d);
    if (!toolOf(o.profId)) o.profId = (F[0] || tools()[0] || {}).id;
    if (!toolOf(o.pockId)) o.pockId = (F.find((t) => t.d <= 12) || F[0] || tools()[0] || {}).id;
  }
  // what will be made, part by part
  function plan() {
    const holes = { drill: new Map(), cut: [] }, pockets = new Map(), small = [], prof = toolOf(o.profId);
    R.parts.forEach((p, k) => {
      for (const h of p.holes) {
        const c = M.asCircle(h), dr = c && drillFor(c.r * 2);
        if (dr) { if (!holes.drill.has(dr.id)) holes.drill.set(dr.id, []); holes.drill.get(dr.id).push({ k, c }); }
        else { holes.cut.push({ k, h, c }); if (prof && (c ? c.r * 2 : minWidth(h)) < prof.d + 0.01) small.push(c ? `Ø${f2(c.r * 2)}` : 'a cut-out'); }
      }
      for (const l of p.pockets) { const key = l.depth + '|' + l.start; if (!pockets.has(key)) pockets.set(key, { depth: l.depth, start: l.start, loops: [] }); pockets.get(key).loops.push(...l.loops.map((q) => ({ k, q }))); }
    });
    return { holes, pockets: [...pockets.values()].sort((a, b) => a.depth - b.depth), small };
  }
  const minWidth = (h) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of h) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } return Math.min(x1 - x0, y1 - y0); };

  function render() {
    const J = CNC.S.job;
    let body = '';
    if (err || !R) body = `<div class="card"><ul class="msgs"><li class="bad">${esc(err || 'Could not read the file')}</li></ul></div>`;
    else {
      defaults();
      const P = plan(), nH = [...P.holes.drill.values()].reduce((a, b) => a + b.length, 0) + P.holes.cut.length;
      const fit = R.size[0] <= J.W - 30 && R.size[1] <= J.H - 30;
      const warn = [...R.warnings];
      if (!fit) warn.unshift(`The part (${f1(R.size[0])} × ${f1(R.size[1])} mm) is bigger than the sheet (${J.W} × ${J.H}) with a 15 mm margin.`);
      if (P.small.length) warn.push(`${P.small.slice(0, 4).join(', ')}${P.small.length > 4 ? '…' : ''} is smaller than the ${esc(toolOf(o.profId).name)} — pick a smaller outline tool, or add a drill of that size in the Tool library.`);
      if (R.size[2] < 1 || R.size[0] > 20000) warn.push('The size looks wrong — check the units (mm or inch).');
      const tsel = (k, id) => `<select data-mk="${k}" aria-label="Tool">${tools().map((t) => `<option value="${t.id}" ${t.id === id ? 'selected' : ''}>${esc(t.name)} (T${t.number})</option>`).join('')}</select>`;
      body = `
      <section class="card"><h2>Which way up</h2>
        <div class="seg" style="display:flex">${[['auto', 'Auto'], ['x', 'X up'], ['y', 'Y up'], ['z', 'Z up']].map(([v, l]) => `<button data-up="${v}" aria-pressed="${o.up === v}">${l}</button>`).join('')}</div>
        <div class="row" style="margin-top:6px"><label class="chk"><input type="checkbox" data-mo="flip" ${o.flip ? 'checked' : ''}>Turn over</label><label class="chk"><input type="checkbox" data-mo="rot" ${o.rot ? 'checked' : ''}>Turn 90°</label><span class="grow"></span>
          <div class="seg">${[[1, 'mm'], [25.4, 'inch'], [1000, 'm']].map(([v, l]) => `<button data-unit="${v}" aria-pressed="${o.unit === v}">${l}</button>`).join('')}</div></div>
        <p class="hint">Auto stands the thinnest side upright. ${esc(R.up.toUpperCase())} of the file is up now.</p></section>
      <section class="card"><h2>Found <em>${f1(R.size[0])} × ${f1(R.size[1])} × ${f1(R.T)} mm</em></h2>
        <div class="feat"><i style="background:var(--board)"></i><b>${R.parts.length} part${R.parts.length === 1 ? '' : 's'} — outline cut through ${f1(R.T)} mm</b>${tsel('profId', o.profId)}</div>
        ${nH ? `<div class="feat"><i style="background:var(--canvas)"></i><b>${nH} through hole${nH === 1 ? '' : 's'} / cut-out${nH === 1 ? '' : 's'}</b>
          ${[...P.holes.drill.entries()].map(([id, a]) => `<small>${a.length} × Ø${f2(a[0].c.r * 2)} → drilled with ${esc(toolOf(id).name)}</small>`).join('')}
          ${P.holes.cut.length ? `<small>${P.holes.cut.length} cut along the inside with the outline tool</small>` : ''}</div>` : ''}
        ${P.pockets.map((l, i) => `<div class="feat"><i style="background:${pocketCol(i, P.pockets.length)}"></i><b>Pocket ${f2(l.depth)} mm deep${l.start ? ` (from ${f2(l.start)})` : ''}</b><small>${areas(l.loops)} area${areas(l.loops) === 1 ? '' : 's'}</small></div>`).join('')}
        ${P.pockets.length ? `<div class="feat"><i style="visibility:hidden"></i><small style="margin-top:2px">Pocket tool</small>${tsel('pockId', o.pockId)}</div>` : ''}
        ${!nH && !P.pockets.length ? '<p class="hint">No holes or pockets — just the outline.</p>' : ''}
      </section>
      ${warn.length ? `<section class="card"><h2>Check</h2><ul class="msgs">${warn.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></section>` : ''}
      <section class="card"><h2>Add to the job</h2>
        <label class="chk"><input type="checkbox" data-mo="setT" ${o.setT ? 'checked' : ''}>Material thickness ${f1(R.T)} mm ${Math.abs(J.T - R.T) > 0.01 ? `<span class="hint" style="margin:0">(the job says ${J.T})</span>` : ''}</label>
        <label class="chk" style="margin-top:4px"><input type="checkbox" data-mo="makeTp" ${o.makeTp ? 'checked' : ''}>Make the toolpaths too</label>
        <div class="seg" style="display:flex;margin-top:8px"><button data-mode="add" aria-pressed="${o.mode === 'add'}">Add to what's there</button><button data-mode="replace" aria-pressed="${o.mode === 'replace'}">Replace the job</button></div>
      </section>`;
    }
    dlg.innerHTML = `<header><h2>3D part → toolpaths</h2><span class="hint" style="margin:0">${esc(file)}${R ? ` · ${R.tris.toLocaleString()} triangles` : ''}</span><span class="grow"></span><button data-x>Close</button></header>
      <div class="mgrid"><div class="mview"><canvas id="meshCv" aria-label="Top view of what will be cut"></canvas></div><div class="mside">${body}</div></div>
      <footer><span class="hint" style="margin:0">Cut from the top: pockets first, then holes, then the outline.</span><span class="grow"></span><button data-x>Cancel</button><button class="primary" id="meshGo" ${R && R.parts.length ? '' : 'disabled'}>Add to job</button></footer>`;
    requestAnimationFrame(drawPreview);
  }
  const areas = (loops) => loops.filter((x) => M_area(x.q) > 0).length || loops.length;
  const M_area = (pts) => { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  function pocketCol(i, n) { const a = cssVar('--accent') || '#9c5a14'; return `color-mix(in srgb, ${a} ${Math.round(25 + (55 * (i + 1)) / Math.max(1, n))}%, var(--board))`; }

  function drawPreview() {
    const cv = $('meshCv'); if (!cv || !R) return;
    const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const pad = 28, s = Math.min((w - 2 * pad) / Math.max(1, R.size[0]), (h - 2 * pad) / Math.max(1, R.size[1])), ox = (w - R.size[0] * s) / 2, oy = (h + R.size[1] * s) / 2;
    const X = (x) => ox + x * s, Y = (y) => oy - y * s;
    const path = (loops) => { g.beginPath(); for (const l of loops) { l.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); } };
    const col = (n) => { const p = document.createElement('i'); p.style.color = n; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const board = col('var(--board)'), fg = col('var(--fg)'), mute = col('var(--muted)'), meas = col('var(--measure)');
    const P = plan();
    for (const p of R.parts) { path([p.outer, ...p.holes]); g.fillStyle = board; g.fill('evenodd'); }
    P.pockets.forEach((l, i) => { path(l.loops.map((x) => x.q)); g.fillStyle = col(pocketCol(i, P.pockets.length)); g.fill('evenodd'); g.strokeStyle = mute; g.lineWidth = 1; g.stroke(); });
    g.strokeStyle = fg; g.lineWidth = 1.5; for (const p of R.parts) { path([p.outer, ...p.holes]); g.stroke(); }
    // depth labels
    g.font = '600 11px ' + (cssVar('--mono') || 'monospace'); g.textAlign = 'center'; g.textBaseline = 'middle';
    P.pockets.forEach((l) => { for (const x of l.loops) { if (M_area(x.q) <= 0) continue; let cx = 0, cy = 0; for (const p of x.q) { cx += p[0]; cy += p[1]; } cx /= x.q.length; cy /= x.q.length; const t = `−${f2(l.depth)}`, tw = g.measureText(t).width; g.fillStyle = col('var(--panel)'); g.fillRect(X(cx) - tw / 2 - 3, Y(cy) - 8, tw + 6, 16); g.fillStyle = meas; g.fillText(t, X(cx), Y(cy)); } });
    // overall size
    g.fillStyle = mute; g.font = '11px ' + (cssVar('--mono') || 'monospace'); g.fillText(`${f1(R.size[0])} mm`, X(R.size[0] / 2), Y(0) + 14);
    g.save(); g.translate(X(0) - 14, Y(R.size[1] / 2)); g.rotate(-Math.PI / 2); g.fillText(`${f1(R.size[1])} mm`, 0, 0); g.restore();
  }

  /* ---------- into the job ---------- */
  function apply() {
    const S = CNC.S, J = S.job, uid = CNC.uid, P = plan(), T = R.T, vecs = [], tps = [];
    const dx = 15, dy = 15, R3 = (v) => Math.round(v * 1000) / 1000;
    const loopVec = (pts, layer, part) => { const c = M.asCircle(pts); return c ? { id: uid(), type: 'circle', cx: R3(c.cx + dx), cy: R3(c.cy + dy), r: c.r, layer, part } : { id: uid(), type: 'poly', pts: pts.map((p) => [R3(p[0] + dx), R3(p[1] + dy)]), b: pts.map(() => 0), closed: true, layer, part }; };
    const pn = (k) => (R.parts.length > 1 ? `P${k + 1}` : undefined);
    const ids = { out: [], cut: [], drill: new Map(), pock: [] };
    R.parts.forEach((p, k) => { const v = loopVec(p.outer, '3D outline', pn(k)); vecs.push(v); ids.out.push(v.id); });
    for (const [tid, a] of P.holes.drill) { ids.drill.set(tid, []); for (const x of a) { const v = { id: uid(), type: 'circle', cx: R3(x.c.cx + dx), cy: R3(x.c.cy + dy), r: x.c.r, layer: `3D holes Ø${f2(x.c.r * 2)}`, part: pn(x.k) }; vecs.push(v); ids.drill.get(tid).push(v.id); } }
    for (const x of P.holes.cut) { const v = loopVec(x.h, '3D cut-outs', pn(x.k)); vecs.push(v); ids.cut.push(v.id); }
    for (const l of P.pockets) { const vs = l.loops.map((x) => loopVec(x.q, `3D pocket ${f2(l.depth)}`, pn(x.k))); vecs.push(...vs); ids.pock.push({ l, vs: vs.map((v) => v.id) }); }
    if (o.makeTp) {
      const tp = (kind, name, toolId, vecIds, p) => vecIds.length && toolId && tps.push({ id: uid(), kind, name, toolId, vecIds, p });
      const lead = { on: true, len: 10, rad: 50 }, tabs = { on: false, n: 4, len: 8, h: 3 };
      for (const x of ids.pock) tp('pocket', `Pocket ${f2(x.l.depth)} mm${x.l.start ? ` (from ${f2(x.l.start)})` : ''}`, o.pockId, x.vs, { depth: x.l.depth, start: x.l.start, ramp: 30, dir: 'climb', allow: 0 });
      for (const [tid, vs] of ids.drill) { const t = toolOf(tid); tp('drill', `Holes Ø${f2(t.d)} through`, tid, vs, { depth: R3(T + 0.5), start: 0, peck: 6, dir: 'climb' }); }
      tp('profile', 'Cut-outs', o.profId, ids.cut, { side: 'inside', depth: T, start: 0, ramp: 30, dir: 'climb', order: 'small', allow: 0, lead: { ...lead }, tabs: { ...tabs } });
      tp('profile', 'Outline', o.profId, ids.out, { side: 'outside', depth: T, start: 0, ramp: 30, dir: 'climb', order: 'small', allow: 0, lead: { ...lead }, tabs: { ...tabs } });
    }
    CNC.snap();
    if (o.mode === 'replace') { S.vecs = []; S.tps = []; S.dims = []; }
    if (o.setT) J.T = T;
    if (o.mode === 'replace' || J.name === 'New job') J.name = file.replace(/\.(stl|obj)$/i, '');
    S.vecs.push(...vecs); S.tps.push(...tps); S.sel = new Set(); S.editing = null; S.step = o.makeTp ? 'tp' : 'vec';
    dlg.close(); CNC.changed({ now: true }); CNC.renderAll(); CNC.fitView();
    CNC.toast(`${R.parts.length} part${R.parts.length === 1 ? '' : 's'}: ${vecs.length} shapes${o.makeTp ? ` and ${tps.length} toolpaths` : ''} added — check them, then Export`);
  }

  /* ---------- events ---------- */
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button, input[type=checkbox]'); if (!b) return;
    const d = b.dataset;
    if (d.x !== undefined) { dlg.close(); return; }
    if (b.id === 'meshGo') { apply(); return; }
    if (d.up) { o.up = d.up; o.rot = false; analyse(); fitSheet(); render(); return; }
    if (d.unit) { o.unit = +d.unit; analyse(); render(); return; }
    if (d.mode) { o.mode = d.mode; render(); return; }
    if (d.mo) { o[d.mo] = b.checked; if (d.mo === 'flip' || d.mo === 'rot') analyse(); render(); }
  });
  dlg.addEventListener('change', (e) => { const k = e.target.dataset.mk; if (k) { o[k] = e.target.value; render(); } });
  new ResizeObserver(() => dlg.open && drawPreview()).observe(dlg);

  window.MESHUI = {
    async open(f) {
      file = f.name;
      try { raw = M.parse(await f.arrayBuffer(), f.name); } catch (e) { raw = null; err = e.message; }
      o.up = 'auto'; o.flip = false; o.rot = false; o.unit = 1; o.mode = CNC.S.vecs.length ? 'add' : 'replace';
      if (raw) { analyse(); if (R && R.size && Math.max(...R.size) < 3) { o.unit = 1000; analyse(); } fitSheet(); } // a file in metres
      render(); dlg.showModal();
    }
  };
})();
