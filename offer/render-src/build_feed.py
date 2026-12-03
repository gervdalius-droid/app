"""Bundle the cabinet builder's own engine for the offer app: builder-feed.js

   python3 build_feed.py [path/to/builder/index.html] [out=../builder-feed.js]

   A project file of the cabinet builder ("app":"db-kurejas" — what the SolidWorks macro writes, and what the builder
   exports) → the quantities the builder itself publishes for the offer (its 67-offerfeed.js): every board by material and m²,
   cutting and banding metres, the drawer boxes made besides the parts, the worktop, every fitting. builder-sync.js prices them,
   exactly as when the builder publishes. Also the front picture of each cabinet (the builder's DBFront).

   Copied unchanged from the built builder page (app/builder/index.html, made from the design repository):
     engine.js                                    the whole cabinet engine (parts, fittings)
     DBFront                                      the front picture
     app.js: defSettings, cncFor, normCab, …       what the builder does to a cabinet when a project is opened
             engineDef, offerDrawerBox, nvoCab     the engine input and the offer feed of one cabinet
     drawings.js: pbox                            a part's extent (for the drawer boxes)
   All of it in its own scope: the page's DBEngine / DBFront (render-module.js, the 3D view) are not touched.
   The builder's own settings in this browser (localStorage dbKurejas.settings: type defaults, rules) are used when there,
   as the builder would. Run this again whenever the builder changes; it checks itself on a sample cabinet."""
import os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from jsx import func, var, block_after

R = os.path.dirname(os.path.abspath(__file__))
src_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(R, '..', '..', 'builder', 'index.html')
out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(R, '..', 'builder-feed.js')
src = open(src_path, encoding='utf-8').read()
scripts = re.findall(r'<script>(.*?)</script>', src, re.S)
def one(marker):
    hit = [s for s in scripts if marker in s[:700]]
    assert len(hit) == 1, f'{marker}: {len(hit)} blocks'
    return hit[0].strip()

engine = one('engine.js — Dėdės Baldai cabinet engine')
tail = "})(typeof window !== 'undefined' ? window : this);"
assert engine.endswith(tail), 'engine: unexpected ending'
engine = engine[:-len(tail)] + '})(ROOT);'
exp = "if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DBEngine = api;"
assert engine.count(exp) == 1, 'engine: unexpected export'
engine = engine.replace(exp, 'root.DBEngine = api;')   # always into its own scope (also under node, for the tests)

front = one('Front view of one cabinet, drawn from the engine')

# ---- fronts taller than the carcass. A project file can have them: a wardrobe's doors reaching up over the hung cabinet
#      above it (the SolidWorks macro writes cnc.fg.top < 0, e.g. -500). The builder cuts fronts at the carcass top; here
#      they are counted and drawn whole: the engine takes a negative top gap as the fronts going that much higher (hinges
#      and shelves stay in the carcass, as the engine already keeps them), and the front picture makes room above for them.
#      Patched only while the builder still cuts — once it does this itself, nothing to change and nothing is patched.
CUT = "topRef - Math.max(0, +fg.top) + gap"
if CUT in engine:
    assert engine.count(CUT) == 1
    engine = engine.replace(CUT, "topRef - (+fg.top) + gap")
VB0, VB1 = "var vbH = H + Math.max(legH, -frLow) + 14, s = '';", "n(-4 - wtT) + ' ' + n(vW) + ' ' + n(vbH + wtT)"
if VB0 in front and VB1 in front:
    front = front.replace(VB0, VB0 + "\n  var frUp = Math.max(0, Math.max.apply(null, [0].concat((vis0.drawers || []).map(function (f) { return (+f.bottom || 0) + (+f.h || 0); }), (vis0.doors || []).map(function (d) { return (+d.z || 0) + (+d.h || 0); }))) - H);   // fronts above the carcass (offer patch)")
    front = front.replace(VB1, "n(-4 - wtT - frUp) + ' ' + n(vW) + ' ' + n(vbH + wtT + frUp)")
assert front.count('window.DBFront = ') == 1, 'DBFront: unexpected export'
front = front.replace('window.DBFront = ', 'ROOT.DBFront = ')

app = [s for s in scripts if 'app.js — Dėdės Baldai spintelių kūrėjas' in s[:700]]
assert len(app) == 1, 'app.js block'
app = app[0]
drw = one('drawings.js — drawing sheets made from the engine')

FUNCS = ['num', 'clone', 'uid', 'colsOf', 'colOf', 'colWidths', 'legacyBack', 'fixCols', 'wtDefault', 'defSettings', 'cncFor',
         'newSection', 'drillList', 'applyRules', 'normCab', 'engineDef', 'offerDrawerBox', 'nvoCab']
parts = [func(app, f) for f in FUNCS]
rule_def = var(app, 'RULE_DEF')
types = var(app, 'TYPES')
norm_settings = block_after(app, '(function normSettings()')
pbox = func(drw, 'pbox')

out = '''/* =====================================================================
   Dėdės Baldai · offer app — the cabinet builder's engine, for a builder project file (e.g. from the SolidWorks macro).
   DBFeed.feed(project) → the same quantities the builder publishes for the offer (priced by builder-sync.js);
   DBFeed.front(cabinet) → its front picture { svg, vb }; DBFeed.engine, DBFeed.norm(cabinet).
   Generated by render-src/build_feed.py from the built builder page — do not edit by hand.
   Install: <script src="builder-feed.js"></script> before builder-sync.js
   ===================================================================== */
(function (window0) {
'use strict';
var ROOT = {};
''' + engine + '\n' + front + '''
var E = ROOT.DBEngine, DR = { pbox: pbox };
var T = { lt: { tBase: 'Pastatoma', tWall: 'Pakabinama', tTall: 'Aukšta', pDish: 'Indaplovė', pPanel: 'Plokštė', pBox: 'Dėžė' } };
function t(k) { return T.lt[k] !== undefined ? T.lt[k] : k; }
function L(lt) { return lt; }
function typeName(c) { if (c.kind === 'panel') return t('pPanel'); if (c.kind === 'box') return t('pBox'); return c.dishwasher ? t('pDish') : ({ 'PASTATOMOS':t('tBase'), 'PAKABINAMOS':t('tWall'), 'ŪKINĖ':t('tTall') })[c.type] || c.type; }
function store(k) { try { return JSON.parse(window0.localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
''' + '\n'.join(parts) + '\n' + pbox + '\n' + types + '\n' + rule_def + '''
var S = { lang: 'lt', proj: { cabinets: [] }, settings: Object.assign(defSettings(), store('dbKurejas.settings') || {}) };
''' + norm_settings + '''
applyRules();
function feed(p) {
  var out = [], notes = [], cabs = (p && p.cabinets || []).map(function (c) { return normCab(clone(c)); });
  S.proj = { cabinets: cabs, layout: p.layout };
  cabs.forEach(function (c, i) {
    try { var r = E.buildCabinet(engineDef(c), i, p.name || ''); out.push(nvoPM(c, r, i)); }
    catch (e) { notes.push((c.name || ('#' + (i + 1))) + ': ' + (e && e.message || e)); }
  });
  return { v: 1, pid: p.id || '', name: p.name || '', updated: p.updated || '', cabinets: out, defs: cabs, errors: notes,
           install: 0, delivery: 0, at: Date.now() };
}
/* a material chosen for one part in the offer (c.partMat[part key] = material name; 'X<n>' = the cabinet's n-th extra board):
   the builder does not know it, the offer prices that part in it. Part keys go with the feed's parts (to choose them there). */
function withPM(c) { var pm = c.partMat || {}; if (!Object.keys(pm).length) return c;
  var c2 = Object.assign({}, c); c2.extras = (c.extras || []).map(function (x, j) { return pm['X' + j] ? Object.assign({}, x, { mat: pm['X' + j] }) : x; }); return c2; }
function nvoPM(c, r, i) {
  var pm = c.partMat || {}, orig = {};
  (r.panels || []).forEach(function (p) { orig[p.key] = p.mat || ''; if (pm[p.key]) p.mat = pm[p.key]; });
  var o = nvoCab(withPM(c), r, i), np = (r.panels || []).length;
  o.parts.forEach(function (q, k) { q.key = k < np ? r.panels[k].key : 'X' + (k - np); if (pm[q.key]) q.own = true; });
  return o;
}
function cab(c, i, pname) {   /* one normalised builder cabinet → its feed entry (nvoCab) */
  var r = E.buildCabinet(engineDef(c), i || 0, pname || ''); return nvoPM(c, r, i || 0);
}
function frontOf(c, o) {   /* the builder's front picture of a (normalised) builder cabinet: as frontArtOf, without the ovens' cut-outs;
                              o.noTop: without its worktop (the Baldai view draws the worktops itself) */
  o = o || {}; c = normCab(clone(c));
  var d = engineDef(c); if (o.noTop && d.worktop) d.worktop.on = false;
  var r = E.buildCabinet(d, 0, ''), nC = colsOf(c), cw = colWidths(c), W = num(c.dishwasher ? c.dishWidth : c.W), bnd = [0];
  cw.forEach(function (w, k) { bnd.push(bnd[k] + w); }); bnd[nC] = W;
  var legH = E.legHeight(d), svg = ROOT.DBFront.svg(d, r, { bnd: bnd, sel: -1, over: [], ovens: [], legs: legH > 0, legH: legH, type: c.hang === true ? 'PAKABINAMOS' : (num(c.H) > 1000 && c.type !== 'PAKABINAMOS' ? 'ŪKINĖ' : c.type), label: c.name || '', noHit: true });
  var m = /viewBox="([-\\d.e ]+)"/.exec(svg), vb = m ? m[1].trim().split(/\\s+/).map(Number) : null;
  var up = vb ? Math.max(0, -vb[1] - 4 - (r.worktop ? num(r.worktop.T) : 0)) : 0;   // how far the picture reaches above the carcass (taller fronts)
  return { svg: svg, vb: vb, r: r, def: d, legH: legH, W: W, H: num(c.H), up: up };
}
window0.DBFeed = { feed: feed, cab: cab, front: frontOf, norm: function (c) { return normCab(clone(c)); }, engineDef: engineDef, engine: E, DBFront: ROOT.DBFront, pbox: pbox, num: num };
})(window);
'''
open(out_path, 'w', encoding='utf-8').write(out)
r = subprocess.run(['node', '--check', out_path], capture_output=True, text=True)
assert r.returncode == 0, r.stderr
print('builder-feed.js:', len(out), 'bytes')
