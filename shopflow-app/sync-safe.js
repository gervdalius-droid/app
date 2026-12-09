/* ============================================================
   Saving without losing anyone's work (loaded after sync.js)

   The whole workshop shares one document. Before, every device saved its
   whole copy over the cloud one: two people pressing buttons a moment
   apart, or a tablet coming back from a dead WiFi, could silently undo what
   the others had just done. Now:

   - a save only lands on the version this device last saw (ws_put);
     if someone saved in between, the newer copy is read, this device's
     changes are put on top of it (Merge3) and the save is tried again;
   - a change arriving from another device while this one still has unsent
     changes is merged the same way instead of replacing them;
   - our own save coming back over realtime is recognised by its time stamp,
     not by turning the whole document into text twice (the slow part on
     the shop tablets);
   - a realtime message too big to carry the document, a dropped channel,
     the network coming back or the screen waking up: the copy is read again.

   Plain functions and Promises only — the shop tablets are old.
   ============================================================ */
"use strict";

/* Three-way merge: what both sides started from (base), ours (local), theirs (remote).
   A thing only one side changed takes that side's version; a thing both changed
   is merged inside (objects key by key, lists of things with an id item by item);
   when both changed the very same value, ours wins. */
var Merge3 = {
  _j(v) {
    try { return JSON.stringify(v); } catch (e) { return "\u0000" + Math.random(); }
  },
  eq(a, b) {
    return a === b || this._j(a) === this._j(b);
  },
  obj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  },
  idList(a) {
    return Array.isArray(a) && a.every(x => x && typeof x === "object" && x.id !== undefined && x.id !== null);
  },
  merge(base, local, remote) {
    if (this.eq(local, base)) return remote;
    if (this.eq(remote, base)) return local;
    if (this.eq(local, remote)) return local;
    if (this.obj(local) && this.obj(remote)) return this.mergeObj(this.obj(base) ? base : {}, local, remote);
    if (Array.isArray(local) && Array.isArray(remote)) {
      var b = Array.isArray(base) ? base : [];
      if ((local.length || remote.length) && this.idList(local) && this.idList(remote) && this.idList(b)) return this.mergeIds(b, local, remote);
      return this.mergeList(b, local, remote);
    }
    return local;
  },
  mergeObj(base, local, remote) {
    var out = {}, keys = {};
    Object.keys(remote).forEach(k => { keys[k] = 1; });
    Object.keys(local).forEach(k => { keys[k] = 1; });
    Object.keys(keys).forEach(k => {
      var inB = Object.prototype.hasOwnProperty.call(base, k);
      var inL = Object.prototype.hasOwnProperty.call(local, k);
      var inR = Object.prototype.hasOwnProperty.call(remote, k);
      if (!inL) { if (inB && this.eq(remote[k], base[k])) return; out[k] = remote[k]; return; }  // removed here
      if (!inR) { if (inB && this.eq(local[k], base[k])) return; out[k] = local[k]; return; }    // removed there
      out[k] = this.merge(inB ? base[k] : undefined, local[k], remote[k]);
    });
    return out;
  },
  mergeIds(base, local, remote) {
    var map = a => { var m = {}; a.forEach(x => { m[x.id] = x; }); return m; };
    var B = map(base), L = map(local), R = map(remote);
    var has = (m, id) => Object.prototype.hasOwnProperty.call(m, id);
    var out = [];
    remote.forEach(r => {
      if (has(L, r.id)) out.push(this.merge(B[r.id], L[r.id], r));
      else if (has(B, r.id)) { if (!this.eq(r, B[r.id])) out.push(r); }   // removed here — kept if they changed it
      else out.push(r);                                                      // new there
    });
    local.forEach((l, i) => {
      if (has(R, l.id)) return;
      if (has(B, l.id) && this.eq(l, B[l.id])) return;                       // removed there, untouched here
      out.splice(Math.min(i, out.length), 0, l);                             // new here (or changed here, removed there)
    });
    return out;
  },
  /* lists without ids are logs, newest first: ours that the others don't have go on top */
  mergeList(base, local, remote) {
    var seen = {};
    base.forEach(x => { seen[this._j(x)] = 1; });
    remote.forEach(x => { seen[this._j(x)] = 1; });
    return local.filter(x => !seen[this._j(x)]).concat(remote);
  }
};

(function () {
  if (typeof Sync === "undefined") return;
  var S = Sync;
  S._at = null;        // time stamp of the cloud copy this device last saw
  S._base = null;      // that copy, as text (the common ground for a merge)
  S._dirty = 0;        // saves made here that the cloud doesn't have yet
  S._pushing = null;
  S._subs = 0;

  /* "2026-12-09T15:00:10.428521+00:00" and "...Z" are the same moment */
  S._atKey = function (t) {
    if (!t) return 0;
    var m = /\.(\d+)/.exec(String(t));
    var frac = m ? (m[1] + "000000").slice(0, 6) : "000000";
    var ms = Date.parse(String(t).replace(/\.\d+/, ""));
    return isNaN(ms) ? 0 : ms * 1000 + +frac;   // microseconds
  };
  S._remember = function (json, at) {
    this._base = json;
    this._at = at || null;
  };
  S._baseObj = function () {
    try { return this._base ? JSON.parse(this._base) : null; } catch (e) { return null; }
  };
  S._fetch = function () {
    return this.client.from(this.table).select("data, updated_at").eq("id", this.wsId).maybeSingle();
  };

  /* put a cloud copy in place; with unsent changes here, merge rather than replace */
  S._take = function (data, at, json) {
    if (at && this._at && this._atKey(at) < this._atKey(this._at)) return;   // older than what we already have
    if (!json) { try { json = JSON.stringify(data); } catch (e) { json = null; } }
    if (this._dirty) {
      var base = this._baseObj();
      var merged = base ? Merge3.merge(base, Store.state, data) : Store.state;
      this._remember(json, at);
      this._applyRemote(merged);
      this.schedulePush();
      return;
    }
    this._remember(json, at);
    this._applyRemote(data);
  };

  S._applyRemote = function (state) {
    var ae = document.activeElement;
    var typing = ae && (ae.isContentEditable || /^(INPUT|TEXTAREA)$/.test(ae.tagName || ""));
    this._applying = true;
    var fixed = false;
    try {
      Store.state = state;
      try { fixed = Store.fixOrders(state); } catch (e) { console.warn("[sync] fixOrders", e); }
      Store.save();
    } finally {
      this._applying = false;
    }
    if (fixed) { this._dirty++; this.schedulePush(); }   // the repair goes back up once
    if (typeof Notif !== "undefined") Notif.flushLive();
    if (!typing && typeof App !== "undefined" && App.render) App.render();
    this.paint();
  };

  var pullTimer = null;
  S._pullSoon = function (ms) {
    clearTimeout(pullTimer);
    pullTimer = setTimeout(() => { this.pull().catch(() => {}); }, ms || 1200);
  };

  S._afterAuth = function () {
    var self = this;
    return this._fetch().then(r => {
      if (!r.error && r.data && r.data.data) self._take(r.data.data, r.data.updated_at);
      else if (!r.error) return self.push(true);   // empty cloud → seed it from this device
    }).then(() => {
      Store._onSave = () => {
        if (self._applying) return;
        self._dirty++;
        self.schedulePush();
      };
      self.channel = self.client.channel("ws-" + self.wsId).on("postgres_changes", {
        event: "*",
        schema: "public",
        table: self.table,
        filter: "id=eq." + self.wsId
      }, p => {
        var n = p.new || {};
        if (n.updated_at && self._at && self._atKey(n.updated_at) === self._atKey(self._at)) return;   // our own save
        if (n.data && typeof n.data === "object" && Array.isArray(n.data.orders)) self._take(n.data, n.updated_at);
        else self._pullSoon(300);   // too big for the live message — read it
      }).subscribe(st => {
        self.status = st === "SUBSCRIBED" ? "live" : "connecting";
        self.paint();
        if (st === "SUBSCRIBED" && self._subs++ > 0) self._pullSoon();   // back after a drop: catch up
      });
      self.status = "live";
      App.render();
      self.paint();
      window.addEventListener("online", () => self._pullSoon(500));
      var hiddenAt = 0;
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) { hiddenAt = Date.now(); return; }
        if (hiddenAt && Date.now() - hiddenAt > 60000) self._pullSoon(300);   // a screen that slept a while
      });
    });
  };

  /* force = the Settings "upload to cloud" button / first seeding: overwrite */
  S.push = function (force) {
    var self = this;
    if (!this.authed || !this.client) return Promise.resolve();
    if (this._pushing) { this._again = true; return this._pushing; }
    var by = typeof App !== "undefined" && App.me && App.me.name || null;
    var attempt = n => {
      var sent = self._dirty;
      var json = JSON.stringify(Store.state);
      var data = JSON.parse(json);   // what goes up, fixed now even if the state changes meanwhile
      if (force || !self._at) {
        return self.client.from(self.table).upsert({ id: self.wsId, data: data, updated_by: by }).select("updated_at").maybeSingle().then(r => {
          if (r.error) throw r.error;
          self._remember(json, r.data && r.data.updated_at);
          self._dirty = Math.max(0, self._dirty - sent);
        });
      }
      return self.client.rpc("ws_put", { p_id: self.wsId, p_data: data, p_expect: self._at, p_by: by }).then(r => {
        if (r.error) {
          /* the database function isn't there (yet): save the old way */
          if (/ws_put|could not find|schema cache|does not exist/i.test(r.error.message || "")) { force = true; return attempt(n); }
          throw r.error;
        }
        if (r.data) {
          if (!self._at || self._atKey(r.data) >= self._atKey(self._at)) self._remember(json, r.data);
          self._dirty = Math.max(0, self._dirty - sent);
          return;
        }
        /* someone saved first: read theirs, put ours on top, try again */
        if (n >= 4) throw new Error("the workspace kept changing — will try again");
        return self._fetch().then(f => {
          if (f.error || !f.data) throw f.error || new Error("workspace not found");
          var base = self._baseObj();
          var merged = base ? Merge3.merge(base, Store.state, f.data.data) : Store.state;
          var theirs;
          try { theirs = JSON.stringify(f.data.data); } catch (e) { theirs = null; }
          self._remember(theirs, f.data.updated_at);
          self._applyRemote(merged);
          return attempt(n + 1);
        });
      });
    };
    this._pushing = attempt(0).then(() => {
      if (self.status !== "live") { self.status = "live"; self.paint(); }
    }, e => {
      console.warn("[Sync] push:", e && e.message || e);
      self.status = "error";
      self.paint();
      setTimeout(() => { if (self._dirty) self.schedulePush(); }, 15000);   // keep trying while offline
    }).then(() => {
      self._pushing = null;
      if (self._again || self._dirty) { self._again = false; if (self._dirty) self.schedulePush(); }
    });
    return this._pushing;
  };

  S.pull = function () {
    var self = this;
    if (!this.authed || !this.client) return Promise.resolve();
    return this._fetch().then(r => {
      if (!r || r.error || !r.data || !r.data.data) return;
      if (r.data.updated_at && self._at && self._atKey(r.data.updated_at) === self._atKey(self._at)) return;   // nothing new
      self._take(r.data.data, r.data.updated_at);
    });
  };
})();
