/* =====================================================================
   Dėdės Baldai · Pasiūlymai — STEP: medžiagos detalėms ir tikslus skaičiavimas
   ---------------------------------------------------------------------
   Open a SolidWorks STEP here (no SolidWorks, nothing to install): every panel of the model in 3D and in a
   list by cabinet. Pick panels (click, Shift / ⌘ for more, or a whole group), give them a material and their
   edge bands from the price list. Then:
     · "Skaičiuoti pasiūlyme" — the cabinets come into the offer priced from their REAL parts: m² per
       material, banding metres per edge material, cutting metres, fittings counted in the model
       (builder-sync.js prices them, as a builder project);
     · "panels.txt" — the same materials for the drawings program (DB Breziniai): put it next to the STEP.
   A panels.txt from the DB_STEP macro opened together with the STEP fills the materials in by itself.
   The picks are kept with the offer (S.stepPicks, by the panels' places) — open the same STEP again to change them.
   Needs step-read.js (DBStep), step-quote.js (DBStepQ), builder-sync.js (DBBuilderSync.importFeed).
   ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const L2 = (lt, en) => (typeof LANG !== 'undefined' && LANG === 'en' ? en : lt);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const Q = () => root.DBStepQ, R = () => root.DBStep;
  const nkey = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
  const ST = { file: '', key: '', model: null, cls: null, picks: new Map(), sel: new Set(), last: null, hideFronts: false, showHw: false,
    edgeOn: [true, true, false, false], mat: '', edgeMat: '', busy: '', open: {},
    queue: [], lists: [], mode: 'add', done: [],
    pick: false, pend: { steps: [], txts: [] } };   // the upload window: its STEP and panels.txt slots before they are opened   // several STEP files (one project's assemblies): each with its panels.txt, one after another
  const API = {};

  /* ------------------------------------------------------------------ files */
  /* the upload window: two places — the STEP model (one or several assemblies) and its panels.txt (materials, edges; if there
     is one). Files given or dropped anywhere are sorted into them by their kind; "Atidaryti" reads them. A STEP and its panels.txt
     dropped together open at once; a panels.txt alone goes to the model already open. */
  const isStep = f => /\.(step|stp)$/i.test(f.name), isTxt = f => /\.txt$/i.test(f.name);
  const pendAdd = fs => { fs.forEach(f => { const L = isStep(f) ? ST.pend.steps : isTxt(f) ? ST.pend.txts : null;
    if (L && !L.some(x => x.name === f.name && x.size === f.size)) L.push(f); }); };
  /* the STEP files opened here are kept in this browser (IndexedDB, the last 8): "Medžiagos (STEP)" reopens the materials window
     after the cabinets went to the offer — at once while the model is still open, after a reload from the kept file */
  const KEEP = { db: null, max: 8 };
  const idb = () => KEEP.db || (KEEP.db = new Promise((res, rej) => { if (!root.indexedDB) { rej(new Error('no IndexedDB')); return; }
    const rq = root.indexedDB.open('db-step-files', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('files');
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }));
  const idbDo = (mode, fn) => idb().then(db => new Promise((res, rej) => { const tx = db.transaction('files', mode), r = fn(tx.objectStore('files'));
    tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); }));
  function keepFile(f, kind) {
    const name = f.name; if (!name) return;
    f.arrayBuffer().then(buf => idbDo('readwrite', os => os.put({ name, kind, at: Date.now(), buf }, name)))
      .then(() => idbDo('readonly', os => os.getAll())).then(all => {
        const old = (all || []).sort((a, b) => b.at - a.at).slice(KEEP.max);
        if (old.length) return idbDo('readwrite', os => { old.forEach(o => os.delete(o.name)); });
      }).catch(e => console.warn('STEP keep', e));
  }
  const keptFile = name => idbDo('readonly', os => os.get(name)).then(o => o && o.buf ? new File([o.buf], o.name) : null).catch(() => null);
  /* "Medžiagos (STEP)": the materials window of the model already open; else the project's STEP files kept in this browser (with
     their panels.txt); else the upload window, asking for the same STEP */
  /* the model open here belongs to another project (a new project was started, another one opened): forgotten */
  const mine = () => !!(S.bld && S.bld.step && (S.bld.files || []).some(f => f.file === ST.file));
  function forget() {
    if (!ST.cls || mine()) return;
    try { dispose3D(); } catch (e) {}
    Object.assign(ST, { file: '', key: '', model: null, cls: null, picks: new Map(), sel: new Set(), last: null, filter: '', open: {}, queue: [], lists: [], done: [], busy: '' });
  }
  function reopen() {
    forget();
    if (ST.cls) { ST.pick = false; ST.busy = ''; render(); return Promise.resolve(); }
    const names = ((S.bld && S.bld.files) || []).map(f => f.file).filter(n => /\.(step|stp)$/i.test(n || ''));
    if (!names.length) { ST.pick = true; render(); return Promise.resolve(); }
    ST.busy = L2('Atidaromas ', 'Opening ') + names.join(', ') + '…'; render();
    return Promise.all(names.map(keptFile)).then(fs => {
      fs = fs.filter(Boolean);
      if (fs.length < names.length) { ST.busy = ''; ST.pick = true; render();
        root.toast(L2('Šioje naršyklėje STEP failo nėra — įkelkite tą patį STEP, parinktos medžiagos atsiras pačios', 'The STEP is not kept in this browser — load the same STEP, the materials you picked come back by themselves')); return; }
      ST.busy = ''; return start(fs);
    });
  }
  API.reopen = function () { ensureModal(); document.getElementById('stepModal').classList.add('on'); return reopen(); };
  API.open = function (files) {
    ensureModal(); document.getElementById('stepModal').classList.add('on');
    if (!files || !files.length) return reopen();
    files = [...(files || [])];
    const st = files.filter(isStep), tx = files.filter(isTxt);
    if (files.length && !st.length && !tx.length) root.toast(L2('Tinka STEP (.step, .stp) ir panels.txt failai', 'STEP (.step, .stp) and panels.txt files only'));
    if (!(st.length && tx.length) && !(tx.length && ST.cls && !ST.pick && !st.length)) {   // not both: the window, with what was given in its places
      ST.pick = true; pendAdd(st.concat(tx)); render(); return Promise.resolve(); }
    return start(files);
  };
  API.slot = function (kind) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.hidden = true;
    inp.accept = kind === 'txt' ? '.txt,text/plain' : '.step,.stp';
    inp.onchange = () => { pendAdd([...(inp.files || [])]); inp.remove(); render(); };
    document.body.appendChild(inp); inp.click();
  };
  API.unpend = function (kind, i) { (kind === 'txt' ? ST.pend.txts : ST.pend.steps).splice(+i, 1); render(); };
  API.go = function () {
    const fs = ST.pend.steps.concat(ST.pend.txts); if (!fs.length) { if (ST.cls) { ST.pick = false; render(); } return Promise.resolve(); }
    if (!ST.pend.steps.length && !ST.cls) { root.toast(L2('Pasirinkite STEP failą', 'Choose the STEP file')); return Promise.resolve(); }
    ST.pick = false; ST.pend = { steps: [], txts: [] };
    return start(fs);
  };
  API.back = function () { ST.pick = false; ST.pend = { steps: [], txts: [] }; if (ST.cls) render(); else API.close(); };
  function start(files) {
    ensureModal(); document.getElementById('stepModal').classList.add('on');
    const sts = files.filter(f => /\.(step|stp)$/i.test(f.name)), pt = files.filter(f => /\.txt$/i.test(f.name));
    let p = Promise.resolve();
    if (sts.length) {   // several STEP files: the first now, the others after it goes to the offer; each panels.txt goes with the STEP it fits
      ST.queue = sts.slice(1); ST.done = [];
      p = p.then(() => readLists(pt)).then(() => loadStep(sts[0])).then(pairLists);
    } else pt.forEach(f => { p = p.then(() => loadPanels(f)); });
    if (!sts.length && !pt.length && !ST.model && S.bld && S.bld.step) ST.busy = L2('Atidarykite tą patį STEP failą — medžiagos, kurias jau parinkote, atsiras pačios.', 'Open the same STEP file — the materials you already picked come back by themselves.');
    render();
    return p.then(() => { ST.busy = ''; render(); });
  };
  API.fresh = function () { forget(); API.pick(); };   // "🧊 STEP failas": the upload window, nothing from another project in it
  API.pick = function () { ensureModal(); document.getElementById('stepModal').classList.add('on'); ST.pick = true; render(); };
  API.pickRaw = function () {
    let inp = document.getElementById('stepFile');
    if (!inp) {
      inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.step,.stp,.txt'; inp.multiple = true; inp.id = 'stepFile'; inp.hidden = true;
      inp.onchange = () => { const fs = [...(inp.files || [])]; inp.value = ''; if (fs.length) API.open(fs); };
      document.body.appendChild(inp);
    }
    inp.click();
  };
  function loadStep(f) {
    ST.busy = L2('Skaitomas ', 'Reading ') + f.name + '…'; render();
    return f.text().then(text => new Promise(res => setTimeout(() => {
      let model;
      try { model = R().read(text); } catch (e) { console.error(e); root.toast(L2('STEP failo perskaityti nepavyko: ', 'The STEP could not be read: ') + e.message); res(); return; }
      if (!model.solids.length) { root.toast(L2('STEP faile detalių nerasta', 'No parts in the STEP')); res(); return; }
      ST.file = f.name; ST.key = f.name.replace(/\.(step|stp)$/i, ''); ST.model = model; ST.cls = Q().classify(model); keepFile(f, 'step');
      ST.picks = new Map(); ST.sel = new Set(); ST.last = null; ST.filter = '';
      ST.open = {}; ST.cls.groups.forEach((g, k) => { ST.open[g.key] = k < 3; });
      /* the same cabinets as those from another file already in the offer (a newer copy of that assembly): in their place;
         other cabinets (another assembly of the project): added to them */
      const sig = c => [nkey(c.name || c.short), Math.round(+c.W || 0), Math.round(+c.H || 0), Math.round(+c.D || 0)].join('|');
      const there = new Set((S.cabinets || []).filter(c => c.bldId && /^step-/.test(c.bldId) && !c.bldId.startsWith('step-' + ST.key + '-')).map(sig));
      const mine = ST.cls.groups.filter(g => !g.loose), same = mine.filter(g => there.has(sig({ name: g.short || g.name, W: g.W, H: g.H, D: g.D }))).length;
      ST.mode = mine.length && same >= Math.max(1, mine.length * 0.5) ? 'replace' : 'add';
      const saved = (S.stepPicks || {})[ST.key];
      if (saved && saved.length) Q().matchPanels(ST.cls, saved, ST.picks);
      dispose3D();
      res();
    }, 30)));
  }
  /* panels.txt: UTF-8 from the newer DB_STEP, the Windows code page (Lithuanian cp1257) from the older one */
  function decodeTxt(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { try { return new TextDecoder('windows-1257').decode(buf); } catch (e2) { return new TextDecoder().decode(buf); } }
  }
  /* panels.txt files dropped with several STEPs: read once, each given to the STEP whose parts it fits best */
  function readLists(files) {
    ST.lists = [];
    return files.reduce((p, f) => p.then(() => f.arrayBuffer().then(decodeTxt).then(text => { ST.lists.push({ name: f.name, list: Q().readPanels(text) }); })), Promise.resolve());
  }
  function pairLists() {
    if (!ST.cls || !ST.lists.length) return;
    if (!ST.queue.length && !ST.done.length) {   // one STEP: every panels.txt given with it is its own
      ST.lists.forEach(L => { const n = Q().matchPanels(ST.cls, L.list, ST.picks); root.toast(L2(`panels.txt: ${n} detalių gavo medžiagą`, `panels.txt: ${n} parts got their material`)); });
      ST.lists = []; savePicks(); return; }
    const nb = boards().length || 1;
    const scored = ST.lists.map(L => ({ L, n: Q().matchPanels(ST.cls, L.list, new Map()) })).sort((a, b) => b.n - a.n);
    const best = scored[0]; if (!best || best.n < Math.max(3, nb * 0.3)) return;
    const n = Q().matchPanels(ST.cls, best.L.list, ST.picks); ST.lists = ST.lists.filter(L => L !== best.L); savePicks();
    root.toast(L2(`${best.L.name}: ${n} detalių gavo medžiagą (${ST.file})`, `${best.L.name}: ${n} parts got their material (${ST.file})`));
  }
  /* which way a STEP goes to the offer: added to the cabinets already there (another assembly of the project), or in place of them */
  API.mode = function (m) { ST.mode = m === 'replace' ? 'replace' : 'add'; render(); };
  const otherStep = () => (S.cabinets || []).filter(c => c.bldId && /^step-/.test(c.bldId) && !c.bldId.startsWith('step-' + ST.key + '-')).length;
  function loadPanels(f) {
    return f.arrayBuffer().then(decodeTxt).then(text => {
      if (!ST.cls) { root.toast(L2('Pirma atidarykite STEP, tada panels.txt', 'Open the STEP first, then panels.txt')); return; }
      const list = Q().readPanels(text);
      const n = Q().matchPanels(ST.cls, list, ST.picks);
      savePicks();
      root.toast(L2(`panels.txt: ${n} detalių gavo medžiagą`, `panels.txt: ${n} parts got their material`));
    });
  }

  /* ------------------------------------------------------------------ picks */
  const boards = () => (ST.cls ? ST.cls.items.filter(it => it.kind === 'board') : []);
  const keyOf = it => Q().keyOf(it);
  const pickOf = it => ST.picks.get(keyOf(it)) || { mat: '', edges: ['', '', '', ''] };
  function savePicks() {
    if (!ST.cls) return;
    S.stepPicks = S.stepPicks || {};
    const list = [];
    boards().forEach(it => { const p = ST.picks.get(keyOf(it)); if (p && (p.mat || (p.edges || []).some(Boolean))) list.push({ bb: it.raw || it.bb, mat: p.mat || '', edges: (p.edges || ['', '', '', '']).slice(0, 4), code: p.code || '', sw: p.sw || '' }); });
    S.stepPicks[ST.key] = list;
    if (typeof root.saveNow === 'function') root.saveNow();
  }
  API.applyMat = function (val) {
    const inp = document.querySelector('#stepModal .stepmat'); const v = String(val != null ? val : inp && inp.value.trim() ? inp.value : ST.mat || '').trim(); ST.mat = v;
    if (!v) { root.toast(L2('Įrašykite medžiagos pavadinimą', 'Type the material\'s name')); return; }
    if (!ST.sel.size) { root.toast(L2('Pirma pažymėkite detales', 'Select parts first')); return; }
    ST.sel.forEach(k => { const p = ST.picks.get(k) || { mat: '', edges: ['', '', '', ''] }; p.mat = v; ST.picks.set(k, p); });
    savePicks(); render();
    root.toast(v ? L2(`Medžiaga „${v}“ — ${ST.sel.size} det.`, `Material “${v}” — ${ST.sel.size} parts`) : L2('Medžiaga nuimta', 'Material cleared'));
  };
  API.applyEdges = function () {
    const inp = document.querySelector('#stepModal .stepedge'); const v = (inp ? inp.value : ST.edgeMat).trim(); ST.edgeMat = v;
    if (!ST.sel.size) { root.toast(L2('Pirma pažymėkite detales', 'Select parts first')); return; }
    ST.sel.forEach(k => { const p = ST.picks.get(k) || { mat: '', edges: ['', '', '', ''] }; p.edges = ST.edgeOn.map(on => (on && v ? v : '')); ST.picks.set(k, p); });
    savePicks(); render();
  };
  API.edgeToggle = function (k) { ST.edgeOn[k] = !ST.edgeOn[k]; render(); };
  API.edgePattern = function (pat) { ST.edgeOn = { none: [0, 0, 0, 0], L1: [1, 0, 0, 0], L2: [1, 1, 0, 0], L2W1: [1, 1, 1, 0], all: [1, 1, 1, 1] }[pat].map(Boolean); render(); };
  API.copyFrom = function () {   // the selected part's material and edges into the fields
    const it = boards().find(b => ST.sel.has(keyOf(b))); if (!it) return; const p = pickOf(it);
    ST.mat = p.mat || ''; const e = (p.edges || []).find(Boolean) || ''; ST.edgeMat = e; ST.edgeOn = (p.edges || ['', '', '', '']).map(Boolean); render();
  };

  /* ------------------------------------------------------------------ selection */
  API.select = function (key, ev) {
    const add = ev && (ev.shiftKey || ev.metaKey || ev.ctrlKey);
    if (ev && ev.shiftKey && ST.last) {          // a range in the list
      const keys = listOrder(); const a = keys.indexOf(ST.last), b = keys.indexOf(key);
      if (a >= 0 && b >= 0) { for (let k = Math.min(a, b); k <= Math.max(a, b); k++) ST.sel.add(keys[k]); ST.last = key; render(); return; }
    }
    if (add) { if (ST.sel.has(key)) ST.sel.delete(key); else ST.sel.add(key); }
    else { const only = ST.sel.size === 1 && ST.sel.has(key); ST.sel = new Set(only ? [] : [key]); }
    ST.last = key; render();
  };
  API.selGroup = function (gk, ev) {
    const g = ST.cls.groups.find(x => x.key === gk); if (!g) return;
    const keys = g.items.filter(it => it.kind === 'board' && (!ST.hideFronts || it.role !== 'front')).map(keyOf);
    const all = keys.every(k => ST.sel.has(k));
    if (!(ev && (ev.shiftKey || ev.metaKey || ev.ctrlKey))) ST.sel = new Set();
    keys.forEach(k => { if (all && ev && (ev.metaKey || ev.ctrlKey)) ST.sel.delete(k); else ST.sel.add(k); });
    render();
  };
  API.quick = function (what) {
    ST.filter = '';
    const f = { carc: it => !['front', 'plinth', 'hdf', 'drawer_wood', 'worktop'].includes(it.role), front: it => it.role === 'front', back: it => it.role === 'back', hdf: it => it.role === 'hdf',
      drawer: it => it.role === 'drawer_wood', plinth: it => it.role === 'plinth', none: it => !pickOf(it).mat, same: null }[what];
    if (what === 'clear') ST.sel = new Set();
    else if (what === 'same') {           // the same panel in every cabinet (KAIRE → every KAIRE), or the same size
      const cur = boards().filter(it => ST.sel.has(keyOf(it))); const names = new Set(cur.map(it => it.short)), sizes = new Set(cur.map(it => it.L + 'x' + it.W + 'x' + it.T));
      boards().forEach(it => { if (names.has(it.short) || sizes.has(it.L + 'x' + it.W + 'x' + it.T)) ST.sel.add(keyOf(it)); });
    } else ST.sel = new Set(boards().filter(f).map(keyOf));
    render();
  };
  API.toggleGroup = function (gk) { ST.open[gk] = !ST.open[gk]; render(); };
  API.hideFronts = function () { ST.hideFronts = !ST.hideFronts; update3D(); render(); };
  API.showHw = function () { ST.showHw = !ST.showHw; build3D(); render(); };
  /* ------------------------------------------------------------------ by use: every board's category, a material for a whole category */
  const CATS = [['carc', 'Karkasai', 'Carcasses'], ['open', 'Atviros spintos (be durų)', 'Open units (no doors)'], ['front', 'Fasadai', 'Fronts'], ['back', 'Nugaros', 'Backs'], ['hdf', 'Plaušas', 'Fibreboard'],
    ['drawer', 'Stalčių dėžės', 'Drawer boxes'], ['plinth', 'Cokoliai', 'Plinths'], ['worktop', 'Stalviršiai', 'Worktops'], ['loose', 'Atskiros plokštės', 'Loose boards']];
  const catName = c => { const x = CATS.find(q => q[0] === c); return x ? L2(x[1], x[2]) : c; };
  const looseKeys = () => { const k = new Set(); (ST.cls ? ST.cls.groups : []).forEach(g => { if (g.loose) g.items.forEach(it => k.add(keyOf(it))); }); return k; };
  /* parts of the cabinets with no front of their own and none of a neighbour over their face (open shelving, a wardrobe with no
     doors): seen from outside, so mostly in a decor — not "Karkasai". A mezzanine behind the tall doors of the wardrobe under it is
     covered (a carcass); a part shared with a cabinet that has doors stays a carcass part */
  function covered(g, fronts) {
    const n = g.normalAxis === 0 ? 0 : 2, a = n === 0 ? 2 : 0, b = g.bb;
    const face = Math.max(1, (b[a + 3] - b[a]) * (b[4] - b[1]));
    let sum = 0;
    fronts.forEach(f => { const q = f.bb;
      const out = q[n + 3] <= b[n] + 30 ? b[n] - q[n + 3] : q[n] >= b[n + 3] - 30 ? q[n] - b[n + 3] : null;   // in front of / behind its face
      if (out == null || out > 80) return;
      const ov = Math.max(0, Math.min(q[a + 3], b[a + 3]) - Math.max(q[a], b[a])) * Math.max(0, Math.min(q[4], b[4]) - Math.max(q[1], b[1]));
      sum += ov; });
    return sum >= face * 0.4;
  }
  const openKeys = () => {
    if (!ST.cls) return new Set(); if (ST._ok && ST._ok.cls === ST.cls) return ST._ok.set;
    const fronts = ST.cls.items.filter(it => it.kind === 'board' && it.role === 'front' && it.bb), ok = new Map();
    ST.cls.groups.forEach(g => { if (g.loose) return;
      const open = !g.items.some(it => it.kind === 'board' && it.role === 'front') && !(g.bb && covered(g, fronts));
      g.items.forEach(it => { const k = keyOf(it); ok.set(k, (ok.has(k) ? ok.get(k) : true) && open); }); });
    const set = new Set([...ok].filter(([, v]) => v).map(([k]) => k)); ST._ok = { cls: ST.cls, set }; return set;
  };
  function catOf(it, LK) {
    const r = it.role, loose = (LK || looseKeys()).has(keyOf(it));
    if (r === 'appliance') return '';
    if (r === 'worktop') return 'worktop';
    if (r === 'plinth' || (loose && /PLINT|COKOL/i.test((it.short || '') + ' ' + (it.name || '')))) return 'plinth';
    if (loose) return 'loose';   // the model's own boards beside the cabinets: wall panel, covers, imitation fronts, fillers
    if (r === 'front') return 'front'; if (r === 'drawer_wood') return 'drawer';
    const thick = it.bb ? Math.min(it.bb[3] - it.bb[0], it.bb[4] - it.bb[1], it.bb[5] - it.bb[2]) : 0;
    if (openKeys().has(keyOf(it)) && (r !== 'hdf' || thick >= 8)) return 'open';   // an open unit's 18 mm back is in its decor too
    if (r === 'hdf') return 'hdf';
    if (r === 'back') return 'back';
    return 'carc';   // sides, bottoms, tops, shelves, partitions, rails…
  }
  const LASTK = 'db_step_typeMats';
  const lastMats = () => { try { return JSON.parse(localStorage.getItem(LASTK) || '{}') || {}; } catch (e) { return {}; } };
  /* a row = one use AND the material its parts have now (from panels.txt / picked): "Karkasai · KARKASAI 18mm" and "Karkasai · S128
     Pembroke" (an open unit in the front decor) are two rows — a pick changes that row's parts only, never the others of that use */
  const inRow = (it, cat, mat, LK) => catOf(it, LK) === cat && (mat == null || (pickOf(it).mat || '') === mat);
  /* show (and select) only that row's parts — the list, the 3D and "Priskirti" below work on them */
  API.typeFilter = function (cat, mat) {
    const key = cat + '|' + (mat == null ? '*' : mat);
    if (ST.filter === key) { API.unfilter(); return; }
    const LK = looseKeys(); ST.filter = key; ST.fcat = cat; ST.fmat = mat == null ? null : mat;
    ST.flabel = catName(cat) + (ST.fmat != null ? ' · ' + (ST.fmat || L2('be medžiagos', 'no material')) : '');
    ST.ftest = it => inRow(it, cat, ST.fmat, LK);
    ST.sel = new Set(boards().filter(ST.ftest).map(keyOf)); render();
  };
  API.selCat = function (cat) { API.typeFilter(cat, null); };
  /* a material's parts: shown in the list and selected (the 3D shows them blue) */
  API.matFilter = function (name) {
    name = name || ''; const key = 'm|' + name;
    if (ST.filter === key) { API.unfilter(); return; }
    ST.filter = key; ST.fcat = null; ST.fmat = name; ST.flabel = name || L2('be medžiagos', 'no material');
    ST.ftest = it => (pickOf(it).mat || '') === name;
    ST.sel = new Set(boards().filter(ST.ftest).map(keyOf)); render();
  };
  API.unfilter = function () { ST.filter = ''; ST.fcat = ST.fmat = null; ST.ftest = null; ST.flabel = ''; ST.sel = new Set(); render(); };
  /* one material for the row's parts (their edges stay) */
  API.applyType = function (cat, v, mat) {
    v = String(v || '').trim(); if (!v) return;
    const LK = looseKeys(), its = boards().filter(it => inRow(it, cat, mat == null ? null : mat, LK)); if (!its.length) return;
    its.forEach(it => { const k = keyOf(it), p = ST.picks.get(k) || { mat: '', edges: ['', '', '', ''] }; p.mat = v; ST.picks.set(k, p); });
    try { const l = lastMats(); l[cat] = v; localStorage.setItem(LASTK, JSON.stringify(l)); } catch (e) {}
    if (ST.filter && ST.fcat === cat && ST.fmat != null) API.typeFilter(cat, v);   // the shown row follows its new material
    savePicks(); render();
    root.toast(L2(`${catName(cat)}${mat ? ' · ' + mat : ''}: „${v}“ — ${its.length} det.`, `${catName(cat)}${mat ? ' · ' + mat : ''}: “${v}” — ${its.length} parts`));
  };
  function typesHTML() {
    const LK = looseKeys(), by = new Map(); boards().forEach(it => { const c = catOf(it, LK); if (!c) return; if (!by.has(c)) by.set(c, []); by.get(c).push(it); });
    if (!by.size) return '';
    const last = lastMats();
    const rows = CATS.filter(c => by.has(c[0])).map(([c]) => {
      const gm = new Map(); by.get(c).forEach(it => { const m = pickOf(it).mat || ''; if (!gm.has(m)) gm.set(m, []); gm.get(m).push(it); });
      const subs = [...gm.entries()].sort((a, b) => (a[0] === '') - (b[0] === '') || b[1].length - a[1].length);
      return subs.map(([m, list], k) => {
        const on = ST.filter === c + '|' + m;
        const sug = !m && last[c] ? `<button class="chip sttsug" data-cat="${c}" data-mat="" data-v="${esc(last[c])}" onclick="DBStepImport.applyType(this.dataset.cat,this.dataset.v,this.dataset.mat)" title="${L2('Kaip praeitą kartą', 'As last time')}">↺ ${esc(last[c])}</button>` : '';
        return `<div class="sttr${on ? ' on' : ''}${k ? ' sttsub' : ''}">
          <button class="sttf" data-cat="${c}" data-mat="${esc(m)}" onclick="DBStepImport.typeFilter(this.dataset.cat,this.dataset.mat)" title="${L2('Rodyti ir pažymėti tik šias detales', 'Show and select only these parts')}"><b>${k ? '↳ ' : ''}${catName(c)}</b><small>${list.length}${m ? '' : ` · <span class="stepmiss">${L2('be medž.', 'no mat.')}</span>`}</small></button>
          <div class="sttin"><input class="sttype" data-cat="${c}" data-mat="${esc(m)}" value="${esc(m)}" placeholder="${DRW() ? L2('be medžiagos — įrašykite pavadinimą', 'no material — type its name') : L2('be medžiagos — rašykite ieškoti…', 'no material — type to search…')}" autocomplete="off" spellcheck="false" title="${L2('Keičiama tik šios eilutės detalių medžiaga', 'Changes the material of this row\'s parts only')}">${sug}</div></div>`;
      }).join('');
    }).join('');
    return `<details class="sttypes"${ST.typesOpen === false ? '' : ' open'} ontoggle="DBStepImport.typesOpen(this.open)"><summary>${L2('Medžiagos pagal paskirtį', 'Materials by use')}
      <span class="muted" style="font-weight:400">— ${L2('kiekviena paskirtis su savo medžiagomis; keičiama tik eilutės detalių', 'each use with its materials; a pick changes that row\'s parts only')}</span></summary>${rows}</details>`;
  }
  API.typesOpen = function (on) { ST.typesOpen = !!on; };
  /* ------------------------------------------------------------------ the project's materials: one row each, as the drawings name them */
  const matsOf = () => { const m = new Map(); boards().forEach(it => { const n = pickOf(it).mat || ''; if (!m.has(n)) m.set(n, []); m.get(n).push(it); });
    return [...m.entries()].sort((a, b) => (a[0] === '') - (b[0] === '') || b[1].length - a[1].length); };
  const edgesOf = () => { const m = new Map(); boards().forEach(it => (pickOf(it).edges || []).forEach(e => { if (e) m.set(e, (m.get(e) || 0) + 1); })); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  /* a new name for every part with this material (two names made one: they merge); its look and price link go with it */
  API.renameMat = function (old, v) {
    old = old || ''; v = String(v || '').trim(); if (!v || v === old) { render(); return; }
    let n = 0; boards().forEach(it => { if ((pickOf(it).mat || '') !== old) return; const k = keyOf(it), p = ST.picks.get(k) || { mat: '', edges: ['', '', '', ''] }; p.mat = v; ST.picks.set(k, p); n++; });
    if (!n) { render(); return; }
    if (old) {
      if (S.looks && S.looks[old] && !S.looks[v]) { S.looks[v] = S.looks[old]; delete S.looks[old]; if (root.DBStepViews && root.DBStepViews.applyLooks) root.DBStepViews.applyLooks(); }
      const lk = S.bldLink || {}, a = 'b:' + nkey(old), b = 'b:' + nkey(v); if (lk[a] && !lk[b]) { lk[b] = lk[a]; delete lk[a]; }
    }
    if (ST.mat === old) ST.mat = v;
    if (ST.filter === 'm|' + old) { ST.filter = 'm|' + v; ST.fmat = v; ST.flabel = v; ST.ftest = it => (pickOf(it).mat || '') === v; }
    savePicks(); render();
    root.toast(old ? L2(`„${old}“ → „${v}“ · ${n} det.`, `“${old}” → “${v}” · ${n} parts`) : L2(`„${v}“ — ${n} det. be medžiagos`, `“${v}” — ${n} parts without a material`));
  };
  API.renameEdge = function (old, v) {
    v = String(v || '').trim(); if (!v || v === old) { render(); return; }
    ST.picks.forEach(p => { if (p.edges) p.edges = p.edges.map(e => (e === old ? v : e)); });
    if (ST.edgeMat === old) ST.edgeMat = v;
    savePicks(); render(); root.toast(L2(`Briauna „${old}“ → „${v}“`, `Edge “${old}” → “${v}”`));
  };
  /* one material for the selected parts (a chip of the project's materials) */
  API.assign = function (v) { ST.mat = v; const inp = document.querySelector('#stepModal .stepmat'); if (inp) inp.value = ''; API.applyMat(v); };
  API.look = function (name, el) { if (root.DBStepViews && root.DBStepViews.look) root.DBStepViews.look(name, el); };
  const swStyle = n => { const l = (S.looks || {})[n]; return l && l.tex ? `background-image:url(${l.tex});background-size:cover;background-position:center` : `background:${colorOf(n)}`; };
  function projMatsHTML() {
    const mats = matsOf(); if (!mats.length) return '';
    const LK = looseKeys(), uses = list => { const c = {}; list.forEach(it => { const k = catOf(it, LK); if (k) c[k] = (c[k] || 0) + 1; });
      return CATS.filter(x => c[x[0]]).map(x => catName(x[0]) + ' ' + c[x[0]]).join(' · '); };
    const linkName = n => { const id = (S.bldLink || {})['b:' + nkey(n)], m = id && (S.materials || []).find(x => x.id === id); return m ? m.name : ''; };
    /* where the name comes from: SolidWorks (panels.txt) — the same or renamed here — or given here */
    const src = (n, list) => { const sw = new Map(); let here = 0; list.forEach(it => { const w = pickOf(it).sw || ''; if (w) sw.set(w, (sw.get(w) || 0) + 1); else here++; });
      const other = [...sw.keys()].filter(w => w !== n);
      const bits = [];
      if (sw.has(n) && !other.length && !here) bits.push(`<span class="pmsrc sw">SolidWorks</span>`);
      else { if (sw.size) bits.push(`<span class="pmsrc sw">SolidWorks: ${esc([...sw.keys()].join(', '))}</span>`); if (here) bits.push(`<span class="pmsrc here">${L2('priskirta čia', 'given here')}${sw.size ? ' ' + here : ''}</span>`); }
      return bits.join(' '); };
    const usedIn = list => `<small title="${L2('Kokioms detalėms ši medžiaga priskirta (programa detales skirsto pagal paskirtį)', 'Which parts have this material (the app sorts parts by what they are)')}">${L2('Detalės', 'Parts')}: ${esc(uses(list))}</small>`;
    /* the price list's match for the name (decor code and thickness) — taken by itself when the cabinets go to the offer */
    const BS = root.DBBuilderSync;
    const auto = (n, bs) => { if (linkName(n) || !BS || !BS.listMatch) return '';
      const fr = bs.some(it => it.role === 'front'), ts = {}; bs.forEach(it => { const k = Math.round(it.T * 10) / 10; ts[k] = (ts[k] || 0) + it.L * it.W; });
      const t = +(Object.keys(ts).sort((x, y) => ts[y] - ts[x])[0] || 0), it = BS.listMatch(n, fr ? 'facade' : 'carc', t);
      if (!it) return `<small class="smauto none">${L2('kainyne nerasta — pasirinkite', 'not in the price list — pick one')}</small>`;
      const net = +it.netM2 || +it.net || +it.price || 0;
      return `<small class="smauto">✓ ${L2('kainyne', 'price list')}: ${esc(it.name)} · ${net.toFixed(2)} €/m²</small>`; };
    /* the price per m² of the material it is priced as (empty: not linked yet) */
    const m2Of = n => { const id = (S.bldLink || {})['b:' + nkey(n)], m = id && (S.materials || []).find(x => x.id === id); const v = m && root.netM2 ? root.netM2(m) : 0; return v > 0 ? (Math.round(v * 100) / 100).toFixed(2) : ''; };
    const rows = mats.map(([n, list]) => {
      const on = ST.filter === 'm|' + n;
      if (!n) return `<div class="pmr pmbox pmiss${on ? ' on' : ''}"><span class="pmsw none">!</span>
        <div class="pmn"><input class="pmname" data-old="" value="" placeholder="${L2('be medžiagos — įrašykite pavadinimą visoms', 'no material — type a name for them all')}" autocomplete="off" spellcheck="false"><small class="stepmiss">${L2('Detalės', 'Parts')}: ${esc(uses(list))}</small></div>
        <button class="pmcnt" data-m="" onclick="DBStepImport.matFilter(this.dataset.m)" title="${L2('Rodyti ir pažymėti šias detales', 'Show and select these parts')}">${list.length} ${L2('det.', 'parts')}</button></div>`;
      return `<div class="pmr pmbox${on ? ' on' : ''}" style="--mc:${colorOf(n)}"><button type="button" class="pmsw" style="${swStyle(n)}" data-m="${esc(n)}" onclick="DBStepImport.look(this.dataset.m,this)" title="${L2('Spalva arba nuotrauka (3D, Baldai, brėžiniai)', 'Colour or photo (3D, room, drawings)')}"></button>
        <div class="pmn"><input class="pmname" data-old="${esc(n)}" value="${esc(n)}" autocomplete="off" spellcheck="false" title="${L2('Pavadinimas brėžiniuose — pakeitus keičiasi visoms šios medžiagos detalėms', 'The name on the drawings — changing it changes it for every part with this material')}"><div class="pmsub">${src(n, list)} ${usedIn(list)}</div>
          ${DRW() ? '' : `<div class="pmprice"><input class="smlink" data-name="${esc(n)}" value="${esc(linkName(n))}" placeholder="${L2('kaina — ieškoti kainyne…', 'price — search the list…')}" autocomplete="off" spellcheck="false">
            <label class="smm2" title="${L2('Kaina už m² — įrašykite ir spauskite Enter', 'Price per m² — type it and press Enter')}"><input class="smprice" data-name="${esc(n)}" value="${m2Of(n)}" placeholder="0.00" inputmode="decimal" autocomplete="off"><span>€/m²</span></label></div>${auto(n, list)}`}</div>
        <button class="pmcnt" data-m="${esc(n)}" onclick="DBStepImport.matFilter(this.dataset.m)" title="${L2('Rodyti ir pažymėti šias detales', 'Show and select these parts')}">${list.length} ${L2('det.', 'parts')}</button></div>`;
    }).join('');
    const eds = edgesOf();
    const erows = eds.length ? `<div class="pmeh">${L2('Briaunos', 'Edge bands')}</div>` + eds.map(([e, k]) => `<div class="pmr pme"><span class="pmsw edge"></span><div class="pmn"><input class="pmedge" data-old="${esc(e)}" value="${esc(e)}" autocomplete="off" spellcheck="false"></div><span class="pmcnt off">${k} ${L2('kr.', 'edges')}</span></div>`).join('') : '';
    return `<div class="pmats"><div class="pmh"><b>${L2('Projekto medžiagos', 'Materials in this project')}</b> <span class="muted">${mats.filter(x => x[0]).length}</span>
      <span class="muted pmhint">${L2('spalvą ar nuotrauką keiskite paspaudę kvadratėlį, pavadinimą — lauke (Enter)', 'click the square for a colour or photo, edit the name in its field (Enter)')}</span></div>${rows}${erows}</div>`;
  }
  /* pick parts by what they are: carcasses, fronts, drawer boxes… */
  function useChips() {
    const LK = looseKeys(), c = {}; boards().forEach(it => { const k = catOf(it, LK); if (k) c[k] = (c[k] || 0) + 1; });
    return CATS.filter(x => c[x[0]]).map(([k]) => `<button class="chip${ST.filter === k + '|*' ? ' on' : ''}" onclick="DBStepImport.selCat('${k}')">${esc(catName(k))} <small>${c[k]}</small></button>`).join('');
  }
  const listOrder = () => { const o = []; ST.cls.groups.forEach(g => g.items.filter(it => it.kind === 'board').forEach(it => o.push(keyOf(it)))); return o; };

  /* ------------------------------------------------------------------ outputs */
  API.download = function () {
    if (!ST.cls) return;
    const txt = Q().panelsTxt(ST.cls, ST.picks, S.projectName || ST.key);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
    a.download = 'panels.txt'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    root.toast(L2('panels.txt — padėkite šalia STEP, tada STEP ant „DB Breziniai“', 'panels.txt — put it next to the STEP, then the STEP on “DB Breziniai”'));
  };
  API.toOffer = function () {
    if (!ST.cls) return;
    const miss = boards().filter(it => !pickOf(it).mat).length;
    const drw = typeof DRAW_ONLY !== 'undefined' && DRAW_ONLY;   // the drawings app: no prices — the BOM shows the model's names for them
    if (miss && !confirm(drw ? L2(`${miss} detalės dar be medžiagos — brėžinių sąrašuose jų medžiaga liks tuščia. Tęsti?`, `${miss} parts have no material yet — their material stays empty in the drawings' lists. Continue?`)
      : L2(`${miss} detalės dar be medžiagos — jos bus skaičiuojamos numatyta kaina. Tęsti?`, `${miss} parts have no material yet — they are priced at the default. Continue?`))) return;
    const feed = Q().feed(ST.cls, ST.picks, { pid: ST.key, name: ST.cls.root || ST.key });
    /* each cabinet's exact boards in their places (views, Baldai, drawings), where the cabinets stand, the worktop pieces */
    if (root.DBStepCab) try {
      const G = root.DBStepCab.build(ST.cls, ST.picks, { project: S.projectName || ST.cls.root || ST.key, model: ST.model }), sig = Date.now(), fid = k => 'step-' + ST.key + '-' + k;
      G.cabs.forEach(c => { const fc = feed.cabinets.find(f => f.id === fid(c.key)); if (fc) { fc.geo = { def: c.def, r: c.r }; if (c.loose && c.loose.length) fc.geo.loose = c.loose; fc.geoSig = sig; } });
      if (G.layout) { const items = {}; Object.keys(G.layout.items).forEach(k => { items[fid(k)] = G.layout.items[k]; }); feed.stepLayout = Object.assign({}, G.layout, { items }); }
      feed.stepWorktops = (G.worktops || []).map(p => Object.assign({}, p, { ids: p.ids.map(fid) }));
      /* doors and their fittings as the cabinet is built: a door the model has no hinges on (a sink cabinet's) gets them by the shop's
         rule (2 up to 900 mm, 3 up to 1500 …); a cargo pull-out has none — its mechanism is a fitting of its own ("CARGO", Įkainiai) */
      const hpd = h => h <= 900 ? 2 : h <= 1500 ? 3 : h <= 2000 ? 4 : 5, DOOR = /^(BLUM LANKSTAI|BLUM TIP-ON|KT\. LANKSTAI|KT\. TIP-ON)$/i;
      G.cabs.forEach(c => { const fc = feed.cabinets.find(f => f.id === fid(c.key)); if (!fc) return;
        const doors = ((c.r && c.r.visual && c.r.visual.doors) || []).filter(d => !d.cargo);
        if (/CARGO/i.test(fc.name || '') || (fc.hw || []).some(h => /CARGO/i.test(h.item))) {
          fc.hw = (fc.hw || []).filter(h => !DOOR.test(h.item)); if (!fc.hw.some(h => /CARGO/i.test(h.item))) fc.hw.push({ item: 'CARGO', qty: 1, unit: 'kompl.' }); fc.doors = 0; return; }
        fc.doors = doors.length;
        if (doors.length && !(fc.hw || []).some(h => DOOR.test(h.item))) (fc.hw = fc.hw || []).push({ item: 'BLUM LANKSTAI', qty: doors.reduce((n, d) => n + hpd(+d.h || 0), 0), unit: 'vnt.', rule: true });
      });
      /* the worktop standing loose in the model: priced with the cabinet it lies on first (as a builder project's worktop) */
      const lf = feed.cabinets.find(f => f.kind === 'panel' && f.top), w0 = (G.worktops || [])[0];
      const host = lf && w0 ? feed.cabinets.find(f => f.id === fid(w0.ids[0])) : null;
      if (host && !host.top) { host.top = lf.top; lf.top = null; }
    } catch (e) { console.warn('STEP geometry', e); }
    const notes = [];
    const other = ST.cls.items.filter(it => it.kind === 'other'); if (other.length) notes.push(L2('Ne plokštės (neskaičiuojama): ', 'Not boards (not counted): ') + [...new Set(other.map(it => it.name))].slice(0, 12).join(', '));
    if (miss) notes.push(L2(`${miss} detalių be medžiagos — numatyta kaina`, `${miss} parts without a material — default price`));
    savePicks();
    const add = ST.mode !== 'replace' && otherStep() > 0;
    if (root.DBBuilderSync && root.DBBuilderSync.importFeed(feed, ST.file, notes, { add, key: ST.key })) {
      ST.done.push(ST.file);
      if (ST.queue.length) {   // the next STEP of the project, with its own panels.txt
        const f = ST.queue.shift(); ST.mode = 'add'; ST.busy = L2('Kitas STEP: ', 'Next STEP: ') + f.name; render();
        loadStep(f).then(pairLists).then(() => { ST.busy = ''; render(); });
      } else API.close();
    }
  };
  API.close = function () { const m = document.getElementById('stepModal'); if (m) m.classList.remove('on'); ST.pick = false; ST.pend = { steps: [], txts: [] }; };
  API.rerender = function () { render(); };
  API.matsOpen = function (on) { ST.matsOpen = !!on; };

  /* ------------------------------------------------------------------ UI */
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB';
  function pickHtml() {
    const P = ST.pend, again = !ST.cls && S.bld && S.bld.step, ok = P.steps.length || (ST.cls && P.txts.length);
    const files = (L, kind) => L.map((f, i) => `<div class="stfile"><span class="stok">✓</span><b>${esc(f.name)}</b><small>${kb(f.size)}</small>
      <button type="button" class="icon-btn" onclick="event.stopPropagation();DBStepImport.unpend('${kind}',${i})" title="${L2('Pašalinti', 'Remove')}">✕</button></div>`).join('');
    const slot = (kind, n, title, sub, L, extra) => `<div class="stslot${L.length ? ' has' : ''}" onclick="DBStepImport.slot('${kind}')">
        <div class="stsh"><span class="stn">${n}</span><b>${title}</b></div>
        ${L.length ? files(L, kind) + `<span class="stadd">＋ ${L2('dar vienas', 'add another')}</span>` : extra || `<div class="stempty"><span class="sticon">${kind === 'txt' ? '📄' : '🧊'}</span><span>${L2('Nutempkite čia arba spustelėkite', 'Drop here or click')}</span></div>`}
        <small class="stsub">${sub}</small></div>`;
    const cur = ST.cls && !P.steps.length ? `<div class="stfile cur"><span class="stok">✓</span><b>${esc(ST.file)}</b><small>${L2('atidarytas', 'open')}</small></div><span class="stadd">${L2('arba pasirinkite kitą', 'or choose another')}</span>` : '';
    return `<div class="box stepbox stpick"><div class="mh"><h2>🧊 ${L2('Įkelti SolidWorks modelį', 'Load a SolidWorks model')}</h2><div style="flex:1"></div><button class="icon-btn" onclick="DBStepImport.close()">✕</button></div>
      <div class="stslots">
        ${slot('step', 1, L2('STEP modelis', 'STEP model'), L2('Būtinas. .step / .stp — vienas arba keli to paties projekto surinkimai.', 'Required. .step / .stp — one, or several assemblies of the same project.'), P.steps, cur)}
        ${slot('txt', 2, 'panels.txt', L2('Jei yra: medžiagos ir briaunos iš DB_STEP makro (tame pačiame aplanke kaip STEP). Be jo medžiagas parinksite patys.', 'If you have it: materials and edges from the DB_STEP macro (in the STEP\'s folder). Without it you pick the materials yourself.'), P.txts)}
      </div>
      ${again ? `<p class="sthint">${L2('Atidarykite tą patį STEP failą — medžiagos, kurias jau parinkote, atsiras pačios.', 'Open the same STEP file — the materials you already picked come back by themselves.')}</p>` : ''}
      <p class="sthint">${L2('Abu failus galima nutempti kartu — jie patys atsidurs savo vietose.', 'You can drop both files together — they go to their places by themselves.')}</p>
      <div class="stfoot"><button class="btn" onclick="DBStepImport.back()">${L2('Atšaukti', 'Cancel')}</button>
        <button class="btn primary"${ok ? '' : ' disabled'} onclick="DBStepImport.go()">${P.steps.length && !P.txts.length ? L2('Atidaryti be panels.txt', 'Open without panels.txt') : L2('Atidaryti', 'Open')} →</button></div></div>`;
  }
  function ensureModal() {
    let m = document.getElementById('stepModal'); if (m) return m;
    m = document.createElement('div'); m.id = 'stepModal'; m.className = 'modal stepmodal';
    m.addEventListener('dragover', e => e.preventDefault());
    m.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('.stslot'); m.querySelectorAll('.stslot').forEach(x => x.classList.toggle('over', x === z)); });
    m.addEventListener('dragleave', e => { if (e.target === m) m.querySelectorAll('.stslot').forEach(x => x.classList.remove('over')); });
    m.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); const fs = [...(e.dataTransfer && e.dataTransfer.files || [])]; if (!fs.length) return;
      if (ST.pick || !ST.cls) { pendAdd(fs); ST.pick = true; render(); } else API.open(fs); });
    document.body.appendChild(m); return m;
  }
  const colorOf = name => { if (!name) return '#e4e1d8'; const lk = root.DBLook && root.DBLook.color(name); if (lk) return lk; let h = 2166136261; for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
    const hue = (h >>> 0) % 360; return `hsl(${hue},42%,${66 + ((h >>> 9) % 3) * 6}%)`; };
  const edgeTxt = p => { const e = p.edges || []; const n = { L: 0, W: 0 }; e.forEach((x, k) => { if (x) n[k < 2 ? 'L' : 'W']++; });
    const names = [...new Set(e.filter(Boolean))]; return (n.L || n.W) ? `${n.L ? n.L + 'L' : ''}${n.W ? (n.L ? ' ' : '') + n.W + 'W' : ''} · ${names.join(', ')}` : ''; };
  function render() {
    const m = ensureModal(); if (!m.classList.contains('on')) return;
    const keepScroll = m.querySelector('.steplist') ? m.querySelector('.steplist').scrollTop : 0;
    const keepMats = m.querySelector('.pmats') ? m.querySelector('.pmats').scrollTop : 0;   // the material list keeps its place after a pick
    const focusIn = document.activeElement && document.activeElement.closest && document.activeElement.closest('#stepModal') ? document.activeElement.className : '';
    if (ST.pick || (!ST.cls && !ST.busy)) { m.innerHTML = pickHtml(); return; }
    if (!ST.cls) {
      m.innerHTML = `<div class="box stepbox"><div class="mh"><h2>🧊 ${L2('STEP → medžiagos ir kaina', 'STEP → materials and price')}</h2><div style="flex:1"></div><button class="icon-btn" onclick="DBStepImport.close()">✕</button></div>
        <div class="stepdrop" onclick="DBStepImport.pick()"><b>${ST.busy ? esc(ST.busy) : L2('Nutempkite čia SolidWorks STEP failą (ir panels.txt, jei turite)', 'Drop a SolidWorks STEP here (and panels.txt if you have it)')}</b>
          <span>${L2('arba spustelėkite ir pasirinkite. SolidWorks nereikia — modelis atidaromas čia, naršyklėje.', 'or click and choose. No SolidWorks needed — the model opens here, in the browser.')}</span></div></div>`;
      return;
    }
    const B = boards(), noMat = B.filter(it => !pickOf(it).mat).length, nSel = ST.sel.size;
    const selItems = B.filter(it => ST.sel.has(keyOf(it)));
    let list = '';
    const ft = ST.filter && ST.ftest ? ST.ftest : null;
    if (ft) list += `<div class="stepfilt">${L2('Rodoma', 'Showing')}: <b>${esc(ST.flabel || '')}</b> <button class="chip" onclick="DBStepImport.unfilter()">✕ ${L2('visos detalės', 'all parts')}</button></div>`;
    ST.cls.groups.forEach(g => {
      const bs = g.items.filter(it => it.kind === 'board' && (!ft || ft(it))), miss = bs.filter(it => !pickOf(it).mat).length, open = !!ST.open[g.key] || !!ft;
      if (ft && !bs.length) return;
      const allSel = bs.length && bs.every(it => ST.sel.has(keyOf(it)));
      list += `<div class="stepg${allSel ? ' on' : ''}"><button class="stepcar" onclick="DBStepImport.toggleGroup('${g.key}')">${open ? '▾' : '▸'}</button>
        <div class="stepgh" onclick="DBStepImport.selGroup('${g.key}',event)" title="${L2('Pažymėti visas šios spintelės detales', 'Select all parts of this cabinet')}">
          <b>${g.loose ? '' : 'SP-' + g.no + ' '}${esc(g.short)}</b><span class="muted">${g.loose ? '' : g.W + '×' + g.H + '×' + g.D + ' · '}${bs.length} ${L2('det.', 'parts')}${miss ? ` · <span class="stepmiss">${miss} ${L2('be medž.', 'no mat.')}</span>` : ''}</span></div></div>`;
      if (!open) return;
      bs.forEach(it => {
        const k = keyOf(it), p = pickOf(it), on = ST.sel.has(k);
        list += `<div class="steprow${on ? ' on' : ''}" data-k="${k}" onclick="DBStepImport.select('${k}',event)">
          <span class="stepsw" style="background:${colorOf(p.mat)}"></span>
          <span class="stepnm">${esc(it.short)}<small>${esc(Q().LBL[it.role] || it.role)} · ${it.L}×${it.W}×${it.T}</small></span>
          <span class="stepmt">${p.mat ? esc(p.mat) : `<i class="stepmiss">${L2('be medžiagos', 'no material')}</i>`}${edgeTxt(p) ? `<small>${esc(edgeTxt(p))}</small>` : ''}</span></div>`;
      });
      const hw = Q().hwList(g); if (hw.length) list += `<div class="stephw">${L2('Furnitūra', 'Fittings')}: ${hw.map(h => esc(h.item) + ' ' + h.qty).join(' · ')}</div>`;
    });
    const eNames = [L2('Ilgoji 1', 'Long 1'), L2('Ilgoji 2', 'Long 2'), L2('Trumpoji 1', 'Short 1'), L2('Trumpoji 2', 'Short 2')];
    m.innerHTML = `<div class="box stepbox">
      <div class="mh"><h2>🧊 ${esc(ST.file)}</h2><span class="muted stepcount">${B.length} ${L2('plokščių', 'boards')} · ${ST.cls.groups.filter(g => !g.loose).length} ${L2('spint.', 'cab.')}${noMat ? ` · <span class="stepmiss">${noMat} ${L2('be medžiagos', 'without material')}</span>` : ' · ✓ ' + L2('visos su medžiaga', 'all have a material')}</span>
        <div style="flex:1"></div>
        <button class="btn sm" onclick="DBStepImport.pick()" title="${L2('Kitas STEP arba panels.txt iš DB_STEP makro', 'Another STEP or panels.txt from the DB_STEP macro')}">📂 ${L2('Atidaryti', 'Open')}</button>
        <button class="btn sm" onclick="DBStepImport.download()" title="${L2('Medžiagos brėžiniams: padėkite šalia STEP ir STEP užtempkite ant „DB Breziniai“', 'Materials for the drawings: put it next to the STEP and drop the STEP on “DB Breziniai”')}">⬇ panels.txt</button>
        ${ST.queue.length ? `<span class="muted stepcount">${L2('dar', 'then')} ${ST.queue.length} STEP: ${esc(ST.queue.map(f => f.name).join(', '))}</span>` : ''}
        ${otherStep() ? `<span class="seg stepmode"><button type="button" class="${ST.mode !== 'replace' ? 'on' : ''}" onclick="DBStepImport.mode('add')" title="${L2('Kitas to paties projekto surinkimas: spintelės pridedamos prie esamų', 'Another assembly of the project: its cabinets are added to the ones there')}">＋ ${L2('Pridėti prie pasiūlymo', 'Add to the offer')} (${otherStep()} ${L2('jau yra', 'there')})</button><button type="button" class="${ST.mode === 'replace' ? 'on' : ''}" onclick="DBStepImport.mode('replace')">${L2('Pakeisti esamas', 'Replace them')}</button></span>` : ''}
        <button class="btn sm primary" onclick="DBStepImport.toOffer()">✓ ${ST.queue.length ? L2('Į pasiūlymą ir kitas', 'To the offer, then the next') : L2('Skaičiuoti pasiūlyme', 'Price in the offer')}</button>
        <button class="icon-btn" onclick="DBStepImport.close()">✕</button></div>
      <div class="stepbody">
        <div class="stepview"><div id="step3d"><div class="step3dmsg">${L2('Kraunamas 3D vaizdas…', 'Loading the 3D view…')}</div></div>
          <div class="steptools">
            <button class="btn sm${ST.hideFronts ? ' on' : ''}" onclick="DBStepImport.hideFronts()">${ST.hideFronts ? '👁 ' + L2('Rodyti fasadus', 'Show fronts') : '◌ ' + L2('Slėpti fasadus', 'Hide fronts')}</button>
            <button class="btn sm${ST.showHw ? ' on' : ''}" onclick="DBStepImport.showHw()">⚙ ${L2('Furnitūra', 'Fittings')}</button>
            <button class="btn sm" onclick="DBStepImport.fit()">⤢ ${L2('Visas', 'Fit')}</button>
            ${ST.sel.size ? `<span class="stepselk" title="${L2('Mėlyna — tai pažymėjimas, ne medžiaga', 'Blue is the selection, not a material')}"><i></i>${L2('pažymėtos', 'selected')}: ${ST.sel.size}</span>` : ''}
            <span class="muted">${L2('Spustelėkite detalę · Shift / ⌘ — kelios · tempkite — sukti · dešinys / Shift — slinkti · ratukas — artinti', 'Click a part · Shift / ⌘ — several · drag — rotate · right / Shift — pan · wheel — zoom')}</span></div></div>
        <div class="stepside">
          ${projMatsHTML()}
          <div class="stepquick"><span class="muted">${L2('Pažymėti', 'Select')}:</span>${useChips()}<span class="muted">·</span>
            <button class="chip" onclick="DBStepImport.quick('same')" title="${L2('Tos pačios detalės kitose spintelėse / to paties dydžio', 'The same part in the other cabinets / the same size')}">${L2('+ tokios pat', '+ the same')}</button>
            <button class="chip" onclick="DBStepImport.quick('clear')">✕</button></div>
          <div class="steplist">${list}</div>
          <div class="stepapply${nSel ? '' : ' off'}">
            <div class="sah"><b>${nSel ? L2(`Pažymėta: ${nSel} det.`, `Selected: ${nSel} parts`) : L2('Pažymėkite detales sąraše arba 3D vaizde', 'Select parts in the list or in the 3D view')}</b>
              ${nSel === 1 ? `<button class="btn sm ghost" onclick="DBStepImport.copyFrom()">${L2('Paimti jos medžiagą', 'Take its material')}</button>` : ''}</div>
            <div class="sarow"><label>${L2('Medžiaga', 'Material')}</label><div class="sachips">${matsOf().filter(x => x[0]).map(([n]) => `<button type="button" class="chip pmchip${selItems.length && selItems.every(it => pickOf(it).mat === n) ? ' on' : ''}" data-m="${esc(n)}" onclick="DBStepImport.assign(this.dataset.m)"><i style="${swStyle(n)}"></i>${esc(n)}</button>`).join('')}
                <span class="sanew"><input class="stepmat" value="" placeholder="${DRW() ? L2('+ nauja medžiaga (Enter)', '+ new material (Enter)') : L2('+ nauja — ieškoti kainyne', '+ new — search the price list')}" autocomplete="off"></span></div><span></span></div>
            <div class="sarow"><label>${L2('Briaunos', 'Edges')}</label><input class="stepedge" value="${esc(ST.edgeMat)}" placeholder="${L2('briaunos medžiaga, pvz. abs w1000 0,8', 'edge band, e.g. abs w1000 0.8')}" autocomplete="off" list="stepEdgeList">
              <button class="btn sm primary" onclick="DBStepImport.applyEdges()">${L2('Priskirti', 'Apply')}</button></div>
            <div class="sarow saedges"><label></label><div class="saeb">${eNames.map((n, k) => `<button class="chip${ST.edgeOn[k] ? ' on' : ''}" onclick="DBStepImport.edgeToggle(${k})">${n}</button>`).join('')}
              <span class="muted">·</span>${[['none', L2('nėra', 'none')], ['L1', '1L'], ['L2', '2L'], ['L2W1', '2L 1W'], ['all', L2('visos', 'all')]].map(x => `<button class="chip" onclick="DBStepImport.edgePattern('${x[0]}')">${x[1]}</button>`).join('')}</div></div>
          </div>
        </div>
      </div>
      <datalist id="stepMatList">${matNames(false).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <datalist id="stepEdgeList">${matNames(true).map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>`;
    const sl = m.querySelector('.steplist'); if (sl) sl.scrollTop = keepScroll;
    const pm = m.querySelector('.pmats'); if (pm) pm.scrollTop = keepMats;
    bindPickers(m);
    if (focusIn) { const el = m.querySelector('.' + focusIn.split(' ')[0]); if (el && el.focus) el.focus(); }
    mount3D();
  }
  /* every material name of the model (panels.txt / picked here): its look and its price-list material — for every part with it */
  function matsHTML() {
    if (typeof DRAW_ONLY !== 'undefined' && DRAW_ONLY) return '';   // prices of the model's materials: not in the drawings app
    const mats = new Map(); boards().forEach(it => { const m = pickOf(it).mat; if (m) mats.set(m, (mats.get(m) || 0) + 1); });
    if (!mats.size) return '';
    const linkName = n => { const id = (S.bldLink || {})['b:' + nkey(n)], m = id && (S.materials || []).find(x => x.id === id); return m ? m.name : ''; };
    const V = root.DBStepViews, BS = root.DBBuilderSync, MP = root.MatPick;
    /* what the price list has for it (by the decor's code and the thickness) — taken when the cabinets go to the offer */
    const auto = n => { if (linkName(n) || !BS || !BS.listMatch) return '';
      const bs = boards().filter(it => pickOf(it).mat === n), fr = bs.some(it => it.role === 'front'), ts = {}; bs.forEach(it => { const k = Math.round(it.T * 10) / 10; ts[k] = (ts[k] || 0) + it.L * it.W; });
      const t = +(Object.keys(ts).sort((x, y) => ts[y] - ts[x])[0] || 0), it = BS.listMatch(n, fr ? 'facade' : 'carc', t); if (!it) return '';
      const net = +it.netM2 || +it.net || +it.price || 0;
      return `<small class="smauto">${L2('kainyne', 'price list')}: ${esc(it.name)} · ${net.toFixed(2)} €/m²</small>`; };
    return `<details class="stepmats"${ST.matsOpen ? ' open' : ''} ontoggle="DBStepImport.matsOpen(this.open)"><summary>${L2('Medžiagos modelyje', 'Materials in the model')} (${mats.size})
      <span class="muted" style="font-weight:400">— ${L2('išvaizda ir kaina visoms detalėms su ta medžiaga', 'the look and the price of every part with it')}</span></summary>
      ${[...mats.entries()].sort((a, b) => b[1] - a[1]).map(([n, k]) => `<div class="smr">${V ? V.lookBtn(n) : ''}<span>${esc(n)}<small>${k} ${L2('det.', 'parts')}</small>${auto(n)}</span>
        <input class="smlink" data-name="${esc(n)}" value="${esc(linkName(n))}" placeholder="${L2('kaina — rašykite ieškoti kainyne…', 'price — type to search the list…')}" autocomplete="off" spellcheck="false"></div>`).join('')}</details>`;
  }
  /* the names offered: the offer's own materials, the ones already picked; the full price list through MatPick */
  function matNames(edge) {
    const s = new Set();
    (S.materials || []).forEach(m => { if (m.name && ((m.unit === 'm') === edge)) s.add(m.name.replace(/ · briauna$/, '')); });
    ST.picks.forEach(p => { if (edge) (p.edges || []).forEach(e => e && s.add(e)); else if (p.mat) s.add(p.mat); });
    return [...s].sort((a, b) => a.localeCompare(b, 'lt'));
  }
  const DRW = () => typeof DRAW_ONLY !== 'undefined' && DRAW_ONLY;   // the drawings app: a material is the name it gets on the drawings
  /* the dropdown of known materials (the shared catalogue, this project's names): Brėžiniai without prices */
  function suggest(inp, edge, onPick) {
    const MP = root.MatPick; if (!MP) return;
    inp.addEventListener('focus', () => MP.open(inp, {
      lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: !DRW(), free: true,
      freeNote: DRW() ? L2('Paliekama kaip įrašyta', 'Kept as typed') : L2('Pavadinimas paliekamas — kainą įrašysite pasiūlyme', 'The name stays — set its price in the offer'),
      filter: it => it.kind === 'mat' && (edge ? it.type === 'edge' : it.type !== 'edge'),
      local: () => matNames(edge).map(n => ({ label: n, value: n, badge: L2('projekte', 'in project') })),
      onPick: sel => {
        let v = '';
        if (sel.local) v = sel.local.value;
        else if (sel.item) { const mm = !DRW() && root.offerMatFromList ? root.offerMatFromList(sel.item.name) : null; v = mm ? mm.name.replace(/ · briauna$/, '') : sel.item.name; }
        else if (sel.text != null) v = sel.text;
        v = String(v || '').trim(); if (v) onPick(v);
      }
    }));
  }
  function bindPickers(m) {
    m.querySelectorAll('.pmname').forEach(inp => suggest(inp, false, v => { inp.value = v; API.renameMat(inp.dataset.old, v); }));
    m.querySelectorAll('.pmedge').forEach(inp => suggest(inp, true, v => { inp.value = v; API.renameEdge(inp.dataset.old, v); }));
    /* a material's / an edge band's name: Enter or leaving the field renames it everywhere */
    [['.pmname', 'renameMat'], ['.pmedge', 'renameEdge']].forEach(([sel, fn]) => m.querySelectorAll(sel).forEach(inp => {
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !document.querySelector('body>.mp[role=listbox]')) { e.preventDefault(); inp.blur(); } else if (e.key === 'Escape' && !document.querySelector('body>.mp[role=listbox]')) { inp.value = inp.dataset.old; inp.blur(); } });
      inp.addEventListener('change', () => API[fn](inp.dataset.old, inp.value));
    }));
    if (DRW()) {   // no price list: what is typed (or came from panels.txt, edited) is the material
      m.querySelectorAll('.sttype').forEach(inp => {
        const go = () => { const v = inp.value.trim(); if (v && v !== (inp.dataset.mat || '')) API.applyType(inp.dataset.cat, v, inp.dataset.mat); };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        inp.addEventListener('change', go);
      });
      [['.stepmat', false], ['.stepedge', true]].forEach(([sel, edge]) => { const inp = m.querySelector(sel); if (!inp) return;
        suggest(inp, edge, v => { inp.value = v; if (edge) ST.edgeMat = v; else { ST.mat = v; API.applyMat(v); } });
        inp.addEventListener('input', () => { if (edge) ST.edgeMat = inp.value; else ST.mat = inp.value; });
        inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !document.querySelector('body>.mp[role=listbox]')) { e.preventDefault(); edge ? API.applyEdges() : API.applyMat(); } }); });
      return;
    }
    /* a price per m² typed straight in: the material it is linked to gets it (this project's copy); not linked yet — a material
       of this name is made with that price and linked */
    m.querySelectorAll('.smprice').forEach(inp => {
      const setPrice = () => {
        const v = parseFloat(String(inp.value).replace(',', '.').replace(/[^0-9.]/g, '')), n = inp.dataset.name;
        if (!(v > 0) || !root.DBBuilderSync) return;
        const id0 = (S.bldLink || {})['b:' + nkey(n)];
        let mm = id0 && (S.materials || []).find(x => x.id === id0);
        if (!mm) mm = (S.materials || []).find(x => x.unit !== 'm' && nkey(x.name) === nkey(n));
        if (!mm) { const fr = boards().some(it => pickOf(it).mat === n && it.role === 'front');
          mm = { id: root.uid(), name: n, code: '', supplier: '', cat: fr ? 'FASADAS' : 'KARKASAS', unit: 'm2', price: v, sL: 2800, sW: 2070, sz: 1, disc: 0, byHand: true };
          (S.materials = S.materials || []).push(mm); }
        if (mm.unit === 'sheet' && +mm.sL > 0 && +mm.sW > 0) mm.price = Math.round(v * mm.sL * mm.sW / 1e6 / ((100 - (+mm.disc || 0)) / 100) * 100) / 100;
        else { mm.unit = 'm2'; mm.price = Math.round(v / ((100 - (+mm.disc || 0)) / 100) * 100) / 100; }
        delete mm.bldNew;
        root.DBBuilderSync.linkMat('carc', n, mm.id);
        root.toast(L2(`„${n}“: ${v.toFixed(2)} €/m²`, `“${n}”: ${v.toFixed(2)} €/m²`)); render(); };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setPrice(); } });
      inp.addEventListener('change', setPrice);
    });
    const MP = root.MatPick; if (!MP) return;
    m.querySelectorAll('.smlink').forEach(inp => inp.addEventListener('focus', () => MP.open(inp, {
      lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: true, free: false,
      filter: it => it.kind === 'mat' && it.type !== 'edge',
      local: () => (S.materials || []).filter(x => x.unit !== 'm' && x.name).map(x => ({ label: x.name, value: x.id, badge: L2('projekte', 'in project') })),
      onPick: sel => {
        let id = '';
        if (sel.local) id = sel.local.value;
        else if (sel.item) { const mm = root.offerMatFromList ? root.offerMatFromList(sel.item.name) : null; id = mm ? mm.id : ''; }
        if (id && root.DBBuilderSync) { root.DBBuilderSync.linkMat('carc', inp.dataset.name, id); if (root.DBStepViews) root.DBStepViews.applyLooks(); render(); }
      }
    })));
    m.querySelectorAll('.sttype').forEach(inp => {
      inp.addEventListener('focus', () => MP.open(inp, {
        lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: true, free: true,
        freeNote: L2('Pavadinimas paliekamas — kainą įrašysite pasiūlyme', 'The name stays — set its price in the offer'),
        filter: it => it.kind === 'mat' && it.type !== 'edge' && (inp.dataset.cat === 'worktop' ? it.type === 'top' : it.type !== 'top'),
        local: () => matNames(false).map(n => ({ label: n, value: n, badge: L2('projekte', 'in project') })),
        onPick: sel => {
          let v = '';
          if (sel.local) v = sel.local.value;
          else if (sel.item) { const mm = root.offerMatFromList ? root.offerMatFromList(sel.item.name) : null; v = mm ? mm.name : sel.item.name; }
          else if (sel.text != null) v = sel.text;
          if (v) API.applyType(inp.dataset.cat, v, inp.dataset.mat);
        }
      }));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !document.querySelector('body>.mp[role=listbox]')) { e.preventDefault(); API.applyType(inp.dataset.cat, inp.value, inp.dataset.mat); } });
    });
    [['.stepmat', false], ['.stepedge', true]].forEach(([sel, edge]) => {
      const inp = m.querySelector(sel); if (!inp) return; inp.removeAttribute('list');
      inp.addEventListener('focus', () => MP.open(inp, {
        lang: typeof LANG !== 'undefined' ? LANG : 'lt', price: true, free: true,
        freeNote: L2('Pavadinimas paliekamas — kainą įrašysite pasiūlyme', 'The name stays — set its price in the offer'),
        filter: it => it.kind === 'mat' && (edge ? it.type === 'edge' : it.type !== 'edge'),
        local: () => matNames(edge).map(n => ({ label: n, value: n, badge: L2('projekte', 'in project') })),
        onPick: sel => {
          let v = '';
          if (sel.local) v = sel.local.value;
          else if (sel.item) { const mm = root.offerMatFromList ? root.offerMatFromList(sel.item.name) : null; v = mm ? mm.name.replace(/ · briauna$/, '') : sel.item.name; }
          else if (sel.text != null) v = sel.text;
          inp.value = v; if (edge) ST.edgeMat = v; else ST.mat = v;
        }
      }));
      inp.addEventListener('input', () => { if (edge) ST.edgeMat = inp.value; else ST.mat = inp.value; });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !document.querySelector('body>.mp[role=listbox]')) { e.preventDefault(); edge ? API.applyEdges() : API.applyMat(); } });
    });
  }

  /* ------------------------------------------------------------------ 3D (three.js from jsDelivr, like the builder's) */
  const V = { THREE: null, loading: null, renderer: null, scene: null, cam: null, meshes: [], target: null, sph: null, el: null, raf: 0, model: null };
  function loadThree() {
    if (V.THREE) return Promise.resolve(V.THREE);
    if (!V.loading) V.loading = import(THREE_URL).then(t => (V.THREE = t)).catch(e => { V.loading = null; throw e; });
    return V.loading;
  }
  function dispose3D() {
    if (V.renderer) { try { V.renderer.dispose(); } catch (e) {} }
    V.renderer = null; V.scene = null; V.meshes = []; V.model = null; V.el = null;
  }
  function mount3D() {
    const host = document.getElementById('step3d'); if (!host || !ST.cls) return;
    loadThree().then(T => {
      const host2 = document.getElementById('step3d'); if (!host2) return;
      if (V.renderer && V.model === ST.cls && V.renderer.domElement) { host2.innerHTML = ''; host2.appendChild(V.renderer.domElement); resize(); update3D(); return; }
      build3D();
    }).catch(() => { host.innerHTML = `<div class="step3dmsg">${L2('3D vaizdo įkelti nepavyko (reikia interneto) — rinkitės detales sąraše.', 'The 3D view could not load (needs internet) — pick parts in the list.')}</div>`; });
  }
  function build3D() {
    const T = V.THREE, host = document.getElementById('step3d'); if (!T || !host || !ST.cls) return;
    if (!V.renderer) {
      V.renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      V.renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
      V.renderer.setClearColor(0xf4f2ed);
      orbit(V.renderer.domElement);
    }
    host.innerHTML = ''; host.appendChild(V.renderer.domElement);
    V.scene = new T.Scene();
    V.scene.add(new T.HemisphereLight(0xffffff, 0xb9b4a8, 1.15));
    const dl = new T.DirectionalLight(0xffffff, 1.1); dl.position.set(0.6, 1, 0.8); V.scene.add(dl);
    const dl2 = new T.DirectionalLight(0xffffff, 0.35); dl2.position.set(-0.8, 0.4, -0.5); V.scene.add(dl2);
    V.meshes = [];
    const lineMat = new T.LineBasicMaterial({ color: 0x3a3f3b, transparent: true, opacity: 0.55 });
    const box = new T.BoxGeometry(1, 1, 1), edges = new T.EdgesGeometry(box);
    let all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    ST.cls.items.forEach(it => {
      if (it.kind !== 'board' && !(ST.showHw && it.kind === 'hw')) return;
      const b = it.bb, sx = Math.max(0.5, b[3] - b[0]), sy = Math.max(0.5, b[4] - b[1]), sz = Math.max(0.5, b[5] - b[2]);
      const mat = new T.MeshLambertMaterial({ color: it.kind === 'hw' ? 0x9aa3a8 : 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const mesh = new T.Mesh(box, mat); mesh.scale.set(sx, sy, sz); mesh.position.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
      mesh.userData.it = it; V.scene.add(mesh);
      if (it.kind === 'board') { const ln = new T.LineSegments(edges, lineMat); mesh.add(ln); V.meshes.push(mesh); }
      for (let k = 0; k < 3; k++) { all[k] = Math.min(all[k], b[k]); all[k + 3] = Math.max(all[k + 3], b[k + 3]); }
    });
    V.model = ST.cls; V.bounds = all;
    if (!V.cam) V.cam = new T.PerspectiveCamera(35, 1, 10, 200000);
    if (!V.target || V.fitFor !== ST.cls) API.fit();
    resize(); update3D();
  }
  API.fit = function () {
    const T = V.THREE, b = V.bounds; if (!T || !b || !isFinite(b[0])) return;
    const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2], size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
    // look at the fronts: the mean of their outward normals (front centre against its cabinet's centre, along its thin axis)
    let nx = 0, nz = 0;
    ST.cls.groups.forEach(g => { if (!g.bb) return; g.items.forEach(it => { if (it.kind !== 'board' || it.role !== 'front' || it.thin === 1) return;
      const a = (it.bb[3] - it.bb[0]) * (it.bb[4] - it.bb[1]) + (it.bb[5] - it.bb[2]) * (it.bb[4] - it.bb[1]);
      if (it.thin === 2) nz += a * Math.sign((it.bb[2] + it.bb[5]) - (g.bb[2] + g.bb[5]) || 1); else nx += a * Math.sign((it.bb[0] + it.bb[3]) - (g.bb[0] + g.bb[3]) || 1); }); });
    if (!nx && !nz) nz = 1;
    V.target = new T.Vector3(c[0], c[1], c[2]);
    V.sph = { r: size * 2.1, th: Math.atan2(nx, nz) + 0.5, ph: 1.12 };
    V.fitFor = ST.cls; place(); draw();
  };
  function place() { const T = V.THREE, s = V.sph; if (!V.cam || !s) return;
    V.cam.position.set(V.target.x + s.r * Math.sin(s.ph) * Math.sin(s.th), V.target.y + s.r * Math.cos(s.ph), V.target.z + s.r * Math.sin(s.ph) * Math.cos(s.th));
    V.cam.lookAt(V.target); V.cam.near = Math.max(5, s.r / 200); V.cam.far = s.r * 20; V.cam.updateProjectionMatrix(); }
  function resize() { const host = document.getElementById('step3d'); if (!host || !V.renderer || !V.cam) return;
    const w = host.clientWidth || 600, h = host.clientHeight || 400; V.renderer.setSize(w, h, false); V.renderer.domElement.style.width = '100%'; V.renderer.domElement.style.height = '100%';
    V.cam.aspect = w / h; V.cam.updateProjectionMatrix(); draw(); }
  function update3D() {
    const T = V.THREE; if (!T) return;
    V.meshes.forEach(ms => { const it = ms.userData.it, p = pickOf(it), on = ST.sel.has(keyOf(it));
      ms.visible = !(ST.hideFronts && (it.role === 'front'));
      ms.material.color.set(on ? '#2a55d9' : colorOf(p.mat)); ms.material.emissive && ms.material.emissive.set(on ? '#0d2a8a' : '#000000'); });
    draw();
  }
  function draw() { if (!V.renderer || !V.scene || !V.cam) return; cancelAnimationFrame(V.raf); V.raf = requestAnimationFrame(() => V.renderer.render(V.scene, V.cam)); }
  function orbit(el) {
    let drag = null;
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pan: e.button === 2 || e.shiftKey && e.button !== 0 || e.button === 1, moved: false }; });
    el.addEventListener('pointermove', e => {
      if (!drag || !V.sph) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) > 4) drag.moved = true;
      if (drag.pan) { const T = V.THREE, k = V.sph.r * 0.0016; const right = new T.Vector3().setFromMatrixColumn(V.cam.matrix, 0), up = new T.Vector3().setFromMatrixColumn(V.cam.matrix, 1);
        V.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k); }
      else { V.sph.th -= dx * 0.008; V.sph.ph = Math.min(Math.PI - 0.05, Math.max(0.05, V.sph.ph - dy * 0.008)); }
      place(); draw();
    });
    el.addEventListener('pointerup', e => { const d = drag; drag = null; if (d && !d.moved && e.button === 0) hit(e); });
    el.addEventListener('wheel', e => { if (!V.sph) return; e.preventDefault(); V.sph.r *= Math.exp(e.deltaY * 0.0012); place(); draw(); }, { passive: false });
  }
  function hit(e) {
    const T = V.THREE, el = V.renderer.domElement, r = el.getBoundingClientRect();
    const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), V.cam);
    const hits = ray.intersectObjects(V.meshes.filter(m => m.visible), false);
    if (!hits.length) { if (!(e.shiftKey || e.metaKey || e.ctrlKey)) { ST.sel = new Set(); render(); } return; }
    const it = hits[0].object.userData.it, k = keyOf(it);
    ST.open[it.g.key] = true;
    API.select(k, { shiftKey: false, metaKey: e.metaKey || e.shiftKey, ctrlKey: e.ctrlKey });
    const row = document.querySelector(`#stepModal .steprow[data-k="${k}"]`); if (row) row.scrollIntoView({ block: 'nearest' });
  }
  root.addEventListener('resize', () => { if (document.getElementById('stepModal') && document.getElementById('stepModal').classList.contains('on')) resize(); });

  /* ------------------------------------------------------------------ buttons, styles */
  function addButtons() {
    const head = document.querySelector('#p-cabinets .card > .head');
    if (head && !document.getElementById('stepBtn')) {
      const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'stepBtn'; b.onclick = () => API.fresh();
      b.innerHTML = '🧊 ' + L2('STEP failas', 'STEP file'); b.title = L2('SolidWorks STEP: medžiagos detalėms ir kaina pagal tikras detales (be SolidWorks)', 'SolidWorks STEP: materials for the parts and a price from the real parts (no SolidWorks)');
      const anchor = head.querySelector('.hspace'); head.insertBefore(b, anchor ? anchor.nextSibling : head.firstChild);
    }
    const eqb = document.querySelector('#cabEmpty .eqb');
    if (eqb && !document.getElementById('stepBtn2')) { const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'stepBtn2'; b.onclick = () => API.fresh(); b.innerHTML = '🧊 ' + L2('STEP failas', 'STEP file'); eqb.insertBefore(b, eqb.firstChild); }
  }
  const _render = root.renderCabinets;
  if (typeof _render === 'function') root.renderCabinets = function () { const r = _render.apply(this, arguments); addButtons(); return r; };
  setTimeout(addButtons, 300);
  const css = document.createElement('style');
  css.textContent = `.stepmodal .box.stepbox.stpick{width:min(720px,96vw);height:auto;max-height:94vh;overflow:auto}
    .stslots{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:18px 20px 6px}
    .stslot{position:relative;display:flex;flex-direction:column;gap:8px;min-height:190px;padding:14px;border:2px dashed var(--line2);border-radius:14px;cursor:pointer;background:var(--paper,#fff);transition:border-color .12s,background .12s}
    .stslot:hover,.stslot.over{border-color:var(--accent);background:var(--accent-soft,#eef2ff)}.stslot.has{border-style:solid;border-color:#9fd4b0;background:#f3fbf5}
    .stsh{display:flex;align-items:center;gap:8px;font-size:14px}.stn{width:22px;height:22px;border-radius:50%;background:var(--ink,#111);color:#fff;font-size:12px;font-weight:700;display:grid;place-items:center;flex:none}
    .stempty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:var(--ink2);font-size:13px;text-align:center}.sticon{font-size:30px}
    .stfile{display:flex;align-items:center;gap:8px;padding:7px 8px;border:1px solid var(--line);border-radius:9px;background:#fff;font-size:13px;min-width:0}
    .stfile b{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:600}.stfile small{color:var(--ink2);white-space:nowrap}.stfile .icon-btn{width:26px;height:26px;font-size:12px}
    .stfile.cur{background:var(--sunk)}.stok{color:#1a7f37;font-weight:700}.stadd{font-size:12px;color:var(--accent);font-weight:600}
    .stsub{margin-top:auto;color:var(--ink2);font-size:11.5px;line-height:1.35}
    .sthint{margin:6px 20px 0;color:var(--ink2);font-size:12.5px}
    .stfoot{display:flex;justify-content:flex-end;gap:8px;padding:14px 20px 18px;border-top:1px solid var(--line);margin-top:14px}
    .stfoot .btn[disabled]{opacity:.45;pointer-events:none}
    @media (max-width:640px){.stslots{grid-template-columns:1fr}}
    .stepmodal{padding:12px}.stepmodal .box.stepbox{max-width:none;width:min(1500px,98vw);height:94vh;max-height:none;display:flex;flex-direction:column;overflow:hidden}
    .stepbox .mh{flex-wrap:wrap}.stepmode{display:inline-flex}.stepmode button{font-size:12px;padding:5px 9px}.stepbox .mh h2{max-width:34vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stepcount{font-size:12.5px}
    .stepbody{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(360px,1fr)}
    .stepview{position:relative;min-height:0;border-right:1px solid var(--line);display:flex;flex-direction:column}
    #step3d{flex:1;min-height:0;position:relative;background:#f4f2ed;cursor:grab}#step3d canvas{display:block;touch-action:none}
    .stepselk{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#2a55d9;font-weight:600}.stepselk i{width:11px;height:11px;border-radius:3px;background:#2a55d9}
    .step3dmsg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--ink2);font-size:13px;padding:20px;text-align:center}
    .steptools{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:8px 10px;border-top:1px solid var(--line);font-size:11.5px}
    .steptools .btn.on,.chip.on{background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}
    .stepside{display:flex;flex-direction:column;min-height:0}
    .stepquick{display:flex;gap:5px;flex-wrap:wrap;align-items:center;padding:9px 12px;border-bottom:1px solid var(--line);font-size:12px}
    .sttypes{border-bottom:1px solid var(--line);padding:8px 12px;font-size:12.5px}.sttypes summary{cursor:pointer;font-weight:600;margin-bottom:4px}
    .sttr{display:grid;grid-template-columns:minmax(0,168px) minmax(0,1fr);gap:8px;align-items:center;padding:2px 0}
    .sttr.sttsub .sttf b{font-weight:500;color:var(--muted)}
    .sttr.on .sttf{border-color:var(--accent,#2f54eb);background:#eef2ff}
    .sttf{display:flex;align-items:baseline;justify-content:space-between;gap:6px;text-align:left;border:1px solid var(--line2);border-radius:7px;background:var(--panel);padding:5px 8px;cursor:pointer;font:inherit;color:var(--ink);min-width:0}
    .sttf:hover{border-color:var(--accent,#2f54eb)}.sttf b{font-size:12.5px}.sttf small{font-size:11px;color:var(--muted)}.sttf small.sttnow{color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
    .sttin{display:flex;gap:5px;align-items:center;min-width:0}.sttin input{flex:1;min-width:0;font-size:12.5px;padding:5px 8px}.sttsug{flex:0 1 auto;font-size:11px;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .pmats{border-bottom:1px solid var(--line);padding:8px 12px 10px;max-height:46%;overflow:auto;flex:none}
    .pmh{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;margin-bottom:6px;font-size:13px}.pmhint{font-size:11px;flex-basis:100%}
    .pmr{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:8px;align-items:center;padding:4px 0}
    /* each material in its own frame, the frame in the material's colour: the name, its parts and its price field read as one */
    .pmr.pmbox{--mc:#c9c3b6;border:2px solid var(--mc);border-left-width:7px;border-radius:10px;padding:7px 9px;margin:0 0 8px;background:color-mix(in srgb,var(--mc) 12%,var(--panel,#fff))}
    .pmr.pmbox.pmiss{--mc:#e5484d}.pmr.pmbox.on{box-shadow:0 0 0 2px var(--accent,#2f54eb)}
    .pmr.on .pmcnt{background:#eef2ff;border-color:var(--accent,#2f54eb);color:var(--accent,#2f54eb)}
    .pmsw{width:34px;height:34px;border-radius:8px;border:1px solid rgba(0,0,0,.18);cursor:pointer;padding:0}.pmsw:hover{box-shadow:0 0 0 2px var(--accent,#2f54eb)}
    .pmsw.none{background:#fde8e6;color:#b42318;display:flex;align-items:center;justify-content:center;font-weight:700;cursor:default}.pmsw.edge{height:8px;border-radius:3px;background:#cfc8b8;cursor:default}
    .pmn{display:flex;flex-direction:column;gap:2px;min-width:0}.pmn input{width:100%;box-sizing:border-box;font-size:13px;font-weight:600;padding:6px 9px}.pmn small{font-size:11px;color:var(--ink2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .pmsub{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;min-width:0}.pmsrc{font-size:10.5px;font-weight:600;border-radius:5px;padding:1px 6px;white-space:nowrap}
    .pmsrc.sw{background:#e8f0fe;color:#1a56c4}.pmsrc.here{background:#fff4e0;color:#9a5b00}
    .smauto{font-size:11px;color:#1f7a4a}.smauto.none{color:#9a5b00}
    .pmprice{display:flex;gap:6px;align-items:center;min-width:0}.pmprice .smlink{flex:1;min-width:0}
    .smm2{display:flex;align-items:center;gap:4px;flex:none;font-size:12px;color:var(--ink2)}.pmn .smm2 input{width:76px;font-weight:600;font-size:12.5px;padding:4px 7px;text-align:right}
    .pmn .smlink{font-weight:400;font-size:12px;padding:4px 8px}
    .pmcnt{font:inherit;font-size:12px;white-space:nowrap;border:1px solid var(--line2);border-radius:999px;background:var(--panel);padding:4px 10px;cursor:pointer}.pmcnt:hover{border-color:var(--accent,#2f54eb)}.pmcnt.off{cursor:default;color:var(--ink2)}
    .pmiss .pmn input{border-color:#f0b4ad}.pmeh{font-size:11.5px;font-weight:600;color:var(--ink2);margin:8px 0 2px}.pme .pmn input{font-weight:400;font-size:12.5px;padding:4px 8px}
    .stepquick small{color:var(--ink2);font-size:11px}.stepbox .chip.on{background:#eef2ff;border-color:var(--accent,#2f54eb);color:var(--accent,#2f54eb);font-weight:600}
    .steplist{min-height:150px}.stepapply{gap:6px;padding:8px 12px}.stepapply .sarow input.stepedge{font-size:12.5px;padding:4px 8px}.stepapply .chip{font-size:12px;padding:2px 9px}
    .sachips{display:flex;gap:5px;flex-wrap:wrap;align-items:center;min-width:0}.pmchip{display:inline-flex;align-items:center;gap:5px}.pmchip i{width:14px;height:14px;border-radius:4px;border:1px solid rgba(0,0,0,.15);display:inline-block}
    .sanew input{width:190px;font-size:12.5px;padding:4px 8px}
    .stepfilt{display:flex;align-items:center;gap:8px;padding:6px 12px;font-size:12.5px;background:#eef2ff;border-bottom:1px solid var(--line)}
    .stepbox .chip{font:inherit;font-size:12px;padding:3px 9px;border:1px solid var(--line2);border-radius:999px;background:var(--panel);color:var(--ink);cursor:pointer}
    .stepbox .chip:hover{border-color:var(--accent)}
    .steplist{flex:1;min-height:0;overflow:auto;padding:4px 0}
    .stepg{display:flex;align-items:center;gap:4px;padding:6px 10px 4px;position:sticky;top:0;background:var(--panel);z-index:1;border-bottom:1px solid var(--line)}
    .stepg.on .stepgh b{color:var(--accent)}.stepcar{border:0;background:none;cursor:pointer;font-size:13px;color:var(--ink2);width:22px}
    .stepgh{flex:1;display:flex;flex-direction:column;cursor:pointer;min-width:0}.stepgh b{font-size:13px}.stepgh span{font-size:11.5px}
    .steprow{display:grid;grid-template-columns:14px minmax(0,1fr) minmax(0,1.1fr);gap:8px;align-items:center;padding:5px 12px 5px 34px;cursor:pointer;font-size:12.5px;border-bottom:1px solid var(--sunk)}
    .steprow:hover{background:var(--sunk)}.steprow.on{background:var(--accent-soft);box-shadow:inset 3px 0 0 var(--accent)}
    .stepsw{width:14px;height:14px;border-radius:3px;border:1px solid rgba(0,0,0,.15)}
    .stepnm,.stepmt{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}.stepnm small,.stepmt small{color:var(--ink2);font-size:11px}
    .stepmiss{color:#b42318;font-style:normal}.stephw{padding:4px 12px 8px 34px;font-size:11px;color:var(--ink2)}
    .stepapply{border-top:2px solid var(--line);padding:10px 12px;display:flex;flex-direction:column;gap:7px;background:var(--sunk)}
    .stepapply.off .sarow{opacity:.45;pointer-events:none}.stepapply .sah{display:flex;align-items:center;gap:8px;font-size:13px}
    .sarow{display:grid;grid-template-columns:72px 1fr auto;gap:8px;align-items:center;font-size:12.5px}.sarow input{min-width:0}
    .saeb{display:flex;gap:4px;flex-wrap:wrap;align-items:center}.sasel{font-size:11px}
    .stepdrop{margin:24px;padding:60px 24px;border:2px dashed var(--line2);border-radius:14px;display:flex;flex-direction:column;gap:8px;align-items:center;text-align:center;cursor:pointer;color:var(--ink2)}
    .stepdrop b{color:var(--ink);font-size:15px}.stepdrop:hover{border-color:var(--accent)}
    @media (max-width:900px){.stepbody{grid-template-columns:1fr;grid-template-rows:45% 55%}.stepview{border-right:0;border-bottom:1px solid var(--line)}}`;
  document.head.appendChild(css);
  root.DBStepImport = API;
})(window);
