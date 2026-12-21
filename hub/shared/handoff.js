/* Dėdės Baldai — hand data from one app tab to another on the same site (CNC Studio ⇄ Nesting).
   Uses IndexedDB, because localStorage is shared by every app on app.dedesbaldai.lt and fills up (5 MB),
   and falls back to localStorage. ES5.
   HANDOFF.put(key, obj) → Promise;  HANDOFF.take(key, waitMs) → Promise<obj|null> (removes it; waits for a late put). */
(function () {
  "use strict";
  function db() {
    return new Promise(function (ok, no) {
      try {
        var r = indexedDB.open("db-handoff", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("kv"); };
        r.onsuccess = function () { ok(r.result); };
        r.onerror = function () { no(r.error); };
      } catch (e) { no(e); }
    });
  }
  function tx(mode, f) {
    return db().then(function (d) {
      return new Promise(function (ok, no) {
        var t = d.transaction("kv", mode), s = t.objectStore("kv"), out = f(s);
        t.oncomplete = function () { d.close(); ok(out && "result" in out ? out.result : undefined); };
        t.onerror = function () { d.close(); no(t.error); };
      });
    });
  }
  function put(key, obj) {
    return tx("readwrite", function (s) { return s.put(obj, key); }).catch(function (e) {
      localStorage.setItem(key, JSON.stringify(obj)); // last resort; throws if that is full too
    });
  }
  function takeOnce(key) {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(key) || "null"); if (v) localStorage.removeItem(key); } catch (e) {}
    if (v) return Promise.resolve(v);
    return tx("readwrite", function (s) { var g = s.get(key); g.onsuccess = function () { if (g.result) s.delete(key); }; return g; })
      .then(function (r) { return r || null; }, function () { return null; });
  }
  function take(key, waitMs) {
    var until = Date.now() + (waitMs || 0);
    return new Promise(function (ok) {
      (function again() {
        takeOnce(key).then(function (v) { if (v || Date.now() > until) ok(v); else setTimeout(again, 150); });
      })();
    });
  }
  window.HANDOFF = { put: put, take: take };
})();
