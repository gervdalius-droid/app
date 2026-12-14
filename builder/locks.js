/* ============================================================
   Spintelių kūrėjas — one editor per project (hub/shared/project-lock.js)

   Whatever way a project gets opened (the list, the last one at start-up,
   Back, a version restore, a new project), this notices it and asks the
   database whether someone else is editing it. Until that is answered — and
   for as long as the person only views it — S.ro is set, and the app saves
   nothing (save() / libSave() return early).
   The project list shows who has which project open right now.
   ============================================================ */
(function () {
  "use strict";
  var D = window.__dbk, PL = window.ProjectLock, W = window.WorkshopAuth;
  if (!D || !PL || !W || !D.openProject) return;
  var S = D.S, want = null, handing = null;
  var lt = function () { return S.lang !== "en"; };
  function recOf(id) { var r = D.lib().filter(function (x) { return x.id === id; })[0]; return r || null; }
  function keepPlace(fn) { var t = S.tab, s = S.sel, k = S.picking; fn(); S.tab = t; S.sel = s; S.picking = k; }

  var L = PL.create({
    app: "builder",
    lang: function () { return S.lang; },
    edit: function () {
      var dirty = S.roDirty; S.ro = null; S.roDirty = false;
      if (dirty) D.saveNow();
      D.render();
      if (handing) {   // builder2: the one editing left — this window edits now (changes made while viewing stay)
        var h = handing; handing = null;
        D.toast(lt() ? (h.self ? "Kitas langas baigė redaguoti — dabar redaguojate čia." : (h.name || "Kitas žmogus") + " baigė redaguoti — dabar redaguojate jūs.")
                     : (h.self ? "The other window stopped editing — you edit here now." : (h.name || "The other person") + " stopped editing — you edit now."), false, null, null, { hold: true });
      }
      // builder2: the newest save from the cloud (the last editor may have saved after this browser last synced) — the list takes
      // it, an untouched screen follows it (what it showed stays a version) and changes made here stay (15-file.js nvfFollow)
      if (window.BuilderCloud && S.proj) window.BuilderCloud.sync();
    },
    view: function (who) { handing = null; S.ro = who || {}; D.render(); },
    copy: function (id) {
      var src = S.proj && S.proj.id === id ? S.proj : (recOf(id) || {}).data;   // what is on screen (with any changes made while viewing)
      if (!src) { S.ro = null; S.home = true; D.render(); return; }
      var cp = JSON.parse(JSON.stringify(src));
      cp.id = D.uid(); cp.name = (cp.name || "") + (lt() ? " (kopija)" : " (copy)"); cp.updated = new Date().toISOString();
      S.ro = null; S.roDirty = false;
      keepPlace(function () { D.openProject(cp); });
      want = cp.id;
      D.libSaveNow(); D.render();
      L.open(cp.id, cp.name);
      D.toast(lt() ? "Sukurta kopija: " + cp.name : "Copy made: " + cp.name);
    },
    leave: function () { S.ro = null; S.roDirty = false; S.home = true; want = null; D.render(); }
  });

  function tick() {
    var id = !S.home && S.proj ? S.proj.id : null;
    if (id === want) return;
    want = id;
    if (!id) { L.close(); if (S.ro) { S.ro = null; S.roDirty = false; try { if (window.__nv) { window.__nv.file.keep(); D.render(); } } catch (e) {} } return; }   // builder2: changes made while viewing are kept as the project's unsaved changes, and its card says so
    if (!W.signedIn()) { L.close(); if (S.ro) { S.ro = null; S.roDirty = false; D.render(); } return; }   // no account here: works as before (this browser only) — builder2: the view-only bar goes too
    S.ro = { checking: true }; S.roDirty = false;
    L.open(id, S.proj.name || "");
  }
  setInterval(tick, 400);
  document.addEventListener("click", function () { setTimeout(tick, 0); }, true);
  W.onChange(function () { want = undefined; tick(); });   // signed in / out: check again

  // while only viewing: follow the editor's saves (unless something was changed here) — builder2: as for another tab's save, so the
  // screen's saved version and undo start from it (15-file.js nvfFollow; the list's writes call it too)
  setInterval(function () {
    if (!S.ro || S.ro.checking || !S.proj || S.home) return;
    try { window.__nv.file.follow(); } catch (e) {}
  }, 15000);
  // builder2: while only viewing — or after the editing was taken over from this window — the one editing leaves (the lock is free):
  // this window edits, as a program says a file in use is free now. Only on an answer that the lock is free (a failed question
  // changes nothing). Still edited, by someone else than the bar says (it was handed on meanwhile): the bar, and its "Perimti"
  // question, name who edits now
  setInterval(function () {
    var md = L.mode;
    if (!S.ro || S.ro.checking || !S.proj || S.home || (md !== "view" && md !== "lost") || L.current !== S.proj.id || !W.signedIn() || document.hidden) return;
    var id = S.proj.id, ro = S.ro;
    W.rest("rpc/lock_list", { method: "POST", body: JSON.stringify({ p_app: "builder" }) }).then(function (rows) {
      if (S.ro !== ro || L.mode !== md || !S.proj || S.proj.id !== id || S.home || !Array.isArray(rows)) return;
      var r = rows.filter(function (x) { return x && x.project === id; })[0];
      if (r) {
        if (r.name !== ro.name || !!r.self !== !!ro.self) {
          S.ro = Object.assign({}, ro, { name: r.name, self: !!r.self, since: r.since });
          if (L.update) L.update(S.ro);
          D.render();
        }
        return;
      }
      handing = { name: ro.name, self: !!ro.self };
      want = null; tick();   // asks for the lock: free → editing (taken again meanwhile → the usual question)
    }, function () {});
  }, 20000);
  // builder2: which project this browser edits right now, and in which window (its lock device), for cloud.js: the editor's save is
  // the project, even against a save from a window that had lost the editing without knowing it yet, whatever the computers'
  // clocks say — cloud.js asks the lock itself before it counts on that (this window may be the one that lost it)
  var marked = null;
  setInterval(function () {
    var id = L.mode === "edit" && L.current && !S.ro && S.proj && S.proj.id === L.current && !S.home ? L.current : null;
    try {
      if (marked && marked !== id) localStorage.removeItem("dbKurejas.editing." + marked);
      if (id) localStorage.setItem("dbKurejas.editing." + id, JSON.stringify({ at: Date.now(), dev: L.device }));
    } catch (e) {}
    marked = id;
  }, 2000);
  window.addEventListener("pagehide", function () { try { if (marked) localStorage.removeItem("dbKurejas.editing." + marked); } catch (e) {} });

  // the project list: who has which project open right now
  var open = {}, listAt = 0, wasHome = false;
  function badges() {
    if (!S.home) return;
    document.querySelectorAll('.prow-main[data-act="popen"]').forEach(function (b) {
      var id = b.getAttribute("data-v"), who = open[id], el = b.querySelector(".pl-lk");
      if (!who) { if (el) el.remove(); return; }
      var txt = "🔒 " + (who.self ? (lt() ? "atidarytas kitur" : "open elsewhere") : who.name);
      if (!el) { el = document.createElement("span"); el.className = "badge pl-lk"; el.style.cssText = "margin-left:6px;background:#fff3d6;color:#5a4100;border:1px solid #e3c36b"; var bb = b.querySelector("b"); (bb || b).appendChild(el); }
      if (el.textContent !== txt) el.textContent = txt;
      el.title = lt() ? "Dabar redaguoja: " + (who.self ? "tu pats kitame lange" : who.name) : "Being edited by: " + (who.self ? "you, elsewhere" : who.name);
    });
  }
  function refreshList() {
    if (S.home && !wasHome) listAt = 0;          // back on the list: ask at once
    wasHome = !!S.home;
    if (!S.home || !W.signedIn() || Date.now() - listAt < 10000) return badges();
    listAt = Date.now();
    L.list().then(function (rows) {
      open = {};
      rows.forEach(function (r) { if (!(r.self && r.project === L.current)) open[r.project] = r; });
      badges();
    });
  }
  setInterval(refreshList, 1000);
  if (window.MutationObserver) new MutationObserver(function () { if (S.home) badges(); }).observe(document.body, { childList: true, subtree: true });
})();
