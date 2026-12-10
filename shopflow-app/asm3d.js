/* =====================================================================
   asm3d.js — the scanned part's cabinet in 3-D at the assembly station (Surinkimas)
   ---------------------------------------------------------------------
   For projects drawn in Brėžiniai / Offer (SolidWorks STEP): their PDF carries the cabinets'
   boards as an attachment, surinkimas-3d.json (brezinys/step-views.js → pdfTag). Each board:
     { n name, s SOLIDNAME, c label code, r role, L, W, T, o, u, v, w (a point = o + a·u + b·v − c·w,
       the cabinet's axes: x right, y front → back, z up), ol outline [[a,b]…] or none, col colour,
       box [x0,y0,z0,x1,y1,z1] for a loose board }
   Asm3D.mount(el, cab, { sel, code, onPick, L }) draws one cabinet with three.js (vendored, loaded on
   first use), the scanned part lit; returns { mark(sel, code), dispose() }.
   Turn it with a finger, pinch / wheel to zoom, tap a board to pick it. Fronts are see-through
   (Fasadai: see-through → shown → hidden), so the part inside a cabinet can be seen.
   ===================================================================== */
var Asm3D = {
  SRC: "../hub/shared/vendor/three/three.min.js",
  _p: null,
  lib() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (this._p) return this._p;
    var self = this;
    this._p = new Promise((res, rej) => {
      var s = document.createElement("script");
      s.src = self.SRC; s.async = true;
      s.onload = () => window.THREE ? res(window.THREE) : rej(new Error("three.js"));
      s.onerror = () => { self._p = null; rej(new Error("three.js")); };
      document.head.appendChild(s);
    });
    return this._p;
  },
  up(x) { return String(x || "").toUpperCase().trim(); },
  isFront(p) { return /FASAD|DURYS|FRONT|DOOR/i.test(p.r || "") || /^FASAD|^DURYS|^FRONT/i.test(p.n || ""); },
  /* which of the model's cabinets: the one holding most of these parts (SOLIDNAME / code) */
  cabinetFor(model, ids) {
    var best = null, bn = 0, set = {};
    (ids || []).forEach(v => { if (v) set[this.up(v)] = 1; });
    ((model && model.cabinets) || []).forEach(c => {
      var n = 0;
      (c.parts || []).forEach(p => { if ((p.s && set[this.up(p.s)]) || (p.c && set[this.up(p.c)])) n++; });
      if (n > bn) { bn = n; best = c; }
    });
    return best;
  },
  mount(el, cab, opt) {
    opt = opt || {};
    var self = this, L = opt.L || ((en, lt) => lt);
    var api = { mark() {}, dispose() {} }, dead = false;
    el.innerHTML = `<div class="a3d"><div class="a3d-stage"></div>
      <div class="a3d-bar">
        <button type="button" data-a3="fronts">${L("Fronts", "Fasadai")}: <b></b></button>
        <button type="button" data-a3="front">${L("Front", "Iš priekio")}</button>
        <button type="button" data-a3="iso">${L("Turn", "Pasukti")}</button>
        <button type="button" data-a3="fit">${L("Fit", "Visa")}</button>
      </div>
      <div class="a3d-cap"></div></div>`;
    var stage = el.querySelector(".a3d-stage"), cap = el.querySelector(".a3d-cap");
    this.lib().then(T => {
      if (dead) return;
      var W0 = Math.max(200, stage.clientWidth || 600), H0 = Math.max(200, stage.clientHeight || 400);
      var ren = new T.WebGLRenderer({ antialias: true, alpha: true });
      ren.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      ren.setSize(W0, H0);
      stage.appendChild(ren.domElement);
      var scene = new T.Scene();
      scene.add(new T.HemisphereLight(0xffffff, 0xb8b4aa, 0.9));
      var sun = new T.DirectionalLight(0xffffff, 0.55); sun.position.set(0.6, 1, 0.8); scene.add(sun);
      var cam = new T.PerspectiveCamera(32, W0 / H0, 5, 50000);
      var G = new T.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);   // cabinet (x, y back, z up) → three (x, y up, z towards us)
      var root = new T.Group(); scene.add(root);
      var meshes = [], box = new T.Box3();
      (cab.parts || []).forEach(p => {
        var geo, M = new T.Matrix4();
        if (p.box) {
          var b = p.box, sx = Math.max(1, b[3] - b[0]), sy = Math.max(1, b[4] - b[1]), sz = Math.max(1, b[5] - b[2]);
          geo = new T.BoxGeometry(sx, sy, sz);
          M.makeTranslation((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
        } else {
          if (!p.o || !p.u || !p.v || !p.w) return;
          var sh = new T.Shape(), ol = p.ol && p.ol.length >= 3 ? p.ol : [[0, 0], [p.L, 0], [p.L, p.W], [0, p.W]];
          ol.forEach((q, k) => k ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1]));
          geo = new T.ExtrudeGeometry(sh, { depth: p.T, bevelEnabled: false, curveSegments: 6 });
          M.set(p.u[0], p.v[0], -p.w[0], p.o[0], p.u[1], p.v[1], -p.w[1], p.o[1], p.u[2], p.v[2], -p.w[2], p.o[2], 0, 0, 0, 1);
        }
        M.premultiply(G);
        var front = self.isFront(p);
        var mat = new T.MeshLambertMaterial({ color: new T.Color(p.col || (front ? "#d8d3c8" : "#ebe7df")), side: T.DoubleSide, transparent: true, opacity: 1,
          polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
        var mesh = new T.Mesh(geo, mat); mesh.matrixAutoUpdate = false; mesh.matrix.copy(M);
        var edges = new T.LineSegments(new T.EdgesGeometry(geo, 25), new T.LineBasicMaterial({ color: 0x3b3f3c, transparent: true, opacity: 0.55 }));
        edges.matrixAutoUpdate = false; edges.matrix.copy(M);
        mesh.userData = { p: p, front: front, base: mat.color.clone(), edges: edges };
        root.add(mesh); root.add(edges); meshes.push(mesh);
        geo.computeBoundingBox(); box.union(geo.boundingBox.clone().applyMatrix4(M));
      });
      if (!meshes.length) { cap.textContent = L("No boards in this cabinet's 3-D model", "Šios spintelės 3D modelyje nėra plokščių"); return; }
      var ctr = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3()), rad = size.length() / 2;
      var V = { yaw: -0.55, pitch: 0.38, dist: rad * 4, fronts: 0 };   // fronts: 0 see-through, 1 shown, 2 hidden
      var sel = null, raf = 0;
      var draw = () => { raf = 0; if (dead) return;
        var cp = Math.cos(V.pitch);
        cam.position.set(ctr.x + V.dist * Math.sin(V.yaw) * cp, ctr.y + V.dist * Math.sin(V.pitch), ctr.z + V.dist * Math.cos(V.yaw) * cp);
        cam.lookAt(ctr); ren.render(scene, cam); };
      var redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
      var paint = () => {
        meshes.forEach(m => {
          var d = m.userData, lit = m === sel, hide = d.front && V.fronts === 2 && !lit;
          m.visible = d.edges.visible = !hide;
          m.material.color.copy(lit ? new T.Color(0x1c4fd8) : d.base);
          m.material.opacity = lit ? 1 : d.front && V.fronts === 0 ? 0.22 : sel ? 0.78 : 1;
          m.material.depthWrite = m.material.opacity >= 1;
          m.renderOrder = lit ? 5 : d.front ? 2 : 1;
          d.edges.material.color.set(lit ? 0x0b2a80 : 0x3b3f3c);
          d.edges.material.opacity = lit ? 1 : d.front && V.fronts === 0 ? 0.35 : 0.55;
        });
        var b = el.querySelector('[data-a3="fronts"] b');
        if (b) b.textContent = [L("see-through", "permatomi"), L("shown", "rodomi"), L("hidden", "paslėpti")][V.fronts];
        var p = sel && sel.userData.p;
        cap.innerHTML = p ? `<i></i>${esc(p.s || p.n || "")}${p.c ? ` · <span>${esc(p.c)}</span>` : ""}` : esc(cab.name ? (cab.no ? "SP" + cab.no + " · " : "") + cab.name : "");
        redraw();
      };
      api.mark = (s, code) => {
        var S = self.up(s), C = self.up(code);
        sel = (S || C) ? meshes.find(m => { var p = m.userData.p; return (S && self.up(p.s) === S) || (C && self.up(p.c) === C); }) || null : null;
        if (sel && sel.userData.front && V.fronts === 2) V.fronts = 0;
        paint();
      };
      /* turning, zooming, picking */
      var cvs = ren.domElement, pts = new Map(), moved = 0, pinch0 = 0, dist0 = 0;
      cvs.style.touchAction = "none";
      cvs.addEventListener("pointerdown", e => { cvs.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0;
        if (pts.size === 2) { var a = [...pts.values()]; pinch0 = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); dist0 = V.dist; } });
      cvs.addEventListener("pointermove", e => {
        var q = pts.get(e.pointerId); if (!q) return;
        var dx = e.clientX - q.x, dy = e.clientY - q.y; q.x = e.clientX; q.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
        if (pts.size === 2) { var a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); if (pinch0 > 0) V.dist = Math.max(rad * 0.6, Math.min(rad * 12, dist0 * pinch0 / d)); }
        else { V.yaw -= dx * 0.008; V.pitch = Math.max(-1.2, Math.min(1.45, V.pitch + dy * 0.006)); }
        redraw();
      });
      var end = e => {
        var tap = pts.size === 1 && moved < 8; pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
        if (!tap || e.type === "pointercancel") return;
        var r = cvs.getBoundingClientRect(), ray = new T.Raycaster();
        ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
        var hits = ray.intersectObjects(meshes.filter(m => m.visible && !(m.userData.front && V.fronts === 0 && m !== sel)), false);
        if (!hits.length) return;
        sel = hits[0].object; paint();
        if (opt.onPick) opt.onPick(sel.userData.p);
      };
      cvs.addEventListener("pointerup", end); cvs.addEventListener("pointercancel", end);
      cvs.addEventListener("wheel", e => { e.preventDefault(); V.dist = Math.max(rad * 0.6, Math.min(rad * 12, V.dist * (e.deltaY > 0 ? 1.12 : 0.89))); redraw(); }, { passive: false });
      el.querySelector(".a3d-bar").addEventListener("click", e => {
        var b = e.target.closest("[data-a3]"); if (!b) return;
        var k = b.dataset.a3;
        if (k === "fronts") V.fronts = (V.fronts + 1) % 3;
        if (k === "front") { V.yaw = 0; V.pitch = 0.08; }
        if (k === "iso") { V.yaw = V.yaw > -0.3 && V.yaw < 0.3 ? -0.55 : V.yaw < 0 ? 0.55 : -0.55; V.pitch = 0.38; }
        if (k === "fit") V.dist = rad * 4;
        paint();
      });
      var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
        var w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
        ren.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); redraw();
      }) : null;
      if (ro) ro.observe(stage);
      api.dispose = () => { dead = true; if (ro) ro.disconnect(); if (raf) cancelAnimationFrame(raf);
        meshes.forEach(m => { m.geometry.dispose(); m.material.dispose(); m.userData.edges.geometry.dispose(); m.userData.edges.material.dispose(); });
        ren.dispose(); try { ren.forceContextLoss(); } catch (e) {} };
      api.mark(opt.sel, opt.code);
      if (dead) api.dispose();
    }).catch(e => { if (!dead) cap.textContent = L("Could not load the 3-D view — check the internet connection", "Nepavyko įkelti 3D — patikrinkite internetą"); console.warn("[asm3d]", e); });
    return {
      mark: (s, c) => api.mark(s, c),
      dispose: () => { dead = true; api.dispose(); }
    };
  },
  css: `.a3d{position:relative;width:100%;height:100%;min-height:320px;background:linear-gradient(#f7f6f2,#ecebe6);border-radius:inherit;overflow:hidden}
.a3d-stage{position:absolute;inset:0}.a3d-stage canvas{display:block;width:100%!important;height:100%!important}
.a3d-bar{position:absolute;left:10px;top:10px;display:flex;gap:6px;flex-wrap:wrap}
.a3d-bar button{border:1px solid rgba(0,0,0,.14);background:rgba(255,255,255,.92);border-radius:999px;padding:7px 13px;font:600 13px system-ui,sans-serif;color:#1d2320;cursor:pointer}
.a3d-bar button b{font-weight:600;color:#1c4fd8}
.a3d-cap{position:absolute;left:12px;bottom:10px;right:12px;font:600 13px system-ui,sans-serif;color:#1d2320;text-shadow:0 1px 0 #fff;pointer-events:none}
.a3d-cap i{display:inline-block;width:10px;height:10px;border-radius:2px;background:#1c4fd8;margin-right:7px}.a3d-cap span{font-weight:500;color:#555}`
};
if (typeof document !== "undefined") { var _a3s = document.createElement("style"); _a3s.textContent = Asm3D.css; document.head.appendChild(_a3s); }
