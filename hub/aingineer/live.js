// „Gyvai“ vaizdas — tas pats kaip worxmax (db-hub/hub/aingineer/live.js), tik Dėdės spalvos (LIME čia oranžinė, VIOLET gintarinė)
// The Live window: the design being built, as an animation of the real 3D model (preview.glb), not a row of pictures.
// Working: a stage with the true phase and a timer (an existing model stands there as a drawing while it is changed).
// Then every board is outlined, flies to its place and becomes solid; sizes are drawn; drawers and double doors open and close.
// Everything on screen is a function of the time (apply), so play, pause and dragging the slider are the same thing.
// A click picks a part: it can be made see-through or hidden, to look inside. Changes to the furniture are made in the 3D view (onEdit).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const lt = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && (n % 100 < 10 || n % 100 > 20) ? few : many;   // 1 detalė, 2 detalės, 10 detalių
const LIME = new THREE.Color(0xff5a1f), LINE = new THREE.Color(0xaeb8b1), VIOLET = new THREE.Color(0xffb347);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), out3 = k => 1 - Math.pow(1 - clamp(k), 3), io = k => { k = clamp(k); return k * k * (3 - 2 * k); };
// [pattern, order in the build, English, Lithuanian]
const JN = /^(Konfirmatai|Ekscentrikai|Kaiščiai|Lentynų laikikliai)$/;   // what joins the boards (furniture-ai/lib/connectors.js)
const PARTS = [[/^Konfirmatai/, 8.1, 'Confirmat screws', 'Konfirmatai'], [/^Ekscentrikai/, 8.2, 'Cams', 'Ekscentrikai'], [/^Kaiščiai/, 8.3, 'Dowels', 'Kaiščiai'], [/^Lentynų laikikliai/, 8.4, 'Shelf pins', 'Lentynų laikikliai'], [/^KOJA|(^|[-_ ])(LEG|KOJ)/i, 0, 'Leg', 'Kojelė'], [/^COKOL/, 0, 'Plinth', 'Cokolis'], [/^DUGNAS/, 1, 'Bottom', 'Dugnas'], [/^KAIRE/, 2, 'Left side', 'Kairys šonas'], [/^DESINE/, 2.1, 'Right side', 'Dešinys šonas'], [/^PERTVARA/, 3, 'Divider', 'Pertvara'],
  [/^JUOSTA_PRIEKIS/, 4, 'Front rail', 'Priekinė juosta'], [/^JUOSTA/, 4.1, 'Back rail', 'Galinė juosta'], [/^VIRSUS/, 4.2, 'Top', 'Viršus'], [/^(PLAUSAS|NUGARA)/, 5, 'Back panel', 'Nugara'], [/^LENTYN/, 6, 'Shelf', 'Lentyna'],
  [/^STALC\d*_DUGNAS/, 7, 'Drawer bottom', 'Stalčiaus dugnas'], [/^STALC\d*_GALAS/, 7.1, 'Drawer back', 'Stalčiaus galas'], [/^STALC/, 7.2, 'Drawer box', 'Stalčiaus dėžė'], [/^FASADAS/, 9, 'Drawer front', 'Stalčiaus fasadas'], [/^DURYS/, 9.1, 'Door', 'Durys'],
  [/^PAPILD_.*(VIRS|TOP)/, 10, 'Top board', 'Viršus'], [/^PAPILD_(COKOL|PLINTH)/, 10.05, 'Plinth', 'Cokolis'], [/^(PAPILD|SONINE)/, 10.1, 'Panel', 'Plokštė'], [/^STALVIRS/, 12, 'Worktop', 'Stalviršis']];
const PHASES = ['think', 'model', 'check', 'done'];

export function createLive(host, { lang = 'en', still = false, onTime = () => {}, onEdit } = {}) {
  const t = (en, lt) => lang === 'lt' ? lt : en, esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  host.innerHTML = `<div class="lv"><div class="lv-top"><span class="lv-badge"><i></i><b></b></span><span class="lv-hint"></span><span class="lv-back"></span><span class="lv-clock"></span></div><div class="lv-idle"></div><ol class="lv-steps"></ol><div class="lv-cap"><small></small><b></b><span></span></div><div class="lv-dims"><span></span><span></span><span></span></div><section class="lv-pick" aria-live="polite" hidden></section></div>`;
  const el = s => host.querySelector(s), badge = el('.lv-badge'), cap = el('.lv-cap'), dims = [...host.querySelectorAll('.lv-dims span')];
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); r.setPixelRatio(Math.min(2, devicePixelRatio)); r.toneMapping = THREE.LinearToneMapping; r.toneMappingExposure = 0.465; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; host.firstChild.prepend(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.01, 200), pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; const rim = new THREE.DirectionalLight(0xd9d2ff, .6), hemi = new THREE.HemisphereLight(0xffffff, 0x59615b, 0.55); scene.add(sun, sun.target, rim, rim.target, hemi);
  const ctl = new OrbitControls(cam, r.domElement); ctl.enableDamping = true; ctl.dampingFactor = 0.1; ctl.screenSpacePanning = true; let auto = true; ctl.addEventListener('start', () => { auto = false; wake(); }); ctl.addEventListener('change', () => wake());
  // the floor: a drawing grid that fades out, with a ring of light running outwards while the AI works or a part lands
  const U = { R: { value: 1 }, ring: { value: -1 }, amp: { value: 0 }, c: { value: LIME } };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U, vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz-modelMatrix[3].xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader: 'uniform float R,ring,amp;uniform vec3 c;varying vec3 w;float g(float s){vec2 q=w.xz/s,f=abs(fract(q-.5)-.5)/fwidth(q);return 1.-min(min(f.x,f.y),1.);}void main(){float d=length(w.xz)/R,f=smoothstep(3.2,.2,d);float a=(g(.1)*.10+g(.5)*.26)*f;float k=exp(-pow((d-ring)*7.,2.))*amp*f;gl_FragColor=vec4(mix(vec3(.72,.78,.74),c,clamp(k*2.,0.,1.)),a*(1.+k*4.)+k*.10);}' }));
  floor.rotation.x = -Math.PI / 2; const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.42 })); shade.rotation.x = -Math.PI / 2; shade.receiveShadow = true;
  // the light that sweeps over the model while it is being changed
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { a: { value: 0 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float a;varying vec2 u;void main(){float e=smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x);gl_FragColor=vec4(.776,.949,.306,a*e*(.10+.75*smoothstep(.985,1.,u.y)));}' })); scan.visible = false;
  const dimLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: LIME, transparent: true })); dimLines.frustumCulled = false; scene.add(floor, shade, scan, dimLines);

  let root = null, items = [], groups = [], box = new THREE.Box3(new THREE.Vector3(-.5, 0, -.3), new THREE.Vector3(.5, .8, .3)), ctr = new THREE.Vector3(), R = 1, T = 0, tb = 0, time = 0, playing = false, rate = 1, sig = new Map(), job = null, manual = 0, manualTo = 0, last = 0, awakeTill = 0, az0 = 0;
  const wake = (ms = 1500) => { awakeTill = Math.max(awakeTill, performance.now() + ms); }, busy = () => job && job.running;
  const free = o => o && o.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
  const size = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.setViewOffset(w, h, 0, h * .055, w, h); fit(); wake(); }; new ResizeObserver(size).observe(host);
  let dist = 3, vdist = 0, swing = 1.15, zoom = .22, az = -.62; const vctr = new THREE.Vector3();   // vdist, vctr: where the camera really is (it glides when an edit changes the size)
  function fit(recentre) {   // as near as the outline allows while the camera swings from side to side, with room for the captions and open drawers
    const f = box.clone(); if (groups.length) f.max.z += Math.min(.3, (box.max.z - box.min.z) * .45); const P = []; for (let i = 0; i < 8; i++) P.push(new THREE.Vector3(i & 1 ? f.max.x : f.min.x, i & 2 ? f.max.y : f.min.y, i & 4 ? f.max.z : f.min.z).sub(ctr));
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), th = tv * cam.aspect, e = .42; dist = .3;
    for (let az = -.62; az <= .56; az += .118) { const n = new THREE.Vector3(Math.sin(az) * Math.cos(e), Math.sin(e), Math.cos(az) * Math.cos(e)), x = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), y = n.clone().cross(x); for (const v of P) dist = Math.max(dist, v.dot(n) + Math.abs(v.dot(x)) / th / .93, v.dot(n) + Math.abs(v.dot(y)) / tv / .85); }
    if (recentre || auto) ctl.target.copy(ctr); ctl.minDistance = dist * .25; ctl.maxDistance = dist * 3; cam.near = dist / 200; cam.far = dist * 30; cam.updateProjectionMatrix();
  }
  const aim = (az, k = 1) => { const e = .42; cam.position.set(vctr.x + Math.sin(az) * Math.cos(e) * vdist * k, vctr.y + Math.sin(e) * vdist * k, vctr.z + Math.cos(az) * Math.cos(e) * vdist * k); cam.lookAt(vctr); };
  function stage() { const s = box.getSize(new THREE.Vector3()); box.getCenter(ctr); R = Math.max(s.x, s.y, s.z) || 1; U.R.value = R; for (const p of [floor, shade]) { p.position.set(ctr.x, box.min.y - (p === floor ? .001 : .0005), ctr.z); p.scale.setScalar(R * 8); }
    sun.position.set(ctr.x + R * 1.1, box.max.y + R * 2, ctr.z + R * 1.7); sun.target.position.copy(ctr); rim.position.set(ctr.x - R * 2, ctr.y + R, ctr.z - R * 1.6); rim.target.position.copy(ctr); const c = sun.shadow.camera; c.left = c.bottom = -R * 1.6; c.right = c.top = R * 1.6; c.near = .01; c.far = R * 8; c.updateProjectionMatrix(); fit(true); }

  // hardware comes as one mesh per kind: its separate pieces, so those of a drawer can move with it
  function islands(m) {
    const g = m.geometry, P = g.attributes.position, I = g.index; if (!I || I.count > 240000) return [m];
    const id = new Map(), rep = new Int32Array(P.count), up = []; for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map(v => Math.round(v * 20)).join(); if (!id.has(k)) { id.set(k, up.length); up.push(up.length); } rep[i] = id.get(k); }
    const find = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }; for (let i = 0; i < I.count; i += 3) { const a = find(rep[I.getX(i)]); up[find(rep[I.getX(i + 1)])] = a; up[find(rep[I.getX(i + 2)])] = a; }
    const by = new Map(); for (let i = 0; i < I.count; i += 3) { const a = find(rep[I.getX(i)]); if (!by.has(a)) by.set(a, []); by.get(a).push(I.getX(i), I.getX(i + 1), I.getX(i + 2)); }
    if (by.size < 2 || by.size > 600) return [m];
    // parts that touch belong together: pieces are joined by the drawer or cabinet they are in, later
    return [...by.values()].map(ix => { const n = new THREE.BufferGeometry(), map = new Map(), pos = [], nor = [], idx = [], N = g.attributes.normal; for (const v of ix) { if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P.getX(v), P.getY(v), P.getZ(v)); if (N) nor.push(N.getX(v), N.getY(v), N.getZ(v)); } idx.push(map.get(v)); }
      n.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (N) n.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); n.setIndex(idx); const q = new THREE.Mesh(n, m.material); q.name = m.name; m.parent.add(q); q.position.copy(m.position); q.quaternion.copy(m.quaternion); q.scale.copy(m.scale); q.updateMatrixWorld(true); q.userData.piece = true; return q; });
  }

  // which way the wood runs on the big face of a board: turning only the grain is a change too (the place and the decor stay the same)
  function grainOf(g) {
    const P = g.attributes.position, N = g.attributes.normal, V = g.attributes.uv; if (!P || !N || !V) return '';
    if (!g.boundingBox) g.computeBoundingBox(); const s = g.boundingBox.getSize(new THREE.Vector3()).toArray(), a = s.indexOf(Math.min(...s)), sum = [0, 0, 0], I = g.index, n = I ? I.count : P.count;
    for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) { const p = I ? I.getX(i + k) : i + k, q = I ? I.getX(i + (k + 1) % 3) : i + (k + 1) % 3; if (Math.abs(N.getComponent(p, a)) < .9 || Math.abs(V.getX(p) - V.getX(q)) > 1e-5) continue; for (let c = 0; c < 3; c++) sum[c] += Math.abs(P.getComponent(p, c) - P.getComponent(q, c)); }
    const m = Math.max(...sum); return m > 0 ? ':' + 'xyz'[sum.indexOf(m)] : '';
  }

  // two models of one project, part by part (a part is known by its name; 0.6 mm is the same place)
  function compare(old, list) {
    const key = i => i.comp.replace(/^SP\d+ /, '') + '|' + i.part, by = new Map(), used = new Set(), near = (a, b, d) => ['x', 'y', 'z'].every(k => Math.abs(a.b.min[k] + d[k] - b.b.min[k]) < 6e-4 && Math.abs(a.b.max[k] + d[k] - b.b.max[k]) < 6e-4), O = new THREE.Vector3(), ds = []; let known = 0;
    for (const o of old) { const k = key(o); if (!by.has(k)) by.set(k, []); by.get(k).push(o); o.look = o.sig.split('|').pop(); } for (const i of list) { i.look = i.sig.split('|').pop(); i.was = 'new'; }
    const take = (i, d, was) => { const o = (by.get(key(i)) || []).find(o => !used.has(o) && o.look === i.look && near(o, i, d)); if (!o) return false; used.add(o); i.was = was; i.from = d.clone().negate(); known++; return true; };
    for (const i of list) take(i, O, 'same');
    for (const i of list) if (i.was === 'new' && !i.hw) { const o = (by.get(key(i)) || []).find(o => !used.has(o)); if (!o) continue; const d = i.c.clone().sub(o.c); if (take(i, d, 'moved')) { if (!ds.some(q => q.distanceTo(d) < 6e-4)) ds.push(d); } else { used.add(o); o.by = i; i.was = 'changed'; known++; } }
    for (const i of list) if (i.was === 'new' && i.hw) ds.some(d => take(i, d, 'moved'));   // fittings go with the boards
    return { known, gone: old.filter(o => !used.has(o) || o.by) };
  }

  async function load(buf, { animate = true, stale } = {}) {
    const g = await new Promise((ok, bad) => new GLTFLoader().parse(buf, '', ok, bad)); if (stale && stale()) { free(g.scene); return null; } g.scene.updateMatrixWorld(true);
    const nm = o => (o.userData && o.userData.name) || o.name || '', src = []; g.scene.traverse(o => { if (o.isMesh) src.push(o); });
    const raw = []; for (const m of src) { let p = m, part = nm(m), comp = ''; while (p && p !== g.scene) { const n = nm(p); if (/:\d+$/.test(n)) { comp = n.replace(/:\d+$/, ''); break; } if (n && !(p !== m && /^(preview|live|scene|root)$/i.test(n))) part = n; p = p.parent; } const hw = /FURNIT|BLUM|HETTICH/i.test(comp); for (const q of hw ? islands(m) : [m]) raw.push({ m: q, comp, part, hw, cn: (m.userData || {}).connectors }); if (hw && raw[raw.length - 1].m !== m) m.parent.remove(m); }
    const nr = new THREE.Group(), list = raw.map(x => { const name = x.part.replace(/^SP\d+[ _]/, ''), def = PARTS.find(([re]) => re.test(name)) || (x.hw ? [0, 8, 'Fittings', 'Furnitūra'] : [0, 6.5, name.replace(/_/g, ' '), name.replace(/_/g, ' ')]);
      const b = new THREE.Box3().setFromObject(x.m), s = b.getSize(new THREE.Vector3()), mat = x.m.material; return { ...x, name, jn: x.hw && JN.test(name), order: def[1], label: t(def[2], def[3]) + (/^(FASADAS|DURYS|LENTYNA|KOJA|PERTVARA)(\d+)$/.exec(name) ? ' ' + RegExp.$2 : ''), b, s, c: b.getCenter(new THREE.Vector3()), cab: (x.part.match(/^SP\d+/) || [x.comp])[0], decor: mat.name && !/^(custom|default)?$/i.test(mat.name) && mat.name !== x.part ? mat.name : '',
        sig: [x.part, ...[b.min, b.max].flatMap(v => [v.x, v.y, v.z].map(n => Math.round(n * 2000))), mat.map ? mat.name + grainOf(x.m.geometry) : mat.color ? mat.color.getHexString() : ''].join('|') }; });
    const cabs = new Map(); for (const i of list) { if (i.hw) continue; const c = cabs.get(i.cab) || cabs.set(i.cab, { b: new THREE.Box3(), title: i.order === 12 ? '' : i.comp.replace(/^SP\d+ /, ''), top: i.order === 12 }).get(i.cab); c.b.union(i.b); }
    for (const c of cabs.values()) { c.c = c.b.getCenter(new THREE.Vector3()); c.s = c.b.getSize(new THREE.Vector3()); }
    const AX = ['x', 'y', 'z'], thin = i => AX.slice().sort((a, b) => i.s[a] - i.s[b])[0];
    // what opens: a drawer front with the box behind it, and double doors
    const opens = []; for (const f of list.filter(i => /^(FASADAS|DURYS)/.test(i.name))) { const c = cabs.get(f.cab), a = thin(f); if (a === 'y') continue; const side = a === 'x' ? 'z' : 'x', n = Math.sign(f.c[a] - c.c[a]) || 1; f.front = { a, side, n };
      const inside = i => i !== f && i.c.y > f.b.min.y - .02 && i.c.y < f.b.max.y && i.c[side] > f.b.min[side] - .005 && i.c[side] < f.b.max[side] + .005 && !i.jn && (i.cab === f.cab || i.hw);
      if (/^FASADAS/.test(f.name)) { const bx = list.filter(i => /^STALC/.test(i.name) && i.cab === f.cab && inside(i)); if (bx.length) opens.push({ kind: 'drawer', a, n, d: c.s[a] * .55, y: f.c.y, parts: [f, ...bx, ...list.filter(i => i.hw && !i.jn && inside(i))] }); }
      else { const mate = list.find(o => o !== f && /^DURYS/.test(o.name) && o.cab === f.cab && Math.abs(o.c.y - f.c.y) < .01 && Math.min(Math.abs(o.b.min[side] - f.b.max[side]), Math.abs(f.b.min[side] - o.b.max[side])) < .008); if (mate) { const lo = f.c[side] < mate.c[side]; opens.push({ kind: 'door', a, n, side, y: f.c.y, x: f.c[side], piv: new THREE.Vector3().setComponent(AX.indexOf(side), lo ? f.b.min[side] : f.b.max[side]).setComponent(AX.indexOf(a), n > 0 ? f.b.min[a] : f.b.max[a]), ang: (lo ? -1 : 1) * n * (a === 'z' ? 1 : -1) * 1.35, parts: [f] }); } } }
    // hardware inside a cabinet appears with it, a group at a time
    for (const i of list) if (i.hw) { const c = [...cabs.entries()].find(([, c]) => c.b.clone().expandByScalar(.03).containsPoint(i.c)); if (c) i.cab = c[0]; }
    // a part added by hand stands in no cabinet of its own: it belongs to the one it touches
    for (const i of list) if (!i.hw && !i.comp) { const c = [...cabs.entries()].find(([k, c]) => /^SP\d+$/.test(k) && c.b.clone().expandByScalar(.03).intersectsBox(i.b)); if (c) { i.cab = c[0]; } } if (![...list].some(i => i.cab === '')) cabs.delete('');
    // an edit: what stayed, what only moved, what changed or is new, what is gone — only that is animated
    const edit = animate && items.length && !still ? compare(items, list) : null, keys = [...cabs.keys()];
    for (const i of list) i.key = i.cab + '|' + i.part;   // what a click picks: a part, or all the fittings of one kind in a cabinet
    list.sort((a, b) => (a.order === 12) - (b.order === 12) || keys.indexOf(a.cab) - keys.indexOf(b.cab) || a.order - b.order || a.c.y - b.c.y || a.c.x - b.c.x);
    const changed = !!(edit && edit.known), moved = list.filter(i => !changed || i.was !== 'same' && i.was !== 'moved'), glide = changed ? list.filter(i => i.was === 'moved') : [], gone = changed ? edit.gone : [];
    if (changed && !moved.length && !glide.length && !gone.length) { free(g.scene); return { changed: 0 }; }   // the same model saved again
    for (const o of gone) { o.m.position.copy(o.p0); o.m.quaternion.copy(o.q0); o.m.updateMatrixWorld(true); }
    nr.updateMatrixWorld(true); for (const i of list) nr.attach(i.m); for (const o of gone) nr.attach(o.m);
    if (root) { scene.remove(root); free(root); } root = nr; scene.add(nr); box = new THREE.Box3(); list.forEach(i => box.union(i.b)); stage();
    // the time table: about 0.4 s a part, the whole build in 14 s at most; an edit is shorter: first what moves, then what is new
    const steps = []; for (const i of moved) { const p = steps[steps.length - 1]; if (p && p.cab === i.cab && (i.hw && p.hw || i.order === 0 && p.order === 0)) p.list.push(i); else steps.push({ cab: i.cab, hw: i.hw, order: i.order, list: [i] }); }
    const gap = Math.min(.42, (changed ? 4 : 13) / Math.max(1, steps.length)), dur = Math.max(.75, Math.min(1.1, gap * 3)); let at = .35; tb = 0;
    if (glide.length) { for (const i of glide) { i.t0 = at; i.dur = 1; } glide.t0 = at; at += 1.05; } else if (changed && gone.length && !moved.length) at += .7;
    for (const s of steps) { for (const i of s.list) { i.t0 = at; i.dur = dur; } s.t0 = at; at += gap; } tb = moved.length ? at + dur : at; const show = changed ? opens.filter(o => o.parts.some(i => i.was !== 'same' && i.was !== 'moved')) : opens; opens.forEach(o => { o.w = -1; }); T = tb + 1.1 + (show.length ? 3.1 : .6);
    for (const o of gone) { const n = o.by && o.by.t0; o.t1 = n == null ? .35 : n + .15; }
    for (const i of list) {
      const c = cabs.get(i.cab) || { c: ctr, s: box.getSize(new THREE.Vector3()) }, m = i.m, a = thin(i), src = m.material, off = new THREE.Vector3(), reach = clamp(Math.max(c.s.x, c.s.y, c.s.z) * .55, .25, 1.1);
      if (i.t0 == null) { i.t0 = -99; i.dur = 1; }
      if (i.was === 'moved') off.copy(i.from); else if (i.was === 'changed') off.set(0, 0, 0); else if (i.order === 0) off.y = -reach * .4; else if (/^STALC/.test(i.name)) { const o = opens.find(o => o.parts.includes(i)); o ? off[o.a] = o.n * reach * 1.1 : off.z = reach; } else if (!i.hw) off[a] = (Math.sign(+(i.c[a] - c.c[a]).toFixed(4)) || 1) * reach;
      const mat = new THREE.MeshStandardMaterial({ color: src.color ? src.color.clone() : 0xcccccc, map: src.map || null, roughness: .6, metalness: i.hw ? .35 : 0, envMapIntensity: .9, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }); m.material = mat; m.receiveShadow = true;
      const ln = i.hw && i.m.geometry.index && i.m.geometry.index.count > 900 ? null : new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), new THREE.LineBasicMaterial({ transparent: true })); if (ln) m.add(ln);
      Object.assign(i, { off, mat, ln, p0: m.position.clone(), q0: m.quaternion.clone(), ang: 0, sh: new THREE.Vector3() });
    }
    items = list; groups = opens.sort((a, b) => a.y - b.y || (a.x || 0) - (b.x || 0));
    // the lowest drawer opens most: like stairs
    fit(); for (const g of groups) { const col = groups.filter(o => o.kind === 'drawer' && g.kind === 'drawer' && o.parts[0].cab === g.parts[0].cab && Math.abs(o.parts[0].c[g.parts[0].front.side] - g.parts[0].c[g.parts[0].front.side]) < .05), n = col.indexOf(g); g.far = col.length > 1 ? 1 - .62 * n / (col.length - 1) : .85; }
    sig = new Map(list.map((i, k) => [k, i.sig])); steps.forEach((s, k) => { s.n = k + 1; }); items.count = steps.length; if (glide.length) steps.unshift({ t0: glide.t0, n: 0, glide, list: glide }); show.sort((a, b) => groups.indexOf(a) - groups.indexOf(b)).forEach((o, k) => { o.w = k; }); items.waves = show.length; items.gone = gone; items.steps = steps; items.cabs = cabs; items.changed = changed; items.total = list.filter(i => !i.hw).length;
    keepLooks(changed); dimGeo(); manual = manualTo = 0; swing = changed ? .35 : 1.15; zoom = changed ? 0 : .22; if (!changed) { auto = true; az0 = -.62; vdist = 0; } else if (auto) az0 = az; capKey = ''; time = animate && !still ? 0 : T; playing = animate && !still; apply(time); wake(4000); return { changed: moved.length + glide.length + gone.length };
  }

  // width, height and depth, drawn as on a drawing
  let dimPts = [];
  function dimGeo() { const e = R * .09, k = R * .02, a = box.min, b = box.max, V = (x, y, z) => new THREE.Vector3(x, y, z);
    dimPts = [[V(a.x, a.y, b.z + e), V(b.x, a.y, b.z + e), V(0, 0, k)], [V(a.x - e, a.y, b.z), V(a.x - e, b.y, b.z), V(k, 0, 0)], [V(b.x + e, a.y, a.z), V(b.x + e, a.y, b.z), V(k, 0, 0)]]; const s = box.getSize(new THREE.Vector3()); [s.x, s.y, s.z].forEach((v, i) => { dims[i].textContent = Math.round(v * 1000); }); }
  function drawDims(k) { const p = []; for (const [a, b, n] of dimPts) { const m = a.clone().add(b).multiplyScalar(.5), x = m.clone().lerp(a, out3(k)), y = m.clone().lerp(b, out3(k)); p.push(x, y, x.clone().add(n), x.clone().sub(n), y.clone().add(n), y.clone().sub(n)); } dimLines.geometry.dispose(); dimLines.geometry = new THREE.BufferGeometry().setFromPoints(p); dimLines.material.opacity = clamp(k * 2) * .9; dimLines.visible = k > 0 && !!root; }
  function labels(k) { const w = host.clientWidth, h = host.clientHeight; dimPts.forEach(([a, b], i) => { const v = a.clone().add(b).multiplyScalar(.5).project(cam), d = dims[i]; d.style.opacity = root ? clamp(k * 2 - 1) : 0; d.style.transform = `translate(-50%,-50%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`; }); }

  const wave = (n, i, x) => { const st = Math.min(.22, .9 / Math.max(1, n)); return io((x - i * st) / .8) - io((x - 1.75 - i * st * .6) / .8); };
  const tmp = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), q1 = new THREE.Quaternion();
  let capKey = '';
  function apply(tm) {
    time = tm; const ghost = busy() && !job.fresh && root;
    const x = tm - tb - .75, open = groups.map(g => still || g.w < 0 ? manual : Math.max(manual, wave(items.waves, g.w, x)));
    for (const i of items) { i.sh.set(0, 0, 0); i.ang = 0; i.piv = null; } groups.forEach((g, k) => { for (const i of g.parts) { if (g.kind === 'drawer') i.sh[g.a] = g.n * g.d * g.far * open[k]; else { i.ang = g.ang * open[k]; i.piv = g.piv; } } });
  let ring = 0; const wide = Math.max(0, ...open); for (const i of items) {
      const k = (tm - i.t0) / i.dur, m = i.m, gl = i.was === 'moved' && items.changed; m.visible = (gl || k > 0) && !looks.hidden.has(i.key); if (!m.visible) continue;
      const on = picked.has(i.key), hov = hover === i.key, faint = looks.faint.has(i.key);
      const mv = gl ? io(k) : out3((k - .3) / .7), solid = (faint ? on ? .24 : jon ? .07 : .16 : 1) * (ghost ? on ? .6 : .10 : items.changed && (gl || i.t0 < -9) ? clamp(.1 + tm * 2.2)  : clamp((k - .32) / .4)), hit = gl || i.t0 < -9 ? 0 : clamp(1 - (k - .92) * 1.6) * clamp((k - .75) * 5);
      m.position.copy(i.p0).addScaledVector(i.off, 1 - mv).add(i.sh); m.quaternion.copy(i.q0); if (i.ang) { q1.setFromAxisAngle(Y, i.ang); tmp.copy(m.position).sub(i.piv); tmp.y = 0; const y = m.position.y; tmp.applyQuaternion(q1).add(i.piv); m.position.set(tmp.x, y, tmp.z); m.quaternion.premultiply(q1); }
      i.mat.opacity = solid; const top = jon && i.jn, tr = solid < 1 || top; if (i.mat.transparent !== tr) { i.mat.transparent = tr; i.mat.needsUpdate = true; } i.mat.depthWrite = !tr; m.castShadow = solid > .6; i.mat.emissive.copy(LIME); i.mat.emissiveIntensity = Math.max(hit * .22, on ? .34 : hov ? .1 : 0);
      if (i.jn && i.mat.depthTest === top) { i.mat.depthTest = !top; m.renderOrder = top ? 9 : 0; } if (top && !on) { i.mat.emissive.copy(i.mat.color); i.mat.emissiveIntensity = 1.1; }   // the connectors' view: bright, over the boards
      if (i.ln) { const w = ghost ? 0 : gl ? clamp(tm * 2) : clamp((k - .8) * 2); i.ln.material.color.copy(ghost ? LIME : LIME).lerp(LINE, w); i.ln.material.opacity = ghost ? .5 : clamp(gl ? 1 : k * 4) * (1 - w * .62); if (on) { i.ln.material.color.copy(LIME); i.ln.material.opacity = 1; } } ring = Math.max(ring, hit);
    }
    for (const o of items.gone || []) { const a = ghost ? 0 : 1 - clamp((tm - o.t1) / .55); o.m.visible = a > 0 && !o.unseen; o.m.castShadow = a > .6; o.mat.opacity = a * clamp(.1 + tm * 2.2); if (!o.mat.transparent) { o.mat.transparent = true; o.mat.needsUpdate = true; } if (o.ln) { o.ln.material.color.copy(VIOLET); o.ln.material.opacity = a; } }
    if (!busy()) { U.amp.value = ring * .5; U.ring.value = .5 + (1 - ring) * .8; }
    const dk = ghost ? 0 : clamp((tm - tb) / .8) * (1 - clamp(wide * 3)); drawDims(dk); labels.k = dk;
    // the caption: which part, its size, its board
    const s = !ghost && items.steps && (items.steps.filter(s => s.t0 <= tm).pop() || tm < tb && items.steps[0]), done = !s || tm >= tb, key = ghost ? 'g' : done ? 'd' + items.changed : s.n; if (key !== capKey) { capKey = key; const [a, b, c] = cap.children;
      if (ghost || !root) cap.classList.remove('on'); else if (done) { const sz = box.getSize(new THREE.Vector3()), mm = v => Math.round(v * 1000), all = [...items.cabs.values()].filter(c => !c.top && c.title), n = all.length, one = all[0] || {}; a.textContent = items.changed ? t('Updated', 'Atnaujinta') : t('Finished', 'Baigta'); b.textContent = n === 1 && one.title ? one.title : (n || 1) + ' ' + t('pieces', lt(n || 1, 'gaminys', 'gaminiai', 'gaminių')); c.textContent = `${mm(sz.x)} × ${mm(sz.y)} × ${mm(sz.z)} mm · ${items.total} ${t('parts', lt(items.total, 'detalė', 'detalės', 'detalių'))}`; cap.classList.add('on'); }
      else if (s.glide) { const i = s.glide.reduce((a, b) => b.from.length() > a.from.length() ? b : a), d = i.from.clone().negate(), k = ['x', 'y', 'z'].sort((p, q) => Math.abs(d[q]) - Math.abs(d[p]))[0], w = { x: [t('to the right', 'į dešinę'), t('to the left', 'į kairę')], y: [t('up', 'aukštyn'), t('down', 'žemyn')], z: [t('forward', 'į priekį'), t('back', 'atgal')] }[k][d[k] > 0 ? 0 : 1]; a.textContent = t('Moving', 'Perkeliama'); b.textContent = `${Math.round(Math.abs(d[k]) * 1000)} mm ${w}`; c.textContent = `${s.glide.filter(q => !q.hw).length} ${t('parts', 'detalės')}`; cap.classList.add('on'); }
      else { const i = s.list[0], mm = [i.s.x, i.s.y, i.s.z].map(v => Math.round(v * 1000)).sort((p, q) => q - p), cb = items.cabs.get(s.cab); a.textContent = `${s.n}/${items.count}${cb && cb.title ? ' · ' + cb.title : ''}`; b.textContent = i.label + (s.list.length > 1 && !s.hw ? ' × ' + s.list.length : ''); c.textContent = s.hw ? t('hinges, runners', 'lankstai, bėgeliai') : mm.join(' × ') + ' mm' + (i.decor ? ' · ' + i.decor : ''); cap.classList.add('on'); }
      if (!still) { cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); } }
    onTime({ time, T, playing });
  }

  // ---------- picking parts: see-through, hidden, only this ----------
  // the looks stay while the same project is changed; every step can be undone
  let jon = false, looks = { hidden: new Set(), faint: new Set() }, undo = [], hover = null, over = false;
  const picked = new Set(), of = k => items.filter(i => i.key === k), redraw = () => { apply(time); wake(300); };
  const setLooks = f => { undo.push({ hidden: new Set(looks.hidden), faint: new Set(looks.faint) }); f(); for (const k of picked) if (looks.hidden.has(k)) picked.delete(k); panel(); redraw(); };
  function keepLooks(changed) {   // a new model: what was changed or added is shown again, so that the change can be seen
    const have = new Set(items.map(i => i.key)), fresh = new Set(changed ? items.filter(i => i.was === 'new' || i.was === 'changed').map(i => i.key) : []);
    for (const o of items.gone || []) o.unseen = looks.hidden.has(o.key);   // removed now, but it was hidden: it does not fade out
    for (const s of [looks.hidden, looks.faint]) for (const k of s) if (!have.has(k) || fresh.has(k)) s.delete(k);
    undo = []; hover = null; picked.clear(); panel();
  }
  function choose(k, add) { if (!add) { const had = picked.size === 1 && picked.has(k); picked.clear(); if (k && !had) picked.add(k); } else if (k) picked.has(k) ? picked.delete(k) : picked.add(k);
    if (picked.size && playing) { playing = false; onTime({ time, T, playing }); } panel(); redraw(); }
  const pk = el('.lv-pick'), back = el('.lv-back');
  function panel() {
    const n = looks.hidden.size + looks.faint.size, btn = (a, txt, on) => `<button type="button" data-a="${a}"${on == null ? '' : ` aria-pressed="${on}"`}>${txt}</button>`;
    host.firstChild.classList.toggle('picked', picked.size > 0); el('.lv-hint').textContent = root && !n && !picked.size ? t('Click a part to see through it or hide it', 'Spustelėkite detalę — peršviesti ar paslėpti') : '';
    const jt = items.some(i => i.jn); jon = jt && items.every(i => i.jn || looks[i.hw ? 'hidden' : 'faint'].has(i.key));
    back.innerHTML = (jt ? btn('jt', t('Connectors', 'Jungtys'), jon) : '') + (undo.length ? btn('undo', t('Undo', 'Atšaukti')) : '') + (n ? btn('all', `${t('Show all', 'Rodyti viską')} (${n})`) : '');
    pk.hidden = !picked.size; if (!picked.size) { pk.innerHTML = ''; return; }
    const ks = [...picked], is = of(ks[0]), i = is[0], cb = items.cabs.get(i.cab), one = ks.length === 1, mm = [i.s.x, i.s.y, i.s.z].map(v => Math.round(v * 1000)).sort((p, q) => q - p);
    pk.innerHTML = `<div class="lv-ph"><div><small>${esc(one ? cb && cb.title || '' : t('Picked', 'Pažymėta'))}</small><b>${esc(one ? i.label : `${ks.length} ${t('parts', lt(ks.length, 'detalė', 'detalės', 'detalių'))}`)}</b><span>${esc(!one ? ks.map(k => of(k)[0].label).slice(0, 4).join(', ') + (ks.length > 4 ? '…' : '') : i.jn ? (i.cn || '') + ' ' + t('pcs', 'vnt.') : i.hw ? t('hinges, runners', 'lankstai, bėgeliai') : mm.join(' × ') + ' mm' + (i.decor ? ' · ' + i.decor : ''))}</span></div><button type="button" data-a="close" aria-label="${t('Close', 'Uždaryti')}" title="${t('Close (Esc)', 'Uždaryti (Esc)')}">×</button></div>
<div class="lv-acts">${btn('faint', t('See-through', 'Peršviesti'), ks.every(k => looks.faint.has(k)))}${btn('hide', t('Hide', 'Slėpti'))}${btn('only', t('Only this', 'Tik ši'))}${onEdit ? btn('edit', t('Edit in 3D view', 'Keisti 3D vaizde')) : ''}</div>`;
  }
  host.firstChild.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, ks = [...picked];
    if (a === 'close') choose(null);
    else if (a === 'jt') { const on = b.getAttribute('aria-pressed') === 'true'; if (time < T) { playing = false; time = T; onTime({ time, T, playing }); } picked.clear(); setLooks(() => { looks.hidden = new Set(on ? [] : items.filter(i => i.hw && !i.jn).map(i => i.key)); looks.faint = new Set(on ? [] : items.filter(i => !i.hw).map(i => i.key)); }); const f = back.querySelector('[data-a="jt"]'); if (f) f.focus({ preventScroll: true }); }
    else if (a === 'faint') { const off = ks.every(k => looks.faint.has(k)); setLooks(() => ks.forEach(k => off ? looks.faint.delete(k) : looks.faint.add(k))); const f = pk.querySelector('[data-a="faint"]'); if (f) f.focus({ preventScroll: true }); }
    else if (a === 'hide') setLooks(() => ks.forEach(k => { looks.faint.delete(k); looks.hidden.add(k); }));
    else if (a === 'only') setLooks(() => { looks.hidden = new Set(items.map(i => i.key).filter(k => !picked.has(k))); looks.faint.clear(); });
    else if (a === 'all') setLooks(() => { looks.hidden.clear(); looks.faint.clear(); });
    else if (a === 'undo') { looks = undo.pop(); for (const k of picked) if (looks.hidden.has(k)) picked.delete(k); panel(); redraw(); }
    else if (a === 'edit') { const is = ks.map(k => of(k)[0]), same = is.every(i => i.cab === is[0].cab); onEdit({ part: is.length === 1 ? is[0].part : null, any: is[0].part, one: same, dir: cam.position.clone().sub(auto ? vctr : ctl.target) }); }
  });
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), byMesh = new Map();
  // the parts under the pointer: the nearest solid one, then the see-through ones; clicking the same place again goes through them
  function under(e) {
    if (!root) return []; const b = r.domElement.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, cam);
    byMesh.clear(); for (const i of items) if (i.m.visible) byMesh.set(i.m, i.key); const ks = [...new Set(ray.intersectObjects([...byMesh.keys()], false).map(h => byMesh.get(h.object)))], solid = ks.find(k => !looks.faint.has(k));
    return [...(solid ? [solid] : []), ...ks.filter(k => looks.faint.has(k))];
  }
  let down = null, hv = 0; const cv = r.domElement;
  cv.addEventListener('pointerdown', e => { down = e.button === 0 && e.isPrimary ? [e.clientX, e.clientY] : null; });
  cv.addEventListener('pointercancel', () => { down = null; });
  cv.addEventListener('pointerup', e => {
    const d = down; down = null; if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 5) return;
    const add = e.shiftKey || e.metaKey || e.ctrlKey, ks = under(e); if (!ks.length) { if (!add) choose(null); return; }
    const at = picked.size === 1 && !add ? ks.indexOf([...picked][0]) : -1; choose(at >= 0 && ks.length > 1 ? ks[(at + 1) % ks.length] : ks[0], add);
  });
  cv.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; over = true; if (e.buttons || playing || ++hv % 2) return; const k = under(e)[0] || null; if (k !== hover) { hover = k; cv.style.cursor = k ? 'pointer' : ''; redraw(); } });
  cv.addEventListener('pointerleave', () => { over = false; if (hover) { hover = null; cv.style.cursor = ''; redraw(); } });
  // Esc lets go of the part first, and only then closes the enlarged view
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !picked.size || getComputedStyle(host).visibility === 'hidden' || (e.target.closest && e.target.closest('input,textarea'))) return; e.stopImmediatePropagation(); choose(null); }, true);

  // ---------- the state of the request ----------
  function state(j) {   // null or { running, phase (0 think, 1 model, 2 check), text, note, started, fresh: a new model arrived in this request }
    const was = busy(); job = j; host.firstChild.classList.toggle('work', !!busy()); host.firstChild.classList.toggle('empty', !root);
    badge.lastChild.textContent = busy() ? t('LIVE', 'GYVAI') : root ? t('BUILD REPLAY', 'KŪRIMO EIGA') : t('LIVE', 'GYVAI');
    el('.lv-idle').textContent = !busy() && !root ? t('Describe the furniture and watch it being built here', 'Aprašykite baldą ir čia matysite, kaip jis kuriamas') : '';
    const L = [t('Planning your furniture', 'Planuojamas baldas'), t('Building the 3D model', 'Kuriamas 3D modelis'), t('Checking and saving', 'Tikrinama ir įrašoma')], ol = el('.lv-steps'), h = busy() ? L.map((x, i) => `<li class="${i < j.phase ? 'ok' : i === j.phase ? 'now' : ''}"><i></i>${esc(i === j.phase && j.text ? j.text : x)}</li>`).join('') : ''; if (ol.dataset.h !== h) { ol.dataset.h = h; ol.innerHTML = h; }
    if (was !== !!busy() || busy()) { apply(time); wake(4000); }
  }
  function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; if (!host.clientWidth || document.hidden || getComputedStyle(host).visibility === 'hidden') return;
    const act = playing || busy() || manual !== manualTo || now < awakeTill; if (!act) return;
    if (playing) { apply(Math.min(T, time + dt * rate)); if (time >= T) { playing = false; onTime({ time, T, playing }); wake(9000); } }
    if (manual !== manualTo) { manual = still ? manualTo : manual + Math.sign(manualTo - manual) * Math.min(Math.abs(manualTo - manual), dt * 1.4); apply(time); }
    if (busy()) { const s = now / 1000; if (!playing) { U.amp.value = still ? .2 : .75; U.ring.value = still ? 1 : (s * .55 % 1) * 2.6; } const g = root && !job.fresh; scan.visible = !!g && !still; if (g) { const sz = box.getSize(new THREE.Vector3()), k = .5 - .5 * Math.cos(s * 1.5); scan.scale.set(Math.max(sz.x, sz.z) * 1.35, sz.y * 1.15, 1); scan.position.set(ctr.x, ctr.y, box.min.z - .05 + (sz.z + .1) * k); scan.material.uniforms.a.value = .55; }
      if (j0 !== Math.floor((Date.now() - job.started) / 1000)) { j0 = Math.floor((Date.now() - job.started) / 1000); el('.lv-clock').textContent = `${Math.floor(Math.max(0, j0) / 60)}:${String(Math.max(0, j0) % 60).padStart(2, '0')}`; } } else { scan.visible = false; if (!playing && time >= T) U.amp.value *= .94; if (j0 !== -1) { j0 = -1; el('.lv-clock').textContent = ''; } }
    const ease = vdist && !still ? Math.min(1, dt * 4) : 1; vdist += (dist - vdist) * ease; vctr.lerp(ctr, ease); if (auto) { if (over && !playing) { /* the model stands still under the pointer */ } else if (busy() && !playing) az0 += dt * (still ? 0 : .16); else if (!playing && !still) az0 += dt * .05; az = az0 + swing * (T ? io(time / T) : 1); aim(az, 1 + zoom * (T ? 1 - out3(time / Math.max(.1, tb)) : 0)); } else ctl.update();
    labels(labels.k || 0); r.render(scene, cam);
  }
  let j0 = -1; stage(); size(); requestAnimationFrame(frame);
  return { load, state, has: () => !!root, opens: () => groups.length, isOpen: () => manualTo > 0,
    play() { if (!root) return; if (time >= T) { time = 0; auto = true; if (!items.changed) az0 = -.62; else az0 = az - swing; manualTo = manual = 0; } picked.clear(); hover = null; panel(); playing = !still && T > 0; if (still) apply(T); onTime({ time, T, playing }); wake(); }, pause() { playing = false; onTime({ time, T, playing }); wake(); }, playing: () => playing,
    seek(k) { playing = false; if (picked.size) { picked.clear(); panel(); } manual = manualTo = 0; apply(k * T); wake(); }, open(on) { manualTo = on ? 1 : 0; if (time < T) { playing = false; apply(T); } wake(4000); }, clear() { if (root) { scene.remove(root); free(root); } root = null; items = []; groups = []; looks = { hidden: new Set(), faint: new Set() }; keepLooks(); sig = new Map(); T = tb = time = 0; playing = false; capKey = ''; cap.classList.remove('on'); box = new THREE.Box3(new THREE.Vector3(-.5, 0, -.3), new THREE.Vector3(.5, .8, .3)); stage(); drawDims(0); labels(0); auto = true; wake(); } };
}
