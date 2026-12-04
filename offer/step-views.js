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
  const geoOf = c => (c && c.bld && c.bld.step && c.bld.geo && c.bld.geo.r && c.bld.geo.def) ? c.bld.geo : null;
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
      T: q.T, H: q.z1 - q.z0, D: q.y1 - q.y0, g: q.g, mat: q.mat || '' }));
  }
  function withLoose(E) {
    if (!E || E._stepLoose) return; E._stepLoose = 1;
    const sp = E.sidePanels;
    E.sidePanels = function (c) { const out = sp ? sp.apply(this, arguments) : [], add = looseOf(c); return add.length ? out.concat(add) : out; };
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
  function shrink(file, px) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => {
      const k = Math.min(1, px / Math.max(im.naturalWidth, im.naturalHeight, 1)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h); res(cv.toDataURL('image/jpeg', 0.85)); }; im.src = fr.result; }; fr.readAsDataURL(file); });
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
      if (fresh) S.layout = { walls: L.walls, wallZ: L.wallZ, roomH: L.roomH, worktop: true, items, openings: (S.layout && S.layout.openings) || [], points: (S.layout && S.layout.points) || [], fromStep: true };
      else Object.assign(S.layout.items = S.layout.items || {}, items);
      S.bld.stepWorktops = newTops;
    }
    if (typeof root.saveNow === 'function') root.saveNow();
  }

  /* ------------------------------------------------------------------ the drawings PDF, in the browser */
  let libP = null;
  function lib() {
    if (root.DBStepLib) return Promise.resolve(root.DBStepLib);
    if (!libP) libP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'step-drawlib.js?v=20261204b';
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
  API.sheets = function (paper) {
    const cs = stepCabs(); if (!cs.length) return Promise.resolve(null);
    return Promise.all([lib(), texMap()]).then(([LIB, TX]) => {
      LIB.DBDrawTex = Object.keys(TX).length ? TX : null;
      const ids = new Set(cs.map(c => c.id)), lay = S.layout ? clone(S.layout) : null;
      if (lay && lay.items) Object.keys(lay.items).forEach(k => { if (!ids.has(k)) delete lay.items[k]; });
      const name = S.projectName || (S.bld && S.bld.name) || 'Projektas';
      const look = {}, LM = lookMap();   // a photo's own colour where a flat fill is drawn (the drawings do not wait for it to decode)
      Object.keys(LM).forEach(n => { const t = TX[String(n).trim()]; look[n] = t && t.avg ? { color: t.avg } : { color: LM[n].color }; });
      const proj = { name, cabinets: cs.map(defOf), layout: lay, look };
      withLoose(LIB.DBEngine);
      proj.cabinets.forEach(d => {   // the loose boards in the list of the cabinet they are drawn with
        (d.stepLoose || []).forEach(q => { const e = q.eb || {}; (d.extras = d.extras || []).push({ kind: 'loose', name: q.name, L: q.L, W: q.W, T: q.T, qty: 1, mat: q.mat || '',
          e1: !!e.y0, e2: !!e.y1, e3: !!e.x0, e4: !!e.x1 }); }); });
      const infos = cs.map(c => ({ r: clone(geoOf(c).r) }));
      if (LIB.DBLook) LIB.DBLook.set(proj.look);
      const wts = ((S.bld && S.bld.stepWorktops) || []).map(p => Object.assign({}, p, { cab: cs.findIndex(c => c.id === p.ids[0]) + 1 })).filter(p => p.cab > 0);
      const list = LIB.DBDraw.sheets(proj, infos, { lang: typeof LANG !== 'undefined' && LANG === 'en' ? 'en' : 'lt', project: name, date: new Date().toISOString().slice(0, 10),
        paper: paper || 'A4', only: null, worktops: wts.length ? wts : null, RM: LIB.DBRoom, textPt: 11 });
      return { LIB, list, name };
    });
  };
  API.drawings = function (paper) {
    if (!stepCabs().length) { toast(L2('Brėžiniai daromi spintelėms iš STEP — įkelkite STEP failą', 'Drawings are made for cabinets from a STEP — load a STEP file')); return; }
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

  /* ------------------------------------------------------------------ style */
  const st = document.createElement('style');
  st.textContent = `.lkbtn{width:18px;height:18px;border-radius:5px;border:1px solid var(--line2,#c9c6bd);vertical-align:-4px;margin-left:6px;cursor:pointer;padding:0;background:#fff}
.lkbtn.none{background:repeating-linear-gradient(45deg,#fff 0 4px,#ece9e1 4px 8px)}
.lkpop{position:fixed;z-index:120;width:320px;background:var(--panel,#fff);border:1px solid var(--line,#ddd);border-radius:12px;box-shadow:0 12px 36px #0002;padding:12px 14px;font-size:13px}
.lkpop .lkh{display:flex;align-items:center;gap:8px;margin-bottom:4px}.lkpop .lkh b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lkpop p{margin:0 0 10px;font-size:12px}.lkpop .lkrow{display:flex;align-items:center;gap:8px;margin:8px 0;flex-wrap:wrap}.lkpop .lkrow>label:first-child{width:112px;color:var(--ink2,#555)}
.lkpop input[type=color]{width:42px;height:28px;border:1px solid var(--line,#ddd);border-radius:6px;padding:0;background:none}.lkpop input[type=number]{width:80px}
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
