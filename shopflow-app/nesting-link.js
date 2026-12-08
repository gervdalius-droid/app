/* ============================================================
   nesting-link.js — a new work order straight from the Nesting app

   Nesting (/nesting/, "🏭 ShopFlow order") leaves its project in IndexedDB
   "db-handoff" → kv "nesting" (kept 30 min) and opens /shopflow-app/?from=nesting:
     • files  — the SWOOD "Report Lists to Excel" workbooks its parts came from,
                exactly as imported (so part codes, cabinets and consumables are
                the real ones and the sheet scans NS-… match the parts);
     • extra  — parts that came from no report list (CSV, typed in): one row per
                part with code, name, board, L, W, qty and edges.
   Once someone who may create projects is signed in, the usual SWOOD import
   opens with all of it already read: check the name, client and date, then
   "Create project" (or into the project ShopFlow suggests when one of that
   name is already here).
   ============================================================ */
"use strict";
var NestingLink = {
  KEY: "nesting",
  MAX_AGE: 30 * 60 * 1000,
  lt() { return typeof I18N === "undefined" || I18N.lang === "lt"; },
  idb(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no IndexedDB"));
      var rq = indexedDB.open("db-handoff", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
      rq.onerror = () => reject(rq.error);
      rq.onsuccess = () => {
        var db = rq.result, tx = db.transaction("kv", mode), r = fn(tx.objectStore("kv"));
        tx.oncomplete = () => { db.close(); resolve(r && "result" in r ? r.result : undefined); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  },
  drop() { return this.idb("readwrite", st => st.delete(this.KEY)).catch(() => {}); },
  boot() {
    this.idb("readonly", st => st.get(this.KEY)).then(h => {
      if (!h || !h.at || Date.now() - h.at > this.MAX_AGE) { if (h) this.drop(); return; }
      if (!(h.files || []).length && !(h.extra || []).length) { this.drop(); return; }
      var tries = 0, wait = () => {   // after the sign-in, whenever that is
        var ready = typeof App !== "undefined" && App.me && typeof SwoodImport !== "undefined" && typeof Modal !== "undefined" && typeof D !== "undefined" && typeof SWOOD !== "undefined";
        if (!ready) { if (tries++ < 3600) setTimeout(wait, 500); return; }
        if (!App.can("orders.create")) {
          if (typeof Toast !== "undefined") Toast.show(this.lt() ? "Užsakymą iš Nesting gali sukurti tik tas, kas kuria projektus — prisijunkite kaip vadovas." : "Only someone who creates projects can take a work order from Nesting — sign in as a manager.", { emoji: "alert", ms: 7000 });
          return;
        }
        this.drop();
        try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
        this.open(h);
      };
      setTimeout(wait, 400);
    }).catch(e => console.warn("[nesting-link]", e));
  },
  /* parts typed in / from CSV, in the shape SWOOD.parse returns */
  extraParsed(h) {
    var parts = (h.extra || []).map(x => ({
      code: String(x.code), name: String(x.name || x.code), solid: String(x.code), board: String(x.board || "Unspecified"),
      l: +x.l || 0, w: +x.w || 0, qty: Math.max(1, Math.round(+x.qty || 1)),
      edges: (x.edges || ["", "", "", ""]).map(v => v == null ? "" : String(v)), edged: (x.edges || []).some(Boolean), notes: String(x.notes || "")
    })).filter(p => p.l && p.w);
    return {
      project: h.project || "Nesting", parts: parts, boards: [], edgeband: [], hardware: [],
      warnings: parts.length ? [(this.lt() ? "Detalės be SWOOD sąrašo (iš Nesting): " : "Parts without a SWOOD list (from Nesting): ") + parts.length] : [],
      columns: null, totalPieces: parts.reduce((s, p) => s + p.qty, 0), fileName: "Nesting"
    };
  },
  /* Only what is in Nesting: a report list also holds parts Nesting leaves out
     (not cut here, removed by hand) — those stay out, and each part gets the
     count Nesting has. */
  keepOnly(p, keep) {
    if (!keep) return p;
    var codes = Object.assign({}, keep.codes || {}), solids = Object.assign({}, keep.solids || {}), out = [], dropped = 0, changed = 0;
    var up = v => String(v || "").trim().toUpperCase();
    var cU = {}, sU = {};
    Object.keys(codes).forEach(k => { cU[up(k)] = (cU[up(k)] || 0) + codes[k]; });
    Object.keys(solids).forEach(k => { sU[up(k)] = (sU[up(k)] || 0) + solids[k]; });
    p.parts.forEach(x => {
      var c = up(x.code), so = up(x.solid);
      var bag = cU[c] > 0 ? cU : sU[so] > 0 ? sU : null, key = bag === cU ? c : so;
      if (!bag) { dropped += x.qty; return; }
      var n = Math.min(x.qty, bag[key]);
      bag[key] -= n;
      if (n < x.qty) { changed++; dropped += x.qty - n; }
      out.push(Object.assign({}, x, { qty: n }));
    });
    // Nesting has more of a code than the list row says (copies added there): add them to the last row of that code
    Object.keys(cU).forEach(k => { if (cU[k] > 0) { var r = out.filter(x => up(x.code) === k).pop(); if (r) { r.qty += cU[k]; changed++; } } });
    Object.keys(sU).forEach(k => { if (sU[k] > 0) { var r = out.filter(x => up(x.solid) === k).pop(); if (r) { r.qty += sU[k]; changed++; } } });
    p.parts = out;
    p.totalPieces = out.reduce((a, x) => a + x.qty, 0);
    if (dropped) (p.warnings || (p.warnings = [])).push((this.lt() ? "Ne Nesting projekte, neįtraukta: " : "Not in the Nesting project, left out: ") + dropped + (this.lt() ? " vnt." : " pcs"));
    return p;
  },
  open(h) {
    SwoodImport.open(null);
    SwoodImport.opts = { portfolioFirst: true, rememberSteps: "sf.nestingSteps" };
    var m = document.querySelector(".sw-modal"); if (!m) return;
    var h2 = m.querySelector("header h2");
    if (h2) h2.textContent = (this.lt() ? "Naujas užsakymas iš Nesting · " : "New work order from Nesting · ") + (h.project || "");
    var body = m.querySelector("#sw-body");
    if (body) body.innerHTML = `<div class="sw-busy"><div class="sync-spinner"></div><span>${this.lt() ? "Skaitomas Nesting projektas…" : "Reading the Nesting project…"}</span></div>`;
    var files = (h.files || []).map(f => new File([f.buf], f.name || "ReportLists_to_Excel.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    var keeps = (h.files || []).map(f => f.keep || null);
    var parsedAll = [], i = 0;
    var next = () => {
      if (i >= files.length) return Promise.resolve();
      var k = i, f = files[i++];
      return f.arrayBuffer().then(buf => SWOOD.parse(buf)).then(p => { p.fileName = f.name; parsedAll.push(this.keepOnly(p, keeps[k])); }).then(next);
    };
    next().then(() => {
      var ex = this.extraParsed(h);
      if (ex.parts.length) parsedAll.push(ex);
      if (!parsedAll.length) throw new Error(this.lt() ? "Nesting projekte nėra detalių" : "The Nesting project has no parts");
      SwoodImport.fileName = files.map(f => f.name).concat(ex.parts.length ? ["Nesting: " + (h.project || "")] : []).join(", ");
      SwoodImport.fileNames = files.map(f => f.name);
      SwoodImport.srcFiles = files.slice();           // the report lists are kept on the order, like a normal import
      SwoodImport.parsedAll = parsedAll.length > 1 ? parsedAll : null;
      SwoodImport.afterParse(SWOOD.merge(parsedAll), m);
      if (SwoodImport.form && h.project && !SwoodImport.target) { SwoodImport.form.name = h.project; SwoodImport.render(m); }
    }).catch(err => {
      SwoodImport.plan = null;
      if (body) body.innerHTML = `<div class="sw-error">${icon("alert", 20)}<div><b>${this.lt() ? "Nepavyko perskaityti" : "Couldn't read it"}</b><span>${esc(err && err.message || String(err))}</span></div></div>${SwoodImport.pickHtml()}`;
      SwoodImport.bind(m);
      var go = m.querySelector("#sw-go"); if (go) go.disabled = true;
    });
  }
};
NestingLink.boot();
