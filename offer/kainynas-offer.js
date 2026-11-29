/* =====================================================================
   Dėdės Baldai · Pasiūlymai — KAINYNAS (the shared price-list form, /hub/shared/kainynas.js)
   ---------------------------------------------------------------------
   "⤓ Importuoti kainyną" opens the same form as every other app. Here it fills:
     Medžiagos (S.materials) — boards, edge banding (€/m), worktops: matched by code, else by name;
       Paskirtis → category (Fasadas → FASADAS, Karkasas / Stalčiai → KARKASAS, others → KITA),
       m² / lakštas / m → the unit, the sheet size, the discount. A material the builder added on its
       own (marked "naujas iš kūrėjo") stops being marked once the price list names it.
     Įkainiai → furnitūros kainos (S.rates.hw) — by name; a name the offer does not know yet is added
       as own hardware (Lankstai / Pakėlimo → durys, Stalčių sistemos / Bėgeliai → stalčiai, kita).
       The hardware price is net (less the discount): the offer keeps one price per fitting.
   The old column-matching importer (any supplier file) is still there: "Kitas tiekėjo failas…".
   Install: after the main <script> and kainynas.js:
       <script src="/hub/shared/kainynas.js"></script><script src="kainynas-offer.js"></script>
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || !root.Kainynas) return;
  const K = root.Kainynas;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  const CAT = { front: 'FASADAS', carcass: 'KARKASAS', drawer: 'KARKASAS', back: 'KITA', top: 'KITA', other: 'KITA' };
  const HWCAT = { hinge: 'door', lift: 'door', drawer: 'drawer', runner: 'drawer' };
  const hwNames = () => HARDWARE.concat((S.rates.hwCustom || []).map(h => h.name));
  const hwFind = name => hwNames().find(n => K.key(n) === K.key(name)) || null;

  function exists(it) { return it.kind === 'hw' ? !!hwFind(it.name) : !!K.find(S.materials, it); }

  function apply(cat) {
    let added = 0, updated = 0, skipped = 0;
    S.materials = S.materials || [];
    cat.materials.forEach(it => {
      const unit = it.unit === 'm2' ? 'm2' : it.unit === 'sheet' ? 'sheet' : it.unit === 'm' ? 'm' : null;
      if (!unit) { skipped++; return; }   // per-piece "materials" have no place in the m²/sheet/m list
      let m = K.find(S.materials, it);
      if (!m) { m = { id: uid(), name: it.name, code: '', supplier: '', cat: '', unit, price: 0, sL: 2800, sW: 2070, disc: 0 }; S.materials.push(m); added++; }
      else updated++;
      m.name = it.name;
      if (it.code) m.code = it.code;
      if (it.supplier) m.supplier = it.supplier;
      if (it.type === 'edge') { if (!m.cat) m.cat = ''; }
      else if (it.use) m.cat = CAT[it.use] || 'KITA';
      m.unit = unit; m.price = it.price; m.disc = it.disc || 0;
      if (unit === 'sheet' && it.L > 0 && it.W > 0) { m.sL = it.L; m.sW = it.W; }
      delete m.bldNew;
    });
    S.rates.hw = S.rates.hw || {}; S.rates.hwCustom = S.rates.hwCustom || [];
    cat.hardware.forEach(it => {
      const name = hwFind(it.name);
      if (name) { S.rates.hw[name] = it.net; updated++; return; }
      S.rates.hwCustom.push({ name: it.name, cat: HWCAT[it.group] || 'other' });
      S.rates.hw[it.name] = it.net; added++;
    });
    try { renderMaterials(); renderRates(); renderCabinets(); renderBoards(); recalc(); saveNow(); } catch (e) { console.warn('[kainynas]', e); }
    return { added, updated, skipped, note: skipped ? L2(skipped + ' medžiagų su vnt kaina praleista — medžiagos čia skaičiuojamos m², lakštu arba m.', skipped + ' per-piece materials skipped — materials here are priced per m², sheet or m.') : '' };
  }

  root.openKainynas = function () {
    K.open({
      app: 'offer', lang: typeof LANG !== 'undefined' ? LANG : 'lt', uses: { mat: true, hw: true },
      where: L2('Pasiūlymai — medžiagų kainoraščiai ir furnitūros kainos šiame projekte', 'Offers — material price lists and hardware prices in this project'),
      exists, apply,
      alt: typeof root.openImport === 'function' ? { label: L2('Kitas tiekėjo failas (be šablono)…', 'Another supplier file (no template)…'), run: () => root.openImport() } : null
    });
  };
})(window);
