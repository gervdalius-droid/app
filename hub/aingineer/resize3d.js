// Dydžio keitimas tempiant 3D vaizde: rodyklės, pritraukimas prie kaimynų, gretimos spintelės prisitaiko.
// Tik parodo ir surenka pakeitimus; skaičiuoja biuro kompiuteris per Builder (furniture-ai/lib/resize.js), be Claude.
// Geometrija ta pati kaip vietinėje programėlėje (public/index.html) — taisant vieną, taisyti ir kitą.
const TXT = { cb_level: 'Lygiai:', cb_front: 'fasadas', cb_wall: 'siena', cb_ceil: 'lubos' }, TT = k => TXT[k] || k;
export function makeResize({ THREE, scene, cam, ctl, canvas, el, tip, parts, want, together, exploded, onChange, arrows = true }) {
let pieces=[],selN=null,drag=null;
const giz=new THREE.Group();giz.renderOrder=20;scene.add(giz);const ghost=new THREE.Group();scene.add(ghost);
const dispose=o=>o.traverse(x=>{if(x.geometry)x.geometry.dispose();if(x.material)x.material.dispose();});
const UP=new THREE.Vector3(0,1,0),v3=a=>new THREE.Vector3(...a);
const fr=p=>({o:v3(p.frame.o),ax:v3(p.frame.ax),out:v3(p.frame.out)});
const at=(p,a,b,z)=>{const f=fr(p);return f.o.addScaledVector(f.ax,a/1000).addScaledVector(f.out,b/1000).addScaledVector(UP,z/1000);};
const copy=p=>({n:p.n,wall:p.wall,type:p.type,fixed:p.fixed||[],frame:p.frame,y:p.y||0,x:p.x,z:p.z,W:p.width,H:p.height,D:p.depth,add:p.add||{}});
const sz=(q,k)=>Math.round((q[k]+(q.add[k]||0))*10)/10;   // rodomas bendras spintelės dydis (su fasadu, kojomis)
const edge={L:p=>p.x,R:p=>p.x+p.W,B:p=>p.z,T:p=>p.z+p.H,F:p=>p.y+p.D};
const over=(a0,a1,b0,b1)=>Math.min(a1,b1)-Math.max(a0,b0)>20;
// perkelia vieną spintelės kraštą į v; gretimos (jei tog) prisitaiko; grąžina, kur kraštas iš tikrųjų atsidūrė
function moveEdge(all,p,k,v,tog){
  const MIN=150,near=(a,b)=>Math.abs(a-b)<1,W=q=>q!==p&&q.wall===p.wall,old=edge[k](p);
  if(k==='L'||k==='R'){
    if(p.fixed.includes('W'))return old;const R=k==='R',nb=all.filter(q=>W(q)&&over(p.z,p.z+p.H,q.z,q.z+q.H));
    const touch=nb.filter(q=>near(R?q.x:q.x+q.W,old)),soft=tog?touch.filter(q=>!q.fixed.includes('W')):[],hard=nb.filter(q=>!soft.includes(q));
    let lo=R?p.x+MIN:0,hi=R?(p.frame.len||1e5):p.x+p.W-MIN;
    for(const q of hard){if(R&&q.x>=old-1)hi=Math.min(hi,q.x);if(!R&&q.x+q.W<=old+1)lo=Math.max(lo,q.x+q.W);}
    for(const q of soft){if(R)hi=Math.min(hi,q.x+q.W-MIN);else lo=Math.max(lo,q.x+MIN);}
    v=Math.max(lo,Math.min(hi,v));
    for(const q of soft){if(R){q.W=q.x+q.W-v;q.x=v;}else q.W=v-q.x;}
    if(R)p.W=v-p.x;else{p.W=p.x+p.W-v;p.x=v;}return v;
  }
  if(k==='T'||k==='B'){
    if(k==='B'&&p.type!=='wall')return old;const T=k==='T';let lo=T?p.z+MIN:0,hi=T?(p.frame.roomH||1e5):p.z+p.H-MIN;
    if(T&&p.type==='base'&&tog){const row=all.filter(q=>q.type==='base'&&q.wall===p.wall&&near(edge.T(q),old));v=Math.max(lo,Math.min(hi,v));for(const q of row)q.H=v-q.z;return v;}
    const nb=all.filter(q=>W(q)&&over(p.x,p.x+p.W,q.x,q.x+q.W)),soft=tog?nb.filter(q=>q.type==='wall'&&near(T?q.z:q.z+q.H,old)):[],hard=nb.filter(q=>!soft.includes(q));
    for(const q of hard){if(T&&q.z>=old-1)hi=Math.min(hi,q.z);if(!T&&q.z+q.H<=old+1)lo=Math.max(lo,q.z+q.H);}
    for(const q of soft){if(T)hi=Math.min(hi,q.z+q.H-MIN);else lo=Math.max(lo,q.z+MIN);}
    v=Math.max(lo,Math.min(hi,v));for(const q of soft){if(T){q.H=q.z+q.H-v;q.z=v;}else q.H=v-q.z;}
    if(T)p.H=v-p.z;else{p.H=p.z+p.H-v;p.z=v;}return v;
  }
  v=Math.max(p.y+200,Math.min(p.y+1200,v));const row=tog?all.filter(q=>q.type===p.type&&q.wall===p.wall&&near(edge.F(q),old)&&near(q.y,p.y)):[p];for(const q of row)q.D=v-q.y;return v;
}
const diff=all=>all.map(q=>{const p=pieces.find(o=>o.n===q.n),c={n:q.n};for(const [k,o] of [['W',p.width],['H',p.height],['D',p.depth],['x',p.x],['z',p.z]])if(Math.abs(q[k]-o)>.05&&!(k==='z'&&p.type!=='wall'))c[k]=Math.round(q[k]*10)/10;return c;}).filter(c=>Object.keys(c).length>1);
// pritraukimo linijos: kitų spintelių korpusai, fasadai, šonai, stalviršis, siena ir lubos
function lines(p,axis,skip){
  const out=[],f=fr(p),add=(v,label,front)=>out.push({v,label,front});
  for(const q of pieces)if(q.wall===p.wall&&!skip.has(q.n)){const c=copy(q);for(const k of axis==='a'?['L','R']:axis==='z'?['T','B']:['F'])add(edge[k](c),q.id);}
  const V=new THREE.Vector3(),dir=axis==='a'?f.ax:axis==='z'?UP:f.out;
  for(const m of parts()){const n=m.userData.name,s=/^SP(\d+)/.exec(n),front=/(DURYS|FASAD)/.test(n)&&!/RANKENA/.test(n);if(!(front&&axis==='z'||/SONINE/.test(n)||/STALVIRSIS/.test(n)&&!(p.type==='base'&&axis==='z')))continue;if(s&&(skip.has(+s[1])||(pieces.find(q=>q.n===+s[1])||{}).wall!==p.wall))continue;
    const b=m.userData.box||(m.userData.box=new THREE.Box3().setFromObject(m));let lo=1e9,hi=-1e9;for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){const t=V.set(x,y,z).sub(f.o).dot(dir)*1000;lo=Math.min(lo,t);hi=Math.max(hi,t);}
    const id=s?(pieces.find(q=>q.n===+s[1])||{}).id:n;const own=s&&pieces.find(q=>q.n===+s[1]),oc=own&&copy(own),es=oc?(axis==='z'?[edge.T(oc),edge.B(oc)]:[]):[];for(const v of [lo,hi])if(!(front&&es.some(t=>Math.abs(t-v)<6)))add(Math.round(v*10)/10,id+(front?' '+TT('cb_front'):''),front);}
  if(axis==='a'){add(0,TT('cb_wall'));if(p.frame.len)add(p.frame.len,TT('cb_wall'));}if(axis==='z'){if(p.frame.roomH)add(p.frame.roomH,TT('cb_ceil'));}
  return out;
}
function ownFront(p,k){   // kiek savo fasadas išsikiša už korpuso krašto (pvz. −20 apačioje)
  if(k!=='T'&&k!=='B')return null;let v=null;for(const m of parts()){const n=m.userData.name;if(new RegExp('^SP'+p.n+' ').test(n)&&/(DURYS|FASAD)/.test(n)){const b=new THREE.Box3().setFromObject(m),t=(k==='T'?b.max.y:b.min.y)*1000;v=v==null?t:k==='T'?Math.max(v,t):Math.min(v,t);}}
  if(v==null)return null;const o=v-edge[k](p);return Math.abs(o)<80&&Math.abs(o)>.5?o:null;
}
function snap(v,ls,tol,own){let best=null;const t=(l,to)=>{const d=Math.abs(to-v);if(d<=tol&&(!best||d<best.d-.01))best={d,v:to,at:l.v,label:l.label};};for(const l of ls){t(l,l.v);if(own!=null&&l.front)t(l,l.v-own);}return best;}
const box3=(p,color)=>{const g=new THREE.BoxGeometry(p.W/1000,p.H/1000,(p.D+18)/1000),m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.22,depthTest:false})),f=fr(p);m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.ax,UP,f.ax.clone().cross(UP)));m.position.copy(at(p,p.x+p.W/2,p.y+(p.D+18)/2,p.z+p.H/2));m.renderOrder=15;const e=new THREE.LineSegments(new THREE.EdgesGeometry(g),new THREE.LineBasicMaterial({color,depthTest:false}));e.renderOrder=16;m.add(e);return m;};
function wipe(g){for(const c of [...g.children]){g.remove(c);dispose(c);}}
function place(p){   // rodyklės aplink pasirinktą spintelę
  const b=p.y+p.D+25,ma=p.x+p.W/2,mz=p.z+p.H/2;for(const h of giz.children){const k=h.userData.k;h.position.copy(k==='L'?at(p,p.x,b,mz):k==='R'?at(p,p.x+p.W,b,mz):k==='T'?at(p,ma,b,p.z+p.H):k==='B'?at(p,ma,b,p.z):k==='F'?at(p,p.x+p.W*.75,b+20,p.z+p.H*.25):at(p,ma,b,mz));}
}
function select(n){
  wipe(giz);const p=pieces.find(q=>q.n===n);selN=p?n:null;if(p&&arrows){const f=fr(p),c=copy(p),mk=(k,d,col)=>{const g=k==='M'?new THREE.SphereGeometry(.55,20,14):new THREE.ConeGeometry(.6,1.5,20);if(k!=='M')g.translate(0,.75,0);
      const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:col,depthTest:false,transparent:true}));m.renderOrder=20;if(d)m.quaternion.setFromUnitVectors(UP,d);m.userData.k=k;m.userData.col=col;giz.add(m);};
    if(!c.fixed.includes('W')){mk('L',f.ax.clone().negate(),0xff4b1f);mk('R',f.ax.clone(),0xff4b1f);}mk('T',UP.clone(),0x2f56c9);if(p.type==='wall')mk('B',UP.clone().negate(),0x2f56c9);mk('F',f.out.clone(),0x2e7d32);mk('M',null,0x131715);place(c);}
  want();
}
function pxmm(pos){return 2*cam.position.distanceTo(pos)*Math.tan(cam.fov*Math.PI/360)/el.clientHeight;}   // m viename ekrano taške
function gizFrame(){const on=!exploded()&&!drag;giz.visible=!exploded();for(const h of giz.children){h.scale.setScalar(pxmm(h.position)*17);h.visible=on||(drag&&drag.k===h.userData.k);}}
const rayOf=e=>{const b=canvas.getBoundingClientRect(),r=new THREE.Raycaster();r.setFromCamera(new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),cam);return r;};
const along=(ray,o,d)=>{const r=ray.ray,w=o.clone().sub(r.origin),a=d.dot(r.direction),q=1-a*a;return q<1e-4?null:(a*w.dot(r.direction)-w.dot(d))/q*1000;};   // artimiausias tiesės taškas pelės spinduliui, mm
const hitGiz=e=>giz.visible&&giz.children.length?rayOf(e).intersectObjects(giz.children,false)[0]:null;
function dragTo(e){
  want();
  const g=drag,p0=g.p0,f=fr(p0),all=pieces.map(copy),p=all.find(q=>q.n===p0.n),tog=together(),ray=rayOf(e),tol=e.altKey?0:Math.min(20,Math.max(4,pxmm(g.start)*1000*12));let marks=[];wipe(ghost);
  const free=v=>e.altKey?Math.round(v):Math.round(v/5)*5;
  if(g.k==='M'){
    const hit=ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(f.out,g.start),new THREE.Vector3());if(!hit)return;hit.sub(g.start);g.t0=g.z0=0;const g0=g.off||(g.off=hit.clone()),da=(hit.dot(f.ax)-g0.dot(f.ax))*1000,dz=p0.type==='wall'?(hit.y-g0.y)*1000:0;const skip=new Set([p.n]);
    const hold=p0.type==='wall'&&!e.altKey&&Math.abs(da-g.t0)>3*Math.abs(dz-g.z0)?'a':p0.type==='wall'&&!e.altKey&&Math.abs(dz-g.z0)>3*Math.abs(da-g.t0)?'z':'';
    if(hold!=='z'){let x=p0.x+da-g.t0;const la=lines(p0,'a',skip),s1=snap(x,la,tol),s2=snap(x+p.W,la,tol),s=s1&&(!s2||s1.d<=s2.d)?s1:s2;x=s?(s===s1?s.v:s.v-p.W):free(x);p.x=Math.max(0,Math.min((p.frame.len||1e5)-p.W,x));if(s)marks.push(['a',s]);}
    if(p0.type==='wall'&&hold!=='a'){let z=p0.z+dz-g.z0;const lz=lines(p0,'z',skip),s1=snap(z,lz,tol,ownFront(p0,'B')),s2=snap(z+p.H,lz,tol,ownFront(p0,'T')),s=s1&&(!s2||s1.d<=s2.d)?s1:s2;z=s?(s===s1?s.v:s.v-p.H):free(z);p.z=Math.max(0,z);if(s)marks.push(['z',s]);}
  }else{
    const axis=g.k==='L'||g.k==='R'?'a':g.k==='F'?'b':'z',d=axis==='a'?f.ax:axis==='z'?UP:f.out,t=along(ray,g.start,d);if(t==null)return;
    const want=edge[g.k](p0)+t-g.t0,probe=pieces.map(copy),q=probe.find(o=>o.n===p0.n);moveEdge(probe,q,g.k,want,tog);const skip=new Set(diff(probe).map(c=>c.n));skip.add(p0.n);
    const s=snap(want,lines(p0,axis,skip),tol,ownFront(p0,g.k)),base={R:p0.x,L:p0.x+p0.W,T:p0.z,B:p0.z+p0.H,F:p0.y}[g.k],v=s?s.v:base+free(want-base),got=moveEdge(all,p,g.k,v,tog);if(s&&Math.abs(got-s.v)<.5)marks.push([axis,s]);
  }
  g.all=all;const ch=diff(all);for(const c of ch)ghost.add(box3(all.find(q=>q.n===c.n),c.n===p.n?0x2f56c9:0x8a8f86));if(!ch.length)ghost.add(box3(p,0x2f56c9));
  for(const [ax,s] of marks){const far=p.frame.len||p.x+p.W+500,b=p.y+p.D+30,top=p.frame.roomH||2700,A=ax==='a'?at(p,s.at,b,0):ax==='z'?at(p,0,b,s.at):at(p,0,s.at,p.z+p.H),B=ax==='a'?at(p,s.at,b,top):ax==='z'?at(p,far,b,s.at):at(p,far,s.at,p.z+p.H);
    const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints([A,B]),new THREE.LineBasicMaterial({color:0xff4b1f,depthTest:false}));l.renderOrder=18;ghost.add(l);}
  place(p);const r=v=>Math.round(v*10)/10,bb=el.getBoundingClientRect();tip.hidden=false;tip.className='rztip'+(marks.length?' snap':'');tip.style.left=Math.min(e.clientX-bb.left,bb.width-190)+'px';tip.style.top=Math.max(60,e.clientY-bb.top)+'px';
  const id=n=>(pieces.find(q=>q.n===n)||{}).id;tip.textContent=(g.k==='M'?`x ${r(p.x)}${p.type==='wall'?' · z '+r(p.z):''}`:`${sz(p,'W')} × ${sz(p,'H')} × ${sz(p,'D')}`)+(marks.length?'\n'+TT('cb_level')+' '+marks.map(m=>m[1].label).join(', '):'')+ch.filter(c=>c.n!==p.n).slice(0,3).map(c=>{const q=all.find(o=>o.n===c.n);return `\n${id(c.n)}: ${sz(q,'W')} × ${sz(q,'H')} × ${sz(q,'D')}`;}).join('');
}
function cancel(){want();drag=null;ctl.enabled=true;tip.hidden=true;wipe(ghost);const p=pieces.find(q=>q.n===selN);if(p)place(copy(p));}
el.addEventListener('pointerdown',e=>{if(e.button||drag)return;const h=hitGiz(e);if(!h)return;e.stopPropagation();e.preventDefault();const p=pieces.find(q=>q.n===selN);if(!p)return;const k=h.object.userData.k,c=copy(p),f=fr(p),ray=rayOf(e),start=h.object.position.clone();
  drag={k,p0:c,start,id:e.pointerId,t0:along(ray,start,k==='T'||k==='B'?UP:k==='F'?f.out:f.ax)||0,z0:along(ray,start,UP)||0};ctl.enabled=false;try{el.setPointerCapture(e.pointerId);}catch{}},true);
el.addEventListener('pointermove',e=>{if(drag){e.stopPropagation();if(e.pointerId===drag.id)dragTo(e);return;}const h=e.buttons?null:hitGiz(e);canvas.style.cursor=h?'grab':'';for(const m of giz.children){const c=h&&h.object===m?0xffb300:m.userData.col;if(m.material.color.getHex()!==c){m.material.color.setHex(c);want();}}if(h)e.stopPropagation();},true);
el.addEventListener('pointerup',e=>{if(!drag||e.pointerId!==drag.id)return;e.stopPropagation();const ch=drag.all?diff(drag.all):[];drag=null;ctl.enabled=true;tip.hidden=true;if(ch.length)onChange(ch);else cancel();},true);
el.addEventListener('pointercancel',()=>drag&&cancel(),true);addEventListener('keydown',e=>{if(e.key==='Escape'&&drag)cancel();});
function typed(n,v){   // įrašyti skaičiai — tos pačios taisyklės kaip tempiant
  const all=pieces.map(copy),p=all.find(q=>q.n===n),p0=p&&copy(pieces.find(q=>q.n===n)),tog=together();if(!p)return[];const ne=(a,b)=>a!=null&&Math.abs(a-b)>.05;
  if(ne(v.x,p0.x))p.x=v.x;if(ne(v.z,p0.z)&&p.type==='wall')p.z=v.z;if(ne(v.W,p0.W)){const g=moveEdge(all,p,'R',p.x+v.W,tog),miss=v.W-(g-p.x);if(miss>.5)moveEdge(all,p,'L',p.x-miss,tog);}
  if(ne(v.H,p0.H))moveEdge(all,p,'T',p.z+v.H,tog);if(ne(v.D,p0.D))moveEdge(all,p,'F',p.y+v.D,tog);return diff(all);
}
return {
  // l: design.json detalės (su n ir frame); n: pasirinktos spintelės numeris
  sync(l,n){pieces=(l||[]).filter(p=>p.n&&p.frame);if(drag)cancel();wipe(ghost);select(n);},
  frame:gizFrame,cancel,typed,giz,busy:()=>!!drag,piece:n=>pieces.find(p=>p.n===n)||null,
};
}
