/* ============================================================
   Nesting — projects and saving as in the other workshop apps
   (Spintelių kūrėjas, Pasiūlymai, Brėžiniai, CNC Studio)

   the bar   ⌂ · Failas · 💾 · ↶ · ↷ · the project's name, a dot after it while there are unsaved changes
   Failas    Naujas projektas · Atidaryti… (Ctrl+O) · Naujausi · Išsaugoti (Ctrl+S) ·
             Išsaugoti kaip… (Ctrl+Shift+S) · importuoti / eksportuoti .json

   Two copies of the open project:
     • the working copy — what is on the screen. After every change it is kept in this
       browser (IndexedDB 'nesting_wc', under the saved project's name; '' for a project
       never saved), so a reload, a crash or a closed tab loses nothing: opened again it
       comes back with its dot.
     • the saved project — the cloud row (fabflow_projects) and its local mirror, which
       ShopFlow, the label PC and other computers read. It changes only on Save / Save as,
       and on the commands that make a project (import, duplicate, a copy while someone
       else edits) or that the workshop reads at once (printing / exporting sheets writes
       the sheet codes ShopFlow scans).
   Putting another project in place of the open one (open, new, import, duplicate) while
   it has unsaved changes asks first: Išsaugoti / Neišsaugoti / Atšaukti.
   Saving over a project that another computer saved after it was opened here, or under
   the name of another project, asks first too.
   ============================================================ */
var nfOverwriteOk = null;   // a name the person already agreed to write over
var NF = { savedName: '', savedHash: null, savedAt: null, dirty: false, wcHash: null, newWc: null };

function nfL(lt, en) { return (typeof _lang === 'undefined' || _lang === 'lt') ? lt : en; }
function nfHash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + ':' + str.length; }
/* the project as text, without what only looking at it changes (the sheet shown) */
function nfStateStr() {
  var d = collectProjectState(), o = {};
  Object.keys(d).forEach(function (k) { if (k !== 'curSheet') o[k] = d[k]; });
  return JSON.stringify(o);
}
function nfHasContent() { return !!((parts && parts.length) || (layouts && layouts.length) || (boards && boards.length)); }
function nfName() { var el = document.getElementById('projName'); return ((el && el.value) || '').trim(); }

/* ---------------------------------------------------------------- the working copy store */
var _nfDbP = null;
function _nfDb() {
  if (_nfDbP) return _nfDbP;
  _nfDbP = new Promise(function (res, rej) {
    try {
      var rq = indexedDB.open('nesting_wc', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('wc', { keyPath: 'key' }); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    } catch (e) { rej(e); }
  });
  _nfDbP.catch(function () { _nfDbP = null; });
  return _nfDbP;
}
function _nfReq(mode, fn) {
  return _nfDb().then(function (db) { return new Promise(function (res, rej) {
    var tx = db.transaction('wc', mode), st = tx.objectStore('wc'), out, rq = fn(st);
    if (rq) rq.onsuccess = function () { out = rq.result; };
    tx.oncomplete = function () { res(out); };
    tx.onerror = tx.onabort = function () { rej(tx.error || new Error('IDB tx failed')); };
  }); });
}
function nfWcPut(o) { return _nfReq('readwrite', function (st) { return st.put(o); }).then(function () { return true; }, function (e) { console.warn('working copy not kept', e); return false; }); }
function nfWcGet(key) { return _nfReq('readonly', function (st) { return st.get(key || ''); }).catch(function () { return null; }); }
function nfWcDel(key) { return _nfReq('readwrite', function (st) { return st.delete(key || ''); }).catch(function () {}); }

/* after every change (scheduleSave, a moment later): is it different from the saved project; keep it in this browser */
function nfWorkingCopy() {
  if (typeof _suppressSave !== 'undefined' && _suppressSave) return;
  if (typeof _saveTimer !== 'undefined' && _saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
  var str, name = nfName();
  try { str = nfStateStr(); } catch (e) { console.warn(e); return; }
  var h = nfHash(str);
  NF.dirty = nfHasContent() && (h !== NF.savedHash || (name && name !== NF.savedName));
  nfPaint();
  if (NF.dirty) {
    if (NF.wcHash === h + '|' + name) return;
    var stamp = h + '|' + name;
    nfWcPut({ key: NF.savedName || '', name: name || NF.savedName || 'Untitled', str: str, at: Date.now(), base: NF.savedHash }).then(function (ok) { if (ok) NF.wcHash = stamp; });
  } else if (NF.wcHash !== null) {
    NF.wcHash = null; nfWcDel(NF.savedName);
  }
}
function nfPaint() {
  var d = !!NF.dirty;
  document.body.classList.toggle('nf-dirty', d);
  var s = document.getElementById('nfSaveBtn');
  if (s) s.title = d ? nfL('Išsaugoti pakeitimus (Ctrl+S)', 'Save changes (Ctrl+S)') : nfL('Išsaugota (Ctrl+S)', 'Saved (Ctrl+S)');
  var t = document.title.replace(/^• /, ''); document.title = (d ? '• ' : '') + t;
}

/* ---------------------------------------------------------------- opening, saving */
/* a project was just opened (its saved state is on the screen): remember it; this browser's unsaved changes to it come back */
async function nfOpened(row) {
  NF.savedName = row.name; NF.savedAt = row.updated_at || null; NF.wcHash = null;
  NF.savedHash = nfHash(nfStateStr());
  NF.dirty = false; nfPaint();
  var wc = await nfWcGet(row.name);
  if (wc && wc.str && wc.at > (Date.parse(row.updated_at || '') || 0) - 5000) {
    try {
      applyProjectState(JSON.parse(wc.str));
      if (wc.name) { currentProjectName = wc.name; var pn = document.getElementById('projName'); if (pn) pn.value = wc.name; }
      nfWorkingCopy();
      setStatus('saving', wc.base && wc.base !== NF.savedHash
        ? nfL('Atkurti neišsaugoti pakeitimai — projektas po to buvo išsaugotas kitur', 'Unsaved changes restored — the project was saved elsewhere since')
        : nfL('Atkurti neišsaugoti pakeitimai', 'Unsaved changes restored'));
    } catch (e) { console.warn('working copy unreadable', e); nfWcDel(row.name); }
  } else if (wc) nfWcDel(row.name);   // older than the saved project
}
/* a blank (or not yet saved) project is on the screen */
function nfOpenedBlank() {
  NF.savedName = ''; NF.savedAt = null; NF.wcHash = null;
  try { NF.savedHash = nfHash(nfStateStr()); } catch (e) { NF.savedHash = null; }
  NF.dirty = false; nfPaint();
}
/* saveProject() wrote the project */
function nfDidSave(name, data, at) {
  var old = NF.savedName;
  NF.savedName = name; NF.savedAt = at || null; nfOverwriteOk = null;
  try { NF.savedHash = nfHash(nfStateStr()); } catch (e) {}
  NF.wcHash = null; nfWcDel(old); if (old !== name) nfWcDel(name);
  NF.dirty = false; nfPaint();
  if (NF.newWc && !old) NF.newWc = null;
}
function nfDiscard() { NF.wcHash = null; nfWcDel(NF.savedName); try { NF.savedHash = nfHash(nfStateStr()); } catch (e) {} NF.dirty = false; nfPaint(); }
function nfForget(name) { return nfWcDel(name); }

/* before writing: did another computer save this project since it was opened here, or is the name another project's */
async function nfCheckOverwrite(name) {
  if (nfOverwriteOk === name) return true;
  if (typeof supaConfigured !== 'function' || !supaConfigured()) return true;
  var rows;
  try {
    var r = await fetch(SUPABASE_URL + '/rest/v1/' + PROJECT_TABLE + '?select=updated_at&name=eq.' + encodeURIComponent(name), { headers: supaHeaders() });
    if (!r.ok) return true;
    rows = await r.json();
  } catch (e) { return true; }   // offline: saved here and sent later, as before
  if (!rows || !rows.length) return true;
  var at = rows[0].updated_at, when = at ? new Date(at).toLocaleString(nfL('lt-LT', 'en-GB'), { dateStyle: 'short', timeStyle: 'short' }) : '';
  if (name === NF.savedName) {
    var mine = Date.parse(NF.savedAt || '') || 0, theirs = Date.parse(at || '') || 0;
    if (!mine || !theirs || theirs <= mine + 1500) return true;
    return confirm(nfL('Projektą „' + name + '“ kitas kompiuteris išsaugojo ' + when + ', jau po to, kai jį atidarėte čia.\n\nPerrašyti jį šia versija?\n(Atšaukite ir naudokite Failas → Išsaugoti kaip…, kad išsaugotumėte kaip kopiją.)',
      'Another computer saved "' + name + '" at ' + when + ', after you opened it here.\n\nReplace it with this version?\n(Cancel and use File → Save as… to keep yours as a copy.)'));
  }
  return confirm(nfL('Projektas „' + name + '“ jau yra (išsaugotas ' + when + ').\n\nPerrašyti jį šiuo projektu?', 'A project named "' + name + '" already exists (saved ' + when + ').\n\nReplace it with this one?'));
}

/* putting another project in place of this one: Išsaugoti / Neišsaugoti / Atšaukti */
function nfAskLeave() {
  nfWorkingCopy();
  if (!NF.dirty || window.__nestRO) return Promise.resolve(true);
  return new Promise(function (resolve) {
    var ov = document.createElement('div');
    ov.className = 'nf-ask';
    var nm = nfName() || NF.savedName || nfL('be pavadinimo', 'untitled');
    ov.innerHTML = '<div class="nf-askbox" role="dialog" aria-modal="true"><h3>' + esc(nfL('Išsaugoti pakeitimus?', 'Save changes?')) + '</h3>'
      + '<p>' + esc(nfL('Projekte „' + nm + '“ yra neišsaugotų pakeitimų.', '"' + nm + '" has unsaved changes.')) + '</p>'
      + '<div class="nf-askbtns"><button type="button" data-a="no">' + esc(nfL('Neišsaugoti', "Don't save")) + '</button><span style="flex:1"></span>'
      + '<button type="button" data-a="cancel">' + esc(nfL('Atšaukti', 'Cancel')) + '</button>'
      + '<button type="button" data-a="save" class="pri">' + esc(nfL('Išsaugoti', 'Save')) + '</button></div></div>';
    function done(a) {
      document.removeEventListener('keydown', key, true); ov.remove();
      if (a === 'save') { Promise.resolve(saveProject()).then(function (ok) { resolve(!!ok && !NF.dirty); }); return; }
      if (a === 'no') { nfDiscard(); resolve(true); return; }
      resolve(false);
    }
    function key(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('cancel'); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done('save'); } }
    ov.addEventListener('click', function (e) { var b = e.target.closest('button[data-a]'); if (b) done(b.getAttribute('data-a')); else if (e.target === ov) done('cancel'); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(ov);
    setTimeout(function () { var b = ov.querySelector('.pri'); if (b) b.focus(); }, 20);
  });
}

/* File → Save */
async function nfSave() {
  nfCloseMenu();
  if (window.__nestRO) { setStatus('error', nfL('👁 Tik peržiūra — neišsaugoma', '👁 View only — not saved')); return; }
  var name = nfName();
  if (!name) { var pn = document.getElementById('projName'); if (pn) { pn.focus(); } setStatus('', t('nameRequired')); return; }
  nfWorkingCopy();
  if (!NF.dirty && name === NF.savedName && !_lastSaveLost) { setStatus('saved', t('saved')); return; }
  setStatus('saving', t('saving'));
  await saveProject();
}
/* File → Save as… */
async function nfSaveAs() {
  nfCloseMenu();
  var cur = nfName() || NF.savedName || '';
  var nm = (prompt(nfL('Išsaugoti kaip — projekto pavadinimas:', 'Save as — project name:'), cur) || '').trim();
  if (!nm) return;
  var pn = document.getElementById('projName'); if (pn) pn.value = nm;
  currentProjectName = nm;
  nfOverwriteOk = null;
  setStatus('saving', t('saving'));
  await saveProject();
}

/* ---------------------------------------------------------------- the File menu */
function nfCloseMenu() { var m = document.getElementById('nfMenu'), b = document.getElementById('nfFileBtn'); if (m) m.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
function nfFileMenu(btn) {
  var m = document.getElementById('nfMenu');
  if (!m) { m = document.createElement('div'); m.id = 'nfMenu'; m.className = 'nf-menu'; m.setAttribute('role', 'menu'); m.hidden = true; document.body.appendChild(m); }
  if (!m.hidden) { nfCloseMenu(); return; }
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || ''), K = function (k) { return mac ? k.replace('Ctrl+Shift+', '⇧⌘').replace('Ctrl+', '⌘') : k; };
  var it = function (fn, lbl, k, dis) { return '<button type="button" data-fn="' + fn + '"' + (dis ? ' disabled' : '') + '><span>' + esc(lbl) + '</span>' + (k ? '<kbd>' + K(k) + '</kbd>' : '') + '</button>'; };
  function paint(rec) {
    m.innerHTML = it('new', nfL('Naujas projektas', 'New project'), '')
      + it('open', nfL('Atidaryti…', 'Open…'), 'Ctrl+O')
      + (rec && rec.length ? '<div class="mh">' + esc(nfL('Naujausi', 'Recent')) + '</div>' + rec.map(function (p, i) {
          return '<button type="button" data-rec="' + i + '"><span>' + esc(p.name) + (p.name === NF.savedName ? ' ✓' : '') + '</span><small>' + esc(p.updated_at ? new Date(p.updated_at).toLocaleDateString(nfL('lt-LT', 'en-GB')) : '') + '</small></button>';
        }).join('') : '')
      + '<hr>' + it('save', nfL('Išsaugoti', 'Save'), 'Ctrl+S', !!window.__nestRO)
      + it('saveas', nfL('Išsaugoti kaip…', 'Save as…'), 'Ctrl+Shift+S')
      + '<hr>' + it('import', nfL('Importuoti iš failo (.json)…', 'Import from a file (.json)…'), '')
      + it('export', nfL('Eksportuoti į failą (.json)', 'Export to a file (.json)'), '');
    m._rec = rec || [];
  }
  paint(null);
  var r = btn.getBoundingClientRect();
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = (r.bottom + 4) + 'px';
  btn.setAttribute('aria-expanded', 'true');
  if (typeof listProjects === 'function') listProjects().then(function (l) { if (!m.hidden) paint((l || []).slice(0, 6)); }).catch(function () {});
}
document.addEventListener('click', function (e) {
  var m = document.getElementById('nfMenu'); if (!m || m.hidden) return;
  var b = e.target.closest && e.target.closest('#nfMenu button');
  if (b) {
    var fn = b.getAttribute('data-fn'), ri = b.getAttribute('data-rec');
    nfCloseMenu();
    if (ri != null) { var p = m._rec[+ri]; if (p && !(p.name === NF.savedName && !NF.dirty)) loadProjectByName(p.name); return; }
    if (fn === 'new') newProjectPrompt();
    else if (fn === 'open') openHistory();
    else if (fn === 'save') nfSave();
    else if (fn === 'saveas') nfSaveAs();
    else if (fn === 'import') nfImportPick();
    else if (fn === 'export') exportCurrentProject();
    return;
  }
  if (!m.contains(e.target) && !(e.target.closest && e.target.closest('#nfFileBtn'))) nfCloseMenu();
}, true);
function nfImportPick() {
  var i = document.getElementById('nfImportIn');
  if (!i) { i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.id = 'nfImportIn'; i.hidden = true; i.onchange = function () { importProjectJSON(i); }; document.body.appendChild(i); }
  i.value = ''; i.click();
}

/* the keys every program has: Ctrl+S, Ctrl+Shift+S, Ctrl+O (Cmd on a Mac) */
document.addEventListener('keydown', function (e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  var c = e.code || '', k = (e.key || '').toLowerCase();
  var ov = document.getElementById('auth-overlay'); if (ov && ov.classList.contains('open')) return;
  if (c === 'KeyS' || k === 's') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) nfSaveAs(); else nfSave(); }
  else if ((c === 'KeyO' || k === 'o') && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); nfCloseMenu(); openHistory(); }
  else if (e.key === 'Escape') nfCloseMenu();
}, true);
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') nfCloseMenu(); });

/* leaving the page: the working copy is kept; only when it could not be kept yet does the browser ask */
window.addEventListener('beforeunload', function (e) {
  try {
    if (!nfHasContent()) return;
    var str = nfStateStr(), h = nfHash(str), name = nfName();
    var dirty = h !== NF.savedHash || (name && name !== NF.savedName);
    if (dirty && NF.wcHash !== h + '|' + name) { nfWorkingCopy(); e.preventDefault(); e.returnValue = ''; }
  } catch (er) {}
});
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { try { nfWorkingCopy(); } catch (e) {} } });

/* the start screen: a project never saved, with changes kept in this browser, can be continued */
function nfStartupCard() {
  var w = NF.newWc; if (!w || !w.str) return '';
  return '<button class="startup-card primary" onclick="nfContinueUnsaved()" style="border-color:#ea580c">'
    + '<div class="startup-ic" style="background:#ea580c;color:#fff">●</div>'
    + '<div class="startup-ct"><div class="ct-t">' + esc(nfL('Tęsti neišsaugotą: ', 'Continue unsaved: ') + (w.name || 'Untitled')) + '</div>'
    + '<div class="ct-s">' + esc(nfL('dar neišsaugotas projektas · ', 'a project not saved yet · ') + new Date(w.at).toLocaleString(nfL('lt-LT', 'en-GB'), { dateStyle: 'short', timeStyle: 'short' })) + '</div></div>'
    + '<div class="startup-arrow">→</div></button>';
}
function nfContinueUnsaved() {
  var w = NF.newWc; if (!w) return;
  if (typeof startupNew === 'function') startupNew();   // closes the picker, a blank project not yet saved
  try {
    applyProjectState(JSON.parse(w.str));
    currentProjectName = w.name || 'Untitled';
    var pn = document.getElementById('projName'); if (pn) pn.value = currentProjectName;
    if (typeof resetHistory === 'function') resetHistory();
    nfWorkingCopy();
    setStatus('saving', nfL('Atkurti neišsaugoti pakeitimai — išsaugokite (Ctrl+S)', 'Unsaved changes restored — save them (Ctrl+S)'));
  } catch (e) { console.warn(e); }
}
nfWcGet('').then(function (w) {
  if (!w || !w.str) return;
  NF.newWc = w;
  var o = document.getElementById('startup-overlay');
  if (o && o.classList.contains('open') && typeof showStartupModal === 'function') showStartupModal();
});

/* the bar's words follow the app's language */
function nfChrome() {
  var b = document.getElementById('nfFileBtn'); if (b) b.textContent = nfL('Failas', 'File');
  var h = document.getElementById('nfHome'); if (h) { h.title = nfL('Visos programos', 'All apps'); h.setAttribute('aria-label', h.title); }
  var d = document.getElementById('nfDot'); if (d) d.title = nfL('Yra neišsaugotų pakeitimų', 'Unsaved changes');
  nfPaint();
}
(function () {
  var f = window.setLanguage;
  if (typeof f === 'function') window.setLanguage = function () { var r = f.apply(this, arguments); try { nfChrome(); } catch (e) {} return r; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nfChrome); else nfChrome();
})();
