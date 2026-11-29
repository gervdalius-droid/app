/* =====================================================================
   Dėdės Baldai · MATPICK — the materials catalogue and one search dropdown for every app
   ---------------------------------------------------------------------
   The price list a manager imports (kainynas.js) is thousands of rows — far too many for the apps'
   own lists, a <select> or a <datalist>. So it lives here, once per browser (IndexedDB, shared by
   Pasiūlymai, Spintelių kūrėjas and ShopFlow on app.dedesbaldai.lt), and every material field opens
   the same dropdown: type a few words — decor code, colour, thickness, size, supplier — and pick.
   An app copies into its own data only what is picked, with the exact name, code and price.

   Where the catalogue comes from, newest wins:
     · this browser (IndexedDB 'db-kainynas'), saved by every import here;
     · the shared price list (workspaces 'dedes-kainynas', managers — with prices);
     · the shared materials list (workspaces 'dedes-medziagos', every workshop account — no prices).

   API
     MatPick.ready()            → Promise (the catalogue as far as it is known)
     MatPick.items()            → [item]   (Kainynas items: kind, code, name, type, use, t, L, W, grain, unit, net, netM2, supplier…)
     MatPick.find({code,name})  → item | null   (code first, then the name; no case, no Lithuanian letters)
     MatPick.store(cat)         → Promise   (kainynas.js after an import: the merged list)
     MatPick.m2(it)             → net €/m² or null   (m² as is; a sheet over its area; a worktop's €/m over its depth)
     MatPick.perM(it)           → net €/m or null    (edge banding)
     MatPick.open(input, opts)  — the dropdown under an input; MatPick.bind(match, optsFor) opens it on focus.
       opts: { filter(it)→bool, local()→[{label, sub, badge, value, item}], actions:[{label, value, sub}],
               free: typed text may stay (warned when it is not in the list), price: show prices,
               label()→ text to put back on close (fields whose text is not the value), onPick(sel), lang }
       sel:  { item } from the catalogue · { local } an app's own · { action } · { text } kept as typed
   ===================================================================== */
(function (root) {
  'use strict';
  if (root.MatPick) return;
  var DB = 'db-kainynas', STORE = 'cat', KEY = 'materials', ROW_P = 'dedes-kainynas', ROW_N = 'dedes-medziagos', MAX = 80;

  /* ------------------------------------------------------------ text */
  var fold = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var key = function (s) { return fold(s).replace(/\s+/g, ' ').trim(); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var norm = function (s) { return fold(s).replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)\s*[×*]\s*(\d)/g, '$1x$2').replace(/\s+/g, ' '); };
  var fmtN = function (v) { return v == null || v === '' ? '' : String(Math.round(+v * 100) / 100).replace('.', ','); };
  var LANG = function (o) { return (o && o.lang) || (/^en/i.test(document.documentElement.lang || '') ? 'en' : 'lt'); };
  var TYPE = { board: ['Plokštės', 'Boards'], top: ['Stalviršiai', 'Worktops'], edge: ['Briaunos', 'Edges'], other: ['Kita', 'Other'], hw: ['Furnitūra', 'Hardware'] };

  /* ------------------------------------------------------------ prices */
  function m2(it) {
    if (!it || it.net == null || !isFinite(it.net)) return null;
    if (it.unit === 'm2') return it.net;
    if (it.unit === 'sheet') return it.netM2 != null ? it.netM2 : it.L > 0 && it.W > 0 ? it.net / (it.L * it.W / 1e6) : null;
    if (it.unit === 'm' && it.type !== 'edge' && it.W >= 100) return it.net / (it.W / 1000);   // a worktop by the running metre over its depth
    return null;
  }
  function perM(it) { return it && it.unit === 'm' && it.net != null && isFinite(it.net) ? it.net : null; }
  function money(v) { return (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }

  /* ------------------------------------------------------------ the catalogue */
  var C = { items: [], at: 0, prices: false, by: '', src: '', byCode: null, byName: null, loaded: false, wait: null, subs: [] };
  function prep(it) {
    var size = it.L > 0 && it.W > 0 ? it.L + 'x' + it.W : it.W > 0 ? 'x' + it.W : '';
    it._h = ' ' + norm([it.code, it.name, it.supplier, it.brand, it.t != null ? fmtN(it.t) + ' mm' : '', size].join(' ')) + ' ';
    it._n = norm(it.name); it._c = key(it.code);
    var nums = {}, m, re = /\d+(?:\.\d+)?/g; while ((m = re.exec(it._h))) nums[m[0]] = 1;
    it._num = Object.keys(nums);
    return it;
  }
  function set(cat, src) {
    var mats = (cat && cat.materials || []).filter(function (x) { return x && x.name; }), hw = (cat && cat.hardware || []).filter(function (x) { return x && x.name; });
    var items = mats.map(function (x) { var o = Object.assign({}, x); o.kind = 'mat'; return prep(o); }).concat(hw.map(function (x) { var o = Object.assign({}, x); o.kind = 'hw'; o.type = 'hw'; return prep(o); }));
    items.sort(function (a, b) { return a._n < b._n ? -1 : a._n > b._n ? 1 : 0; });
    var bc = new Map(), bn = new Map();
    items.forEach(function (it) { if (it._c && !bc.has(it.kind + '|' + it._c)) bc.set(it.kind + '|' + it._c, it); var k = it.kind + '|' + key(it.name); if (!bn.has(k)) bn.set(k, it); });
    C.items = items; C.byCode = bc; C.byName = bn; C.at = +cat.at || 0; C.by = cat.by || ''; C.src = src;
    C.prices = items.some(function (x) { return x.net != null; });
    C.subs.slice().forEach(function (f) { try { f(); } catch (e) {} });
  }
  function find(q, kind) {
    if (!q || !C.byName) return null;
    var k = kind || 'mat';
    return (q.code ? C.byCode.get(k + '|' + key(q.code)) : null) || (q.name ? C.byName.get(k + '|' + key(q.name)) : null) || null;
  }

  /* IndexedDB, quietly: a browser that refuses it simply works from the cloud each time */
  function idb() {
    return new Promise(function (res, rej) {
      if (!root.indexedDB) return rej(new Error('no-idb'));
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  function idbGet() { return idb().then(function (db) { return new Promise(function (res) { var q = db.transaction(STORE).objectStore(STORE).get(KEY); q.onsuccess = function () { res(q.result || null); }; q.onerror = function () { res(null); }; }); }).catch(function () { return null; }); }
  function idbPut(v) { return idb().then(function (db) { return new Promise(function (res) { var tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, KEY); tx.oncomplete = function () { res(true); }; tx.onerror = function () { res(false); }; }); }).catch(function () { return false; }); }
  var strip = function (x) { return { materials: (x.materials || []).map(clean), hardware: (x.hardware || []).map(clean) }; };
  function clean(it) {   // what is stored: the item without the search fields
    var o = {}; Object.keys(it).forEach(function (k) { if (k[0] !== '_' && k !== 'src' && it[k] != null && it[k] !== '') o[k] = it[k]; }); return o;
  }

  var WA = function () { return root.WorkshopAuth && typeof root.WorkshopAuth.rest === 'function' ? root.WorkshopAuth : null; };
  function cloudRow(id) {
    var w = WA(); if (!w) return Promise.resolve(null);
    try { if (w.signedIn && !w.signedIn()) return Promise.resolve(null); } catch (e) {}
    return w.rest('workspaces?id=eq.' + id + '&select=data,updated_at').then(function (rows) {
      var r = rows && rows[0]; if (!r || !r.data) return null;
      var d = r.data; if (!d.at) d.at = Date.parse(r.updated_at) || 0; return d;
    }).catch(function () { return null; });
  }
  function load() {
    if (C.wait) return C.wait;
    C.wait = idbGet().then(function (v) { if (v && (v.materials || v.hardware)) set(v, 'local'); C.loaded = true; refresh(); return C.items; });
    return C.wait;
  }
  var refreshing = null;
  function refresh() {   // newer in the cloud? the price list for a manager, else the materials list
    if (refreshing) return refreshing;
    refreshing = cloudRow(ROW_P).then(function (p) {
      var hasP = p && (p.materials || []).length;
      return hasP ? p : cloudRow(ROW_N);
    }).then(function (d) {
      if (!d || !(d.materials || []).length && !(d.hardware || []).length) return;
      var dp = (d.materials || []).some(function (x) { return x.net != null; });
      if (+d.at > C.at || dp && !C.prices && +d.at >= C.at) { set(d, 'cloud'); idbPut(Object.assign({ at: +d.at || Date.now(), by: d.by || '' }, strip(d))); }
    }).catch(function () {}).then(function () { refreshing = null; });
    return refreshing;
  }
  function store(cat) {   // after an import here: the whole merged list, prices and all
    var v = Object.assign({ at: +cat.at || Date.now(), by: cat.by || '' }, strip(cat));
    set(v, 'local'); C.loaded = true;
    return idbPut(v);
  }

  /* ------------------------------------------------------------ search */
  function tokens(q) {
    var out = [];
    norm(q).split(/[\s,;/]+/).forEach(function (t) {
      if (!t) return;
      var mm = /^(\d+(?:\.\d+)?)mm$/.exec(t); if (mm) { out.push(mm[1]); return; }
      var xx = /^(\d+)x(\d+)$/.exec(t); if (xx) { out.push(xx[1]); out.push(xx[2]); return; }
      out.push(t.replace(/^x(\d)/, '$1'));
    });
    return out;
  }
  function search(list, q) {
    var tk = tokens(q); if (!tk.length) return list.slice();
    var qn = norm(q).trim(), hits = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i], s = 0, ok = true;
      for (var j = 0; j < tk.length && ok; j++) {
        var t = tk[j];
        if (/^\d+(?:\.\d+)?$/.test(t)) {
          var ex = it._num.indexOf(t) >= 0, pre = ex || it._num.some(function (n) { return n.indexOf(t) === 0; });
          if (!pre) ok = false; else s -= ex ? 6 : 3;   // a number is a whole number or the start of one: 18 finds 18 mm, not H1180
        } else if (it._h.indexOf(t) < 0) ok = false;
        else s -= it._n.indexOf(t) >= 0 ? 10 : 2;
      }
      if (!ok) continue;
      if (it._c && it._c === key(q)) s -= 1000;
      else if (it._n.indexOf(qn) === 0) s -= 100;
      else if (it._n.indexOf(qn) >= 0) s -= 40;
      hits.push({ it: it, s: s });
    }
    hits.sort(function (a, b) { return a.s - b.s || (a.it._n < b.it._n ? -1 : a.it._n > b.it._n ? 1 : 0); });
    return hits.map(function (h) { return h.it; });
  }
  function hilite(text, q) {   // marks the typed words in a name (per letter, so ą matches a)
    var chars = Array.from(String(text || '')), f = chars.map(function (ch) { var x = norm(ch); return x ? x[0] : ch; }).join(''), on = new Array(chars.length);
    tokens(q).forEach(function (t) { var p = f.indexOf(t); while (p >= 0) { for (var k = p; k < p + t.length && k < on.length; k++) on[k] = 1; p = f.indexOf(t, p + t.length); } });
    var h = '', m = false;
    chars.forEach(function (ch, i) { if (on[i] && !m) { h += '<mark>'; m = true; } else if (!on[i] && m) { h += '</mark>'; m = false; } h += esc(ch); });
    return h + (m ? '</mark>' : '');
  }

  /* ------------------------------------------------------------ the dropdown */
  var CSS = '\
.mp{position:fixed;z-index:2147482000;background:#fff;color:#1d1d1f;border:1px solid #d9d6cf;border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.18);display:flex;flex-direction:column;overflow:hidden;font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left}\
.mp *{box-sizing:border-box}\
.mp-chips{display:flex;gap:6px;padding:8px 10px;border-bottom:1px solid #eeece7;overflow-x:auto;flex:none;scrollbar-width:none}\
.mp-chip{flex:none;border:1px solid #e0ddd6;background:#fbfaf8;border-radius:999px;padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer;color:#3a3a3c;white-space:nowrap;min-height:32px}\
.mp-chip.on{background:#c46218;border-color:#c46218;color:#fff}.mp-chip i{font-style:normal;opacity:.65;margin-left:4px}\
.mp-list{overflow-y:auto;overscroll-behavior:contain;flex:1;min-height:0}\
.mp-row{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid #f3f1ed;cursor:pointer;min-height:48px}\
.mp-row:last-child{border-bottom:0}.mp-row.on,.mp-row:hover{background:#fff4ea}\
.mp-row .mp-tx{flex:1;min-width:0}.mp-row b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis}\
.mp-row small{display:block;color:#6e6e73;font-size:12px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\
.mp-row mark{background:#ffe1c2;color:inherit;border-radius:2px}\
.mp-pr{flex:none;text-align:right;font-variant-numeric:tabular-nums;font-size:13px;font-weight:600;white-space:nowrap;line-height:1.3}.mp-row .mp-pr small{display:inline;font-weight:400;margin:0;color:#6e6e73}\
.mp-bd{flex:none;font-size:11px;font-weight:700;border-radius:6px;padding:2px 6px;background:#eef3ea;color:#2f6b2f}.mp-bd.own{background:#eaf1fb;color:#1b4f8f}.mp-bd.cur{background:#c46218;color:#fff}\
.mp-act b{color:#c46218}.mp-warn{background:#fff6e5}.mp-warn b{color:#8a4d00}\
.mp-ft{flex:none;padding:7px 12px;border-top:1px solid #eeece7;color:#6e6e73;font-size:12px;background:#fbfaf8;display:flex;gap:8px;justify-content:space-between}\
.mp-empty{padding:16px 12px;color:#6e6e73}\
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .mp{background:#232325;color:#f2f2f2;border-color:#3a3a3c}:root:not([data-theme=light]) .mp-row{border-color:#2f2f31}:root:not([data-theme=light]) .mp-row.on,:root:not([data-theme=light]) .mp-row:hover{background:#3a2c20}:root:not([data-theme=light]) .mp-ft,:root:not([data-theme=light]) .mp-chip{background:#2a2a2c;color:#ddd;border-color:#3a3a3c}:root:not([data-theme=light]) .mp-row mark{background:#7a4a1f}}';
  function css() { if (document.getElementById('mp-css')) return; var s = document.createElement('style'); s.id = 'mp-css'; s.textContent = CSS; document.head.appendChild(s); }

  var P = null;   // the one open dropdown
  function close(keep) {
    if (!P) return; var p = P; P = null;
    if (p.detach) p.detach();
    window.removeEventListener('scroll', p.onScroll, true); window.removeEventListener('resize', p.place);
    if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
    p.input.removeAttribute('aria-expanded');
    if (!keep && p.opts.label) { var l = p.opts.label(); if (l != null) p.input.value = l; }
  }
  function open(input, opts) {
    opts = opts || {};
    if (P && P.input === input) return;
    close(); css(); load();
    var L = function (lt, en) { return LANG(opts) === 'en' ? en : lt; };
    var el = document.createElement('div'); el.className = 'mp'; el.setAttribute('role', 'listbox');
    var p = P = { input: input, opts: opts, el: el, typed: false, active: -1, rows: [], sup: '', type: '', start: input.value };
    input.setAttribute('aria-expanded', 'true'); input.setAttribute('autocomplete', 'off');
    if (input.hasAttribute('list')) { input.setAttribute('data-mp-list', input.getAttribute('list')); input.removeAttribute('list'); }   // no native suggestions under ours
    document.body.appendChild(el);
    p.place = function () {
      if (P !== p) return;
      var r = input.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) { close(); return; }
      var w = Math.min(vw - 16, Math.max(r.width, 520)), left = Math.max(8, Math.min(r.left, vw - w - 8));
      var below = vh - r.bottom - 8, above = r.top - 8, up = below < 260 && above > below, h = Math.min(440, Math.max(160, up ? above : below));
      el.style.width = w + 'px'; el.style.left = left + 'px'; el.style.maxHeight = h + 'px';
      if (up) { el.style.top = ''; el.style.bottom = (vh - r.top + 4) + 'px'; } else { el.style.bottom = ''; el.style.top = (r.bottom + 4) + 'px'; }
    };
    p.onScroll = function (e) { if (P === p && !el.contains(e.target)) p.place(); };
    window.addEventListener('scroll', p.onScroll, true); window.addEventListener('resize', p.place);
    el.addEventListener('mousedown', function (e) { if (e.target.tagName !== 'INPUT') e.preventDefault(); });   // the field keeps the focus
    el.addEventListener('click', function (e) {
      var ch = e.target.closest('[data-mp-sup],[data-mp-type]');
      if (ch) { if (ch.hasAttribute('data-mp-sup')) p.sup = ch.getAttribute('data-mp-sup'); else p.type = ch.getAttribute('data-mp-type'); p.active = -1; draw(); return; }
      var row = e.target.closest('[data-mp-i]'); if (row) choose(+row.getAttribute('data-mp-i'));
    });
    var unsub = function () { var i = C.subs.indexOf(draw); if (i >= 0) C.subs.splice(i, 1); };
    C.subs.push(draw);
    function base() {
      var f = opts.filter;
      return C.items.filter(function (it) { return !f || f(it); });
    }
    function draw() {
      if (P !== p) { unsub(); return; }
      var q = p.typed ? input.value.trim() : '', all = base();
      var found = search(all, q), sups = {}, types = {};   // the chips count what the words found
      found.forEach(function (it) { if (!p.type || it.type === p.type) { if (it.supplier) sups[it.supplier] = (sups[it.supplier] || 0) + 1; } if (!p.sup || it.supplier === p.sup) types[it.type] = (types[it.type] || 0) + 1; });
      if (p.sup && !sups[p.sup]) sups[p.sup] = 0; if (p.type && !types[p.type]) types[p.type] = 0;
      var hits = found.filter(function (it) { return (!p.sup || it.supplier === p.sup) && (!p.type || it.type === p.type); }), list = all;
      var loc = (opts.local ? opts.local() || [] : []).filter(function (o) { return !q || search([prep({ name: o.label, code: o.code, supplier: o.sub })], q).length; });
      var acts = q ? [] : (opts.actions || []);
      var cur = key(p.start), rows = [];
      acts.forEach(function (a) { rows.push({ action: a }); });
      loc.forEach(function (o) { rows.push({ local: o }); });
      var shown = hits.slice(0, MAX);
      shown.forEach(function (it) { rows.push({ item: it }); });
      var exact = q && (hits.some(function (it) { return key(it.name) === key(q); }) || loc.some(function (o) { return key(o.label) === key(q); }));
      if (opts.free && q && !exact) rows.push({ text: input.value.trim() });
      p.rows = rows;
      if (p.active >= rows.length) p.active = rows.length - 1;
      var h = '', ks = Object.keys(sups), kt = Object.keys(types);
      if (ks.length > 1 || kt.length > 1) {
        h += '<div class="mp-chips">';
        if (kt.length > 1) { h += '<button type="button" class="mp-chip' + (!p.type ? ' on' : '') + '" data-mp-type="">' + L('Visi tipai', 'All types') + '</button>'; kt.forEach(function (t) { h += '<button type="button" class="mp-chip' + (p.type === t ? ' on' : '') + '" data-mp-type="' + esc(t) + '">' + esc(L.apply(null, TYPE[t] || [t, t])) + '<i>' + types[t] + '</i></button>'; }); }
        if (ks.length > 1) { h += '<button type="button" class="mp-chip' + (!p.sup ? ' on' : '') + '" data-mp-sup="">' + L('Visi tiekėjai', 'All suppliers') + '</button>'; ks.sort().forEach(function (s) { h += '<button type="button" class="mp-chip' + (p.sup === s ? ' on' : '') + '" data-mp-sup="' + esc(s) + '">' + esc(s) + '<i>' + sups[s] + '</i></button>'; }); }
        h += '</div>';
      }
      h += '<div class="mp-list">';
      rows.forEach(function (r, i) {
        var on = i === p.active ? ' on' : '';
        if (r.action) { h += '<div class="mp-row mp-act' + on + '" role="option" data-mp-i="' + i + '"><div class="mp-tx"><b>' + esc(r.action.label) + '</b>' + (r.action.sub ? '<small>' + esc(r.action.sub) + '</small>' : '') + '</div></div>'; return; }
        if (r.text != null) { h += '<div class="mp-row mp-warn' + on + '" role="option" data-mp-i="' + i + '"><div class="mp-tx"><b>⚠ ' + L('Palikti „', 'Keep "') + esc(r.text) + L('“ — nėra kainyne', '" — not in the price list') + '</b><small>' + esc(opts.freeNote || L('Kaina nebus žinoma — bus skaičiuojama numatytoji', 'No known price — the default price is used')) + '</small></div></div>'; return; }
        if (r.local) { var o = r.local; h += '<div class="mp-row' + on + '" role="option" data-mp-i="' + i + '"><div class="mp-tx"><b>' + hilite(o.label, q) + '</b>' + (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</div>' + (o.price ? '<span class="mp-pr">' + o.price + '</span>' : '') + '<span class="mp-bd ' + (key(o.label) === cur ? 'cur' : 'own') + '">' + esc(o.badge || L('naudojama', 'in use')) + '</span></div>'; return; }
        var it = r.item, sub = [it.code, it.supplier, it.t != null ? fmtN(it.t) + ' mm' : '', it.L > 0 && it.W > 0 ? it.L + '×' + it.W : it.W > 0 ? it.W + ' mm' : '', it.use && it.use !== 'other' ? ({ front: L('fasadas', 'front'), carcass: L('karkasas', 'carcass'), back: L('nugara', 'back'), drawer: L('stalčiai', 'drawers'), top: '' })[it.use] : ''].filter(Boolean).join(' · ');
        h += '<div class="mp-row' + on + '" role="option" data-mp-i="' + i + '"><div class="mp-tx"><b>' + hilite(it.name, q) + '</b><small>' + esc(sub) + (it.note ? ' · ' + esc(it.note) : '') + '</small></div>' + (opts.price && it.net != null ? '<span class="mp-pr">' + priceHtml(it, L) + '</span>' : '') + (key(it.name) === cur ? '<span class="mp-bd cur">' + L('dabar', 'now') + '</span>' : '') + '</div>';
      });
      if (!rows.length) h += '<div class="mp-empty">' + (C.items.length || !C.loaded ? (q ? L('Nieko nerasta pagal „', 'Nothing matches "') + esc(q) + L('“. Pabandykite kitą žodį ar kodą.', '". Try another word or code.') : L('Kraunama…', 'Loading…')) : L('Kainynas šioje naršyklėje dar neįkeltas — importuokite jį (⤓ Importuoti kainyną).', 'No price list in this browser yet — import it (⤓ Import price list).')) + '</div>';
      h += '</div><div class="mp-ft"><span>' + (q || p.sup || p.type ? hits.length.toLocaleString('lt-LT') + L(' rasta', ' found') : list.length.toLocaleString('lt-LT') + L(' kainyne', ' in the list')) + (hits.length > MAX ? L(' · rodoma ', ' · showing ') + MAX + L(' — rašykite toliau', ' — keep typing') : '') + '</span><span>' + L('↑↓ Enter · Esc', '↑↓ Enter · Esc') + '</span></div>';
      var sc = el.querySelector('.mp-list'), top = sc ? sc.scrollTop : 0;
      el.innerHTML = h; p.place();
      var nl = el.querySelector('.mp-list'); if (nl && !p.typedNow) nl.scrollTop = top; p.typedNow = false;
      var a = el.querySelector('.mp-row.on'); if (a) a.scrollIntoView({ block: 'nearest' });
    }
    p.draw = draw;
    function choose(i) {
      var r = p.rows[i]; if (!r) return;
      var sel = r.item ? { item: r.item } : r.local ? { local: r.local } : r.action ? { action: r.action } : { text: r.text };
      close(true);
      try { if (opts.onPick) opts.onPick(sel, input); } catch (e) { console.error('[matpick]', e); }
    }
    p.choose = choose;
    p.onInput = function () { if (P !== p) return; p.typed = true; p.active = 0; p.typedNow = true; draw(); };   // Enter takes the first row: the best match
    p.onKey = function (e) {
      if (P !== p) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); p.active = Math.max(0, Math.min(p.rows.length - 1, p.active + (e.key === 'ArrowDown' ? 1 : -1))); draw(); }
      else if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        if (p.active >= 0) choose(p.active);
        else if (opts.free) { var t = input.value.trim(), ex = t && p.rows.filter(function (r) { return r.item && key(r.item.name) === key(t) || r.local && key(r.local.label) === key(t); })[0]; if (ex) choose(p.rows.indexOf(ex)); else if (t) choose(p.rows.length - 1); else close(true); }
        else if (p.rows.length) choose(0);
      }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (opts.free) { input.value = p.start; input.dispatchEvent(new Event('input', { bubbles: true })); } close(); }
      else if (e.key === 'Tab') close();
    };
    p.onBlur = function () { setTimeout(function () { if (P === p && document.activeElement !== input) { close(true); settle(p, input); } }, 160); };
    input.addEventListener('input', p.onInput); input.addEventListener('keydown', p.onKey); input.addEventListener('blur', p.onBlur);
    p.detach = function () { input.removeEventListener('input', p.onInput); input.removeEventListener('keydown', p.onKey); input.removeEventListener('blur', p.onBlur); unsub(); };
    try { input.select(); } catch (e) {}   // typing replaces the name; Esc brings it back
    var keepSel = function (e) { e.preventDefault(); input.removeEventListener('mouseup', keepSel); };   // the click that opened it would put the caret back
    input.addEventListener('mouseup', keepSel); setTimeout(function () { input.removeEventListener('mouseup', keepSel); }, 600);
    draw();
  }
  /* leaving a field without a pick: a name typed exactly as in the list is taken; anything else goes back to what was
     there — half a word never becomes a material by accident (a new name is kept only with its ⚠ row or Enter) */
  function settle(p, input) {
    var opts = p.opts;
    if (!opts.free) { if (opts.label) { var l = opts.label(); if (l != null) input.value = l; } return; }
    var t = input.value.trim(); if (t === p.start.trim()) return;
    var ex = C.items.filter(function (it) { return (!opts.filter || opts.filter(it)) && key(it.name) === key(t); })[0], lo = !ex && (opts.local ? opts.local() || [] : []).filter(function (o) { return key(o.label) === key(t); })[0];
    if (ex || lo) { if (opts.onPick) opts.onPick(ex ? { item: ex } : { local: lo }, input); return; }
    input.value = p.start; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function priceHtml(it, L) {
    var a = m2(it), u = it.unit;
    if (it.type === 'edge' || u === 'm' && a == null) return money(it.net) + '<small> /m</small>' + (it.disc ? '<small><br>−' + fmtN(it.disc) + ' %</small>' : '');
    if (a != null) return money(a) + '<small> /m²</small>' + (u === 'sheet' ? '<small><br>' + money(it.net) + L(' /lakšt.', ' /sheet') + '</small>' : u === 'm' ? '<small><br>' + money(it.net) + ' /m</small>' : it.disc ? '<small><br>−' + fmtN(it.disc) + ' %</small>' : '');
    return money(it.net) + '<small> /' + esc(it.unitLabel || u) + '</small>';
  }
  function bind(match, optsFor) {
    var test = typeof match === 'function' ? match : function (el) { return el.matches && el.matches(match); };
    var go = function (e) { var el = e.target; if (!el || el.tagName !== 'INPUT' || !test(el) || el.disabled || el.readOnly) return; if (P && P.input === el) return; var o = optsFor(el); if (o) { o.__for = optsFor; open(el, o); } };
    document.addEventListener('focusin', go, true);
    document.addEventListener('click', function (e) { if (document.activeElement === e.target) go(e); }, true);
  }
  /* a field the app re-renders under the open dropdown: it closes with it */
  /* … unless the app drew the same field again (same id, focus given back): the dropdown moves to the new one */
  if (typeof MutationObserver !== 'undefined') new MutationObserver(function () {
    if (!P || document.body.contains(P.input)) return;
    var old = P, id = old.input.id, nu = id && document.getElementById(id);
    close(true);
    if (nu && nu.tagName === 'INPUT') setTimeout(function () {
      if (P) return;
      if (document.activeElement !== nu) { settle(old, nu); return; }
      var o = old.opts.__for ? old.opts.__for(nu) : old.opts; if (!o) return;
      if (old.opts.__for) o.__for = old.opts.__for;
      open(nu, o); if (P) { P.start = old.start; P.sup = old.sup; P.type = old.type; if (old.typed) { P.typed = true; P.draw(); } }
    }, 0);
  }).observe(document.documentElement, { childList: true, subtree: true });

  root.MatPick = {
    ready: load, refresh: refresh, store: store, find: find, m2: m2, perM: perM, money: money, key: key,
    items: function () { return C.items; }, info: function () { return { count: C.items.length, at: C.at, by: C.by, prices: C.prices, src: C.src, loaded: C.loaded }; },
    open: open, close: function () { close(); }, bind: bind, search: function (q, f) { return search(f ? C.items.filter(f) : C.items, q); },
    onChange: function (f) { C.subs.push(f); }, strip: strip, ROW_N: ROW_N
  };
  if (typeof document !== 'undefined') setTimeout(load, 300);
})(typeof window !== 'undefined' ? window : this);
