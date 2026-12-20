/* =====================================================================
   Dėdės Baldai · offer — STEP cabinets with their own boards everywhere
   ---------------------------------------------------------------------
   A cabinet from a STEP carries its exact geometry (c.bld.geo = { def, r } from step-cab.js): the
   cabinet's front picture, its 3-D card, the Baldai views (front / plan / 3-D) draw those boards in
   their places, the cabinets stand where the model has them, and DBStepViews.drawings() makes the
   drawings PDF in the browser with the Builder's drawing code (step-drawlib.js, as the PC program).
   Material looks: per model material name (the SolidWorks / panels.txt code) a colour or a photo
   (S.looks), and the price-list material linked to that name — for every panel with it.
   Install: <script src="look.js"> <script src="step-cab.js"> before, <script src="step-views.js"> after
   step-module.js.
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const qa = v => JSON.stringify(String(v == null ? '' : v)).replace(/"/g, '&quot;');
  const clone = o => JSON.parse(JSON.stringify(o));
  const nkey = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const toast = m => { if (typeof root.toast === 'function') root.toast(m); };
  const geoOf = c => { const G = (c && c.bld && c.bld.step && c.bld.geo && c.bld.geo.r && c.bld.geo.def) ? c.bld.geo : null;
    if (G && G.def._D > 0) {   // imported on 7–8 Dec: the gap behind the cabinet was put in its depth — now it is the layout's gap, the cabinet its own depth
      const gap = Math.round((+G.def.D - +G.def._D) * 10) / 10; G.def.D = G.def._D; delete G.def._D;
      const it = typeof S !== 'undefined' && S && S.layout && S.layout.items && S.layout.items[c.id]; if (it && gap > 0 && !(+it.gap > 0)) it.gap = gap; }
    return G; };
  const hasS = () => typeof S !== 'undefined' && S;
  const stepCabs = () => (hasS() && S.cabinets || []).filter(c => geoOf(c));
  const byId = id => (hasS() && S.cabinets || []).find(c => c.id === id);
  const API = {};

  function defOf(c) {
    const G = geoOf(c), d = clone(G.def); d.id = c.id; d.name = c.name || d.name;
    if (c.hang != null) d.hang = !!c.hang;
    if (G.loose && G.loose.length) d.stepLoose = clone(G.loose);
    return d;
  }
  /* the model's loose boards by this cabinet (wall panel, fillers, imitation fronts, covers) as "side panels": every room view
     (front, plan, 3-D, the realistic picture) and the drawings' room sheets draw DBEngine.sidePanels(c) in the cabinet's place */
  function looseOf(c) {
    const L = (c && c.stepLoose) || ((G => G && G.loose)(geoOf(c && c.id != null ? byId(c.id) : null))) || [];
    return L.map(q => ({ side: 'X', loose: true, name: q.name, x0: q.x0, x1: q.x1, y0: q.y0, y1: q.y1, z0: q.z0, z1: q.z1,
      T: q.T, H: q.z1 - q.z0, D: q.y1 - q.y0, g: q.g, mat: q.mat || '', fr: q.fr, outline: q.outline }));
  }
  /* ------------------------------------------------------------------ a shaped board as faces (the drawings and the 3-D views)
     fr = { o, u, v, n }: point = o + a·u + b·v − t·n (as an engine part's place), pts = its outline (a, b) counter-clockwise, T its thickness.
     faces(fr, pts, T) → [{ n, pts:[[x,y,z]] }] with outward normals; tris(pts) → triangles of a (possibly hollow-cornered) outline */
  root.DBPoly = {
    P(fr, a, b, t) { return [0, 1, 2].map(k => fr.o[k] + a * fr.u[k] + b * fr.v[k] - t * fr.n[k]); },
    faces(fr, pts, T, merge) {   // merge: an arc's many small side faces as one (a drawing's views: no line at every step of the arc)
      if (!fr || !Array.isArray(pts) || pts.length < 3) return [];
      const P = this.P.bind(this), neg = v => v.map(x => -x), out = [];
      out.push({ n: fr.n.slice(), pts: pts.map(q => P(fr, q[0], q[1], 0)) });
      out.push({ n: neg(fr.n), pts: pts.slice().reverse().map(q => P(fr, q[0], q[1], T)) });
      const ed = pts.map((q, k) => { const r = pts[(k + 1) % pts.length], da = r[0] - q[0], db = r[1] - q[1], l = Math.hypot(da, db) || 1; return { q, r, na: db / l, nb: -da / l, l }; });
      const side = run => { const top = [run[0].q].concat(run.map(e => e.r)), na = run.reduce((s, e) => s + e.na * e.l, 0), nb = run.reduce((s, e) => s + e.nb * e.l, 0), l = Math.hypot(na, nb) || 1;
        out.push({ n: [0, 1, 2].map(i => (na / l) * fr.u[i] + (nb / l) * fr.v[i]), pts: top.map(q => P(fr, q[0], q[1], 0)).concat(top.slice().reverse().map(q => P(fr, q[0], q[1], T))) }); };
      if (!merge) { ed.forEach(e => side([e])); return out; }
      const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.na * b.na + a.nb * b.nb)));
      let st = ed.findIndex((e, k) => turn(ed[(k - 1 + ed.length) % ed.length], e) > 0.6); if (st < 0) st = 0;   // start at a corner
      let run = [];
      for (let k = 0; k < ed.length; k++) { const e = ed[(st + k) % ed.length]; if (run.length && turn(run[run.length - 1], e) > 0.6) { side(run); run = []; } run.push(e); }
      if (run.length) side(run);
      return out;
    },
    tris(pts) {   // ear clipping (the outline counter-clockwise)
      const idx = pts.map((_, i) => i), out = [], cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
      let guard = 0;
      while (idx.length > 3 && guard++ < 4000) {
        let cut = false;
        for (let k = 0; k < idx.length; k++) {
          const i0 = idx[(k - 1 + idx.length) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length], a = pts[i0], b = pts[i1], c = pts[i2];
          if (cross(a, b, c) <= 1e-9) continue;
          if (idx.some(j => j !== i0 && j !== i1 && j !== i2 && inside(pts[j], a, b, c))) continue;
          out.push([i0, i1, i2]); idx.splice(k, 1); cut = true; break;
        }
        if (!cut) break;
      }
      if (idx.length === 3) out.push(idx.slice());
      else if (idx.length > 3) for (let k = 1; k < idx.length - 1; k++) out.push([idx[0], idx[k], idx[k + 1]]);
      return out;
    }
  };
  function withLoose(E) {
    if (!E || E._stepLoose) return; E._stepLoose = 1;
    const sp = E.sidePanels;
    E.sidePanels = function (c) { const out = sp ? sp.apply(this, arguments) : [], add = looseOf(c); return add.length ? out.concat(add) : out; };
    /* a STEP worktop as cut in the model: the whole piece with the cabinet it starts at, nothing with the others under it */
    const wo = E.worktopOf;
    if (wo) E.worktopOf = function (c) { const G = c && c.id != null ? geoOf(byId(c.id)) : null, w = G && G.r && G.r.worktop;
      if (w && w.room !== undefined) { if (!w.room) return null; const m = w.room;
        return Object.assign({}, w, { x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, z0: m.z0, z1: m.z1, L: r1v(m.x1 - m.x0), W: r1v(m.y1 - m.y0), left: Math.max(0, -m.x0), right: Math.max(0, m.x1 - (+c.W || 0)) }); }
      return wo.apply(this, arguments); };
  }

  /* ------------------------------------------------------------------ looks: colour / photo per model material */
  function lookMap() {
    const out = {}, L = (hasS() && S.looks) || {}, link = (hasS() && S.bldLink) || {};
    Object.keys(L).forEach(n => { const l = L[n]; if (!l || (!l.color && !l.tex)) return; out[n] = l;
      const id = link['b:' + nkey(n)], m = id && (S.materials || []).find(x => x.id === id); if (m && m.name && !out[m.name]) out[m.name] = l; });
    return out;
  }
  function applyLooks() { if (root.DBLook) root.DBLook.set(lookMap()); FR.clear(); }
  API.applyLooks = applyLooks;
  const swatchStyle = name => { const l = ((hasS() && S.looks) || {})[name] || {};
    return l.tex ? `background-image:url(${l.tex});background-size:cover` : l.color ? `background:${l.color}` : ''; };
  API.lookBtn = function (name) {
    if (!name) return '';
    const st = swatchStyle(name);
    return ` <button type="button" class="lkbtn${st ? '' : ' none'}" style="${st}" onclick="event.stopPropagation();DBStepViews.look(${qa(name)},this)" title="${L2('Išvaizda: spalva arba nuotrauka (visoms detalėms su šia medžiaga)', 'Look: a colour or a photo (every part with this material)')}"></button>`;
  };
  /* the photo's grain: wood grain lines make the brightness change much more across them than along them. The pictures
     lay a photo's width along a board's length (its grain), so a photo whose grain runs up and down is turned to lie
     along. A plain colour or a stone (no direction) is left as it is. */
  function grainUp(cv) {
    try {
      const k = Math.min(1, 256 / Math.max(cv.width, cv.height)), w = Math.max(2, Math.round(cv.width * k)), h = Math.max(2, Math.round(cv.height * k));
      const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; const g = c2.getContext('2d'); g.drawImage(cv, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, I = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) I[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2];
      let gx = 0, gy = 0;
      for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; gx += Math.abs(I[i + 1] - I[i]); gy += Math.abs(I[i + w] - I[i]); }
      return gx > 1.25 * gy && gx / (w * h) > 0.4;   // changes across x far more than down y: the lines run up and down
    } catch (e) { return false; }
  }
  API._grainUp = grainUp;   // for tests
  function shrink(file, px) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => {
      const k = Math.min(1, px / Math.max(im.naturalWidth, im.naturalHeight, 1)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      let cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h);
      let turned = false; if (grainUp(cv)) { turned = true; const r = document.createElement('canvas'); r.width = h; r.height = w; const g = r.getContext('2d'); g.translate(h, 0); g.rotate(Math.PI / 2); g.drawImage(cv, 0, 0); cv = r; }
      if (turned) toast(L2('Nuotrauka pasukta — raštas išilgai detalės', 'Photo turned — grain along the part'));
      res(cv.toDataURL('image/jpeg', 0.85)); }; im.src = fr.result; }; fr.readAsDataURL(file); });
  }
  function closeLook() { const p = document.getElementById('lkPop'); if (p) p.remove(); document.removeEventListener('mousedown', outLook, true); }
  function outLook(e) { const p = document.getElementById('lkPop'); if (p && !p.contains(e.target)) closeLook(); }
  function changed() {
    applyLooks(); if (typeof root.saveNow === 'function') root.saveNow();
    if (root.DBRender && root.DBRender.refresh) root.DBRender.refresh(); else if (typeof root.renderCabinets === 'function') root.renderCabinets();
    if (typeof root.roomMount === 'function') try { root.roomMount(); } catch (e) {}
    if (root.DBStepImport && root.DBStepImport.rerender) root.DBStepImport.rerender();
  }
  API.look = function (name, el) {
    closeLook();
    S.looks = S.looks || {}; const l = S.looks[name] || {};
    const p = document.createElement('div'); p.id = 'lkPop'; p.className = 'lkpop';
    p.innerHTML = `<div class="lkh"><b>${esc(name)}</b><button type="button" class="icon-btn" data-x>✕</button></div>
      <p class="muted">${L2('Kaip atrodo visos detalės su šia medžiaga — paveiksluose, 3D, Baldų vaizduose ir brėžiniuose.', 'How every part with this material looks — pictures, 3D, the room views and the drawings.')}</p>
      <div class="lkrow"><label>${L2('Spalva', 'Colour')}</label><input type="color" data-c value="${esc(l.color || '#e8e4dc')}"><span class="lkhex mono">${esc(l.color || '')}</span></div>
      <div class="lkrow"><label>${L2('Nuotrauka', 'Photo')}</label><span class="lkph" style="${l.tex ? `background-image:url(${l.tex})` : ''}"></span>
        <button type="button" class="btn sm" data-ph>📷 ${l.tex ? L2('Keisti', 'Change') : L2('Įkelti', 'Upload')}</button>${l.tex ? `<button type="button" class="btn sm ghost" data-nph>✕</button>` : ''}</div>
      <div class="lkrow"><label>${L2('Nuotraukos plotis', 'Photo width')}</label><input type="number" data-mm value="${esc(l.mm || 1000)}" min="50" step="50"> mm
        <label class="lkrot"><input type="checkbox" data-rot${l.rot ? ' checked' : ''}> ${L2('raštas skersai', 'grain across')}</label></div>
      <div class="lkf"><button type="button" class="btn sm ghost" data-clear>${L2('Išvalyti', 'Clear')}</button><span style="flex:1"></span><button type="button" class="btn sm primary" data-x>${L2('Gerai', 'Done')}</button></div>`;
    document.body.appendChild(p);
    const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 200, bottom: 200 };
    p.style.left = Math.max(8, Math.min(window.innerWidth - 330, r.left - 10)) + 'px'; p.style.top = Math.max(8, Math.min(window.innerHeight - 300, r.bottom + 6)) + 'px';
    const set = o => { S.looks[name] = Object.assign({}, S.looks[name] || {}, o); Object.keys(S.looks[name]).forEach(k => { if (S.looks[name][k] === '' || S.looks[name][k] == null) delete S.looks[name][k]; });
      if (!S.looks[name].color && !S.looks[name].tex) delete S.looks[name]; changed(); };
    p.querySelector('[data-c]').addEventListener('input', e => { p.querySelector('.lkhex').textContent = e.target.value; set({ color: e.target.value }); if (el) el.setAttribute('style', swatchStyle(name)); });
    p.querySelector('[data-mm]').addEventListener('change', e => set({ mm: Math.max(50, +e.target.value || 1000) }));
    p.querySelector('[data-rot]').addEventListener('change', e => set({ rot: e.target.checked ? 1 : 0 }));
    p.querySelector('[data-ph]').addEventListener('click', () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return; shrink(f, 1024).then(tex => { set({ tex, mm: +(S.looks[name] && S.looks[name].mm) || 1000 }); API.look(name, el); }).catch(() => toast(L2('Nuotraukos atidaryti nepavyko', 'The photo could not be opened'))); };
      inp.click(); });
    const nph = p.querySelector('[data-nph]'); if (nph) nph.addEventListener('click', () => { set({ tex: '' }); API.look(name, el); });
    p.querySelector('[data-clear]').addEventListener('click', () => { delete S.looks[name]; changed(); closeLook(); });
    p.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', closeLook));
    setTimeout(() => document.addEventListener('mousedown', outLook, true), 0);
  };

  /* ------------------------------------------------------------------ the cabinet's front picture (the builder's drawing) */
  const FR = new Map();
  function front(c, noTop, nofr) {
    const G = geoOf(c), key = (noTop ? 't' : 'f') + (nofr ? 'n' : '') + c.id + ':' + (c.bld.geoSig || '') + ':' + (root.DBLook && root.DBLook.version ? root.DBLook.version() : 0);
    if (FR.has(key)) return FR.get(key);
    let out = null;
    try {
      const FD = root.DBFeed, d = defOf(c), r = clone(G.r);
      if (noTop) { d.worktop = Object.assign({}, d.worktop, { on: false }); delete r.worktop; }
      if (nofr) r.panels = (r.panels || []).filter(p => !/^(FASADAS|DURYS)$/.test(p.role));   // "Be fasadų": the inside seen
      const legH = d.cnc && d.cnc.legs ? (+d.legH || 100) : 0;
      const svg = FD.DBFront.svg(d, r, { bnd: [0, +d.W], sel: -1, over: [], ovens: [], legs: legH > 0, legH, type: d.hang ? 'PAKABINAMOS' : (+d.H > 1000 ? 'ŪKINĖ' : d.type), label: c.name || '', noHit: true });
      const m = /viewBox="([-\d.e ]+)"/.exec(svg), vb = m ? m[1].trim().split(/\s+/).map(Number) : null;
      if (vb && vb[2] > 0 && vb[3] > 0) out = { svg, vb, r, def: d, legH, W: +d.W, H: +d.H, up: Math.max(0, -vb[1] - 4 - (r.worktop ? +r.worktop.T : 0)) };
    } catch (e) { if (root.console) console.warn('STEP front', e); }
    FR.set(key, out); while (FR.size > 120) FR.delete(FR.keys().next().value);
    return out;
  }
  API.front = front;
  API.isStep = c => !!geoOf(c);
  API.defOf = c => geoOf(c) ? defOf(c) : null;

  /* ------------------------------------------------------------------ hooks: the offer's builder bridge, its engine, its pictures */
  function hook() {
    const OB = root.DBOfferBuild;
    if (OB && !OB._step) { OB._step = 1; const tb = OB.toBuilder, bd = OB.build;
      OB.toBuilder = function (c) { return geoOf(c) ? defOf(c) : tb.apply(this, arguments); };
      OB.build = function (c) { return geoOf(c) ? { def: defOf(c), r: clone(geoOf(c).r) } : bd.apply(this, arguments); }; }
    const E = root.DBEngine;
    withLoose(E);
    if (E && !E._step) { E._step = 1; const bc = E.buildCabinet;
      E.buildCabinet = function (def) { const c = def && byId(def.id), G = geoOf(c);
        if (G && Math.abs((+def.W || 0) - G.def.W) < 1 && Math.abs((+def.H || 0) - G.def.H) < 1) return clone(G.r);
        return bc.apply(this, arguments); }; }
    if (typeof root.wsBldFront === 'function' && !root.wsBldFront._step) { const f = root.wsBldFront;
      root.wsBldFront = function (c, noTop) { return geoOf(c) ? front(c, noTop) : f.apply(this, arguments); }; root.wsBldFront._step = 1; }
    if (typeof root.rmArt === 'function' && !root.rmArt._step) { const f = root.rmArt;
      root.rmArt = function (i, nofr) { const c = S.cabinets[i]; if (geoOf(c)) { const F = front(c, true, nofr); return F ? { svg: F.svg, vbH: F.vb[3], legH: F.legH, up: F.up || 0 } : null; } return f.apply(this, arguments); };
      root.rmArt._step = 1; }
    if (typeof root.renderCabinets === 'function' && !root.renderCabinets._stepLook) { const rc = root.renderCabinets;   // a project opened again: its looks
      root.renderCabinets = function () { if (root.DBLook && hasS() && root.DBLook.set(lookMap())) FR.clear(); return rc.apply(this, arguments); }; root.renderCabinets._stepLook = 1; }
    const BS = root.DBBuilderSync;
    if (BS && !BS._step) { BS._step = 1; const imp = BS.importFeed;
      BS.importFeed = function (feed) { const ok = imp.apply(this, arguments); if (ok && feed && feed.stepLayout) place(feed); FR.clear(); return ok; }; }
  }
  /* the cabinets where the model has them: walls from the way they look, each along its wall, the hung ones at their height */
  function place(feed) {
    const L = feed.stepLayout, map = {}; S.cabinets.forEach(c => { if (c.bldId) map[c.bldId] = c.id; });
    const items = {}; Object.keys(L.items || {}).forEach(k => { if (map[k]) items[map[k]] = L.items[k]; });
    const mineIds = new Set(Object.values(map).filter(id => Object.keys(L.items || {}).some(k => map[k] === id)));
    const newTops = (feed.stepWorktops || []).map(p => Object.assign({}, p, { ids: p.ids.map(k => map[k]).filter(Boolean) })).filter(p => p.ids.length);
    const others = S.layout && S.layout.items ? Object.keys(S.layout.items).filter(id => !mineIds.has(id) && S.cabinets.some(c => c.id === id && c.bldId)) : [];
    if (feed.stepAdd && S.layout && Array.isArray(S.layout.walls) && others.length) {
      /* another assembly of the project (its own origin in SolidWorks): its walls go on after the room's (an L / U), its cabinets
         past what stands in the corner — drag them in Baldai where they really stand */
      const W0 = S.layout.walls.length, lastW = W0 - 1, len = +S.layout.walls[lastW].len || 0, cabs = S.cabinets;
      const placedBefore = [...mineIds].some(id => S.layout.items[id]);   // this file again: its cabinets keep the places they have
      let corner = 0; Object.keys(S.layout.items).forEach(id => { const it = S.layout.items[id], c = cabs.find(q => q.id === id); if (!c || !it || +it.wall !== lastW) return;
        if ((+it.x || 0) + (+c.W || 0) >= len - 1200) corner = Math.max(corner, (+c.D || 0) + 60); });   // the depth taken in the corner: carcass, fronts, worktop
      if (!placedBefore && W0 + L.walls.length <= 4) {
        L.walls.forEach((w, k) => S.layout.walls.push({ len: Math.round((+w.len || 0) + (k === 0 ? corner + 50 : 0)) }));
        Object.keys(items).forEach(id => { const it = Object.assign({}, items[id]); it.wall = (+it.wall || 0) + W0; if (+it.wall === W0) it.x = Math.round((+it.x || 0) + corner + 50); S.layout.items[id] = it; });
      }   // no wall left for it: its cabinets wait in "Nepastatytos"
      S.layout.roomH = Math.max(+S.layout.roomH || 0, +L.roomH || 0);
      const keepTops = ((S.bld && S.bld.stepWorktops) || []).filter(p => p.ids.every(id => !mineIds.has(id) && cabs.some(c => c.id === id)));
      S.bld.stepWorktops = keepTops.concat(newTops);
    } else {
      const fresh = !S.layout || S.layout.fromStep || !Object.keys(S.layout.items || {}).length;
      /* the model's things on the walls (step-cab wallThings): its sockets / water / drains as the room's points (step:true — the ones
         drawn in Baldai by hand stay), everything on the walls for the drawings' "Siena už spintelės" (layout.stepObjs) */
      const ownPts = ((S.layout && S.layout.points) || []).filter(p => !p.step);
      if (fresh) S.layout = { walls: L.walls, wallZ: L.wallZ, roomH: L.roomH, worktop: true, items, openings: (S.layout && S.layout.openings) || [], points: ownPts.concat(L.points || []), stepObjs: L.stepObjs || [], fromStep: true };
      else { Object.assign(S.layout.items = S.layout.items || {}, items); S.layout.points = ownPts.concat(L.points || []); S.layout.stepObjs = L.stepObjs || []; }
      S.bld.stepWorktops = newTops;
    }
    if (typeof root.saveNow === 'function') root.saveNow();
  }

  /* ------------------------------------------------------------------ the drawings PDF, in the browser */
  let libP = null;
  /* the cabinet builder's own drawings (builder-drawlib.js, made from builder/index.html): the drawings tab draws with it */
  let libBP = null;
  function libB() {
    if (root.DBBuilderLib) return Promise.resolve(root.DBBuilderLib);
    if (!libBP) libBP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'builder-drawlib.js?v=20261220a';
      s.onload = () => (root.DBBuilderLib ? res(root.DBBuilderLib) : rej(new Error('DBBuilderLib'))); s.onerror = () => { libBP = null; rej(new Error('builder-drawlib.js')); }; document.head.appendChild(s); });
    return libBP;
  }
  function lib() {
    if (root.DBStepLib) return Promise.resolve(root.DBStepLib);
    if (!libP) libP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'step-drawlib.js?v=20261220a';
      s.onload = () => (root.DBStepLib ? res(root.DBStepLib) : rej(new Error('DBStepLib'))); s.onerror = () => { libP = null; rej(new Error('step-drawlib.js')); }; document.head.appendChild(s); });
    return libP;
  }
  /* the looks' photos with their sizes, for real-life textures on the drawings (drawings.js texFill: window.DBDrawTex) */
  const SZ = new Map();
  function imgSize(src) {
    const k = src.length + ':' + src.slice(-48); if (SZ.has(k)) return SZ.get(k);
    const p = new Promise(res => { const im = new Image(); im.onerror = () => res(null);
      im.onload = () => { const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height; let avg = null;
        try { const cv = document.createElement('canvas'); cv.width = cv.height = 16; const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 16, 16);
          const d = g.getImageData(0, 0, 16, 16).data, t = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { t[0] += d[i]; t[1] += d[i + 1]; t[2] += d[i + 2]; }
          avg = '#' + t.map(v => Math.round(v / 256).toString(16).padStart(2, '0')).join(''); } catch (e) {}
        res({ w, h, avg }); };
      im.src = src; });
    SZ.set(k, p); return p;
  }
  function texMap() {
    const L = lookMap(), out = {};
    return Promise.all(Object.keys(L).filter(n => L[n] && L[n].tex).map(n => imgSize(L[n].tex).then(sz => {
      if (sz && sz.w > 0 && sz.h > 0) out[String(n).trim()] = { href: L[n].tex, w: sz.w, h: sz.h, avg: sz.avg, mm: +L[n].mm || 1000, rot: !!L[n].rot, fit: L[n].fit !== false }; })))
      .then(() => out);
  }
  /* every cabinet of the offer as the Builder's drawings take it: a STEP cabinet its exact boards, a file / builder cabinet its builder
     definition (the part materials picked in the offer on its parts), a cabinet made in the offer a builder definition from its sizes and sections */
  const num0 = v => +v || 0, r1v = v => Math.round(v * 10) / 10;
  const numv = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  const matName = id => { const m = id && hasS() && (S.materials || []).find(x => x.id === id); return m ? m.name : ''; };
  function ownDef(c, E) {
    const d = E.newCabinet();
    Object.assign(d, { id: c.id, name: c.name || '', W: numv(c.W), H: numv(c.H), D: numv(c.D), type: c.type || d.type, thick: numv(c.thick) || 18,
      cols: Math.max(1, numv(c.cols) || 1), colW: (c.colW || []).slice(), sections: clone(c.sections || []), dishwasher: !!c.dishwasher, dishWidth: numv(c.dishWidth) || 600 });
    ['cnc', 'edge', 'extras', 'worktop', 'leds', 'vis', 'legH', 'hang', 'shelfSb'].forEach(k => { if (c[k] != null) d[k] = clone(c[k]); });
    d.mat = Object.assign({}, d.mat || {}, c.mat || {});
    if (!c.mat || !c.mat.carc) { const n = matName(c.carcMat); if (n) d.mat.carc = n; }
    if (!c.mat || !c.mat.facade) { const n = matName(c.defFacadeMat); if (n) d.mat.facade = n; }
    if (c.hasBack === false && !c.cnc) d.cnc.back = 'none';
    return d;
  }
  /* the materials picked in the offer (Spintelės → Medžiagos: the model's material → a price-list material) — the drawings list what
     was assigned, not the model's template name (SWOOD templates: AKMUO20 → the worktop really ordered) */
  const nk = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  function linked(name, edge) {
    if (!name || !hasS() || !S.bldLink) return name;
    const id = S.bldLink[(edge ? 'e:' : 'b:') + nk(name)], m = id && (S.materials || []).find(x => x.id === id);
    return m && m.name ? m.name : name;
  }
  function linkedAll(r, d) {
    if (!hasS() || !S.bldLink || !Object.keys(S.bldLink).length) return r;
    ((r && r.panels) || []).forEach(p => { p.mat = linked(p.mat); if (p.eb) Object.keys(p.eb).forEach(k => { if (p.eb[k]) p.eb[k] = linked(p.eb[k], true); });
      (p.edges || []).forEach(e => { if (e && e.mat) e.mat = linked(e.mat, true); }); });
    if (r && r.worktop) { r.worktop.mat = linked(r.worktop.mat); if (r.worktop.edge) r.worktop.edge = linked(r.worktop.edge, true); }
    if (d) {
      if (d.mat) Object.keys(d.mat).forEach(k => { if (typeof d.mat[k] === 'string') d.mat[k] = linked(d.mat[k]); });
      if (d.worktop) { d.worktop.mat = linked(d.worktop.mat); if (d.worktop.edge) d.worktop.edge = linked(d.worktop.edge, true); }
      (d.stepLoose || []).forEach(q => { q.mat = linked(q.mat); if (q.eb) Object.keys(q.eb).forEach(k => { if (q.eb[k]) q.eb[k] = linked(q.eb[k], true); }); });
      (d.extras || []).forEach(x => { if (!x) return; if (x.mat) x.mat = linked(x.mat); if (x.edgeMat) x.edgeMat = linked(x.edgeMat, true); });
    }
    return r;
  }
  function anyDef(c, E, idx, def, B) {
    if (!def && geoOf(c)) { const d = defOf(c); return { d, r: linkedAll(swNameAll(clone(geoOf(c).r), d), d) }; }
    if (!def && c.dishwasher && !c.bldDef) return null;
    let d;
    if (def) d = clone(def); else if (c.bldDef) { d = clone(c.bldDef); d.id = c.id; d.name = c.name || d.name; } else d = ownDef(c, E);
    try {   // idx: the cabinet's number in the project, as the parts are named (3-KAIRE …)
      if (B) { d = B.norm(d); const pn = B.DBEngine.safeName(S.projectName || 'PROJEKTAS');   // as the builder opens and builds it (normCab, engineDef, its settings)
        const r = B.build(d, idx || 0, /[A-Za-z0-9]/.test(pn) ? pn : 'PROJEKTAS');
        const pm = d.partMat || {}; (r.panels || []).forEach(p => { if (p.key && pm[p.key]) p.mat = pm[p.key]; });
        if (c.bldDef) linkedAll(r, null);
        return { d, r }; }
      const r = d.kind === 'box' ? E.buildBox(d, idx || 0, S.projectName || '') : E.buildCabinet(d, idx || 0, S.projectName || '');
      const pm = d.partMat || {}; (r.panels || []).forEach(p => { if (p.key && pm[p.key]) p.mat = pm[p.key]; });
      if (c.bldDef) linkedAll(r, null);
      return { d, r };
    } catch (e) { if (root.console) console.error('drawing', c.name, e); return null; }
  }
  /* the worktops joined along the walls, as the cabinet builder does it (its worktopPieces, unchanged) */
  function worktopPieces(proj, E, RMx) {
    var S = { proj: proj }, WT_MAX = 4100;   // joining needs the cabinets' places: the same automatic layout the Baldai tab makes
    var list = [], warnings = [], L = S.proj.layout;
    S.proj.cabinets.forEach(function (c, i) { var wt = E.worktopOf(c); if (wt) list.push({ c:c, nr:i + 1, wt:wt }); });
    var byId = {}; if (L && RMx && L.items) RMx.placed(S.proj).forEach(function (o) { byId[o.c.id] = o; });
    var groups = [], used = {};
    list.forEach(function (x) { var o = byId[x.c.id]; if (o) { x.wall = o.it.wall; x.a0 = o.it.x + x.wt.x0; x.a1 = o.it.x + x.wt.x1; x.top = RMx.z0Of(x.c, o.it, L) + x.wt.z0; x.front = RMx.cabD(x.c) - x.wt.y0; } });
    var same = function (a, b) { return a.wall === b.wall && a.wt.mat === b.wt.mat && Math.abs(a.wt.T - b.wt.T) < 0.01 && a.wt.edge === b.wt.edge && Math.abs(a.front - b.front) < 0.6 && Math.abs(a.top - b.top) < 0.6 && Math.abs(a.a1 - b.a0) < 0.6; };
    var placedL = list.filter(function (x) { return x.wall != null; }).sort(function (a, b) { return a.wall - b.wall || a.a0 - b.a0; });
    placedL.forEach(function (x) { if (used[x.nr]) return; var g = [x]; used[x.nr] = 1;
      for (var go = true; go;) { go = false; var lastX = g[g.length - 1]; placedL.forEach(function (y) { if (!go && !used[y.nr] && same(lastX, y)) { g.push(y); used[y.nr] = 1; go = true; } }); }
      groups.push(g); });
    list.forEach(function (x) { if (!used[x.nr]) groups.push([x]); });
    groups.sort(function (a, b) { return a[0].nr - b[0].nr; });
    /* corners: a worktop on the next wall butts against the one that runs into the corner — it is cut shorter by the overlap */
    var trim = {};
    if (L && RMx && RMx.geo) { var G = RMx.geo(L), rect = function (g) { var f = g[0], l = g[g.length - 1], gw = G[f.wall], pts = [];
        [f.a0, l.a1].forEach(function (a) { [0, f.front].forEach(function (bb) { pts.push([gw.P[0] + gw.d[0] * a + gw.n[0] * bb, gw.P[1] + gw.d[1] * a + gw.n[1] * bb]); }); });
        return [[Math.min.apply(null, pts.map(function (q) { return q[0]; })), Math.max.apply(null, pts.map(function (q) { return q[0]; }))], [Math.min.apply(null, pts.map(function (q) { return q[1]; })), Math.max.apply(null, pts.map(function (q) { return q[1]; }))]]; };
      var pl = groups.filter(function (g) { return g[0].wall != null; });
      pl.forEach(function (g) { pl.forEach(function (h) {
        if (g === h || g[0].wall >= h[0].wall || Math.abs(g[0].top - h[0].top) > 1) return;
        var A = rect(g), Bq = rect(h), ix = [Math.max(A[0][0], Bq[0][0]), Math.min(A[0][1], Bq[0][1])], iy = [Math.max(A[1][0], Bq[1][0]), Math.min(A[1][1], Bq[1][1])];
        if (ix[1] - ix[0] < 1 || iy[1] - iy[0] < 1) return;
        var gw = G[h[0].wall], along = Math.abs(gw.d[0]) > 0.5 ? ix[1] - ix[0] : iy[1] - iy[0], mid = [(ix[0] + ix[1]) / 2, (iy[0] + iy[1]) / 2];
        var aMid = (mid[0] - gw.P[0]) * gw.d[0] + (mid[1] - gw.P[1]) * gw.d[1], atStart = Math.abs(aMid - h[0].a0) < Math.abs(aMid - h[h.length - 1].a1);
        var k = h[0].nr; trim[k] = trim[k] || { s:0, e:0 }; if (atStart) trim[k].s = Math.max(trim[k].s, along); else trim[k].e = Math.max(trim[k].e, along);
        warnings.push('„' + h[0].nr + '-STALVIRSIS“ kampe susiduria su „' + g[0].nr + '-STALVIRSIS“ — sutrumpintas ' + E.num(Math.round(along)) + ' mm (' + (atStart ? 'pradžioje' : 'gale') + '), patikrinkite sujungimą');
      }); }); }
    var pieces = groups.map(function (g) {
      var first = g[0], last = g[g.length - 1], wt = first.wt, tr = trim[first.nr] || { s:0, e:0 }, Lp = (first.wall != null ? last.a1 - first.a0 : wt.L) - tr.s - tr.e, em = wt.edge;
      var nrs = g.map(function (x) { return x.nr; }), name = 'STALVIRSIS' + (g.length > 1 ? '_' + nrs.join('-') : '');
      if (Lp > WT_MAX + 0.5) warnings.push('„' + first.nr + '-' + name.replace(/_/g, '-') + '“: stalviršis ' + E.num(Math.round(Lp)) + ' mm ilgesnis nei ' + WT_MAX + ' — patikrinkite plokštės ilgį arba numatykite sujungimą');
      return { name:name, cab:first.nr, ids:g.map(function (x) { return x.c.id; }), mat:wt.mat, L:Lp, W:wt.W, T:wt.T, qty:1, worktop:true,
               eb:{ eb1:em || '', eb2:'', eb3:em && first.wt.left > 0 && !tr.s ? em : '', eb4:em && last.wt.right > 0 && !tr.e ? em : '' } };
    });
    return { pieces:pieces, warnings:warnings };
  }

  /* ------------------------------------------------------------------ the parts' names as on the labels, programs and reportlist
     A STEP model's boards are made in SolidWorks + SWOOD: SWOOD's reportlist (PARTLIST) gives each solid (SOLIDNAME — the model's own
     name of the board) its code (DETALĖS KODAS: the CNC programs ANTANAS_255_1OP…, the QR) and its part name (DETALĖ), and the labels
     print those. The drawings name every part the same way: "ANTANAS_255 INDAPLOVES SURISIMO DUGNAS". The list comes from the
     workshop (the reportlist imported in ShopFlow, or the project in Nesting) or from the reportlist file itself; without one the
     model's own part name is used. S.swood = { src, sig, at, n, of, map: { SOLIDNAME: { c: code, n: name } } } */
  function matcher(M) {   // SOLIDNAME → { c, n }: the same name, or the listed name the model's adds its copy counter to (…_1_1_098)
    const up = {}; Object.keys(M || {}).forEach(k => { up[String(k).trim().toUpperCase()] = M[k]; }); const keys = Object.keys(up);
    return solid => { if (!solid || !keys.length) return null; const u = String(solid).trim().toUpperCase(); if (up[u]) return up[u];
      let best = null; keys.forEach(k => { if (u.indexOf(k + '_') === 0 && (!best || k.length > best.length)) best = k; }); return best ? up[best] : null; };
  }
  let swUpOf = null, swFn = null;
  function swMatch(solid) { const M = (hasS() && S.swood && S.swood.map) || null; if (!M) return null; if (swUpOf !== M) { swFn = matcher(M); swUpOf = M; } return swFn(solid); }
  const swLabel = m => (m.c ? m.c + ' ' : '') + String(m.n || '').trim();
  function swNameAll(r, d) {   // the drawn cabinet's parts, its loose boards and plinths named as on the labels
    ((r && r.panels) || []).forEach(p => { const m = swMatch(p.solid); if (m) { p.code = m.c || ''; p.short = swLabel(m); } else if (p.detale) p.short = p.detale; });
    ((d && d.stepLoose) || []).forEach(q => { const m = swMatch(q.solid); if (m) { q.name = swLabel(m); q.code = m.c || ''; } });
    ((d && d.extras) || []).forEach(x => { const m = x && x.kind === 'plinth' && swMatch(x.solid); if (m) x.name = swLabel(m); });
    return r;
  }
  function stepSolids() {
    const out = new Set(), add = v => { if (v && !/PROFIL/i.test(v)) out.add(String(v)); };   // not the aluminium profiles (GOLA): no label
    (hasS() && S.cabinets || []).forEach(c => { const G = geoOf(c); if (!G) return;
      ((G.r && G.r.panels) || []).forEach(p => add(p.solid)); (G.loose || []).forEach(q => add(q.solid)); ((G.def && G.def.extras) || []).forEach(x => add(x && x.solid)); });
    ((hasS() && S.bld && S.bld.stepWorktops) || []).forEach(w => add(w.solid));
    ((hasS() && S.boards) || []).forEach(b => add(b.solid));
    return [...out];
  }
  function swSet(o) { S.swood = o; swUpOf = null; DW.key = null; if (typeof root.saveNow === 'function') root.saveNow(); }
  let swBusy = null; const swTried = {};
  function swOnce() {   // once per model and session: the codes looked up before the drawings are made (a short wait at most)
    const sol = stepSolids(); if (!sol.length) return Promise.resolve(null);
    const k = sol.length + ':' + sol[0]; if (swTried[k]) return Promise.resolve(null); swTried[k] = 1;
    return Promise.race([API.swoodAuto(), new Promise(res => setTimeout(res, 6000))]);
  }
  /* several reportlists together (a project of several STEP files, each its own SWOOD project): S.swood.parts = [{ src, map, n }],
     S.swood.map = all of them in one (a later one over an earlier one) */
  function swParts() { const o = hasS() && S.swood; if (!o) return []; if (Array.isArray(o.parts)) return o.parts.slice();
    return o.map ? [{ src: String(o.src || ''), map: o.map }] : []; }
  const isFile = p => String(p && p.src || '').indexOf('file:') === 0;
  function swPut(parts, extra) {
    parts = parts.filter(p => p && p.map && Object.keys(p.map).length);
    if (!parts.length) { swSet(null); return null; }
    const map = {}; parts.forEach(p => Object.assign(map, p.map));
    const sol = stepSolids(), f = matcher(map);
    parts.forEach(p => { const g = matcher(p.map); p.n = sol.filter(v => g(v)).length; });
    swSet(Object.assign({ src: parts[0].src, parts, map, at: Date.now(), n: sol.filter(v => f(v)).length, of: sol.length }, extra || {}));
    return S.swood;
  }
  /* from the workshop: the reportlist rows (ShopFlow) or Nesting parts with these solids — the projects that cover them (one for each
     STEP file of the model), most first; the reportlist files loaded by hand stay and win */
  API.swoodAuto = function (force) {
    if (!hasS()) return Promise.resolve(null);
    const sol = stepSolids(); if (!sol.length) return Promise.resolve(null);
    const sig = sol.length + ':' + sol.slice().sort().join('|').length, o = S.swood;
    if (o && !force && ((+o.n >= sol.length && +o.of === sol.length) || (o.sig === sig && Date.now() - (+o.at || 0) < 6e5) || (!o.sig && swParts().some(isFile) && o.of === sol.length))) return Promise.resolve(o);
    const WA = root.WorkshopAuth; if (!WA || !WA.rest || (WA.signedIn && !WA.signedIn())) return Promise.resolve(null);
    if (swBusy) return swBusy;
    const ask = new Set(sol); sol.forEach(v => { const m = /^(.*)_\d+$/.exec(v); if (m) ask.add(m[1]); });   // and without the model's copy counter
    swBusy = WA.rest('rpc/swood_names', { method: 'POST', body: JSON.stringify({ p_solids: [...ask] }) }).then(rows => {
      swBusy = null; rows = Array.isArray(rows) ? rows : [];
      const by = new Map(); rows.forEach(r => { if (!r || !r.solid) return; const k = r.src + '\u0001' + r.project; if (!by.has(k)) by.set(k, { src: r.src, project: r.project, at: r.at || '', map: {} });
        const g = by.get(k); if (!g.map[r.solid] || (!g.map[r.solid].c && r.code)) g.map[r.solid] = { c: String(r.code || '').trim(), n: String(r.name || '').trim() }; });
      const files = swParts().filter(isFile), fileF = files.length ? matcher(Object.assign({}, ...files.map(p => p.map))) : null;
      const left = new Set(sol.filter(v => !(fileF && fileF(v)))), groups = [...by.values()], pick = [];
      groups.forEach(g => { g.f = matcher(g.map); });
      const better = (g, b) => !b || ((g.src === 'shopflow') - (b.src === 'shopflow')) > 0 || (g.src === b.src && String(g.at) > String(b.at));
      while (pick.length < 12) {   // the project covering most of what is still without a code, then the next one
        let best = null, bn = 0;
        groups.forEach(g => { if (pick.includes(g)) return; let n = 0; left.forEach(v => { if (g.f(v)) n++; });
          if (n > bn || (n === bn && n > 0 && better(g, best))) { best = g; bn = n; } });
        if (!best || bn < 2) break; pick.push(best); [...left].forEach(v => { if (best.f(v)) left.delete(v); });
      }
      if (!pick.length && !files.length) { if (S.swood) swSet(null); return null; }
      return swPut(pick.map(g => ({ src: g.src + ':' + g.project, map: g.map })).concat(files), { sig });
    }).catch(e => { swBusy = null; if (root.console) console.warn('swood_names', e); return null; });
    return swBusy;
  };
  /* from the reportlist file (SWOOD "Report Lists to Excel", .xlsm / .xlsx): PARTLIST — SOLIDNAME, DETALĖS KODAS, DETALĖ — added to
     the ones already there (the same file again replaces itself) */
  API.swoodFile = function (file) {
    if (!file) return Promise.resolve(null);
    if (typeof XLSX === 'undefined') { toast(L2('Excel failui skaityti reikia interneto', 'Reading Excel needs internet')); return Promise.resolve(null); }
    const nrm = v => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
    return file.arrayBuffer().then(buf => {
      const wb = XLSX.read(buf, { type: 'array' }), names = wb.SheetNames.slice().sort((a, b) => (b === 'PARTLIST') - (a === 'PARTLIST'));
      for (const sn of names) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
        for (let h = 0; h < Math.min(rows.length, 40); h++) {
          const H = (rows[h] || []).map(nrm), cC = H.indexOf('DETALES KODAS'); if (cC < 0) continue;
          const cS = H.indexOf('SOLIDNAME') >= 0 ? H.indexOf('SOLIDNAME') : H.indexOf('SOLID NAME') >= 0 ? H.indexOf('SOLID NAME') : cC - 1;
          const cN = H.findIndex((v, i) => i > cC && (v === 'DETALE' || v === 'PART NAME' || v === 'PAVADINIMAS')); const cn = cN >= 0 ? cN : cC + 1;
          const map = {}; rows.slice(h + 1).forEach(r => { const so = String(r[cS] == null ? '' : r[cS]).trim(); if (!so || /^\d+ ?mm$/i.test(so)) return;
            map[so] = { c: String(r[cC] == null ? '' : r[cC]).trim(), n: String(r[cn] == null ? '' : r[cn]).trim() }; });
          if (!Object.keys(map).length) continue;
          const src = 'file:' + file.name, before = S.swood ? +S.swood.n || 0 : 0;
          const o = swPut(swParts().filter(p => p.src !== src).concat([{ src, map }]), S.swood && S.swood.sig ? { sig: S.swood.sig } : {});
          const mine = (o.parts.find(p => p.src === src) || {}).n || 0;
          toast(L2(`„${file.name}“: ${mine} detalių atpažinta · iš viso su kodais ${o.n} iš ${o.of}`, `“${file.name}”: ${mine} parts matched · ${o.n} of ${o.of} with codes in all`)
            + (mine === 0 ? L2(' — šio failo detalių modelyje nėra', ' — none of its parts are in the model') : o.n === before ? L2(' (naujų nepridėta)', ' (nothing new)') : ''));
          return S.swood;
        }
      }
      toast(L2(`„${file.name}“: nėra PARTLIST su stulpeliu „DETALĖS KODAS“`, `“${file.name}”: no PARTLIST with a “DETALĖS KODAS” column`)); return null;
    }).catch(e => { toast(L2('Ataskaitos perskaityti nepavyko: ', 'Could not read the report: ') + (e && e.message || e)); return null; });
  };
  API.swoodPick = function () {   // one or several reportlists at once
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsm,.xlsx,.xls'; inp.multiple = true;
    inp.onchange = () => { const fs = [...(inp.files || [])]; fs.reduce((pr, f) => pr.then(() => API.swoodFile(f)), Promise.resolve()).then(() => API.tab()); }; inp.click();
  };
  API.swoodFind = function () { toast(L2('Ieškoma kodų ShopFlow ir Nesting…', 'Looking for the codes in ShopFlow and Nesting…'));
    API.swoodAuto(true).then(o => { toast(o ? L2(`Su kodais: ${o.n} iš ${o.of} detalių`, `With codes: ${o.n} of ${o.of} parts`) : L2('Kodų nerasta — įkelkite SWOOD ataskaitą', 'No codes found — load the SWOOD report')); API.tab(); }); };
  API.swoodDrop = function (k) { const ps = swParts(); ps.splice(+k, 1); swPut(ps, S.swood && S.swood.sig ? { sig: S.swood.sig } : {}); API.tab(); };
  API.swoodOff = function () { swSet(null); API.tab(); };

  /* ------------------------------------------------------------------ the extra panels and worktops sheet(s)
     "Papildomos detalės ir stalviršiai": every row of the extra boards (the file's loose panels, fillers, covers, plinths, boards added
     here) and every worktop piece as cut — a list (size, material, edges, where) and each one drawn to scale with its sizes and banded edges */
  function extraItems(wts, all) {
    const mn = id => { const m = id && (S.materials || []).find(x => x.id === id); return m ? m.name : ''; };
    const items = [], shapes = {};   // the model's shaped loose boards: their outline by their solid's name
    (S.cabinets || []).forEach(c => { const G = geoOf(c); ((G && G.loose) || []).forEach(q => { if (q.solid && q.outline) shapes[q.solid] = q.outline; }); });
    (S.boards || []).forEach(b => { if (!(numv(b.L) > 0 && numv(b.W) > 0)) return;
      const note = String(b.note || ''), sm = swMatch(b.solid), name = sm ? swLabel(sm) : note.split(' · ')[0] || L2('Plokštė', 'Panel'), tm = /(\d+(?:[.,]\d+)?) ?mm/.exec(note);
      items.push({ kind: 'panel', name, qty: Math.max(1, numv(b.qty) || 1), L: numv(b.L), W: numv(b.W), T: numv(b.T) || (tm ? numv(tm[1]) : 18), mat: mn(b.mat) || linked(b.smat) || '',
        eL: Math.min(2, numv(b.lamL)), eW: Math.min(2, numv(b.lamW)), outline: b.solid && shapes[b.solid] || null }); });
    const noOf = id => { const k = all.findIndex(o => o.d.id === id || (o.c && o.c.id === id)); return k >= 0 ? k + 1 : null; };
    (wts || []).forEach(w => { if (!(numv(w.L) > 0 && numv(w.W) > 0)) return;
      const e = w.eb || {}, eL = ['eb1', 'eb2'].filter(k => e[k]).length, eW = ['eb3', 'eb4'].filter(k => e[k]).length;
      const cabs = (w.ids || []).map(noOf).filter(Boolean);
      items.push({ kind: 'top', name: w.name || L2('Stalviršis', 'Worktop'), qty: Math.max(1, numv(w.qty) || 1), L: numv(w.L), W: numv(w.W), T: numv(w.T), mat: w.mat || '', eL, eW,
        where: cabs.length ? L2('ant ', 'on ') + cabs.join(', ') : '', cuts: Array.isArray(w.cuts) ? w.cuts : [] }); });
    return items;
  }
  function extraSheets(LIB, items, meta, textPt, paper) {
    const K = LIB.DBDraw.kit(), out = [], lt = !(typeof LANG !== 'undefined' && LANG === 'en');
    const SW = 420, SH = 297, FR = 10, TBW = 180, TBH = 34;
    const fs = textPt > 0 ? textPt * 0.35278 / (String(paper).toUpperCase() === 'A4' ? 0.7071 : 1) : 2.4, rh = Math.max(4.4, fs * 1.6);
    const DEN = [1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100];
    /* the panels 8 a sheet, the worktops on sheets of their own (2 a sheet: their openings are measured) */
    const PER = 8, pages = [], pan0 = items.filter(it => it.kind !== 'top'), top0 = items.filter(it => it.kind === 'top');
    for (let i = 0; i < pan0.length; i += PER) pages.push(pan0.slice(i, i + PER));
    for (let i = 0; i < top0.length; i += 2) pages.push(top0.slice(i, i + 2));
    let k0 = 0;
    const edgesTxt = it => [it.eL ? it.eL + 'L' : '', it.eW ? it.eW + 'W' : ''].filter(Boolean).join(' ') || '—';
    pages.forEach((pg, pi) => {
      let svg = K.sheetOpen();
      const title = lt ? 'Papildomos detalės ir stalviršiai' : 'Extra panels and worktops';
      svg += K.viewTitle(FR + 6, FR + 9, title + (pages.length > 1 ? ' (' + (pi + 1) + '/' + pages.length + ')' : ''), '');
      /* the list, bottom left beside the title block */
      const cols = [{ w: 8, label: 'Nr' }, { w: 52, label: lt ? 'Pavadinimas' : 'Name' }, { w: 11, label: lt ? 'Vnt.' : 'Qty', align: 'end' }, { w: 14, label: 'L', align: 'end' },
        { w: 13, label: 'W', align: 'end' }, { w: 9, label: 'T', align: 'end' }, { w: 50, label: lt ? 'Medžiaga' : 'Material' }, { w: 15, label: lt ? 'Kr.' : 'Edges' }, { w: 30, label: lt ? 'Vieta' : 'Where' }];
      if (pi) k0 += pages[pi - 1].length; const rows = pg.map((it, j) => [String(k0 + j + 1), it.name, String(it.qty), String(Math.round(it.L)), String(Math.round(it.W)), String(Math.round(it.T)) || '', it.mat || '—', edgesTxt(it), it.where || (it.kind === 'top' ? '' : (lt ? 'atskirai' : 'loose'))]);
      const cw = cols.reduce((a, c) => a + c.w, 0), sc = Math.min(1, (SW - FR - TBW - 8 - (FR + 6)) / cw); cols.forEach(c => { c.w *= sc; });
      const tH = rh * (rows.length + 1), tY = SH - FR - 6 - tH;
      svg += K.txt(FR + 6, tY - 2, lt ? 'Sąrašas' : 'List', Math.max(3.2, fs * 1.1), { bold: true }) + K.table(FR + 6, tY, cols, rows, { rh, fs: Math.min(fs, rh / 1.5) }).svg;
      /* the drawings: a grid of cells, each piece to its own standard scale */
      /* panels in a grid of up to 4 a row, a worktop piece (long) on a row of its own */
      const gx = FR + 6, gy = FR + 16, gw = SW - 2 * FR - 12, gh = tY - 12 - gy;
      const pan = pg.filter(it => it.kind !== 'top'), tops = pg.filter(it => it.kind === 'top'), nc = Math.max(1, Math.min(4, pan.length));
      /* row heights: a worktop with openings gets more room (its dimensions must read) */
      const pRows = Math.ceil(pan.length / nc), wTop = it => (it.cuts || []).some(q => !q.inner) ? 2.4 : 1.2;
      const unit = gh / Math.max(1, pRows + tops.reduce((a, it) => a + wTop(it), 0)), cellOf = {}, cellH = {};
      pan.forEach((it, k) => { const j = pg.indexOf(it); cellOf[j] = [gx + (k % nc) * (gw / nc), gy + Math.floor(k / nc) * unit, gw / nc]; cellH[j] = unit; });
      let ty = gy + pRows * unit; tops.forEach(it => { const j = pg.indexOf(it); cellOf[j] = [gx, ty, gw]; cellH[j] = unit * wTop(it); ty += cellH[j]; });
      pg.forEach((it, j) => { const chei = cellH[j];
        const nCut = (it.cuts || []).filter(q => !q.inner).length;   // room for the openings' dimensions (above, right) and their note (below)
        const [cx, cy, cwid] = cellOf[j], room = [cwid - 26 - nCut * 14, chei - 24 - nCut * (6 + Math.max(3.4, fs * 1.4))];
        const want = Math.min(room[0] / it.L, room[1] / it.W), den = DEN.find(d => 1 / d <= want) || Math.ceil(1 / want), s = 1 / den;
        const w = it.L * s, h = it.W * s, x = cx + (cwid - nCut * 14 - w) / 2 + 4, y = cy + 12 + nCut * 6 + (room[1] - h) / 2;
        const fill = it.kind === 'top' ? '#e9e4d8' : '#f6f5f1';
        svg += K.txt(cx + 2, cy + 5, (k0 + j + 1) + '. ' + K.clip(it.name, 34), 2.8, { bold: true }) + K.txt(cx + 2, cy + 9, '1:' + den + ' · ' + Math.round(it.T) + ' mm' + (it.qty > 1 ? ' · ' + it.qty + (lt ? ' vnt.' : ' pcs') : ''), 2.2, { fill: '#55605a' });
        if (it.outline && it.outline.length > 2) {   // a shaped board: its outline (the blank dashed); a along its length, b along its width
          const ol = it.outline, aMax = Math.max(...ol.map(q => q[0])), flip = Math.abs(aMax - it.L) > 1 && Math.abs(aMax - it.W) <= 1;
          svg += K.rect(x, y, w, h, { w: 0.2, fill: 'none', dash: '1.6 0.9' });
          svg += `<path d="M${ol.map(q => { const a = flip ? q[1] : q[0], b = flip ? q[0] : q[1]; return (x + a * s).toFixed(2) + ' ' + (y + h - b * s).toFixed(2); }).join(' L')} Z" fill="${fill}" stroke="#1d2320" stroke-width="0.35"/>`;
          /* where the shape leaves the blank's edges: along the top (from the left) and the left side (from the bottom) */
          const P2 = ol.map(q => flip ? [q[1], q[0]] : q), r0 = v => String(Math.round(v * 10) / 10);
          const chain = (vals, mk) => { const v = [...new Set([0].concat(vals, [mk]).map(t => Math.round(t * 10) / 10))].sort((a, b) => a - b); return v.length > 2 ? v : null; };
          const topA = chain(P2.filter(q => q[1] >= it.W - 0.5).map(q => q[0]), it.L), leftB = chain(P2.filter(q => q[0] <= 0.5).map(q => q[1]), it.W);
          if (topA) for (let k = 0; k + 1 < topA.length; k++) svg += K.dim([x + topA[k] * s, y], [x + topA[k + 1] * s, y], [0, -1], 5, r0(topA[k + 1] - topA[k]));
          if (leftB) for (let k = 0; k + 1 < leftB.length; k++) svg += K.dim([x, y + h - leftB[k] * s], [x, y + h - leftB[k + 1] * s], [-1, 0], 13, r0(leftB[k + 1] - leftB[k]));
        } else
        svg += K.rect(x, y, w, h, { w: 0.35, fill });
        const heavy = (a, b) => K.line(a, b, 0.9, it.kind === 'top' ? '#d9730d' : '#1d2320');
        if (it.eL >= 1) svg += heavy([x, y + h], [x + w, y + h]); if (it.eL >= 2) svg += heavy([x, y], [x + w, y]);
        if (it.eW >= 1) svg += heavy([x, y], [x, y + h]); if (it.eW >= 2) svg += heavy([x + w, y], [x + w, y + h]);
        svg += K.dim([x, y + h], [x + w, y + h], [0, 1], 6, String(Math.round(it.L))) + K.dim([x, y + h], [x, y], [-1, 0], 6, String(Math.round(it.W)));
        const cuts = it.cuts || [];
        if (it.where && !cuts.length) svg += K.txt(x + w / 2, y + h / 2 + 1, it.where, Math.max(2.4, fs), { anchor: 'middle', fill: '#55605a' });
        /* the openings (sink, hob, tap holes): drawn where they are, measured from the left end and from the front edge (bottom) */
        let up = 0, side = 0; const r0 = v => String(Math.round(v * 10) / 10);
        cuts.forEach((q, n) => {
          const qx = x + q.x * s, qw = q.w * s, qd = q.d * s, qy = y + h - (q.y + q.d) * s;
          if (q.kind === 'hole') { svg += q.round ? `<circle cx="${(qx + qw / 2).toFixed(2)}" cy="${(qy + qd / 2).toFixed(2)}" r="${(qw / 2).toFixed(2)}" fill="#fff" stroke="#1d2320" stroke-width="0.3"/>` : K.rect(qx, qy, qw, qd, { w: 0.3, fill: '#fff' }); }
          else svg += K.rect(qx, qy, qw, qd, { w: q.inner ? 0.3 : 0.45, fill: q.rebate ? '#f3efe6' : '#fff' });
          if (q.inner) return;   // the cut inside a rebate: its size is in the note, the rebate carries the places
          up++; side++;
          svg += K.dim([x, y], [qx, y], [0, -1], 6 * up, r0(q.x)) + K.dim([qx, y], [qx + qw, y], [0, -1], 6 * up, r0(q.w));
          svg += K.dim([x + w, y + h], [x + w, qy + qd], [1, 0], 7 * side, r0(q.y)) + K.dim([x + w, qy + qd], [x + w, qy], [1, 0], 7 * side, r0(q.d));
        });
        if (cuts.length) {   // in words too, as the workshop reads them
          const nm = q => q.kind === 'sink' ? L2('Plautuvė', 'Sink') : q.kind === 'hob' ? L2('Kaitlentė', 'Hob') : q.kind === 'hole' ? (q.round ? L2('Skylė Ø', 'Hole Ø') : L2('Skylė', 'Hole')) : L2('Išpjova', 'Cut-out');
          const lines = cuts.filter(q => !q.inner).map(q => { const inn = cuts.find(p => p.inner && p.x >= q.x && p.x + p.w <= q.x + q.w + 0.5 && p.y >= q.y && p.y + p.d <= q.y + q.d + 0.5);
            return nm(q) + ': ' + (q.kind === 'hole' && q.round ? r0(q.w) : r0(q.w) + '×' + r0(q.d)) + (q.rebate ? ' ' + L2('įleidimas, gylis ', 'rebate, depth ') + r0(q.rebate) + (inn ? ' · ' + L2('išpjova ', 'cut ') + r0(inn.w) + '×' + r0(inn.d) : '') : '')
              + ' · ' + L2('nuo kairės ', 'from left ') + r0(q.x) + ' · ' + L2('nuo priekio ', 'from front ') + r0(q.y); });
          lines.forEach((t, k) => { svg += K.txt(cx + 2, cy + chei - 6 - (lines.length - 1 - k) * Math.max(3.4, fs * 1.4), t, Math.max(2.3, fs * 0.95), { fill: '#1d2320' }); });
        }
      });
      svg += K.txt(FR + 6, SH - FR - 2, lt ? 'Storos linijos — laminuoti kraštai (stalviršio — oranžinės). Matmenys mm.' : 'Heavy lines — banded edges (worktops: orange). Sizes in mm.', 2, { fill: '#6b736e' });
      out.push({ title: title + (pages.length > 1 ? ' ' + (pi + 1) : ''), extra: true, make: m => svg + K.titleBlock(Object.assign({}, meta, m, { title, scale: lt ? 'kaip nurodyta' : 'as shown' })) + '</svg>' });
    });
    return out;
  }

  API.count = () => (hasS() && S.cabinets || []).filter(c => !c.dishwasher || c.bldDef || geoOf(c)).length;
  API.sheets = function (paper, opt) {
    opt = opt || {};
    if (!API.count()) return Promise.resolve(null);
    return Promise.all([opt.builder ? libB() : lib(), texMap(), swOnce()]).then(([LIB, TX]) => {
      const B = opt.builder ? LIB : null;
      /* the order and numbers of the file (its SP numbers, its loose panels in their places), then the cabinets made here */
      const file = (S.bld && S.bld.src === 'file' && Array.isArray(S.bld.panels)) ? S.bld.panels : [];
      const ent = (S.cabinets || []).map((c, k) => ({ c, no: c.bld && c.bld.no > 0 && (c.bldDef || geoOf(c)) ? +c.bld.no : null, k }))
        .concat(file.map((p, k) => ({ panel: p, no: +p.no || null, k: 1e6 + k })));
      ent.sort((a, b) => (a.no == null) - (b.no == null) || (a.no || 0) - (b.no || 0) || a.k - b.k);
      const all = [], infos = [];
      ent.forEach(e => { const o = e.panel ? anyDef(null, LIB.DBEngine, all.length, Object.assign({}, e.panel.def, { id: 'pnl_' + e.panel.id }), B) : anyDef(e.c, LIB.DBEngine, all.length, null, B);
        if (o) { all.push({ c: e.c || null, panel: e.panel || null, d: o.d }); infos.push({ r: o.r }); } });
      const cs = all.filter(o => o.c).map(o => o.c);
      if (!cs.length) return null;
      if (!B) LIB.DBDrawTex = opt.tex === false ? null : Object.keys(TX).length ? TX : null;
      const ids = new Set(all.map(o => o.d.id)), lay = S.layout ? clone(S.layout) : null;
      if (lay && lay.items) {
        Object.keys(lay.items).forEach(k => { if (!ids.has(k)) delete lay.items[k]; });
        const pd = lay.pad, W = lay.walls || [];   // the room as in the file: the margins added for editing taken off again
        if (pd && W.length) {
          let sOK = false;
          if (pd.s > 0 && num0(W[0].len) === pd.len0 && Object.keys(lay.items).every(k => +lay.items[k].wall !== 0 || num0(lay.items[k].x) >= pd.s)) {
            Object.keys(lay.items).forEach(k => { const it = lay.items[k]; if (+it.wall === 0) it.x = num0(it.x) - pd.s; });
            (lay.openings || []).forEach(o => { if (+o.wall === 0 && o.x != null) o.x = num0(o.x) - pd.s; });
            (lay.points || []).forEach(o => { if (+o.wall === 0 && o.x != null) o.x = num0(o.x) - pd.s; });
            (lay.stepObjs || []).forEach(o => { if (+o.wall === 0) { o.a0 = num0(o.a0) - pd.s; o.a1 = num0(o.a1) - pd.s; } });
            W[0].len = num0(W[0].len) - pd.s; sOK = true; }
          const li = pd.last != null ? pd.last : W.length - 1, lw = W[li];
          if (pd.e > 0 && lw && num0(lw.len) === pd.lenL - (li === 0 && sOK ? pd.s : 0)) lw.len = num0(lw.len) - pd.e;
          if (pd.h != null && num0(lay.roomH) === pd.h && pd.h0 > 0) lay.roomH = pd.h0;
        }
        all.forEach(o => { if (o.panel && o.panel.item) lay.items[o.d.id] = clone(o.panel.item); });
      }
      const name = S.projectName || (S.bld && S.bld.name) || 'Projektas';
      const look = {}, LM = lookMap();   // a photo's own colour where a flat fill is drawn (the drawings do not wait for it to decode)
      Object.keys(LM).forEach(n => { const t = TX[String(n).trim()]; look[n] = opt.tex === false && LM[n].color ? { color: LM[n].color } : t && t.avg ? { color: t.avg } : { color: LM[n].color }; });
      const proj = { name, cabinets: all.map(o => o.d), layout: lay, look };
      withLoose(LIB.DBEngine);
      proj.cabinets.forEach(d => {   // the loose boards in the list of the cabinet they are drawn with
        (d.stepLoose || []).forEach(q => { const e = q.eb || {}; (d.extras = d.extras || []).push({ kind: 'loose', name: q.name, L: q.L, W: q.W, T: q.T, qty: 1, mat: q.mat || '',
          e1: !!e.y0, e2: !!e.y1, e3: !!e.x0, e4: !!e.x1 }); }); });
      if (LIB.DBLook) LIB.DBLook.set(proj.look);
      const wts = ((S.bld && S.bld.stepWorktops) || []).map(p => { const m = swMatch(p.solid);
        return Object.assign({}, p, { cab: all.findIndex(o => o.d.id === p.ids[0]) + 1, mat: linked(p.mat) }, m ? { name: swLabel(m), label: swLabel(m), code: m.c || '' } : {}); }).filter(p => p.cab > 0);
      try {   // the other cabinets' worktops: joined as the cabinet builder joins them
        const sub = { name, cabinets: all.map(o => geoOf(o.c) ? Object.assign({}, o.d, { worktop: null }) : o.d), layout: lay, look };
        (B ? B.worktopPieces(sub) : worktopPieces(sub, LIB.DBEngine, LIB.DBRoom)).pieces.forEach(p => { if (!wts.some(q => q.ids && q.ids.some(id => p.ids.indexOf(id) >= 0))) wts.push(p); });
      } catch (e) { if (root.console) console.warn('worktops', e); }
      const list = LIB.DBDraw.sheets(proj, infos, { lang: typeof LANG !== 'undefined' && LANG === 'en' ? 'en' : 'lt', project: name, date: new Date().toISOString().slice(0, 10),
        paper: paper || 'A4', only: opt.onlyId ? Math.max(-1, all.findIndex(o => o.c && o.c.id === opt.onlyId)) : opt.only == null ? null : opt.only, worktops: wts.length ? wts : null, RM: LIB.DBRoom, parts: !!opt.parts, nofrWalls: !!opt.nofrWalls, textPt: opt.textPt === undefined ? 11 : opt.textPt });
      let out = list;
      if (!opt.parts && !opt.furn && opt.extra !== false && (opt.only == null && !opt.onlyId || opt.extraOnly)) {   // the extra panels and worktops: after the cabinets
        const ex = extraSheets(LIB, extraItems(wts, all), { project: name, date: new Date().toISOString().slice(0, 10), paper: paper || 'A4' }, opt.textPt === undefined ? 11 : opt.textPt, paper || 'A4');
        if (ex.length) { const N = list.length + ex.length;
          list.forEach((x, k) => { x.svg = x.svg.replace(new RegExp('>' + (k + 1) + ' / ' + list.length + '<'), '>' + (k + 1) + ' / ' + N + '<'); });
          ex.forEach((x, k) => { x.svg = x.make({ no: list.length + k + 1, of: N }); delete x.make; });
          out = opt.extraOnly ? ex : list.concat(ex); }
        else if (opt.extraOnly) out = [];
      }
      if (opt.furn) { out = list.filter(x => x.cab == null && !x.extra); out.forEach((x, k) => { x.svg = x.svg.replace(/>\d+ \/ \d+</, '>' + (k + 1) + ' / ' + out.length + '<'); }); }
      /* the workshop calls the cabinets SP1, SP2 … (ShopFlow and Surinkimas too): "Spintelė 10 „X“" → "SP10 „X“" */
      out.forEach(x => { if (!x) return; if (x.title) x.title = String(x.title).replace(/^(Spintelė|Cabinet) (\d+)\b/, 'SP$2');
        if (x.svg) x.svg = x.svg.replace(/>(Spintelė|Cabinet) (\d+)\b/g, '>SP$2'); });
      /* every drawn cabinet's parts as ShopFlow knows them (the assembly station opens the sheet of a scanned part's cabinet):
         the model's solid (SWOOD SOLIDNAME), its label code, the builder's part name */
      const pIds = (q, add) => { if (!q) return; [q.solid, q.code, q.name].forEach(v => { if (v) add(String(v)); }); const m = q.solid && swMatch(q.solid); if (m && m.c) add(m.c); };
      const partsOf = all.map((o, k) => { const set = new Set(), add = v => set.add(v);
        ((infos[k] && infos[k].r && infos[k].r.panels) || []).forEach(p => pIds(p, add)); (o.d.stepLoose || []).forEach(q => pIds(q, add));
        ((o.d.extras || [])).forEach(x => { if (x && x.solid) pIds(x, add); }); return [...set]; });
      const extraParts = [...new Set([].concat(...wts.map(w => { const a = []; pIds(w, v => a.push(v)); return a; }),
        ...(S.boards || []).map(b => { const a = []; pIds({ solid: b.solid }, v => a.push(v)); return a; })))];
      /* the cabinets' boards in 3-D for the assembly station (Surinkimas): each board's size, place and outline in the cabinet's
         own axes (x right, y front → back, z up; a point = o + a·u + b·v − c·n), its names (SOLIDNAME, label code) and colour */
      const r1m = v => Math.round(v * 10) / 10, rv = a => (a || []).map(r1m);
      const colOf = m => { const l = m && (LM[m] || look[m]); return l && l.color || ''; };
      const model3d = { v: 1, project: name, cabinets: all.map((o, k) => {
        const ps = [];
        ((infos[k] && infos[k].r && infos[k].r.panels) || []).forEach(p => { if (!p || !p.place || !(p.L > 0 && p.W > 0 && p.T > 0)) return;
          const m = p.solid && swMatch(p.solid);
          ps.push({ n: p.name || '', s: p.solid || '', c: p.code || (m && m.c) || '', r: p.role || '', L: r1m(p.L), W: r1m(p.W), T: r1m(p.T),
            o: rv(p.place.o), u: rv(p.place.u), v: rv(p.place.v), w: rv(p.place.n), ol: p.outline || undefined, col: colOf(p.mat), dr: p.drawerOf ? 1 : undefined }); });
        (o.d.stepLoose || []).forEach(q => { if (!q || q.x1 == null) return; const m = q.solid && swMatch(q.solid);
          ps.push({ n: q.name || '', s: q.solid || '', c: q.code || (m && m.c) || '', r: 'loose', box: [q.x0, q.y0, q.z0, q.x1, q.y1, q.z1].map(r1m), col: colOf(q.mat) }); });
        return { no: k + 1, name: (o.c && o.c.name) || (o.d && o.d.name) || '', parts: ps };
      }) };
      return { LIB, list: out, name, cabs: cs, partsOf, extraParts, model3d, cabNames: all.map(o => (o.c && o.c.name) || (o.d && o.d.name) || ''),
        order: all.map((o, k) => o.c ? { id: o.c.id, no: k + 1, name: o.c.name || '' } : null).filter(Boolean) };
    });
  };
  API.drawings = function (paper) {
    if (!API.count()) { toast(L2('Nėra spintelių brėžiniams', 'No cabinets to draw')); return; }
    toast(L2('Ruošiami brėžiniai…', 'Making the drawings…'));
    API.sheets(paper).then(o => {
      if (!o || !o.list.length) { toast(L2('Brėžinių nėra', 'No drawings')); return; }
      return o.LIB.DBDraw.pdf(o.list, { paper: paper || 'A4', title: o.name + ' breziniai', progress: (i, n) => toast(L2(`Brėžiniai: lapas ${i} iš ${n}…`, `Drawings: sheet ${i} of ${n}…`)) }).then(bytes => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        a.download = String(o.name).replace(/[\\/:*?"<>|]+/g, '_') + '_BREZINIAI.pdf'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        toast(L2(`Brėžiniai: ${o.list.length} lapai — PDF atsisiųstas`, `Drawings: ${o.list.length} sheets — PDF downloaded`));
      });
    }).catch(e => { if (root.console) console.error(e); toast(L2('Brėžinių sukurti nepavyko: ', 'The drawings failed: ') + (e && e.message || e)); });
  };

  /* ------------------------------------------------------------------ the drawings into a ShopFlow project
     As the cabinet builder hands them over (shopflow-app/builder-link.js): the A3 assembly sheets, each with the parts of its
     cabinet, through IndexedDB "db-handoff" → "drawings_offer"; ShopFlow (?from=drawings) asks which project they belong to (the
     ones whose parts match first) and attaches them — the assembly station (Surinkimas) then opens the sheet of the scanned part's
     cabinet. Sending again replaces the sheets sent before for this project. */
  function idbPut(key, val) {
    return new Promise((res, rej) => {
      if (!root.indexedDB) return rej(new Error('IndexedDB'));
      const rq = indexedDB.open('db-handoff', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onerror = () => rej(rq.error);
      rq.onsuccess = () => { const db = rq.result, tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(val, key);
        tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => { db.close(); rej(tx.error); }; };
    });
  }
  /* the drawings into ShopFlow: the same PDF as the PDF button (all assembly sheets, with the cabinet text the assembly
     station reads). ShopFlow puts it on the projects that had it before — as the production drawing's new version — or,
     the first time (or with pick), asks which projects (shopflow-app/builder-link.js DrawLink). */
  API.toShopflow = function (pick) {
    if (!API.count()) { toast(L2('Nėra spintelių brėžiniams', 'No cabinets to draw')); return; }
    const w = root.open('about:blank', '_blank');   // now, while the click still counts (a popup opened later is blocked)
    toast(L2('Ruošiamas PDF ShopFlow…', 'Making the PDF for ShopFlow…'));
    API.sheets(DW.paper, { builder: true, textPt: DW.pt, tex: false }).then(o => {
      const list = o ? o.list.filter(x => x && x.svg && !x.part) : [];
      if (!list.length || !o.LIB) { if (w) w.close(); toast(L2('Brėžinių nėra', 'No drawings')); return; }
      const tags = list.map(x => x.cab != null ? [x.title || ''].concat(o.cabNames[x.cab] || [], o.partsOf[x.cab] || []) : x.extra ? [x.title || ''].concat(o.extraParts || []) : [x.title || '']);
      const parts = []; (o.partsOf || []).forEach(a => (a || []).forEach(n => parts.push(n))); (o.extraParts || []).forEach(n => parts.push(n));
      return o.LIB.DBDraw.pdf(list, { paper: DW.paper, title: fileName(''), progress: (i, n) => toast(L2(`PDF ShopFlow: lapas ${i} iš ${n}…`, `PDF for ShopFlow: sheet ${i} of ${n}…`)) }).then(raw => {
        const bytes = pdfTag(raw, tags, o.model3d), name = fileName('_breziniai.pdf'), key = 'offer:' + (S.projectName || o.name || '');
        return idbPut('drawings_offer', { project: key, at: Date.now(), name, n: list.length, pdf: new Blob([bytes], { type: 'application/pdf' }), parts: parts.slice(0, 4000) }).then(() => {
          try { localStorage.setItem('dbShopflowDrawings', JSON.stringify({ at: Date.now(), key, project: o.name, client: S.client || S.clientName || '', n: list.length, pick: !!pick })); } catch (e) {}
          const url = new URL('../shopflow-app/?from=drawings', location.href).href;
          if (w) w.location.href = url; else root.open(url, '_blank');
          toast(L2(`ShopFlow: ${name} · ${list.length} lap.`, `ShopFlow: ${name} · ${list.length} sheets`));
        });
      });
    }).catch(e => { if (w) w.close(); if (root.console) console.error(e); toast(L2('Nepavyko paruošti brėžinių: ', 'The drawings failed: ') + (e && e.message || e)); });
  };

  /* ------------------------------------------------------------------ the drawings tab (as the Builder's Brėžiniai) */
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const DW = { only: 'all', paper: lsGet('dbBrez.paper', 'A3'), pt: +lsGet('dbBrez.pt', '9') || 0, set: 'asm', open: null, list: null, key: null, busy: false, cabs: [] };
  const fileName = (sfx) => String(S.projectName || (S.bld && S.bld.name) || 'Projektas').replace(/[\\/:*?"<>|]+/g, '_') + sfx;
  function dwKey() { return JSON.stringify([S.swood && [S.swood.src, S.swood.at], S.cabinets, S.layout, S.looks, S.bldLink, S.materials && S.materials.map(m => m.id + m.name), DW.only, DW.paper, DW.set, DW.pt, typeof LANG !== 'undefined' && LANG]); }
  function dwBuild() {
    const k = dwKey(); if (DW.list && DW.key === k) return Promise.resolve(DW.list);
    if (DW.only !== 'all' && DW.only !== 'furn' && !(S.cabinets || []).some(c => 'c:' + c.id === DW.only)) DW.only = 'all';
    DW.busy = true;
    return API.sheets(DW.paper, { onlyId: String(DW.only).indexOf('c:') === 0 ? DW.only.slice(2) : null, parts: DW.set === 'parts', extraOnly: DW.only === 'extra', only: DW.only === 'extra' ? -1 : null, furn: DW.only === 'furn', textPt: DW.pt > 0 ? DW.pt : null, tex: false, builder: true }).then(o => {
      DW.busy = false; DW.list = o ? o.list : []; DW.key = dwKey(); DW.lib = o && o.LIB; DW.cabs = o ? o.order : [];
      DW.parts = o ? { of: o.partsOf || [], names: o.cabNames || [], extra: o.extraParts || [] } : null; DW.model3d = o ? o.model3d : null; return DW.list; });
  }
  const thumb = x => x._uri || (x._uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x.svg));
  /* ------------------------------------------------------------------ the PDF's hidden text layer
     The PDF pages are pictures, so nothing on them can be found by its text. Each page gets an invisible
     line of text: |sheet title|cabinet name|each of its parts' SolidWorks name, label code, name| — the
     assembly station (ShopFlow Surinkimas) opens the page holding the scanned part's cabinet by it, and
     any PDF viewer's search finds a cabinet. Added as an incremental update (the picture pages stay as
     DBDraw.pdf wrote them); if anything in the file is not as expected the PDF is left as it was. */
  function pageTags(list) {
    const P = DW.parts || { of: [], names: [], extra: [] };
    return list.map(x => {
      if (!x || x.part) return [];
      const t = [x.title || ''];
      if (x.cab != null) return t.concat(P.names[x.cab] || [], P.of[x.cab] || []);
      if (x.extra) return t.concat(P.extra);
      return t;
    });
  }
  /* model (optional): the cabinets in 3-D (API.sheets → model3d), embedded in the PDF as the attachment surinkimas-3d.json —
     the assembly station shows the scanned part's cabinet in 3-D from it, the part lit */
  function pdfTag(bytes, tags, model) {
    try {
      if ((!tags.some(t => t && t.length) && !model) || typeof TextDecoder !== 'function') return bytes;
      const L1 = new TextDecoder('latin1'), enc = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
      const tail = L1.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
      const sx = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail), sz = /\/Size (\d+)/.exec(tail.slice(tail.lastIndexOf('trailer')));
      if (!sx || !sz) return bytes;
      const xref = +sx[1], size = +sz[1];
      const xt = L1.decode(bytes.subarray(xref, Math.min(bytes.length, xref + 32 + 20 * size)));
      const hd = /^xref\s+0 (\d+)\s*\n/.exec(xt); if (!hd || +hd[1] !== size) return bytes;
      const offs = []; xt.slice(hd[0].length).replace(/(\d{10}) \d{5} ([nf])/g, (m0, o, f) => { offs.push(f === 'n' ? +o : -1); return m0; });
      if (offs.length < size) return bytes;
      const objAt = n => { const o = offs[n]; if (!(o >= 0)) return null; const t = L1.decode(bytes.subarray(o, Math.min(bytes.length, o + 2048))), e = t.indexOf('endobj'), h = t.indexOf(' obj');
        return e > 0 && h > 0 ? t.slice(h + 4, e).trim() : null; };
      const pages = objAt(2), kids = pages && /\/Kids \[([^\]]*)\]/.exec(pages); if (!kids) return bytes;
      const pnums = kids[1].trim().split(/\s+0\s+R\s*/).filter(Boolean).map(Number);
      if (pnums.length !== tags.length) return bytes;
      const esc = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[„“”]/g, '"').replace(/[^\x20-\x7e]/g, '?').replace(/\|/g, '/').replace(/[()\\]/g, m => '\\' + m);
      let out = '', next = size; const base = bytes.length, add = [], fontN = next++;
      const put = (n, body) => { add.push([n, base + out.length]); out += n + ' 0 obj\n' + body + '\nendobj\n'; };
      put(fontN, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      let done = 0;
      pnums.forEach((pn, i) => {
        const items = [...new Set((tags[i] || []).map(esc).map(v => v.trim()).filter(Boolean))]; if (!items.length) return;
        const dict = objAt(pn); if (!dict || dict.indexOf('/Resources <<') < 0 || !/\/Contents \d+ 0 R/.test(dict)) return;
        const mb = /\/MediaBox \[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(dict), ph = mb ? +mb[2] : 842;
        const lines = []; let cur = '|';
        items.forEach(v => { if (cur.length + v.length > 180 && cur.length > 1) { lines.push(cur); cur = '|'; } cur += v + '|'; }); lines.push(cur);
        const cs = 'BT 3 Tr /DBT 2 Tf 2.4 TL 6 ' + (ph - 6).toFixed(2) + ' Td ' + lines.map(l => '(' + l + ') Tj T*').join(' ') + ' ET';
        const tn = next++;
        put(tn, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
        put(pn, dict.replace('/Resources <<', '/Resources << /Font << /DBT ' + fontN + ' 0 R >>').replace(/\/Contents (\d+ 0 R)/, '/Contents [$1 ' + tn + ' 0 R]'));
        done++;
      });
      if (model && model.cabinets && model.cabinets.length) {   // the 3-D model: an embedded file, named in the catalogue
        const cat = objAt(1);
        if (cat && /\/Type \/Catalog/.test(cat) && cat.indexOf('/Names') < 0) {
          const js = JSON.stringify(model).replace(/[\u007f-\uffff]/g, ch => '\\u' + ('000' + ch.charCodeAt(0).toString(16)).slice(-4));
          const ef = next++, fs = next++;
          put(ef, '<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length ' + js.length + ' >>\nstream\n' + js + '\nendstream');
          put(fs, '<< /Type /Filespec /F (surinkimas-3d.json) /UF (surinkimas-3d.json) /EF << /F ' + ef + ' 0 R >> /Desc (Surinkimas 3D) >>');
          put(1, cat.replace(/>>\s*$/, '/Names << /EmbeddedFiles << /Names [(surinkimas-3d.json) ' + fs + ' 0 R] >> >> >>'));
          done++;
        }
      }
      if (!done) return bytes;
      add.sort((a, b) => a[0] - b[0]);
      const x0 = base + out.length; let xs = 'xref\n';
      add.forEach(([n, o]) => { xs += n + ' 1\n' + ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
      const tr = /trailer\s*<<([\s\S]*?)>>\s*startxref/.exec(tail), keep = tr ? tr[1].replace(/\/Size \d+/, '').replace(/\/Prev \d+/, '').trim() : '/Root 1 0 R';
      out += xs + 'trailer\n<< /Size ' + next + ' ' + keep + ' /Prev ' + xref + ' >>\nstartxref\n' + x0 + '\n%%EOF\n';
      const res = new Uint8Array(base + out.length); res.set(bytes, 0); res.set(enc(out), base); return res;
    } catch (e) { if (root.console) console.warn('PDF text layer', e); return bytes; }
  }
  function savePdf(list, sfx) {
    if (!list || !list.length || !DW.lib) return;
    toast(L2('Ruošiamas PDF…', 'Making the PDF…'));
    const tags = pageTags(list);
    DW.lib.DBDraw.pdf(list, { paper: DW.paper, title: fileName(''), progress: (i, n) => toast(L2(`PDF: lapas ${i} iš ${n}…`, `PDF: sheet ${i} of ${n}…`)) }).then(raw => { const bytes = pdfTag(raw, tags, DW.set === 'parts' ? null : DW.model3d), tagged = bytes !== raw;
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = fileName(sfx + '.pdf');
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(L2(`PDF atsisiųstas: ${list.length} lap.`, `PDF downloaded: ${list.length} sheets`) + (tagged ? L2(' · su spintelių žymomis Surinkimui ✓', ' · with cabinet markers for Surinkimas ✓') : ''));
    }).catch(e => toast(L2('PDF nepavyko: ', 'The PDF failed: ') + (e && e.message || e)));
  }
  API._pdfTag = pdfTag;   // for tests
  /* ------------------------------------------------------------------ for the customer: realistic pictures, the layout and the walls
     (no assembly or part drawings). The pictures: photo-view.js (DBShot.shots), drawn on a canvas — kept for the session, made
     again with the button. */
  const CU = { shots: null, sheets: null, busy: false, prog: '', err: '', withViews: lsGet('dbBrez.custViews', '1') !== '0', LIB: null };
  const xe = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function custSvg(img, o) {   // an A3 page: the picture and a line of text under it (o.cover: the first page, the project's name big)
    const F = 'Inter, Arial, Helvetica, sans-serif', name = S.projectName || (S.bld && S.bld.name) || '', client = S.client || S.clientName || '';
    const date = new Date().toISOString().slice(0, 10);
    const im = (x, y, w, h) => `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" href="${img.url}" xlink:href="${img.url}"/>`;
    let b = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 420 297" width="420mm" height="297mm" font-family="${F}"><rect x="0" y="0" width="420" height="297" fill="#ffffff"/>`;
    if (o.cover) b += im(0, 0, 420, 232) + `<text x="18" y="256" font-size="13" font-weight="700" fill="#1c1f1d">${xe(name)}</text>`
      + `<text x="18" y="268" font-size="5" fill="#5c625e">${xe([client, L2('Vizualizacijos', 'Visualisations')].filter(Boolean).join(' · '))}</text>`
      + `<text x="402" y="256" font-size="7" font-weight="700" fill="#1c1f1d" text-anchor="end" letter-spacing="0.6">DĖDĖS BALDAI</text>`
      + `<text x="402" y="266" font-size="4" fill="#7a807c" text-anchor="end">${date}</text>`;
    else b += im(12, 12, 396, 252) + `<text x="12" y="279" font-size="6" font-weight="700" fill="#1c1f1d">${xe(o.title)}</text>`
      + `<text x="12" y="287" font-size="3.6" fill="#7a807c">${xe(L2('Vizualizacija — spalvos ir tekstūros gali šiek tiek skirtis nuo tikrų medžiagų', 'Visualisation — colours and textures may differ slightly from the real materials'))}</text>`
      + `<text x="408" y="279" font-size="5" font-weight="700" fill="#1c1f1d" text-anchor="end" letter-spacing="0.5">DĖDĖS BALDAI</text>`
      + `<text x="408" y="287" font-size="3.6" fill="#7a807c" text-anchor="end">${xe(name)} · ${o.no} / ${o.of}</text>`;
    return b + '</svg>';
  }
  /* the pages: a cover, a page per picture, then (if wanted) the layout and the wall views as the drawings have them */
  function custBuild() {
    const sh = CU.shots || []; if (!sh.length) { CU.sheets = []; return Promise.resolve(); }
    const more = CU.withViews ? API.sheets(DW.paper, { builder: true, textPt: DW.pt > 0 ? DW.pt : 0, tex: true, nofrWalls: true }).then(o => { CU.LIB = o && o.LIB; return o ? o.list.filter(x => x && !x.part && x.cab == null && (x.id === 'layout' || /^wallnf\d/.test(x.id || ''))) : []; }).catch(() => [])
      : libB().then(LIB => { CU.LIB = LIB; return []; }).catch(() => []);
    return more.then(views => {
      const n = 1 + sh.length + views.length;
      CU.sheets = [{ title: L2('Viršelis', 'Cover'), svg: custSvg(sh[0], { cover: true }) }]
        .concat(sh.map((x, k) => ({ title: x.title, svg: custSvg(x, { title: x.title, no: k + 2, of: n }) })))
        .concat(views.map(v => ({ title: v.title, svg: v.svg })));
    });
  }
  API.custMake = function () {
    if (CU.busy) return;
    if (!root.DBShot) { toast(L2('Vaizdų modulis neįkeltas', 'The pictures module is not loaded')); return; }
    const d = typeof root.rmData === 'function' ? root.rmData() : null;
    if (!d || !d.proj || !d.proj.cabinets.length || !Object.keys((d.proj.layout && d.proj.layout.items) || {}).length) { toast(L2('Pirma sustatykite baldus („Baldai“)', 'Place the furniture first (“Room”)')); return; }
    applyLooks();
    Object.assign(CU, { busy: true, err: '', prog: L2('Ruošiama…', 'Preparing…') }); API.tab();
    const tq = root.__custShot || {};   // (tests: a smaller, quicker picture)
    root.DBShot.shots({ proj: d.proj, infos: d.infos, w: tq.w || 1920, h: tq.h || 1200, ss: tq.ss,
      progress: (i, n, f, t) => { CU.prog = `${L2('Vaizdas', 'Picture')} ${i} / ${n} · ${t}${f >= 1 ? ' ✓' : '…'}`; const e = document.getElementById('custProg'); if (e) e.textContent = CU.prog; } })
      .then(list => { CU.shots = list; return custBuild(); })
      .then(() => { CU.busy = false; API.tab(); toast(L2('Vizualizacijos paruoštos', 'The visualisations are ready')); })
      .catch(e => { CU.busy = false; CU.err = String(e && e.message || e); API.tab(); });
  };
  API.custViews = on => { CU.withViews = !!on; try { localStorage.setItem('dbBrez.custViews', on ? '1' : '0'); } catch (e) {} if (CU.shots) custBuild().then(() => API.tab()); else API.tab(); };
  API.custPdf = function (i) {
    const l = CU.sheets || []; if (!l.length || !CU.LIB) return; const list = i == null ? l : [l[i]].filter(Boolean);
    toast(L2('Ruošiamas PDF…', 'Making the PDF…'));
    CU.LIB.DBDraw.pdf(list, { paper: 'A3', px: 3200, title: fileName(''), progress: (k, n) => toast(L2(`PDF: lapas ${k} iš ${n}…`, `PDF: sheet ${k} of ${n}…`)) }).then(bytes => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = fileName(i == null ? '_vizualizacijos.pdf' : '_vizualizacija_' + (i + 1) + '.pdf');
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(L2(`PDF klientui: ${list.length} lap.`, `Customer PDF: ${list.length} sheets`)); }).catch(e => toast(L2('PDF nepavyko: ', 'The PDF failed: ') + (e && e.message || e)));
  };
  API.custJpg = function (k) { const x = (CU.shots || [])[k]; if (!x) return; const a = document.createElement('a'); a.href = x.url; a.download = fileName('_' + String(x.title).replace(/[^\wĄČĘĖĮŠŲŪŽąčęėįšųūž]+/g, '_') + '.jpg'); document.body.appendChild(a); a.click(); a.remove(); };
  function custTab(el) {
    const T = (lt, en) => L2(lt, en), seg = (v, l) => `<button type="button" class="btn${DW.set === v ? ' on' : ''}" onclick="DBStepViews.dwSet('${v}')">${l}</button>`, list = CU.sheets || [];
    let h = `<div class="drw"><div class="card drwhead"><div><h2>${T('Vizualizacijos klientui', 'For the customer')}${list.length ? ` <span class="muted">· ${list.length} ${T('lap.', 'sheets')}</span>` : ''}</h2>
      <p class="muted" style="margin:4px 0 10px;max-width:760px">${T('Realistiški patalpos vaizdai perspektyvoje (spalvos ir tekstūros — iš medžiagų išvaizdos, su šešėliais), baldų išdėstymas ir sienų vaizdai. Be surinkimo ir detalių brėžinių.', 'Realistic pictures of the room in perspective (colours and textures from the materials’ looks, with shadows), the furniture layout and the wall views. No assembly or part drawings.')}</p>
      <div class="drwseg">${seg('asm', T('Surinkimo brėžiniai', 'Assembly drawings'))}${seg('parts', T('Detalių brėžiniai', 'Part drawings'))}${seg('cust', T('Klientui', 'For the customer'))}</div></div>
      <div class="drwctl"><button type="button" class="btn ${CU.shots ? '' : 'primary '}big" onclick="DBStepViews.custMake()"${CU.busy ? ' disabled' : ''}>📷 ${CU.shots ? T('Perkurti vaizdus', 'Make the pictures again') : T('Kurti vaizdus', 'Make the pictures')}</button>
        <label class="f drwck"><input type="checkbox"${CU.withViews ? ' checked' : ''} onchange="DBStepViews.custViews(this.checked)"> ${T('Pridėti išdėstymą ir sienų vaizdus be fasadų (su vidaus matmenimis)', 'Add the layout and the walls without fronts (measured inside)')}</label>
        <button type="button" class="btn ${CU.shots ? 'primary ' : ''}big" onclick="DBStepViews.custPdf()"${list.length && !CU.busy ? '' : ' disabled'}>⬇ ${T('PDF klientui', 'Customer PDF')}${list.length ? ' · ' + list.length + ' ' + T('lap.', 'sheets') : ''}</button></div>
      ${CU.busy ? `<p class="drwprog"><span class="spin"></span><span id="custProg">${xe(CU.prog)}</span></p>` : ''}
      ${CU.err ? `<p class="err">${T('Vaizdų sukurti nepavyko: ', 'The pictures failed: ')}${xe(CU.err)}</p>` : ''}</div>`;
    if (list.length) h += `<div class="drwgrid">${list.map((x, i) => `<figure class="drwcard"><button type="button" class="drwthumb" onclick="DBStepViews.dwOpen(${i})"><img src="${thumb(x)}" alt="" loading="lazy" decoding="async"></button>
      <figcaption><span><b>${i + 1}</b> · ${xe(x.title)}</span><span>${i > 0 && i <= (CU.shots || []).length ? `<button type="button" class="btn sm" onclick="DBStepViews.custJpg(${i - 1})">JPG</button>` : ''}<button type="button" class="btn sm" onclick="DBStepViews.custPdf(${i})">PDF</button></span></figcaption></figure>`).join('')}</div>`;
    else if (!CU.busy) h += `<div class="card drwempty"><p class="muted">${T('Paspauskite „Kurti vaizdus“. Baldai turi būti sustatyti skiltyje „Baldai“; medžiagų spalvas ir nuotraukas nustatykite medžiagų sąraše (kvadratėlis).', 'Press “Make the pictures”. The furniture must be placed in “Room”; set the materials’ colours and photos in the materials list (the square).')}</p></div>`;
    if (DW.open != null && list[DW.open]) { const x = list[DW.open];
      h += `<div class="drwover" onclick="if(event.target===this)DBStepViews.dwOpen(null)"><div class="drwbox"><div class="drwbar"><b>${DW.open + 1} / ${list.length} · ${xe(x.title)}</b><span>
        <button type="button" class="btn" onclick="DBStepViews.dwOpen(${DW.open - 1})"${DW.open ? '' : ' disabled'}>‹ ${T('Ankstesnis', 'Previous')}</button><button type="button" class="btn" onclick="DBStepViews.dwOpen(${DW.open + 1})"${DW.open < list.length - 1 ? '' : ' disabled'}>${T('Kitas', 'Next')} ›</button>
        <button type="button" class="btn primary" onclick="DBStepViews.dwOpen(null)">${T('Uždaryti', 'Close')} ✕</button></span></div>
        <div class="drwbig">${x.svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, 'width="100%"')}</div></div></div>`; }
    h += '</div>';
    el.innerHTML = h;
  }
  API.tab = function (el) {
    el = el || document.getElementById('drwTab'); if (!el) return;
    if (DW.set === 'cust' && API.count()) { custTab(el); return; }
    if (!API.count()) { el.innerHTML = `<div class="card drwempty"><h2>${L2('Brėžiniai', 'Drawings')}</h2><p class="muted">${L2('Dar nėra spintelių. Įkelkite failą (JSON, STEP) arba sukurkite spinteles skiltyje „Spintelės“.', 'No cabinets yet. Load a file (JSON, STEP) or make cabinets in “Cabinets”.')}</p></div>`; return; }
    if (!DW.list || DW.key !== dwKey()) el.innerHTML = `<div class="card drwempty"><p class="muted">${L2('Braižoma…', 'Drawing…')}</p></div>`;
    dwBuild().then(list => {
      const T = (lt, en) => L2(lt, en), RMp = S.layout && S.layout.items && Object.keys(S.layout.items).length;
      const opts = [['all', T('Visi lapai', 'All sheets')]].concat(RMp ? [['furn', T('Tik baldų išdėstymas', 'Furniture layout only')]] : []).concat([['extra', T('Papildomos detalės ir stalviršiai', 'Extra panels and worktops')]]).concat(DW.cabs.map(c => ['c:' + c.id, c.no + ' · ' + (c.name || T('Spintelė', 'Cabinet'))]));
      const seg = (v, l) => `<button type="button" class="btn${DW.set === v ? ' on' : ''}" onclick="DBStepViews.dwSet('${v}')">${l}</button>`;
      let h = `<div class="drw"><div class="card drwhead"><div><h2>${DW.set === 'parts' ? T('Detalių brėžiniai', 'Part drawings') : T('Brėžiniai', 'Drawings')} <span class="muted">· ${list.length} ${T('lap.', 'sheets')}</span></h2>
        <p class="muted" style="margin:4px 0 10px;max-width:760px">${DW.set === 'parts' ? T('Kiekviena detalė atskirai — matmenys, kraštai, skylės. Tik tikrinimui ir gamybai.', 'Every part on its own — sizes, edges, holes. For checking and production.') : T('Baldų išdėstymas, sienų vaizdai ir kiekvienos spintelės lapas: vaizdai su matmenimis, detalių sąrašas, surinkimo schema, furnitūra — kaip Spintelių kūrėjo brėžiniai.', 'Furniture layout, wall elevations and a sheet per cabinet: dimensioned views, parts list, assembly scheme, fittings — as the cabinet builder draws them.')}</p>
        <div class="drwseg">${seg('asm', T('Surinkimo brėžiniai', 'Assembly drawings'))}${seg('parts', T('Detalių brėžiniai', 'Part drawings'))}${seg('cust', T('Klientui', 'For the customer'))}</div>${swLine(T)}</div>
        <div class="drwctl"><label class="f"><span>${T('Rodyti', 'Show')}</span><select onchange="DBStepViews.dwOnly(this.value)">${opts.map(o => `<option value="${esc(o[0])}"${String(DW.only) === o[0] ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
          <label class="f"><span>${T('Sąrašų šriftas', 'List text')}</span><select class="drwpt" onchange="DBStepViews.dwPt(this.value)">${[[0, T('Kaip Spintelių kūrėjo', 'As the cabinet builder')], [8, '8 pt'], [9, '9 pt'], [10, '10 pt'], [11, '11 pt'], [12, '12 pt']].map(o => `<option value="${o[0]}"${DW.pt === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></label>
          <div class="f"><span>${T('Lapas', 'Paper')}</span><div>${['A3', 'A4'].map(pp => `<button type="button" class="btn${DW.paper === pp ? ' on' : ''}" onclick="DBStepViews.dwPaper('${pp}')">${pp}</button>`).join('')}</div></div>
          <button type="button" class="btn primary big" onclick="DBStepViews.dwPdf()"${list.length ? '' : ' disabled'}>⬇ ${T('PDF', 'PDF')} · ${list.length} ${T('lap.', 'sheets')}</button>
          <button type="button" class="btn big" onclick="DBStepViews.toShopflow()" title="${T('Siųsti PDF į ShopFlow — atsidarys projektų sąrašas patikrinti, kuriems projektams brėžiniai (gamybos — nauja versija vietoj ankstesnės; ENG — patikrai kaip _v1, _v2…)', 'Send the PDF to ShopFlow — a list of projects opens to check which projects the drawings are for (manufacturing — a new version in place of the last; ENG — for checking as _v1, _v2…)')}">📦 ${T('Į ShopFlow', 'To ShopFlow')}</button></div></div>
        <div class="drwgrid">${list.map((x, i) => `<figure class="drwcard"><button type="button" class="drwthumb" onclick="DBStepViews.dwOpen(${i})"><img src="${thumb(x)}" alt="" loading="lazy" decoding="async"></button>
          <figcaption><span><b>${i + 1}</b> · ${esc(x.title)}</span><button type="button" class="btn sm" onclick="DBStepViews.dwPdf(${i})">PDF</button></figcaption></figure>`).join('')}</div></div>`;
      if (DW.open != null && list[DW.open]) { const x = list[DW.open];
        h += `<div class="drwover" onclick="if(event.target===this)DBStepViews.dwOpen(null)"><div class="drwbox"><div class="drwbar"><b>${DW.open + 1} / ${list.length} · ${esc(x.title)}</b><span>
          <button type="button" class="btn" onclick="DBStepViews.dwOpen(${DW.open - 1})"${DW.open ? '' : ' disabled'}>‹ ${T('Ankstesnis', 'Previous')}</button><button type="button" class="btn" onclick="DBStepViews.dwOpen(${DW.open + 1})"${DW.open < list.length - 1 ? '' : ' disabled'}>${T('Kitas', 'Next')} ›</button>
          <button type="button" class="btn" onclick="DBStepViews.dwPdf(${DW.open})">PDF</button><button type="button" class="btn primary" onclick="DBStepViews.dwOpen(null)">${T('Uždaryti', 'Close')} ✕</button></span></div>
          <div class="drwbig">${x.svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, 'width="100%"')}</div></div></div>`; }
      el.innerHTML = h;
    }).catch(e => { DW.busy = false; if (root.console) console.error(e); el.innerHTML = `<div class="card drwempty"><p class="err">${L2('Brėžinių nubraižyti nepavyko: ', 'The drawings failed: ')}${esc(e && e.message || e)}</p></div>`; });
  };
  function swLine(T) {   // a STEP model: are the parts named as on the labels? (each reportlist used, the counts now)
    const sol = stepSolids(); if (!sol.length) return '';
    const ps = swParts(), o = S.swood, f = o && o.map ? matcher(o.map) : null, n = f ? sol.filter(v => f(v)).length : 0;
    const nm = src => src.indexOf('file:') === 0 ? T('failas „', 'file “') + esc(src.slice(5)) + T('“', '”')
      : src.indexOf('shopflow:') === 0 ? 'ShopFlow · ' + esc(src.slice(9)) : src.indexOf('nesting:') === 0 ? 'Nesting · ' + esc(src.slice(8)) : esc(src);
    const chips = ps.map((p, k) => { const g = matcher(p.map), m = sol.filter(v => g(v)).length;
      return `<span class="drwsrc${m ? '' : ' none'}" title="${T('Atpažinta modelio detalių', 'Model parts matched')}: ${m}">${nm(String(p.src || ''))} <b>${m}</b><button type="button" onclick="DBStepViews.swoodDrop(${k})" title="${T('Nebenaudoti šios ataskaitos', 'Stop using this report')}">×</button></span>`; }).join('');
    const btn = (fn, l) => `<button type="button" class="btn sm" onclick="DBStepViews.${fn}()">${l}</button>`;
    return `<div class="drwsw${n ? ' ok' : ''}">${n
      ? `<span>✓ ${T('Detalių kodai ir pavadinimai — kaip etiketėse ir programose', 'Part codes and names — as on the labels and programs')} <b>(${n} / ${sol.length})</b>${n < sol.length ? ' · ' + (sol.length - n) + T(' be kodo — pridėkite kitų STEP failų ataskaitas', ' without a code — add the other STEP files\' reports') : ''}</span>`
      : `<span>${T('Etikečių kodų nerasta — detalės pavadintos kaip modelyje. Įkelkite SWOOD ataskaitą (.xlsm), kad brėžiniuose būtų tie patys kodai.', 'No label codes found — parts are named as in the model. Load the SWOOD report (.xlsm) to get the same codes on the drawings.')}</span>`}
      ${btn('swoodFind', T('Ieškoti ShopFlow / Nesting', 'Look in ShopFlow / Nesting'))}${btn('swoodPick', ps.length ? T('Pridėti ataskaitą', 'Add report') : T('Įkelti ataskaitą', 'Load report'))}${o ? btn('swoodOff', T('Be kodų', 'No codes')) : ''}
      ${chips ? `<div class="drwsrcs">${chips}</div>` : ''}</div>`;
  }
  API.dwSet = v => { DW.set = v === 'parts' || v === 'cust' ? v : 'asm'; DW.open = null; API.tab(); };
  API.dwOnly = v => { DW.only = v; DW.open = null; API.tab(); };
  API.dwPaper = v => { DW.paper = v === 'A4' ? 'A4' : 'A3'; try { localStorage.setItem('dbBrez.paper', DW.paper); } catch (e) {} API.tab(); };
  API.dwPt = v => { DW.pt = +v || 0; try { localStorage.setItem('dbBrez.pt', String(DW.pt)); } catch (e) {} API.tab(); };
  API.dwOpen = i => { DW.open = i == null || i < 0 ? null : i; API.tab(); };
  API.dwPdf = i => { const l = DW.list || []; if (i == null) savePdf(l, DW.set === 'parts' ? '_detaliu_breziniai' : DW.only === 'furn' ? '_baldai' : '_breziniai'); else if (l[i]) savePdf([l[i]], '_lapas_' + (i + 1)); };
  document.addEventListener('keydown', e => { if (DW.open == null || !document.querySelector('.drwover')) return;
    const LL = DW.set === 'cust' ? CU.sheets : DW.list;
    if (e.key === 'Escape') API.dwOpen(null); else if (e.key === 'ArrowRight' && LL && DW.open < LL.length - 1) API.dwOpen(DW.open + 1); else if (e.key === 'ArrowLeft' && DW.open > 0) API.dwOpen(DW.open - 1); });

  /* ------------------------------------------------------------------ style */
  const st = document.createElement('style');
  st.textContent = `.drw{display:grid;gap:16px}.drwhead{display:grid;gap:12px}.drwhead h2{margin:0;font-size:22px}.drwempty{padding:28px}.drwhead{padding:20px 22px}
.drwseg{display:inline-flex;gap:6px}.drwctl{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap}.drwctl .f{display:flex;flex-direction:column;gap:4px;margin:0}.drwctl .f>span{font-size:12px;color:var(--muted)}
.drwctl .f>div{display:flex;gap:6px}.drwctl select{padding:8px 10px;border:1px solid var(--line2);border-radius:8px;background:var(--panel,#fff);font:inherit;min-width:240px}.drwctl select.drwpt{min-width:190px}
.drwsrcs{flex-basis:100%;display:flex;gap:6px;flex-wrap:wrap}.drwsrc{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:2px 4px 2px 9px;border:1px solid #cfe2d5;border-radius:999px;background:#fff}.drwsrc.none{border-color:#ecd9b3;color:#8a5a12}.drwsrc button{border:0;background:none;cursor:pointer;font-size:14px;line-height:1;padding:0 4px;color:#6b736e}
.drwsw{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px;padding:8px 10px;border-radius:8px;background:#fbf3e4;border:1px solid #ecd9b3}.drwsw.ok{background:#eef5f0;border-color:#cfe2d5}.drwsw>span{flex:1;min-width:240px}
.drw .btn.on{background:var(--ink,#1c1c1a);color:#fff;border-color:var(--ink,#1c1c1a)}
.drwgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.drwcard{margin:0;background:var(--panel,#fff);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.drwthumb{border:0;padding:8px;background:#f4f4f1;cursor:zoom-in;display:block}.drwthumb img{display:block;width:100%;height:auto;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.12)}
.drwcard figcaption{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;font-size:13px;border-top:1px solid var(--line)}
.drwover{position:fixed;inset:0;z-index:200;background:rgba(10,14,12,.6);display:flex;align-items:center;justify-content:center;padding:14px}
.drwbox{background:var(--panel,#fff);border-radius:12px;max-width:min(1500px,100%);width:100%;max-height:100%;display:flex;flex-direction:column;overflow:hidden}
.drwbar{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}.drwbar span{display:flex;gap:6px;flex-wrap:wrap}
.drwbig{overflow:auto;padding:10px;background:#e9ebe8}.drwbig svg{display:block;width:min(100%,calc((100vh - 120px) * 1.4142));min-width:560px;height:auto;background:#fff;margin:auto}
.lkbtn{width:18px;height:18px;border-radius:5px;border:1px solid var(--line2,#c9c6bd);vertical-align:-4px;margin-left:6px;cursor:pointer;padding:0;background:#fff}
.lkbtn.none{background:repeating-linear-gradient(45deg,#fff 0 4px,#ece9e1 4px 8px)}
.drwck{display:flex!important;flex-direction:row!important;align-items:center;gap:6px;font-size:13px}.drwprog{display:flex;gap:9px;align-items:center;margin:12px 0 0;font-size:13px}.drwprog .spin{width:14px;height:14px;border:2px solid #cfd3cf;border-top-color:#2a2f2b;border-radius:50%;animation:drwspin .8s linear infinite}@keyframes drwspin{to{transform:rotate(360deg)}}
.lkpop{position:fixed;z-index:120;width:320px;background:var(--panel,#fff);border:1px solid var(--line,#ddd);border-radius:12px;box-shadow:0 12px 36px #0002;padding:12px 14px;font-size:13px}
.lkpop .lkh{display:flex;align-items:center;gap:8px;margin-bottom:4px}.lkpop .lkh b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lkpop p{margin:0 0 10px;font-size:12px}.lkpop .lkrow{display:flex;align-items:center;gap:8px;margin:8px 0;flex-wrap:wrap}.lkpop .lkrow>label:first-child{width:112px;color:var(--ink2,#555)}
.lkpop input[type=color]{width:42px;height:28px;border:1px solid var(--line,#ddd);border-radius:6px;padding:0;background:none}.lkpop input[type=number],.lkpop input[data-mm]{width:80px!important;flex:none;text-align:right}
.lkpop .lkph{width:44px;height:28px;border-radius:6px;border:1px solid var(--line,#ddd);background:#f3f1ec center/cover}.lkpop .lkrot{font-size:12px;color:var(--ink2,#555)}
.lkpop .lkf{display:flex;gap:8px;margin-top:10px}
.stepmats{border:1px solid var(--line,#ddd);border-radius:10px;margin:0 0 8px;background:var(--panel,#fff)}.stepmats summary{padding:7px 10px;cursor:pointer;font-weight:600;font-size:13px}
.stepmats .smr{display:grid;grid-template-columns:22px 1fr minmax(150px,1.2fr);gap:6px;align-items:center;padding:5px 10px;border-top:1px solid var(--line,#eee);font-size:12.5px}
.stepmats .smr .lkbtn{margin:0}.stepmats .smr small{color:var(--ink2,#777);display:block}.stepmats .smr small.smauto{color:#2f7a4a}.stepmats .smr input{width:100%;font-size:12.5px;padding:4px 6px}`;
  document.head.appendChild(st);

  hook();
  if (root.DBLook && hasS()) applyLooks();
  root.DBStepViews = API;
})(typeof window !== 'undefined' ? window : this);
