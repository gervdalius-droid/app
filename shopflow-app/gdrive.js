/* ============================================================
   Google Drive — the same as the OneDrive copy (project-files.js), for
   projects whose folder is on Google Drive.

   One connection for the whole workshop: a manager connects once in
   Settings → Google Drive; the Google secret and the long-lived key stay in
   the gdrive Edge Function. Browsers get short-lived keys from it and talk
   to the Drive API themselves.

   A project goes to Google Drive when its own folder link is a Google Drive
   link — or, with no link of its own, when the shared "Projektai" folder in
   Settings → Google Drive is set (ShopFlow then makes a folder named by the
   project's code in it). Everything else stays with OneDrive.

   Which computers write: those with "Write from this computer" ticked (the
   one that connected is ticked by itself) — so two screens don't make the
   same folder twice. Plain functions and Promises only — old tablets.
   ============================================================ */
"use strict";

var GDrive = {
  FN: "gdrive",
  GIS: "https://accounts.google.com/gsi/client",
  API: "https://www.googleapis.com/drive/v3",
  UP: "https://www.googleapis.com/upload/drive/v3",
  SCOPE: "https://www.googleapis.com/auth/drive",
  FOLDER: "application/vnd.google-apps.folder",
  HERE: "shopflow.gd.here",
  label: "Google Drive",
  _st: null,
  _stAt: 0,
  _tok: null,
  _tokExp: 0,

  cfg() {
    return Store.state.googleDrive || {};
  },
  _lt(en, lt) {
    return typeof I18N !== "undefined" && I18N.lang === "lt" ? lt : en;
  },
  /* ---------- the Edge Function ---------- */
  call(action, extra) {
    if (typeof Sync === "undefined" || !Sync.client) return Promise.reject(new Error(this._lt("Not connected to the shop workspace", "Neprisijungta prie dirbtuvės darbo vietos")));
    return Sync.client.auth.getSession().then(r => {
      var s = r && r.data && r.data.session;
      if (!s) throw new Error(this._lt("Sign in to the shop workspace first", "Pirmiausia prisijunkite prie dirbtuvės darbo vietos"));
      return fetch(SYNC_CONFIG.url + "/functions/v1/" + this.FN, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SYNC_CONFIG.anonKey, Authorization: "Bearer " + s.access_token },
        body: JSON.stringify(Object.assign({ action: action }, extra || {}))
      });
    }).then(res => res.json().catch(() => ({})).then(j => {
      if (!res.ok || j.error) throw new Error(j.error || ("Google Drive " + res.status));
      return j;
    }));
  },
  status(fresh) {
    if (!fresh && this._st && Date.now() - this._stAt < 5 * 60000) return Promise.resolve(this._st);
    return this.call("status").then(s => {
      this._st = s;
      this._stAt = Date.now();
      return s;
    });
  },
  /* cached answers for drawing the page (no waiting) */
  connected() {
    return !!(this._st && this._st.connected);
  },
  here() {
    try { return localStorage.getItem(this.HERE) === "1"; } catch (e) { return false; }
  },
  setHere(on) {
    try { if (on) localStorage.setItem(this.HERE, "1"); else localStorage.removeItem(this.HERE); } catch (e) {}
  },
  /* this computer writes to Google Drive */
  usable() {
    return this.connected() && this.here();
  },
  token() {
    if (this._tok && this._tokExp > Date.now() + 60000) return Promise.resolve(this._tok);
    return this.call("token").then(r => {
      this._tok = r.token;
      this._tokExp = +r.exp || Date.now() + 30 * 60000;
      return r.token;
    });
  },
  /* ---------- connecting (once, by a manager) ---------- */
  saveConfig(clientId, clientSecret) {
    var x = {};
    if (clientId !== undefined) x.clientId = clientId;
    if (clientSecret) x.clientSecret = clientSecret;
    return this.call("config", x).then(() => this.status(true));
  },
  _loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((res, rej) => {
      var s = document.createElement("script");
      s.src = this.GIS;
      s.async = true;
      s.onload = () => res();
      s.onerror = () => rej(new Error(this._lt("Could not load Google sign-in", "Nepavyko įkelti Google prisijungimo")));
      document.head.appendChild(s);
    });
  },
  connect() {
    return this.status(true).then(st => {
      if (!st.clientId || !st.hasSecret) throw new Error(this._lt("Enter the Google Client ID and Client secret first", "Pirmiausia įrašykite Google Client ID ir Client secret"));
      return this._loadGis().then(() => new Promise((res, rej) => {
        var client = google.accounts.oauth2.initCodeClient({
          client_id: st.clientId,
          scope: this.SCOPE,
          ux_mode: "popup",
          callback: r => r && r.code ? res(r.code) : rej(new Error(r && (r.error_description || r.error) || "Google")),
          error_callback: e => rej(new Error(e && e.type === "popup_closed" ? this._lt("The Google window was closed", "Google langas uždarytas") : (e && (e.message || e.type)) || "Google"))
        });
        client.requestCode();
      }));
    }).then(code => this.call("connect", { code: code })).then(r => {
      this.setHere(true);
      this._tok = null;
      return this.status(true).then(() => {
        this.startSync();
        return r;
      });
    });
  },
  disconnect() {
    return this.call("disconnect").then(() => {
      this._tok = null;
      return this.status(true);
    });
  },
  startSync() {
    if (typeof OneDrive !== "undefined") OneDrive.start();
  },

  /* ---------- the Drive API ---------- */
  api(method, url, body, headers) {
    return this.token().then(tok => {
      var h = { Authorization: "Bearer " + tok };
      if (headers) for (var k in headers) h[k] = headers[k];
      if (body && !(body instanceof Blob) && typeof body === "object") { h["Content-Type"] = "application/json; charset=UTF-8"; body = JSON.stringify(body); }
      return fetch(/^https:/.test(url) ? url : this.API + url, { method: method, headers: h, body: body || undefined });
    }).then(r => {
      if (r.status === 401) this._tok = null;
      if (r.status === 204) return r;
      return r.text().then(t => {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) {
          var err = new Error(j && j.error && j.error.message || ("Google Drive " + r.status));
          err.status = r.status;
          throw err;
        }
        return { json: j, headers: r.headers };
      });
    });
  },
  isLink(link) {
    return /(^|\.)(drive|docs)\.google\.com$/i.test((/^https?:\/\/([^/]+)/i.exec(String(link || "").trim()) || [])[1] || "");
  },
  folderIdOf(link) {
    var s = String(link || "");
    var m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(s) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(s) || /\/d\/([A-Za-z0-9_-]{10,})/.exec(s);
    return m ? m[1] : null;
  },
  _q(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  },
  item(id) {
    return this.api("GET", "/files/" + encodeURIComponent(id) + "?fields=id,name,webViewLink,mimeType&supportsAllDrives=true").then(r => ({ driveId: "g", id: r.json.id, webUrl: r.json.webViewLink, name: r.json.name }));
  },
  resolve(link) {
    var id = this.folderIdOf(link);
    if (!id) return Promise.reject(new Error(this._lt("That is not a Google Drive folder link", "Tai ne Google Drive aplanko nuoroda")));
    return this.item(id);
  },
  find(parentId, name, folder) {
    var q = "name = '" + this._q(name) + "' and '" + this._q(parentId) + "' in parents and trashed = false and mimeType " + (folder ? "=" : "!=") + " '" + this.FOLDER + "'";
    return this.api("GET", "/files?q=" + encodeURIComponent(q) + "&fields=files(id,name,webViewLink)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true").then(r => (r.json.files || [])[0] || null);
  },
  child(driveId, parentId, name, create) {
    return this.find(parentId, name, true).then(f => {
      if (f) return f;
      if (!create) { var e = new Error("Not found"); e.status = 404; throw e; }
      return this.api("POST", "/files?fields=id,name,webViewLink&supportsAllDrives=true", { name: name, mimeType: this.FOLDER, parents: [parentId] }).then(r => r.json);
    }).then(j => ({ driveId: "g", id: j.id, webUrl: j.webViewLink, name: j.name }));
  },
  /* write a file by name into a folder — a file of that name is updated, not doubled */
  put(driveId, parentId, name, blob) {
    var type = blob.type || "application/octet-stream";
    return this.find(parentId, name, false).then(f => {
      var url = f ? this.UP + "/files/" + f.id + "?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink"
        : this.UP + "/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink";
      var meta = f ? {} : { name: name, parents: [parentId] };
      return this.api(f ? "PATCH" : "POST", url, meta, { "X-Upload-Content-Type": type });
    }).then(r => {
      var loc = r.headers.get("Location") || r.headers.get("location");
      if (!loc) throw new Error("Google Drive: no upload address");
      return fetch(loc, { method: "PUT", headers: { "Content-Type": type }, body: blob });
    }).then(r => r.json().then(j => {
      if (!r.ok) throw new Error(j && j.error && j.error.message || ("Upload failed (" + r.status + ")"));
      return j;
    }));
  },
  /* removed attachments go to the bin, not gone for good */
  remove(driveId, id) {
    return this.api("PATCH", "/files/" + encodeURIComponent(id) + "?supportsAllDrives=true", { trashed: true });
  },

  /* ---------- which projects are ours ---------- */
  handles(o) {
    var own = String(o && o.oneDriveUrl || "").trim();
    if (own) return this.isLink(own);
    return !!String(this.cfg().baseShare || "").trim() && !String(Store.state.oneDrive && Store.state.oneDrive.baseShare || "").trim();
  },
  folderFor(o) {
    var own = String(o.oneDriveUrl || "").trim();
    if (own) return this.resolve(own);
    var base = String(this.cfg().baseShare || "").trim();
    if (!base) return Promise.reject(new Error(this._lt("This project has no Google Drive link", "Šis projektas neturi Google Drive nuorodos")));
    return this.resolve(base).then(b => this.child(b.driveId, b.id, D.slug(o.num), true));
  },
  can(o) {
    return !!o && this.handles(o);
  }
};

/* The OneDrive copy (project-files.js) writes the project sheet, attachments
   and report lists. Here it gets the same work done on Google Drive: an
   object that is OneDrive in every way except where the files go. */
GDrive.bound = null;
GDrive.sync = function () {
  if (this.bound || typeof OneDrive === "undefined") return this.bound;
  var g = this;
  var b = Object.create(OneDrive);
  b.label = "Google Drive";
  b._prov = function () { return this; };
  b.folderFor = o => g.folderFor(o);
  b.child = (d, p, n, c) => g.child(d, p, n, c);
  b.put = (d, p, n, blob) => g.put(d, p, n, blob);
  b.remove = (d, id) => g.remove(d, id);
  b.can = o => g.can(o);
  b.clientId = () => g._st && g._st.clientId || "";
  b.signedIn = () => g.usable();
  b.usable = () => g.usable();
  b.signIn = () => {
    if (g.connected()) { g.setHere(true); return Promise.resolve(true); }
    return g.connect();
  };
  b.notReady = () => !g.connected() ? g._lt("Google Drive is not connected — Settings → Google Drive", "Google Drive neprijungtas — Nustatymai → Google Drive")
    : !g.here() ? g._lt("this computer does not write to Google Drive", "šis kompiuteris į Google Drive nerašo") : "";
  this.bound = b;
  return b;
};
if (typeof window !== "undefined") window.addEventListener("load", () => setTimeout(() => {
  /* learn whether Google Drive is connected, then let the copy loop run */
  if (typeof Sync === "undefined" || !Sync.client) return;
  GDrive.status().then(() => { if (GDrive.usable()) GDrive.startSync(); }).catch(() => {});
}, 6000));

/* ---------- Settings → Google Drive ---------- */
GDrive.setCfg = function (patch) {
  Store.state.googleDrive = Object.assign({}, this.cfg(), patch);
  if (typeof M !== "undefined" && M.log && App.me) M.log(App.me.id, "changed the Google Drive settings");
  Store.save();
};
GDrive.settingsHtml = function () {
  var L = (en, lt) => this._lt(en, lt);
  return `<div class="settings-row" style="align-items:flex-start">
    <span class="grow"><b>Google Drive</b><span>${esc(L("The same copy as OneDrive, for projects whose folder is on Google Drive: the project sheet (PDF, .xlsx), emails and attachments in “Projekto kortelė”, the report lists in “Reportlist”. A project goes here when its folder link is a Google Drive link. One connection for the whole workshop.", "Tokia pati kopija kaip OneDrive, projektams, kurių aplankas Google Drive: projekto kortelė (PDF, .xlsx), laiškai ir priedai „Projekto kortelė“, reportlist'ai „Reportlist“. Projektas rašomas čia, kai jo aplanko nuoroda – Google Drive. Vienas prijungimas visai dirbtuvei."))}</span></span>
    <div id="gd-set" style="display:flex;flex-direction:column;gap:8px;width:340px"><span class="t-caption">${esc(L("Checking…", "Tikrinama…"))}</span></div>
  </div>`;
};
GDrive.bindSettings = function (root) {
  var el = $("#gd-set", root);
  if (!el) return;
  var L = (en, lt) => this._lt(en, lt);
  var boss = App.isManager();
  var err = e => Toast.show(e && e.message || String(e), { emoji: "alert", ms: 8000 });
  var fill = st => {
    st = st || {};
    var origin = location.origin;
    el.innerHTML = `
      ${st.connected ? `<div class="row" style="gap:8px"><span class="t-caption" style="flex:1">${icon("check", 12)} ${esc(L("Connected: ", "Prijungta: "))}<b>${esc(st.account || "Google")}</b></span>${boss ? `<button class="btn subtle" id="gd-off">${esc(L("Disconnect", "Atjungti"))}</button>` : ""}</div>`
        : `<div class="t-caption">${esc(L("Not connected", "Neprijungta"))}</div>`}
      ${boss ? `<label class="t-caption">Google Client ID</label>
      <input class="input" id="gd-cid" value="${esc(st.clientId || "")}" placeholder="…apps.googleusercontent.com" style="font-family:var(--font-mono);font-size:12px">
      <label class="t-caption">Client secret ${st.hasSecret ? `<span>— ${esc(L("saved; type only to change", "išsaugotas; rašykite tik keičiant"))}</span>` : ""}</label>
      <input class="input" id="gd-sec" type="password" autocomplete="off" placeholder="${st.hasSecret ? "••••••••" : "GOCSPX-…"}" style="font-family:var(--font-mono);font-size:12px">
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="btn subtle" id="gd-save">${esc(L("Save", "Išsaugoti"))}</button>
        <button class="btn primary" id="gd-in" ${st.clientId && st.hasSecret ? "" : "disabled"}>${icon("cloud", 13)} ${esc(st.connected ? L("Connect again", "Prijungti iš naujo") : L("Connect Google Drive", "Prijungti Google Drive"))}</button>
      </div>` : ""}
      <label class="t-caption">${esc(L("Shared “Projektai” folder on Google Drive (optional — for projects without their own link)", "Bendras „Projektai“ aplankas Google Drive (nebūtina — projektams be savo nuorodos)"))}</label>
      <input class="input" id="gd-share" value="${esc(this.cfg().baseShare || "")}" placeholder="https://drive.google.com/drive/folders/…" ${boss ? "" : "disabled"}>
      ${st.connected ? `<label class="row" style="gap:8px;font-size:13px"><input type="checkbox" id="gd-here" ${this.here() ? "checked" : ""}> <span>${esc(L("Write from this computer (keep ShopFlow open on it)", "Rašyti iš šio kompiuterio (laikykite ShopFlow atidarytą)"))}</span></label>` : ""}
      <details class="t-caption od-howto"><summary>${esc(L("How to get the Client ID and secret (once, ~10 min)", "Kaip gauti Client ID ir secret (vieną kartą, ~10 min.)"))}</summary>
        <ol>
          <li>${L("Open", "Atidarykite")} <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud Console</a> ${L("with the Google account that owns the Drive → create a project <b>ShopFlow</b>.", "su Google paskyra, kuriai priklauso Drive → sukurkite projektą <b>ShopFlow</b>.")}</li>
          <li><a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener">Google Drive API</a> → <b>Enable</b>.</li>
          <li><a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener">Google Auth Platform</a> → <b>Get started</b>: ${L("app name ShopFlow, your email; Audience <b>External</b> (or <b>Internal</b> with Google Workspace).", "programos pavadinimas ShopFlow, jūsų el. paštas; Audience <b>External</b> (arba <b>Internal</b>, jei Google Workspace).")}</li>
          <li><b>Audience</b> → <b>Publish app</b> (${L("otherwise Google ends the access every 7 days; no review is needed for your own use", "kitaip Google prieigą nutraukia kas 7 dienas; savo reikmėms peržiūros nereikia")}).</li>
          <li><b>Clients</b> → <b>Create client</b> → <b>Web application</b>, ${L("Authorized JavaScript origins:", "Authorized JavaScript origins:")} <span class="mono">${esc(origin)}</span> → <b>Create</b>.</li>
          <li>${L("Copy the <b>Client ID</b> and <b>Client secret</b> here → Save → <b>Connect Google Drive</b>. If Google says the app isn't verified: <b>Advanced → Go to ShopFlow</b>, and allow Drive.", "Nukopijuokite <b>Client ID</b> ir <b>Client secret</b> čia → Išsaugoti → <b>Prijungti Google Drive</b>. Jei Google rašo, kad programa nepatvirtinta: <b>Advanced → Go to ShopFlow</b> ir leiskite Drive.")}</li>
        </ol>
      </details>`;
    var save = $("#gd-save", el);
    if (save) save.onclick = () => {
      save.disabled = true;
      this.saveConfig($("#gd-cid", el).value.trim(), $("#gd-sec", el).value.trim()).then(s => {
        Toast.show(L("Saved", "Išsaugota"), { emoji: "check" });
        fill(s);
      }, e => { save.disabled = false; err(e); });
    };
    var inb = $("#gd-in", el);
    if (inb) inb.onclick = () => {
      inb.disabled = true;
      this.connect().then(r => {
        Toast.show(L("Google Drive connected", "Google Drive prijungtas") + (r && r.account ? ": " + r.account : ""), { emoji: "check", ms: 5000 });
        fill(this._st);
      }, e => { inb.disabled = false; err(e); });
    };
    var off = $("#gd-off", el);
    if (off) off.onclick = () => {
      var go = ok => { if (ok) this.disconnect().then(fill, err); };
      if (typeof Confirm !== "undefined") Confirm.ask({ title: L("Disconnect Google Drive?", "Atjungti Google Drive?"), name: st.account || "Google Drive", note: L("Projects on Google Drive stop being copied until it is connected again.", "Projektai Google Drive nebus kopijuojami, kol neprijungsite iš naujo.") }).then(go);
      else go(confirm(L("Disconnect Google Drive?", "Atjungti Google Drive?")));
    };
    var share = $("#gd-share", el);
    if (share) share.onchange = () => {
      var v = share.value.trim();
      if (v && !this.folderIdOf(v)) { Toast.show(L("That is not a Google Drive folder link", "Tai ne Google Drive aplanko nuoroda"), { emoji: "alert" }); return; }
      this.setCfg({ baseShare: v });
    };
    var here = $("#gd-here", el);
    if (here) here.onchange = () => {
      this.setHere(here.checked);
      if (here.checked) this.startSync();
    };
  };
  this.status(true).then(fill, e => {
    el.innerHTML = `<span class="t-caption">${esc(e && e.message || String(e))}</span>`;
  });
};
