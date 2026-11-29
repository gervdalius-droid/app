/* ============================================================
   ShopFlow — the shared price list (/hub/shared/kainynas.js) in the warehouse

   "Import price list" on Warehouse opens the same form as the other apps
   (Pasiūlymai, Spintelių kūrėjas, Nesting). The list is thousands of rows, so
   it is NOT poured into the warehouse: it is kept once in this browser
   (/hub/shared/matpick.js) and every material picker — a purchase order line,
   a project's materials, linking a demand or a SWOOD consumable — searches it
   too. A row picked there becomes a warehouse item (0 in stock) with the
   list's code, name, unit and supplier. Items already in the warehouse take
   the list's code, name and supplier on import (not the unit: their stock is counted in it). Prices are not shown:
   they live in the shared price list (managers only).
   ============================================================ */
"use strict";

var KainynasSF = {
  UNIT: { m2: "m²", sheet: "sheets", m: "m", pcs: "pcs", set: "sets", pair: "pairs" },
  IC: { board: "layers", top: "layers", edge: "ruler", other: "box" },
  /* the unit the warehouse counts in — not always the unit the price is per: a board priced per m² is still
     bought and stocked in whole sheets, a worktop of a size in pieces, edge banding in metres */
  stockUnit(it) {
    if (it.kind !== "hw" && (it.type === "board" || it.type === "other") && it.L > 0 && it.W > 0 && (it.unit === "m2" || it.unit === "sheet")) return "sheets";
    if (it.type === "top" && it.L > 0) return "pcs";
    return this.UNIT[it.unit] || it.unitLabel || "pcs";
  },
  L(en, lt) { return typeof I18N !== "undefined" && I18N.lang === "lt" ? lt : en; },
  all() { return Store.state.materials || []; },
  find(it) {
    var K = Kainynas, list = this.all();
    return (it.code ? list.find(m => m.sku && K.key(m.sku) === K.key(it.code)) : null) || list.find(m => K.key(m.name) === K.key(it.name)) || null;
  },
  supplier(name) {
    if (!name) return null;
    var s = (Store.state.suppliers || []).find(x => Kainynas.key(x.name) === Kainynas.key(name));
    return s ? s.id : M.addSupplier({ name: name }, App.me && App.me.id).id;
  },
  /* the warehouse indexed by SKU and by name, for thousands of look-ups */
  index() {
    var K = Kainynas, bc = new Map(), bn = new Map();
    this.all().forEach(m => { if (m.sku) bc.set(K.key(m.sku), m); bn.set(K.key(m.name), m); });
    return it => (it.code ? bc.get(K.key(it.code)) : null) || bn.get(K.key(it.name)) || null;
  },
  apply(cat) {
    var by = App.me && App.me.id, updated = 0, look = this.index();
    cat.materials.concat(cat.hardware).forEach(it => {
      var m = look(it); if (!m) return;
      var supId = this.supplier(it.supplier);
      var patch = { name: it.name };   // never the unit: the stock already counted in it would mean something else
      if (it.code && it.code !== m.sku) patch.sku = it.code;
      if (supId) patch.supplierId = supId;
      M.updateMaterial(m.id, patch, null);
      updated++;
    });
    if (by && updated) M.log(by, `updated **${updated}** warehouse items from the price list`, {});
    Store.save();
    App.render();
    var rest = cat.materials.length + cat.hardware.length - updated;
    return { added: 0, updated: updated, skipped: 0,
      note: this.L("The other " + rest + " are not added to the warehouse: type in a material field (an order line, a project's materials) — the price list is searched too, and what you pick becomes a warehouse item. Prices are not shown in ShopFlow.",
        "Kitos " + rest + " į sandėlį nekeliamos: rašykite medžiagos lauke (užsakymo eilutė, projekto medžiagos) — ieškoma ir kainyne, o pasirinkta prekė atsiranda sandėlyje. Kainos ShopFlow nerodomos.") };
  },
  /* ---------------------------------------------------------------- the price list in the pickers (app.js Picker, catalog: true) */
  catalogCount() { return typeof MatPick !== "undefined" ? MatPick.info().count : 0; },
  catalogRows(q, options) {
    if (typeof MatPick === "undefined" || !MatPick.info().count) return null;
    var K = Kainynas, have = new Set(), byId = {};
    this.all().forEach(m => { byId[m.id] = m; });
    (options || []).forEach(o => { var m = byId[o.value]; if (m) { have.add("n:" + K.key(m.name)); if (m.sku) have.add("c:" + K.key(m.sku)); } });
    this.all().forEach(m => { have.add("n:" + K.key(m.name)); if (m.sku) have.add("c:" + K.key(m.sku)); });
    var hits = MatPick.search(q, it => !have.has("n:" + K.key(it.name)) && !(it.code && have.has("c:" + K.key(it.code))));
    var lt = typeof I18N !== "undefined" && I18N.lang === "lt", u = { "m²": "m²", sheets: lt ? "lakštais" : "in sheets", m: lt ? "metrais" : "in metres", pcs: lt ? "vnt" : "pcs", sets: lt ? "kompl." : "sets", pairs: lt ? "poros" : "pairs" };
    return { total: hits.length, rows: hits.slice(0, 60).map(it => ({ value: "kn", kn: it, label: it.name,
      sub: [it.code, it.supplier, it.t != null ? String(it.t).replace(".", ",") + " mm" : "", it.L > 0 && it.W > 0 ? it.L + "×" + it.W : "", u[this.stockUnit(it)] || this.stockUnit(it)].filter(Boolean).join(" · ") })) };
  },
  /* a picked price-list row as a warehouse item (the existing one if the SKU or name is already there) */
  materialize(it) {
    var m = this.find({ code: it.code, name: it.name });
    if (m) return m;
    var by = App.me && App.me.id;
    return M.addMaterial({ sku: it.code || D.suggestSku(it.name, { unique: true }), name: it.name, unit: this.stockUnit(it), qty: 0, minQty: 0, location: "",
      icon: "📦", ic: it.kind === "hw" ? "box" : this.IC[it.type] || "box", supplierId: this.supplier(it.supplier), reorderQty: null }, by);
  },
  open() {
    if (typeof Kainynas === "undefined") { Toast.show(this.L("The price-list form did not load — check the connection", "Kainyno forma neįkelta — patikrinkite internetą")); return; }
    Kainynas.open({
      app: "shopflow", lang: typeof I18N !== "undefined" && I18N.lang === "en" ? "en" : "lt", uses: { mat: true, hw: true },
      where: this.L("ShopFlow — the material search in every picker; warehouse items keep code, name, unit, supplier; no prices", "ShopFlow — medžiagų paieška visuose laukuose; sandėlio prekės: kodas, pavadinimas, mato vnt., tiekėjas; be kainų"),
      exists: it => !!this.find(it), apply: cat => this.apply(cat)
    });
  }
};
