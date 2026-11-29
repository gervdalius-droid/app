/* ============================================================
   ShopFlow — the shared price list (/hub/shared/kainynas.js) in the warehouse

   "Import price list" on Warehouse opens the same form as the other apps
   (Pasiūlymai, Spintelių kūrėjas, Nesting). Here every row — boards, edge
   banding, worktops and own hardware — becomes a warehouse item: matched by
   SKU (Kodas), else by name; a new one starts at 0 in stock. Name, SKU, unit
   and supplier (made if it is new) are kept. Prices are not: ShopFlow shows
   no prices — they live in the shared price list (managers only).
   ============================================================ */
"use strict";

var KainynasSF = {
  UNIT: { m2: "m²", sheet: "sheets", m: "m", pcs: "pcs", set: "sets", pair: "pairs" },
  IC: { board: "layers", top: "layers", edge: "ruler", other: "box" },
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
  apply(cat) {
    var by = App.me && App.me.id, added = 0, updated = 0;
    cat.materials.concat(cat.hardware).forEach(it => {
      var m = this.find(it), unit = this.UNIT[it.unit] || it.unitLabel || "pcs", supId = this.supplier(it.supplier);
      if (m) {
        var patch = { name: it.name, unit: unit };
        if (it.code && it.code !== m.sku) patch.sku = it.code;
        if (supId) patch.supplierId = supId;
        M.updateMaterial(m.id, patch, null);
        updated++;
      } else {
        M.addMaterial({ sku: it.code || D.suggestSku(it.name, { unique: true }), name: it.name, unit: unit, qty: 0, minQty: 0, location: "",
          icon: "📦", ic: it.kind === "hw" ? "box" : this.IC[it.type] || "box", supplierId: supId, reorderQty: null }, by);
        added++;
      }
    });
    if (by) M.log(by, `imported the price list: **${added}** new, **${updated}** updated warehouse items`, {});
    Store.save();
    App.render();
    return { added: added, updated: updated, skipped: 0,
      note: this.L("Prices are not shown in ShopFlow — they stay in the shared price list.", "Kainos ShopFlow nerodomos — jos lieka bendrame kainyne.") };
  },
  open() {
    if (typeof Kainynas === "undefined") { Toast.show(this.L("The price-list form did not load — check the connection", "Kainyno forma neįkelta — patikrinkite internetą")); return; }
    Kainynas.open({
      app: "shopflow", lang: typeof I18N !== "undefined" && I18N.lang === "en" ? "en" : "lt", uses: { mat: true, hw: true },
      where: this.L("ShopFlow — warehouse items (code, name, unit, supplier); no prices", "ShopFlow — sandėlio prekės (kodas, pavadinimas, mato vnt., tiekėjas); be kainų"),
      exists: it => !!this.find(it), apply: cat => this.apply(cat)
    });
  }
};
