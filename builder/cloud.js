/* ============================================================
   Spintelių kūrėjas — cloud save (workshop database)

   The app stays local-first: everything still saves instantly in this
   browser. When someone is signed in (workshop-auth.js — the same login as
   Nesting and ShopFlow), this also keeps three things in the cloud so they
   are on every computer and survive a cleared browser:
     • projects          → table builder_projects (one row each, deletes as tombstones)
     • cabinet library   → workspaces row 'builder-cablib'
     • settings / rules  → workspaces row 'builder-settings'
   Merging: per project, newest `updated` wins; library and settings, newest
   save wins. The open project is never replaced under the user's hands.

   The app calls window.__dbkOnStore(key) after every localStorage write and
   exposes what this file needs on window.__dbk — so any write to those keys
   schedules a push, without the app knowing anything about the cloud.
   ============================================================ */
(function () {
  "use strict";
  var W = window.WorkshopAuth, D = window.__dbk;
  if (!W || !D || !D.store) return;
  var S = D.S, lib = D.lib, libRec = D.libRec, render = D.render, toast = D.toast,
      defSettings = D.defSettings, applyRules = D.applyRules;
  var LIB = "dbKurejas.lib", CL = "dbKurejas.cablib", SET = "dbKurejas.settings", META = "dbKurejas.cloud";
  var DOC_CL = "builder-cablib", DOC_SET = "builder-settings";
  var lt = function () { return !S || S.lang !== "en"; };
  var _store = D.store, applying = false, timer = null, busy = false, again = false;
  var state = "";                          // '' (not synced yet) | sync | ok | err | off (signed out, or the session refused: sign in again)
  var meta = {};
  function loadMeta() {   // re-read at each sync: another tab of this browser may have synced since
    var m = _store(META); meta = m && typeof m === "object" ? m : meta;
    meta.pushed = meta.pushed || {};         // project id → `updated` last pushed / pulled
    meta.clAt = meta.clAt || 0; meta.setAt = meta.setAt || 0;
  }
  loadMeta();
  function saveMeta() { try { localStorage.setItem(META, JSON.stringify(meta)); } catch (e) {} }
  function ms(x) { var v = Date.parse(x || ""); return isNaN(v) ? 0 : v; }
  function nowIso() { return new Date().toISOString(); }

  /* ---- hook: local writes schedule a push ---- */
  window.__dbkOnStore = function (k) {
    if (applying || (k !== LIB && k !== CL && k !== SET)) return;
    if (k === CL) meta.clAt = Date.now();
    else if (k === SET) meta.setAt = Date.now();
    if (k !== LIB) saveMeta();
    schedule(1500);
  };
  function schedule(delay) { clearTimeout(timer); timer = setTimeout(sync, delay || 0); }

  /* ---- status chip ---- */
  var chip = document.createElement("button");
  chip.type = "button";
  chip.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:900;border:1px solid rgba(0,0,0,.15);border-radius:999px;padding:5px 11px;font:12px system-ui,sans-serif;background:#fff;color:#2b302c;box-shadow:0 2px 8px rgba(0,0,0,.12);cursor:pointer";
  chip.onclick = function () {
    if (!W.signedIn() || state === "off") return signIn();   // builder2: the session refused → sign in again (not "sign out?")
    if (confirm(lt() ? "Atsijungti nuo debesies? Projektai liks šioje naršyklėje." : "Sign out of the cloud? Projects stay in this browser.")) { W.logout(); paint(); }
  };
  function paint() {
    var on = W.signedIn();
    var L = lt() ? { off: "☁ Prisijungti — saugoti debesyje", re: "☁ Prisijungti iš naujo — saugoti debesyje", sync: "☁ Sinchronizuojama…", ok: "☁ Išsaugota debesyje", err: "☁ Nepavyko sinchronizuoti" }
                 : { off: "☁ Sign in — save to cloud", re: "☁ Sign in again — save to cloud", sync: "☁ Syncing…", ok: "☁ Saved in the cloud", err: "☁ Sync failed" };
    var st = !on ? "off" : state === "off" ? "re" : state || "sync";
    chip.textContent = L[st] || L.off;
    chip.style.color = st === "err" ? "#a33" : st === "ok" ? "#2c6b3c" : "#2b302c";
    if (!chip.parentNode && document.body) document.body.appendChild(chip);
  }
  function set(st) { state = st; paint(); if (window.nvfCloudSt) { try { window.nvfCloudSt(st, syncAt); } catch (e) {} } }   // builder2: Save says when the cloud has it (15-file.js)

  /* ---- sync: pull, merge, push ----
     builder2: a save never silently replaces a save it has not seen. Each project goes up only if the cloud still has the
     save this browser last had of it (a conditional write); otherwise the later of the two saves is the project and the
     other one is kept as a named version (with a message), on this computer and — with its versions — in the cloud. A
     delete is the same: it does not remove a save made after what the deleting computer had. */
  var syncAt = 0, waiters = [];
  function sync() {
    if (!W.signedIn()) { set("off"); var w0 = waiters; waiters = []; w0.forEach(function (f) { f(); }); return Promise.resolve(); }
    if (busy) { again = true; return new Promise(function (r) { waiters.push(r); }); }
    busy = true; syncAt = Date.now(); loadMeta(); set("sync");
    var mine = waiters; waiters = [];
    return pullProjects().then(pushProjects).then(syncDoc.bind(null, DOC_CL)).then(syncDoc.bind(null, DOC_SET))
      .then(function () { set("ok"); }, function (e) {
        console.warn("[cloud]", e && e.message || e);
        if (e && e.status === 401) { set("off"); return; }   // the session was refused: sign in again (the chip, File → Debesis)
        set("err");
      })
      .then(function () { busy = false; mine.forEach(function (f) { f(); }); if (again) { again = false; schedule(500); } });
  }
  var REQ_MS = 30000;   // a request not answered in this time counts as failed, so one that hangs does not stop the syncs after it
  function rest(path, opts) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { var e = new Error("timeout " + path.split("?")[0]); e.status = 0; rej(e); }, REQ_MS);
      W.rest(path, opts).then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  function enc(s) { return encodeURIComponent(s); }
  function iso(t) { return new Date(t).toISOString(); }
  function fileApi() { return window.__nv && window.__nv.file; }   // 15-file.js
  function same(a, b) {   // the same project, as the app compares them (not counting the time saved)
    try { var f = fileApi(); if (f && f.same) return f.same(a, b); } catch (e) {}
    var x = Object.assign({}, a), y = Object.assign({}, b); delete x.updated; delete y.updated; return JSON.stringify(x) === JSON.stringify(y);
  }
  function keepVer(data, label, why) { try { var f = fileApi(); if (f && f.snap) f.snap(data, label, why); else if (D.VER) D.VER.snap(data, label, why); } catch (e) {} }
  function cloudData(c) { var d = JSON.parse(JSON.stringify(c.data)); d.id = c.id; d.updated = c.updated_at; return d; }
  function q(s) { return "„" + (String(s || "").trim() || (lt() ? "Be pavadinimo" : "Untitled")) + "“"; }
  function tell(lt_, en) { try { toast(lt() ? lt_ : en); } catch (e) {} }
  function byNewest(a, b) { return ms(b.updated) - ms(a.updated); }
  function savedHere(r) { var k = meta.pushed[r.id]; return k !== undefined && k !== r.updated; }   // saved here since this browser last sent it
  function sent(id, at) { meta.pushed[id] = at; saveMeta(); }

  function pullProjects() {
    return rest("builder_projects?select=id,name,n,updated_at,deleted").then(function (rows) {
      var local = lib(), byId = {}, need = [], changed = false, got = [], mineKept = [];
      local.forEach(function (r) { byId[r.id] = r; });
      (rows || []).forEach(function (row) {
        var l = byId[row.id], rAt = ms(row.updated_at);
        if (row.deleted) {
          // deleted elsewhere: gone here too — the open project as well (its screen stays; untouched, it is not kept: 15-file.js).
          // A save made here since this browser last sent it stays: the delete could not have seen it (it goes up again)
          if (l && !savedHere(l) && ms(l.updated) <= rAt) { delete byId[row.id]; changed = true; delete meta.pushed[row.id]; }
          else if (!l || !savedHere(l)) delete meta.pushed[row.id];
          return;
        }
        if (!l && meta.pushed[row.id]) return;           // deleted in this browser → the push sends the tombstone
        if (!l || ms(l.updated) < rAt) need.push(row.id);
        else if (ms(l.updated) === rAt) meta.pushed[row.id] = l.updated;
      });
      if (!need.length) { if (changed) apply(byId, local, got); else saveMeta(); return; }   // saveMeta: "the cloud has it" is read from there (has)
      // fetch full data only for the projects that are newer in the cloud
      var chunks = [];
      for (var i = 0; i < need.length; i += 25) chunks.push(need.slice(i, i + 25));
      return chunks.reduce(function (p, ids) {
        return p.then(function () {
          return rest("builder_projects?select=id,name,n,data,updated_at&id=in.(" + ids.map(enc).join(",") + ")")
            .then(function (full) {
              (full || []).forEach(function (row) {
                if (!row.data) return;
                var l = byId[row.id], d = cloudData(row);
                if (l && meta.pushed[row.id] !== l.updated && !same(l.data, d)) mineKept.push(l);   // saved here, not sent yet: a later save elsewhere is the project, this one a version
                byId[row.id] = libRec(d); meta.pushed[row.id] = byId[row.id].updated; changed = true; got.push(row.id);
              });
            });
        });
      }, Promise.resolve()).then(function () {
        mineKept.forEach(function (l) {
          keepVer(l.data, lt() ? "Išsaugota šiame kompiuteryje" : "Saved on this computer", lt() ? "išsaugota šiame kompiuteryje — kitame kompiuteryje išsaugota vėliau" : "saved on this computer — saved later on another one");
          tell(q(l.name) + " kitame kompiuteryje išsaugotas vėliau, nei čia. Šiame kompiuteryje išsaugota būsena laikoma: Failas → Atkurti ankstesnę būseną.",
               q(l.name) + " was saved later on another computer. The state saved on this one is kept: File → Restore an earlier state.");
        });
        if (changed) apply(byId, local, got); else saveMeta();
      });
    });
  }
  function apply(byId, local, got) {
    var order = local.map(function (r) { return r.id; });
    Object.keys(byId).forEach(function (id) { if (order.indexOf(id) < 0) order.push(id); });
    var merged = order.filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; });
    merged.sort(byNewest);
    if (S.proj && got && got.indexOf(S.proj.id) >= 0 && window.nvfCloudGot) window.nvfCloudGot(S.proj.id);   // the screen follows it if untouched — said (15-file.js)
    applying = true; try { _store(LIB, merged); } finally { applying = false; }
    saveMeta();
    if (S.home) render();
  }

  function rowOf(r, at) { return { name: r.name || "", n: r.n || 0, data: r.data, deleted: false, updated_at: at }; }
  function pushProjects() {
    var local = lib(), seen = {}, fresh = [], known = [], dels = [];
    local.forEach(function (r) {
      seen[r.id] = 1;
      if (meta.pushed[r.id] === r.updated) return;
      (meta.pushed[r.id] ? known : fresh).push(r);
    });
    Object.keys(meta.pushed).forEach(function (id) { if (!seen[id]) dels.push(id); });   // gone from this browser since the last sync → deleted here
    var p = Promise.resolve();
    for (var i = 0; i < fresh.length; i += 10) (function (b) {   // not in the cloud as far as this browser knows: added — unless it is there
      p = p.then(function () {
        return rest("builder_projects?on_conflict=id&select=id", {
          method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify(b.map(function (r) { return Object.assign({ id: r.id }, rowOf(r, r.updated)); }))
        }).then(function (ins) {
          var ok = {}; (ins || []).forEach(function (x) { ok[x.id] = 1; });
          b.forEach(function (r) { if (ok[r.id]) sent(r.id, r.updated); else known.push(r); });   // there already: compared as below
        });
      });
    })(fresh.slice(i, i + 10));
    return p.then(function () { return known.reduce(function (c, r) { return c.then(function () { return pushOne(r, 0); }); }, Promise.resolve()); })
      .then(function () { return dels.reduce(function (c, id) { return c.then(function () { return pushDel(id); }); }, Promise.resolve()); });
  }
  // one project: written only over the save this browser last had (or over an older one)
  function pushOne(r, tries) {
    var k = meta.pushed[r.id], at = r.updated;
    if (k && ms(at) <= ms(k)) at = restamp(r, ms(k) + 1);   // this computer's clock behind the one that saved last: still after it
    var first = k ? rest("builder_projects?id=eq." + enc(r.id) + "&updated_at=lte." + enc(k) + "&select=id",
                         { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(rowOf(r, at)) })
                  : Promise.resolve(null);
    return first.then(function (got) {
      if (got && got.length) return sent(r.id, at);
      return rest("builder_projects?select=id,name,n,data,updated_at,deleted&id=eq." + enc(r.id)).then(function (rows) {
        var c = rows && rows[0];
        if (!c) return rest("builder_projects?on_conflict=id&select=id", {
          method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify([Object.assign({ id: r.id }, rowOf(r, at))])
        }).then(function (ins) { if (ins && ins.length) return sent(r.id, at); return retry(); });
        var cAt = ms(c.updated_at);
        if (!c.deleted && !c.data) return cas(r, c, at).then(function (ok) { if (!ok) return retry(); });   // a row without a project: nothing to keep
        if (!c.deleted && cAt === ms(at) && same(cloudData(c), r.data)) return sent(r.id, at);   // there already (a request that seemed to fail had arrived)
        if (c.deleted) {   // deleted elsewhere, without this save (made since this browser last sent it): it comes back
          if (cAt >= ms(at)) at = restamp(r, cAt + 1);
          return cas(r, c, at).then(function (ok) {
            if (!ok) return retry();
            tell(q(r.name) + " buvo ištrintas kitame kompiuteryje, bet čia išsaugoti pakeitimai jį grąžino į projektų sąrašą.",
                 q(r.name) + " was deleted on another computer, but the changes saved here brought it back to the project list.");
          });
        }
        if (cAt > ms(at)) return theirs(r, c);
        // this save is the later one: the other is kept as a version first, then this one replaces it
        if (!same(cloudData(c), r.data)) {
          keepVer(cloudData(c), lt() ? "Išsaugota kitur" : "Saved elsewhere", lt() ? "išsaugota kitame kompiuteryje — pakeista vėlesniu išsaugojimu" : "saved on another computer — replaced by a later save");
          tell(q(r.name) + " buvo išsaugotas ir kitame kompiuteryje. Paskutinis išsaugojimas — šis; ana versija laikoma: Failas → Atkurti ankstesnę būseną.",
               q(r.name) + " was saved on another computer too. This save is the latest; that version is kept: File → Restore an earlier state.");
        }
        return cas(r, c, at).then(function (ok) { if (!ok) return retry(); });
      });
    });
    function retry() {
      if (tries >= 2) { var e = new Error("conflict " + r.id); throw e; }
      var now = lib().filter(function (x) { return x.id === r.id; })[0];
      return now ? pushOne(now, tries + 1) : null;
    }
  }
  function cas(r, c, at) {   // written only if the cloud still has what was just read
    return rest("builder_projects?id=eq." + enc(r.id) + "&updated_at=lte." + enc(c.updated_at) + "&select=id",
                { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(rowOf(r, at)) })
      .then(function (got) { if (got && got.length) { sent(r.id, at); return true; } return false; });
  }
  // a later save from elsewhere: that one is the project; this one stays a named version
  function theirs(r, c) {
    var d = cloudData(c), cur = lib(), here = cur.filter(function (x) { return x.id === r.id; })[0];
    if (!same(d, r.data)) {
      keepVer(r.data, lt() ? "Išsaugota šiame kompiuteryje" : "Saved on this computer", lt() ? "išsaugota šiame kompiuteryje — kitame kompiuteryje išsaugota vėliau" : "saved on this computer — saved later on another one");
      tell(q(r.name) + " kitame kompiuteryje išsaugotas vėliau, nei čia. Šiame kompiuteryje išsaugota būsena laikoma: Failas → Atkurti ankstesnę būseną.",
           q(r.name) + " was saved later on another computer. The state saved on this one is kept: File → Restore an earlier state.");
    }
    if (here && here.updated !== r.updated) {   // saved here again meanwhile: that save goes up next — the other one a version first
      if (!same(d, here.data)) keepVer(d, lt() ? "Išsaugota kitur" : "Saved elsewhere", lt() ? "išsaugota kitame kompiuteryje — pakeista vėlesniu išsaugojimu" : "saved on another computer — replaced by a later save");
      sent(r.id, c.updated_at); again = true; return;
    }
    var rec = libRec(d);
    if (S.proj && S.proj.id === r.id && window.nvfCloudGot) window.nvfCloudGot(r.id);
    applying = true; try { _store(LIB, cur.map(function (x) { return x.id === r.id ? rec : x; }).sort(byNewest)); } finally { applying = false; }
    sent(r.id, rec.updated);
    if (S.home) render();
  }
  // the record's time moved on (the cloud's must only grow); the screen's base follows it (15-file.js: same text)
  function restamp(r, t) {
    var at = iso(t), old = r.updated, list = lib(), hit = false;
    list.forEach(function (x) { if (x.id === r.id && x.updated === old) { x.updated = at; if (x.data) x.data.updated = at; hit = true; } });
    if (hit) { applying = true; try { _store(LIB, list); } finally { applying = false; } }
    meta.re = meta.re || {}; meta.re[old] = at;
    var ks = Object.keys(meta.re); if (ks.length > 30) delete meta.re[ks[0]];
    saveMeta();
    r.updated = at; if (r.data) r.data.updated = at;
    return at;
  }
  function pushDel(id) {
    var k = meta.pushed[id];
    return rest("builder_projects?id=eq." + enc(id) + "&updated_at=lte." + enc(k) + "&select=id", {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name: "", n: 0, data: null, deleted: true, updated_at: iso(Math.max(Date.now(), ms(k) + 1)) })
    }).then(function (got) {
      if (got && got.length) { delete meta.pushed[id]; saveMeta(); return; }
      return rest("builder_projects?select=id,name,updated_at,deleted&id=eq." + enc(id)).then(function (rows) {
        var c = rows && rows[0];
        delete meta.pushed[id]; saveMeta();
        if (c && !c.deleted) {   // saved elsewhere after this browser last had it: that save stays — it comes back to the list
          tell(q(c.name) + " ištrintas čia, bet kitame kompiuteryje jis buvo išsaugotas vėliau — projektas grąžinamas į sąrašą.",
               q(c.name) + " was deleted here, but it was saved later on another computer — it comes back to the list.");
          again = true;
        }
      });
    });
  }

  // library / settings: one document each, newest save wins
  function syncDoc(id) {
    var key = id === DOC_CL ? CL : SET, atKey = id === DOC_CL ? "clAt" : "setAt";
    return rest("workspaces?select=data&id=eq." + id).then(function (rows) {
      var remote = rows && rows[0] && rows[0].data, rAt = remote ? +remote.at || 0 : 0;
      var localV = _store(key), lAt = meta[atKey] || 0;
      if (remote && rAt > lAt) {                         // cloud is newer → take it
        applying = true;
        try {
          if (id === DOC_SET) { S.settings = Object.assign(defSettings(), remote.v || {}); _store(SET, S.settings); applyRules(); }
          else _store(CL, remote.v);
        } finally { applying = false; }
        meta[atKey] = rAt; saveMeta();
        render();
        return;
      }
      if (localV && (!remote || lAt > rAt)) {             // this browser is newer → push
        var at = lAt || Date.now();
        return rest("workspaces?on_conflict=id", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ id: id, data: { at: at, v: localV }, updated_by: "builder" })
        }).then(function () { meta[atKey] = at; saveMeta(); });
      }
    });
  }

  /* ---- sign-in ---- */
  function signIn() {
    return W.gate({ lang: lt() ? "lt" : "en", allowSkip: true,
                    title: lt() ? "Projektai bus saugomi debesyje ir matomi kituose kompiuteriuose." : "Projects will be saved to the cloud and visible on other computers." })
      .then(function (me) { paint(); if (me) { toast(lt() ? "Prisijungta: " + me.display_name : "Signed in: " + me.display_name); return sync(); } });
  }

  /* ---- start ---- */
  W.onChange(function () { if (state === "off" && W.signedIn()) state = ""; paint(); });   // signed in again: not refused any more
  function start() {
    paint();
    if (W.signedIn()) sync();
    else {
      var asked = false; try { asked = sessionStorage.getItem("dbKurejas.cloudAsked") === "1"; sessionStorage.setItem("dbKurejas.cloudAsked", "1"); } catch (e) {}
      if (!asked) signIn();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  setInterval(function () { if (W.signedIn() && !document.hidden) sync(); }, 60000);
  window.addEventListener("focus", function () { if (W.signedIn()) schedule(300); });
  window.addEventListener("online", function () { if (W.signedIn()) schedule(300); });
  /* ---- project versions (the app keeps them in IndexedDB): the history of each project also goes to
     workspaces row 'builder-ver-<project id>' — without the materials' photos, at most ~3 MB — so a version
     saved on one computer can be restored on another. Best-effort: a failure never stops the app. ---- */
  var verTimers = {};
  function slimVer(v) {
    var d = JSON.parse(JSON.stringify(v.data || {}));
    if (d.look) delete d.look;
    return { at: v.at, started: v.started, label: v.label || "", why: v.why || "", name: v.name || "", n: v.n || 0, body: v.body || "", data: d };
  }
  // builder2: this browser's list merged with the cloud's (the other computers' versions stay): one per second and content; of the
  // automatic ones of one quarter of an hour (VER keeps only the last) the newest; then kept as the app keeps its own (VER prune)
  function verPrune(list) {
    var now = Date.now(), keep = [], days = {}, recent = 0;
    list.forEach(function (v) { var age = now - v.at;
      if (v.label) { keep.push(v); return; }
      if (age < 2 * 864e5) { if (recent++ < 100) keep.push(v); return; }
      if (age > 183 * 864e5) return;
      var d = new Date(v.at).toDateString(); if (!days[d]) { days[d] = 1; keep.push(v); } });
    return keep;
  }
  function verMerge(mine, cl) {
    var seen = {}, quarter = {}, out = [];
    mine.concat(cl).sort(function (a, b) { return (+b.at || 0) - (+a.at || 0); }).forEach(function (v) {
      if (!v || !v.data) return;
      var k = Math.round((+v.at || 0) / 1000) + "|" + (v.body || ""); if (seen[k]) return; seen[k] = 1;
      if (!v.label && !v.why && v.started) { if (quarter[v.started]) return; quarter[v.started] = 1; }
      out.push(v);
    });
    return verPrune(out);
  }
  function verPush(pid, list) {
    if (!W.signedIn() || !pid) return;
    clearTimeout(verTimers[pid]);
    verTimers[pid] = setTimeout(function () {
      var id = "builder-ver-" + pid;
      rest("workspaces?select=data&id=eq." + enc(id)).then(function (rows) {
        var d = rows && rows[0] && rows[0].data, cl = d && Array.isArray(d.v) ? d.v : [];
        var slim = verMerge((list || []).map(slimVer), cl), json = JSON.stringify(slim);
        while (slim.length > 1 && json.length > 3e6) { slim.pop(); json = JSON.stringify(slim); }
        return rest("workspaces?on_conflict=id", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ id: id, data: { at: Date.now(), v: slim }, updated_by: "builder" })
        });
      }).catch(function () {});
    }, 4000);
  }
  function verPull(pid) {
    if (!W.signedIn() || !pid) return Promise.resolve([]);
    return rest("workspaces?select=data&id=eq.builder-ver-" + encodeURIComponent(pid))
      .then(function (rows) { var d = rows && rows[0] && rows[0].data; return d && Array.isArray(d.v) ? d.v : []; })
      .catch(function () { return []; });
  }
  // builder2: Save says where it is saved (15-file.js) — has: the cloud has this save of the project (a time moved on by restamp followed)
  function has(id, upd) {
    var m = _store(META) || meta, p = m.pushed || {}, re = m.re || {}, n = 0;
    while (upd && re[upd] && n++ < 10) upd = re[upd];
    return !!id && !!upd && p[id] === upd;
  }
  function known(id) { var m = _store(META) || meta; return ms((m.pushed || {})[id]); }   // the cloud's time of it, as this browser last knew it
  window.BuilderCloud = { sync: sync, signIn: signIn, verPush: verPush, verPull: verPull, state: function () { return state; }, has: has, known: known };
})();
