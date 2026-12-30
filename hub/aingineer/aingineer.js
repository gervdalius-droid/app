// AI.NGINEER HUB puslapio kodas (iškeltas iš index.html dėl Content-Security-Policy: jokių įterptų skriptų)
const W = window.WorkshopAuth;
const AREA = 'ainginieer', HUB = 'dedes-ainginieer', PC = 'dedes-ainginieer-pc', BUCKET = 'ainginieer';
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const when = ts => ts ? new Date(ts).toLocaleString('lt-LT', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const PHASE = { start: 'Pradedama', think: 'Galvoja', read: 'Skaito failus', model: 'Modeliuoja', check: 'Tikrina modelį', save: 'Išsaugo', drawings: 'Brėžiniai ir CNC programos', prepare: 'Ruošia Builder', work: 'Dirba', update: 'Atnaujina projektą', sync: 'Siunčia rezultatus', replay: 'Ruošia kūrimo eigą' };
const ERR = { stopped: 'Sustabdyta — galite parašyti, ką daryti toliau.', auth: 'Biuro kompiuteryje Claude neprisijungęs.', limit: 'Pasiektas Claude naudojimo limitas — bandykite vėliau.', too_long: 'Per daug žingsnių — parašykite „tęsk“.', no_claude: 'Biuro kompiuteryje nerastas Claude Code.', no_engine: 'Nenustatyta CAD programa (config.json).', busy: 'Projektas užimtas.', not_saved: 'Galutinė versija neišsaugota.', generic: 'Nepavyko.' };

let me = null, hub = { projects: {}, requests: [] }, pc = { jobs: {}, projects: {} };
let cur = null, pending = [], sending = false, lastDraw = '';
// variklis: Claude (Opus 5.5) arba Codex (GPT-6.3 Astra); pasirinkimas lieka šioje naršyklėje, siunčiamas su kiekviena žinute
let eng = (() => { try { return localStorage.getItem('ain.eng') === 'codex' ? 'codex' : 'claude-code'; } catch { return 'claude-code'; } })();
const ENG_NAME = { 'claude-code': 'Claude', codex: 'Codex' };
const modelName = m => String(m || '').split('→').map(x => ({ 'claude-opus-5-5': 'Opus 5.5', opus: 'Opus', sonnet: 'Sonnet', fable: 'Fable', 'gpt-6.3-astra': 'GPT-6.3 Astra', 'gpt-6.2-sol': 'GPT-6.2 Sol' }[x] || x)).join(' → ');
// the engine a message goes to: the chosen one, unless the office PC says it isn't installed there
const engNow = () => { const ag = pc.agents; return ag && !ag[eng] ? (ag.default === 'codex' && ag.codex ? 'codex' : 'claude-code') : eng; };
function drawEng() {
  const ag = pc.agents || null, now = engNow();
  for (const b of document.querySelectorAll('#eng button')) {
    const k = b.dataset.eng, missing = !!ag && !ag[k];
    b.disabled = missing || sending; b.setAttribute('aria-pressed', String(now === k));
    b.title = (k === 'codex' ? 'Codex · GPT-6.3 Astra' : 'Claude · Opus 5.5') + (missing ? ' — šiame biuro kompiuteryje neįdiegta' : '');
  }
}
// the page opens on a fresh chat: type and send, the project is made from the first message

// ---------- cloud ----------
async function load() {
  const rows = await W.rest(`workspaces?id=in.(${HUB},${PC})&select=id,data`);
  for (const r of rows || []) { if (r.id === HUB) hub = Object.assign({ projects: {}, requests: [] }, r.data); else pc = Object.assign({ jobs: {}, projects: {} }, r.data); }
}
// read → change → write, so two browsers don't drop each other's requests
async function mutateHub(fn) {
  const rows = await W.rest(`workspaces?id=eq.${HUB}&select=data`);
  const d = Object.assign({ projects: {}, requests: [] }, rows && rows[0] && rows[0].data);
  fn(d);
  d.requests = d.requests.slice(-60);
  await W.rest('workspaces?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: HUB, data: d }) });
  hub = d;
}
const objUrl = p => `${W.cfg.url}/storage/v1/object/${BUCKET}/${p.split('/').map(encodeURIComponent).join('/')}`;
async function upload(p, file) {
  const r = await fetch(objUrl(p), { method: 'POST', headers: { apikey: W.cfg.key, Authorization: 'Bearer ' + await W.token(), 'x-upsert': 'true', 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  if (!r.ok) throw new Error('įkėlimas nepavyko (' + r.status + ')');
}
// v: failo versija (mtime). Tas pats kelias perrašomas po kiekvieno pakeitimo, o saugyklos talpykla dar kurį laiką grąžina senąjį failą —
// todėl kiekvienai versijai savas adresas (cacheNonce — kitų parametrų Supabase talpykla nepaiso; kitaip 3D rodytų ankstesnį pakeitimą).
async function fetchObj(p, v) {
  const r = await fetch(objUrl(p) + (v ? '?cacheNonce=' + encodeURIComponent(v) : ''), { cache: v ? 'no-store' : 'default', headers: { apikey: W.cfg.key, Authorization: 'Bearer ' + await W.token() } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.blob();
}

// ---------- state helpers ----------
const online = () => pc.online && Date.now() - pc.online < 75000;
const projects = () => Object.entries(hub.projects || {}).filter(([, p]) => !p.deleted)
  .map(([id, p]) => ({ id, ...p, updated: Math.max(p.created || 0, (pc.projects[id] || {}).updated || 0) }))
  .sort((a, b) => b.updated - a.updated);
const reqsOf = pid => (hub.requests || []).filter(q => q.pid === pid && q.kind !== 'stop');
// tempimas 3D vaizde: užklausos be Claude, pokalbyje nerodomos
const isRz = q => q.kind === 'resize' || q.kind === 'undo' || q.kind === 'quick';
const canRz = () => !!(cur && pc.agents && pc.agents.resize && (((pc.projects[cur] || {}).design || {}).pieces || []).some(p => p.n && p.frame));
const runningReq = pid => reqsOf(pid).find(q => { const j = pc.jobs[q.id]; return !j || j.status !== 'done'; });

const ai = (inner, cls = '') => `<div class="msg ai${cls ? ' ' + cls : ''}"><span class="av" aria-hidden="true">AI</span><div class="bd">${inner}</div></div>`;
function md(t) {
  const lines = esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').split('\n');
  let h = '', list = null, para = [];
  const flush = () => { if (para.length) h += '<p>' + para.join('<br>') + '</p>'; para = []; };
  const close = () => { if (list) { h += `</${list}>`; list = null; } };
  for (const l of lines) {
    const ul = /^\s*[-*•]\s+(.*)$/.exec(l), ol = /^\s*\d+[.)]\s+(.*)$/.exec(l);
    if (ul || ol) { flush(); const k = ul ? 'ul' : 'ol'; if (list !== k) { close(); h += `<${k}>`; list = k; } h += '<li>' + (ul || ol)[1] + '</li>'; continue; }
    close();
    if (!l.trim()) { flush(); continue; }
    const hd = /^#+\s*(.+)$/.exec(l) || /^(?:<b>)?([^<>.!?]{2,40}:)(?:<\/b>)?\s*$/.exec(l);   // "## Title" or a short "Klausimai:" line
    if (hd) { flush(); h += `<h4>${hd[1].replace(/:$/, '')}</h4>`; continue; }
    para.push(l);
  }
  flush(); close();
  return h;
}

// ---------- render ----------
function render() {
  const app = $('#app'); app.hidden = false;
  if (!app.firstChild) {
    app.innerHTML = `
<header><span class="mark" aria-hidden="true">AI</span><div><h1>AI.NGINEER</h1></div>
<span class="grow"></span><span class="pc" id="pc" role="status"><i></i><span></span></span>
<span class="who">${esc(me.display_name)}</span><button class="link" id="out">Atsijungti</button></header>
<nav class="side" aria-label="Projektai"><div class="stop"><button type="button" class="btn newchat" id="newchat" title="Naujas projektas"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg><span>Naujas projektas</span></button><button type="button" class="ibtn" id="sidet" aria-expanded="true" title="Suskleisti projektų sąrašą"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M6 3v10" stroke="currentColor" stroke-width="1.5"/></svg><span class="sr">Projektų sąrašas</span></button></div>
<h2>Projektai</h2><ul class="plist" id="plist"></ul></nav>
<div class="dropsheet" id="dropsheet" hidden><div><b>Paleiskite čia</b><span>Nuotraukos, eskizai, PDF, DXF ar STEP bus pridėti prie žinutės</span></div></div>
<main class="main"><div class="log" id="log" aria-live="polite"></div>
<form class="composer" id="comp"><div class="cin"><div class="cbox"><label class="sr" for="msg">Žinutė</label>
<div class="chips" id="chips"></div>
<textarea id="msg" rows="1" placeholder="Aprašykite baldą: matmenys, fasadai, furnitūra…"></textarea>
<div class="cbar"><label class="ibtn attach" tabindex="0" title="Pridėti nuotrauką, eskizą, PDF, DXF ar STEP (arba vilkite / Cmd+V)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l5.8-5.8a2.3 2.3 0 0 1 3.3 3.3L6.3 11.3a1.2 1.2 0 0 1-1.7-1.7L10 4.2" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Pridėti failą</span><input type="file" id="file" multiple hidden accept="image/*,.pdf,.dxf,.step,.stp"></label>
<div class="seg sm eng" role="group" aria-label="Kas projektuoja" id="eng"><button type="button" data-eng="claude-code" aria-pressed="true" title="Claude · Opus 5.5">Claude</button><button type="button" data-eng="codex" aria-pressed="false" title="Codex · GPT-6.3 Astra">Codex</button></div>
<span class="grow"></span><span class="khint">Enter — siųsti · Shift+Enter — nauja eilutė</span>
<button type="button" class="btn ghost sm" id="stop" hidden>Stabdyti</button>
<button type="submit" class="sendb" id="send" title="Siųsti (Enter)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sr">Siųsti</span></button></div></div>
<div class="crow"><button type="button" class="link2" id="reset" title="Claude pamirš ankstesnį šio projekto pokalbį; modelis lieka">Naujas pokalbis</button>
<span class="grow"></span>
<button type="button" class="btn warn sm" id="fin" title="Paruošti galutinius failus: CAD, STEP, 3D, santrauką, virtuvėms — brėžinius ir CNC">Patvirtinti projektą</button></div></div></form></main>
<aside class="right" aria-label="Rezultatai"><div class="split" id="split" role="separator" aria-orientation="vertical" aria-label="Keisti skydelio plotį" tabindex="0"></div>
<div class="rtop"><div class="seg" role="group" aria-label="Rodinys" id="rtabs"><button type="button" data-v="live" aria-pressed="false">Gyvai</button><button type="button" data-v="3d" aria-pressed="true">3D vaizdas</button></div><button type="button" class="btn ghost" id="big" aria-pressed="false">Padidinti</button></div>
<div class="vbar" id="vbar"><div class="seg sm" role="group" aria-label="Kameros kryptis" id="cams"><button type="button" data-cam="iso" title="Erdvinis vaizdas">3D</button><button type="button" data-cam="front" title="Iš priekio">Priekis</button><button type="button" data-cam="side" title="Iš šono">Šonas</button><button type="button" data-cam="top" title="Iš viršaus">Viršus</button></div><label class="tg"><input type="checkbox" id="vedges" checked> Briaunos</label><label class="tg"><input type="checkbox" id="vxray"> Peršviesti</label><div class="seg sm vtg" role="group" aria-label="Kas matoma" id="vtg"><button type="button" data-tg="fasadai" aria-pressed="true" title="Rodyti arba paslėpti fasadus" hidden>Fasadai</button><button type="button" data-tg="prietaisai" aria-pressed="true" title="Rodyti arba paslėpti buitinę techniką: orkaitę, kaitlentę, plautuvę…" hidden>Technika</button><button type="button" data-tg="fit" aria-pressed="false" title="Plokštės permatomos, matosi bėgeliai, lankstai, ekscentrikai" hidden>Matyti furnitūrą</button></div><details class="vlayers" id="vlayers" hidden><summary>Rodyti</summary><ul></ul></details><label class="tg ex">Išskleisti <input type="range" id="vexp" min="0" max="100" value="0" aria-label="Išskleisti detales"></label><button type="button" class="mchip" id="mchip" disabled title="Atsisiųsti CAD modelį (.sc), atidaromą SolidCraft programoje"><span id="mname">Modelio dar nėra</span></button><span id="scinfo"></span></div>
<div class="view" id="view" data-v="3d"><div class="pane" id="v3d"><div class="ph">Dar nėra modelio</div><div class="vinfo" id="vinfo" hidden></div><div class="vsize" id="vsize"></div><div class="vhint">Sukti — pelė · Stumti — dešinys klavišas · Artinti — ratukas · Spustelėkite spintelę, dar kartą — detalę · Esc — atgal</div></div><div class="pane" id="vlive"><div class="shot"><div class="ph">Čia matysite, kaip biuro kompiuteris modeliuoja — vaizdas atsinaujina po kiekvieno pakeitimo</div></div><div class="rp" id="rp" hidden><button type="button" id="rpplay" aria-label="Rodyti kūrimo eigą"></button><input type="range" id="rpr" min="0" max="0" value="0" aria-label="Kūrimo žingsnis"><span id="rplab"></span></div><ul class="feed" id="feed"></ul></div></div>
<div class="rzbar" id="rzbar" hidden><span class="rzmsg" id="rzmsg" role="status"></span><label class="tg"><input type="checkbox" id="rztog" checked> Kartu su gretimomis</label><button type="button" class="btn ghost sm" id="rzundo" disabled>Atgal</button></div>
<section class="cab" id="cab" hidden aria-label="Pasirinkta spintelė"></section>
<div class="dlall" id="dlall" hidden></div>
<h2>Galutinės versijos</h2><div class="finals" id="finals"></div>
<h2>Detalės</h2><ul class="pieces" id="pieces"></ul></aside>`;
    bind();
  }
  // PC status
  const run = Object.values(pc.jobs || {}).some(j => j.status === 'running');
  const pcEl = $('#pc');
  pcEl.dataset.s = !online() ? 'off' : run ? 'busy' : 'on';
  pcEl.lastChild.textContent = !online() ? 'Biuro kompiuteris neprisijungęs' : (run ? 'Dirba' : 'Prisijungęs');
  // projects
  const list = projects();
  if (cur && !hub.projects[cur] && !sending) cur = null;   // while sending, a poll may still hold the list from before the new project
  $('#plist').innerHTML = list.map(p => `<li><button type="button" data-p="${esc(p.id)}" aria-current="${p.id === cur}"><b>${esc(p.name)}</b><small>${runningReq(p.id) ? 'dirba…' : when(p.updated)}${((pc.projects[p.id] || {}).finals || []).length ? ' · v' + pc.projects[p.id].finals.length : ''}</small></button></li>`).join('') || '<li class="muted">Dar nėra projektų</li>';
  drawProject();
}

function drawProject() {
  const log = $('#log'), P = cur && pc.projects[cur], H = cur && hub.projects[cur];
  const busy = cur && runningReq(cur);
  $('#comp').querySelectorAll('textarea,button,input').forEach(el => { el.disabled = sending; });
  $('#fin').disabled = !cur || sending || !!busy; $('#reset').disabled = !cur || sending || !!busy;
  drawEng();   // after the line above that enables every composer button
  $('#stop').hidden = !busy || !pc.jobs[busy.id];
  $('#comp .crow').hidden = !cur;
  if (!cur) {
    const ex = ['Spinta 2000×600×2400, 3 durys, viduje lentynos ir pakabos strypas', 'Virtuvė pagal pridėtą brėžinį — reikia brėžinių ir CNC programų', 'Komoda 1200×450×800 su 4 stalčiais, push-to-open'];
    const h = `<div class="empty"><h2>Ką projektuojame?</h2><p>Aprašykite baldą žemiau ir spauskite Siųsti — galite pridėti eskizą, nuotrauką ar PDF. Projektas susikurs pats.</p><div class="ex">${ex.map(t => `<button type="button" data-ex="${esc(t)}">${esc(t)}</button>`).join('')}</div>${online() ? '' : '<p class="who-pc">Biuro kompiuteris dabar neprisijungęs — užklausa palauks eilėje.</p>'}</div>`;
    if (h !== lastDraw) { log.innerHTML = h; lastDraw = h; }
    drawRight(null); return;
  }
  // history from the PC + this page's requests it hasn't answered yet
  const chat = (P && P.chat) || [];
  let h = '';
  // the PC's history only counts files: find the request it came from, which has them
  const reqs = reqsOf(cur), used = new Set();
  const srcOf = m => { const q = reqs.find(q => !used.has(q.id) && q.kind === 'chat' && (q.files || []).length && (q.text || '') === (m.text || '') && q.ts <= m.ts + 5000); if (q) used.add(q.id); return q; };
  for (const m of chat) {
    if (m.role === 'user') { const q = m.files ? srcOf(m) : null; h += `<div class="msg me"><div class="meta">${m.finalize ? 'PATVIRTINTA · ' : ''}${when(m.ts)}${(m.files || []).length ? ' · ' + m.files.length + ' failai' : ''}</div>${q ? pics(q.files) : ''}${m.text ? md(m.text) : (m.finalize ? '<p>Paruošti galutinę versiją</p>' : '')}</div>`; }
    else h += ai(`<div class="meta"><b>AI.NGINEER</b> ${when(m.ts)}${m.provider || m.model ? `<span class="etag">${esc((ENG_NAME[m.provider] || 'Claude') + (m.model ? ' · ' + modelName(m.model) : ''))}</span>` : ''}${m.text ? '<button type="button" class="copy" data-copy>Kopijuoti</button>' : ''}</div><div class="md">${m.text ? md(m.text) : ''}</div>${m.errorCode ? `<p class="etext">${esc(ERR[m.errorCode] || ERR.generic)}</p>` : ''}`, m.errorCode ? 'err' : '');
  }
  for (const q of reqsOf(cur)) {
    const j = pc.jobs[q.id], done = j && j.status === 'done';
    if (isRz(q)) continue;
    if (q.kind === 'reset') { if (!done) h += ai('<div class="phase"><span class="spin"></span>Pradedamas naujas pokalbis…</div>', 'work'); continue; }
    if (done && !j.errorCode) continue;                                   // answered: it's in the history now
    if (done && chat.some(m => m.role === 'assistant' && m.errorCode && m.ts >= (j.started || q.ts) - 1000)) continue;   // the failure is in the history too
    h += `<div class="msg me"><div class="meta">${q.kind === 'finalize' ? 'PATVIRTINTA · ' : ''}${when(q.ts)}${(q.files || []).length ? ' · ' + q.files.length + ' failai' : ''}</div>${pics(q.files)}${q.text ? md(q.text) : '<p>Paruošti galutinę versiją</p>'}</div>`;
    if (!j) h += ai(`<div class="phase">${online() ? '<span class="spin"></span>Laukia eilėje biuro kompiuteryje' : '<span class="dot"></span>Biuro kompiuteris neprisijungęs — užklausa bus atlikta, kai jis prisijungs'}</div>`, 'work');
    else if (j.status !== 'done') h += ai(`<div class="phase"><span class="spin"></span>${esc(PHASE[j.phase] || 'Dirba')}${j.steps ? ` <span class="mono muted">${esc(j.steps)} žingsn.</span>` : ''}</div>${(j.notes || []).length ? '<ul class="notes">' + j.notes.slice(-4).map(n => `<li>${esc(n.length > 280 ? n.slice(0, 277) + '…' : n)}</li>`).join('') + '</ul>' : ''}`, 'work');
    else h += ai(`<p class="etext">${esc(ERR[j.errorCode] || ERR.generic)}</p>${j.error ? `<p class="mono muted" style="font-size:12px">${esc(j.error.slice(0, 300))}</p>` : ''}`, 'err');
  }
  if (!h) h = `<div class="empty"><h2>${esc(H ? H.name : '')}</h2><p>Aprašykite, ką projektuoti. Pvz.: „Spinta 2000×600×2400, 3 durys, viduje lentynos ir pakaba“.</p></div>`;
  if (h !== lastDraw) { const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80; log.innerHTML = h; lastDraw = h; loadPics(log); if (atEnd || sending) log.scrollTop = log.scrollHeight; }
  drawRight(P);
}

// pictures sent with a message, shown in it (fetched once from storage, then kept)
const picUrls = new Map();
const isPic = n => /\.(png|jpe?g|gif|webp|bmp)$/i.test(n);
function pics(files) {
  const ps = (files || []).filter(f => isPic(f.name || f.path));
  return ps.length ? `<div class="pics">${ps.map(f => `<a href="#" data-pic="${esc(f.path)}" title="${esc(f.name)}"><img alt="${esc(f.name)}"${picUrls.get(f.path) ? ` src="${picUrls.get(f.path)}"` : ''}></a>`).join('')}</div>` : '';
}
function loadPics(root) {
  root.querySelectorAll('[data-pic] img:not([src])').forEach(async img => {
    const p = img.parentElement.dataset.pic;
    if (!picUrls.has(p)) picUrls.set(p, fetchObj(p).then(b => URL.createObjectURL(b)).catch(e => { picUrls.delete(p); throw e; }));
    try { img.src = await picUrls.get(p); } catch {}
  });
}

function drawRight(P) {
  const m = P && P.model, busy = cur && runningReq(cur);
  scModel(m);
  $('#scinfo').innerHTML = m ? `${busy ? '<span class="live"><i></i>keičiamas</span> ' : ''}${when(m.mtime)} · ${size(m.size || 0)}` : '';
  const d = P && P.design, pieces = (d && d.pieces) || [];
  $('#pieces').innerHTML = pieces.map(p => `<li><button type="button" data-piece="${esc(p.id)}"><span class="id">${esc(p.id)}</span><span>${esc(p.name || p.type || '')}</span><span class="dim">${esc([p.width, p.height, p.depth].filter(v => v != null).join('×'))}</span></button></li>`).join('') || '<li class="muted">—</li>';
  const fins = (P && P.finals) || [];
  drawDlAll(P);
  // rebuilt only when the versions change: a poll must not replace a "Visi failai" button while its ZIP is being made
  const fk = cur + '|' + JSON.stringify(fins);
  if ($('#finals').dataset.k !== fk) ($('#finals').dataset.k = fk, $('#finals').innerHTML = fins.slice().reverse().map(f => `<div class="fin"><div class="fh"><b>v${esc(f.version)}</b> <small>${when(f.ts)}</small><button type="button" class="fall" data-all="${esc(f.version)}"><span class="t">Visi failai (ZIP)</span></button></div><ul>${f.files.map(x => `<li><button type="button" data-dl="${esc(x.path)}" data-name="${esc(x.name)}">${esc(label(x.name))}</button><small>${size(x.size || 0)}</small></li>`).join('')}</ul></div>`).join('') || '<p class="muted">Paspauskite „Patvirtinti projektą“, kai dizainas tinka.</p>');
  preview(P && P.preview);
  rzBar();
  drawLive();
}
function label(n) {
  if (/_brezinai\.pdf$/i.test(n)) return 'Brėžiniai (PDF)';
  if (/_gamyba\.zip$/i.test(n)) return 'Gamybos paketas: CNC, reportlist (ZIP)';
  if (/\.step$/i.test(n)) return 'STEP (kitoms CAD programoms)';
  if (/\.glb$/i.test(n)) return '3D modelis (GLB)';
  if (/\.sc$/i.test(n)) return 'CAD failas (.sc)';
  if (/\.md$/i.test(n)) return 'Santrauka';
  return n;
}

// ---------- "Atsisiųsti viską": one ZIP of a version's files, sorted into folders ----------
// From a confirmed version (its files, the production ZIP unpacked) or, before any, from the current draft
// (the Builder package, the CAD model and the 3D file).
const FOLDERS = [
  [/\.xxl$/i, 'CNC programos (XXL)/'],
  [/_brezinai\.pdf$/i, 'Brėžiniai/'],
  [/\.pdf$/i, 'Brėžiniai/'],
  [/(reportlist.*\.xlsx|_detales\.csv|\.xlsx|\.csv)$/i, 'Detalių sąrašai/'],
  [/(_projektas\.json|_pastabos\.txt)$/i, 'Builder/'],
  [/\.(sc|step|stp|glb|dxf)$/i, '3D ir CAD/'],
  [/\.(md|txt)$/i, ''],
];
const folderOf = n => { const f = FOLDERS.find(([re]) => re.test(n)); return f ? f[1] : 'Kita/'; };
let fflate = null;
const getFflate = () => fflate || (fflate = import('./vendor/fflate.js'));
function packSource(P, version) {
  const fins = (P && P.finals) || [];
  const f = version != null ? fins.find(x => x.version === version) : fins[fins.length - 1];
  if (f) return { label: 'v' + f.version, files: f.files.map(x => ({ path: x.path, name: x.name })) };
  const files = [];
  if (P && P.pack) files.push({ path: P.pack.path, name: 'paketas.zip', zip: true, v: P.pack.mtime });
  if (P && P.model) files.push({ path: P.model.path, name: 'modelis.sc', v: P.model.mtime });
  if (P && P.preview) files.push({ path: P.preview.path, name: 'modelis.glb', v: P.preview.mtime });
  return files.length ? { label: 'juodraštis', files } : null;
}
const building = new Set();   // ZIPs being made now (project|version): one at a time each, whichever button was pressed
async function downloadAll(version, btn) {
  const P = pc.projects[cur], src = packSource(P, version), bk = cur + '|' + (version || 'draft'); if (!src || btn.disabled || building.has(bk)) return;
  building.add(bk);
  const pname = (hub.projects[cur] || {}).name || P.name || 'projektas';
  const base = pname.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  const lab = btn.querySelector('.t') || btn, was = lab.textContent;
  btn.disabled = true;
  try {
    const { unzipSync, zipSync, strToU8 } = await getFflate();
    const out = {}, uniq = p => { if (!out[p]) return p; const i = p.lastIndexOf('.'), b = i > p.lastIndexOf('/') ? p.slice(0, i) : p, e = p.slice(b.length); let n = 2; while (out[b + '-' + n + e]) n++; return b + '-' + n + e; },
      put = (name, data) => { const p = uniq(folderOf(name) + name.split('/').pop()); out[p] = [data, { level: /\.(zip|pdf|xlsx|glb|png|jpe?g)$/i.test(p) ? 0 : 6 }]; };
    let i = 0;
    for (const f of src.files) {
      lab.textContent = `Ruošiama… ${++i}/${src.files.length}`;
      const data = new Uint8Array(await (await fetchObj(f.path, f.v)).arrayBuffer());
      // the production ZIP goes in unpacked: CNC programs, drawings, lists, Builder project, each in its folder
      if (f.zip || /_gamyba\.zip$/i.test(f.name)) { for (const [n, d] of Object.entries(unzipSync(data))) if (!n.endsWith('/') && d.length) put(n, d); }
      else put(f.name, data);
    }
    if (P.design) out['projektas_AI.NGINEER.json'] = [strToU8(JSON.stringify(P.design, null, 2)), { level: 6 }];
    const count = k => Object.keys(out).filter(p => p.startsWith(k)).length;
    const readme = [`${pname} — ${src.label}`, `Paruošta ${new Date().toLocaleString('lt-LT')} (AI.NGINEER)`, '',
      ...[['CNC programos (XXL)/', 'CNC programos (SCM)'], ['Brėžiniai/', 'Brėžiniai'], ['Detalių sąrašai/', 'Detalių sąrašai, reportlist'], ['Builder/', 'Builder projektas (Projektai → Importuoti)'], ['3D ir CAD/', '3D ir CAD failai']]
        .filter(([k]) => count(k)).map(([k, t]) => `${k.padEnd(22)} ${String(count(k)).padStart(4)}  ${t}`)].join('\n');
    out['TURINYS.txt'] = [strToU8(readme + '\n'), { level: 6 }];
    lab.textContent = 'Glaudinama…';
    await new Promise(r => setTimeout(r, 30));
    const zip = zipSync(out);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    a.download = `${base}_${src.label === 'juodraštis' ? 'juodrastis' : src.label}_visi_failai.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
    lab.textContent = `Atsisiųsta · ${Object.keys(out).length} failai`;
    setTimeout(() => { lab.textContent = was; }, 4000);
  } catch (e) { alert('Nepavyko paruošti: ' + e.message); lab.textContent = was; }
  btn.disabled = false; building.delete(bk);
}
function drawDlAll(P) {
  const el = $('#dlall'), src = packSource(P);
  if (!src) { el.hidden = true; return; }
  const fin = src.label !== 'juodraštis';
  // CNC programs and drawings are made only when the project is confirmed; a draft has the Builder project and the 3D model
  const has = fin ? src.files.map(f => f.name).join(' ') : '';
  const what = fin ? [/_gamyba\.zip/.test(has) ? 'CNC, brėžiniai, Builder JSON, detalių sąrašai' : (/_brezinai/.test(has) ? 'brėžiniai' : ''), '3D, CAD'].filter(Boolean).join(', ')
    : [P.pack ? 'Builder JSON, detalių sąrašas' : '', '3D, CAD'].filter(Boolean).join(', ') + ' · CNC ir brėžiniai — patvirtinus';
  const k = src.label + '|' + what;
  if (el.dataset.k === k && !el.hidden) return;
  el.dataset.k = k; el.hidden = false;
  el.innerHTML = `<button type="button" class="dlbtn" data-all=""><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7.2 8 10.7l3.5-3.5M3 13.5h10" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span><span class="t">Atsisiųsti viską</span><small>${fin ? 'Galutinė ' + esc(src.label) : 'Juodraštis — dar nepatvirtinta'} · ${esc(what)}</small></span></button>`;
}

// ---------- 3D viewer: the PC's preview.glb. Cabinets are the model's groups (SP3 B2 Plautuvė 600 → SP3 KAIRE, SP3 DURYS1…) ----------
let three = null, shownPrev = null, shownProj = null;
async function preview(p) {
  const key = p ? p.path + '@' + p.mtime : null;
  if (key === shownPrev) return; shownPrev = key;
  const view = $('#v3d'), ph = msg => { view.querySelectorAll('.ph').forEach(x => x.remove()); if (msg) view.insertAdjacentHTML('afterbegin', `<div class="ph">${msg}</div>`); };
  if (!p) { if (three) three.clear(); shownProj = null; ph('Dar nėra modelio'); return; }
  try {
    const [blob, T] = await Promise.all([fetchObj(p.path, p.mtime), initThree()]);
    if (shownPrev !== key) return;
    const same = shownProj === cur; shownProj = cur;
    const buf = await blob.arrayBuffer();
    if (shownPrev !== key) return;
    if (await T.show(buf, same, () => shownPrev !== key) === false) return;   // the same project updated: keep the camera and selection
    ph('');
  } catch (e) { if (shownPrev === key) { shownPrev = undefined; ph('Nepavyko atidaryti 3D vaizdo'); } }   // try again on the next refresh
}
// what a part is, from its name
const CATS = { korpusas: 'Korpusas', fasadai: 'Fasadai', stalciai: 'Stalčiai', lentynos: 'Lentynos', kojos: 'Kojos', furnitura: 'Furnitūra', stalvirsis: 'Stalviršis', prietaisai: 'Buitinė technika', patalpa: 'Patalpa' };
function catOf(part, comp) {
  if (/^room\b|^patalp/i.test(comp)) return 'patalpa';
  if (/stalvir/i.test(comp)) return 'stalvirsis';
  if (/prietais/i.test(comp)) return 'prietaisai';
  if (/furnit|blum|hettich/i.test(comp) || /(lankst|bėgel|begel|tandem|clip|rankenė|rankene|vyri|strypas|movento)/i.test(part)) return 'furnitura';
  const t = part.toLowerCase();
  // appliances and what stands on the worktop: drawn as extras inside a cabinet's group
  if (/(orkait|kaitlent|vir[yi]kl|plautuv|kriaukl|mai[šs]ytuv|[čc]iaup|[šs]aldytuv|[šs]aldikl|indaplov|skalbykl|d[žz]iovykl|mikrobang|garų|gartrauk|gaubt|oven|fridge|hob\b|sink|faucet|\btap\b)/.test(t) && !/(durys|fasad|lentyn|šon|kaire|desine|dugnas)/.test(t)) return 'prietaisai';
  if (/^(durys|fasad|front)/.test(t)) return 'fasadai';
  if (/^(stalč|stalc|st\d)/.test(t)) return 'stalciai';
  if (/^lentyn/.test(t)) return 'lentynos';
  if (/^(koja|cokol)/.test(t)) return 'kojos';
  return 'korpusas';
}
let threeP = null;
const initThree = () => threeP || (threeP = makeThree());   // once, even when two previews arrive together
async function makeThree() {
  const THREE = await import('three');
  const [{ GLTFLoader }, { OrbitControls }, { RoomEnvironment }, { makeResize }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/controls/OrbitControls.js'), import('three/examples/jsm/environments/RoomEnvironment.js'), import('./resize3d.js')]);
  const view = $('#v3d');
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  view.prepend(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
  const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9bdb5, 0.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0004;
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const ctl = new OrbitControls(cam, r.domElement); ctl.enableDamping = true; ctl.dampingFactor = 0.12; ctl.screenSpacePanning = true;
  // geometries, per-part materials and textures of a model that leaves the screen (the shared edge materials stay)
  const freeModel = o => o.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.isMesh && x.material) [].concat(x.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x23261f, transparent: true, opacity: 0.55 });
  const faintEdge = new THREE.LineBasicMaterial({ color: 0x23261f, transparent: true, opacity: 0.16 });
  const cabEdge = new THREE.LineBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.7 });
  const hiEdge = new THREE.LineBasicMaterial({ color: 0xff5a1f });
  const hiColor = new THREE.Color(0xff5a1f), black = new THREE.Color(0), hwColor = new THREE.Color(0x1769c2);
  let root = null, parts = [], cabs = new Map(), center = new THREE.Vector3(), R = 1, hover = null;
  // selection: a cabinet, and maybe one part in it
  const st = { edges: true, xray: false, fit: false, exp: 0, cab: null, part: null, solo: false, off: new Set(), cabOff: new Set(), hidden: new Set() };

  let dirty = true;
  const want = () => { dirty = true; };
  ctl.addEventListener('change', want);
  const size = () => { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); want(); };
  new ResizeObserver(size).observe(view); size();
  const tipEl = document.createElement('div'); tipEl.className = 'rztip'; tipEl.hidden = true; view.append(tipEl);
  const rz = makeResize({ THREE, scene, cam, ctl, canvas: r.domElement, el: view, tip: tipEl, parts: () => parts, want, together: () => $('#rztog').checked, exploded: () => st.exp > 0, onChange: ch => rzSend('resize', ch), arrows: RZ_ARROWS });
  const cabN = () => { const m = st.cab && /^SP(\d+)$/.exec(st.cab); return m ? +m[1] : null; };
  const rzSync = () => rz.sync(canRz() ? pc.projects[cur].design.pieces : [], cabN());
  let tween = null;
  (function loop(t) {
    requestAnimationFrame(loop);
    if (tween) { const k = Math.min(1, (t - tween.t0) / 420), e = 1 - Math.pow(1 - k, 3); cam.position.lerpVectors(tween.p0, tween.p1, e); ctl.target.lerpVectors(tween.c0, tween.c1, e); if (k >= 1) tween = null; dirty = true; }
    ctl.update();
    if (dirty) { dirty = false; rz.frame(); r.render(scene, cam); }
  })(0);

  const boxOf = ms => { const b = new THREE.Box3(); ms.forEach(m => { if (m.visible) b.expandByObject(m); }); if (b.isEmpty()) ms.forEach(m => b.expandByObject(m)); return b; };
  const look = (dir, focus, instant) => {
    const box = boxOf(focus && focus.length ? focus : parts.filter(m => m.visible));
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const rad = Math.max(s.length() / 2, 0.05), dist = rad / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * (cam.aspect < 1 ? 1.1 / cam.aspect : 1.0);
    const p1 = c.clone().add(dir.clone().normalize().multiplyScalar(dist));
    if (instant) { cam.position.copy(p1); ctl.target.copy(c); ctl.update(); want(); }
    else tween = { t0: performance.now(), p0: cam.position.clone(), p1, c0: ctl.target.clone(), c1: c };
  };
  const DIR = { iso: new THREE.Vector3(1, 0.75, 1.5), front: new THREE.Vector3(0, 0.12, 1), side: new THREE.Vector3(1, 0.12, 0), top: new THREE.Vector3(0, 1, 0.001) };
  const curDir = () => cam.position.clone().sub(ctl.target);

  const shown = m => {
    const u = m.userData;
    if (st.hidden.has(u.name) || st.off.has(u.cat) || st.cabOff.has(u.cab + '|' + u.cat)) return false;
    if (st.solo && st.cab && u.cab !== st.cab) return false;
    return true;
  };
  const paint = () => {
    for (const m of parts) {
      const u = m.userData, inCab = st.cab && u.cab === st.cab, isPart = st.part === u.name, hov = hover === m, hw = u.cat === 'furnitura', xr = st.xray || st.fit;
      m.visible = shown(m);
      m.material.emissive.copy(isPart || inCab || hov ? hiColor : black);
      // in the fittings view the hardware is one strong colour, whatever is selected
      if (hw) { if (!u.col) u.col = m.material.color.clone(); m.material.color.copy(st.fit ? hwColor : u.col); if (st.fit && !isPart) m.material.emissive.copy(black); }
      m.material.emissiveIntensity = isPart ? 0.5 : inCab ? (st.part ? 0.04 : 0.12) : hov ? 0.12 : 0;
      // peršviečiant: pasirinkta detalė lieka kieta, redaguojama spintelė pusiau permatoma (matosi vidus), kitos — vos matomos
      const see = xr && !isPart && !hw;   // the fittings stay solid
      // three.js perkompiliuoja šešėliuotoją tik pažymėjus needsUpdate (kitaip lieka OPAQUE ir dalis neperšviečiama)
      if (m.material.transparent !== see) { m.material.transparent = see; m.material.needsUpdate = true; }
      m.material.opacity = !see ? 1 : st.fit ? (inCab ? 0.16 : 0.07) : inCab ? 0.4 : 0.14; m.material.depthWrite = !see;
      m.castShadow = !xr;
      u.edges.visible = (hw && st.xray && !st.fit && !isPart) || u.noEdge ? false : st.edges || isPart || inCab;
      u.edges.material = isPart ? hiEdge : hw && st.fit ? edgeMat : inCab ? cabEdge : st.fit ? faintEdge : edgeMat;
    }
    want();
  };
  const explode = () => {
    for (const m of parts) {
      const u = m.userData, own = st.cab && u.cab === st.cab;
      // with a cabinet picked, only it comes apart (around its own centre)
      const d = st.cab ? (own ? u.cdir : null) : u.dir;
      m.position.copy(u.p0); if (d) m.position.addScaledVector(d, st.exp * (st.cab ? u.cR : R) * 0.9);
    }
    want();
  };
  const mm = v => Math.round(v * 1000);
  const dimsOf = ms => { const s = boxOf(ms).getSize(new THREE.Vector3()); return [mm(s.x), mm(s.y), mm(s.z)]; };
  const info = () => {
    const el = $('#vinfo');
    const ms = st.part ? parts.filter(m => m.userData.name === st.part) : st.cab ? cabs.get(st.cab).meshes : [];
    if (!ms.length) { el.hidden = true; return; }
    const dz = !st.part && designOf(cabs.get(st.cab)), d = dz && dz.width != null ? [dz.width, dz.height, dz.depth] : dimsOf(ms);
    el.innerHTML = st.part ? `<b>${esc(st.part)}</b><span>${esc(d.join(' × '))} mm</span>` : `<b>${esc(cabs.get(st.cab).title)}</b><span>${esc(d.join(' × '))} mm · spustelėkite dar kartą — detalė</span>`;
    el.hidden = false;
  };
  const changed = () => { paint(); explode(); info(); cabCard(); rzSync(); rzBar(); };
  const select = (cab, part, frame) => {
    const was = st.cab; st.cab = cab; st.part = part;
    if (cab !== was) { st.solo = false; st.cabOff.clear(); if (!rzWait) rzNote = null; }
    changed();
    if (frame && cab) look(curDir(), part ? parts.filter(m => m.userData.name === part) : cabs.get(cab).meshes);
  };

  // click: first the cabinet, then a part in it; Esc goes back out
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hit = e => { const b = r.domElement.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, cam); const h = ray.intersectObjects(parts.filter(m => m.visible), false); return h.length ? h[0].object : null; };
  let down = null;
  r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  r.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; down = null;
    const m = hit(e);
    if (!m) { if (!st.solo) select(null, null); return; }
    const u = m.userData;
    if (st.cab === u.cab) select(u.cab, st.part === u.name ? null : u.name); else select(u.cab, null);
  });
  r.domElement.addEventListener('dblclick', e => { const m = hit(e); if (m) { select(m.userData.cab, null); st.solo = true; changed(); look(DIR.iso, cabs.get(m.userData.cab).meshes); } else look(DIR.iso); });
  let hv = 0; r.domElement.addEventListener('pointermove', e => { if (e.buttons || e.pointerType !== 'mouse' || ++hv % 2) return; const m = hit(e); if (m !== hover) { hover = m; r.domElement.style.cursor = m ? 'pointer' : ''; paint(); } });
  r.domElement.addEventListener('pointerleave', () => { if (hover) { hover = null; paint(); } });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !st.cab || (e.target.closest && e.target.closest('input,textarea')) || $('#view').dataset.v !== '3d') return;
    if (st.part) select(st.cab, null); else if (st.solo) { st.solo = false; changed(); look(curDir()); } else select(null, null);
  });

  // ---- the cabinet card: show/hide, its parts, and a change to send to the PC ----
  const designOf = c => { const ps = ((pc.projects[cur] || {}).design || {}).pieces || []; return ps.find(p => c.tokens.includes(String(p.id))) || null; };
  function cabCard() {
    const el = $('#cab'); const c = st.cab && cabs.get(st.cab);
    if (!c) { el.hidden = true; el.dataset.k = ''; return; }
    const d = designOf(c), dims = d && d.width != null ? [d.width, d.height, d.depth] : dimsOf(c.meshes);
    const cats = [...new Set(c.meshes.map(m => m.userData.cat))];
    const names = [...new Set(c.meshes.map(m => m.userData.name))];
    const k = st.cab + '|' + cur;
    const keepForm = el.dataset.k === k;   // re-render the top, keep what the user is typing
    const form = keepForm ? el.querySelector('.cedit') : null;
    el.innerHTML = `<div class="chead"><div><b>${esc(c.title)}</b><span>${esc(dims.join(' × '))} mm · ${names.length} detal.</span></div><button type="button" class="ibtn" data-c="close" title="Uždaryti (Esc)" aria-label="Uždaryti">×</button></div>
<div class="crow2"><button type="button" class="btn sm${st.solo ? '' : ' ghost'}" data-c="solo" aria-pressed="${st.solo}">${st.solo ? 'Rodyti visą virtuvę' : 'Tik ši spintelė'}</button><button type="button" class="btn sm ghost" data-c="fit">Priartinti</button></div>
${cats.length > 1 ? `<div class="ccats">${cats.map(ct => `<label class="tg"><input type="checkbox" data-cat="${ct}"${st.cabOff.has(st.cab + '|' + ct) ? '' : ' checked'}> ${CATS[ct]}</label>`).join('')}</div>` : ''}
<details class="cparts"${el.querySelector('.cparts[open]') ? ' open' : ''}><summary>Detalės (${names.length})</summary><ul>${names.map(n => { const ms = c.meshes.filter(m => m.userData.name === n), dd = dimsOf(ms).sort((a, b) => b - a); return `<li class="${st.part === n ? 'on' : ''}"><button type="button" data-part="${esc(n)}"><span>${esc(n.replace(c.key, '').trim() || n)}</span><small>${dd.join('×')}</small></button><button type="button" class="eye${st.hidden.has(n) ? ' off' : ''}" data-eye="${esc(n)}" aria-label="${st.hidden.has(n) ? 'Rodyti' : 'Slėpti'} ${esc(n)}">${st.hidden.has(n) ? '◌' : '●'}</button></li>`; }).join('')}</ul></details>`;
    if (form) el.appendChild(form);
    else el.insertAdjacentHTML('beforeend', `<form class="cedit"><h3>Keisti ${st.part ? 'detalę ar ' : ''}spintelę</h3>
<div class="cdims"><label>Plotis<input type="number" name="w" value="${esc(dims[0])}" min="50" max="4000" step="1"></label><label>Aukštis<input type="number" name="h" value="${esc(dims[1])}" min="50" max="3000" step="1"></label><label>Gylis<input type="number" name="d" value="${esc(dims[2])}" min="50" max="1200" step="1"></label>${canRz() && d && d.frame ? `<label>Nuo sienos<input type="number" name="x" value="${esc(d.x)}" min="0" max="20000" step="any"></label>${d.type === 'wall' ? `<label>Nuo grindų<input type="number" name="z" value="${esc(d.z)}" min="0" max="4000" step="any"></label>` : ''}` : ''}</div>
${quickHtml(d)}<div class="cq">${['Pridėti lentyną', 'Durys → stalčiai', 'Stalčiai → durys', 'Kitas fasado dekoras', 'Push-to-open', 'Pašalinti spintelę'].map(q => `<button type="button" data-q="${q}">${q}</button>`).join('')}</div>
<textarea name="t" rows="2" placeholder="Ką dar pakeisti? Pvz.: viena lentyna žemiau, rankenėlė kairėje"></textarea>
<div class="crow2"><span class="cmsg"></span><button type="submit" class="btn warn sm">Siųsti pakeitimą</button></div></form>`);
    const f = el.querySelector('.cedit'); f.dataset.dims = dims.join(','); f.querySelector('h3').innerHTML = 'Keisti spintelę' + (st.part ? ` <small>· pažymėta ${esc(st.part)}</small>` : '');
    el.dataset.k = k; el.hidden = false;
  }
  $('#cab').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c === 'close') select(null, null);
    else if (b.dataset.c === 'solo') { st.solo = !st.solo; changed(); look(st.solo ? DIR.iso : curDir(), st.solo ? cabs.get(st.cab).meshes : null); }
    else if (b.dataset.c === 'fit') look(curDir(), cabs.get(st.cab).meshes);
    else if (b.dataset.part) select(st.cab, st.part === b.dataset.part ? null : b.dataset.part, false);
    else if (b.dataset.eye) { const n = b.dataset.eye; st.hidden.has(n) ? st.hidden.delete(n) : st.hidden.add(n); if (st.part === n) st.part = null; changed(); }
    else if (b.dataset.qk) { const p = rz.piece(cabN()); if (!p) return; const v = b.dataset.v; rzSend('quick', [{ n: p.n, [b.dataset.qk]: v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v, ...(b.dataset.sec ? { sec: +b.dataset.sec } : {}) }]); }
    else if (b.dataset.q) { const t = e.target.closest('form').t; t.value = (t.value.trim() ? t.value.trim() + '; ' : '') + b.dataset.q.toLowerCase(); t.focus(); }
  });
  $('#cab').addEventListener('change', e => { const ct = e.target.dataset.cat; if (!ct) return; const k = st.cab + '|' + ct; e.target.checked ? st.cabOff.delete(k) : st.cabOff.add(k); changed(); });
  $('#cab').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, c = cabs.get(st.cab); if (!c) return;
    const old = f.dataset.dims.split(',').map(Number), nw = [f.w.value, f.h.value, f.d.value].map(Number), lab = ['plotis', 'aukštis', 'gylis'];
    const ch = nw.map((v, i) => v && v !== old[i] ? `${lab[i]} ${old[i]} → ${v} mm` : '').filter(Boolean);
    const t = f.t.value.trim(), rp = canRz() && rz.piece(cabN());
    const mv = rp ? ['x', 'z'].filter(k => f[k] && f[k].value !== '' && Math.abs(+f[k].value - rp[k]) > 0.05) : [];
    if (rp && !t && (ch.length || mv.length)) {   // tik skaičiai: perskaičiuoja Builder, be Claude
      const list = rz.typed(cabN(), { W: nw[0] || rp.width, H: nw[1] || rp.height, D: nw[2] || rp.depth, x: mv.includes('x') ? +f.x.value : rp.x, z: mv.includes('z') ? +f.z.value : rp.z });
      if (list.length) rzSend('resize', list); else rzSay((rp.fixed || []).includes('W') && nw[0] !== old[0] ? 'Plotis pagal prietaisą – nekeičiamas.' : RZ_ERR.range, true);
      return;
    }
    if (rp) for (const k of mv) ch.push(`${k === 'x' ? 'nuo sienos' : 'nuo grindų'} ${rp[k]} → ${+f[k].value} mm`);
    if (!ch.length && !t) { f.querySelector('.cmsg').textContent = 'Įrašykite, ką pakeisti'; return; }
    const msg = `Spintelė ${c.title} (dabar ${old.join('×')} mm)${st.part ? `, detalė ${st.part}` : ''}: ${[...ch, t].filter(Boolean).join('; ')}.`;
    f.querySelector('button[type=submit]').disabled = true;
    const sent = await send('chat', msg, { alone: true });
    f.querySelector('button[type=submit]').disabled = false;
    if (!sent) { f.querySelector('.cmsg').textContent = sending ? 'Palaukite, kol išsiųs ankstesnę žinutę, ir bandykite dar kartą' : 'Neišsiųsta — bandykite dar kartą'; return; }
    f.t.value = ''; f.dataset.dims = nw.join(',');
    f.querySelector('.cmsg').textContent = 'Išsiųsta — modelis atsinaujins, kai biuro kompiuteris baigs';
  });

  // the whole model: which kinds of parts to show
  const layers = () => {
    const have = [...new Set(parts.map(m => m.userData.cat))].filter(c => c !== 'korpusas');
    $('#vlayers').hidden = !have.length;
    $('#vlayers ul').innerHTML = have.map(c => `<li><label class="tg"><input type="checkbox" data-layer="${c}"${st.off.has(c) ? '' : ' checked'}> ${CATS[c]}</label></li>`).join('');
    toggles();
  };
  // the three everyday switches next to the camera buttons; fronts and appliances are the same layers as in the "Rodyti" list
  const toggles = () => {
    const have = new Set(parts.map(m => m.userData.cat));
    for (const b of document.querySelectorAll('#vtg [data-tg]')) { const k = b.dataset.tg; b.hidden = !have.has(k === 'fit' ? 'furnitura' : k); b.setAttribute('aria-pressed', String(k === 'fit' ? st.fit : !st.off.has(k))); }
    $('#vtg').hidden = !document.querySelector('#vtg [data-tg]:not([hidden])');
  };
  $('#vtg').onclick = e => { const b = e.target.closest('[data-tg]'); if (!b) return; const k = b.dataset.tg;
    if (k === 'fit') { st.fit = !st.fit; if (st.fit) st.off.delete('furnitura'); } else st.off.has(k) ? st.off.delete(k) : st.off.add(k);
    layers(); changed(); };
  $('#vlayers').addEventListener('change', e => { const c = e.target.dataset.layer; if (!c) return; e.target.checked ? st.off.delete(c) : st.off.add(c); toggles(); changed(); });

  three = {
    rz, cabN, clear() { if (root) { scene.remove(root); freeModel(root); } root = null; parts = []; cabs = new Map(); st.cab = st.part = null; info(); cabCard(); $('#vsize').textContent = ''; want(); },
    show(buf, keep, stale) {
      return new Promise((ok, bad) => new GLTFLoader().parse(buf, '', g => {
        if (stale && stale()) { freeModel(g.scene); return ok(false); }   // a newer model arrived while this one was read
        if (root) { scene.remove(root); freeModel(root); }
        g.scene.updateMatrixWorld(true);
        const nm = o => (o.userData && o.userData.name) || o.name || '';
        const meshes = []; g.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
        // cabinet = the group a part sits in (under the file's top "preview" wrapper); part = the node under it
        const info0 = meshes.map(m => {
          const chain = []; for (let o = m; o && o !== g.scene; o = o.parent) chain.unshift(o);
          // the file's own top group ("preview" when the PC saves, "live" while it works, or any other name) is not a cabinet
          if (chain.length > 2 && !chain[0].isMesh && !/:\d+$/.test(nm(chain[0])) && (g.scene.children.length === 1 || /^(preview|live|scene|root)$/i.test(nm(chain[0])))) chain.shift();
          const comp = chain[0], part = chain[1] || chain[0];
          return { m, comp: nm(comp).replace(/:\d+$/, ''), part: nm(part) || nm(m) };
        });
        cabs = new Map();
        const keyOf = n => { const t = n.split(/[\s_-]+/)[0]; return /^[A-Za-z]{1,4}\d+$/.test(t) ? t : n; };
        for (const x of info0) {
          let key = keyOf(x.comp);
          // hardware kept in one group (BLUM_FURNITURA) belongs to the cabinet its name starts with
          const pk = keyOf(x.part); if (key !== pk && /^[A-Za-z]{1,4}\d+$/.test(pk) && info0.some(y => keyOf(y.comp) === pk)) key = pk;
          if (!cabs.has(key)) cabs.set(key, { key, title: x.comp, tokens: x.comp.split(/[\s_:]+/), meshes: [] });
          if (keyOf(x.comp) === key) cabs.get(key).title = x.comp;
          x.key = key; cabs.get(key).meshes.push(x.m);
        }
        for (const c of cabs.values()) c.tokens = c.title.split(/[\s_:]+/);
        root = new THREE.Group(); meshes.forEach(m => root.attach(m)); scene.add(root);
        parts = meshes;
        const box = new THREE.Box3().setFromObject(root); center = box.getCenter(new THREE.Vector3()); const s = box.getSize(new THREE.Vector3()); R = Math.max(s.x, s.y, s.z) || 1;
        const cbox = new Map([...cabs].map(([k, c]) => { const b = new THREE.Box3(); c.meshes.forEach(m => b.expandByObject(m)); return [k, b]; }));
        const eds = [];
        info0.forEach(x => {
          const m = x.m, src = m.material;
          const mat = new THREE.MeshStandardMaterial({ color: src.color ? src.color.clone() : 0xcccccc, map: src.map || null });
          mat.roughness = 0.62; mat.metalness = 0; mat.envMapIntensity = 0.9; mat.polygonOffset = true; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
          m.material = mat; m.castShadow = true; m.receiveShadow = true;
          const ed = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), edgeMat); eds.push([m, ed]); ed.raycast = () => {}; m.add(ed);
          const mc = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
          const cb = cbox.get(x.key), cs = cb.getSize(new THREE.Vector3()), cc = cb.getCenter(new THREE.Vector3());
          const name = x.part.replace(/_/g, ' ').trim();
          const rest = name.startsWith(x.key) ? name.slice(x.key.length).replace(/^[\s_-]+/, '') : name;
          m.userData = { edges: ed, p0: m.position.clone(), name, cab: x.key, cat: catOf(rest, x.comp), noEdge: /^(Ekscentrikai|Konfirmatai)$/.test(rest),
            dir: mc.clone().sub(center).divide(new THREE.Vector3(s.x || 1, s.y || 1, s.z || 1)),
            cdir: mc.clone().sub(cc).divide(new THREE.Vector3(cs.x || 1, cs.y || 1, cs.z || 1)), cR: Math.max(cs.x, cs.y, cs.z) || R };
          m.name = name;
        });
        // drilled hinge cups showed through the fronts as small circles: a front keeps only its long edges
        for (const [m, ed] of eds) if (m.userData.cat === 'fasadai') { const a = ed.geometry.getAttribute('position').array, keep = [];
          for (let i = 0; i < a.length; i += 6) if (Math.hypot(a[i] - a[i + 3], a[i + 1] - a[i + 4], a[i + 2] - a[i + 5]) > 0.012) for (let k = 0; k < 6; k++) keep.push(a[i + k]);
          ed.geometry.dispose(); ed.geometry = new THREE.BufferGeometry(); ed.geometry.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); }
        ground.position.set(center.x, box.min.y - 0.0005, center.z); ground.scale.setScalar(R * 6);
        sun.position.set(center.x + R * 1.2, box.max.y + R * 2.2, center.z + R * 1.6); sun.target.position.copy(center);
        const sc = sun.shadow.camera; sc.left = sc.bottom = -R * 1.5; sc.right = sc.top = R * 1.5; sc.near = 0.01; sc.far = R * 8; sc.updateProjectionMatrix();
        cam.near = R / 200; cam.far = R * 60; cam.updateProjectionMatrix();
        $('#vsize').textContent = `${mm(s.x)} × ${mm(s.y)} × ${mm(s.z)} mm`;
        if (!keep || (st.cab && !cabs.has(st.cab))) { st.cab = st.part = null; st.solo = false; st.cabOff.clear(); }
        if (!keep) { st.hidden.clear(); }
        layers(); changed();
        if (!keep) look(DIR.iso, null, true);
        ok();
      }, bad));
    },
    refit() { look(curDir(), st.solo && st.cab ? cabs.get(st.cab).meshes : null); },
    cam(v) { look(DIR[v], st.solo && st.cab ? cabs.get(st.cab).meshes : null); },
    set(k, v) { st[k] = v; if (k === 'exp') explode(); else paint(); },
    // from the parts list (T1, B2…): the cabinet whose name carries that id
    pick(id) { const c = [...cabs.values()].find(c => c.key === id || c.tokens.includes(id)); if (!c) return 0; select(c.key, null, true); return c.meshes.length; },
  };
  return three;
}

// greiti pakeitimai kortelėje: be Claude, per kelias sekundes (furniture-ai-3d/lib/resize.js quick)
function quickHtml(d) {
  const q = d && d.quick; if (!q || !d.n || !canRz() || !pc.agents.quick) return '';
  const seg = (lab, k, opts, cur, sec) => `<div class="qr"><span>${lab}</span><div class="seg sm" role="group" aria-label="${lab}">${opts.map(([v, t]) => `<button type="button" data-qk="${k}" data-v="${v}"${sec != null ? ` data-sec="${sec}"` : ''} aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</div></div>`;
  const step = (lab, k, n, lo, hi) => `<div class="qr"><span>${lab}</span><div class="seg sm" role="group" aria-label="${lab}"><button type="button" data-qk="${k}" data-v="${n - 1}"${n <= lo ? ' disabled' : ''} aria-label="Mažiau">−</button><b>${n}</b><button type="button" data-qk="${k}" data-v="${n + 1}"${n >= hi ? ' disabled' : ''} aria-label="Daugiau">+</button></div></div>`;
  const ds = q.doors || [];
  return '<div class="quick">' + ds.map((o, i) => seg('Lankstai' + (ds.length > 1 ? (i === 0 ? ' (apačia)' : i === ds.length - 1 ? ' (viršus)' : ' (vidurys)') : ''), 'hinge', [['left', 'Kairėje'], ['right', 'Dešinėje']], o.side, o.sec)).join('')
    + (q.vis ? `<div class="qr"><span>Matomas šonas</span><div class="seg sm" role="group" aria-label="Matomas šonas"><button type="button" data-qk="visL" data-v="${!q.vis.L}" aria-pressed="${!!q.vis.L}">Kairys</button><button type="button" data-qk="visR" data-v="${!q.vis.R}" aria-pressed="${!!q.vis.R}">Dešinys</button></div></div>` : '')
    + (ds.length || q.nDrawers || q.nDoors ? seg('Atidarymas', 'grip', [['bar', 'Rankena'], ['push', 'Paspaudus']], q.grip) : '')
    + (q.shelves != null ? step('Lentynos', 'shelves', q.shelves, 0, 12) : '') + (q.nDoors ? seg('Durys', 'nDoors', [[1, '1'], [2, '2']], q.nDoors) : '') + (q.nDrawers ? step('Stalčiai', 'nDrawers', q.nDrawers, 1, 6) : '') + '</div>';
}
// ---------- dydžio keitimas tempiant (resize3d.js): užklausa kompiuteriui, atsakymas ir „Atgal“ ----------
const RZ_ERR = { clash: 'Nepakeista – susikirstų: ', room: 'Nepakeista – netelpa patalpoje.', complex: 'Taip pakeisti nepavyko. Parašykite, ką keisti, pokalbyje.', build: 'Nepakeista – tokio dydžio pagaminti nepavyksta.', range: 'Nepakeista – netinkamas dydis.', same: 'Toks dydis jau yra.', busy: 'Palaukite, kol bus baigta dabartinė užduotis.', bad: 'Nepakeista – patikrinkite skaičius.', no_undo: 'Nebėra ko grąžinti.', no_door: 'Šios durys taip nekeičiamos.', two_doors: 'Dvi durys – lankstai abiejuose šonuose.', no_shelf: 'Čia lentynų nėra.', no_drawer: 'Čia stalčių nėra.', many: 'Kelios dalys – parašykite, kurią keisti.', no_cabinets: 'Šį projektą pirmiausia pakeiskite pokalbyje – tada bus galima tempti.', generic: 'Nepakeista. Pabandykite dar kartą.' };
const RZ_ARROWS = true;   // false — be tempimo rodyklių, dydžiai tik įrašomi kortelėje
let rzWait = null, rzNote = null;   // laukiama užklausa; paskutinis pranešimas (projektas, tekstas)
function rzSay(t, bad) { rzNote = { cur, t, bad }; rzBar(); }
function rzBar() {
  const b = $('#rzbar'); if (!b) return;
  b.hidden = !canRz() || $('#view').dataset.v !== '3d'; if (b.hidden) return;
  const P = pc.projects[cur], n = three && three.cabN ? three.cabN() : null, p = n && three.rz.piece(n), m = $('#rzmsg');
  const note = rzNote && rzNote.cur === cur ? rzNote : null;
  m.textContent = rzWait ? 'Perskaičiuojama…' : note ? note.t : !p ? (RZ_ARROWS ? 'Spustelėkite spintelę ir tempkite rodykles.' : 'Spustelėkite spintelę – dydžius keiskite kortelėje.') : (RZ_ARROWS ? 'Rodyklės keičia dydį, apskritimas – vietą.' : 'Įrašykite naujus dydžius kortelėje ir spauskite „Siųsti pakeitimą“.') + ((p.fixed || []).includes('W') ? ' Plotis pagal prietaisą – nekeičiamas.' : (RZ_ARROWS ? ' Alt – be pritraukimo.' : ''));
  m.classList.toggle('bad', !rzWait && !!(note && note.bad));
  $('#rzundo').disabled = !P.undo || !!rzWait || !!runningReq(cur);
}
// „SP3 × SP8“ → spintelių žymos iš detalių sąrašo (B2 × W1), kiekviena pora vieną kartą
const rzNames = (pid, l) => { const ps = (((pc.projects[pid] || {}).design || {}).pieces || []); return [...new Set((l || []).map(x => String(x).split(' × ').map(n => { const m = /^SP(\d+)$/.exec(n), p = m && ps.find(q => q.n === +m[1]); return p ? p.id : n.replace(/^STALVIRSIS.*/, 'stalviršis'); }).sort().join(' × ')))].join(', '); };
async function rzSend(kind, changes) {
  const back = () => three && three.rz.cancel();
  if (rzWait || sending || !canRz()) return back();
  if (runningReq(cur)) { back(); return rzSay(RZ_ERR.busy, true); }
  if (!online()) { back(); return rzSay('Biuro kompiuteris neprisijungęs.', true); }
  const pid = cur, id = uid('q'); rzWait = id; rzNote = null; rzBar();
  let res = null;
  try {
    // baigtos tempimo užklausos išmetamos: sąraše telpa 60, jame turi likti pokalbio failai
    await mutateHub(d => { d.requests = d.requests.filter(q => !(isRz(q) && (pc.jobs[q.id] || {}).status === 'done')); d.requests.push({ id, pid, kind, ...(kind === 'quick' ? { ops: changes } : { changes }), ts: Date.now(), by: me.display_name }); });
    for (const t0 = Date.now(); Date.now() - t0 < 120000;) {
      await new Promise(r => setTimeout(r, 600));
      try { await load(); } catch (e) { if (e.status === 401) location.reload(); continue; }
      const j = pc.jobs[id]; if (j && j.status === 'done') { res = j.result || { code: 'generic' }; break; }
    }
  } catch { res = null; }
  rzWait = null;
  let msg = '', bad = !(res && res.ok);
  if (!res) msg = 'Kompiuteris neatsakė. Patikrinkite, ar jis įjungtas.';
  else if (!res.ok) msg = (RZ_ERR[res.code] || RZ_ERR.generic) + (res.code === 'clash' ? rzNames(pid, res.clashes) + '.' : '');
  else msg = kind === 'undo' ? 'Grąžinta.' : 'Pakeista. Susikirtimų nėra.' + ((res.warnings || []).length ? ' ' + res.warnings.join(' ') : '');
  rzNote = { cur: pid, t: msg, bad };
  if (bad) back(); else $('#cab').dataset.k = '';   // kortelėje — nauji matmenys
  render();
}

// ---------- actions ----------
// a project name from the first message: its first words
function nameFrom(text) {
  const t = String(text || '').split('\n').map(x => x.trim()).find(Boolean) || '';
  let n = t.replace(/[„“"«»]/g, '').split(/\s+/).slice(0, 6).join(' ');
  if (n.length > 48) n = n.slice(0, 47).replace(/\s+\S*$/, '') + '…';
  n = n.replace(/[,.:;!?\-–—]+$/, '');
  return n ? n[0].toUpperCase() + n.slice(1) : (pending[0] ? pending[0].name.replace(/\.[^.]+$/, '') : 'Projektas ' + new Date().toLocaleDateString('lt-LT'));
}
async function send(kind, text, opt = {}) {   // opt.alone: a message from elsewhere (the cabinet card): leave the message box and its files alone
  if (sending || (!cur && kind !== 'chat')) return false;
  sending = true; drawProject(); let ok = false;
  try {
    if (!cur) {
      const pid = uid('p'), name = nameFrom(text);
      await mutateHub(d => { d.projects[pid] = { name, created: Date.now(), by: me.display_name }; });
      cur = pid; try { localStorage.setItem('ain.cur', cur); } catch {} lastDraw = '';
    }
    const id = uid('q');
    const files = [];
    for (const f of (kind === 'chat' && !opt.alone ? pending : [])) {
      const p = `${cur}/in/${id}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`;
      await upload(p, f); files.push({ name: f.name, path: p, size: f.size });
    }
    await mutateHub(d => d.requests.push({ id, pid: cur, kind, text: text || '', files, ts: Date.now(), by: me.display_name, provider: engNow() }));
    if (kind === 'chat' && !opt.alone) { pending.forEach(dropThumb); pending = []; $('#msg').value = ''; chips(); }
    ok = true;
  } catch (e) { alert('Nepavyko išsiųsti: ' + e.message); }
  sending = false; render();
  return ok;
}
const thumbs = new WeakMap();
const dropThumb = f => { const u = thumbs.get(f); if (u) { URL.revokeObjectURL(u); thumbs.delete(f); } };
const thumb = f => { if (!/^image\//.test(f.type)) return ''; if (!thumbs.has(f)) thumbs.set(f, URL.createObjectURL(f)); return `<img src="${thumbs.get(f)}" alt="">`; };
function chips() {
  $('#chips').innerHTML = pending.map((f, i) => `<span class="chip${f.type.startsWith('image/') ? ' pic' : ''}">${thumb(f)}<span class="cn">${esc(f.name)}</span> <button type="button" data-rm="${i}" aria-label="Pašalinti ${esc(f.name)}">×</button></span>`).join('');
}
let pasteN = 0;
function addFiles(list, pasted) {
  for (let f of list) {
    if (f.size > 25 * 1048576) { alert(f.name + ': per didelis (iki 25 MB)'); continue; }
    // a screenshot from the clipboard is always "image.png": give each its own name
    if (pasted || !f.name || /^image\.(png|jpe?g|gif|webp)$/i.test(f.name)) {
      const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\W.*/, '');
      const d = new Date(), p = n => String(n).padStart(2, '0');
      f = new File([f], `iklijuota-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${++pasteN}.${ext}`, { type: f.type });
    }
    pending.push(f);
  }
  chips(); $('#msg').focus();
}
// a picture dragged from another browser tab arrives as a link, not a file: fetch it if that site allows
async function addDroppedLink(dt) {
  const html = dt.getData('text/html'), m = html && html.match(/<img[^>]+src="([^"]+)"/i);
  const url = (m && m[1].replace(/&amp;/g, '&')) || (dt.getData('text/uri-list') || '').split('\n').find(x => x && !x.startsWith('#'));
  if (!url || !/^(https?:|data:)/.test(url)) return;
  try {
    const b = await (await fetch(url)).blob();
    if (!/^image\//.test(b.type) && b.type !== 'application/pdf') throw new Error('ne paveikslėlis');
    const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || '').replace(/[^\w.\-]+/g, '_') || 'paveikslelis';
    addFiles([new File([b], /\.\w{2,4}$/.test(name) ? name : name + '.' + (b.type.split('/')[1] || 'png'), { type: b.type })]);
  } catch (e) { alert('Šios nuotraukos iš to puslapio paimti nepavyko. Išsaugokite ją kompiuteryje ir nutempkite failą, arba nukopijuokite (dešinys pelės klavišas → Kopijuoti vaizdą) ir įklijuokite Cmd+V.'); }
}
async function download(p, name) {
  try { const b = await fetchObj(p); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  catch (e) { alert('Nepavyko atsisiųsti: ' + e.message); }
}

function bind() {
  $('#out').onclick = () => { W.logout(); location.reload(); };
  $('#newchat').onclick = () => { cur = null; try { localStorage.removeItem('ain.cur'); } catch {} lastDraw = ''; shownPrev = undefined; liveKey = undefined; stopReplay(); rp.key = null; rp.d = null; pending.forEach(dropThumb); pending = []; chips(); if (three) three.clear(); shownProj = null; render(); $('#msg').focus(); };
  $('#log').addEventListener('click', e => { const a = e.target.closest('[data-pic]'); if (!a) return; e.preventDefault(); const u = picUrls.get(a.dataset.pic); if (u) window.open(u, '_blank'); });
  $('#log').addEventListener('click', e => { const b = e.target.closest('[data-ex]'); if (!b) return; const t = $('#msg'); t.value = b.dataset.ex; t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  $('#rtabs').onclick = e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); };
  $('#big').onclick = () => { const on = $('.right').classList.toggle('fullmode'); $('#big').textContent = on ? 'Sumažinti' : 'Padidinti'; $('#big').setAttribute('aria-pressed', on); if (three) setTimeout(() => three.refit(), 80); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('.right').classList.contains('fullmode')) $('#big').click(); });
  // a framed SolidCraft may not open a file picker, and Chrome won't hand it a file dragged from this page:
  // download the model, then drag the real file (downloads bubble / Finder) onto the editor
  $('#cams').onclick = e => { const b = e.target.closest('[data-cam]'); if (b && three) three.cam(b.dataset.cam); };
  $('#vedges').onchange = e => three && three.set('edges', e.target.checked);
  $('#vxray').onchange = e => three && three.set('xray', e.target.checked);
  $('#rzundo').onclick = () => rzSend('undo');
  $('#vexp').oninput = e => three && three.set('exp', e.target.value / 100);
  $('#mchip').onclick = () => { if (scFile) { const a = document.createElement('a'); a.href = URL.createObjectURL(scFile); a.download = scFile.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } };
  splitter();
  $('#rpplay').innerHTML = PLAY;
  $('#rpplay').onclick = playReplay;
  $('#rpr').oninput = e => { stopReplay(); frame(+e.target.value); };
  $('#plist').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; cur = b.dataset.p; try { localStorage.setItem('ain.cur', cur); } catch {} lastDraw = ''; shownPrev = undefined; liveKey = undefined; stopReplay(); rp.key = null; rp.d = null; pending.forEach(dropThumb); pending = []; chips(); if (three) three.clear(); shownProj = null; render(); };
  $('#comp').onsubmit = e => { e.preventDefault(); const t = $('#msg').value.trim(); if (!t && !pending.length) return $('#msg').focus(); send('chat', t); };
  // Enter sends, Shift+Enter is a new line; the box grows with the text
  $('#msg').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#comp').requestSubmit(); } };
  const grow = () => { const t = $('#msg'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, innerHeight * 0.4) + 'px'; };
  $('#msg').addEventListener('input', grow); window.addEventListener('resize', grow);
  const setVal = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  Object.defineProperty($('#msg'), 'value', { get() { return setVal.get.call(this); }, set(v) { setVal.set.call(this, v); requestAnimationFrame(grow); } });
  // answers: copy the text
  $('#log').addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (!b) return; const t = b.closest('.bd').querySelector('.md'); navigator.clipboard.writeText(t.innerText).then(() => { b.textContent = 'Nukopijuota'; setTimeout(() => { b.textContent = 'Kopijuoti'; }, 1500); }); });
  // the project list folds to a narrow rail
  const side = on => { $('#app').classList.toggle('sidecol', !on); $('#sidet').setAttribute('aria-expanded', on); $('#sidet').title = on ? 'Suskleisti projektų sąrašą' : 'Išskleisti projektų sąrašą'; try { localStorage.setItem('ain.side', on ? '1' : '0'); } catch {} };
  let sideOpen = true; try { const v = localStorage.getItem('ain.side'); sideOpen = v ? v === '1' : innerWidth > 1200; } catch {}
  side(sideOpen);
  $('#sidet').onclick = () => side($('#app').classList.contains('sidecol'));
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'b' && !e.shiftKey && !e.altKey) { e.preventDefault(); $('#sidet').click(); } });
  $('#file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('#eng').onclick = e => { const b = e.target.closest('button[data-eng]'); if (!b || b.disabled) return; eng = b.dataset.eng; try { localStorage.setItem('ain.eng', eng); } catch {} drawEng(); };
  drawEng();
  $('#comp').querySelector('label.attach').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } };
  $('#chips').onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { pending.splice(+b.dataset.rm, 1).forEach(dropThumb); chips(); } };
  // paste a screenshot or copied picture anywhere on the page (Cmd/Ctrl+V), not only in the message box
  document.addEventListener('paste', e => {
    const t = e.target, other = t && t.matches && t.matches('input:not([type=checkbox]),textarea') && t.id !== 'msg';
    const fs = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean);
    if (!fs.length || other || $('#comp textarea').disabled) return;
    e.preventDefault(); addFiles(fs, true);
  });
  // drop files anywhere on the page; a sheet says where they go
  let depth = 0;
  const isDrag = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/uri-list');
  const sheet = $('#dropsheet');
  document.addEventListener('dragenter', e => { if (!isDrag(e)) return; e.preventDefault(); depth++; sheet.hidden = false; });
  document.addEventListener('dragover', e => { if (!isDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  document.addEventListener('dragleave', e => { if (!isDrag(e)) return; if (--depth <= 0) { depth = 0; sheet.hidden = true; } });
  document.addEventListener('drop', e => {
    if (!isDrag(e)) return; e.preventDefault(); depth = 0; sheet.hidden = true;
    if (sending) return;
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); else addDroppedLink(e.dataTransfer);
  });
  $('#fin').onclick = () => { const t = $('#msg').value.trim(); if (confirm('Paruošti galutinę versiją: CAD failą, STEP, 3D, santrauką' + ' (virtuvėms — brėžinius ir CNC programas)?')) { $('#msg').value = ''; send('finalize', t); } };
  $('#reset').onclick = () => { if (confirm('Pradėti naują pokalbį? Projektas ir modelis lieka, Claude tik pamirš ankstesnį pokalbį.')) send('reset', ''); };
  $('#stop').onclick = async () => { const q = runningReq(cur); if (!q) return; try { await mutateHub(d => d.requests.push({ id: uid('s'), pid: cur, kind: 'stop', target: q.id, ts: Date.now() })); } catch (e) { alert(e.message); } };
  $('#pieces').onclick = e => { const b = e.target.closest('[data-piece]'); if (!b) return; if (three && three.pick(b.dataset.piece)) setView('3d'); const t = $('#msg'); t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + b.dataset.piece + ' '; t.focus(); };
  $('#finals').onclick = e => { const a = e.target.closest('[data-all]'); if (a) return downloadAll(Number(a.dataset.all), a); const b = e.target.closest('[data-dl]'); if (b) download(b.dataset.dl, b.dataset.name); };
  $('#dlall').onclick = e => { const a = e.target.closest('[data-all]'); if (a) downloadAll(null, a); };
}

// ---------- live view: SolidCraft render from the office PC's engine, refreshed on every design change ----------
let liveKey = null, liveUrl = null, autoJob = null;
function liveJob() {
  // the running request of this project, else its latest one that has a picture
  const qs = reqsOf(cur).filter(q => pc.jobs[q.id] && !isRz(q));
  return (qs.find(q => pc.jobs[q.id].status !== 'done') || qs.slice().reverse().find(q => pc.jobs[q.id].live)) || null;
}
async function drawLive() {
  const q = cur && liveJob(), j = q && pc.jobs[q.id], running = j && j.status !== 'done';
  // a new request started on the open project: show it working
  if (running && autoJob !== q.id) { autoJob = q.id; setView('live'); }
  if (running && rp.key) { stopReplay(); rp.key = null; rp.d = null; liveKey = null; }
  $('#feed').innerHTML = (j && j.feed || []).map(f => `<li><b>${new Date(f.t).toLocaleTimeString('lt-LT')}</b>${esc(f.a)}</li>`).join('');
  const feed = $('#feed'); feed.scrollTop = feed.scrollHeight;
  const shot = $('#vlive .shot');
  const badge = j && j.live ? `<span class="badge${running ? '' : ' idle'}"><i></i>${running ? 'GYVAI · ' + esc(PHASE[j.phase] || 'Dirba') : 'Paskutinis vaizdas · ' + when(j.live.ts)}</span>` : '';
  const P = pc.projects[cur];
  // the build replay of the latest job; an older one (the new replay is still being made) would show the old design
  const rpd = P && P.replay && (P.replay.frames || []).length && (!q || !j.live || P.replay.job === q.id) ? P.replay : null;
  $('#rp').hidden = running || !rpd;
  if (!running && rpd) { $('#feed').innerHTML = ''; return showReplay(rpd, q && q.id === rpd.job && autoJob === q.id); }
  const key = j && j.live ? q.id + '#' + j.live.n : null;
  if (!key) { if (liveKey !== null || !shot.querySelector('.ph')) { liveKey = null; shot.innerHTML = `<div class="ph">${running ? 'Laukiama pirmo modelio vaizdo…' : 'Čia matysite, kaip biuro kompiuteris modeliuoja — vaizdas atsinaujina po kiekvieno pakeitimo'}</div>`; } return; }
  const b = shot.querySelector('.badge'); if (b) b.outerHTML = badge;
  if (key === liveKey) return; liveKey = key;
  try {
    const blob = await fetchObj(j.live.path, j.live.ts);
    if (liveKey !== key) return;
    const url = URL.createObjectURL(blob);
    shot.innerHTML = `<img alt="Modelio vaizdas iš biuro kompiuterio" src="${url}">` + badge;
    if (liveUrl) URL.revokeObjectURL(liveUrl); liveUrl = url;
  } catch (e) { /* next poll */ liveKey = null; }
}

// ---------- build replay: the finished design rendered step by step along its history ----------
const PLAY = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>';
const rp = { key: null, urls: [], i: 0, timer: null, autoplayed: null };
async function showReplay(d, justFinished) {
  const key = d.frames.length ? d.frames[0].p : null;
  if (rp.key !== key) {
    rp.key = key; stopReplay(); rp.urls.forEach(u => u && URL.revokeObjectURL(u)); rp.urls = new Array(d.frames.length).fill(null);
    rp.d = d; liveKey = 'replay';
    $('#rpr').max = d.frames.length - 1;
    $('#vlive .shot').innerHTML = '<div class="ph">Kraunama kūrimo eiga…</div>';
    // load every frame first (small PNGs), so playing is smooth
    await Promise.all(d.frames.map((f, i) => fetchObj(f.p).then(b => { if (rp.key === key) rp.urls[i] = URL.createObjectURL(b); }).catch(() => {})));
    if (rp.key !== key) return;
    frame(d.frames.length - 1);
  }
  if (justFinished && rp.autoplayed !== d.job) { rp.autoplayed = d.job; playReplay(); }
}
function frame(i) {
  const d = rp.d; if (!d) return;
  rp.i = Math.max(0, Math.min(d.frames.length - 1, i));
  const f = d.frames[rp.i], url = rp.urls[rp.i], shot = $('#vlive .shot');
  if (url) { let img = shot.querySelector('img'); if (!img) { shot.innerHTML = '<img alt=""><span class="badge idle"><i></i>KŪRIMO EIGA</span>'; img = shot.querySelector('img'); } img.src = url; img.alt = 'Kūrimo žingsnis ' + (rp.i + 1) + ': ' + f.name; }
  $('#rpr').value = rp.i;
  $('#rplab').textContent = `${f.k}/${d.features} · ${f.name}`;
}
function playReplay() {
  if (!rp.d) return;
  if (rp.timer) return stopReplay();
  if (rp.i >= rp.d.frames.length - 1) frame(0);
  $('#rpplay').innerHTML = PAUSE; $('#rpplay').setAttribute('aria-label', 'Sustabdyti');
  const step = Math.max(120, Math.min(600, 9000 / rp.d.frames.length));     // the whole build in ~9 s
  rp.timer = setInterval(() => { if (rp.i >= rp.d.frames.length - 1) return stopReplay(); frame(rp.i + 1); }, step);
}
function stopReplay() { clearInterval(rp.timer); rp.timer = null; const b = $('#rpplay'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Rodyti kūrimo eigą'); } }

// ---------- right panel ----------
function setView(v) {
  if (v !== 'live' && v !== '3d') v = '3d';
  $('#view').dataset.v = v;
  $('#rtabs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === v));
  $('#vbar').hidden = v !== '3d'; rzBar();
  try { localStorage.setItem('ain.view', v); } catch {}
}
let scFile = null, scKey = null;
const fileName = () => ((hub.projects[cur] || {}).name || 'modelis').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_') + '.sc';
async function scModel(m) {
  $('#mchip').style.display = !m && pc.agents && pc.agents.resize ? 'none' : '';   // 3D versija CAD failo nedaro
  const key = m ? cur + '|' + m.path + '@' + m.mtime : null;
  if (key === scKey) return; scKey = key; scFile = null;
  const chip = $('#mchip');
  chip.disabled = true;
  $('#mname').textContent = m ? 'Ruošiamas modelis…' : 'Modelio dar nėra';
  if (!m) return;
  try {
    const blob = await fetchObj(m.path, m.mtime);
    if (scKey !== key) return;
    scFile = new File([blob], fileName(), { type: 'application/octet-stream' });
    chip.disabled = false;
    $('#mname').textContent = '⤓ ' + scFile.name;
  } catch (e) { if (scKey === key) { scKey = undefined; $('#mname').textContent = 'Modelio atsisiųsti nepavyko'; } }
}
// drag the panel's left edge to make it wider or narrower
function splitter() {
  const shell = $('#app'), sp = $('#split');
  const set = w => { w = Math.round(Math.max(300, Math.min(innerWidth - 260 - 360, w))); shell.style.setProperty('--rw', w + 'px'); return w; };
  try { const w = +localStorage.getItem('ain.rw'); if (w) set(w); } catch {}
  sp.onpointerdown = e => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('on'); document.body.classList.add('resizing');
    sp.onpointermove = ev => set(innerWidth - ev.clientX);
    sp.onpointerup = ev => { sp.onpointermove = sp.onpointerup = null; sp.classList.remove('on'); document.body.classList.remove('resizing'); try { localStorage.setItem('ain.rw', set(innerWidth - ev.clientX)); } catch {} };
  };
  sp.onkeydown = e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = set($('.right').offsetWidth + (e.key === 'ArrowLeft' ? 40 : -40)); try { localStorage.setItem('ain.rw', w); } catch {} };
}

// ---------- start ----------
async function poll() {
  try { await load(); render(); } catch (e) { if (e.status === 401) location.reload(); }
  setTimeout(poll, document.hidden ? 15000 : 3000);
}
me = await W.requireArea(AREA, { title: 'AI.NGINEER' });
await load(); render(); try { setView(localStorage.getItem('ain.view') || '3d'); } catch {} $('#msg').focus(); setTimeout(poll, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load().then(render).catch(() => {}); });
