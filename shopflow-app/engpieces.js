/* ============================================================
   Engineering, simpler (EngPieces)

   One engineering project (Antanas ORL) holds its pieces as a list — the
   kitchen, the wardrobe, the hall unit… Each piece goes through its own
   draft, client corrections, drawings check and handoff, and is handed to
   production on its own, as its own WO in the project's Objektas row.

   The engineering board no longer has steps to drag. A card sits in the
   column its checks put it in:
     Projektuojama → Eskizas vadybai → Pas klientą → Brėžinių patikra
     → Ruošiama gamybai → Perduota
   and moves by itself when the engineer submits or vadyba answers.
   Plain functions and Promises only — the shop tablets are old.
   ============================================================ */
"use strict";

var EngPieces = {
  DONE_DAYS: 14,
  STAGES: [
    { id: "work", en: "Designing", lt: "Projektuojama", ic: "pencil" },
    { id: "draft", en: "Draft for vadyba", lt: "Eskizas vadybai", ic: "bulb" },
    { id: "client", en: "At the client", lt: "Pas klientą", ic: "handshake" },
    { id: "check", en: "Drawings check", lt: "Brėžinių patikra", ic: "badge" },
    { id: "prep", en: "Preparing for production", lt: "Ruošiama gamybai", ic: "cpu" },
    { id: "done", en: "Handed off", lt: "Perduota", ic: "factory" }
  ],
  _lt(en, lt) {
    return typeof I18N !== "undefined" && I18N.lang === "lt" ? lt : en;
  },
  stageName(id) {
    var st = this.STAGES.find(x => x.id === id);
    return st ? this._lt(st.en, st.lt) : "";
  },

  /* ---------- the model ---------- */
  pieces(o) {
    return o ? Store.state.orders.filter(x => x.parentId === o.id) : [];
  },
  hasPieces(o) {
    return !!o && Store.state.orders.some(x => x.parentId === o.id);
  },
  parentOf(o) {
    return o && o.parentId ? D.order(o.parentId) : null;
  },
  title(o) {
    var par = this.parentOf(o);
    return par ? par.product + " · " + o.product : o.product;
  },
  /* where a piece stands, read from its checks — nobody moves it by hand */
  stage(o) {
    if (!o) return "work";
    if (o.handedOffTo || o.handoff) return "done";
    /* older projects finished by ticking every step */
    if (o.ops.length && o.ops.every(op => op.status === "done") && !M.drawReviews(o).length && M.draftState(o) !== "pending") return "done";
    var revs = M.revisions(o);
    if (revs.some(r => !r.takenAt)) return "work";
    var revAt = revs.reduce((a, r) => Math.max(a, r.at || 0), 0);
    var dr = M.drawReviews(o);
    var d = dr[dr.length - 1];
    if (d) {
      if (d.status === "pending") return "check";
      if (d.status === "ok") return revAt > (d.reviewAt || 0) ? "work" : "prep";
      return "work";
    }
    var fr = M.draftReviews(o);
    var f = fr[fr.length - 1];
    if (f) {
      if (f.status === "pending") return "draft";
      if (f.status === "sent") return revAt > (f.reviewAt || 0) || o.clientApproved ? "work" : "client";
      return "work";
    }
    return "work";
  },
  engineers(o) {
    var ids = [];
    o.ops.forEach(op => D.opAssigneeIds(op).forEach(id => { if (ids.indexOf(id) < 0 && D.member(id)) ids.push(id); }));
    return ids.map(id => D.member(id));
  },
  /* add pieces: they take the project's client, engineer, OneDrive folder and
     Objektas, so typing a name is enough */
  addPieces(parentId, rows, byId) {
    var par = D.order(parentId);
    if (!par) return [];
    if (!par.portfolioId || !D.portfolio(par.portfolioId)) {
      var same = Store.state.portfolios.find(p => D.norm(p.name) === D.norm(par.product));
      par.portfolioId = (same || M.addPortfolio(par.product, null, byId, "folder")).id;
    }
    if (par.archived) { par.archived = false; par.archivedAt = null; }
    var stages = [];
    par.ops.forEach(op => { if (stages.indexOf(op.stationId) < 0 && D.station(op.stationId)) stages.push(op.stationId); });
    if (!stages.length) stages = D.stationsOf("eng").map(st => st.id);
    var n = this.pieces(par).reduce((a, x) => Math.max(a, +String(x.num).split("-").pop() || 0), 0);
    var made = [];
    rows.forEach(r => {
      var name = String(r.name || "").trim();
      if (!name) return;
      n++;
      var o = M.createOrder({
        type: "eng",
        num: par.num + "-" + n,
        product: name,
        client: par.client,
        priority: par.priority,
        due: r.due || par.due,
        portfolioId: par.portfolioId,
        oneDriveUrl: par.oneDriveUrl,
        stages: stages
      }, byId);
      o.parentId = par.id;
      o.ops.forEach(op => {
        var from = par.ops.find(x => x.stationId === op.stationId && (x.assigneeId || (x.assigneeIds || []).length));
        if (r.engineer) { op.assigneeId = r.engineer; op.assigneeIds = [r.engineer]; }
        else if (from) { op.assigneeId = from.assigneeId; op.assigneeIds = (from.assigneeIds || []).slice(); }
      });
      made.push(o);
    });
    if (made.length) M.log(byId, `added ${made.length === 1 ? "a piece" : made.length + " pieces"} to **${par.num}** (${made.map(o => o.product).join(", ")})`, { orderId: par.id });
    Store.save();
    return made;
  },
  setEngineer(o, memberId, byId) {
    var open = o.ops.filter(op => op.status !== "done");
    (open.length ? open : o.ops).forEach(op => { op.assigneeId = memberId || null; op.assigneeIds = memberId ? [memberId] : []; });
    var m = D.member(memberId);
    if (m && memberId !== byId) M.notify(memberId, { type: "task", orderId: o.id, text: M._ltText(`${(D.member(byId) || {}).name || "Someone"} gave you ${this.title(o)} (${o.num})`, `${(D.member(byId) || {}).name || "Kažkas"} jums priskyrė ${this.title(o)} (${o.num})`) }, byId);
    M.log(byId, m ? `made ${m.name} the engineer of ${o.num}` : `took the engineer off ${o.num}`, { orderId: o.id });
    Store.save();
  },

  /* ---------- the board ---------- */
  columns(filterWho, filterPrio) {
    var now = Date.now(), keep = this.DONE_DAYS * 864e5;
    var list = Store.state.orders.filter(o => {
      if (o.type !== "eng" || this.hasPieces(o)) return false;
      if (filterPrio && o.priority !== filterPrio) return false;
      if (filterWho && !o.ops.some(op => D.opAssignedTo(op, filterWho))) return false;
      if (!o.archived) return true;
      var at = o.handoff ? o.handoff.at : o.handedOffTo ? o.archivedAt : 0;
      return at && now - at < keep;
    });
    return this.STAGES.map(st => ({
      st: { id: "__eng:" + st.id, name: this._lt(st.en, st.lt), ic: st.ic },
      q: list.filter(o => this.stage(o) === st.id).map(o => ({ order: o, op: null }))
    }));
  },
  canAdd() {
    return !!App.me && (App.can("orders.create") || App.isManager() || App.me.role === "engineer");
  },
  /* "+ piece" on a project's row */
  laneBtn(g) {
    if (!this.canAdd() || !g || !g.orders.length) return "";
    var par = g.orders.map(o => this.parentOf(o)).find(Boolean) || (g.orders.length === 1 && !g.orders[0].archived ? g.orders[0] : null);
    if (!par) return "";
    return `<button class="ep-lane-add" data-ep-add="${par.id}" title="${esc(this._lt("Add pieces to ", "Pridėti gaminių į ") + par.product)}">${icon("plus", 12)} <span>${esc(this._lt("Piece", "Gaminys"))}</span></button>`;
  },
  bindBoard(root) {
    $$("[data-ep-add]", root).forEach(b => {
      b.onmousedown = e => e.stopPropagation();
      b.onclick = e => { e.stopPropagation(); this.addModal(b.dataset.epAdd); };
    });
  },
  cardFoot(o) {
    var who = this.engineers(o);
    /* the column already says where it is; the chip above says if something came back */
    return `<span class="grow"></span>
      ${who.length ? who.slice(0, 2).map(m => avatarHtml(m, "sm")).join("") : `<span class="avatar sm" title="${esc(this._lt("No engineer yet", "Inžinierius nepriskirtas"))}" style="--av-c1:transparent;--av-c2:transparent;border:1.5px dashed var(--border-strong);color:var(--text-3)">+</span>`}`;
  },

  /* ---------- the project panel ---------- */
  isParent(o) {
    return o && o.type === "eng" && this.hasPieces(o);
  },
  panelHtml(o) {
    if (!o || o.type !== "eng") return "";
    var par = this.parentOf(o);
    var out = "";
    if (par) out += `<button class="ep-parent" data-ep-open="${par.id}">${icon("folder", 14)} <span>${esc(this._lt("Project", "Projektas"))}: <b>${esc(par.product)}</b></span> <span class="t-caption">${esc(par.num)}</span> ${icon("chev-right", 13)}</button>`;
    var engs = Store.state.members.filter(m => !m.archived && (m.role === "engineer" || m.role === "manager"));
    var mine = this.engineers(o)[0];
    var canEdit = App.can("orders.edit") || App.isManager();
    if (!this.isParent(o)) {
      var st = this.stage(o);
      out += `<div class="ep-now">
        <span class="ep-stage s-${st}">${icon((this.STAGES.find(x => x.id === st) || {}).ic || "pencil", 12)} ${esc(this.stageName(st))}</span>
        <span class="grow"></span>
        <label class="t-caption">${esc(this._lt("Engineer", "Inžinierius"))}</label>
        ${canEdit ? `<select class="select ep-eng" id="ep-eng"><option value="">—</option>${engs.map(m => `<option value="${m.id}" ${mine && mine.id === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>` : `<b>${esc(mine ? mine.name : "—")}</b>`}
      </div>`;
    }
    if (par) return out;
    var ps = this.pieces(o);
    if (!ps.length && !this.canAdd()) return out;
    out += `<div class="ep-pieces">
      <div class="ep-pieces-head"><span class="t-label">${esc(this._lt("Pieces", "Gaminiai"))}${ps.length ? ` <span class="count-badge">${ps.length}</span>` : ""}</span><span class="grow"></span>
        ${this.canAdd() ? `<button class="btn ${ps.length ? "ghost" : "primary"} sm" data-ep-add="${o.id}">${icon("plus", 13)} ${esc(ps.length ? this._lt("Add pieces", "Pridėti gaminių") : this._lt("Split into pieces…", "Išskaidyti į gaminius…"))}</button>` : ""}
      </div>
      ${ps.length ? ps.map(x => {
        var st = this.stage(x);
        var due = fmtDue(x.due);
        var who = this.engineers(x)[0];
        return `<button class="ep-piece" data-ep-open="${x.id}">
          <span class="ep-stage s-${st}">${esc(this.stageName(st))}</span>
          <span class="grow"><b>${esc(x.product)}</b> <span class="t-caption">${esc(x.num)}${who ? " · " + esc(who.name) : ""}</span></span>
          ${x.handedOffTo && D.order(x.handedOffTo) ? `<span class="t-caption">→ ${esc(D.order(x.handedOffTo).num)}</span>` : `<span class="due-chip ${due.cls}">${due.label}</span>`}
        </button>`;
      }).join("") : `<div class="t-caption">${esc(this._lt("Several pieces delivered at different times? List them here — each goes through its own checks and is handed off to production on its own.", "Keli gaminiai, pristatomi skirtingu laiku? Surašykite juos čia — kiekvienas eina savo patikras ir į gamybą perduodamas atskirai."))}</div>`}
    </div>`;
    return out;
  },
  bindPanel(el, o) {
    if (!o || o.type !== "eng") return;
    $$("[data-ep-open]", el).forEach(b => b.onclick = () => Drawer.open(b.dataset.epOpen));
    $$("[data-ep-add]", el).forEach(b => b.onclick = () => this.addModal(b.dataset.epAdd));
    var sel = $("#ep-eng", el);
    if (sel) sel.onchange = () => {
      this.setEngineer(o, sel.value || null, App.me.id);
      App.render();
      Drawer.refresh();
      Toast.show(this._lt("Engineer set", "Inžinierius priskirtas"), { emoji: "check" });
    };
  },

  /* name + date per row; as many rows as there are pieces */
  addModal(parentId) {
    var par = D.order(parentId);
    if (!par) return;
    var iso = t => t ? new Date(t).toISOString().slice(0, 10) : "";
    var rows = [{ name: "", due: iso(par.due) }, { name: "", due: iso(par.due) }, { name: "", due: iso(par.due) }];
    var engs = Store.state.members.filter(m => !m.archived && (m.role === "engineer" || m.role === "manager"));
    var cur = this.engineers(par)[0];
    var engId = cur ? cur.id : (App.me.role === "engineer" ? App.me.id : "");
    var have = this.pieces(par);
    var rowHtml = (r, i) => `<div class="ep-row" data-i="${i}">
        <input class="input" data-k="name" placeholder="${esc(this._lt("e.g. Kitchen, Wardrobe in the hall, TV unit…", "pvz. Virtuvė, Spinta koridoriuje, TV baldas…"))}" value="${esc(r.name)}">
        <input class="input" type="date" data-k="due" value="${esc(r.due)}">
      </div>`;
    var body = () => rows.map(rowHtml).join("");
    Modal.open(`
      <header><h2>${esc(this._lt("Pieces of ", "Gaminiai: "))}${esc(par.product)}</h2><button class="icon-btn" data-close>${icon("x", 15)}</button></header>
      <div class="modal-body">
        ${have.length ? `<div class="t-caption">${esc(this._lt("Already: ", "Jau yra: "))}${esc(have.map(x => x.product).join(", "))}</div>` : `<div class="t-caption">${esc(this._lt("Each piece gets its own card, its own checks and its own handoff to production. Client, OneDrive folder and Objektas come from the project.", "Kiekvienas gaminys turės savo kortelę, savo patikras ir atskirą perdavimą į gamybą. Klientas, OneDrive aplankas ir objektas paimami iš projekto."))}</div>`}
        <div class="ep-rows-head"><span>${esc(this._lt("Piece", "Gaminys"))}</span><span>${esc(this._lt("Due", "Terminas"))}</span></div>
        <div id="ep-rows">${body()}</div>
        <button class="btn ghost sm" id="ep-more">${icon("plus", 13)} ${esc(this._lt("Another row", "Dar viena eilutė"))}</button>
        <div class="field" style="margin-top:12px"><label>${esc(this._lt("Engineer", "Inžinierius"))}</label>
          <select class="select" id="ep-who"><option value="">—</option>${engs.map(m => `<option value="${m.id}" ${engId === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
        </div>
      </div>
      <footer>
        <button class="btn ghost" data-close>${esc(this._lt("Cancel", "Atšaukti"))}</button>
        <button class="btn primary" id="ep-save">${icon("plus", 14)} <span>${esc(this._lt("Add", "Pridėti"))}</span></button>
      </footer>`, modal => {
      $$("[data-close]", modal).forEach(b => b.onclick = () => Modal.close());
      var read = () => $$(".ep-row", modal).forEach(r => {
        var i = +r.dataset.i;
        rows[i].name = $("[data-k=name]", r).value;
        rows[i].due = $("[data-k=due]", r).value;
      });
      $("#ep-more", modal).onclick = () => {
        read();
        rows.push({ name: "", due: iso(par.due) });
        $("#ep-rows", modal).innerHTML = body();
        var last = $$(".ep-row [data-k=name]", modal).pop();
        if (last) last.focus();
      };
      /* Enter in the last name adds a row — typing a list of ten is fast */
      $("#ep-rows", modal).addEventListener("keydown", e => {
        if (e.key !== "Enter" || !e.target.matches("[data-k=name]")) return;
        e.preventDefault();
        var all = $$(".ep-row [data-k=name]", modal);
        var i = all.indexOf(e.target);
        if (i < all.length - 1) all[i + 1].focus(); else $("#ep-more", modal).click();
      });
      var first = $(".ep-row [data-k=name]", modal);
      if (first) setTimeout(() => first.focus(), 50);
      $("#ep-save", modal).onclick = () => {
        read();
        var who = $("#ep-who", modal).value || null;
        var list = rows.filter(r => r.name.trim()).map(r => ({ name: r.name, due: r.due ? new Date(r.due + "T12:00:00").getTime() : null, engineer: who }));
        if (!list.length) {
          Toast.show(this._lt("Write at least one piece", "Įrašykite bent vieną gaminį"), { emoji: "alert" });
          return;
        }
        var made = this.addPieces(par.id, list, App.me.id);
        Modal.close();
        App.render();
        if (typeof Drawer !== "undefined" && Drawer.refresh) Drawer.refresh();
        Toast.show(this._lt("Added: ", "Pridėta: ") + made.map(o => o.product).join(", "), { emoji: "check", ms: 4000 });
      };
    });
  }
};
