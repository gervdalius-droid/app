/* =====================================================================
   Dėdės Baldai · KAINYNAS — one price-list template, one import form, every app
   ---------------------------------------------------------------------
   The template: /hub/shared/kainynas/Kainynas_sablonas.xlsx (tools/make-kainynas-template.py)
   — sheet "Medžiagos" (boards, edge banding, worktops…) and sheet "Furnitūra" (own hardware).
   The column NAMES are the contract; the header row is found by them, so title rows may change
   and English names work too. Rows whose Pastabos start with "PAVYZDYS" are examples.

   Every app opens the same form:
       Kainynas.open({
         app: 'offer',                       // offer | builder | nesting | shopflow (for the texts)
         uses: { mat: true, hw: true },      // which sheets this app takes
         where: 'Medžiagų kainoraščiai ir furnitūros kainos',   // one line: what changes here
         exists(item) → bool                 // already in this app? (Nauja / Atnaujinama in the preview)
         apply(cat) → {added, updated, skipped, note} | Promise   // put it into the app
       })
   cat = { v, at, by, file, materials:[item], hardware:[item] }; an item:
       { kind:'mat'|'hw', code, name, type:'board'|'edge'|'top'|'other', use:'carcass'|'front'|'back'|'drawer'|'top'|'other'|'',
         t, L, W, grain:true|false|null, unit:'m2'|'sheet'|'m'|'pcs'|'set'|'pair', unitLabel, price, disc, net, netM2,
         group:'hinge'|'drawer'|'runner'|'lift'|'legs'|'handle'|'fix'|'light'|'other', supplier, brand, note }
     net = price less the discount, per unit; netM2 = a board's net €/m² (a sheet price over its area).

   The shared price list ("bendras kainynas"): what a manager imports is merged into the
   workspaces row 'dedes-kainynas' (area 'kainynas', managers only — db/workshop/0020_kainynas.sql),
   and every app can take it from there with one button, no file. Workshop accounts cannot read it.

   No libraries: .xlsx is read here (zip + XML, DecompressionStream), .csv too.
   ===================================================================== */
(function (root) {
  'use strict';
  if (root.Kainynas) return;
  var ROW = 'dedes-kainynas', ROW_N = 'dedes-medziagos';
  var TEMPLATE = '/hub/shared/kainynas/Kainynas_sablonas.xlsx';

  /* ------------------------------------------------------------ helpers */
  var fold = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var key = function (s) { return fold(s).replace(/\s+/g, ' ').trim(); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    var s = String(v == null ? '' : v).replace(/\s| |€|eur/gi, '');
    if (!s) return NaN;
    if (/,\d{1,3}$/.test(s) && s.indexOf('.') >= 0 && s.lastIndexOf('.') < s.lastIndexOf(',')) s = s.replace(/\./g, '');   // 1.234,50
    s = s.replace(',', '.').replace(/%$/, '');
    var n = parseFloat(s); return isFinite(n) ? n : NaN;
  };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var r4 = function (v) { return Math.round(v * 10000) / 10000; };

  /* ------------------------------------------------------------ .xlsx / .csv reading */
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('NOINFLATE'));
    var ds = new DecompressionStream('deflate-raw');
    return new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function unzip(buf) {
    var b = new Uint8Array(buf), eocd = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('NOTZIP');
    var n = u16(b, eocd + 10), p = u32(b, eocd + 16), files = {}, dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) break;
      var method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
      var name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      var start = off + 30 + u16(b, off + 26) + u16(b, off + 28);
      files[name] = { method: method, data: b.subarray(start, start + csize) };
      p += 46 + nl + xl + cl;
    }
    return {
      has: function (name) { return !!files[name]; },
      text: function (name) {
        var f = files[name]; if (!f) return Promise.resolve(null);
        return (f.method === 0 ? Promise.resolve(f.data) : inflate(f.data)).then(function (x) { return new TextDecoder().decode(x); });
      }
    };
  }
  function xml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
  function tags(node, name) { return node.getElementsByTagNameNS('*', name); }
  function colIndex(ref) { var m = /^([A-Z]+)/.exec(ref || ''), n = 0; if (!m) return -1; for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return n - 1; }
  function readXlsx(buf) {
    var z = unzip(buf);
    return Promise.all([z.text('xl/workbook.xml'), z.text('xl/_rels/workbook.xml.rels'), z.text('xl/sharedStrings.xml')]).then(function (t) {
      if (!t[0]) throw new Error('NOTXLSX');
      var wb = xml(t[0]), rels = {}, ss = [];
      if (t[1]) Array.prototype.forEach.call(tags(xml(t[1]), 'Relationship'), function (r) { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
      if (t[2]) Array.prototype.forEach.call(tags(xml(t[2]), 'si'), function (si) { ss.push(Array.prototype.map.call(tags(si, 't'), function (x) { return x.textContent; }).join('')); });
      var sheets = Array.prototype.map.call(tags(wb, 'sheet'), function (s) {
        var rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        var tg = rels[rid] || ''; tg = tg.replace(/^\//, ''); if (tg.indexOf('xl/') !== 0) tg = 'xl/' + tg;
        return { name: s.getAttribute('name'), path: tg, hidden: (s.getAttribute('state') || '') !== '' && s.getAttribute('state') !== 'visible' };
      }).filter(function (s) { return !s.hidden; });
      return Promise.all(sheets.map(function (s) { return z.text(s.path); })).then(function (xs) {
        return sheets.map(function (s, i) {
          var rows = [];
          if (xs[i]) Array.prototype.forEach.call(tags(xml(xs[i]), 'row'), function (row) {
            var ri = (+row.getAttribute('r') || rows.length + 1) - 1, out = [];
            Array.prototype.forEach.call(tags(row, 'c'), function (c, ci) {
              var ix = colIndex(c.getAttribute('r')); if (ix < 0) ix = ci;
              var tp = c.getAttribute('t'), v = tags(c, 'v')[0], val;
              if (tp === 's') val = v ? ss[+v.textContent] : '';
              else if (tp === 'inlineStr') val = Array.prototype.map.call(tags(c, 't'), function (x) { return x.textContent; }).join('');
              else if (tp === 'b') val = v && v.textContent === '1';
              else if (tp === 'str' || tp === 'e') val = v ? v.textContent : '';
              else val = v ? (isFinite(+v.textContent) ? +v.textContent : v.textContent) : '';
              out[ix] = val;
            });
            rows[ri] = out;
          });
          for (var k = 0; k < rows.length; k++) if (!rows[k]) rows[k] = [];
          return { name: s.name, rows: rows };
        });
      });
    });
  }
  function readCsv(text) {
    text = text.replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '', d = ';';
    [';', '\t', ','].some(function (c) { if (first.split(c).length > 2) { d = c; return true; } });
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === d) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return [{ name: 'CSV', rows: rows }];
  }
  function readFile(file) {
    var isCsv = /\.(csv|txt|tsv)$/i.test(file.name);
    return (isCsv ? file.text().then(readCsv) : file.arrayBuffer().then(readXlsx)).catch(function (e) {
      var m = String(e && e.message || e);
      if (m === 'NOINFLATE') throw new Error(T('Ši naršyklė neperskaito .xlsx — išsaugokite lapą kaip CSV ir įkelkite jį', 'This browser cannot read .xlsx — save the sheet as CSV and load that'));
      if (m === 'NOTZIP' || m === 'NOTXLSX') throw new Error(T('Tai ne .xlsx failas. Naudokite šabloną (.xlsx) arba CSV.', 'Not an .xlsx file. Use the template (.xlsx) or CSV.'));
      throw e;
    });
  }

  /* ------------------------------------------------------------ columns and values */
  var COLS = [
    ['code', /^(kodas|kodai|code|sku|artikulas|art\.?|art nr|prekes kodas)$/],
    ['name', /^(pavadinimas|name|medziaga|preke|aprasymas|description)$/],
    ['type', /^(tipas|type|rusis)$/],
    ['group', /^(grupe|group|kategorija|category)$/],
    ['use', /^(paskirtis|use|purpose)$/],
    ['t', /^(storis|thickness|t)$/],
    ['L', /^(ilgis|length|lapo ilgis|lakšto ilgis|lakSto ilgis|l)$/],
    ['W', /^(plotis|width|lapo plotis|w)$/],
    ['grain', /^(teksturos kryptis|tekstura|kryptis|grain|pluostas)$/],
    ['unit', /^(mato vnt|mato vienetas|vnt|unit|mv)$/],
    ['price', /^(kaina|kaina be pvm|price|kaina eur|price eur|kaina be pvm eur)$/],
    ['disc', /^(nuolaida|discount|nuol)$/],
    ['supplier', /^(tiekejas|supplier|tiekejai)$/],
    ['brand', /^(gamintojas|brand|manufacturer|gamintojas dekoras)$/],
    ['note', /^(pastabos|pastaba|note|notes|komentaras)$/]
  ];
  function headKey(h) {
    var s = fold(h).replace(/\*/g, '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/,\s*(mm|€|eur|%|proc\.?)$/, '').replace(/[\s.,:;]+$/, '').trim();
    for (var i = 0; i < COLS.length; i++) if (COLS[i][1].test(s)) return COLS[i][0];
    return null;
  }
  function findHeader(rows) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var map = {}, hits = 0;
      (rows[i] || []).forEach(function (h, j) { var k = headKey(h); if (k && map[k] == null) { map[k] = j; hits++; } });
      if (map.name != null && (map.price != null || hits >= 3)) return { at: i, map: map };
    }
    return null;
  }
  var TYPE = function (s) { var f = fold(s); if (!f) return ''; if (/^plok|board|lmdp|mdf|hdf|fanera|plyw/.test(f)) return 'board'; if (/^briaun|edge|abs|pvc/.test(f)) return 'edge'; if (/^stalvir|worktop|top$/.test(f)) return 'top'; return 'other'; };
  var USE = function (s) { var f = fold(s); if (!f) return ''; if (/^fasad|front|facade/.test(f)) return 'front'; if (/^karkas|carcass|korpus/.test(f)) return 'carcass'; if (/^nugar|back/.test(f)) return 'back'; if (/^stalc|drawer/.test(f)) return 'drawer'; if (/^stalvir|worktop/.test(f)) return 'top'; return 'other'; };
  var UNIT = function (s) {
    var f = fold(s).replace(/\s+/g, '').replace('²', '2');
    if (!f) return '';
    if (/^(m2|kv\.?m|kvm|sqm|m\^2)$/.test(f)) return 'm2';
    if (/^(lakst|lap|sheet|lak|plokst)/.test(f)) return 'sheet';
    if (/^(m|bm|tm|m\.|metr|lm)$/.test(f)) return 'm';
    if (/^(kompl|kmpl|set|kpl)/.test(f)) return 'set';
    if (/^(pora|pair|por)/.test(f)) return 'pair';
    if (/^(vnt|pcs|pc|unit|vienet)/.test(f)) return 'pcs';
    return null;
  };
  var UNIT_LABEL = { m2: 'm²', sheet: 'lakštas', m: 'm', pcs: 'vnt', set: 'kompl.', pair: 'pora' };
  var GROUP = function (s) {
    var f = fold(s); if (!f) return '';
    if (/^lanks|hinge|vyr/.test(f)) return 'hinge'; if (/^stalciu sist|drawer|tandem|merivo|legrabox/.test(f)) return 'drawer'; if (/^begel|runner|slide/.test(f)) return 'runner';
    if (/^pakel|lift|aventos/.test(f)) return 'lift'; if (/^koj|leg/.test(f)) return 'legs'; if (/^rank|handle/.test(f)) return 'handle';
    if (/^tvirt|fix|fasten|konfirm|varzt/.test(f)) return 'fix'; if (/^apsviet|light|led/.test(f)) return 'light'; return 'other';
  };
  var YES = function (v) { if (v === true || v === false) return v; var f = fold(v); if (!f) return null; if (/^(taip|yes|y|1|t|true|x|\+)$/.test(f)) return true; if (/^(ne|no|n|0|false|-)$/.test(f)) return false; return null; };

  /* sheet rows → items, with errors and warnings by row */
  function parseSheets(sheets) {
    var out = { materials: [], hardware: [], errors: [], warnings: [], sheets: [] };
    sheets.forEach(function (sh) {
      var h = findHeader(sh.rows); if (!h) return;
      var nm = fold(sh.name), kind = /furnit|hardware|fitting|apkaust/.test(nm) ? 'hw' : /medziag|material|plokst|board/.test(nm) ? 'mat' : (h.map.group != null && h.map.type == null ? 'hw' : 'mat');
      out.sheets.push({ name: sh.name, kind: kind });
      var seen = {};
      for (var r = h.at + 1; r < sh.rows.length; r++) {
        var row = sh.rows[r] || [], g = function (k) { var j = h.map[k]; return j == null ? '' : row[j]; };
        var gs = function (k) { var v = g(k); return v == null ? '' : String(v).trim(); };
        var name = gs('name'), note = gs('note'), where = sh.name + ' ' + (r + 1);
        if (!name && !gs('code') && !gs('price')) continue;
        if (/^pavyzdys|^example/i.test(fold(note))) continue;
        var err = [], warn = [];
        if (!name) err.push(T('nėra pavadinimo', 'no name'));
        var price = num(g('price')), disc = num(g('disc'));
        if (!isFinite(price)) err.push(gs('price') ? T('kaina ne skaičius („' + gs('price') + '“)', 'price is not a number ("' + gs('price') + '")') : T('nėra kainos', 'no price'));
        else if (price < 0) err.push(T('kaina mažesnė už 0', 'negative price'));
        if (!isFinite(disc)) disc = 0; if (disc > 0 && disc < 1 && /\d[.,]\d/.test(gs('disc')) && !/%/.test(gs('disc'))) disc = disc * 100;   // 0,1 meant as 10 %
        if (disc < 0 || disc >= 100) { warn.push(T('nuolaida ne 0–99 % — neįskaičiuota', 'discount not 0–99 % — ignored')); disc = 0; }
        var unitRaw = gs('unit'), unit = UNIT(unitRaw);
        var it = { kind: kind, code: gs('code'), name: name, supplier: gs('supplier'), brand: gs('brand'), note: note, price: isFinite(price) ? r4(price) : 0, disc: r2(disc), src: where };
        if (kind === 'mat') {
          it.type = TYPE(gs('type'));
          it.use = USE(gs('use'));
          var t = num(g('t')), L = num(g('L')), W = num(g('W'));
          it.t = isFinite(t) ? t : null; it.L = isFinite(L) ? L : null; it.W = isFinite(W) ? W : null;
          it.grain = YES(g('grain'));
          if (unit === null) err.push(T('nežinomas mato vnt. „' + unitRaw + '“ (m² / lakštas / m / vnt)', 'unknown unit "' + unitRaw + '" (m² / sheet / m / pcs)'));
          if (!unit && unitRaw === '') { unit = it.type === 'edge' || it.type === 'top' ? 'm' : 'm2'; warn.push(T('nėra mato vnt. — laikoma ' + UNIT_LABEL[unit], 'no unit — taken as ' + UNIT_LABEL[unit])); }
          if (!it.type) { it.type = unit === 'm' && (it.W == null || it.W < 100) ? 'edge' : unit === 'm2' || unit === 'sheet' ? 'board' : 'other'; warn.push(T('nėra tipo — laikoma ' + TYPE_LT[it.type], 'no type — taken as ' + it.type)); }
          if (unit === 'sheet' && !(it.L > 0 && it.W > 0)) { warn.push(T('lakšto kaina be Ilgio × Pločio — m² kaina skaičiuojama iš 2800 × 2070', 'sheet price with no size — m² price from 2800 × 2070')); it.L = it.L > 0 ? it.L : 2800; it.W = it.W > 0 ? it.W : 2070; }
        } else {
          it.group = GROUP(gs('group')) || 'other';
          if (unit === null) err.push(T('nežinomas mato vnt. „' + unitRaw + '“ (vnt / kompl. / m / pora)', 'unknown unit "' + unitRaw + '" (pcs / set / m / pair)'));
          if (!unit && unitRaw === '') unit = 'pcs';
        }
        it.unit = unit || 'pcs'; it.unitLabel = UNIT_LABEL[it.unit];
        it.net = r4(it.price * (100 - it.disc) / 100);
        if (kind === 'mat') it.netM2 = it.unit === 'm2' ? it.net : it.unit === 'sheet' ? r4(it.net / (it.L * it.W / 1e6)) : null;
        if (err.length) { out.errors.push({ src: where, name: name, msgs: err }); continue; }
        var dk = kind + '|' + (it.code ? 'c:' + key(it.code) : 'n:' + key(it.name));
        if (seen[dk] != null) { warn.push(T('kartojasi faile (' + seen[dk] + ') — imama ši eilutė', 'repeated in the file (' + seen[dk] + ') — this row is taken')); var list = kind === 'hw' ? out.hardware : out.materials; for (var q = list.length - 1; q >= 0; q--) if (list[q]._dk === dk) { list.splice(q, 1); break; } }
        seen[dk] = where; it._dk = dk;
        if (warn.length) out.warnings.push({ src: where, name: name, msgs: warn });
        (kind === 'hw' ? out.hardware : out.materials).push(it);
      }
    });
    out.materials.forEach(function (x) { delete x._dk; }); out.hardware.forEach(function (x) { delete x._dk; });
    return out;
  }
  var TYPE_LT = { board: 'plokštė', edge: 'briauna', top: 'stalviršis', other: 'kita' };

  /* ------------------------------------------------------------ matching and merging */
  function same(a, b) {
    if (a.code && b.code) return key(a.code) === key(b.code);
    return key(a.name) === key(b.name);
  }
  function find(list, it) {
    list = list || [];
    var byCode = it.code ? list.filter(function (x) { return x.code && key(x.code) === key(it.code); })[0] : null;
    return byCode || list.filter(function (x) { return key(x.name) === key(it.name); })[0] || null;
  }
  /* add over base: matched by code (both have one) or else by name; indexed, so 7 000 rows take milliseconds.
     replace: a supplier in the new list loses its old rows that the new list no longer has (discontinued, renamed) */
  function merge(base, add, opts) {
    var out = { v: 1, materials: [], hardware: [] }, removed = 0;
    ['materials', 'hardware'].forEach(function (k) {
      var list = (base && base[k] || []).slice(), inc = add && add[k] || [], bc = new Map(), bn = new Map(), touched = new Set();
      var idx = function (x, i) { if (x.code) { var c = key(x.code); if (!bc.has(c)) bc.set(c, i); } var n = key(x.name); if (!bn.has(n)) bn.set(n, i); };
      list.forEach(idx);
      inc.forEach(function (it) {
        var i = it.code ? bc.get(key(it.code)) : undefined;
        if (i == null) { var j = bn.get(key(it.name)); if (j != null && (!it.code || !list[j].code)) i = j; }
        if (i != null && !touched.has(i)) { list[i] = it; touched.add(i); }
        else { list.push(it); touched.add(list.length - 1); idx(it, list.length - 1); }
      });
      if (opts && opts.replace) {
        var sup = new Set(); inc.forEach(function (it) { if (it.supplier) sup.add(key(it.supplier)); });
        if (sup.size) list = list.filter(function (x, i) { if (touched.has(i) || !x.supplier || !sup.has(key(x.supplier))) return true; removed++; return false; });
      }
      out[k] = list;
    });
    out.removed = removed;
    return out;
  }
  var NOPRICE = { price: 1, disc: 1, net: 1, netM2: 1, src: 1 };
  function noPrices(list) { return (list || []).map(function (it) { var o = {}; Object.keys(it).forEach(function (k) { if (!NOPRICE[k] && k[0] !== '_' && it[k] != null && it[k] !== '') o[k] = it[k]; }); return o; }); }

  /* ------------------------------------------------------------ the shared price list in the cloud */
  var WA = function () { return root.WorkshopAuth && typeof root.WorkshopAuth.rest === 'function' ? root.WorkshopAuth : null; };
  var cloud = {
    can: function () { var w = WA(); try { return !!(w && (!w.signedIn || w.signedIn())); } catch (e) { return false; } },
    get: function () {
      var w = WA(); if (!w) return Promise.resolve(null);
      return w.rest('workspaces?id=eq.' + ROW + '&select=data,updated_at,updated_by').then(function (rows) {
        var r = rows && rows[0]; if (!r || !r.data) return null;
        var d = r.data; d.updatedAt = r.updated_at; d.updatedBy = r.updated_by; return d;
      });
    },
    put: function (cat, who, opts) {
      var w = WA(); if (!w) return Promise.reject(new Error('no-cloud'));
      var whoP = who ? Promise.resolve(who) : (typeof w.me === 'function' ? Promise.resolve(w.me()).then(function (m) { return (m && (m.display_name || m.name)) || ''; }, function () { return ''; }) : Promise.resolve(''));
      return whoP.then(function (nm) { who = nm; return cloud.get(); }).catch(function () { return null; }).then(function (cur) {
        var m = merge(cur, cat, opts); m.at = Date.now(); m.by = who || ''; m.file = cat.file || '';
        var removed = m.removed; delete m.removed;
        var post = function (id, data) { return w.rest('workspaces', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ id: id, data: data, updated_at: new Date().toISOString(), updated_by: who || null }) }); };
        return post(ROW, m).then(function () {
          // the same list without prices, for the workshop accounts' material fields (db/workshop/0021_medziagos.sql)
          return post(ROW_N, { v: 1, at: m.at, by: m.by, materials: noPrices(m.materials), hardware: noPrices(m.hardware) }).catch(function (e) { console.warn('[kainynas] materials list', e); });
        }).then(function () { m.removed = removed; return m; });
      });
    }
  };

  /* ------------------------------------------------------------ the form */
  var LANG = 'lt';
  function T(lt, en) { return LANG === 'en' ? en : lt; }
  var CSS = '\
.kn-back{position:fixed;inset:0;z-index:2147483000;background:rgba(18,20,19,.45);display:flex;align-items:center;justify-content:center;padding:16px;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d1d1f}\
.kn{background:#fff;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.3);width:min(980px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden}\
.kn *{box-sizing:border-box}\
.kn-hd{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid #e8e6e1}\
.kn-hd h2{margin:0;font-size:18px;font-weight:700;flex:1}.kn-hd small{display:block;font-size:12.5px;font-weight:400;color:#6e6e73;margin-top:2px}\
.kn-x{width:40px;height:40px;border:0;border-radius:10px;background:#f2f1ee;cursor:pointer;font-size:20px;line-height:1;color:#1d1d1f}\
.kn-bd{padding:16px 20px;overflow:auto;flex:1}\
.kn-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}\
.kn-card{border:1px solid #e8e6e1;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;background:#fbfaf8}\
.kn-card b{font-size:14px}.kn-card p{margin:0;color:#6e6e73;font-size:13px}\
.kn-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px;border-radius:10px;border:1px solid #d9d6cf;background:#fff;color:#1d1d1f;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}\
.kn-btn.pri{background:#c46218;border-color:#c46218;color:#fff}.kn-btn:disabled{opacity:.5;cursor:default}\
.kn-drop{border:2px dashed #d9d6cf;border-radius:12px;padding:16px;text-align:center;cursor:pointer;color:#6e6e73;background:#fff}.kn-drop.on{border-color:#c46218;background:#fff7ef}\
.kn-sum{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 10px}\
.kn-chip{padding:6px 10px;border-radius:999px;background:#f2f1ee;font-size:13px}.kn-chip.ok{background:#e8f4ec;color:#1e6b3a}.kn-chip.err{background:#fdecec;color:#9b1c1c}.kn-chip.warn{background:#fff4e0;color:#8a4d00}\
.kn-tabs{display:flex;gap:4px;border-bottom:1px solid #e8e6e1;margin-bottom:8px}\
.kn-tab{border:0;background:none;padding:8px 12px;font:inherit;font-weight:600;color:#6e6e73;cursor:pointer;border-bottom:2px solid transparent}.kn-tab.on{color:#1d1d1f;border-color:#c46218}\
.kn-tw{overflow:auto;max-height:42vh;border:1px solid #e8e6e1;border-radius:10px}\
.kn table{border-collapse:collapse;width:100%;font-size:13px}.kn th{position:sticky;top:0;background:#f6f5f1;text-align:left;font-weight:600;padding:7px 8px;white-space:nowrap;border-bottom:1px solid #e8e6e1}\
.kn td{padding:6px 8px;border-bottom:1px solid #f0eee9;vertical-align:top}.kn td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}\
.kn-st{display:inline-block;padding:2px 7px;border-radius:6px;font-size:11.5px;font-weight:700;white-space:nowrap}.kn-st.new{background:#e8f4ec;color:#1e6b3a}.kn-st.upd{background:#eaf1fb;color:#1b4f8f}.kn-st.err{background:#fdecec;color:#9b1c1c}.kn-st.warn{background:#fff4e0;color:#8a4d00}\
.kn-msgs{margin:0;padding-left:18px;color:#6e6e73;font-size:12.5px}\
.kn-ft{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 20px;border-top:1px solid #e8e6e1;background:#fbfaf8}\
.kn-ft label{display:flex;align-items:center;gap:8px;font-size:13.5px;flex:1;min-width:220px}.kn-ft input{width:18px;height:18px}\
.kn-res{margin-top:12px;padding:12px 14px;border-radius:10px;background:#e8f4ec;color:#1e6b3a;font-size:14px}.kn-res.err{background:#fdecec;color:#9b1c1c}.kn-res.warn{background:#fff4e0;color:#8a4d00}\
.kn-muted{color:#6e6e73;font-size:12.5px}\
@media (max-width:640px){.kn-back{padding:0}.kn{border-radius:0;max-height:100vh;height:100%}}';
  function css() { if (document.getElementById('kn-css')) return; var s = document.createElement('style'); s.id = 'kn-css'; s.textContent = CSS; document.head.appendChild(s); }

  function open(opts) {
    opts = opts || {};
    LANG = opts.lang === 'en' || (!opts.lang && /^en/i.test(document.documentElement.lang || '')) ? 'en' : 'lt';
    css();
    var uses = opts.uses || { mat: true, hw: true }, canCloud = opts.cloud !== false && cloud.can();
    var st = { parsed: null, file: '', tab: uses.mat ? 'mat' : 'hw', shared: null, busy: false, done: null };
    var back = document.createElement('div'); back.className = 'kn-back';
    back.innerHTML = '<div class="kn" role="dialog" aria-modal="true" aria-label="' + esc(T('Kainyno importas', 'Price list import')) + '"></div>';
    var box = back.firstChild;
    document.body.appendChild(back);
    var close = function () { document.removeEventListener('keydown', onKey, true); if (back.parentNode) back.parentNode.removeChild(back); if (opts.onClose) opts.onClose(st.done); };
    var onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });

    var exists = function (it) { try { return opts.exists ? !!opts.exists(it) : null; } catch (e) { return null; } };
    var take = function (p) { return { materials: uses.mat ? p.materials : [], hardware: uses.hw ? p.hardware : [] }; };

    function rowsHtml(list, kind) {
      if (!list.length) return '<div class="kn-muted" style="padding:14px">' + T('Šiame lape importuojamų eilučių nėra.', 'Nothing to import on this sheet.') + '</div>';
      var head = kind === 'mat'
        ? ['', T('Kodas', 'Code'), T('Pavadinimas', 'Name'), T('Tipas', 'Type'), T('Storis', 'Thick.'), T('Lakštas', 'Sheet'), T('Kaina', 'Price'), T('Nuol.', 'Disc.'), T('Grynoji', 'Net'), T('Tiekėjas', 'Supplier')]
        : ['', T('Kodas', 'Code'), T('Pavadinimas', 'Name'), T('Grupė', 'Group'), T('Kaina', 'Price'), T('Nuol.', 'Disc.'), T('Grynoji', 'Net'), T('Tiekėjas', 'Supplier')];
      var warnBy = {}; (st.parsed.warnings || []).forEach(function (w) { warnBy[w.src] = w.msgs; });
      return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + list.slice(0, 400).map(function (it) {
        var ex = exists(it), stc = ex === null ? '' : ex ? '<span class="kn-st upd">' + T('Atnaujinama', 'Update') + '</span>' : '<span class="kn-st new" title="' + esc(T('Bus randama rašant medžiagos lauke', 'Found by typing in a material field')) + '">' + T('Paieškai', 'To search') + '</span>';
        var w = warnBy[it.src] ? '<span class="kn-st warn" title="' + esc(warnBy[it.src].join('; ')) + '">!</span>' : '';
        var cells = kind === 'mat'
          ? [esc(it.code), esc(it.name), esc(TYPE_LT[it.type] || it.type) + (it.use ? ' · ' + esc(USE_LT[it.use] || it.use) : ''), it.t != null ? it.t : '', it.L && it.W ? it.L + '×' + it.W : '', money(it.price) + ' / ' + esc(it.unitLabel), it.disc ? it.disc + ' %' : '', it.netM2 != null && it.unit === 'sheet' ? money(it.netM2) + ' / m²' : money(it.net), esc(it.supplier)]
          : [esc(it.code), esc(it.name), esc(GROUP_LT[it.group] || it.group), money(it.price) + ' / ' + esc(it.unitLabel), it.disc ? it.disc + ' %' : '', money(it.net), esc(it.supplier)];
        return '<tr><td>' + stc + w + '</td>' + cells.map(function (c, i) { return '<td' + (i >= (kind === 'mat' ? 3 : 3) && i <= (kind === 'mat' ? 7 : 5) ? ' class="n"' : '') + '>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>' + (list.length > 400 ? '<div class="kn-muted" style="padding:8px">' + T('Rodoma 400 iš ', 'Showing 400 of ') + list.length + '</div>' : '');
    }
    function msgsHtml(list, cls) {
      return '<table><thead><tr><th>' + T('Eilutė', 'Row') + '</th><th>' + T('Pavadinimas', 'Name') + '</th><th>' + T('Kas negerai', 'What is wrong') + '</th></tr></thead><tbody>' + list.map(function (e) {
        return '<tr><td><span class="kn-st ' + cls + '">' + esc(e.src) + '</span></td><td>' + esc(e.name || '—') + '</td><td><ul class="kn-msgs">' + e.msgs.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul></td></tr>';
      }).join('') + '</tbody></table>';
    }
    function count(list) { var n = 0, u = 0; list.forEach(function (it) { var e = exists(it); if (e === true) u++; else if (e === false) n++; }); return { n: n, u: u }; }

    function render() {
      var p = st.parsed, sh = st.shared, h = '';
      h += '<div class="kn-hd"><h2>' + T('Kainyno importas', 'Price list import') + '<small>' + esc(opts.where || '') + '</small></h2><button class="kn-x" data-k="x" aria-label="' + T('Uždaryti', 'Close') + '">✕</button></div><div class="kn-bd">';
      h += '<div class="kn-steps">';
      h += '<div class="kn-card"><b>1. ' + T('Šablonas', 'Template') + '</b><p>' + T('Vienas Excel failas visoms programoms: lapai „Medžiagos“ ir „Furnitūra“.', 'One Excel file for every app: sheets "Medžiagos" and "Furnitūra".') + '</p><a class="kn-btn" href="' + TEMPLATE + '" download="Kainynas_sablonas.xlsx">⤓ ' + T('Atsisiųsti šabloną', 'Download the template') + '</a></div>';
      h += '<div class="kn-card"><b>2. ' + T('Failas', 'File') + '</b><label class="kn-drop" data-k="drop"><input type="file" accept=".xlsx,.csv,.txt" hidden data-k="file">' + (st.file ? '📄 <b>' + esc(st.file) + '</b><br><span>' + T('Kitas failas — spustelėkite', 'Another file — click') + '</span>' : T('Nutempkite .xlsx ar .csv čia arba spustelėkite', 'Drop .xlsx or .csv here or click')) + '</label></div>';
      if (canCloud) {
        h += '<div class="kn-card"><b>' + T('Bendras kainynas', 'Shared price list') + '</b>';
        if (sh === null) h += '<p>' + T('Tikrinama…', 'Checking…') + '</p>';
        else if (sh && sh.err) h += '<p>' + esc(sh.err) + '</p>';
        else if (sh && (sh.materials || []).length + (sh.hardware || []).length) h += '<p>' + T('Atnaujintas ', 'Updated ') + esc(when(sh.at || sh.updatedAt)) + (sh.by ? ' · ' + esc(sh.by) : '') + '<br>' + (sh.materials || []).length + T(' medžiagų, ', ' materials, ') + (sh.hardware || []).length + T(' furnitūros', ' hardware') + '</p><button class="kn-btn" data-k="shared">' + T('Naudoti bendrą kainyną', 'Use the shared list') + '</button>';
        else h += '<p>' + T('Dar tuščias. Importuokite failą — jis taps bendru.', 'Empty yet. Import a file — it becomes the shared one.') + '</p>';
        h += '</div>';
      }
      h += '</div>';
      if (st.error) h += '<div class="kn-res err">' + esc(st.error) + '</div>';
      if (p) {
        var t = take(p), cm = count(t.materials), ch = count(t.hardware);
        h += '<div class="kn-sum">';
        if (uses.mat) h += '<span class="kn-chip">' + T('Medžiagos: ', 'Materials: ') + '<b>' + t.materials.length + '</b>' + (cm.u ? ' · ' + cm.u + T(' jau šioje programoje — kainos atsinaujins', ' already in this app — prices update') : '') + '</span>';
        if (uses.hw) h += '<span class="kn-chip">' + T('Furnitūra: ', 'Hardware: ') + '<b>' + t.hardware.length + '</b>' + (ch.n + ch.u ? ' (' + ch.n + T(' naujų, ', ' new, ') + ch.u + T(' atnaujinamų)', ' to update)') : '') + '</span>';
        if (!uses.mat && p.materials.length) h += '<span class="kn-chip">' + T('Medžiagų šiai programai nereikia: ', 'Materials not used here: ') + p.materials.length + '</span>';
        if (!uses.hw && p.hardware.length) h += '<span class="kn-chip">' + T('Furnitūros šiai programai nereikia: ', 'Hardware not used here: ') + p.hardware.length + '</span>';
        if (p.errors.length) h += '<span class="kn-chip err">' + T('Klaidų: ', 'Errors: ') + p.errors.length + T(' (praleidžiamos)', ' (skipped)') + '</span>';
        if (p.warnings.length) h += '<span class="kn-chip warn">' + T('Įspėjimų: ', 'Warnings: ') + p.warnings.length + '</span>';
        if (!p.sheets.length) h += '<span class="kn-chip err">' + T('Nerasta stulpelio „Pavadinimas“ — ar tai šablonas?', 'No "Pavadinimas" column found — is this the template?') + '</span>';
        h += '</div><div class="kn-tabs" role="tablist">';
        if (uses.mat) h += '<button class="kn-tab ' + (st.tab === 'mat' ? 'on' : '') + '" data-tab="mat">' + T('Medžiagos', 'Materials') + '</button>';
        if (uses.hw) h += '<button class="kn-tab ' + (st.tab === 'hw' ? 'on' : '') + '" data-tab="hw">' + T('Furnitūra', 'Hardware') + '</button>';
        if (p.errors.length) h += '<button class="kn-tab ' + (st.tab === 'err' ? 'on' : '') + '" data-tab="err">' + T('Klaidos', 'Errors') + ' (' + p.errors.length + ')</button>';
        if (p.warnings.length) h += '<button class="kn-tab ' + (st.tab === 'warn' ? 'on' : '') + '" data-tab="warn">' + T('Įspėjimai', 'Warnings') + ' (' + p.warnings.length + ')</button>';
        h += '</div><div class="kn-tw">' + (st.tab === 'err' ? msgsHtml(p.errors, 'err') : st.tab === 'warn' ? msgsHtml(p.warnings, 'warn') : rowsHtml(st.tab === 'hw' ? t.hardware : t.materials, st.tab)) + '</div>';
      }
      if (st.done) h += '<div class="kn-res ' + (st.done.cls || '') + '">' + st.done.html + '</div>';
      h += '</div><div class="kn-ft">';
      var n = p ? take(p).materials.length + take(p).hardware.length : 0;
      if (opts.alt && !st.done) h += '<button class="kn-btn" data-k="alt" style="border-style:dashed">' + esc(opts.alt.label) + '</button>';
      if (p && !p.fromShared && !st.done) {
        h += '<div style="display:flex;flex-direction:column;gap:6px;flex:1;min-width:240px">';
        if (canCloud) h += '<label><input type="checkbox" data-k="tocloud" ' + (st.toCloud !== false ? 'checked' : '') + '> ' + T('Išsaugoti ir bendrame kainyne (kitoms programoms)', 'Also save to the shared price list (for the other apps)') + '</label>';
        h += '<label title="' + esc(T('Pvz. įkėlus naują Termopalo kainoraštį, senos Termopalo prekės, kurių jame nebėra, išmetamos iš sąrašo. Kitų tiekėjų prekės lieka.', 'E.g. a new Termopalas list removes the old Termopalas rows it no longer has. Other suppliers stay.')) + '"><input type="checkbox" data-k="replace" ' + (st.replace !== false ? 'checked' : '') + '> ' + T('Šių tiekėjų prekes, kurių faile nebėra, pašalinti', 'Remove these suppliers\' rows that the file no longer has') + '</label></div>';
      } else h += '<span style="flex:1"></span>';
      h += '<button class="kn-btn" data-k="x">' + (st.done ? T('Uždaryti', 'Close') : T('Atšaukti', 'Cancel')) + '</button>';
      if (!st.done) h += '<button class="kn-btn pri" data-k="go" ' + (!n || st.busy ? 'disabled' : '') + '>' + (st.busy ? T('Importuojama…', 'Importing…') : T('Importuoti', 'Import') + (n ? ' (' + n + ')' : '')) + '</button>';
      h += '</div>';
      box.innerHTML = h;
      bind();
    }
    function bind() {
      Array.prototype.forEach.call(box.querySelectorAll('[data-k="x"]'), function (b) { b.onclick = close; });
      var fi = box.querySelector('[data-k="file"]'), dr = box.querySelector('[data-k="drop"]');
      if (fi) fi.onchange = function () { if (fi.files && fi.files[0]) load(fi.files[0]); };
      if (dr) {
        dr.ondragover = function (e) { e.preventDefault(); dr.classList.add('on'); };
        dr.ondragleave = function () { dr.classList.remove('on'); };
        dr.ondrop = function (e) { e.preventDefault(); dr.classList.remove('on'); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) load(f); };
      }
      Array.prototype.forEach.call(box.querySelectorAll('[data-tab]'), function (b) { b.onclick = function () { st.tab = b.getAttribute('data-tab'); render(); }; });
      var tc = box.querySelector('[data-k="tocloud"]'); if (tc) tc.onchange = function () { st.toCloud = tc.checked; };
      var rp = box.querySelector('[data-k="replace"]'); if (rp) rp.onchange = function () { st.replace = rp.checked; };
      var sb = box.querySelector('[data-k="shared"]'); if (sb) sb.onclick = function () {
        var s = st.shared; st.file = T('Bendras kainynas', 'Shared price list'); st.error = null; st.done = null;
        st.parsed = { materials: (s.materials || []).slice(), hardware: (s.hardware || []).slice(), errors: [], warnings: [], sheets: [{}], fromShared: true }; render();
      };
      var go = box.querySelector('[data-k="go"]'); if (go) go.onclick = run;
      var al = box.querySelector('[data-k="alt"]'); if (al) al.onclick = function () { close(); opts.alt.run(); };
    }
    function load(f) {
      st.file = f.name; st.error = null; st.done = null; st.parsed = null; render();
      readFile(f).then(function (sheets) {
        st.parsed = parseSheets(sheets);
        if (!st.parsed.sheets.length) st.error = T('Faile nerasta lentelės su stulpeliais „Pavadinimas“ ir „Kaina“. Naudokite šabloną.', 'No table with "Pavadinimas" and "Kaina" columns. Use the template.');
        st.tab = uses.mat && st.parsed.materials.length ? 'mat' : uses.hw && st.parsed.hardware.length ? 'hw' : st.parsed.errors.length ? 'err' : st.tab;
        render();
      }).catch(function (e) { st.error = String(e && e.message || e); render(); });
    }
    function run() {
      var p = st.parsed; if (!p || st.busy) return;
      st.busy = true; render();
      var cat = { v: 1, at: Date.now(), file: st.file, materials: take(p).materials, hardware: take(p).hardware };
      var who = opts.who || '';
      var full = { v: 1, at: Date.now(), file: st.file, materials: p.materials, hardware: p.hardware };   // the shared list gets every sheet, used here or not
      Promise.resolve().then(function () { return opts.apply ? opts.apply(cat) : null; }).then(function (res) {
        res = res || {};
        var lines = [];
        lines.push('✓ ' + T('Šioje programoje: ', 'In this app: ') + (res.added || 0) + T(' pridėta, ', ' added, ') + (res.updated || 0) + T(' atnaujinta', ' updated') + (res.skipped ? ', ' + res.skipped + T(' praleista', ' skipped') : '') + '.');
        if (res.note) lines.push(esc(res.note));
        var toCloud = canCloud && !p.fromShared && st.toCloud !== false, repl = { replace: st.replace !== false };
        var fin = function (extra, cls) { if (extra) lines.push(extra); st.busy = false; st.done = { html: lines.join('<br>'), cls: cls || '', res: res }; render(); };
        var MP = root.MatPick;
        var local = function (m) {   // this browser's catalogue for the search fields (hub/shared/matpick.js)
          if (!MP) return Promise.resolve();
          if (!m) { var it = MP.items(); m = merge(p.fromShared ? null : MP.strip({ materials: it.filter(function (x) { return x.kind === 'mat'; }), hardware: it.filter(function (x) { return x.kind === 'hw'; }) }), full, repl); m.at = Date.now(); }
          return MP.store(m).then(function () {
            lines.push('✓ ' + T('Pasirinkimo sąrašuose šioje naršyklėje: ', 'In the search fields in this browser: ') + m.materials.length + T(' medžiagų, ', ' materials, ') + m.hardware.length + T(' furnitūros', ' hardware') + (m.removed ? T(' (pašalinta nebeesančių: ', ' (removed, no longer listed: ') + m.removed + ')' : '') + '.');
          });
        };
        if (p.fromShared) return local({ at: st.shared && st.shared.at || Date.now(), materials: p.materials, hardware: p.hardware }).then(function () { fin(); });
        if (!toCloud) return local().then(function () { fin(); });
        return MP && MP.ready ? MP.ready().then(go2, go2) : go2();
        function go2() { return cloud.put(full, who, repl).then(function (m) {
          st.shared = m;
          return local(m).then(function () {
            fin('✓ ' + T('Bendrame kainyne dabar ', 'The shared list now has ') + m.materials.length + T(' medžiagų ir ', ' materials and ') + m.hardware.length + T(' furnitūros — kitos programos jį gauna automatiškai.', ' hardware — the other apps get it automatically.'));
          });
        }, function (e) {
          var s = e && e.status, m = String(e && e.message || e);
          return local().then(function () {
            fin('⚠ ' + (s === 401 || s === 403 || /row-level|permission|42501/i.test(m) ? T('Bendro kainyno neišsaugojo — jį keisti gali tik vadovai.', 'Not saved to the shared list — only managers may change it.') : T('Bendro kainyno išsaugoti nepavyko: ', 'Could not save the shared list: ') + esc(m.slice(0, 140))), 'warn');
          });
        }); }
      }).catch(function (e) { st.busy = false; st.error = T('Importuoti nepavyko: ', 'Import failed: ') + String(e && e.message || e); render(); });
    }
    render();
    var w = WA();   // the shared list is for managers: an account without the area does not see the card at all
    if (canCloud && w && typeof w.me === 'function') Promise.resolve(w.me()).then(function (me) {
      if (me && Array.isArray(me.areas) && me.areas.indexOf('kainynas') < 0) { canCloud = false; render(); }
    }, function () {});
    if (canCloud) cloud.get().then(function (d) { st.shared = d || false; render(); }, function (e) {
      var s = e && e.status; st.shared = { err: s === 401 ? T('Prisijunkite, kad matytumėte bendrą kainyną.', 'Sign in to see the shared list.') : T('Bendro kainyno pasiekti nepavyko.', 'Could not reach the shared list.') }; render();
    });
    return { close: close };
  }
  var USE_LT = { front: 'fasadas', carcass: 'karkasas', back: 'nugara', drawer: 'stalčiai', top: 'stalviršis', other: 'kita' };
  var GROUP_LT = { hinge: 'Lankstai', drawer: 'Stalčių sistemos', runner: 'Bėgeliai', lift: 'Pakėlimo mech.', legs: 'Kojos', handle: 'Rankenos', fix: 'Tvirtinimas', light: 'Apšvietimas', other: 'Kita' };
  function money(v) { return (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }
  function when(t) { if (!t) return ''; var d = new Date(t); if (isNaN(d)) return ''; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

  root.Kainynas = {
    TEMPLATE: TEMPLATE, ROW: ROW,
    open: open, readFile: readFile, parseSheets: parseSheets, readXlsx: readXlsx, readCsv: readCsv,
    find: find, key: key, merge: merge, cloud: cloud, noPrices: noPrices, ROW_N: ROW_N,
    labels: { type: TYPE_LT, use: USE_LT, group: GROUP_LT, unit: UNIT_LABEL }
  };
})(typeof window !== 'undefined' ? window : this);
