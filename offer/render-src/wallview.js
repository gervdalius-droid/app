/* ---------------------------------------------------------------- DB_Drawings: the wall behind each cabinet (builder_patches.py)
   The piece of wall the cabinet stands at — its outline ±100 mm round it — with what is on the wall: the model's things exactly
   (layout.stepObjs from to_builder.wall_objects: utilities KOM_*, sockets, pipes, drains, radiators… from the STEP), the project's
   sockets / water / drains (layout.points), windows and doors, the neighbours. Each thing is measured from the cabinet's left
   side and from the floor (a wall cabinet: from its bottom too) and checked against the cabinet: behind its back and coming out
   of the wall more than the gap behind the back → the back needs a cut-out.
   On the cabinet sheet it goes in the right column under the exploded view (its list in the left column when the parts list
   leaves room there); with no room at all it gets a sheet of its own right after the cabinet's sheet. */
var WV = { proj:null, RM:null, infos:null, cur:null, nr:null, curLay:null, mode:null, cache:{}, on:true }, WV_PAD = 100, WV_MAXD = 8;
var WVT = {
  lt:{ title:'Siena už spintelės', sub:'±100 mm', none:'Modelyje šioje sienos vietoje nieko nėra (rozečių, vamzdžių…) — patikrinkite vietoje',
       noPlace:'Spintelė nepastatyta prie sienos — kas sienoje, nežinoma', nr:'Nr', what:'Kas', fromL:'Nuo kair.', fromF:'Nuo grind.', fromB:'Nuo apač.', size:'Dydis', note:'Pastaba',
       cut:'! IŠPJOVA', fit:'telpa tarpe', into:'į spintelę', behind:'! tikrinti', legs:'po spintele', near:'šalia', nb:'už spint. {n}',
       hit:'{t} — išpjova: {l}', hitOne:'{p} {w}×{h} (vidurys {x} nuo detalės kairio krašto, {z} nuo apačios)',
       wt:'stalviršis', leg:'kojelė', plinth:'cokolis',
       keyGap:'Matmenys iki daikto vidurio: nuo spintelės kairio šono, nuo grindų{b}. Tarpas tarp sienos ir spintelės nugaros {g} mm.', keyB:' ir nuo spintelės apačios', keyChk:'! tikrinti — už spintelės, kiek išsikiša iš sienos, nežinoma.',
       corner:'kita siena', bottomAt:'spintelės apačia {z} nuo grindų', socket:'Rozetė', socket2:'Dviguba rozetė', cold:'Šaltas vanduo', hot:'Karštas vanduo', drain:'Kanalizacija',
       window:'Langas', door:'Durys', cont:'siena už spintelės', nextSheet:'kitame lape' },
  en:{ title:'Wall behind the cabinet', sub:'±100 mm', none:'Nothing on this part of the wall in the model (sockets, pipes…) — check on site',
       noPlace:'The cabinet is not placed at a wall — what is on the wall is unknown', nr:'No', what:'What', fromL:'From left', fromF:'From floor', fromB:'From bottom', size:'Size', note:'Note',
       cut:'! CUT-OUT', fit:'fits the gap', into:'goes inside', behind:'! check', legs:'under it', near:'beside', nb:'behind {n}',
       hit:'{t} — cut-out: {l}', hitOne:'{p} {w}×{h} (middle {x} from the part’s left edge, {z} from its bottom)',
       wt:'worktop', leg:'leg', plinth:'plinth',
       keyGap:'Dimensions to the middle: from the cabinet’s left side, from the floor{b}. Gap between the wall and the cabinet’s back {g} mm.', keyB:' and from the cabinet’s bottom', keyChk:'! check — behind the cabinet, how far it comes out of the wall is unknown.',
       corner:'next wall', bottomAt:'cabinet bottom {z} from the floor', socket:'Socket', socket2:'Double socket', cold:'Cold water', hot:'Hot water', drain:'Drain',
       window:'Window', door:'Door', cont:'wall behind the cabinet', nextSheet:'on the next sheet' } };
function wvT() { return WVT[curLang] || WVT.lt; }
function wvData(c, r) {   // the cabinet's piece of wall and what is in it (wall: a along it, z from the floor; X = a − the cabinet's x)
  var key = String(c.id || c.name) + '|' + (r && r.panels ? r.panels.length : 0); if (WV.cache[key]) return WV.cache[key];
  var T = wvT(), P = WV.proj, RM = WV.RM, Lo = P && P.layout, it = Lo && Lo.items && Lo.items[c.id];
  var all = boundsOf(cabBoxes(r, { worktop:true })), own = boundsOf(cabBoxes(r, {}));
  var placed = !!(it && RM && it.wall >= 0 && Lo.walls && it.wall < Lo.walls.length);
  var z0 = placed ? RM.z0Of(c, it, Lo) : Math.max(0, -own[2][0]), x = placed ? +it.x || 0 : 0;
  var D = { c:c, placed:placed, it:it, x:x, z0:z0, X0:all[0][0] - WV_PAD, X1:all[0][1] + WV_PAD, Zlo:Math.max(0, z0 + all[2][0] - WV_PAD), Zhi:z0 + all[2][1] + WV_PAD,
    own:own, objs:[], ops:[], nbs:[], len:null, gap:null, hang:z0 + own[2][0] > 150 };
  if (placed) {
    var g = RM.geo(Lo)[it.wall]; D.len = g.len;
    D.gap = Math.max(0, RM.cabD(c) + (RM.gapOf ? +RM.gapOf(it) || 0 : 0) - own[1][1]);   // from the wall to the cabinet's back
    var inWin = function (a0, a1, zA, zB) { return a1 - x > D.X0 + 0.01 && a0 - x < D.X1 - 0.01 && zB > D.Zlo + 0.01 && zA < D.Zhi - 0.01; };
    var byPt = {};
    (Lo.stepObjs || []).forEach(function (o) { if (o.wall !== it.wall) return; if (o.pt) byPt[o.pt] = 1;
      if (inWin(+o.a0, +o.a1, +o.z0, +o.z1)) D.objs.push({ a0:+o.a0, a1:+o.a1, z0:+o.z0, z1:+o.z1, d:o.d == null ? null : +o.d, name:o.kind === 'KT' ? o.name : o.kname,
        col:o.color || '#6b4fa0', round:/^(ŠV|KV|KAN|VAMZ|DUJ|ŠILD)$/.test(o.kind) }); });
    (RM.ptsOf ? RM.ptsOf(Lo) : []).forEach(function (pt) { if (pt.wall !== it.wall || byPt[pt.id]) return; var b = RM.ptBox(pt), dd = 0;
      (RM.ptParts ? RM.ptParts(pt) : []).forEach(function (q) { dd = Math.max(dd, -q.e[2]); });
      if (inWin(b.a, b.b, b.z0, b.z1)) D.objs.push({ a0:b.a, a1:b.b, z0:b.z0, z1:b.z1, d:dd || null, name:T[pt.type] || pt.type, round:!/socket/.test(pt.type),
        col:pt.type === 'cold' ? '#1d70d6' : pt.type === 'hot' ? '#d62828' : pt.type === 'drain' ? '#60606a' : '#e89600' }); });
    (RM.opsOf ? RM.opsOf(Lo) : []).forEach(function (op) { if (op.wall !== it.wall) return; var door = RM.isDoor(op), zA = door ? 0 : +op.z, zB = zA + +op.h;
      if (inWin(+op.x, +op.x + +op.w, zA, zB)) D.ops.push({ a0:+op.x, a1:+op.x + +op.w, z0:zA, z1:zB, door:door }); });
    RM.placed(P).forEach(function (o) { if (o.c === c || o.it.wall !== it.wall) return; var inf = WV.infos && WV.infos[o.i], rr = inf && inf.r;
      var b2 = rr && rr.panels && rr.panels.length ? boundsOf(cabBoxes(rr, {})) : [[0, RM.cabW(o.c)], [0, RM.cabD(o.c)], [0, RM.cabH(o.c)]], zz = RM.z0Of(o.c, o.it, Lo), xx = +o.it.x || 0;
      if (inWin(xx + b2[0][0], xx + b2[0][1], zz + b2[2][0], zz + b2[2][1])) D.nbs.push({ a0:xx + b2[0][0], a1:xx + b2[0][1], z0:zz + b2[2][0], z1:zz + b2[2][1], n:o.i + 1 }); });
    /* what each thing means for this cabinet: the cabinet's boards, legs, plinth and worktop in the space it takes
       (from the wall out to how far it comes out of the wall) — those need a cut-out; else it fits the gap or goes into the cabinet */
    var Dw = RM.cabD(c) + (RM.gapOf ? +RM.gapOf(it) || 0 : 0), solid = cabBoxes(r, { worktop:true }).filter(function (b) { return b.p || b.leg || b.plinth || b.worktop; });
    var allB = boundsOf(solid.length ? solid : cabBoxes(r, {}));
    D.objs.sort(function (p, q) { return (p.a0 + p.a1) - (q.a0 + q.a1) || p.z0 - q.z0; });
    D.objs.forEach(function (o, i) { o.tag = 'K' + (i + 1);
      var xA = o.a0 - x, xB = o.a1 - x, zA = o.z0 - z0, zB = o.z1 - z0;
      o.ov = Math.min(xB, allB[0][1]) - Math.max(xA, allB[0][0]) > 0.3 && Math.min(zB, allB[2][1]) - Math.max(zA, allB[2][0]) > 0.3;
      if (!o.ov) { var nb = D.nbs.filter(function (n) { return Math.min(o.a1, n.a1) - Math.max(o.a0, n.a0) > 0.5 && Math.min(o.z1, n.z1) - Math.max(o.z0, n.z0) > 0.5; })[0];
        o.note = nb ? T.nb.replace('{n}', nb.n) : T.near; return; }
      if (o.d == null) { o.note = T.behind; o.chk = true; return; }
      var yA = Dw - o.d, yB = Dw;
      o.hits = solid.filter(function (b) { return Math.min(xB, b.e[0][1]) - Math.max(xA, b.e[0][0]) > 0.3 && Math.min(yB, b.e[1][1]) - Math.max(yA, b.e[1][0]) > 0.3 && Math.min(zB, b.e[2][1]) - Math.max(zA, b.e[2][0]) > 0.3; });
      if (o.hits.length) { o.note = T.cut; o.bad = true; }
      else if (o.d > D.gap + 0.5) o.note = zB <= 0.3 ? T.legs : T.into;
      else o.note = zB <= 0.3 ? T.legs : T.fit; });
  }
  WV.cache[key] = D; return D;
}
function wvRowsOf(D) {
  return D.objs.map(function (o) { var w = o.a1 - o.a0, h = o.z1 - o.z0, xc = (o.a0 + o.a1) / 2 - D.x, zc = (o.z0 + o.z1) / 2;
    var size = o.round && Math.abs(w - h) < 2 ? 'Ø' + nm(Math.round((w + h) / 2)) : nm(Math.round(w)) + '×' + nm(Math.round(h));
    var row = [o.tag, o.name, nm(Math.round(xc)), nm(Math.round(zc)), size, o.note]; row.bad = o.bad || o.chk; return row; });
}
function wvCols(D, rows, W, fs) {
  var T = wvT(), heads = [T.nr, T.what, T.fromL, T.fromF, T.size, T.note], fs0 = fs, cols;
  var tot = function () { return cols.reduce(function (a, c0) { return a + c0.w; }, 0); };
  for (;;) {
    cols = heads.map(function (h, k) { var n = Math.max(tw(h, fs) * 1.1, rows.reduce(function (a, r0) { return Math.max(a, tw(r0[k], fs) * 1.04); }, 0));
      return { w:n + 2.8, label:h, align:k >= 2 && k < 4 ? 'end' : null }; });
    if (tot() > W) cols[1].w = Math.max(tw('Kanaliz', fs) + 2.8, cols[1].w - (tot() - W));     // the name gives first
    if (tot() <= W || fs < fs0 * 0.8) break; fs *= 0.95; }                                  // then the letters, a little
  cols.fs = fs; return cols;
}
function wvKey(D) {   // under the list: where each cut-out goes (in the part's own axes), the gap behind the cabinet
  var T = wvT(), out = [];
  D.objs.forEach(function (o) { if (!o.bad) return;
    var parts = o.hits.map(function (b) { var nmP = b.worktop ? T.wt : b.leg ? T.leg : b.plinth ? T.plinth : (b.p.short || b.p.key || b.p.role), e = b.e;
      var xA = Math.max(o.a0 - D.x, e[0][0]), xB = Math.min(o.a1 - D.x, e[0][1]), zA = Math.max(o.z0 - D.z0, e[2][0]), zB = Math.min(o.z1 - D.z0, e[2][1]);
      if (b.p && e[1][1] - e[1][0] < Math.min(e[0][1] - e[0][0], e[2][1] - e[2][0]))   // a board standing across the wall (a back, a rail): where in it
        return T.hitOne.replace('{p}', nmP).replace('{w}', nm(Math.round(xB - xA))).replace('{h}', nm(Math.round(zB - zA))).replace('{x}', nm(Math.round((xA + xB) / 2 - e[0][0]))).replace('{z}', nm(Math.round((zA + zB) / 2 - e[2][0])));
      return nmP; });
    out.push('! ' + T.hit.replace('{t}', o.tag).replace('{l}', parts.join('; '))); });
  if (D.objs.some(function (o) { return o.chk; })) out.push(T.keyChk);
  if (D.objs.length) out.push(T.keyGap.replace('{g}', nm(Math.round(D.gap || 0))).replace('{b}', ''));
  return out; }
function wvDimmed(D) { return D.objs.filter(function (o) { return o.ov; }).slice(0, WV_MAXD); }
function wvNote(D) { var T = wvT(); return !D.placed ? T.noPlace : !D.objs.length ? T.none : ''; }
function wvGeom(D, s, W) {   // the picture at scale s (title, the wall, its dimensions, a note when there is nothing) and the list (rows + key lines)
  var n = wvDimmed(D).length, fs = TABLE_FS || 2.3, rh = TABLE_FS ? tRH() : 3.4, kf = TABLE_FS ? Math.max(2.3, TABLE_FS * 0.62) : 2.1, nf = 2.3;
  var Wp = (D.X1 - D.X0) * s, Hp = (D.Zhi - D.Zlo) * s, left = n ? 13 : 3, under = n ? 9.5 : 3;   // ordinate figures on the left and under it
  var w = left + Wp + 6, note = wvNote(D), noteH = note ? wrapTxt(note, Math.max(70, w), nf).length * nf * 1.3 + 1.5 : 0;
  var keyL = 0; if (W) wvKey(D).forEach(function (k) { keyL += wrapTxt(k, W, kf).length; });
  var list = D.objs.length ? (D.objs.length + 1) * rh + 3 + keyL * kf * 1.35 : 0;
  var pic = 7 + (D.hang ? 4 : 0) + Hp + under + noteH;
  return { s:s, Wp:Wp, Hp:Hp, left:left, under:under, list:list, pic:pic, fs:fs, rh:rh, kf:kf, nf:nf, note:note, noteH:noteH, w:w, h:pic + list };
}
function wvListW(D) {   // the list's own width (each column as wide as what it holds)
  var G = wvGeom(D, 1, 400), rows = wvRowsOf(D), cols = wvCols(D, rows, 1e9, G.fs); return cols.reduce(function (a, c0) { return a + c0.w; }, 0); }
function wvList(D, x, y, W) {   // the list of what is on the wall, its key under it (where the cut-outs go, the gap behind the cabinet)
  var G = wvGeom(D, 1, W), svg = ''; if (!D.objs.length) return '';
  var rows = wvRowsOf(D), cols = wvCols(D, rows, W, G.fs), Wt = cols.reduce(function (a, c0) { return a + c0.w; }, 0);
  rows.forEach(function (r0, i) { if (r0.bad) svg += '<rect x="' + f2(x) + '" y="' + f2(y + G.rh * (i + 1)) + '" width="' + f2(Wt) + '" height="' + f2(G.rh) + '" fill="#f9dcd7"/>'; });   // in the cabinet's way: its line in red
  svg += table(x, y, cols, rows, { rh:G.rh, fs:cols.fs }).svg;
  var yk = y + G.rh * (rows.length + 1) + 1.2;
  wvKey(D).forEach(function (k) { wrapTxt(k, W, G.kf).forEach(function (ln) { yk += G.kf * 1.35; svg += txt(x, yk - 0.4, ln, G.kf, { fill:/^!/.test(k) ? '#a3241a' : '#55605a' }); }); });
  return svg;
}
function wvPic(D, s, x, y, oyB0) {   // the title (its baseline at y + 3) and the picture with its dimensions; oyB0: the sheet y of its lowest wall line
  var T = wvT(), G = wvGeom(D, s), svg = '', lab = '1:' + Math.round(1 / s);
  svg += viewTitle(x, y + 3, T.title, lab);
  var ox = x + G.left, oyB = oyB0 != null ? oyB0 : y + 7 + (D.hang ? 4 : 0) + G.Hp;
  var P = function (X, Z) { return [ox + (X - D.X0) * s, oyB - (Z - D.Zlo) * s]; };   // X from the cabinet's left side, Z from the floor
  var R = function (x0, x1, z0, z1, o) { x0 = Math.max(D.X0, x0); x1 = Math.min(D.X1, x1); z0 = Math.max(D.Zlo, z0); z1 = Math.min(D.Zhi, z1); if (x1 - x0 < 0.1 || z1 - z0 < 0.1) return '';
    var a = P(x0, z1), b = P(x1, z0); return rect(a[0], a[1], b[0] - a[0], b[1] - a[1], o); };
  var A = P(D.X0, D.Zhi), B = P(D.X1, D.Zlo);
  /* the wall; past its ends the next wall seen edge on */
  var nW = D.placed && WV.proj.layout.walls ? WV.proj.layout.walls.length : 0, wi = D.placed ? D.it.wall : -1;
  var wa = D.placed && wi > 0 ? -D.x : -1e9, wb = D.placed && wi < nW - 1 ? D.len - D.x : 1e9;   // a corner only where another wall goes on (the walls' ends are not known)
  svg += R(wa, wb, D.Zlo, D.Zhi, { fill:'#f1efe9', stroke:'none' });
  [[D.X0, wa], [wb, D.X1]].forEach(function (q) { if (q[1] - q[0] < 0.5) return; svg += R(q[0], q[1], D.Zlo, D.Zhi, { fill:'#d3d6d2', stroke:'none' });
    var e = q[0] === D.X0 ? q[1] : q[0]; svg += line(P(e, D.Zlo), P(e, D.Zhi), 0.6);
    var cm = P((q[0] + q[1]) / 2, (D.Zlo + D.Zhi) / 2); if ((q[1] - q[0]) * s > 3) svg += txt(cm[0] + 0.7, cm[1], T.corner, 1.8, { anchor:'middle', fill:'#55605a', rot:-90 }); });
  svg += rect(A[0], A[1], B[0] - A[0], B[1] - A[1], { w:0.18, stroke:'#9aa19c', dash:'1.4 0.9' });
  if (D.Zlo < 0.5) { svg += line([A[0], B[1]], [B[0], B[1]], 0.55); for (var hx = 0; hx + 1.6 < B[0] - A[0]; hx += 2.4) svg += line([A[0] + hx, B[1] + 1.8], [A[0] + hx + 1.6, B[1] + 0.2], 0.14, '#6b736e'); }
  /* windows and doors in that wall */
  D.ops.forEach(function (op) { svg += R(op.a0 - D.x, op.a1 - D.x, op.z0, op.z1, { fill:'#ffffff', w:0.35 });
    var xa = Math.max(D.X0, op.a0 - D.x), xb = Math.min(D.X1, op.a1 - D.x), za = Math.max(D.Zlo, op.z0), zb = Math.min(D.Zhi, op.z1), lb = op.door ? T.door : T.window;
    if ((xb - xa) * s > tw(lb, 2) + 2 && (zb - za) * s > 3.4) { var m = P((xa + xb) / 2, (za + zb) / 2); svg += txt(m[0], m[1] + 0.7, lb, 2, { anchor:'middle', fill:'#55605a' }); } });   // its name where it fits
  /* the neighbours (thin, dashed, their numbers) and this cabinet (thick, dashed, its number in its top left corner) */
  D.nbs.forEach(function (n) { svg += R(n.a0 - D.x, n.a1 - D.x, n.z0, n.z1, { w:0.22, stroke:'#7d847f', dash:'1.6 1', fill:'#ffffff" fill-opacity="0.35' });
    var m = P((Math.max(D.X0, n.a0 - D.x) + Math.min(D.X1, n.a1 - D.x)) / 2, Math.min(D.Zhi, n.z1)); if (Math.min(D.X1, n.a1 - D.x) - Math.max(D.X0, n.a0 - D.x) > 4.6 / s) svg += balloon([m[0], m[1] + 3.2], n.n, 2.2); });
  var o0 = D.own; svg += R(o0[0][0], o0[0][1], D.z0 + o0[2][0], D.z0 + o0[2][1], { w:0.5, dash:'3 1.4', fill:'#1d2320" fill-opacity="0.04' });
  var tags = [];
  if (WV.nr != null) { var mc = P((Math.max(D.X0, o0[0][0]) + Math.min(D.X1, o0[0][1])) / 2, Math.min(D.Zhi, D.z0 + o0[2][1])); mc = [mc[0], mc[1] + 4]; svg += balloon(mc, WV.nr, 2.6); tags.push([mc[0], mc[1] + 1, 6]); }
  if (D.hang) svg += txt(A[0], A[1] - 1.4, T.bottomAt.replace('{z}', nm(Math.round(D.z0 + o0[2][0]))), 2, { fill:'#55605a' });
  /* what is on the wall: on top, in its colour, tagged (a red frame: in the cabinet's way); the tags kept off each other and off the things */
  var boxOf = function (o) { var a = P(Math.max(D.X0, o.a0 - D.x), Math.min(D.Zhi, o.z1)), b = P(Math.min(D.X1, o.a1 - D.x), Math.max(D.Zlo, o.z0)); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; };
  var things = D.objs.map(boxOf);
  D.objs.forEach(function (o) { var x0 = o.a0 - D.x, x1 = o.a1 - D.x, a = P(Math.max(D.X0, x0), Math.min(D.Zhi, o.z1)), b = P(Math.min(D.X1, x1), Math.max(D.Zlo, o.z0));
    var w = Math.max(1.1, b[0] - a[0]), h = Math.max(1.1, b[1] - a[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, red = o.bad || o.chk;
    if (o.round && Math.abs(w - h) < 0.6) svg += '<circle cx="' + f2(cx) + '" cy="' + f2(cy) + '" r="' + f2(w / 2) + '" fill="' + o.col + '" stroke="#ffffff" stroke-width="0.25"/>';
    else svg += rect(cx - w / 2, cy - h / 2, w, h, { fill:o.col, stroke:'#ffffff', w:0.25 });
    var tw0 = tw(o.tag, 2.4) + 1.8, hw0 = tw0 / 2 + 0.4, r0 = Math.max(w, h) / 2 + 1.4, tp = null;
    var free = function (p) { return p[0] - hw0 >= A[0] && p[0] + hw0 <= B[0] && p[1] - 3 >= A[1] && p[1] + 1 <= B[1] &&
      !tags.some(function (q) { return Math.abs(q[0] - p[0]) < (q[2] || tw0) / 2 + hw0 && Math.abs(q[1] - p[1]) < 4.2; }) &&
      !things.some(function (t) { return t[2] - t[0] < (B[0] - A[0]) * 0.6 && p[0] + hw0 > t[0] - 0.5 && p[0] - hw0 < t[2] + 0.5 && p[1] + 1 > t[1] - 0.5 && p[1] - 3 < t[3] + 0.5; }); };
    for (var ring = 0; ring < 6 && !tp; ring++) { var d0 = r0 + hw0 + ring * 3.2;
      [[1, -1], [-1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]].some(function (v) { var p = [cx + v[0] * d0, cy + v[1] * (h / 2 + 3.2 + ring * 3.2) + 1]; if (free(p)) { tp = p; return true; } return false; }); }
    if (!tp) tp = [Math.min(B[0] - hw0, cx + r0 + hw0), Math.max(A[1] + 3, cy - h / 2 - 2)];
    tags.push([tp[0], tp[1], tw0]);
    svg += line([cx, cy], [Math.max(tp[0] - tw0 / 2, Math.min(tp[0] + tw0 / 2, cx)), Math.max(tp[1] - 2.8, Math.min(tp[1] + 0.9, cy))], 0.2, o.col) + rect(tp[0] - tw0 / 2, tp[1] - 2.8, tw0, 3.7, { fill:'#ffffff', stroke:red ? '#c0271b' : '#3d4641', w:red ? 0.5 : 0.25 }) +
      txt(tp[0], tp[1] - 0.1, o.tag, 2.4, { anchor:'middle', bold:true, fill:red ? '#c0271b' : '#1d2320' }); });
  /* ordinate dimensions of the things behind the cabinet (to their middle): along the bottom from the cabinet's left side (0),
     on the left from the floor (as in the list); the cabinet's own edges in grey */
  var dimd = wvDimmed(D); if (dimd.length) {
    var bz = D.hang ? D.z0 + o0[2][0] : 0, yb = B[1] + 2.2, xb = A[0] - 2.2, fs0 = 2.3;
    var ordX = [{ v:0, grey:true }, { v:o0[0][1], grey:true }].concat(dimd.map(function (o) { return { v:(o.a0 + o.a1) / 2 - D.x, o:o }; }));
    var ordZ = [{ v:bz, grey:true }, { v:D.z0 + o0[2][1], grey:true }].concat(dimd.map(function (o) { return { v:(o.z0 + o.z1) / 2, o:o }; }));
    ordX = ordX.filter(function (q) { return q.v >= D.X0 - 0.5 && q.v <= D.X1 + 0.5; }).sort(function (a, b) { return a.v - b.v; });
    ordZ = ordZ.filter(function (q) { return q.v >= D.Zlo - 0.5 && q.v <= D.Zhi + 0.5; }).sort(function (a, b) { return a.v - b.v; });
    svg += line([P(ordX[0].v, 0)[0], yb], [P(ordX[ordX.length - 1].v, 0)[0], yb], 0.15, COL.dim) + line([xb, P(0, ordZ[0].v)[1]], [xb, P(0, ordZ[ordZ.length - 1].v)[1]], 0.15, COL.dim);
    var lastX = -1e9; ordX.forEach(function (q) { var px = P(q.v, 0)[0], col = q.grey ? '#7d847f' : q.o.bad ? '#c0271b' : COL.dim, lx = Math.max(px, lastX + fs0 * 1.15);
      if (q.o) svg += line([px, P(0, (q.o.z0 + q.o.z1) / 2)[1]], [px, yb], 0.12, col, '0.8 0.6');
      svg += line([px, yb - 1], [px, yb + 1], 0.25, col) + (lx > px + 0.3 ? line([px, yb + 1], [lx, yb + 2.2], 0.12, col) : '') +
        txt(lx + fs0 * 0.36, yb + 1.6, (q.v < -0.5 ? '−' : '') + nm(Math.round(Math.abs(q.v))), fs0, { anchor:'end', fill:col, rot:-90, bold:!q.grey }); lastX = lx; });
    var lastY = 1e9; ordZ.forEach(function (q) { var py = P(0, q.v)[1], col = q.grey ? '#7d847f' : q.o.bad ? '#c0271b' : COL.dim, ly = Math.min(py, lastY - fs0 * 1.15);
      if (q.o) svg += line([P((q.o.a0 + q.o.a1) / 2 - D.x, 0)[0], py], [xb, py], 0.12, col, '0.8 0.6');
      svg += line([xb - 1, py], [xb + 1, py], 0.25, col) + (ly < py - 0.3 ? line([xb - 1, py], [xb - 2.2, ly], 0.12, col) : '') +
        txt(xb - 1.6, ly + fs0 * 0.36, nm(Math.round(q.v)), fs0, { anchor:'end', fill:col, bold:!q.grey }); lastY = ly; });
  }
  if (G.note) { var yn = oyB + G.under + G.nf + 0.5; wrapTxt(G.note, Math.max(70, G.w), G.nf).forEach(function (ln) { svg += txt(x, yn, ln, G.nf, { fill:D.placed ? '#55605a' : '#7a4d12', bold:!D.placed }); yn += G.nf * 1.3; }); }
  return svg;
}
function wvDraw(D, s, x, y, W) { var G = wvGeom(D, s, W); return { svg:wvPic(D, s, x, y) + wvList(D, x, y + G.pic + 1, W), w:G.w, h:G.h + 1 }; }
/* where it goes — with the cabinet's views, at their scale:
   1) beside them in their row, its floor on the front view's floor (the views may go one scale smaller for it);
   2) under them, the cabinet in it right under the front view (again at most one scale smaller);
   3) in the free room under the views at a smaller scale (down to 1:50);
   4) in the right column under the exploded view; 5) a sheet of its own after the cabinet's.
   Its list goes beside it when there is room, else in the right column. */
function wvWanted(c) {   // a cabinet of a project laid out on walls (not one in a project without a layout)
  var P = WV.proj, RM = WV.RM; if (!WV.on || !P || !P.layout || !RM || !RM.placed) return false;
  try { return RM.placed(P).length > 0; } catch (e) { return false; } }
var WV_LW = 196, WV_AX = FR + 8 + 196 + 10;   // the left column's width, the right column of a cabinet sheet (sheetCabinet: LW, AX)
function wvBeside(D, G, W) { return D.objs.length > 0 && G.w + 8 + Math.min(wvListW(D), 150) <= (W || WV_LW); }   // its list fits beside the picture
function wvRightRoom(c, r) {   // the right column's room under the exploded view
  var nh = 0; try { nh = cabLists(c, Object.assign({}, r, { dims:dimsOf(r) })).hwList.length; } catch (e2) { nh = 0; }
  var legH = nh ? Math.ceil(nh / 4) * 15 + 2 : 0; return { W:SW - FR - WV_AX - 4, H:SH - FR - TB.h - 10 - legH - (FR + 26) }; }
function wvListRight(c, r, D) { if (!D.objs.length) return true; var R = wvRightRoom(c, r); return wvGeom(D, 1, R.W).list <= R.H * 0.62; }
function wvDenK(s) { for (var i = 0; i < DEN.length; i++) if (Math.abs(1 / DEN[i] - s) < 1e-9) return i; return 0; }
var _wvVS = viewsSize, _wvVB = viewsBlock, _wvPlan = cabPlan, _wvSheet = sheetCabinet;
function wvSideEnd(r, s, two) {   // how far right of x0 the views' row goes: the left view and its title (viewsBlock's layout)
  var b3 = boundsOf(cabBoxes(r, { worktop:true })), W = b3[0][1] - b3[0][0], Dt = b3[1][1] - b3[1][0], inner = cabBoxes(r, { fronts:false }).some(function (b) { return b.p; }) && cabBoxes(r, {}).some(function (b) { return b.front; });
  var xR = VB_LEFT + W * s + 24; if (inner && !two) xR += W * s + 10;
  return Math.max(xR + Dt * s, xR + tw(L.left, 3.2) + 3 + tw('1:25', 2.6)); }
function wvTitleW() { return tw(wvT().title, 3.2) + 3 + tw('1:50', 2.6) + 2; }
viewsSize = function (r, s, two) { var a = _wvVS(r, s, two); if (!WV.cur || !WV.mode) return a; var D; try { D = wvData(WV.cur, r); } catch (e) { return a; }
  if (WV.mode === 'note') return [a[0], a[1] + 5];
  var G = wvGeom(D, s, WV_LW);
  if (WV.mode === 'beside') return [Math.max(a[0], wvSideEnd(r, s, two) + 10 + Math.max(G.w, wvTitleW())), a[1]];
  return [Math.max(a[0], G.w), a[1] - 5 + G.pic]; };
cabPlan = function (c, r) {
  var keep = WV.cur, km = WV.mode; WV.cur = null; WV.mode = null;
  try {
    var p0 = _wvPlan(c, r); if (!wvWanted(c)) return p0;
    var D = wvData(c, r), k0 = wvDenK(p0.best.s), near = function (p) { return p && p.best && wvDenK(p.best.s) <= k0 + 1; }, ok = function (p) { return near(p) && (p.hw || !p0.hw); };
    var noteOnly = function (at) { WV.cur = c; WV.mode = 'note'; var pn = _wvPlan(c, r); pn.wv = { at:at, D:D }; return pn; };
    if (!D.placed || (!D.objs.length && !D.ops.length)) return noteOnly('note');   // nothing on that part of the wall: one line under the views
    if (!wvListRight(c, r, D)) return noteOnly('own');
    WV.cur = c; WV.mode = 'beside'; var p1 = _wvPlan(c, r);
    if (ok(p1) && wvSideEnd(Object.assign({}, r, { dims:dimsOf(r) }), p1.best.s, p1.best.two) + 10 + Math.max(wvGeom(D, p1.best.s, WV_LW).w, wvTitleW()) <= 196) { p1.wv = { at:'beside', s:p1.best.s, D:D }; return p1; }
    WV.mode = 'under'; var p2 = _wvPlan(c, r);
    if (ok(p2)) { var G2 = wvGeom(D, p2.best.s, WV_LW); p2.wv = { at:'under', s:p2.best.s, D:D, beside:wvBeside(D, G2) }; return p2; }
    WV.cur = null; WV.mode = null;
    /* the free room under the views at a smaller scale */
    var rd = Object.assign({}, r, { dims:dimsOf(r) }), top = FR + 12, bottomY = SH - FR - 4, vbB = top + _wvVS(rd, p0.best.s, p0.best.two)[1];
    var nRows = p0.nParts + 1 + (p0.hw ? 0 : 1), rh = TABLE_FS ? tRH() : 3.3, gap = Math.max(vbB + 8, bottomY - 2 - rh * nRows) - 7 - (vbB - 5) - 1;   // down to the parts list's title
    for (var k = k0; k <= k0 + 2 && k < DEN.length; k++) { var sw = 1 / DEN[k]; if (DEN[k] > 30) break; var G = wvGeom(D, sw, WV_LW); if (G.w > WV_LW) continue;
      var bes = wvBeside(D, G), need = bes ? Math.max(G.pic, 7 + wvGeom(D, sw, WV_LW - G.w - 8).list) : G.pic;
      if (need <= gap) { p0.wv = { at:'under', s:sw, D:D, beside:bes }; return p0; } }
    /* under the views at their scale, the rest of the parts list on a continuation sheet */
    if (near(p2)) { var G4 = wvGeom(D, p2.best.s, WV_LW); p2.wv = { at:'under', s:p2.best.s, D:D, beside:wvBeside(D, G4) }; return p2; }
    /* the right column */
    var R = wvRightRoom(c, r);
    for (var k2 = 0; k2 < DEN.length; k2++) { var s2 = 1 / DEN[k2], G3 = wvGeom(D, s2, R.W); if (G3.Hp > 70 || G3.w > R.W) continue; if (G3.Hp < 15) break;
      if (G3.h + 1 <= R.H * 0.5) { p0.wv = { at:'right', s:s2, D:D, h:G3.h + 1, W:R.W }; return p0; } }
    return noteOnly('own');
  } catch (e) { if (root.console) console.error('wall view', e); return _wvPlan(c, r); }
  finally { WV.cur = keep; WV.mode = km; } };
viewsBlock = function (r, s, x0, y0, two, c) { var o = _wvVB(r, s, x0, y0, two, c), lay = WV.cur === c ? WV.curLay : null; if (!lay) return o;
  try {
    if (lay.at === 'own' || lay.at === 'note') {   // one line: nothing there / on the next sheet
      var T = wvT(), D0 = lay.D, msg = lay.at === 'own' ? T.nextSheet : !D0.placed ? T.noPlace : T.none, yn = o.bottom + 3.2;
      msg = msg.charAt(0).toLowerCase() + msg.slice(1);
      wrapTxt(T.title + ': ' + msg, WV_LW, 3).forEach(function (ln, i) { o.svg += txt(x0 - 2, yn, ln, 3, { bold:lay.at === 'own', fill:lay.at === 'own' || !D0.placed ? '#7a4d12' : '#3d4641' }); yn += 3 * 1.3; });
      o.bottom = yn - 1; return o; }
    var D = lay.D, G = wvGeom(D, lay.s, WV_LW), b3 = boundsOf(cabBoxes(r, { worktop:true })), lx = x0 - 2;
    if (lay.at === 'beside') {   // in the views' row: its floor on the front view's floor (the cabinet's own z on the same height)
      var xb = x0 + wvSideEnd(r, s, two) + 10, yB = y0 + 14 + VB_TOP + (b3[2][1] - b3[2][0]) * s;
      var oyB = yB - (D.Zlo - D.z0 - b3[2][0]) * s;   // the window's lowest line: wall z Zlo = the cabinet's own z (Zlo − z0)
      o.svg += wvPic(D, lay.s, xb, y0 - 3, oyB); o.right = Math.max(o.right, xb + G.w);
      return o; }
    if (lay.at !== 'under') return o;
    var xFront = x0 + VB_LEFT - b3[0][0] * s;   // the front view's x = 0 (viewsBlock: mF = M(s, x0 + VB_LEFT − b3x0·s, …))
    var xPic = Math.max(lx - 4, xFront + D.X0 * lay.s - G.left), yPic = o.bottom - 5;   // the cabinet in it right under the front view
    xPic = Math.min(xPic, lx + WV_LW - G.w - (lay.beside ? 8 + Math.min(wvListW(D), 150) : 0));
    o.svg += wvPic(D, lay.s, xPic, yPic); var bottom = yPic + G.pic;
    if (lay.beside) { var xl = xPic + G.w + 8, Wl = lx + WV_LW - xl; o.svg += wvList(D, xl, yPic + 7, Wl); bottom = Math.max(bottom, yPic + 7 + wvGeom(D, lay.s, Wl).list); }
    o.bottom = bottom;
  } catch (e) { if (root.console) console.error('wall view', e); }
  return o; };
function sheetWallView(c, r, nr, meta, D) {   // the wall view on a sheet of its own
  var svg = sheetOpen(), aw = SW - 2 * FR - 16, ah = SH - 2 * FR - TB.h - 20, s = 1 / DEN[DEN.length - 1];
  for (var i = 0; i < DEN.length; i++) { var G1 = wvGeom(D, 1 / DEN[i], aw); if (G1.w <= aw && G1.h <= ah) { s = 1 / DEN[i]; break; } }
  var keep = WV.nr; WV.nr = nr; svg += wvDraw(D, s, FR + 8, FR + 10, aw).svg; WV.nr = keep;
  svg += titleBlock(Object.assign({}, meta, { title:L.cab + ' ' + nr + (c.name ? ' „' + c.name + '“' : '') + ' — ' + wvT().cont, scale:'1:' + Math.round(1 / s) }));
  return svg + '</svg>';
}
sheetCabinet = function (c, r, nr, meta, plan) { plan = plan || cabPlan(c, r); var keep = WV.cur, kn = WV.nr, kl = WV.curLay, km = WV.mode;
  WV.cur = plan.wv ? c : null; WV.nr = nr; WV.curLay = plan.wv || null; WV.mode = null;
  try { return _wvSheet(c, r, nr, meta, plan); } finally { WV.cur = keep; WV.nr = kn; WV.curLay = kl; WV.mode = km; } };
