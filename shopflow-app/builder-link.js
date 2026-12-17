/* ============================================================
   builder-link.js — a project finished in Spintelių kūrėjas arrives here

   The builder (/builder/, Gamyba → "Į ShopFlow gamybą") leaves its report
   list — the same .xlsx as its "Detalių sąrašas", read like a SWOOD
   "Report Lists to Excel" export — in localStorage "dbShopflowHandoff" and
   opens /shopflow-app/?from=builder (kept 30 min). Once someone who may create projects
   is signed in, the usual SWOOD import opens with that file already read:
   check the name, client, date and lines, then "Create project" (or into
   the project ShopFlow suggests when one of that name is already here).

   The builder's drawing sheets come along (IndexedDB "db-handoff" → "drawings":
   the very SVG sheets of its "Brėžiniai", each with its cabinet's part names).
   When the project has been created or filled from this handoff, the sheets are
   attached to it as files (f.drw = {builderId, sheet, cab, cont, name, parts});
   sheets from an earlier handoff of the same builder project are replaced.
   The assembly station (assembly.js) opens the sheet of the scanned part's cabinet.

   The builder's fittings come in the handoff too (h.hardware: [{ name, qty, unit,
   cabs: "1, 3×2" }]) and become the project's hardware lines → its Furnitūra pick list.
   ============================================================ */
"use strict";
var BuilderLink = {
  KEY: "dbShopflowHandoff",
  MAX_AGE: 30 * 60 * 1000,
  take() {
    var raw = null, h = null;
    try { raw = localStorage.getItem(this.KEY); } catch (e) { raw = null; }
    if (!raw) return null;
    try { h = JSON.parse(raw); } catch (e) { h = null; }
    if (!h || !h.b64 || Date.now() - (h.at || 0) > this.MAX_AGE) { this.drop(); return null; }
    return h;
  },
  drop() { try { localStorage.removeItem(this.KEY); } catch (e) {} },
  lt() { return typeof I18N === "undefined" || I18N.lang === "lt"; },
  boot() {
    var h = this.take(); if (!h) return;   // also after a sign-in that reloads the page (the ?from=builder is gone then)
    var tries = 0, wait = () => {   // after the sign-in, whenever that is
      var ready = typeof App !== "undefined" && App.me && typeof SwoodImport !== "undefined" && typeof Modal !== "undefined" && typeof D !== "undefined";
      if (!ready) { if (tries++ < 3600) setTimeout(wait, 500); return; }
      if (!App.can("orders.create")) {
        if (typeof Toast !== "undefined") Toast.show(this.lt() ? "Projektą iš Spintelių kūrėjo gali sukurti tik tas, kas kuria projektus — prisijunkite kaip vadovas." : "Only someone who creates projects can take a project from the cabinet builder — sign in as a manager.", { emoji: "alert", ms: 7000 });
        return;
      }
      this.drop();
      try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
      this.open(h);
      if (h.drawings) this.takeDrawings(h);
    };
    setTimeout(wait, 400);
  },
  open(h) {
    var bin = atob(h.b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    var f = new File([u8], h.name || "ReportLists_to_Excel.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    SwoodImport.open(null);
    var m = document.querySelector(".sw-modal"); if (!m) return;
    var h2 = m.querySelector("header h2");
    if (h2) h2.textContent = (this.lt() ? "Į gamybą iš Spintelių kūrėjo · " : "To production from the cabinet builder · ") + (h.project || "");
    Promise.resolve(SwoodImport.load(f, m)).then(() => {   // the builder's own project name and client, when it has them
      if (!SwoodImport.form) return;
      var changed = false;
      /* the builder's fittings (its report list has no HARDWARE_LIST): onto the
         project's material lines, and from there onto its pick list (fittings.js) */
      var P = SwoodImport.plan;
      if (P && Array.isArray(h.hardware) && h.hardware.length && !(P.hardware || []).length) {
        P.hardware = h.hardware.filter(x => x && x.name && +x.qty > 0)
          .map(x => ({ name: String(x.name), qty: +x.qty, unit: x.unit || "vnt", cabs: x.cabs ? String(x.cabs) : undefined }));
        changed = true;
      }
      if (h.project && !SwoodImport.target) { SwoodImport.form.name = h.project; changed = true; }
      if (h.client && !SwoodImport.form.client) { SwoodImport.form.client = h.client; changed = true; }
      if (changed) SwoodImport.render(m);
    });
  }
};
/* ---------- the drawing sheets ---------- */
BuilderLink.idb = function (mode, fn) {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("no IndexedDB"));
    var rq = indexedDB.open("db-handoff", 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
    rq.onerror = () => reject(rq.error);
    rq.onsuccess = () => {
      var db = rq.result, tx = db.transaction("kv", mode), out = fn(tx.objectStore("kv"));
      tx.oncomplete = () => { db.close(); resolve(out && "result" in out ? out.result : undefined); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
};
BuilderLink.takeDrawings = function (h) {
  var t0 = Date.now() - 5000;
  this.idb("readonly", st => st.get("drawings")).then(v => {
    if (!v || !Array.isArray(v.sheets) || !v.sheets.length) return;
    if (h.builderId && v.project && v.project !== h.builderId) return;     // left over from another project
    var solids = {};
    v.sheets.forEach(sh => (sh.parts || []).forEach(n => { solids[String(n).toUpperCase()] = 1; }));
    var tries = 0, watch = () => {                                         // until the import has made (or filled) the project
      var o = (Store.state.orders || []).find(x => x.swood && x.swood.importedAt >= t0 &&
        (x.parts || []).some(p => solids[String(p.solid || "").toUpperCase()]));
      if (o) return this.attachDrawings(o, h.builderId || v.project || "", v.sheets, v.whole);
      if (tries++ < 1800) setTimeout(watch, 1000);                         // 30 minutes to finish the import
    };
    watch();
  }).catch(e => console.warn("[builder-link] drawings", e));
};
BuilderLink.thumb = function (blob) {
  return new Promise(resolve => {
    var u = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      try {
        var k = Math.min(1, 360 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)), cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round((img.naturalWidth || 420) * k)); cv.height = Math.max(1, Math.round((img.naturalHeight || 297) * k));
        var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
        resolve({ w: img.naturalWidth || null, h: img.naturalHeight || null, thumb: cv.toDataURL("image/jpeg", 0.7) });
      } catch (e) { resolve({}); }
      URL.revokeObjectURL(u);
    };
    img.onerror = () => { URL.revokeObjectURL(u); resolve({}); };
    img.src = u;
  });
};
BuilderLink.attachDrawings = function (o, builderId, sheets, whole, keepIdb) {
  var by = App.me && App.me.id;
  D.files().filter(f => f.orderId === o.id && f.drw && f.drw.builderId === builderId).forEach(f => {   // the previous handoff's sheets
    if (typeof Files !== "undefined" && Files.remove) Files.remove(f.id, by); else M.removeFile(f.id, by);
  });
  var n = 0, next = i => {
    if (i === sheets.length && whole && whole.proj) {   // the builder's project itself: the assembly station shows it in the builder's own 3-D view
      var mb = new Blob([JSON.stringify(whole)], { type: "application/json" }), mid = uid("f");
      return Files.putBlob(mid, mb).then(() => {
        M.addFileMeta({ id: mid, name: (this.lt() ? "Spintelių projektas" : "Cabinet project") + ".json", type: "application/json", size: mb.size, orderId: o.id, opId: null, path: Files.path(mid),
          store: Files.storage() ? "uploading" : "local", devices: [Files.deviceId()],
          drw: { builderId: builderId, project: true, cab: null, parts: [] } }, by);
        if (Files.storage()) Files.upload(mid, mb);
      }).catch(e => console.warn("[builder-link] project", e)).then(() => next(i + 1));
    }
    if (i >= sheets.length) {
      if (!keepIdb) this.idb("readwrite", st => st.delete("drawings")).catch(() => {});
      if (typeof Toast !== "undefined") Toast.show((this.lt() ? "Pridėti brėžiniai iš Spintelių kūrėjo: " : "Drawings added from the cabinet builder: ") + n + " · " + o.num, { emoji: "📦" });
      if (typeof App !== "undefined") App.render();
      return;
    }
    var sh = sheets[i], blob = new Blob([sh.svg], { type: "image/svg+xml" }), id = uid("f");
    this.thumb(blob).then(t => Files.putBlob(id, blob).then(() => {
      M.addFileMeta({
        id, name: String(sh.title || ("Brėžinys " + (i + 1))).replace(/[\\/:*?"<>|]+/g, " ").trim() + ".svg", type: "image/svg+xml", size: blob.size,
        w: t.w || null, h: t.h || null, thumb: t.thumb || "", orderId: o.id, opId: null, path: Files.path(id),
        store: Files.storage() ? "uploading" : "local", devices: [Files.deviceId()],
        drw: { builderId: builderId, sheet: sh.id, cab: sh.cab == null ? null : sh.cab, cont: !!sh.cont, name: sh.name || "", parts: (sh.parts || []).slice(0, 400) }
      }, by);
      if (Files.storage()) Files.upload(id, blob);
      n++;
    })).catch(e => console.warn("[builder-link] sheet", sh.title, e)).then(() => next(i + 1));
  };
  next(0);
};
/* ---------- drawings from the Offer app / Brėžiniai (any project, not only the builder's) ----------
   Brėžiniai's "Į ShopFlow" makes the same PDF as its PDF button (pages with the hidden cabinet text the assembly station
   reads) and leaves it in IndexedDB "db-handoff" → "drawings_offer" ({ project, name, pdf, parts }), a note in
   localStorage "dbShopflowDrawings", and opens /shopflow-app/?from=drawings. Here the PDF goes to the projects that had
   it before — a file sent from the same Brėžiniai project (f.drwKey) or one of the same name (the PDF attached by hand) —
   ticked in the list shown every time, to check (Dalius, 2026-12-10): on each it becomes the production drawing's new version (the old one stays as history, the assembly
   tablet shows only the new), and an older copy only attached is removed. The first time, or when asked to choose again,
   a list of projects (those whose parts match ticked, with their job's other projects) is shown. Older sends as single
   sheets (f.drw from the same project) are cleared.
   An engineering project (ENG) takes the PDF as drawings sent for checking (EngFlow: M.submitDrawings), named _v1, _v2, _v3 …
   by its round — a manager confirms them or returns them with remarks; a corrected PDF sent again is the next version, until
   they are confirmed for manufacturing (then no more is sent there). The engineer (role engineer) may send to ENG projects only. */
var DrawLink = {
  KEY: "dbShopflowDrawings",
  MAX_AGE: 60 * 60 * 1000,
  L(en, lt) { return BuilderLink.lt() ? lt : en; },
  take() {
    var h = null; try { h = JSON.parse(localStorage.getItem(this.KEY) || "null"); } catch (e) { h = null; }
    if (!h || Date.now() - (h.at || 0) > this.MAX_AGE) { this.drop(); return null; }
    return h;
  },
  drop() { try { localStorage.removeItem(this.KEY); } catch (e) {} },
  boot() {
    var h = this.take(); if (!h) return;
    var tries = 0, wait = () => {
      var ready = typeof App !== "undefined" && App.me && typeof Modal !== "undefined" && typeof D !== "undefined" && typeof Files !== "undefined" && Store.state && Store.state.orders;
      if (!ready) { if (tries++ < 3600) setTimeout(wait, 500); return; }
      this.engOnly = !App.can("orders.edit");   // the engineer: his engineering projects only
      if (this.engOnly && !(App.me.role === "engineer" || App.isManager())) {
        if (typeof Toast !== "undefined") Toast.show(this.L("Only someone who edits projects can attach drawings — sign in as a manager.", "Brėžinius projektui gali priskirti tik tas, kas redaguoja projektus — prisijunkite kaip vadovas."), { emoji: "alert", ms: 8000 });
        return;
      }
      try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
      BuilderLink.idb("readonly", st => st.get("drawings_offer")).then(v => {
        if (!v || !v.pdf || (h.key && v.project && v.project !== h.key)) { this.drop(); return; }
        var done = (Store.state.orders || []).filter(o => o.type === "eng" && !o.archived && M.drawState(o) === "ok" && D.files().some(f => f.orderId === o.id && this.same(f, v)));
        if (done.length && typeof Toast !== "undefined") Toast.show(done.map(o => o.num).join(", ") + ": " + this.L("the drawings are confirmed for manufacturing — no new version is sent there", "brėžiniai patvirtinti gamybai — nauja versija ten nesiunčiama"), { emoji: "check", ms: 9000 });
        this.pick(h, v, h.pick ? [] : this.targets(v));   // always shown: the projects that had it (and those whose parts match) ticked, to check
      }).catch(e => console.warn("[draw-link]", e));
    };
    setTimeout(wait, 400);
  },
  nk(s) { return String(s || "").trim().toUpperCase(); },
  /* a file of this order that is this drawing: sent from the same Brėžiniai project, or the same PDF's name */
  same(f, v) { return f && f.kind !== "email" && (f.drwKey === v.project || (/pdf/i.test(f.type || "") && this.nk(f.name) === this.nk(v.name))); },
  /* an engineering project still taking drawings: not handed off, its drawings not confirmed yet */
  engOpen(o) { return o.type === "eng" && !o.archived && !o.handedOffTo && M.drawState(o) !== "ok"; },
  allowed(o) { return !o.archived && (o.type === "eng" ? this.engOpen(o) : !this.engOnly); },
  /* the projects that already have this drawing */
  targets(v) {
    var self = this, live = {};
    (Store.state.orders || []).forEach(o => { if (self.allowed(o)) live[o.id] = o; });
    var ids = [];
    D.files().forEach(f => { if (f.orderId && live[f.orderId] && self.same(f, v) && ids.indexOf(f.orderId) < 0) ids.push(f.orderId); });
    return ids.map(id => live[id]);
  },
  score(o, want) {
    var n = 0; (o.parts || []).forEach(p => { if (want[this.nk(p.solid)] || want[this.nk(p.code)]) n++; });
    return n;
  },
  /* the PDF onto each project, one after another */
  send(v, orders) {
    var self = this, by = App.me && App.me.id, done = [], i = 0;
    self.drop();
    BuilderLink.idb("readwrite", st => st.delete("drawings_offer")).catch(() => {});
    var next = () => {
      if (i >= orders.length) {
        App.render();
        if (typeof Toast !== "undefined") Toast.show(self.L("Drawings updated: ", "Brėžiniai atnaujinti: ") + done.join(", "), { emoji: "check", ms: 9000 });
        return;
      }
      var o = orders[i++];
      (o.type === "eng" ? self.eng(o, v, by) : self.one(o, v, by)).then(r => { if (r) done.push(o.num + (o.type === "eng" ? " → " + self.L("for checking", "patikrai") + " v" + r : r > 1 ? " (v" + r + ")" : "")); }).catch(e => {
        console.warn("[draw-link]", e);
        if (typeof Toast !== "undefined") Toast.show(o.num + ": " + (e && e.message || e), { emoji: "alert", ms: 8000 });
      }).then(next);
    };
    next();
  },
  one(o, v, by) {
    var self = this, file;
    try { file = new File([v.pdf], v.name, { type: "application/pdf" }); } catch (e) { file = new Blob([v.pdf], { type: "application/pdf" }); file.name = v.name; }
    /* what is there now: the production drawing it replaces, the copies only attached, older single sheets */
    var cur = D.prodDrawings(o).find(d => self.same(D.file(d.fileId), v));
    var olds = D.files().filter(f => f.orderId === o.id && (self.same(f, v) || (f.drw && f.drw.builderId === v.project)) && !(cur && f.id === cur.fileId));
    var inHist = {}; (o.drawings || []).forEach(d => { inHist[d.fileId] = 1; });
    return Files.attach(file, { orderId: o.id }, by).then(meta => {
      if (!meta || !meta.id) throw new Error(self.L("could not attach the PDF", "nepavyko pridėti PDF"));
      var f = D.file(meta.id); if (f) { f.drwKey = v.project; Store.save(); }
      var nd = cur ? M.replaceProdDrawing(o.id, cur.id, meta.id, by) : null;
      if (!nd) M.addProdDrawings(o.id, [meta.id], by, "drawings");
      /* the replaced drawing and older copies only attached go — one current drawing, nothing kept behind */
      if (nd && typeof ProdDrawings !== "undefined") ProdDrawings.prune(o, by);
      return olds.filter(x => !inHist[x.id]).reduce((p, x) => p.then(() => (Files.remove ? Files.remove(x.id, by) : M.removeFile(x.id, by))).catch(() => {}), Promise.resolve()).then(() => {
        if (typeof Assembly !== "undefined" && Assembly.numberFrom) Assembly.numberFrom(o, meta.id).catch(() => {});
        return nd ? nd.v : 1;
      });
    });
  },
  /* an engineering project: the PDF as the next version sent for checking (_v1, _v2 …) */
  eng(o, v, by) {
    var self = this, rounds = M.drawReviews(o), last = rounds[rounds.length - 1];
    if (last && last.status === "ok") return Promise.reject(new Error(self.L("the drawings are already confirmed for manufacturing", "brėžiniai jau patvirtinti gamybai")));
    var n = rounds.length + 1, name = String(v.name || "breziniai.pdf").replace(/(_v\d+)?\.pdf$/i, "") + "_v" + n + ".pdf", file;
    try { file = new File([v.pdf], name, { type: "application/pdf" }); } catch (e) { file = new Blob([v.pdf], { type: "application/pdf" }); file.name = name; }
    return Files.attach(file, { orderId: o.id }, by).then(meta => {
      if (!meta || !meta.id) throw new Error(self.L("could not attach the PDF", "nepavyko pridėti PDF"));
      var f = D.file(meta.id); if (f) f.drwKey = v.project;
      if (last && last.status === "pending") { last.status = "replaced"; last.replacedAt = Date.now(); }   // not checked yet: the newer one is checked instead
      M.submitDrawings(o.id, { note:v.note || self.L("From Brėžiniai", "Iš Brėžinių programos"), fileIds:[meta.id] }, by);
      if (typeof Assembly !== "undefined" && Assembly.numberFrom) Assembly.numberFrom(o, meta.id).catch(() => {});
      return n;
    });
  },
  engLabel(o) {
    var st = M.drawState(o), r = M.drawReviews(o), n = r.length;
    var t = st === "pending" ? this.L("v" + n + " waiting for the check", "v" + n + " laukia patikros") : st === "remarks" ? this.L("v" + n + " returned with remarks", "v" + n + " grąžinta su pastabomis")
      : st === "ok" ? this.L("confirmed for manufacturing", "patvirtinta gamybai") : st === "replaced" ? "v" + n : this.L("no drawings yet", "brėžinių dar nėra");
    return "ENG · " + t + (st !== "ok" ? " → v" + (n + 1) : "");
  },
  pick(h, v, pre) {
    var self = this, want = {};
    (v.parts || []).forEach(n => { want[self.nk(n)] = 1; });
    var all = (Store.state.orders || []).filter(o => self.allowed(o));
    all.forEach(o => { o._dl = self.score(o, want); });
    /* the matching projects' job (portfolio): its other projects are listed with them */
    var pfs = {}; all.forEach(o => { if (o._dl && o.portfolioId) pfs[o.portfolioId] = 1; });
    var hint = self.nk(h.project);
    var had = {}; (pre || []).forEach(o => { had[o.id] = 1; if (o.portfolioId) pfs[o.portfolioId] = 1; });
    var rank = o => (had[o.id] ? 4 : 0) + (o._dl ? 2 : 0) + (o.portfolioId && pfs[o.portfolioId] ? 1 : 0);
    all.sort((a, b) => rank(b) - rank(a) || b._dl - a._dl || (hint && (self.nk(b.product).indexOf(hint) >= 0) - (self.nk(a.product).indexOf(hint) >= 0)) || (b.createdAt || 0) - (a.createdAt || 0));
    var sel = {}; all.forEach(o => { if (o._dl || had[o.id]) sel[o.id] = 1; });
    var pfName = o => { var p = o.portfolioId && D.portfolio && D.portfolio(o.portfolioId); return p ? p.name : ""; };
    var row = o => '<label class="dl-row" style="display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);cursor:pointer">' +
      '<input type="checkbox" data-dl="' + esc(o.id) + '"' + (sel[o.id] ? " checked" : "") + ' style="width:20px;height:20px">' +
      "<span><b>" + esc(o.num || "") + "</b> · " + esc(o.product || o.name || "") + (o.client ? ' <span style="color:var(--text-3)">· ' + esc(o.client) + "</span>" : "") +
      (pfName(o) || o.type === "eng" ? '<br><small style="color:var(--text-3)">' + esc([o.type === "eng" ? self.engLabel(o) : "", pfName(o)].filter(Boolean).join(" · ")) + "</small>" : "") + "</span>" +
      (had[o.id] || o._dl ? '<span style="white-space:nowrap;color:#1f7a4a;font-weight:600;text-align:right">' + (had[o.id] ? esc(self.L("had these drawings", "turi šiuos brėžinius")) + (o._dl ? "<br>" : "") : "") + (o._dl ? o._dl + " " + esc(self.L("parts match", "detalių sutampa")) : "") + "</span>" : "<span></span>") + "</label>";
    var list = q => {
      q = self.nk(q);
      var xs = all.filter(o => !q || self.nk([o.num, o.product, o.name, o.client, pfName(o)].join(" ")).indexOf(q) >= 0 || sel[o.id]);
      if (!q) { var top = xs.filter(o => rank(o) > 0); xs = top.length ? top.concat(xs.filter(o => !rank(o)).slice(0, 15)) : xs.slice(0, 25); }
      return xs.slice(0, 60).map(row).join("") || '<p style="color:var(--text-3)">' + esc(self.L("No project found.", "Projekto nerasta.")) + "</p>";
    };
    var n = () => Object.keys(sel).length;
    Modal.open(
      "<header><h2>📐 " + esc(this.L("Drawings into projects", "Brėžiniai į projektus")) + '</h2><button class="icon-btn" data-close>✕</button></header>' +
      '<div class="modal-body"><p style="margin:0 0 10px;color:var(--text-2)"><b>' + esc(v.name || "") + "</b> · " + (v.n || "") + " " + esc(this.L("sheets", "lapai")) + ". " +
      esc(this.engOnly ? this.L("Check the engineering project. The PDF is sent for checking as the next version (_v1, _v2 …), until the drawings are confirmed for manufacturing. Projects that had these drawings are ticked.", "Patikrinkite inžinerinį projektą. PDF pateikiamas patikrai kaip kita versija (_v1, _v2 …), kol brėžiniai bus patvirtinti gamybai. Projektai, turintys šiuos brėžinius, pažymėti.")
        : this.L("Check which projects these drawings are for: those that had them, or whose parts match, are ticked. On each they replace the previous drawings (a new version); an ENG project gets them for checking as the next version (_v2, _v3 …).", "Patikrinkite, kuriems projektams šie brėžiniai: pažymėti tie, kurie juos jau turi ar kurių detalės sutampa. Kiekviename jie pakeis ankstesnius (nauja versija); ENG projektui — patikrai kaip kita versija (_v2, _v3 …).")) + "</p>" +
      '<input type="search" id="dl-q" placeholder="' + esc(this.L("Search: number, name, client, job…", "Paieška: numeris, pavadinimas, klientas, darbas…")) + '" style="width:100%;margin-bottom:10px">' +
      '<div id="dl-list" style="display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto">' + list("") + "</div></div>" +
      '<footer><button class="btn" data-close>' + esc(this.L("Cancel", "Atšaukti")) + '</button><button class="btn primary" id="dl-ok"></button></footer>',
      m => {
        var q = m.querySelector("#dl-q"), box = m.querySelector("#dl-list"), ok = m.querySelector("#dl-ok");
        var upd = () => { ok.textContent = self.L("Attach", "Priskirti") + (n() ? " (" + n() + ")" : ""); ok.disabled = !n(); };
        upd();
        if (q) q.oninput = () => { box.innerHTML = list(q.value); };
        box.addEventListener("change", e => { var c = e.target.closest("[data-dl]"); if (!c) return; if (c.checked) sel[c.getAttribute("data-dl")] = 1; else delete sel[c.getAttribute("data-dl")]; upd(); });
        ok.onclick = () => { var os = Object.keys(sel).map(id => D.order(id)).filter(Boolean); if (!os.length) return; Modal.close(); self.send(v, os); };
      });
  }
};
BuilderLink.boot();
DrawLink.boot();
