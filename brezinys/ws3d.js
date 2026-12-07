/* =====================================================================
   Dėdės Baldai · Pasiūlymai — the cabinet's 3D, live (ws3d.js)
   ---------------------------------------------------------------------
   Spintelės → "3D": the cabinet creator's own assembled viewer (DBAssembly from render-module.js) right in the picture —
   turn it, zoom, "Be fasadų" to see inside, Priekis / Apačia, dimensions — for every cabinet: the app's own, one from a
   builder project file, one from a STEP (its exact boards: DBOfferBuild is hooked by builder-sync.js / step-views.js).
   Before, a STEP cabinet showed only its outline there.
   Install: after render-module.js, builder-sync.js and step-views.js.
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  /* material names for the builder's colours (balta, antracitas, ąžuolas …) — as render-module.js does */
  function matName(id, cat) {
    if (!id) return '';
    if (id === '__cheap__') { const m = root.cheapestNet ? root.cheapestNet(cat) : null; return m ? m.name : ''; }
    const m = (S.materials || []).find(x => x.id === id); return m ? m.name : '';
  }
  const prep = c => Object.assign({}, c, { defFacadeMat: c.defFacadeMat || ((c.sections || []).find(s => s.facadeMat) || {}).facadeMat || '' });

  function mount3d(i) {
    const A = root.DBAssembly, OB = root.DBOfferBuild, c = S.cabinets[i];
    const host = document.querySelector('#owsCanvas .ows-3d'); if (!A || !OB || !c || !host) return false;
    let built; try { built = OB.build(prep(c), matName); } catch (e) { if (root.console) console.warn('3D', e); return false; }
    if (!built || !built.def || !built.r) return false;
    host.classList.add('ows-live3d'); host.innerHTML = '<div class="dbav ows-live"><div></div></div>';
    try { A.mount(host.querySelector('.ows-live > div'), built.def, built.r, typeof LANG !== 'undefined' ? LANG : 'lt', { toast: m => root.toast && root.toast(m) }); }
    catch (e) { if (root.console) console.warn('3D', e); host.innerHTML = `<p class="muted" style="padding:20px">${L2('3D vaizdo sukurti nepavyko', '3D view failed')}</p>`; return false; }
    const tip = document.querySelector('#owsCanvas .ows-tip');
    if (tip) tip.textContent = L2('Tempkite — sukasi · ratukas — artina · „Be fasadų“ — matosi vidus', 'Drag to turn · wheel to zoom · “No fronts” shows the inside');
    return true;
  }
  const _wc = root.wsCanvas;
  if (typeof _wc === 'function') root.wsCanvas = function (i, r) {
    const out = _wc.apply(this, arguments);
    try { if (typeof WS !== 'undefined' && WS.view === '3d') mount3d(i); } catch (e) { if (root.console) console.warn('3D', e); }
    return out;
  };
  const st = document.createElement('style');
  st.textContent = `.ows-3d.ows-live3d{display:block;padding:0;min-height:0}.ows-live .av{border-radius:12px;box-shadow:none}`;
  document.head.appendChild(st);
  try { if (typeof WS !== 'undefined' && WS.view === '3d' && typeof root.wsIdx === 'function') { const i = root.wsIdx(); if (i >= 0) root.wsCanvas(i); } } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
