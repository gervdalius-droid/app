/* =====================================================================
   Nesting — KAINYNAS (the shared price-list form, /hub/shared/kainynas.js)
   ---------------------------------------------------------------------
   "€ Kainynas" by the boards opens the same form as every other app. Here it uses the boards
   (Medžiagos → Tipas Plokštė / Stalviršis): matched by code (the board's SKU) or by name,
   a board takes the sheet size, thickness, grain and €/m² (net: a sheet price over its area).
   The list is kept in this browser, so a board named later (typed, or picked from the
   warehouse) is filled from it too. Hardware is not used here.
   Install: <script src="/hub/shared/kainynas.js"></script><script src="kainynas-nesting.js"></script>
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !root.Kainynas) return;
  var K = root.Kainynas, LS = 'nestKainynas';
  var load = function () { try { return JSON.parse(localStorage.getItem(LS) || 'null') || { materials: [] }; } catch (e) { return { materials: [] }; } };
  var save = function (c) { try { localStorage.setItem(LS, JSON.stringify(c)); } catch (e) {} };
  var isBoard = function (it) { return (it.type === 'board' || it.type === 'top') && it.netM2 != null || it.type === 'board' && (it.L > 0 || it.t > 0); };
  function itemFor(b) {
    var list = load().materials;
    return (b.sku ? list.filter(function (x) { return x.code && K.key(x.code) === K.key(b.sku); })[0] : null) ||
           list.filter(function (x) { return K.key(x.name) === K.key(b.mat); })[0] || null;
  }
  function fill(b, it) {
    if (!b || !it) return false;
    if (it.L > 0 && it.W > 0) { b.w = Math.max(it.L, it.W); b.h = Math.min(it.L, it.W); }
    if (it.t > 0) b.thickness = it.t;
    if (it.grain != null) b.grain = !!it.grain;
    if (it.netM2 != null) b.priceM2 = Math.round(it.netM2 * 100) / 100;
    if (it.code && !b.sku) b.sku = it.code;
    return true;
  }
  function apply(cat) {
    var mine = cat.materials.filter(isBoard), cur = load(), added = 0, updated = 0;
    mine.forEach(function (it) { if (K.find(cur.materials, it)) updated++; else added++; });
    var m = K.merge(cur, { materials: mine, hardware: [] }); m.at = Date.now(); save({ at: m.at, materials: m.materials });
    var hit = 0;
    (root.boards || []).forEach(function (b) { if (fill(b, itemFor(b))) hit++; });
    try { renderBoards(); refreshSel(); renderQuote(); } catch (e) {}
    try { renderMaterialDatalist(); } catch (e) {}
    var skipped = cat.materials.length - mine.length;
    return { added: added, updated: updated, skipped: skipped,
      note: (hit ? 'Atnaujinta šio projekto plokščių: ' + hit + '. ' : '') + 'Kainynas išsaugotas šioje naršyklėje — plokštė tokiu pavadinimu ar kodu gaus dydį, storį, kryptį ir €/m² automatiškai.' + (skipped ? ' Briaunų ir kitų eilučių čia nereikia: ' + skipped + '.' : '') };
  }
  /* a board named later is filled from the list */
  if (typeof root.updateBoard === 'function') {
    var ub = root.updateBoard;
    root.updateBoard = function (id, f, v) {
      ub.apply(this, arguments);
      if (f === 'mat' || f === 'sku') { var b = (root.boards || []).filter(function (x) { return x.id === id; })[0]; if (fill(b, itemFor(b))) { try { renderBoards(); refreshSel(); renderQuote(); } catch (e) {} } }
    };
  }
  if (typeof root.boardPickStock === 'function') {
    var bp = root.boardPickStock;
    root.boardPickStock = function (id) { bp.apply(this, arguments); var b = (root.boards || []).filter(function (x) { return x.id === id; })[0]; if (fill(b, itemFor(b))) { try { renderBoards(); refreshSel(); renderQuote(); } catch (e) {} } };
  }
  /* the list's names next to the warehouse ones in the material field */
  if (typeof root.renderMaterialDatalist === 'function') {
    var rd = root.renderMaterialDatalist;
    root.renderMaterialDatalist = function () {
      rd.apply(this, arguments);
      var dl = document.getElementById('wh-materials'); if (!dl) return;
      var have = {}; Array.prototype.forEach.call(dl.options, function (o) { have[K.key(o.value)] = 1; });
      load().materials.forEach(function (it) { if (have[K.key(it.name)]) return; var o = document.createElement('option'); o.value = it.name; o.label = ['kainynas', it.t ? it.t + 'mm' : '', it.netM2 != null ? it.netM2.toFixed(2) + ' €/m²' : ''].filter(Boolean).join(' · '); dl.appendChild(o); });
    };
  }
  root.openKainynas = function () {
    K.open({ app: 'nesting', lang: typeof _lang !== 'undefined' && _lang === 'en' ? 'en' : 'lt', uses: { mat: true, hw: false },
      where: 'Nesting — plokščių lakšto dydis, storis, tekstūros kryptis ir €/m²',
      exists: function (it) { return !!K.find(load().materials, it); }, apply: apply });
  };
})(window);
