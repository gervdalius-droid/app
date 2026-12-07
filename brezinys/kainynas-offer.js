/* =====================================================================
   Dėdės Baldai · Pasiūlymai — KAINYNAS (the shared price-list form, /hub/shared/kainynas.js)
   and the material fields that search it (/hub/shared/matpick.js)
   ---------------------------------------------------------------------
   The price list runs to thousands of rows, so it is NOT copied into the project. It is kept once in
   this browser (and in the shared list) and every material field searches it: type "egger h1180 18"
   or "termopalas 3028" and pick. Only what is picked becomes a project material (S.materials), with
   the list's name, code, supplier, unit, price and discount — so a price is never typed twice.

   How a price-list row becomes a material here:
     plokštė / kita  €/m² → m² · €/lakštas → lakštas (with the sheet size)
     stalviršis      €/m (per running metre) → €/m² over its depth (Plotis); the piece (L × W) is what is bought
     vnt (a wall panel, a laminate sheet with its size) → € per piece (as €/lakštas)
     every board keeps the size it is sold in (sL × sW, sz: 1) — sheets.js counts the full sheets / pieces to buy
     briauna         €/m → m (used by the cabinets that come from the builder)
     per piece without a size → not a material here (furnitūra goes to Įkainiai)
   Paskirtis → category (Fasadas → FASADAS, Karkasas / Stalčiai → KARKASAS, others → KITA).

   "⤓ Importuoti kainyną": the list goes to this browser's search; materials already in the project
   take the new prices. Hardware → Įkainiai (S.rates.hw), by name; a new name is added as own hardware.
   The old column-matching importer (any supplier file) is still there: "Kitas tiekėjo failas…".
   Install: after the main <script>: matpick.js, kainynas.js, then this file.
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !root.Kainynas) return;
  const K = root.Kainynas, MP = root.MatPick;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  const CAT = { front: 'FASADAS', carcass: 'KARKASAS', drawer: 'KARKASAS', back: 'KITA', top: 'KITA', other: 'KITA' };
  const HWCAT = { hinge: 'door', lift: 'door', drawer: 'drawer', runner: 'drawer' };
  const hwNames = () => HARDWARE.concat((S.rates.hwCustom || []).map(h => h.name));
  const hwFind = name => hwNames().find(n => K.key(n) === K.key(name)) || null;
  const r4 = v => Math.round(v * 10000) / 10000;

  /* a price-list row as a project material (null: it has no place among m² / sheet / m materials) */
  function asMat(it) {
    if (!it || it.kind === 'hw' || !(it.price >= 0)) return null;
    const o = { name: it.name, code: it.code || '', supplier: it.supplier || '', disc: it.disc || 0, type: it.type, kn: 1 };
    const sz = it.L > 0 && it.W > 0;   // the size it is sold in: a full sheet / a whole worktop or wall panel is what is bought (sheets.js)
    if (it.type === 'edge') { if (it.unit !== 'm') return null; o.unit = 'm'; o.price = it.price; }
    else if (it.unit === 'm2') { o.unit = 'm2'; o.price = it.price; if (sz) { o.sL = it.L; o.sW = it.W; } }
    else if ((it.unit === 'sheet' || it.unit === 'pcs') && sz) { o.unit = 'sheet'; o.price = it.price; o.sL = it.L; o.sW = it.W; }   // € per piece (a wall panel 4100×640 …)
    else if (it.unit === 'm' && it.W >= 100) { o.unit = 'm2'; o.price = r4(it.price / (it.W / 1000)); o.perM = it.price; o.depth = it.W; if (it.L > 0) { o.sL = it.L; o.sW = it.W; } }   // worktop by the metre → €/m² (the piece: € /m × its length)
    else return null;
    o.cat = it.type === 'edge' ? 'KITA' : it.use ? CAT[it.use] || 'KITA' : it.type === 'top' ? 'KITA' : '';
    return o;
  }
  function fillMat(m, o) {
    m.name = o.name; if (o.code) m.code = o.code; if (o.supplier) m.supplier = o.supplier;
    m.unit = o.unit; m.price = o.price; m.disc = o.disc || 0; m.type = o.type; m.kn = 1;
    if (o.sL > 0 && o.sW > 0) { m.sL = o.sL; m.sW = o.sW; m.sz = 1; }
    if (o.perM != null) { m.perM = o.perM; m.depth = o.depth; } else { delete m.perM; delete m.depth; }
    if (o.cat && !m.cat) m.cat = o.cat;
    delete m.bldNew;
    return m;
  }
  /* the project material for a price-list row: the one already there (its price refreshed), or a new one */
  function ensure(it) {
    const o = asMat(it); if (!o) return null;
    S.materials = S.materials || [];
    let m = K.find(S.materials, it);
    if (!m) { m = { id: uid(), name: o.name, code: '', supplier: '', cat: o.cat, unit: o.unit, price: 0, sL: 2800, sW: 2070, disc: 0 }; S.materials.push(m); }
    return fillMat(m, o);
  }
  root.offerMatFromList = function (name) {   // builder-sync: a material named in the builder that the project does not have yet
    if (!MP) return null; const it = MP.find({ name: name }); return it ? ensure(it) : null;
  };

  /* ---------------------------------------------------------------- the import form */
  function exists(it) { return it.kind === 'hw' ? !!hwFind(it.name) : !!K.find(S.materials, it); }
  function apply(cat) {
    let updated = 0, skipped = 0, added = 0;
    S.materials = S.materials || [];
    cat.materials.forEach(it => {
      const m = K.find(S.materials, it); if (!m) return;
      const o = asMat(it); if (!o) { skipped++; return; }
      fillMat(m, o); updated++;
    });
    S.rates.hw = S.rates.hw || {}; S.rates.hwCustom = S.rates.hwCustom || [];
    cat.hardware.forEach(it => {
      const name = hwFind(it.name);
      if (name) { S.rates.hw[name] = it.net; updated++; return; }
      S.rates.hwCustom.push({ name: it.name, cat: HWCAT[it.group] || 'other' });
      S.rates.hw[it.name] = it.net; added++;
    });
    try { renderMaterials(); renderRates(); renderCabinets(); renderBoards(); recalc(); saveNow(); } catch (e) { console.warn('[kainynas]', e); }
    const rest = cat.materials.length - updated - skipped;
    return { added, updated, skipped, note: L2(
      'Projekto medžiagų kainos atnaujintos. Kitos ' + rest + ' medžiagos į projektą nekeliamos — rašykite medžiagos lauke (pvz. „egger h1180 18“) ir pasirinkite.' + (skipped ? ' ' + skipped + ' eil. su vnt kaina praleista.' : ''),
      'Prices of the project\'s materials updated. The other ' + rest + ' are not copied into the project — type in a material field (e.g. "egger h1180 18") and pick.' + (skipped ? ' ' + skipped + ' per-piece rows skipped.' : '')) };
  }
  root.openKainynas = function () {
    K.open({
      app: 'offer', lang: typeof LANG !== 'undefined' ? LANG : 'lt', uses: { mat: true, hw: true },
      where: L2('Pasiūlymai — medžiagų paieška visuose laukuose, projekto medžiagų ir furnitūros kainos', 'Offers — the material search in every field, the project\'s material and hardware prices'),
      exists, apply,
      alt: typeof root.openImport === 'function' ? { label: L2('Kitas tiekėjo failas (be šablono)…', 'Another supplier file (no template)…'), run: () => root.openImport() } : null
    });
  };

  /* ---------------------------------------------------------------- the material fields */
  if (!MP) return;
  const net = m => (typeof netM2 === 'function' ? netM2(m) : 0);
  MP.bind('input.mp-in', function (input) {
    const box = input.closest('.mpf'), hid = box && box.querySelector('.mp-val'); if (!hid) return null;
    const cat = input.getAttribute('data-mp-cat') || '', edge = input.getAttribute('data-mp-unit') === 'm';
    const have = new Set(); (S.materials || []).forEach(m => { have.add('n:' + K.key(m.name)); if (m.code) have.add('c:' + K.key(m.code)); });
    const fits = m => edge ? m.unit === 'm' : m.unit !== 'm' && (!cat || !m.cat || eq(m.cat, cat));
    return {
      lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: true,
      filter: it => it.kind === 'mat' && (edge ? it.type === 'edge' : it.type !== 'edge' && !(cat && it.type === 'top')) && !have.has('n:' + K.key(it.name)) && !(it.code && have.has('c:' + K.key(it.code))) && !!asMat(it),
      actions: edge ? [{ label: t('manual'), value: '', sub: L2('Kaina €/m įvedama šalia', 'The €/m is typed next to it') }]
        : [{ label: t('manual'), value: '', sub: L2('Kaina €/m² įvedama šalia', 'The €/m² is typed next to it') }, { label: t('cheapest'), value: '__cheap__', sub: cat ? L2('Pigiausia projekto ' + cat + ' medžiaga', 'The project\'s cheapest ' + cat + ' material') : '' }],
      local: () => (S.materials || []).filter(fits).map(m => ({ label: m.name, value: m.id, code: m.code, sub: [m.code, m.supplier, m.unit === 'sheet' ? m.sL + '×' + m.sW : '', m.perM != null ? '€' + fx(m.perM) + '/m · ' + m.depth + ' mm' : ''].filter(Boolean).join(' · '), price: '€' + fx(net(m)) + (edge ? '<small> /m</small>' : '<small> /m²</small>'), badge: L2('projekte', 'in project') })),
      label: () => matLabel(hid.value),
      onPick: sel => {
        let v;
        if (sel.action) v = sel.action.value;
        else if (sel.local) v = sel.local.value;
        else if (sel.item) { const m = ensure(sel.item); if (!m) return; v = m.id; try { renderMaterials(); } catch (e) {} }
        else return;
        hid.value = v; input.value = matLabel(v);
        hid.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
  });
})(window);
