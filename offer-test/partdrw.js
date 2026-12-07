/* =====================================================================
   Dėdės Baldai · the cabinet builder's part drawings (DBPartDrw) for the offer's drawing library (step-drawlib.js)
   Taken from builder/index.html by tools/make-partdrw.py on 2026-12-07 — do not edit by hand.
   ===================================================================== */
(function (page) {
'use strict';
if (!page.DBStepLib || page.DBStepLib.DBPartDrw) return;
(function (window) {
(function (root) {
"use strict";
var TXP = {
  lt:{ title:'Detalės brėžinys', param:'Parametras', value:'Reikšmė', faceA:'A pusė (1OP — viršuje)', faceA1B:'A pusė (1OP — B pusė viršuje, apversta galais)', holes:'Skylės', mark:'Žym.', dia:'Ø', depth:'Gylis', face:'Pusė', cnt:'Vnt.', thru:'kiaurai',
       fA:'A', fB:'B (apačia)', edge:'kraštas', data:'Duomenys', part:'Detalė', pos:'Poz.', cab:'Spintelė', qty:'Kiekis', size:'L × W × T', mat:'Medžiaga',
       edges:'Kraštai', grain:'Tekstūra', grainL:'išilgai L', grainW:'skersai — išilgai W', cnc:'CNC', none:'—', notes:'Pastabos', unfolded:'kraštas išskleistas',
       thick:'storis padidintas', groove:'griovelis', cut:'frezavimas', datum:'Matmenys mm. Koordinatės nuo 0,0 — A pusės kairysis apatinis kampas (CNC nulis).',
       hidden:'Brūkšninės skylės — B pusėje (matomos kiaurai detalę).', edgeB:'Kraštų skylės: atstumas nuo 0, gylis į detalę, centras — storio viduryje.',
       unfoldN:'Kraštai su skylėmis išskleisti šalia savo krašto (brūkšninės linijos jungia).', thickN:'Jų storis nubraižytas padidintas.',
       mk:'žymė', hinge:'lankstas', pin:'kaištis / ekscentr.', variant:'variantas', of:'iš', banded:'laminuotas', fac:'pagal fasadą', raw:'—', posN:'Padėtis' },
  en:{ title:'Part drawing', param:'Item', value:'Value', faceA:'Face A (1OP — up)', faceA1B:'Face A (1OP — face B up, turned end for end)', holes:'Holes', mark:'Tag', dia:'Ø', depth:'Depth', face:'Face', cnt:'Qty', thru:'through',
       fA:'A', fB:'B (under)', edge:'edge', data:'Data', part:'Part', pos:'Pos.', cab:'Cabinet', qty:'Qty', size:'L × W × T', mat:'Material',
       edges:'Edges', grain:'Grain', grainL:'along L', grainW:'across — along W', cnc:'CNC', none:'—', notes:'Notes', unfolded:'edge unfolded',
       thick:'thickness enlarged', groove:'groove', cut:'routing', datum:'Dimensions in mm. Coordinates from 0,0 — face A bottom-left corner (CNC zero).',
       hidden:'Dashed holes — on face B (seen through the part).', edgeB:'Edge bores: distance from 0, depth into the part, centre at mid-thickness.',
       unfoldN:'Edges with bores are unfolded next to their side (joined by dashed lines).', thickN:'Their thickness is drawn enlarged.',
       mk:'mark', hinge:'hinge', pin:'dowel / cam', variant:'variant', of:'of', banded:'banded', fac:'as the fronts', raw:'—', posN:'Position' }
};
var FS = 3.88;   // every text on the part sheets: 11 pt (3.88 mm) when printed on A3
var EC = { line:'#1d2320', dim:'#2a5d8f', hid:'#3d4641', ctr:'#8a918d', band:'#1d2320', fac:'#d9730d', fill:'#f6f5f1', grv:'#e4e1d8', cut:'#c9c4b6' };
function n1(v) { v = Math.round(v * 10) / 10; return String(v); }
function sig(p) {   // what the machining is — parts of one list line that differ get a sheet each
  var r = function (v) { return Math.round(v * 10); };
  return JSON.stringify([p.holes.map(function (h) { return [h.face, r(h.x), r(h.y), h.d, r(h.depth || 0), !!h.through]; }).sort(),
    p.edges.map(function (e) { return [e.edge, r(e.pos), e.d, r(e.depth)]; }).sort(), (p.grooves || []).map(function (g) { return [g.face, r(g.x0), r(g.x1), r(g.y0), r(g.y1), r(g.depth)]; }),
    (p.paths || []).length, (p.sketch || []).length]);
}
function head(K, x, y, label, scale) { return K.txt(x, y, label, FS, { bold:true }) + (scale ? K.txt(x + K.tw(label, FS) + 3, y, scale, FS, { fill:'#55605a' }) : '') + K.line([x, y + 1.4], [x + K.tw(label, FS), y + 1.4], 0.3); }
function machined(p) { return (p.holes && p.holes.length) || (p.edges && p.edges.length) || (p.grooves && p.grooves.length) || (p.paths && p.paths.length) || (p.sketch && p.sketch.length); }
/* labels spread along one axis: wanted positions → positions at least `gap` apart, as close to wanted as can be */
function spread(want, gap, lo, hi) {
  var o = want.map(function (v, i) { return { i:i, v:v, p:v }; }).sort(function (a, b) { return a.v - b.v; });
  for (var it = 0; it < 40; it++) { var moved = false;
    for (var k = 1; k < o.length; k++) { var d = o[k].p - o[k - 1].p; if (d < gap - 1e-6) { var push = (gap - d) / 2; o[k - 1].p -= push; o[k].p += push; moved = true; } }
    if (o.length) { if (lo != null && o[0].p < lo) { var s1 = lo - o[0].p; o.forEach(function (q) { q.p += s1; }); } if (hi != null && o[o.length - 1].p > hi) { var s2 = o[o.length - 1].p - hi; o.forEach(function (q) { q.p -= s2; }); } }
    if (!moved) break; }
  var out = []; o.forEach(function (q) { out[q.i] = q.p; }); return out;
}
/* what the part's position note says of its edges: "apatinis kraštas X=0", "priekis Y=DY", "lankstai Y=0 krašte" */
function edgeWords(note) {
  var out = {}, s = String(note || ''), re = /([A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]+)(?:\s+kraštas)?\s+([XY])=(0|DX|DY)/g, m;
  while ((m = re.exec(s))) { var e = (m[2] === 'X' ? 'x' : 'y') + (m[3] === '0' ? '0' : '1'); if (!out[e] && !/^(pusė|puse)$/i.test(m[1])) out[e] = m[1].toLowerCase(); }
  return out;
}
var EDGE_CODE = { y0:'L1', y1:'L2', x0:'W1', x1:'W2' };

function sheetPart(K, c, r, cabNr, g, members, vIdx, vOf, meta) {
  var L = K.L, T = TXP[K.lang] || TXP.lt, p = members[0], Lp = p.L, Wp = p.W, Tp = p.T, f2 = K.f2, txt = K.txt, line = K.line, rect = K.rect, dim = K.dim, tw = K.tw;
  var s = K.sheetOpen();
  var holes = p.holes.slice(), eb = p.edges.slice(), GR = p.grooves || [], PA = p.paths || [], SK = p.sketch || [];
  var onEdge = { y0:[], y1:[], x0:[], x1:[] }; eb.forEach(function (e) { (onEdge[e.edge] = onEdge[e.edge] || []).push(e); });
  /* ---- layout: main area left of the tables; strips for edges with bores; ordinate rows */
  var AX0 = 20, AX1 = 262, AY0 = 30, AY1 = 252;
  var stripGap = 11, ordRow = 24, ordCol = 26, ovRow = 10, edgeLab = 7;
  var has = function (e) { return onEdge[e] && onEdge[e].length > 0; };
  // scale: the part plus what goes round it must fit
  var den = [1, 2, 2.5, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 40, 50], s0 = null, kT = 0;
  for (var i = 0; i < den.length; i++) { var sc = 1 / den[i], tS = Math.max(Tp * sc, 4.2);
    var needW = Lp * sc + ordCol + ovRow + edgeLab * 2 + (has('x0') ? tS + stripGap : 0) + (has('x1') ? tS + stripGap : 0) + 6;
    var needH = Wp * sc + ordRow + ovRow + edgeLab * 2 + (has('y0') ? tS + stripGap : 0) + (has('y1') ? tS + stripGap + 4 : 0) + 6;
    if (needW <= AX1 - AX0 && needH <= AY1 - AY0) { s0 = sc; kT = tS; break; } }
  if (!s0) { s0 = 1 / 50; kT = Math.max(Tp * s0, 4.2); }
  var enl = kT > Tp * s0 + 0.01, scLabel = '1:' + n1(1 / s0);
  var leftPad = ordCol + ovRow + edgeLab + (has('x0') ? kT + stripGap : 0), botPad = ordRow + ovRow + edgeLab + (has('y0') ? kT + stripGap : 0);
  var topPad = edgeLab + (has('y1') ? kT + stripGap + 4 : 0), rightPad = edgeLab + (has('x1') ? kT + stripGap : 0);
  var totW = leftPad + Lp * s0 + rightPad, totH = topPad + Wp * s0 + botPad;
  var ox = AX0 + leftPad + ((AX1 - AX0) - totW) / 2, oy = AY0 + topPad + ((AY1 - AY0) - totH) / 2 + Wp * s0;   // sheet point of the datum 0,0
  var X = function (x) { return ox + x * s0; }, Y = function (y) { return oy - y * s0; };
  var title = L.cab + ' ' + cabNr + ' · ' + T.pos + ' ' + g.nr + ' — ' + K.groupName(members.map(function (q) { return q.short || q.role; })) + (vOf > 1 ? ' (' + T.variant + ' ' + (vIdx + 1) + ' ' + T.of + ' ' + vOf + ')' : '');
  var up1 = 'A'; try { var E0 = root.DBEngine, pr0 = E0 && E0.programs ? E0.programs(p) : null; if (pr0 && pr0.files[0] && pr0.files[0].up) up1 = pr0.files[0].up; } catch (e) { up1 = 'A'; }
  s += head(K, AX0 - 4, 24, up1 === 'A' ? T.faceA : T.faceA1B, scLabel);
  /* ---- the part */
  s += '<rect x="' + f2(X(0)) + '" y="' + f2(Y(Wp)) + '" width="' + f2(Lp * s0) + '" height="' + f2(Wp * s0) + '" fill="' + EC.fill + '" stroke="' + EC.line + '" stroke-width="0.5"/>';
  // grooves and routed paths (under the holes)
  GR.forEach(function (gv) { var hidd = gv.face === 'B', x0 = X(gv.x0), y0 = Y(gv.y1), w = (gv.x1 - gv.x0) * s0, h = (gv.y1 - gv.y0) * s0;
    s += '<rect x="' + f2(x0) + '" y="' + f2(y0) + '" width="' + f2(w) + '" height="' + f2(h) + '" fill="' + (hidd ? 'none' : EC.grv) + '" stroke="' + EC.hid + '" stroke-width="0.25"' + (hidd ? ' stroke-dasharray="1.6 0.9"' : '') + '/>'; });
  PA.forEach(function (pa) { var hidd = pa.face === 'B', pts = (pa.pts || []).map(function (q) { return f2(X(q[0])) + ',' + f2(Y(q[1])); }).join(' ');
    if (pts) s += '<polyline points="' + pts + '" fill="none" stroke="' + EC.hid + '" stroke-width="' + f2(Math.max(0.3, (pa.w || pa.d || 4) * s0)) + '" stroke-opacity="0.35"' + (hidd ? ' stroke-dasharray="1.6 0.9"' : '') + '/>'; });
  SK.forEach(function (sk) { var hidd = sk.face === 'B', pts = (sk.pts || []).map(function (q) { return f2(X(q[0])) + ',' + f2(Y(q[1])); }).join(' ');
    if (pts) s += '<poly' + (sk.closed ? 'gon' : 'line') + ' points="' + pts + '" fill="' + (sk.closed && !hidd ? (sk.thr ? '#ffffff' : EC.cut) : 'none') + '" stroke="' + EC.line + '" stroke-width="0.3"' + (hidd ? ' stroke-dasharray="1.6 0.9"' : '') + '/>'; });
  // edge banding: a heavy line just outside each banded edge; the edge's code and what the note calls it
  var words = edgeWords(p.note), fac = p.ebFac || {};
  var eSeg = { y0:[[0, 0], [Lp, 0], [0, 1]], y1:[[0, Wp], [Lp, Wp], [0, -1]], x0:[[0, 0], [0, Wp], [1, 0]], x1:[[Lp, 0], [Lp, Wp], [-1, 0]] };
  ['y0', 'y1', 'x0', 'x1'].forEach(function (e) { var sg = eSeg[e], a = [X(sg[0][0]), Y(sg[0][1])], b = [X(sg[1][0]), Y(sg[1][1])], out = [-sg[2][0], sg[2][1]];
    if (p.eb && p.eb[e]) s += line([a[0] + out[0] * 0.9, a[1] + out[1] * 0.9], [b[0] + out[0] * 0.9, b[1] + out[1] * 0.9], 1.0, fac[e] ? EC.fac : EC.band);
    var m = [(a[0] + b[0]) / 2 + out[0] * 4.6, (a[1] + b[1]) / 2 + out[1] * 4.2 + (e[0] === 'y' ? (e === 'y0' ? 2.6 : 0) : 1.4)];
    var lab = EDGE_CODE[e] + (words[e] ? ' · ' + words[e] : '');
    if (has(e) && e[0] === 'x') return;   // an unfolded edge carries its own name
    if (e[0] === 'y') s += txt(m[0], m[1] + (e === 'y0' ? 0 : 0), lab, FS, { anchor:'middle', fill:'#55605a' });
    else s += txt(m[0], m[1], lab, FS, { anchor:'middle', fill:'#55605a', rot:e === 'x0' ? -90 : 90 }); });
  /* ---- holes: letters by kind */
  var kinds = [], kindOf = function (face, d, depth, thru, mk) { var k = [thru ? 'T' : face, d, thru ? 0 : Math.round(depth * 10) / 10, mk ? 1 : 0].join('|'), f = kinds.filter(function (q) { return q.k === k; })[0];
      if (!f) { f = { k:k, face:thru ? 'T' : face, d:d, depth:depth, thru:thru, mk:mk, n:0 }; kinds.push(f); } f.n++; return f; };
  var hk = holes.map(function (h) { return kindOf(h.face, h.d, h.depth || 0, !!h.through, !!h.mark); });
  var ek = eb.map(function (e) { return kindOf('E:' + e.edge, e.d, e.depth, false, false); });
  kinds.sort(function (a, b) { var fa = a.face === 'T' ? 0 : a.face === 'A' ? 1 : a.face === 'B' ? 2 : 3, fb = b.face === 'T' ? 0 : b.face === 'A' ? 1 : b.face === 'B' ? 2 : 3; return fa - fb || b.d - a.d || a.depth - b.depth; });
  kinds.forEach(function (k, i) { k.tag = K.LETTER(i); });
  var tagAt = []; holes.forEach(function (h, i) { var cx = X(h.x), cy = Y(h.y), rr = Math.max(0.45, h.d / 2 * s0), hidd = h.face === 'B' && !h.through, k = hk[i];
    s += '<circle cx="' + f2(cx) + '" cy="' + f2(cy) + '" r="' + f2(rr) + '" fill="' + (h.through ? '#ffffff' : hidd ? 'none' : '#ffffff') + '" stroke="' + EC.line + '" stroke-width="' + (hidd ? 0.2 : 0.3) + '"' + (hidd ? ' stroke-dasharray="0.9 0.6"' : '') + '/>';
    if (h.through) s += '<circle cx="' + f2(cx) + '" cy="' + f2(cy) + '" r="' + f2(Math.max(0.25, rr * 0.45)) + '" fill="' + EC.line + '"/>';
    var cl = rr + 1.1; s += line([cx - cl, cy], [cx + cl, cy], 0.08, EC.ctr) + line([cx, cy - cl], [cx, cy + cl], 0.08, EC.ctr);
    var tx = cx + rr * 0.72 + 0.5, ty = cy - rr * 0.72 - 0.5; if (tx + FS > X(Lp) - 1) tx = cx - rr * 0.72 - 0.5 - FS * 0.7;   // near the right edge: on the left of the hole
    if (ty - FS < Y(Wp) + 1) ty = cy + rr * 0.72 + 0.5 + FS * 0.8;   // near the top edge: under it if (tagAt.some(function (q) { return q[0] === k.tag && Math.abs(q[1] - tx) < 6 && Math.abs(q[2] - ty) < 6; })) return;   // the same letter close by: once is enough
    tagAt.push([k.tag, tx, ty]); s += txt(tx, ty, k.tag, FS, { bold:true, fill:hidd ? '#6b736e' : EC.dim }); });
  /* ---- unfolded edges with bores */
  var strips = {};
  if (has('y0')) strips.y0 = { y0:Y(0) + stripGap, y1:Y(0) + stripGap + kT };
  if (has('y1')) strips.y1 = { y0:Y(Wp) - stripGap - kT, y1:Y(Wp) - stripGap };
  if (has('x0')) strips.x0 = { x0:X(0) - stripGap - kT, x1:X(0) - stripGap };
  if (has('x1')) strips.x1 = { x0:X(Lp) + stripGap, x1:X(Lp) + stripGap + kT };
  Object.keys(strips).forEach(function (e) { var st = strips[e], lab = EDGE_CODE[e] + (words[e] ? ' · ' + words[e] : '');
    if (e[0] === 'y') { s += rect(X(0), st.y0, Lp * s0, kT, { w:0.4, fill:EC.fill });
      s += line([X(0), Y(e === 'y0' ? 0 : Wp)], [X(0), e === 'y0' ? st.y0 : st.y1], 0.08, EC.ctr, '1.5 0.8') + line([X(Lp), Y(e === 'y0' ? 0 : Wp)], [X(Lp), e === 'y0' ? st.y0 : st.y1], 0.08, EC.ctr, '1.5 0.8');
      s += txt(X(0), e === 'y0' ? st.y1 + 3.2 : st.y0 - 1.2, lab, FS, { fill:'#55605a' });
      if (p.eb && p.eb[e]) s += line([X(0), e === 'y0' ? st.y0 + 0.5 : st.y1 - 0.5], [X(Lp), e === 'y0' ? st.y0 + 0.5 : st.y1 - 0.5], 1.0, fac[e] ? EC.fac : EC.band);
      var cyS = (st.y0 + st.y1) / 2; s += line([X(0) - 1.5, cyS], [X(Lp) + 1.5, cyS], 0.08, EC.ctr, '3 0.8 0.6 0.8');
      onEdge[e].forEach(function (b) { var cx = X(b.pos), rr = Math.max(0.45, b.d / 2 * (kT / Tp)); s += '<circle cx="' + f2(cx) + '" cy="' + f2(cyS) + '" r="' + f2(rr) + '" fill="#ffffff" stroke="' + EC.line + '" stroke-width="0.3"/>' + line([cx, cyS - rr - 0.9], [cx, cyS + rr + 0.9], 0.08, EC.ctr);
        var k = ek[eb.indexOf(b)]; s += txt(cx + rr + 0.4, cyS - rr - 0.2, k.tag, FS, { bold:true, fill:EC.dim }); });
      s += dim([X(Lp), st.y0], [X(Lp), st.y1], [1, 0], 3, n1(Tp), { size:FS });
    } else { s += rect(st.x0, Y(Wp), kT, Wp * s0, { w:0.4, fill:EC.fill });
      s += line([X(e === 'x0' ? 0 : Lp), Y(0)], [e === 'x0' ? st.x1 : st.x0, Y(0)], 0.08, EC.ctr, '1.5 0.8') + line([X(e === 'x0' ? 0 : Lp), Y(Wp)], [e === 'x0' ? st.x1 : st.x0, Y(Wp)], 0.08, EC.ctr, '1.5 0.8');
      s += txt((st.x0 + st.x1) / 2, Y(0) + 5.2, EDGE_CODE[e], FS, { fill:'#55605a', anchor:'middle', bold:true }); if (words[e]) s += txt((st.x0 + st.x1) / 2, Y(0) + 9.8, words[e], FS, { fill:'#55605a', anchor:'middle' });
      if (p.eb && p.eb[e]) s += line([e === 'x0' ? st.x0 + 0.5 : st.x1 - 0.5, Y(0)], [e === 'x0' ? st.x0 + 0.5 : st.x1 - 0.5, Y(Wp)], 1.0, fac[e] ? EC.fac : EC.band);
      var cxS = (st.x0 + st.x1) / 2; s += line([cxS, Y(0) + 1.5], [cxS, Y(Wp) - 1.5], 0.08, EC.ctr, '3 0.8 0.6 0.8');
      onEdge[e].forEach(function (b) { var cy = Y(b.pos), rr = Math.max(0.45, b.d / 2 * (kT / Tp)); s += '<circle cx="' + f2(cxS) + '" cy="' + f2(cy) + '" r="' + f2(rr) + '" fill="#ffffff" stroke="' + EC.line + '" stroke-width="0.3"/>' + line([cxS - rr - 0.9, cy], [cxS + rr + 0.9, cy], 0.08, EC.ctr);
        var k = ek[eb.indexOf(b)]; s += txt(cxS + rr + 0.4, cy - rr - 0.2, k.tag, FS, { bold:true, fill:EC.dim }); });
      s += dim([st.x0, Y(Wp)], [st.x1, Y(Wp)], [0, -1], 3, n1(Tp), { size:FS });
    } });
  /* ---- ordinate dimensions from the datum */
  var xs = [], ys = [], addU = function (arr, v, from) { v = Math.round(v * 10) / 10; var f = arr.filter(function (q) { return Math.abs(q.v - v) < 0.05; })[0]; if (f) { if (from != null && from < f.from) f.from = from; } else arr.push({ v:v, from:from }); };
  holes.forEach(function (h) { addU(xs, h.x, h.y); addU(ys, h.y, h.x); });
  ['y0', 'y1'].forEach(function (e) { (onEdge[e] || []).forEach(function (b) { addU(xs, b.pos, e === 'y0' ? -1 : Wp); }); });
  ['x0', 'x1'].forEach(function (e) { (onEdge[e] || []).forEach(function (b) { addU(ys, b.pos, e === 'x0' ? -1 : Lp); }); });
  GR.forEach(function (gv) { addU(xs, gv.x0, gv.y0); addU(xs, gv.x1, gv.y0); addU(ys, gv.y0, gv.x0); addU(ys, gv.y1, gv.x0); });
  SK.concat(PA).forEach(function (sk) { var P = sk.pts || []; if (!P.length) return; var bx = [Math.min.apply(null, P.map(function (q) { return q[0]; })), Math.max.apply(null, P.map(function (q) { return q[0]; }))], by = [Math.min.apply(null, P.map(function (q) { return q[1]; })), Math.max.apply(null, P.map(function (q) { return q[1]; }))];
    addU(xs, bx[0], by[0]); addU(xs, bx[1], by[0]); addU(ys, by[0], bx[0]); addU(ys, by[1], bx[0]); });
  xs = xs.filter(function (q) { return q.v > 0.05 && q.v < Lp - 0.05; }).sort(function (a, b) { return a.v - b.v; });
  ys = ys.filter(function (q) { return q.v > 0.05 && q.v < Wp - 0.05; }).sort(function (a, b) { return a.v - b.v; });
  var DC = EC.dim, fsO = FS;
  // X: along the bottom (under the unfolded front edge if there is one)
  var yBase = (strips.y0 ? strips.y0.y1 + 5.5 : Y(0) + edgeLab + 1.5), yLab = yBase + 4.2;
  var allX = [{ v:0 }].concat(xs).concat([{ v:Lp }]), wantX = allX.map(function (q) { return X(q.v); }), gotX = spread(wantX, fsO + 0.7);
  allX.forEach(function (q, i) { var x = wantX[i], xl = gotX[i], top = q.from == null ? Y(0) + 0.6 : q.from < 0 ? (strips.y0 ? strips.y0.y1 + 0.6 : Y(0) + 0.6) : Y(q.from);
    if (q.from != null && q.from >= 0) s += line([x, top], [x, Y(0)], 0.07, '#a7aeaa', '0.8 0.6');
    s += line([x, q.from != null && q.from >= 0 ? Y(0) + (strips.y0 ? 0 : 0.6) : top], [x, yBase], 0.12, DC) + line([x, yBase], [xl, yBase + 2.2], 0.12, DC) + line([xl, yBase + 2.2], [xl, yLab - 0.6], 0.12, DC);
    s += txt(xl + fsO * 0.36, yLab, n1(q.v), fsO, { fill:DC, rot:90, bold:q.v === 0 }); });
  if (strips.y0) allX.forEach(function (q) { if (q.from === -1 || q.from == null) return; s += line([X(q.v), strips.y0.y0], [X(q.v), strips.y0.y1], 0.07, '#a7aeaa', '0.8 0.6'); });
  var labH = Math.max.apply(null, allX.map(function (q) { return tw(n1(q.v), fsO); }).concat([4]));
  var yOv = yLab + labH + 4.5; s += dim([X(0), Y(0)], [X(Lp), Y(0)], [0, 1], yOv - Y(0), n1(Lp), { bold:true, size:FS });
  // Y: on the left (beyond the unfolded left edge if there is one)
  var xBase = (strips.x0 ? strips.x0.x0 - 5.5 : X(0) - edgeLab - 1.5), xLab = xBase - 4.2;
  var allY = [{ v:0 }].concat(ys).concat([{ v:Wp }]), wantY = allY.map(function (q) { return Y(q.v); }), gotY = spread(wantY, fsO + 0.7);
  allY.forEach(function (q, i) { var y = wantY[i], yl = gotY[i], st = q.from == null ? X(0) - 0.6 : q.from < 0 ? (strips.x0 ? strips.x0.x0 - 0.6 : X(0) - 0.6) : X(q.from);
    if (q.from != null && q.from >= 0) s += line([st, y], [X(0), y], 0.07, '#a7aeaa', '0.8 0.6');
    s += line([q.from != null && q.from >= 0 ? X(0) - 0.6 : st, y], [xBase, y], 0.12, DC) + line([xBase, y], [xBase - 2.2, yl], 0.12, DC) + line([xBase - 2.2, yl], [xLab + 0.6, yl], 0.12, DC);
    s += txt(xLab, yl + fsO * 0.36, n1(q.v), fsO, { fill:DC, anchor:'end', bold:q.v === 0 }); });
  if (strips.x0) allY.forEach(function (q) { if (q.from === -1 || q.from == null) return; s += line([strips.x0.x0, Y(q.v)], [strips.x0.x1, Y(q.v)], 0.07, '#a7aeaa', '0.8 0.6'); });
  var labW = Math.max.apply(null, allY.map(function (q) { return tw(n1(q.v), fsO); }).concat([4]));
  var xOv = xLab - labW - 4.5; s += dim([X(0), Y(0)], [X(0), Y(Wp)], [-1, 0], X(0) - xOv, n1(Wp), { bold:true, size:FS });
  // the datum
  s += '<circle cx="' + f2(X(0)) + '" cy="' + f2(Y(0)) + '" r="1.2" fill="none" stroke="' + DC + '" stroke-width="0.3"/>' + line([X(0) - 1.8, Y(0)], [X(0) + 1.8, Y(0)], 0.2, DC) + line([X(0), Y(0) - 1.8], [X(0), Y(0) + 1.8], 0.2, DC);
  s += K.arrowA([X(0) + 9, Y(0) - 3], [1, 0], DC) + line([X(0) + 3, Y(0) - 3], [X(0) + 8, Y(0) - 3], 0.2, DC) + txt(X(0) + 10, Y(0) - 2.2, 'X', FS, { fill:DC, bold:true });
  s += K.arrowA([X(0) + 3, Y(0) - 9], [0, -1], DC) + line([X(0) + 3, Y(0) - 3], [X(0) + 3, Y(0) - 8], 0.2, DC) + txt(X(0) + 4, Y(0) - 9.4, 'Y', FS, { fill:DC, bold:true });
  // groove sizes inside the part
  GR.forEach(function (gv) { var w = gv.x1 - gv.x0, h = gv.y1 - gv.y0, cx = X((gv.x0 + gv.x1) / 2), cy = Y((gv.y0 + gv.y1) / 2);
    s += txt(cx, cy + 0.8, T.groove + ' ' + n1(Math.min(w, h)) + ' × ' + n1(gv.depth) + (gv.face === 'B' ? ' (B)' : ''), FS, { anchor:'middle', fill:'#55605a', rot:h > w ? -90 : 0 }); });
  // grain
  var gx = X(Lp) - 2, gy = Y(Wp) + 4, vert = !!p.grainVert;
  if (vert) { s += line([X(Lp) - 4, Y(Wp) + 3], [X(Lp) - 4, Y(Wp) + 15], 0.3, '#8a7a5c') + K.arrowA([X(Lp) - 4, Y(Wp) + 2.4], [0, -1], '#8a7a5c') + K.arrowA([X(Lp) - 4, Y(Wp) + 15.6], [0, 1], '#8a7a5c'); }
  else { s += line([gx - 14, gy], [gx - 2, gy], 0.3, '#8a7a5c') + K.arrowA([gx - 1.4, gy], [1, 0], '#8a7a5c') + K.arrowA([gx - 14.6, gy], [-1, 0], '#8a7a5c'); }
  /* ---- tables on the right */
  var RX = 270, RW = 132, y = 20;
  s += head(K, RX, y + 4, T.data, ''); y += 9;
  var cnc = '', E = root.DBEngine; try { if (E && E.programs) { var pr = E.programs(p); cnc = pr.files.map(function (f) { return (f.file || '').replace(/^.*_(\dOP|ROT\w*)\.XXL$/i, '$1') + (f.up ? ' (' + f.up + ')' : ''); }).join(', '); } } catch (e) { cnc = ''; }
  var edgeRow = function (e) { var v = p.eb && p.eb[e]; return EDGE_CODE[e] + (words[e] ? ' ' + words[e] : '') + ': ' + (v ? (fac[e] ? T.fac : v) : T.raw); };
  var dRows = [[T.cab, cabNr + (c.name ? ' „' + c.name + '“' : '')], [T.pos, String(g.nr)], [T.part, K.clip(members.map(function (q) { return q.name; }).join(', '), 60)], [T.qty, String(members.length)],
    [T.size, n1(Lp) + ' × ' + n1(Wp) + ' × ' + n1(Tp)], [T.mat, p.mat || '—'], [T.edges, edgeRow('y0')], ['', edgeRow('y1')], ['', edgeRow('x0')], ['', edgeRow('x1')],
    [T.grain, vert ? T.grainW : T.grainL], [T.cnc, cnc || '—'], [T.posN, p.note || '—']];
  var dt = K.table(RX, y, [{ w:30, label:T.param }, { w:RW - 30, label:T.value }], dRows, { rh:6.4, fs:FS }); s += dt.svg; y += dt.h + 8;
  s += head(K, RX, y + 4, T.holes, ''); y += 9;
  var faceTxt = function (k) { return k.face === 'T' ? T.fA + ' → B' : k.face === 'A' ? T.fA : k.face === 'B' ? T.fB : EDGE_CODE[k.face.slice(2)] + ' ' + T.edge; };
  var hRows = kinds.map(function (k) { return [k.tag, 'Ø' + n1(k.d), k.thru ? T.thru : n1(k.depth) + (k.mk ? ' (' + T.mk + ')' : ''), faceTxt(k), String(k.n)]; });
  if (hRows.length) { var ht = K.table(RX, y, [{ w:15, label:T.mark }, { w:20, label:T.dia }, { w:36, label:T.depth }, { w:45, label:T.face }, { w:16, label:T.cnt, align:'end' }], hRows, { rh:6.4, fs:FS }); s += ht.svg; y += ht.h + 6; }
  else { s += txt(RX, y + 3, T.none, 2.4); y += 8; }
  if (GR.length) { var gRows = GR.map(function (gv, i) { return [String(i + 1), n1(gv.x0) + '–' + n1(gv.x1), n1(gv.y0) + '–' + n1(gv.y1), n1(gv.depth), gv.face]; });
    var gt = K.table(RX, y, [{ w:12, label:'#' }, { w:40, label:'X' }, { w:40, label:'Y' }, { w:22, label:T.depth }, { w:18, label:T.face }], gRows, { rh:6.4, fs:FS }); s += txt(RX, y - 1.2, T.groove, FS, { bold:true }); s += gt.svg; y += gt.h + 6; }
  var notes = [T.datum]; if (eb.length) notes.push(T.unfoldN + (enl ? ' ' + T.thickN : '')); if (holes.some(function (h) { return h.face === 'B' && !h.through; })) notes.push(T.hidden); if (eb.length) notes.push(T.edgeB);
  s += txt(RX, y + 2, T.notes, FS, { bold:true }); y += 7.5;
  notes.forEach(function (nt) { K.wrap(nt, RW, FS).forEach(function (ln) { s += txt(RX, y, ln, FS, { fill:'#3d4641' }); y += 5.0; }); y += 1.2; });
  // banding legend
  y += 1.5; s += line([RX, y], [RX + 8, y], 1.0, EC.band) + txt(RX + 10, y + 1.3, T.banded, FS); if (Object.keys(fac).some(function (k) { return fac[k]; })) s += line([RX + 48, y], [RX + 56, y], 1.0, EC.fac) + txt(RX + 58, y + 1.3, T.fac, FS);
  s += K.titleBlock(Object.assign({}, meta, { title:K.clip(T.title + ': ' + title, 70), scale:scLabel }));
  return s + '</svg>';
}

/* the cabinet's part sheets, added after its own ones */
function add(K, list, c, r, i, nm2) {
  var T = TXP[K.lang] || TXP.lt, cl = K.cabLists(c, r);
  cl.groups.forEach(function (g) {
    var vars = [], bySig = {}; g.members.forEach(function (p) { if (!machined(p)) return; var k = sig(p); if (!bySig[k]) { bySig[k] = []; vars.push(bySig[k]); } bySig[k].push(p); });
    vars.forEach(function (mem, vi) {
      list.push({ id:'c' + i + 'p' + g.nr + (vars.length > 1 ? String.fromCharCode(97 + vi) : ''), cab:i, part:true, names:mem.map(function (q) { return q.name; }),
        title:K.L.cab + ' ' + nm2 + ' — ' + T.pos + ' ' + g.nr + ' ' + K.groupName(mem.map(function (q) { return q.short || q.role; })),
        make:function (m) { return sheetPart(K, c, r, i + 1, g, mem, vi, vars.length, m); } });
    });
  });
}
root.DBPartDrw = { add:add, sheet:sheetPart, TX:TXP };
})(typeof window !== 'undefined' ? window : this);
}).call(page.DBStepLib, page.DBStepLib);
})(window);
