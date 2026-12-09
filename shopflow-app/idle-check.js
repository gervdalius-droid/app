/* ============================================================
   "Is anyone still on this?" (IdleCheck)

   A step left running with nothing happening on it — no scan, no counter,
   no cabinet ticked, no button — kept counting hours (WO-1047's assembly ran
   from 11:28 until somebody noticed at night). Now, after 15 minutes of
   working time with nothing happening (30 at Surinkimas and Apdaila, where
   hands are busy and nobody scans), the screens of the people on it, the
   assembly bench and the managers ask whether the worker is still there:
     Taip, dirba   → the clock keeps going, asked again after the same quiet
     Ne — sustabdyti → paused, counted only until it went quiet
   Nobody answers for another 15 minutes: the server (cechas-sync) pauses it
   the same way, so it also works with every screen closed.
   Plain functions and Promises only — the shop tablets are old.
   ============================================================ */
"use strict";

var IdleCheck = {
  GRACE_MIN: 15,
  _lt(en, lt) {
    return typeof I18N !== "undefined" && I18N.lang === "lt" ? lt : en;
  },
  limitMin(op) {
    var st = D.station(op.stationId);
    return st && /surink|assem|apdail|da[žz]|paint|finish|lak/i.test(String(st.id) + " " + String(st.name || "")) ? 30 : 15;
  },
  lastAct(op) {
    return Math.max(+op.startedAt || 0, +op.lastScanAt || 0, +op.lastActAt || 0, +op.idleOkAt || 0);
  },
  /* working minutes of quiet (nights, weekends and breaks don't count) */
  quietMin(op, now) {
    var last = this.lastAct(op);
    if (!last) return 0;
    return D.workMsBetween(last, now || Date.now()) / 60000;
  },
  /* the moment it went quiet for good: last activity + the limit, in working time */
  cutoff(op) {
    var last = this.lastAct(op), lim = this.limitMin(op) * 60000, lo = last, hi = Date.now();
    if (D.workMsBetween(last, hi) <= lim) return hi;
    for (var i = 0; i < 40 && hi - lo > 1000; i++) {
      var mid = Math.floor((lo + hi) / 2);
      if (D.workMsBetween(last, mid) < lim) lo = mid; else hi = mid;
    }
    return hi;
  },
  /* this screen asks about this step: the people on it, the bench of that step, managers */
  mine(op) {
    if (!App.me) return false;
    if (App.isManager && App.isManager()) return true;
    if (D.opAssigneeIds(op).indexOf(App.me.id) >= 0) return true;
    if (typeof Kiosk !== "undefined" && Kiosk.stationId && Kiosk.stationId === op.stationId) return true;
    return false;
  },
  due() {
    var now = Date.now(), out = [];
    (Store.state.orders || []).forEach(o => {
      if (o.archived || o.type === "eng") return;
      (o.ops || []).forEach(op => {
        if (op.status !== "running" || !op.startedAt) return;
        if (this.quietMin(op, now) < this.limitMin(op)) return;
        if (!this.mine(op)) return;
        out.push({ o: o, op: op });
      });
    });
    return out;
  },
  yes(orderId, opId) {
    var o = D.order(orderId), op = o && o.ops.find(x => x.id === opId);
    if (!op) return;
    op.idleOkAt = Date.now();
    M.log(App.me.id, `confirmed someone is still on **${M._opName(o, op)}** on ${o.num}`, { orderId: o.id });
    Store.save();
  },
  no(orderId, opId) {
    var o = D.order(orderId), op = o && o.ops.find(x => x.id === opId);
    if (!op || op.status !== "running") return;
    var cut = this.cutoff(op);
    op.loggedMs = (op.loggedMs || 0) + D.workMsBetween(op.startedAt, Math.min(cut, D.opRunUntil(op)));
    op.startedAt = null;
    op.status = "paused";
    op.pausedAt = Date.now();
    op.pausedByHand = true;          // the floor plan must not start it again by itself
    op.idlePausedAt = cut;
    M.log(App.me.id, `paused **${M._opName(o, op)}** on ${o.num} — nobody on it; counted until ${new Date(cut).toTimeString().slice(0, 5)}`, { orderId: o.id });
    Store.save();
  },
  paint() {
    var root = document.getElementById("idle-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "idle-root";
      document.body.appendChild(root);
    }
    var list = this.due().slice(0, 3);
    var key = list.map(x => x.op.id).join(",") + "|" + (typeof I18N !== "undefined" ? I18N.lang : "");
    if (key === this._key) {
      list.forEach(x => { var el = root.querySelector('[data-idle-min="' + x.op.id + '"]'); if (el) el.textContent = Math.floor(this.quietMin(x.op)); });
      return;
    }
    this._key = key;
    if (!list.length) { root.innerHTML = ""; return; }
    root.innerHTML = `<div class="idle-card">${list.map(x => {
      var who = D.opAssignees(x.op).map(m => m.name.split(" ")[0]).join(", ") || this._lt("the worker", "darbuotojas");
      var st = D.station(x.op.stationId) || { name: "?" };
      return `<div class="idle-row">
        <span class="idle-ico">${icon("clock", 20)}</span>
        <span class="grow"><b>${esc(this._lt("Is " + who + " still on it?", who + " dar dirba?"))}</b>
          <span>${esc(x.o.num)} · ${esc(x.o.product || "")} · ${esc(st.name)} — ${esc(this._lt("nothing has happened for", "nieko nevyksta jau"))} <b data-idle-min="${x.op.id}">${Math.floor(this.quietMin(x.op))}</b> min</span></span>
        <button class="btn green" data-idle-yes="${x.o.id}/${x.op.id}">${icon("check", 13)} ${esc(this._lt("Yes, working", "Taip, dirba"))}</button>
        <button class="btn" data-idle-no="${x.o.id}/${x.op.id}">${icon("pause", 12)} ${esc(this._lt("No — stop", "Ne — sustabdyti"))}</button>
      </div>`;
    }).join("")}</div>`;
    var act = (sel, fn) => root.querySelectorAll(sel).forEach(b => {
      b.onclick = () => {
        var v = b.getAttribute(sel.slice(1, -1)).split("/");
        fn.call(this, v[0], v[1]);
        this._key = null;
        this.paint();
        if (typeof App !== "undefined" && App.render) App.render();
      };
    });
    act("[data-idle-yes]", this.yes);
    act("[data-idle-no]", this.no);
  },
  start() {
    if (this._timer) return;
    this._timer = setInterval(() => { try { this.paint(); } catch (e) { console.warn("[idle]", e); } }, 30000);
    setTimeout(() => { try { this.paint(); } catch (e) {} }, 5000);
  }
};
if (typeof window !== "undefined") window.addEventListener("load", () => IdleCheck.start());
