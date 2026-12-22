"""Bundle the cabinet builder's own drawings for the offer / drawings apps: builder-drawlib.js

   python3 build_drawlib.py [path/to/builder/index.html] [out ...]      (default out: ../builder-drawlib.js)

   Copied unchanged from the built builder page (app/builder/index.html):
     engine.js, DBLook, DBFront, DBFit (Blum's models for hinges / runners), room.js, drawings.js, partdrw.js
     app.js: defSettings, cncFor, normCab, engineDef, applyRules, worktopPieces, …   as the builder opens and draws a project
   All of it in its own scope (a window of its own): the page's DBEngine / DBRoom / DBFront are not touched.
   The builder's own settings in this browser (localStorage dbKurejas.settings) are used when there, as the builder would.
   window.DBBuilderLib = { DBEngine, DBDraw, DBRoom, DBLook, DBFit, DBPartDrw, norm(c), engineDef(c), build(c, i, name), worktopPieces(proj) }.
   One addition (drawlib_textpt.json, from the drawings program): opts.textPt — the parts / fittings lists' text size in pt.
   The sheets are the builder's own; only its 3-D picture of the assembly (three.js) is not here — the sheet draws the
   assembly itself, as the builder does while three.js is not loaded. Run this again whenever the builder changes."""
import os, re, subprocess, sys, datetime, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from jsx import func, var, block_after

R = os.path.dirname(os.path.abspath(__file__))
src_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(R, '..', '..', 'builder', 'index.html')
outs = sys.argv[2:] or [os.path.join(R, '..', 'builder-drawlib.js')]
src = open(src_path, encoding='utf-8').read()
scripts = re.findall(r'<script>(.*?)</script>', src, re.S)
def one(marker):
    hit = [s for s in scripts if marker in s[:800]]
    assert len(hit) == 1, f'{marker}: {len(hit)} blocks'
    return hit[0].strip()

mods = [one('engine.js — Dėdės Baldai cabinet engine'), one('Material look, per project'), one('Front view of one cabinet, drawn from the engine'),
        one('Fittings from the makers'), one('room.js — all the furniture in one'), one('drawings.js — drawing sheets made from the engine'),
        one('partdrw.js — part drawings')]
exp = "if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DBEngine = api;"
assert mods[0].count(exp) == 1, 'engine: unexpected export'
mods[0] = mods[0].replace(exp, 'root.DBEngine = api;')
# fronts taller than the carcass (as builder-feed.js: the offer counts and draws them whole)
CUT = "topRef - Math.max(0, +fg.top) + gap"
if CUT in mods[0]:
    assert mods[0].count(CUT) == 1; mods[0] = mods[0].replace(CUT, "topRef - (+fg.top) + gap")

# bigger list text (opts.textPt — the lists' text in pt on the printed paper), as the drawings program has it: drawlib_textpt.json
#   holds the changes (the builder's line → the line with it); applied while the builder's drawings.js does not have it itself
if 'TABLE_FS' not in mods[5]:
    for old, new in json.load(open(os.path.join(R, 'drawlib_textpt.json'), encoding='utf-8')):
        assert mods[5].count(old) == 1, 'textPt patch no longer fits: ' + old[:80]
        mods[5] = mods[5].replace(old, new)

# STEP models (drawlib_step.json, from the drawings program): their worktop pieces as cut in the model (r.worktop.room — the piece
#   drawn once, at the cabinet it starts at), loose panels beside cabinets, the model's depth (c._D) in the lists
#   — and shaped boards (p.outline) drawn by their outline: in the drawings and in the part drawings (the module that has the line)
if 'wt.room' not in mods[5]:
    for old, new in json.load(open(os.path.join(R, 'drawlib_step.json'), encoding='utf-8')):
        at = [k for k in range(len(mods)) if mods[k].count(old) == 1]
        assert len(at) == 1 and sum(m.count(old) for m in mods) == 1, 'STEP patch no longer fits: ' + old[:80]
        mods[at[0]] = mods[at[0]].replace(old, new)

# text widths as Arial draws them (drawlib_textw.js / .json): a list's columns fit their longest entry, a longer one is cut with "…"
if 'function tch(' not in mods[5]:
    TWJ = open(os.path.join(R, 'drawlib_textw.js'), encoding='utf-8').read().rstrip()
    for e in json.load(open(os.path.join(R, 'drawlib_textw.json'), encoding='utf-8')):
        old, new = e[0], e[1].replace('@@TEXTW@@', TWJ)
        if len(e) > 2: mods[5] = mods[5].replace(old, new)
        else:
            assert mods[5].count(old) == 1, 'text width patch no longer fits: ' + old[:80]
            mods[5] = mods[5].replace(old, new)

# the wall behind each cabinet on its sheet ("Siena už spintelės", as the drawings program has it: db/drawings/db_drawings/wallview.js,
#   copied here as wallview.js, and its places in drawings.js, drawlib_wallview.json): the model's sockets / pipes / drains (layout.stepObjs,
#   step-cab.js wallThings), the room's points, windows and doors, ±100 mm round the cabinet, and whether its boards need a cut-out
if 'function wvData(' not in mods[5]:
    WV = open(os.path.join(R, 'wallview.js'), encoding='utf-8').read()
    for old, new in json.load(open(os.path.join(R, 'drawlib_wallview.json'), encoding='utf-8')):
        assert mods[5].count(old) == 1, 'wall view patch no longer fits: ' + old[:80]
        mods[5] = mods[5].replace(old, new.replace('@@WALLVIEW@@', WV))

app = [s for s in scripts if 'app.js — Dėdės Baldai spintelių kūrėjas' in s[:800]]
assert len(app) == 1, 'app.js block'
app = app[0]
FUNCS = ['num', 'clone', 'uid', 'colsOf', 'colOf', 'colWidths', 'legacyBack', 'fixCols', 'wtDefault', 'defSettings', 'cncFor',
         'newSection', 'drillList', 'applyRules', 'normCab', 'engineDef', 'worktopPieces']
parts = [func(app, f) for f in FUNCS]
consts = [var(app, 'RULE_DEF'), var(app, 'TYPES'), re.search(r'(?m)^var WT_MAX = [\d.]+;', app).group(0)]
norm_settings = block_after(app, '(function normSettings()')

out = '''/* =====================================================================
   Dėdės Baldai · the cabinet builder's own drawings (window.DBBuilderLib) — for the offer and the drawings app (/brezinys/)
   Generated by offer/render-src/build_drawlib.py from builder/index.html on %s — do not edit by hand.
   ===================================================================== */
(function (page) {
'use strict';
if (page.DBBuilderLib) return;
/* the builder's modules keep their libraries on "window": a window of their own here — anything else is the page's */
var own = {};
var window = new Proxy(own, {
  get: function (t, k) { if (k in t) return t[k]; if (typeof k === 'string' && /^DB/.test(k)) return undefined; var v = page[k];
    return typeof v === 'function' && typeof k === 'string' && !/^[A-Z]/.test(k) ? v.bind(page) : v; },
  set: function (t, k, v) { t[k] = v; return true; },
  has: function (t, k) { return k in t || k in page; }
});
var self = window, module = undefined, exports = undefined;
''' % datetime.date.today().isoformat()
for m in mods:
    out += '\n;' + m + '\n'
out += '''
var E = own.DBEngine;
function store(k) { try { return JSON.parse(page.localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
function save() {}
function projName() { var n = E.safeName(S.proj.name || 'PROJEKTAS'); return /[A-Za-z0-9]/.test(n) ? n : 'PROJEKTAS'; }
var T = { lt: { tBase: 'Pastatoma', tWall: 'Pakabinama', tTall: 'Aukšta', pDish: 'Indaplovė', pPanel: 'Plokštė', pBox: 'Dėžė' } };
function t(k) { return T.lt[k] !== undefined ? T.lt[k] : k; }
function L(lt) { return lt; }
function typeName(c) { if (c.kind === 'panel') return t('pPanel'); if (c.kind === 'box') return t('pBox'); return c.dishwasher ? t('pDish') : ({ 'PASTATOMOS':t('tBase'), 'PAKABINAMOS':t('tWall'), 'ŪKINĖ':t('tTall') })[c.type] || c.type; }
''' + '\n'.join(consts) + '\n' + '\n'.join(parts) + '''
var S = { lang: 'lt', proj: { cabinets: [] }, settings: Object.assign(defSettings(), store('dbKurejas.settings') || {}) };
''' + norm_settings + '''
applyRules();
page.DBBuilderLib = {
  DBEngine: E, DBDraw: own.DBDraw, DBRoom: own.DBRoom, DBLook: own.DBLook, DBFit: own.DBFit, DBPartDrw: own.DBPartDrw, win: own,
  norm: function (c) { return normCab(clone(c)); },
  engineDef: engineDef,
  build: function (c, i, pname) { return E.buildCabinet(engineDef(c), i || 0, pname || ''); },   /* c: normalised (norm) */
  worktopPieces: function (proj) { S.proj = proj; try { return worktopPieces(); } finally { S.proj = { cabinets: [] }; } }
};
})(window);
'''
for o in outs:
    open(o, 'w', encoding='utf-8').write(out)
    r = subprocess.run(['node', '--check', o], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    print(o, len(out), 'bytes')
