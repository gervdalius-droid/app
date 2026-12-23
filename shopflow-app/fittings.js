/* ============================================================
   fittings.js — Furnitūra: a project's fittings pick list

   A project made from a report list (SWOOD macro or Spintelių kūrėjas)
   already carries its fittings as material lines (HARDWARE_LIST, or the
   builder's own hardware list in the handoff). This turns them into a
   pick list someone in the workshop works through in the warehouse:

   - one line per fitting, same fittings summed ("MEDSRAIGTIS 3x16" from
     four SWOOD configurations is one line of 104), with the shelf and
     the stock count when it is linked to the warehouse;
   - Paimta: one tap, or one scan of the line's QR on the printed list.
     Stock goes down by what was taken; undo puts it back;
   - Trūksta: how many are missing and why. Every manager is notified at
     once, the project shows it, and Sandėlis → "What the jobs need" lists
     every missing fitting of every project until it is ordered/arrived;
   - the printed list: a QR for the project (a phone camera opens this
     list straight away) and a QR per line (a scanner marks it taken).

   State lives on the project: o.fit[key] = { got, miss, note, by, at,
   mby, mat, ord, ordBy, ordAt, skip }, key = the fitting's clean name, so
   a re-import of the report list keeps what was already picked.
   ============================================================ */
"use strict";

var Fittings = {
  open_: null,          // orderId of the open list
  filter: "todo",       // todo | all | miss | done
  form: null,           // key of the line whose "Trūksta" form is open
  noteEdit: null,       // "__list" or a line's key: its note being written
  showSkipped: false,
  flash: null,          // { key, ok, text, at } — the last scan's answer
  camera: false,

  lt() { return typeof I18N === "undefined" || I18N.lang === "lt"; },
  L(lt, en) { return this.lt() ? lt : en; },

  /* ---------- which material lines are fittings, and their names ---------- */
  UNITS: /^(pcs|vnt\.?|kompl\.?|kpl\.?|komplekt.*|pak\.?|pora|poros|set|sets|pc|ea)$/i,
  isFitting(l) {
    if (!l || l.hw === false) return false;
    if (l.hw === true) return true;
    var u = String(l.unit || "").trim();
    return this.UNITS.test(u);
  },
  /* SWOOD names a fitting "<file>-<configuration>": the configuration is the
     useful part ("Konfirmatas-Konfirmatas 5 x 40" → "Konfirmatas 5 x 40"),
     unless it is the default one, then the file is ("DU232T-Défaut" → "DU232T").
     A long file name that carries where it sits ("TANDEM 300mm_TANDEM_ANTRESOLE_…")
     keeps its first words. Blum's "… | CLIP Top | Hinge | 110 | …" keeps its head. */
  clean(name, fromBuilder) {
    var s = String(name || "").trim();
    if (fromBuilder) return s;
    if (s.indexOf(" | ") > 0) {
      var head = s.split(" | ")[0].trim();
      var m = head.match(/^(.*?)-(Blum|Hettich|Hafele|Häfele|GTV|Grass|Salice)$/i);
      return m ? m[1].trim() + " (" + m[2] + ")" : head;
    }
    var i = s.lastIndexOf("-");
    if (i <= 0 || i === s.length - 1) return s;
    var file = s.slice(0, i).trim(), conf = s.slice(i + 1).trim();
    if (/^(d[ée]faut|default|standard|standartas)$/i.test(conf)) {
      var mm = file.match(/^([^_]*\s[^_]*)_/);
      return (mm ? mm[1] : file).trim();
    }
    return conf;
  },
  key(name) { return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase(); },
  /* a short code that does not change when the list is re-imported */
  hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ("0000" + ((h >>> 0) % 1679616).toString(36).toUpperCase()).slice(-4);
  },
  code(o, key) { return "FT-" + o.num + "-" + this.hash(key); },
  url(o) {
    var base = location.origin + location.pathname.replace(/[^/]*$/, "");
    if (!/shopflow-app\/$/.test(base)) base = location.origin + "/shopflow-app/";
    return base + "?pick=" + encodeURIComponent(o.num);
  },
  autoSkip(name) { return /(^|_)Baze$/i.test(name); },

  /* the pick list of a project: lines, summed by clean name */
  lines(o) {
    if (!o) return [];
    var by = new Map(), fit = o.fit || {};
    (o.materials || []).forEach(l => {
      if (!this.isFitting(l)) return;
      var name = this.clean(l.name || (D.material(l.materialId) || {}).name, !!l.cabs);   // the builder's lines carry their cabinets and clean names
      if (!name) return;
      var k = this.key(name);
      var g = by.get(k);
      if (!g) { g = { key: k, name, raws: [], lines: [], qty: 0, unit: l.unit || "vnt", cabs: [] }; by.set(k, g); }
      g.lines.push(l);
      g.qty += +l.qty || 0;
      if (l.name && l.name !== name && g.raws.indexOf(l.name) < 0) g.raws.push(l.name);
      if (l.cabs) g.cabs.push(l.cabs);
    });
    var out = [...by.values()];
    out.forEach(g => {
      g.qty = Math.round(g.qty * 1000) / 1000;
      var st = fit[g.key] || {};
      g.st = st;
      /* taken before this list existed, with the old "mark as used" */
      var legacy = g.lines.filter(l => l.consumed && !l.fitUsed).reduce((a, l) => a + (+l.qty || 0), 0);
      g.got = Math.min(g.qty, Math.max(+st.got || 0, legacy));
      g.miss = Math.min(g.qty - g.got, +st.miss || 0);
      g.skip = st.skip !== undefined ? !!st.skip : this.autoSkip(g.name);
      g.left = Math.max(0, Math.round((g.qty - g.got - g.miss) * 1000) / 1000);
      g.state = g.skip ? "skip" : g.got >= g.qty ? "done" : g.miss > 0 ? "miss" : g.got > 0 ? "part" : "todo";
      var withMat = g.lines.find(l => l.materialId && D.material(l.materialId));
      g.mat = withMat ? D.material(withMat.materialId) : st.mat ? D.material(st.mat) : null;
      g.code = this.code(o, g.key);
      if (g.unit === "pcs") g.unit = "vnt";
    });
    var loc = g => g.mat && g.mat.location ? String(g.mat.location) : "~";
    var rank = { miss: 0, part: 1, todo: 1, done: 2, skip: 3 };
    out.sort((a, b) => rank[a.state] - rank[b.state] || loc(a).localeCompare(loc(b), undefined, { numeric: true }) || a.name.localeCompare(b.name));
    return out;
  },
  summary(o) {
    var ls = this.lines(o).filter(g => !g.skip);
    return { total: ls.length, done: ls.filter(g => g.state === "done").length, miss: ls.filter(g => g.state === "miss").length, missOpen: ls.filter(g => g.state === "miss" && !(g.st.ord)).length };
  },

  /* ---------- changes ---------- */
  me() { return App.me && App.me.id; },
  st(o, key) { o.fit = o.fit || {}; return o.fit[key] = o.fit[key] || {}; },
  /* stock follows what was taken: the change in "got", on the linked stock item */
  _stock(o, g, delta) {
    if (!delta || !g.mat) return;
    g.mat.qty = Math.round(((+g.mat.qty || 0) - delta) * 1000) / 1000;
    M._move(g.mat.id, -delta, (delta > 0 ? "Paimta furnitūra " : "Grąžinta furnitūra ") + o.num, this.me(), o.id);
  },
  _consumed(o, g, got) {
    var full = got >= g.qty;
    g.lines.forEach(l => {
      if (l.consumed && !l.fitUsed) return;          // the old way's own record stays
      if (full) { l.consumed = true; l.fitUsed = true; l.consumedAt = l.consumedAt || Date.now(); l.consumedBy = l.consumedBy || this.me(); }
      else if (l.fitUsed) { l.consumed = false; l.fitUsed = false; l.consumedAt = null; l.consumedBy = null; }
    });
  },
  setGot(o, g, got, miss, note) {
    got = Math.max(0, Math.min(g.qty, Math.round(got * 1000) / 1000));
    miss = Math.max(0, Math.min(g.qty - got, Math.round((miss || 0) * 1000) / 1000));
    var st = this.st(o, g.key);
    var before = g.got;
    this._stock(o, g, got - before);
    st.got = got; st.by = this.me(); st.at = Date.now();
    var wasMiss = +st.miss || 0;
    st.miss = miss;
    if (miss > 0) { if (note !== undefined) st.note = note; st.mby = this.me(); if (!wasMiss) { st.ord = null; st.ordAt = null; } }
    else { st.note = ""; st.ord = null; }
    if (g.mat) st.mat = g.mat.id;
    this._consumed(o, g, got);
    return { before, got, miss, wasMiss };
  },
  take(orderId, key, how) {
    var o = D.order(orderId), g = o && this.lines(o).find(x => x.key === key);
    if (!g) return null;
    if (g.skip) { this.st(o, key).skip = false; g = this.lines(o).find(x => x.key === key); }
    var r = this.setGot(o, g, g.qty, 0);
    M.log(this.me(), `paėmė furnitūrą **${esc0(g.name)}** ${g.qty} ${g.unit} · ${o.num}${how ? " (" + how + ")" : ""}`, { orderId: o.id });
    Store.save();
    return { g, r };
  },
  undo(orderId, key) {
    var o = D.order(orderId), g = o && this.lines(o).find(x => x.key === key);
    if (!g) return;
    this.setGot(o, g, 0, 0);
    M.log(this.me(), `atšaukė furnitūros paėmimą **${esc0(g.name)}** · ${o.num}`, { orderId: o.id });
    Store.save();
  },
  missing(orderId, key, gotNow, missQty, note) {
    var o = D.order(orderId), g = o && this.lines(o).find(x => x.key === key);
    if (!g) return;
    var r = this.setGot(o, g, gotNow, missQty, note);
    M.log(this.me(), `pažymėjo, kad trūksta **${esc0(g.name)}** ${r.miss} ${g.unit}${note ? " — " + esc0(note) : ""} · ${o.num}`, { orderId: o.id });
    if (r.miss > 0) {
      var who = D.member(this.me());
      var to = (Store.state.members || []).filter(m => m.role === "manager" && m.id !== this.me() && !m.archived && !m.disabled).map(m => m.id);
      var en = `${who ? who.name : "Workshop"}: ${o.num} is missing ${r.miss} ${g.unit} ${g.name}${note ? " — " + note : ""}`;
      var lt = `${who ? who.name : "Dirbtuvė"}: ${o.num} trūksta ${g.name} — ${r.miss} ${g.unit}${note ? " (" + note + ")" : ""}`;
      to.forEach(id => M.notify(id, { type: "fit_missing", orderId: o.id, text: M._ltText ? M._ltText(en, lt) : lt }, this.me()));
    }
    Store.save();
  },
  /* management: ordered → it is on its way; arrived → back on the list to take */
  ordered(orderId, key, on) {
    var o = D.order(orderId); if (!o) return;
    var st = this.st(o, key);
    st.ord = on ? "ordered" : null; st.ordBy = on ? this.me() : null; st.ordAt = on ? Date.now() : null;
    var g = this.lines(o).find(x => x.key === key);
    M.log(this.me(), `${on ? "užsakė" : "atšaukė užsakymą"} furnitūros **${esc0(g ? g.name : key)}** · ${o.num}`, { orderId: o.id });
    Store.save();
  },
  arrived(orderId, key) {
    var o = D.order(orderId); if (!o) return;
    var st = this.st(o, key);
    st.miss = 0; st.note = ""; st.ord = null; st.arrivedAt = Date.now(); st.arrivedBy = this.me();
    var g = this.lines(o).find(x => x.key === key);
    M.log(this.me(), `furnitūra **${esc0(g ? g.name : key)}** atvyko — galima paimti · ${o.num}`, { orderId: o.id });
    Store.save();
  },
  /* free text: one note for the whole list (o.fitNote), one per line (st.memo) */
  setNote(orderId, key, text) {
    var o = D.order(orderId); if (!o) return;
    text = String(text || "").trim().slice(0, 500);
    var was;
    if (!key) { was = o.fitNote || ""; o.fitNote = text; o.fitNoteBy = this.me(); o.fitNoteAt = Date.now(); }
    else { var st = this.st(o, key); was = st.memo || ""; st.memo = text; st.memoBy = this.me(); st.memoAt = Date.now(); }
    if (was === text) return;
    var g = key && this.lines(o).find(x => x.key === key);
    M.log(this.me(), `${text ? "parašė pastabą" : "ištrynė pastabą"} furnitūros sąraše${g ? " prie **" + esc0(g.name) + "**" : ""} · ${o.num}${text ? ": " + esc0(text) : ""}`, { orderId: o.id });
    Store.save();
  },
  noteHtml(key, text, by, at) {
    var L = this.L.bind(this), id = key || "__list";
    var m = by && D.member(by);
    if (this.noteEdit === id) return `<div class="fit-note edit${key ? "" : " list"}" data-fit-note-box="${esc(id)}">
      <textarea id="fit-note-t" rows="${key ? 2 : 3}" maxlength="500" placeholder="${key ? L("Pastaba šiai eilutei, pvz. „paimta iš kito projekto dėžės“", "A note for this line") : L("Pastaba visam sąrašui, pvz. „sudėta į dėžę Nr. 3 prie surinkimo“", "A note for the whole list")}">${esc(text || "")}</textarea>
      <div class="fit-form-acts">${text ? `<button type="button" class="link red" data-fit-note-del="${esc(id)}">${L("Ištrinti", "Delete")}</button><span class="grow"></span>` : ""}<button type="button" class="btn" data-fit-note-cancel>${L("Atšaukti", "Cancel")}</button><button type="button" class="btn primary" data-fit-note-save="${esc(id)}">${L("Išsaugoti", "Save")}</button></div>
    </div>`;
    if (!text) return "";
    return `<button type="button" class="fit-note${key ? "" : " list"}" data-fit-note="${esc(id)}">${icon("sticky", 14)} <span class="grow">${esc(text)}</span><span class="fit-note-who">${m ? esc(m.name) : ""}${at ? " · " + new Date(at).toLocaleString(this.lt() ? "lt-LT" : "en-GB", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span></button>`;
  },
  setSkip(orderId, key, on) {
    var o = D.order(orderId); if (!o) return;
    this.st(o, key).skip = !!on;
    Store.save();
  },
  /* every missing fitting of every open project — for the managers */
  allMissing() {
    var out = [];
    (Store.state.orders || []).forEach(o => {
      if (o.archived || o.type === "eng" || !o.fit) return;
      this.lines(o).forEach(g => { if (g.state === "miss") out.push({ o, g }); });
    });
    out.sort((a, b) => (a.g.st.ord ? 1 : 0) - (b.g.st.ord ? 1 : 0) || (a.o.due || 0) - (b.o.due || 0));
    return out;
  },

  /* ---------- scanning ---------- */
  parse(v) {
    v = String(v || "").trim();
    var m = v.match(/[?&]pick=([^&#\s]+)/i);
    if (m) return { num: decodeURIComponent(m[1]) };
    m = v.match(/^FT[-_ ](.+)[-_ ]([0-9A-Z]{4})$/i);
    if (m) return { num: m[1], h: m[2].toUpperCase() };
    return null;
  },
  isCode(v) { return !!this.parse(v); },
  findOrder(num) {
    var n = String(num || "").toUpperCase().replace(/[_ ]/g, "-");
    return (Store.state.orders || []).find(o => String(o.num).toUpperCase() === n || o.id === num) || null;
  },
  handleScan(v, how) {
    var p = this.parse(v);
    if (!p) return false;
    var o = this.findOrder(p.num);
    if (!o) {
      this.beep("err");
      Toast.show(this.L(`Projektas ${p.num} nerastas`, `No project ${p.num}`), { emoji: "🚫" });
      return true;
    }
    if (!p.h) { this.open(o.id); this.beep("ok"); return true; }
    var g = this.lines(o).find(x => this.hash(x.key) === p.h);
    if (this.open_ !== o.id) this.open(o.id);
    if (!g) { this.flash = { ok: false, text: this.L("Šios eilutės sąraše nebėra — spausdinkite sąrašą iš naujo", "This line is no longer on the list — print the list again"), at: Date.now() }; this.beep("err"); this.paint(); return true; }
    if (g.state === "done") { this.flash = { key: g.key, ok: true, warn: true, text: this.L(`Jau paimta: ${g.name}`, `Already taken: ${g.name}`), at: Date.now() }; this.beep("warn"); this.paint(); return true; }
    this.take(o.id, g.key, how || this.L("skenuota", "scanned"));
    this.flash = { key: g.key, ok: true, text: `${g.name} — ${g.qty} ${g.unit}`, at: Date.now(), undo: true };
    this.beep("ok");
    this.paint();
    return true;
  },
  beep(kind) {
    try { if (typeof ScanStation !== "undefined" && ScanStation.beep) ScanStation.beep(kind === "ok" ? "ok" : kind === "err" ? "err" : "warn"); } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(kind === "ok" ? 60 : [80, 60, 80]); } catch (e) {}
  },

  /* ---------- the screen ---------- */
  open(orderId) {
    this.open_ = orderId; this.form = null; this.noteEdit = null; this.flash = null; this.filter = "todo";
    var o = D.order(orderId);
    if (o) { var s = this.summary(o); if (!s.total || s.done + s.miss >= s.total) this.filter = "all"; }
    var root = document.getElementById("fit-root");
    if (!root) { root = document.createElement("div"); root.id = "fit-root"; document.body.appendChild(root); }
    this._html = null;
    this.paint();
  },
  close() {
    this.stopCamera();
    this.open_ = null; this.form = null;
    var root = document.getElementById("fit-root"); if (root) root.innerHTML = "";
    if (typeof App !== "undefined") App.render();
  },
  paint() {
    var root = document.getElementById("fit-root");
    if (!root || !this.open_) return;
    var o = D.order(this.open_);
    if (!o) return this.close();
    /* someone typing in the missing form: don't rebuild under their fingers */
    var ae = document.activeElement;
    if ((this.form || this.noteEdit) && ae && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.id !== "fit-cap") return;
    var html = this.html(o);
    if (html === this._html) return;
    var list = root.querySelector(".fit-list"), top = list ? list.scrollTop : 0;
    root.innerHTML = html; this._html = html;
    var l2 = root.querySelector(".fit-list"); if (l2 && top) l2.scrollTop = top;
    this.bind(root, o);
  },
  rowHtml(o, g) {
    var L = this.L.bind(this), mgr = App.isManager && App.isManager();
    var who = id => { var m = id && D.member(id); return m ? esc(m.name) : ""; };
    var time = ts => ts ? new Date(ts).toLocaleString(this.lt() ? "lt-LT" : "en-GB", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    var stock = g.mat && g.mat.location ? `<span class="fit-chip${(+g.mat.qty || 0) < g.left ? " low" : ""}" title="${esc(g.mat.name)}">${icon("warehouse", 12)} ${esc(g.mat.location)}</span>` : "";
    var qty = `<div class="fit-qty"><b>${esc(String(g.state === "part" || g.state === "miss" ? g.left || g.miss : g.qty))}</b><span>${esc(g.unit)}</span></div>`;
    var fl = this.flash && this.flash.key === g.key && Date.now() - this.flash.at < 8000 ? " flash" : "";
    var noteBtn = "";   // the line's note and the rarer actions live on its card (tap the picture or the name)
    var body;
    if (this.form === g.key) {
      var left = Math.round((g.qty - g.got) * 1000) / 1000;
      body = `<div class="fit-form" data-fit-form="${esc(g.key)}">
        <div class="fit-form-row"><label>${L("Paėmiau", "Took")} <input type="number" inputmode="decimal" min="0" max="${g.qty}" step="any" id="fit-f-got" value="${g.got}"></label>
        <label>${L("Trūksta", "Missing")} <input type="number" inputmode="decimal" min="0" max="${g.qty}" step="any" id="fit-f-miss" value="${left - 0}"></label><span class="muted">${L("iš", "of")} ${g.qty} ${esc(g.unit)}</span></div>
        <div class="fit-reasons">${[L("Nėra sandėlyje", "None in stock"), L("Per mažai", "Not enough"), L("Neranda", "Can't find it"), L("Sugadinta", "Damaged"), L("Ne tas modelis", "Wrong model")].map(r => `<button type="button" class="fit-reason" data-fit-reason="${esc(r)}">${esc(r)}</button>`).join("")}</div>
        <input type="text" id="fit-f-note" placeholder="${L("Pastaba (nebūtina)", "Note (optional)")}" value="${esc(g.st.note || "")}">
        <div class="fit-form-acts"><button type="button" class="btn" data-fit-cancel>${L("Atšaukti", "Cancel")}</button><button type="button" class="btn danger-solid" data-fit-miss-send="${esc(g.key)}">${icon("alert", 15)} ${L("Pranešti, kad trūksta", "Report missing")}</button></div>
      </div>`;
    } else if (g.state === "done") {
      body = `<div class="fit-acts"><span class="fit-done">${icon("check-circle", 16)} ${L("Paimta", "Taken")}${g.st.by ? " · " + who(g.st.by) : ""}${g.st.at ? " · " + time(g.st.at) : ""}</span><button type="button" class="link" data-fit-undo="${esc(g.key)}">${L("Atšaukti", "Undo")}</button>${noteBtn}</div>`;
    } else if (g.state === "skip") {
      body = `<div class="fit-acts"><span class="muted">${L("Nerenkama iš sandėlio", "Not picked from the warehouse")}</span><button type="button" class="link" data-fit-unskip="${esc(g.key)}">${L("Grąžinti į sąrašą", "Back on the list")}</button></div>`;
    } else {
      var missInfo = g.state === "miss" ? `<div class="fit-missinfo">${icon("alert", 14)} <b>${L("Trūksta", "Missing")} ${g.miss} ${esc(g.unit)}</b>${g.st.note ? " — " + esc(g.st.note) : ""}${g.st.mby ? ` · ${who(g.st.mby)} ${time(g.st.at)}` : ""}${g.got ? ` · ${L("paimta", "taken")} ${g.got}` : ""}
        ${g.st.ord ? `<span class="fit-ord">${icon("truck", 12)} ${L("Užsakyta", "Ordered")}${g.st.ordBy ? " · " + who(g.st.ordBy) : ""}</span>` : `<span class="fit-ord wait">${L("Vadovas informuotas", "Manager notified")}</span>`}</div>` : "";
      var mgrActs = g.state === "miss" && mgr ? `<div class="fit-mgr">${g.st.ord ? `<button type="button" class="btn sm" data-fit-unord="${esc(g.key)}">${L("Neužsakyta", "Not ordered")}</button>` : `<button type="button" class="btn sm" data-fit-ord="${esc(g.key)}">${icon("truck", 13)} ${L("Užsakyta", "Ordered")}</button>`}<button type="button" class="btn sm" data-fit-arrived="${esc(g.key)}">${icon("check", 13)} ${L("Atvyko — galima imti", "Arrived — can be taken")}</button></div>` : "";
      body = `${missInfo}<div class="fit-acts big">
        <button type="button" class="btn fit-take" data-fit-take="${esc(g.key)}">${icon("check", 18)} ${g.state === "miss" ? L("Paimta viskas", "Took it all") : L("Paimta", "Taken")}</button>
        <button type="button" class="btn fit-miss" data-fit-miss="${esc(g.key)}">${icon("alert", 16)} ${g.state === "miss" ? L("Keisti", "Change") : L("Trūksta", "Missing")}</button>
${noteBtn}
      </div>${mgrActs}`;
    }
    var note = g.st.memo ? `<button type="button" class="fit-note" data-fit-pic="${esc(g.key)}">${icon("sticky", 14)} <span class="grow">${esc(g.st.memo)}</span></button>` : "";
    return `<div class="fit-row s-${g.state}${fl}" data-key="${esc(g.key)}">
      ${this.thumbHtml(g)}
      <div class="fit-main" data-fit-pic="${esc(g.key)}"><div class="fit-name">${this.nameHtml(g)}${stock}</div></div>
      ${qty}
      ${note ? `<div class="fit-notewrap">${note}</div>` : ""}
      ${body}
    </div>`;
  },
  html(o) {
    var L = this.L.bind(this);
    var all = this.lines(o), s = this.summary(o);
    var skipped = all.filter(g => g.skip);
    var shown = all.filter(g => {
      if (g.skip) return this.showSkipped;
      if (this.filter === "todo") return g.state === "todo" || g.state === "part" || g.state === "miss";
      if (this.filter === "miss") return g.state === "miss";
      if (this.filter === "done") return g.state === "done";
      return true;
    });
    var pct = s.total ? Math.round(s.done / s.total * 100) : 0;
    var fl = this.flash && Date.now() - this.flash.at < 8000 ? this.flash : null;
    var chip = (id, label, n) => `<button type="button" class="${this.filter === id ? "on" : ""}" data-fit-filter="${id}">${label}${n !== undefined ? ` <span>${n}</span>` : ""}</button>`;
    var hasCam = "BarcodeDetector" in window;
    return `<div class="fit-scrim"><div class="fit-sheet" role="dialog" aria-label="${L("Furnitūra", "Fittings")}">
      <header class="fit-head">
        <button type="button" class="icon-btn" data-fit-close title="${L("Uždaryti", "Close")}">${icon("chev-left", 18)}</button>
        <div class="fit-title"><b>${icon("box", 16)} ${L("Furnitūra", "Fittings")} · ${esc(o.num)}</b><span>${esc(o.product || "")}${o.client && o.client !== o.product ? " · " + esc(o.client) : ""}</span></div>
        ${hasCam ? `<button type="button" class="icon-btn${this.camera ? " on" : ""}" data-fit-cam title="${L("Skenuoti kamera", "Scan with the camera")}">${icon("camera", 17)}</button>` : ""}
        <button type="button" class="btn subtle" data-fit-print>${icon("list", 14)} <span>${L("Spausdinti", "Print")}</span></button>
      </header>
      <div class="fit-prog">
        <div class="progress ${pct === 100 ? "done" : ""}"><i style="width:${pct}%"></i></div>
        <div class="fit-prog-t"><b>${L("Paimta", "Taken")} ${s.done} ${L("iš", "of")} ${s.total}</b>${s.miss ? ` · <span class="red">${L("trūksta", "missing")} ${s.miss}</span>` : ""}${s.total && s.done === s.total ? ` · ${L("viskas surinkta", "all picked")} ✓` : ""}</div>
      </div>
      ${this.camera ? `<div class="fit-cam"><video id="fit-video" playsinline muted></video></div>` : ""}
      <div class="fit-scan ${fl ? (fl.ok ? (fl.warn ? "warn" : "ok") : "err") : ""}">
        <input id="fit-cap" class="fit-cap" autocomplete="off" inputmode="none" aria-label="scan">
        ${fl ? `${icon(fl.ok ? (fl.warn ? "info" : "check-circle") : "ban", 18)} <span class="grow">${fl.ok && !fl.warn ? L("Paimta: ", "Taken: ") : ""}${esc(fl.text)}</span>${fl.undo && fl.key ? `<button type="button" class="link" data-fit-undo="${esc(fl.key)}">${L("Atšaukti", "Undo")}</button>` : ""}`
        : `${icon("scan", 16)} <span class="grow">${L("Skenuokite eilutės QR kodą sąraše — ji pažymima paimta. Arba spauskite „Paimta“.", "Scan a line's QR on the printed list to mark it taken — or tap “Taken”.")}</span>`}
      </div>
      <div class="fit-filters">${chip("todo", L("Liko", "To pick"), all.filter(g => !g.skip && g.state !== "done").length)}${chip("miss", L("Trūksta", "Missing"), s.miss)}${chip("done", L("Paimta", "Taken"), s.done)}${chip("all", L("Visi", "All"), s.total)}</div>
      <div class="fit-list">
        ${all.length ? (this.noteHtml(null, o.fitNote, o.fitNoteBy, o.fitNoteAt) || `<button type="button" class="link fit-addnote" data-fit-note="__list">${icon("sticky", 13)} ${L("Pastaba visam sąrašui", "Note for the whole list")}</button>`) : ""}
        ${!all.length ? `<div class="fit-empty">${icon("box", 28)}<b>${L("Šiame projekte furnitūros sąrašo nėra", "This project has no fittings list")}</b><span>${L("Furnitūra atkeliauja su detalių sąrašu: SWOOD ataskaitos HARDWARE_LIST lapas arba Spintelių kūrėjo „Į ShopFlow gamybą“.", "Fittings come with the report list: SWOOD's HARDWARE_LIST sheet, or the cabinet builder's “To ShopFlow production”.")}</span></div>` : ""}
        ${all.length && !shown.length ? `<div class="fit-empty">${icon("check-circle", 28)}<b>${this.filter === "miss" ? L("Nieko netrūksta", "Nothing missing") : this.filter === "done" ? L("Dar nieko nepaimta", "Nothing taken yet") : L("Viskas paimta arba pažymėta", "Everything taken or reported")}</b></div>` : ""}
        ${shown.map(g => this.rowHtml(o, g)).join("")}
        ${skipped.length ? `<button type="button" class="link fit-skipped" data-fit-showskip>${this.showSkipped ? L("Slėpti nerenkamas", "Hide not picked") : L(`Nerenkama: ${skipped.length} (pvz. surinkimo mazgai) — rodyti`, `Not picked: ${skipped.length} (e.g. assemblies) — show`)}</button>` : ""}
      </div>
    </div></div>`;
  },
  bind(root, o) {
    var on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.onclick = e => { e.preventDefault(); fn(b, e); });
    var rerender = () => { this._html = null; this.paint(); if (typeof App !== "undefined") App.render(); };
    on("[data-fit-close]", () => this.close());
    on("[data-fit-print]", () => this.print(o.id));
    on("[data-fit-cam]", () => { this.camera ? this.stopCamera() : this.startCamera(); });
    on("[data-fit-filter]", b => { this.filter = b.dataset.fitFilter; this.form = null; rerender(); });
    on("[data-fit-pic]", b => { var g = this.lines(o).find(x => x.key === b.dataset.fitPic); if (g) this.picView(o, g); });
    on("[data-fit-showskip]", () => { this.showSkipped = !this.showSkipped; rerender(); });
    on("[data-fit-note]", b => { this.noteEdit = b.dataset.fitNote; this.form = null; rerender(); setTimeout(() => { var t = document.getElementById("fit-note-t"); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 40); });
    on("[data-fit-note-cancel]", () => { this.noteEdit = null; rerender(); });
    var saveNote = (id, text) => { this.setNote(o.id, id === "__list" ? null : id, text); this.noteEdit = null; rerender(); };
    on("[data-fit-note-save]", b => saveNote(b.dataset.fitNoteSave, (document.getElementById("fit-note-t") || {}).value));
    on("[data-fit-note-del]", b => saveNote(b.dataset.fitNoteDel, ""));
    var nt = document.getElementById("fit-note-t");
    if (nt) nt.onkeydown = e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !e.shiftKey && this.noteEdit !== "__list")) { e.preventDefault(); saveNote(this.noteEdit, nt.value); } else if (e.key === "Escape") { this.noteEdit = null; rerender(); } };
    on("[data-fit-take]", b => {
      if (!App.tapGuard || App.tapGuard()) {
        var r = this.take(o.id, b.dataset.fitTake, null);
        if (r) this.flash = { key: r.g.key, ok: true, text: `${r.g.name} — ${r.g.qty} ${r.g.unit}`, at: Date.now(), undo: true };
        this.form = null; this.beep("ok"); rerender();
      }
    });
    on("[data-fit-undo]", b => { this.undo(o.id, b.dataset.fitUndo); this.flash = null; rerender(); });
    on("[data-fit-miss]", b => { this.form = b.dataset.fitMiss; rerender(); setTimeout(() => { var i = document.getElementById("fit-f-miss"); if (i) { i.focus(); i.select(); } }, 40); });
    on("[data-fit-cancel]", () => { this.form = null; rerender(); });
    on("[data-fit-reason]", b => { var n = document.getElementById("fit-f-note"); if (n) n.value = b.dataset.fitReason; root.querySelectorAll(".fit-reason").forEach(x => x.classList.toggle("on", x === b)); });
    var gotI = document.getElementById("fit-f-got"), missI = document.getElementById("fit-f-miss");
    if (gotI && missI) {
      var g0 = this.lines(o).find(x => x.key === this.form);
      gotI.oninput = () => { var v = parseFloat(String(gotI.value).replace(",", ".")) || 0; missI.value = Math.max(0, Math.round((g0.qty - v) * 1000) / 1000); };
    }
    on("[data-fit-miss-send]", b => {
      var g = this.lines(o).find(x => x.key === b.dataset.fitMissSend); if (!g) return;
      var num = el => Math.max(0, parseFloat(String(el && el.value || "0").replace(",", ".")) || 0);
      var got = num(document.getElementById("fit-f-got")), miss = num(document.getElementById("fit-f-miss"));
      var note = (document.getElementById("fit-f-note") || {}).value || "";
      if (got + miss > g.qty) miss = Math.max(0, g.qty - got);
      if (!miss) { this.setGot(o, g, got, 0); M.log(this.me(), `paėmė furnitūrą **${esc0(g.name)}** ${got} ${g.unit} · ${o.num}`, { orderId: o.id }); Store.save(); }
      else this.missing(o.id, g.key, got, miss, note.trim());
      this.form = null;
      if (miss) Toast.show(this.L("Vadovas informuotas — matys, ko trūksta", "The managers are notified"), { emoji: "⚠️" });
      rerender();
    });
    on("[data-fit-ord]", b => { this.ordered(o.id, b.dataset.fitOrd, true); rerender(); });
    on("[data-fit-unord]", b => { this.ordered(o.id, b.dataset.fitUnord, false); rerender(); });
    on("[data-fit-arrived]", b => { this.arrived(o.id, b.dataset.fitArrived); rerender(); });
    on("[data-fit-skip]", b => { this.setSkip(o.id, b.dataset.fitSkip, true); rerender(); });
    on("[data-fit-unskip]", b => { this.setSkip(o.id, b.dataset.fitUnskip, false); rerender(); });
    /* the scanner types into this field; the on-screen keyboard stays away */
    var cap = document.getElementById("fit-cap");
    if (cap) {
      var focus = () => { if (this.open_ && !this.form && !this.noteEdit && document.activeElement !== cap && !document.querySelector(".modal-scrim,.confirm-scrim")) cap.focus({ preventScroll: true }); };
      cap.onkeydown = e => {
        if (e.key === "Enter") { e.preventDefault(); var v = cap.value.trim(); cap.value = ""; if (v && !this.handleScan(v)) { this.flash = { ok: false, text: this.L(`Ne furnitūros kodas: ${v}`, `Not a fittings code: ${v}`), at: Date.now() }; this.beep("err"); this._html = null; this.paint(); } }
      };
      if (!this.form && !this.noteEdit && !(matchMedia && matchMedia("(pointer: coarse)").matches && document.activeElement && document.activeElement.tagName === "INPUT")) setTimeout(focus, 30);
      root.querySelector(".fit-sheet").addEventListener("click", e => { if (!e.target.closest("input,button,textarea")) focus(); });
    }
    if (this.camera) this.attachVideo();
  },

  /* ---------- camera (phones and tablets with a built-in QR reader) ---------- */
  startCamera() {
    if (!("BarcodeDetector" in window)) { Toast.show(this.L("Ši naršyklė QR kodų neskaito — naudokite skenerį arba telefono kamerą", "This browser can't read QR codes — use a scanner"), { emoji: "🚫" }); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(stream => {
      this._stream = stream; this.camera = true; this._html = null; this.paint();
    }).catch(() => Toast.show(this.L("Kamera neprieinama", "No camera access"), { emoji: "🚫" }));
  },
  attachVideo() {
    var v = document.getElementById("fit-video"); if (!v || !this._stream) return;
    if (v.srcObject !== this._stream) { v.srcObject = this._stream; v.play().catch(() => {}); }
    if (this._raf) return;
    try { this._det = this._det || new window.BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { return; }
    var seen = { v: "", t: 0 };
    var loop = () => {
      if (!this.camera) { this._raf = null; return; }
      var vid = document.getElementById("fit-video");
      if (vid && vid.readyState >= 2) {
        this._det.detect(vid).then(codes => {
          var c = codes && codes[0] && codes[0].rawValue; var now = Date.now();
          if (c) { if (c === seen.v && now - seen.t < 2500) seen.t = now; else { seen = { v: c, t: now }; if (!this.handleScan(c, this.L("kamera", "camera"))) { this.flash = { ok: false, text: c, at: now }; this._html = null; this.paint(); } } }
        }).catch(() => {});
      }
      this._raf = setTimeout(loop, 250);
    };
    this._raf = setTimeout(loop, 250);
  },
  stopCamera() {
    if (this._stream) this._stream.getTracks().forEach(t => t.stop());
    this._stream = null; this.camera = false;
    if (this._raf) clearTimeout(this._raf); this._raf = null;
    if (this.open_) { this._html = null; this.paint(); }
  },

  /* ---------- the list on paper ---------- */
  qrLib() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (this._qrP) return this._qrP;
    return this._qrP = new Promise((res, rej) => {
      var s = document.createElement("script");
      s.src = "vendor/qrcode.js";
      s.onload = () => window.qrcode ? res(window.qrcode) : rej(new Error("qrcode"));
      s.onerror = () => { this._qrP = null; rej(new Error("qrcode")); };
      document.head.appendChild(s);
    });
  },
  qrSvg(q, text) {
    var c = q(0, "M"); c.addData(text); c.make();
    return c.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
  },
  print(orderId) {
    var o = D.order(orderId); if (!o) return;
    var w = window.open("", "_blank");
    if (!w) { Toast.show(this.L("Naršyklė neleido atidaryti spausdinimo lango", "The browser blocked the print window"), { emoji: "🚫" }); return; }
    w.document.write("<p style='font:14px system-ui;padding:20px'>…</p>");
    var lines0 = this.lines(o).filter(g => !g.skip);
    var waitPics = Promise.all(lines0.map(g => new Promise(res => {
      if (!this.picOf(g.key)) return res();
      var t0 = Date.now(), tick = () => { var u = this.picUrl(g.key), c = this._pics[this.picOf(g.key).id]; if (u || c === "none" || Date.now() - t0 > 4000) return res(); setTimeout(tick, 100); };
      tick();
    })));
    Promise.all([this.qrLib(), waitPics]).then(([q]) => {
      var L = this.L.bind(this);
      var ls = lines0;
      ls.sort((a, b) => { var la = a.mat && a.mat.location || "~", lb = b.mat && b.mat.location || "~"; return la.localeCompare(lb, undefined, { numeric: true }) || a.name.localeCompare(b.name); });
      var due = o.due ? new Date(o.due).toLocaleDateString("lt-LT") : "";
      var rows = ls.map((g, i) => `<tr class="${g.state === "done" ? "done" : ""}">
        <td class="qr">${this.qrSvg(q, g.code)}<div class="code">${esc(g.code)}</div></td>
        <td class="ph">${this.picFor(g) ? `<img src="${esc(new URL(this.picFor(g), location.href).href)}" alt="">` : ""}</td>
        <td class="nm">${this.nameHtml(g)}${g.cabs.length ? `<div class="sm">${L("Spintelės", "Cabinets")}: ${esc(g.cabs.join(", "))}</div>` : ""}${g.st.memo ? `<div class="memo">✎ ${esc(g.st.memo)}</div>` : ""}</td>
        <td class="loc">${g.mat && g.mat.location ? esc(g.mat.location) : ""}</td>
        <td class="q"><b>${esc(String(g.qty))}</b> ${esc(g.unit)}</td>
        <td class="chk">${g.state === "done" ? "✓" : "☐"}</td>
        <td class="miss"></td>
      </tr>`).join("");
      var html = `<!DOCTYPE html><html lang="lt"><head><meta charset="utf-8"><title>${esc(o.num)} — ${L("Furnitūros sąrašas", "Fittings list")}</title>
      <style>
        @page { size: A4; margin: 12mm 10mm; }
        body { font: 11px/1.3 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #111; margin: 0; }
        .hd { display: flex; gap: 14px; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 8px; }
        .hd .pq svg { width: 30mm; height: 30mm; display: block; }
        .hd h1 { font-size: 20px; margin: 0 0 2px; } .hd .meta { font-size: 12px; color: #333; }
        .hd .how { margin-top: 6px; font-size: 11px; color: #333; max-width: 120mm; }
        .hd .grow { flex: 1; } .hd .sig { font-size: 11px; text-align: right; line-height: 2.1; }
        table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 10px; text-transform: uppercase; color: #555; border-bottom: 1px solid #999; padding: 3px 4px; }
        td { border-bottom: 1px solid #ccc; padding: 4px; vertical-align: middle; } tr { page-break-inside: avoid; }
        td.qr { width: 20mm; text-align: center; } td.qr svg { width: 17mm; height: 17mm; display: block; margin: 0 auto; } td.qr .code { font-size: 7px; color: #666; margin-top: 1px; letter-spacing: .2px; }
        td.ph { width: 18mm; text-align: center; } td.ph img { width: 17mm; height: 17mm; object-fit: cover; border-radius: 2mm; display: block; margin: 0 auto; } td.ph .gl svg { width: 11mm; height: 11mm; color: #666; }
        td.nm b { font-size: 13px; } .fit-desc { font-size: 11.5px; color: #444; } .sm { font-size: 9.5px; color: #555; margin-top: 1px; } .raw { color: #888; word-break: break-all; }
        td.loc { width: 16mm; font-weight: 700; font-size: 13px; } td.q { width: 20mm; font-size: 12px; white-space: nowrap; } td.q b { font-size: 16px; }
        td.chk { width: 10mm; font-size: 20px; text-align: center; } td.miss { width: 26mm; border-left: 1px dashed #bbb; }
        tr.done td { color: #888; } .memo { font-size: 10.5px; margin-top: 2px; font-style: italic; } .lnote { border: 1px solid #999; padding: 6px 8px; margin: 0 0 8px; font-size: 12px; } .foot { margin-top: 8px; font-size: 10px; color: #555; }
        @media screen { body { padding: 16px; max-width: 210mm; margin: 0 auto; } .bar { margin-bottom: 12px; } }
        @media print { .bar { display: none; } }
      </style></head><body>
      <div class="bar"><button onclick="print()" style="font:14px system-ui;padding:8px 16px">🖨 ${L("Spausdinti", "Print")}</button></div>
      <div class="hd">
        <div class="pq">${this.qrSvg(q, this.url(o))}</div>
        <div class="grow">
          <h1>${L("Furnitūra", "Fittings")} · ${esc(o.num)}</h1>
          <div class="meta"><b>${esc(o.product || "")}</b>${o.client && o.client !== o.product ? " · " + esc(o.client) : ""}${due ? " · " + L("terminas", "due") + " " + esc(due) : ""} · ${ls.length} ${L("eil.", "lines")}</div>
          <div class="how">${L("Telefonu nuskenuokite didįjį kodą — atsidarys šis sąrašas ShopFlow. Paėmę skenuokite eilutės kodą (arba spauskite „Paimta“). Jei ko nėra — ShopFlow spauskite „Trūksta“: vadovas pamatys iš karto.", "Scan the big code with a phone to open this list in ShopFlow. Scan a line's code once taken (or tap “Taken”). If something isn't there, tap “Missing” in ShopFlow and the managers see it at once.")}</div>
        </div>
        <div class="sig">${L("Surinko", "Picked by")}: ____________<br>${L("Data", "Date")}: ____________</div>
      </div>
      ${o.fitNote ? `<div class="lnote">✎ ${esc(o.fitNote)}</div>` : ""}
      <table><thead><tr><th>${L("Kodas", "Code")}</th><th></th><th>${L("Furnitūra", "Fitting")}</th><th>${L("Vieta", "Shelf")}</th><th>${L("Kiekis", "Qty")}</th><th>✓</th><th>${L("Trūksta", "Missing")}</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="foot">${esc(Store.state.shopName || "")} · ShopFlow · ${new Date().toLocaleString("lt-LT")}</div>
      </body></html>`;
      w.document.open(); w.document.write(html); w.document.close();
      setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 400);
    }).catch(() => { try { w.close(); } catch (e) {} Toast.show(this.L("Nepavyko įkelti QR kodų", "Could not load the QR codes"), { emoji: "🚫" }); });
  },

  /* ---------- pictures ----------
     A fitting's photo is taken once and every project with that fitting shows it:
     Store.state.fitPics[key] = { id, by, at }. The picture itself (a ~480 px JPEG)
     lives where attachments do — this device's IndexedDB and the shop's storage
     bucket — so the shared record stays a few bytes. Until a photo exists, a drawn
     icon of the fitting's kind (hinge, plate, screw, dowel, leg, drawer…). */
  _pics: {},   // key → object URL | "loading" | "none"
  picOf(key) { var P = Store.state.fitPics; return P && P[key] && P[key].id ? P[key] : null; },
  picUrl(key) {
    var rec = this.picOf(key); if (!rec) return null;
    var c = this._pics[rec.id];
    if (c && c !== "loading" && c !== "none") return c;
    if (!c) this._loadPic(rec.id);
    return null;
  },
  _loadPic(id) {
    this._pics[id] = "loading";
    var done = u => { this._pics[id] = u || "none"; if (u) { this._html = null; this.paint(); } };
    Files.getBlob(id).catch(() => null).then(blob => {
      if (blob) return done(URL.createObjectURL(blob));
      var st = Files.storage(); if (!st) return done(null);
      return st.download(Files.path(id)).then(r => {
        if (!r || r.error || !r.data) return done(null);
        Files.putBlob(id, r.data).catch(() => {});
        done(URL.createObjectURL(r.data));
      });
    }).catch(() => done(null));
  },
  _shrink(file, max) {
    return createImageBitmap(file).then(bmp => {
      var k = Math.min(1, max / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
      var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
      return new Promise(res => cv.toBlob(b => res(b), "image/jpeg", 0.82));
    });
  },
  setPic(key, file) {
    return this._shrink(file, 480).then(blob => {
      if (!blob) throw new Error("image");
      var id = uid("fp");
      return Files.putBlob(id, blob).then(() => {
        Store.state.fitPics = Store.state.fitPics || {};
        Store.state.fitPics[key] = { id, by: this.me(), at: Date.now() };
        this._pics[id] = URL.createObjectURL(blob);
        M.log(this.me(), `pridėjo furnitūros nuotrauką **${esc0(key)}**`, {});
        Store.save();
        var st = Files.storage();
        if (st) st.upload(Files.path(id), blob, { upsert: true, contentType: "image/jpeg" }).then(r => { if (r && r.error) console.warn("[fittings] photo upload", r.error); }).catch(e => console.warn("[fittings] photo upload", e));
      });
    });
  },
  delPic(key) {
    var P = Store.state.fitPics; if (!P || !P[key]) return;
    delete P[key];
    M.log(this.me(), `ištrynė furnitūros nuotrauką **${esc0(key)}**`, {});
    Store.save();
  },
  /* What a fitting is, and its picture: rendered from the fitting's own 3-D model
     (the SolidWorks/SWOOD STEP exports and the builder's Blum models), shipped
     in fittings-img/. Matched on the fitting's name and SWOOD's own name for it.
     [pattern, picture, what it is (shown in brackets)] — the first match wins. */
  CAT: [
    [/173H71|HINGE_PLATES|PLOKSTEL/i, "clip-plate", "Blum lanksto plokštelė"],
    [/CLIP ?TOP|BLUM LANKSTAI|LANKSTAS BLUM|BLUM_HINGE/i, "clip-hinge", "Blum lankstas"],
    [/DU ?232|EKSCENTRIK\S* VARZT/i, "du232t", "Hettich ekscentriko varžtas"],
    [/^15_1\d\b|RASTEX|MINIFIX|EKSCENTRIKAI/i, "rastex15", "Hettich Rastex 15 ekscentrikas"],
    [/DIGIU|DOWEL|KAISCI/i, "dowel8x30", "medinis kaištis"],
    [/KONFIRMAT/i, "konfirmat", "euro varžtas"],
    [/MEDSRAIG|WOODSCREW|BLUM SCREWS/i, "medsraigtis", "medsraigtis"],
    [/KOJEL|REG\.? ?KOJ|PEDUT/i, "leg100", "reguliuojama kojelė"],
    [/TANDEMBOX/i, "tandembox-side", "Blum TANDEMBOX stalčius"],
    [/TANDEM/i, "tandembox-runner", "Blum TANDEM bėgeliai"],
    [/MERIVOBOX/i, "merivobox-side", "Blum MERIVOBOX stalčius"],
    [/LEGRABOX/i, "legrabox-side", "Blum LEGRABOX stalčius"],
    [/MOVENTO/i, "movento-runner", "Blum MOVENTO bėgeliai"],
    [/AVENTOS HK|_HK\b/i, "aventos-hk", "Blum AVENTOS HK pakėlimo mechanizmas"],
    [/AVENTOS HL/i, "aventos-hl", "Blum AVENTOS HL pakėlimo mechanizmas"],
    [/AVENTOS HF/i, "aventos-hf", "Blum AVENTOS HF pakėlimo mechanizmas"]
  ],
  info(g) {
    if (g._info) return g._info;
    var hay = [g.name].concat(g.raws || []).join(" | "), flat = this.key(hay);   // no diacritics, upper case
    var hit = this.CAT.find(c => c[0].test(flat));
    var img = hit ? hit[1] : null, desc = hit ? hit[2] : "";
    /* SWOOD's Blum names carry the details: "… | Hinge | 110 | …", "…_KRYZMINE_+0mm" */
    if (img === "clip-hinge") {
      /* "… | Hinge | 110 | S | CTB | S | O | …": angle, CTB/S = spring (soft close), CT_/U = no spring (for TIP-ON), O/D/I = door position */
      var hf = hay.match(/Hinge \| (\d{2,3}) \| \w* \| (\w+) \| (\w) \| (\w) \|/i);
      if (hf) {
        var free = /_$/.test(hf[2]) || hf[3].toUpperCase() === "U";
        desc = "Blum lankstas " + (free ? "TIP-ON, be spyruoklės" : "su pritraukimu") + ", " + hf[1] + "°";
        var pos = { O: "išorinis", D: "pusinis", I: "įleidžiamas" }[hf[4].toUpperCase()];
        if (pos) desc += ", " + pos;
      } else { var ang = hay.match(/Hinge \| (\d{2,3}) \|/i); if (ang) desc += " " + ang[1] + "°"; }
    }
    if (img === "dowel8x30") { var dz = hay.match(/(\d+) ?[xX×] ?(\d+)/); if (dz && !/\d ?[xX×] ?\d/.test(g.name)) desc += " " + dz[1] + "×" + dz[2]; }
    if (img === "clip-plate") { if (/KRYZMIN/i.test(hay)) desc += ", kryžminė"; var mm = hay.match(/([+-]\d+(?:[.,]\d+)?) ?mm/i); if (mm) desc += " " + mm[1].replace(/^\+0$/, "0") + " mm"; }
    /* the name people read: without SWOOD's noise; the brackets say what it is */
    var name = g.name;
    var code = hay.match(/(?:^|[^A-Z0-9])(173H71\d0)(?![0-9])/i);
    if (img === "clip-plate" && code) name = code[1].toUpperCase();
    if (img === "clip-hinge") name = name.replace(/\s*Nickel Plated/i, "").replace(/\s*\(Blum\)/i, "");
    if (g.cabs && g.cabs.length) desc = "";   // the builder's own names already say what it is
    var norm = t => this.key(t).replace(/[^A-Z0-9]/g, "");
    if (desc && norm(name).indexOf(norm(desc)) >= 0) desc = "";
    return g._info = { img, desc, name };
  },
  imgUrl(g) { var i = this.info(g); return i.img ? "fittings-img/" + i.img + ".jpg" : null; },
  /* a photo someone took wins over the drawing */
  picFor(g) { return this.picUrl(g.key) || this.imgUrl(g); },
  nameHtml(g) {
    var i = this.info(g);
    return `<b>${esc(i.name)}</b>${i.desc ? ` <span class="fit-desc">(${esc(i.desc)})</span>` : ""}`;
  },
  thumbHtml(g) {
    var u = this.picFor(g);
    return `<button type="button" class="fit-thumb${u ? "" : " none"}" data-fit-pic="${esc(g.key)}" aria-label="${esc(this.info(g).name)}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : icon("camera", 18)}</button>`;
  },
  /* a fitting's card: its picture big, what it is, SWOOD's names, the note, and
     the rarer actions that used to crowd every line */
  picView(o, g) {
    var L = this.L.bind(this), rec = this.picOf(g.key), u = this.picFor(g), inf = this.info(g);
    var mgr = App.isManager && App.isManager();
    var m = rec && rec.by && D.member(rec.by);
    var root = document.getElementById("fit-pic-root");
    if (!root) { root = document.createElement("div"); root.id = "fit-pic-root"; document.body.appendChild(root); }
    var stock = g.mat ? `${g.mat.location ? L("Vieta ", "Shelf ") + esc(g.mat.location) + " · " : ""}${L("sandėlyje", "in stock")} ${esc(String(Math.round((+g.mat.qty || 0) * 100) / 100))} ${esc(g.mat.unit || "")}` : "";
    root.innerHTML = `<div class="fit-pv-scrim"><div class="fit-pv">
      <header><div class="grow">${this.nameHtml(g)}</div><button type="button" class="icon-btn" data-pv-x>${icon("x", 16)}</button></header>
      <div class="fit-pv-img">${u ? `<img src="${esc(u)}" alt="">` : `<div class="fit-pv-none">${icon("camera", 40)}<span>${L("Paveikslėlio nėra — nufotografuokite, ir jį matys visi projektai su šia furnitūra.", "No picture yet — take a photo; every project with this fitting will show it.")}</span></div>`}</div>
      <div class="fit-pv-info">
        <div><b>${g.qty} ${esc(g.unit)}</b>${g.cabs.length ? " · " + L("spintelės ", "cabinets ") + esc(g.cabs.join(", ")) : ""}${stock ? " · " + stock : ""}</div>
        ${g.raws.length ? `<div class="muted sm">${L("Projekte: ", "In the project: ")}${esc(g.raws.join(" · "))}</div>` : ""}
        ${rec ? `<div class="muted sm">${L("Nuotrauka", "Photo")}: ${m ? esc(m.name) + " · " : ""}${new Date(rec.at).toLocaleDateString("lt-LT")}</div>` : ""}
        <label class="fit-pv-note"><span>${L("Pastaba šiai eilutei", "Note for this line")}</span><textarea rows="2" maxlength="500" data-pv-note placeholder="${L("pvz. „paimta iš WO-1047 likučių“", "e.g. taken from another job's leftovers")}">${esc(g.st.memo || "")}</textarea></label>
      </div>
      <footer>
        ${mgr && !g.skip && g.state === "todo" ? `<button type="button" class="btn" data-pv-skip>${icon("ban", 14)} ${L("Nerinkti", "Don't pick")}</button>` : ""}
        ${rec ? `<button type="button" class="link red" data-pv-del>${L("Ištrinti nuotrauką", "Delete photo")}</button>` : ""}
        <span class="grow"></span>
        <label class="btn">${icon("camera", 15)} ${rec ? L("Kita nuotrauka", "New photo") : L("Fotografuoti", "Take a photo")}<input type="file" accept="image/*" capture="environment" hidden data-pv-file></label>
        <button type="button" class="btn primary" data-pv-ok>${L("Gerai", "Done")}</button>
      </footer>
    </div></div>`;
    var nt = root.querySelector("[data-pv-note]");
    var close = () => { if (nt && nt.value.trim() !== (g.st.memo || "")) this.setNote(o.id, g.key, nt.value); root.innerHTML = ""; this._html = null; this.paint(); };
    root.querySelector("[data-pv-x]").onclick = close;
    root.querySelector("[data-pv-ok]").onclick = close;
    root.querySelector(".fit-pv-scrim").onclick = e => { if (e.target.classList.contains("fit-pv-scrim")) close(); };
    var sk = root.querySelector("[data-pv-skip]");
    if (sk) sk.onclick = () => { this.setSkip(o.id, g.key, true); close(); };
    var del = root.querySelector("[data-pv-del]");
    if (del) del.onclick = () => Confirm.ask({ title: L("Ištrinti nuotrauką?", "Delete the photo?"), name: inf.name, note: L("Ji dings visuose projektuose su šia furnitūra.", "It goes from every project with this fitting."), ok: L("Ištrinti", "Delete"), cancel: L("Atšaukti", "Cancel") }).then(y => { if (!y) return; this.delPic(g.key); close(); });
    var fi = root.querySelector("[data-pv-file]");
    fi.onchange = () => {
      var f = fi.files && fi.files[0]; if (!f) return;
      Toast.show(L("Įkeliama…", "Uploading…"), { emoji: "⏳", ms: 1500 });
      this.setPic(g.key, f).then(() => { close(); Toast.show(L("Nuotrauka pridėta — matys visi projektai su šia furnitūra", "Photo added — every project with this fitting shows it"), { emoji: "✅" }); })
        .catch(() => Toast.show(L("Nepavyko nuskaityti nuotraukos", "Could not read that picture"), { emoji: "🚫" }));
    };
  },

  /* ---------- in the project panel ---------- */
  drawerBlock(o) {
    if (!o || o.type === "eng") return "";
    var s = this.summary(o);
    if (!s.total) return "";
    var L = this.L.bind(this), done = s.done === s.total;
    return `<button type="button" class="fit-card${s.miss ? " miss" : done ? " done" : ""}" data-fit-open="${esc(o.id)}">
      <span class="fit-card-ic">${icon(s.miss ? "alert" : done ? "check-circle" : "box", 18)}</span>
      <span class="grow"><b>${L("Furnitūra", "Fittings")}</b> <span class="fit-card-n">${L("paimta", "taken")} ${s.done}/${s.total}${s.miss ? ` · <span class="red">${L("trūksta", "missing")} ${s.miss}</span>` : ""}</span>
        <span class="fit-card-bar"><i style="width:${Math.round(s.done / s.total * 100)}%"></i></span></span>
      <span class="fit-card-go">${L("Atidaryti", "Open")} ${icon("chev-right", 14)}</span>
    </button>`;
  },
  /* managers: every missing fitting, on the dashboard and in Sandėlis → What the jobs need */
  missingPanel(compact) {
    var all = this.allMissing();
    if (!all.length) return "";
    var L = this.L.bind(this);
    var who = id => { var m = id && D.member(id); return m ? esc(m.name) : ""; };
    var open = all.filter(x => !x.g.st.ord).length;
    var rows = (compact ? all.slice(0, 5) : all).map(({ o, g }) => `<div class="fit-mrow">
        <button type="button" class="link fit-mnum" data-fit-open="${esc(o.id)}">${esc(o.num)}</button>
        <span class="grow"><b>${esc(g.name)}</b> — ${g.miss} ${esc(g.unit)}${g.st.note ? ` <span class="muted">(${esc(g.st.note)})</span>` : ""}<span class="muted"> · ${esc(o.product || "")}${g.st.mby ? " · " + who(g.st.mby) : ""}</span></span>
        ${g.st.ord ? `<span class="fit-ord">${icon("truck", 12)} ${L("Užsakyta", "Ordered")}</span><button type="button" class="btn sm" data-fit-m-arrived="${esc(o.id)}|${esc(g.key)}">${L("Atvyko", "Arrived")}</button>` : `<button type="button" class="btn sm" data-fit-m-ord="${esc(o.id)}|${esc(g.key)}">${icon("truck", 12)} ${L("Užsakyta", "Ordered")}</button>`}
      </div>`).join("");
    return `<div class="panel fit-mpanel">
      <div class="fit-mhead">${icon("alert", 16)} <b>${L("Trūksta furnitūros", "Missing fittings")}</b> <span class="muted">${all.length} ${L("eil.", "lines")}${open ? ` · ${L("neužsakyta", "not ordered")} ${open}` : ""}</span>${compact && all.length > 5 ? `<button type="button" class="link" data-goto="warehouse" data-wtab="demand" style="margin-left:auto">${L("Visos", "All")} (${all.length})</button>` : ""}</div>
      ${rows}
    </div>`;
  },

  /* ---------- wiring into ShopFlow ---------- */
  boot() {
    var self = this;
    /* styles */
    var st = document.createElement("style"); st.textContent = this.CSS; document.head.appendChild(st);
    /* the project panel */
    if (typeof OrderDetail !== "undefined" && OrderDetail.html) {
      var oh = OrderDetail.html;
      OrderDetail.html = function (o) {
        var h = oh.apply(this, arguments);
        var b = ""; try { b = self.drawerBlock(o); } catch (e) { console.warn("[fittings]", e); }
        return b ? h.replace('<div class="drawer-body">', '<div class="drawer-body">' + b) : h;
      };
    }
    /* the managers' dashboard and the warehouse's "What the jobs need" */
    if (typeof Mgr !== "undefined" && Mgr.dashboard) {
      var od = Mgr.dashboard;
      Mgr.dashboard = function () {
        var h = od.apply(this, arguments), p = "";
        try { p = App.isManager() ? self.missingPanel(true) : ""; } catch (e) {}
        return p ? h.replace(/^(\s*<div[^>]*>)/, "$1" + p) : h;
      };
    }
    if (typeof Warehouse !== "undefined" && Warehouse.demandView) {
      var dv = Warehouse.demandView;
      Warehouse.demandView = function () { var p = ""; try { p = self.missingPanel(false); } catch (e) {} return p + dv.apply(this, arguments); };
    }
    if (typeof Notif !== "undefined" && Notif.ICON) Notif.ICON.fit_missing = "box";
    /* one click handler for the cards and panels, whatever re-renders them */
    document.addEventListener("click", e => {
      var b = e.target.closest("[data-fit-open],[data-fit-m-ord],[data-fit-m-arrived]");
      if (!b || b.closest("#fit-root")) return;
      e.preventDefault(); e.stopPropagation();
      if (b.dataset.fitOpen) return self.open(b.dataset.fitOpen);
      var p = (b.dataset.fitMOrd || b.dataset.fitMArrived).split("|");
      if (b.dataset.fitMOrd) self.ordered(p[0], p[1], true); else self.arrived(p[0], p[1]);
      App._html = null; App.render();
    }, true);
    /* keep the open list current with everyone else's changes */
    var or = App.render;
    App.render = function () { var r = or.apply(this, arguments); try { if (self.open_) self.paint(); } catch (e) {} return r; };
    /* the scan station takes fittings codes too */
    if (typeof ScanStation !== "undefined") {
      var os = ScanStation.onScan;
      ScanStation.onScan = function (payload) { if (self.isCode(payload)) { self.handleScan(payload); return; } return os.apply(this, arguments); };
    }
    /* a scanner anywhere else in ShopFlow (no field focused): machine-speed keys + Enter */
    var buf = "", last = 0;
    document.addEventListener("keydown", e => {
      var t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if (typing || e.ctrlKey || e.metaKey || e.altKey || !App.me) { buf = ""; return; }
      var now = Date.now();
      if (now - last > 80) buf = "";
      last = now;
      if (e.key === "Enter") { var v = buf; buf = ""; if (v.length >= 8 && self.isCode(v)) { e.preventDefault(); self.handleScan(v); } return; }
      if (e.key && e.key.length === 1) buf += e.key;
    }, true);
    /* ?pick=WO-1055 — the printed list's project code, opened by a phone camera */
    var pick = new URLSearchParams(location.search).get("pick");
    if (pick) {
      var tries = 0, wait = () => {
        if (!(App.me && Store.state && Store.state.orders && (typeof Sync === "undefined" || !Sync.checking))) { if (tries++ < 2400) setTimeout(wait, 500); return; }
        var o = self.findOrder(pick);
        try { var u = new URL(location.href); u.searchParams.delete("pick"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); } catch (e) {}
        if (o) self.open(o.id); else Toast.show(self.L(`Projektas ${pick} nerastas`, `No project ${pick}`), { emoji: "🚫" });
      };
      setTimeout(wait, 300);
    }
    /* a re-import keeps what was picked: the state is keyed by the fitting's name.
       The import keeps every line already taken from stock, so a fitting this list
       took would be there twice — the old line goes when the new list has it too
       (a fitting the new list no longer has keeps its line: its stock has moved). */
    if (typeof M !== "undefined" && M.applySwoodTo) {
      var oa = M.applySwoodTo;
      M.applySwoodTo = function (orderId) {
        var o0 = D.order(orderId), old = o0 ? (o0.materials || []).filter(l => l.fitUsed) : [];
        var r = oa.apply(this, arguments);
        try {
          var t = r || D.order(orderId);
          if (t && old.length) {
            var keyOf = l => self.key(self.clean(l.name, !!l.cabs));
            var fresh = new Set((t.materials || []).filter(l => old.indexOf(l) < 0 && self.isFitting(l)).map(keyOf));
            t.materials = t.materials.filter(l => old.indexOf(l) < 0 || !fresh.has(keyOf(l)));
            self.lines(t).forEach(g => self._consumed(t, g, g.got));
            Store.save();
          }
        } catch (e) { console.warn("[fittings] re-import", e); }
        return r;
      };
    }
  },

  CSS: `
#fit-root .fit-scrim{position:fixed;inset:0;z-index:120;background:rgba(15,18,24,.45);display:flex;justify-content:center;align-items:stretch}
#fit-root .fit-sheet{background:var(--bg,#f6f7f9);width:100%;max-width:760px;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.25);min-height:0}
@media(min-width:800px){#fit-root .fit-scrim{padding:24px}#fit-root .fit-sheet{border-radius:16px;overflow:hidden}}
.fit-head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--surface,#fff);border-bottom:1px solid var(--line,#e3e5ea)}
.fit-title{flex:1;min-width:0;display:flex;flex-direction:column}.fit-title b{font-size:16px;display:flex;align-items:center;gap:6px}.fit-title span{font-size:12.5px;color:var(--muted,#667);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fit-head .icon-btn.on{background:var(--accent,#2563eb);color:#fff}
.fit-prog{padding:10px 14px 6px;background:var(--surface,#fff)}.fit-prog .progress{width:100%;height:8px}.fit-prog-t{font-size:13px;margin-top:6px}.fit-prog-t .red,.fit-card .red{color:var(--red,#d33)}
.fit-cam{background:#000;display:flex;justify-content:center}.fit-cam video{width:100%;max-height:34vh;object-fit:cover}
.fit-scan{position:relative;display:flex;align-items:center;gap:8px;margin:8px 12px 0;padding:10px 12px;border-radius:10px;background:var(--surface,#fff);border:1px dashed var(--line,#cfd3da);font-size:13px;color:var(--muted,#556)}
.fit-scan.ok{border:1px solid #22a06b;background:#e9f8f0;color:#0d5c3a}.fit-scan.warn{border:1px solid #d6a400;background:#fff8e1;color:#6b5200}.fit-scan.err{border:1px solid #d33;background:#fdecec;color:#8a1c1c}
.fit-scan .grow{flex:1}.fit-cap{position:absolute;opacity:0;width:1px;height:1px;left:0;top:0;border:0;padding:0}
.fit-filters{display:flex;gap:6px;padding:10px 12px 4px;overflow-x:auto}
.fit-filters button{border:1px solid var(--line,#d9dce2);background:var(--surface,#fff);border-radius:999px;padding:7px 14px;font:600 13px inherit;color:inherit;white-space:nowrap;cursor:pointer}
.fit-filters button span{opacity:.6;margin-left:2px}.fit-filters button.on{background:var(--ink,#1d2433);color:#fff;border-color:transparent}
.fit-list{flex:1;overflow-y:auto;padding:6px 12px 30px;-webkit-overflow-scrolling:touch}
.fit-row{display:grid;grid-template-columns:auto 1fr auto;gap:4px 12px;background:var(--surface,#fff);border:1px solid var(--line,#e3e5ea);border-left:4px solid #9aa3b2;border-radius:12px;padding:12px;margin:8px 0}
.fit-row.s-done{border-left-color:#22a06b;opacity:.72}.fit-row.s-miss{border-left-color:#d33;background:#fff7f7}.fit-row.s-part{border-left-color:#d6a400}.fit-row.s-skip{opacity:.55}
.fit-row.flash{box-shadow:0 0 0 3px rgba(34,160,107,.35)}
.fit-main{min-width:0}.fit-name{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.fit-name b{font-size:16px;line-height:1.25}
.fit-sub{font-size:11.5px;color:var(--muted,#778);margin-top:3px;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.fit-chip{font-size:11.5px;background:#eef2f7;color:#334;border-radius:6px;padding:2px 7px;display:inline-flex;align-items:center;gap:3px}.fit-chip.low{background:#fdecec;color:#8a1c1c}
.fit-qty{text-align:right;line-height:1}.fit-qty b{font-size:24px;display:block}.fit-qty span{font-size:12px;color:var(--muted,#778)}
.fit-acts{grid-column:1/-1;display:flex;align-items:center;gap:8px;margin-top:6px}.fit-acts .link{margin-left:auto}
.fit-acts.big .btn{min-height:46px;font-size:15px;font-weight:600;border-radius:10px}
.fit-take{flex:2;background:#22a06b!important;color:#fff!important;border-color:transparent!important}.fit-miss{flex:1;color:#b42318!important;border-color:#f1b5b5!important;background:#fff!important}
.fit-done{color:#167a50;display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:600}
.fit-missinfo{grid-column:1/-1;font-size:13px;color:#8a1c1c;display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px}
.fit-ord{font-size:11.5px;background:#e8f0fe;color:#1a4fb4;border-radius:6px;padding:2px 7px;display:inline-flex;align-items:center;gap:3px}.fit-ord.wait{background:#fff3cd;color:#6b5200}
.fit-mgr{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
.fit-form{grid-column:1/-1;display:flex;flex-direction:column;gap:8px;margin-top:8px;padding-top:8px;border-top:1px dashed var(--line,#ddd)}
.fit-form-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:13px}.fit-form-row label{display:flex;align-items:center;gap:6px;font-weight:600}
.fit-form input[type=number]{width:84px;font-size:18px;padding:8px;border-radius:8px;border:1px solid var(--line,#ccd)}
.fit-form input[type=text]{font-size:15px;padding:10px;border-radius:8px;border:1px solid var(--line,#ccd);width:100%;box-sizing:border-box}
.fit-reasons{display:flex;flex-wrap:wrap;gap:6px}.fit-reason{border:1px solid var(--line,#d9dce2);background:#fff;border-radius:999px;padding:7px 12px;font:13px inherit;cursor:pointer}.fit-reason.on{background:#fdecec;border-color:#d33;color:#8a1c1c}
.fit-form-acts{display:flex;gap:8px;justify-content:flex-end}.fit-form-acts .btn{min-height:44px}
.fit-empty{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:40px 16px;color:var(--muted,#667)}.fit-empty b{color:var(--ink,#223);font-size:15px}
.fit-skipped{display:block;margin:14px auto 0}
.fit-thumb{position:relative;width:64px;height:64px;border-radius:10px;border:1px solid var(--line,#e3e5ea);background:#fff;color:#9aa3b2;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;overflow:hidden;align-self:start}
.fit-thumb.none{background:#f3f5f8;border-style:dashed}.fit-main{cursor:pointer}.fit-desc{font-size:13px;color:var(--muted,#667);font-weight:500}.fit-thumb img{width:100%;height:100%;object-fit:cover;display:block}
#fit-pic-root .fit-pv-scrim{position:fixed;inset:0;z-index:140;background:rgba(10,12,16,.6);display:flex;align-items:center;justify-content:center;padding:12px}
.fit-pv{background:var(--surface,#fff);border-radius:14px;width:100%;max-width:560px;max-height:96vh;display:flex;flex-direction:column;overflow:hidden}
.fit-pv header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line,#e3e5ea)}.fit-pv header b{flex:1;font-size:15px}
.fit-pv-img{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#fff;border-bottom:1px solid var(--line,#e3e5ea)}.fit-pv-img img{max-width:100%;max-height:46vh;display:block}
.fit-pv-info{padding:10px 12px;display:flex;flex-direction:column;gap:5px;font-size:14px;overflow:auto}.fit-pv-info .sm{font-size:12px;word-break:break-word}
.fit-pv-note{display:flex;flex-direction:column;gap:4px;margin-top:4px;font-size:12.5px;font-weight:600}.fit-pv-note textarea{font:15px/1.35 inherit;padding:8px;border-radius:8px;border:1px solid var(--line,#ccd);resize:vertical}
.fit-pv-none{display:flex;flex-direction:column;align-items:center;gap:10px;padding:36px 20px;text-align:center;color:#5b6475;font-size:14px}.fit-pv-none svg{width:72px;height:72px}
.fit-pv-who{font-size:12px;color:var(--muted,#778);padding:6px 12px 0}
.fit-pv footer{display:flex;align-items:center;gap:8px;padding:10px 12px}.fit-pv footer .grow{flex:1}.fit-pv footer .btn{min-height:44px;display:inline-flex;align-items:center;gap:6px;cursor:pointer}.fit-pv .link.red{color:#b42318}
html[data-theme=dark] .fit-thumb{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.1)}
.fit-notewrap{grid-column:1/-1}
.fit-note{display:flex;align-items:flex-start;gap:6px;width:100%;text-align:left;background:#fff8db;border:1px solid #f0dc8c;color:#4d3c00;border-radius:8px;padding:7px 9px;font:13px/1.35 inherit;cursor:pointer;margin-top:4px;white-space:pre-wrap;word-break:break-word}
.fit-note .grow{flex:1}.fit-note-who{font-size:11px;opacity:.65;white-space:nowrap}
.fit-note.list{margin:6px 0 2px;font-size:14px}
.fit-note.edit{flex-direction:column;align-items:stretch;cursor:default}
.fit-note textarea{width:100%;box-sizing:border-box;font:15px/1.35 inherit;padding:8px;border-radius:6px;border:1px solid #e2cc72;background:#fff;resize:vertical}
.fit-note .fit-form-acts{align-items:center}.fit-note .grow{flex:1}.fit-note .link.red{color:#b42318}
.fit-addnote{display:inline-flex;align-items:center;gap:4px;margin:6px 0 0;font-size:13px}
.fit-noteb{flex:0 0 auto}
html[data-theme=dark] .fit-note{background:rgba(240,200,60,.12);color:inherit;border-color:rgba(240,200,60,.3)}
.fit-card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--line,#e3e5ea);background:var(--surface,#fff);border-radius:12px;padding:10px 12px;margin:0 0 10px;cursor:pointer;font:inherit;color:inherit}
.fit-card .grow{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px}.fit-card-n{font-size:12.5px;color:var(--muted,#667)}
.fit-card-bar{flex-basis:100%;height:5px;border-radius:3px;background:#e6e9ee;overflow:hidden}.fit-card-bar i{display:block;height:100%;background:#22a06b}
.fit-card.miss{border-color:#f1b5b5;background:#fff7f7}.fit-card.done .fit-card-ic{color:#22a06b}.fit-card.miss .fit-card-ic{color:#d33}
.fit-card-go{font-size:12.5px;font-weight:600;color:var(--accent,#2563eb);display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
.fit-mpanel{border:1px solid #f1b5b5!important;background:#fff9f9!important;padding:10px 12px!important;margin-bottom:12px;border-radius:12px}
.fit-mhead{display:flex;align-items:center;gap:6px;color:#8a1c1c;margin-bottom:6px}.fit-mhead .muted{color:var(--muted,#778);font-size:12.5px}
.fit-mrow{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #f3dede;font-size:13px}.fit-mrow .grow{flex:1;min-width:0}.fit-mnum{font-weight:700;white-space:nowrap}
html[data-theme=dark] .fit-row.s-miss,html[data-theme=dark] .fit-card.miss,html[data-theme=dark] .fit-mpanel{background:rgba(221,51,51,.08)!important}
html[data-theme=dark] .fit-chip{background:rgba(255,255,255,.08);color:inherit}html[data-theme=dark] .fit-miss,html[data-theme=dark] .fit-reason{background:transparent!important}
`
};

Fittings.boot();
