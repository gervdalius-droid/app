// AI.NGINEER HUB puslapio kodas (iškeltas iš index.html dėl Content-Security-Policy: jokių įterptų skriptų).
// Bendras su worxmax ai.ngineer (db-hub/hub/aingineer): tas pats išdėstymas ir „Gyvai“ vaizdas; HUB skiriasi kalba (tik LT),
// Dėdės spalvomis, Claude/Codex pasirinkimu ir dydžių tempimu 3D vaizde (resize3d.js).
const W = window.WorkshopAuth;
const AREA = 'ainginieer', HUB = 'dedes-ainginieer', PC = 'dedes-ainginieer-pc', BUCKET = 'ainginieer';
// t(en, lt) — abi kalbos paliktos, kad worxmax pakeitimus būtų lengva perkelti; HUB visada lietuviškai
const LANG = 'lt';
const t = (en, lt) => LANG === 'lt' ? lt : en;
const LOC = LANG === 'lt' ? 'lt-LT' : 'en-GB';
document.documentElement.lang = LANG;
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nFiles = n => LANG === 'lt' ? `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'failas' : n % 10 >= 2 && (n % 100 < 10 || n % 100 >= 20) ? 'failai' : 'failų'}` : `${n} ${n === 1 ? 'file' : 'files'}`;
// biuro kompiuteris neatsako
const pcHelp = () => `<div class="pchelp"><b>${t('ai.ngineer is offline right now', 'Biuro kompiuteris dabar neprisijungęs')}</b><p>${t('You can still send messages. They wait in the queue and run as soon as it is back.', 'Žinutes siųsti galite: jos palauks eilėje ir bus atliktos, kai tik kompiuteris vėl prisijungs.')}</p></div>`;
function LIVE_PH() { return t('Here you see your furniture being built', 'Čia matysite, kaip kuriamas jūsų baldas'); }
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const when = ts => ts ? new Date(ts).toLocaleString(LOC, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const PHASE = LANG === 'lt'
  ? { start: 'Pradedama', think: 'Galvoja', read: 'Skaito failus', model: 'Modeliuoja', check: 'Tikrina modelį', save: 'Išsaugo', drawings: 'Brėžiniai ir CNC programos', prepare: 'Ruošia Builder', work: 'Dirba', update: 'Atnaujina projektą', sync: 'Siunčia rezultatus', replay: 'Ruošia kūrimo eigą' }
  : { start: 'Starting', think: 'Thinking', read: 'Reading files', model: 'Modelling', check: 'Checking the model', save: 'Saving', drawings: 'Drawings and CNC programs', prepare: 'Preparing Cabinet Studio', work: 'Working', update: 'Updating the project', sync: 'Sending results', replay: 'Preparing the build replay' };
const ERR = LANG === 'lt'
  ? { stopped: 'Sustabdyta — galite parašyti, ką daryti toliau.', auth: 'Biuro kompiuteryje Claude neprisijungęs.', limit: 'Pasiektas Claude naudojimo limitas — bandykite vėliau.', too_long: 'Per daug žingsnių — parašykite „tęsk“.', no_claude: 'Biuro kompiuteryje nerastas Claude Code.', no_engine: 'Nenustatyta CAD programa (config.json).', busy: 'Projektas užimtas.', not_saved: 'Galutinė versija neišsaugota.', generic: 'Nepavyko.' }
  : { stopped: 'Stopped — write what to do next.', auth: 'ai.ngineer cannot work right now — try again later.', limit: 'ai.ngineer is overloaded right now — try again later.', too_long: 'Too many steps — write “continue”.', no_claude: 'ai.ngineer cannot work right now — try again later.', no_engine: 'ai.ngineer cannot model right now — try again later.', busy: 'The project is busy.', not_saved: 'The final version was not saved.', generic: 'Something went wrong.' };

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

let me = null, hub = { projects: {}, requests: [] }, pc = { jobs: {}, projects: {} };
let cur = null, pending = [], sending = false, lastDraw = '';
// the page opens on a fresh chat: type and send, the project is made from the first message

// ---------- cloud ----------
let loads = 0, loaded = 0, writes = 0;
async function load() {
  const n = ++loads, w = writes, rows = await W.rest(`workspaces?id=in.(${HUB},${PC})&select=id,data`);
  if (n < loaded) return; loaded = n;   // a slow answer never replaces a newer one, nor what this page has saved since
  for (const r of rows || []) { if (r.id === HUB) { if (w === writes) hub = Object.assign({ projects: {}, requests: [] }, r.data); } else pc = Object.assign({ jobs: {}, projects: {} }, r.data); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));
// read → change → write only if nobody wrote in between, else again: two browsers never drop each other's requests
async function mutateHub(fn) {
  for (let i = 0; i < 12; i++) {
    const row = ((await W.rest(`workspaces?id=eq.${HUB}&select=data,updated_at`)) || [])[0];
    const d = Object.assign({ projects: {}, requests: [] }, row && row.data);
    fn(d);
    d.requests = d.requests.slice(-60);
    const done = row
      ? await W.rest(`workspaces?id=eq.${HUB}&updated_at=eq.${encodeURIComponent(row.updated_at)}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data: d }) })
      : await W.rest('workspaces?on_conflict=id&select=id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ id: HUB, data: d }) });
    if (done && done.length) { hub = d; writes++; return; }
    await pause(60 + Math.random() * 240);
  }
  throw new Error(t('someone else is saving right now, try again', 'šiuo metu saugo kitas žmogus, bandykite dar kartą'));
}
const objUrl = p => `${W.cfg.url}/storage/v1/object/${BUCKET}/${p.split('/').map(encodeURIComponent).join('/')}`;
async function upload(p, file) {
  const r = await fetch(objUrl(p), { method: 'POST', headers: { apikey: W.cfg.key, Authorization: 'Bearer ' + await W.token(), 'x-upsert': 'true', 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  if (!r.ok) throw new Error(t('upload failed', 'įkėlimas nepavyko') + ' (' + r.status + ')');
}
// v: failo versija (mtime). Tas pats kelias perrašomas po kiekvieno pakeitimo, o saugyklos talpykla dar kurį laiką grąžina senąjį failą —
// todėl kiekvienai versijai savas adresas (cacheNonce — kitų parametrų Supabase talpykla nepaiso; kitaip 3D rodytų ankstesnį pakeitimą).
async function fetchObj(p, v = Date.now()) {
  const r = await fetch(objUrl(p) + '?cacheNonce=' + encodeURIComponent(v), { cache: 'no-store', headers: { apikey: W.cfg.key, Authorization: 'Bearer ' + await W.token() } });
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
// dydžiai tempimui: naujas kompiuterio variklis juos deda į p.rz (korpusas; add — kiek bendras dydis didesnis), senasis — tiesiai į detalę
const rzOf = p => p && p.rz ? { id: p.id, name: p.name, ...p.rz } : p;
const rzPieces = pid => (((pc.projects[pid] || {}).design || {}).pieces || []).map(rzOf).filter(p => p.n && p.frame);
const canRz = () => !!(cur && pc.agents && pc.agents.resize && rzPieces(cur).length);
const runningReq = pid => reqsOf(pid).find(q => { const j = pc.jobs[q.id]; return !j || j.status !== 'done'; });

const ai = (inner, cls = '') => `<div class="msg ai${cls ? ' ' + cls : ''}"><span class="av" aria-hidden="true">AI</span><div class="bd">${inner}</div></div>`;
function md(t) {
  const lines = esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').split('\n');
  let h = '', list = null, para = [];
  const flush = () => { if (para.length) h += '<p>' + para.join('<br>') + '</p>'; para = []; };
  const close = () => { if (list) { h += `</${list}>`; list = null; } };
  for (const l of lines) {
    const ul = /^\s*[-*•]\s+(.*)$/.exec(l), ol = /^\s*(\d{1,3})[.)]\s+(.*)$/.exec(l);
    if (ul || ol) { flush(); const k = ul ? 'ul' : 'ol'; if (list !== k) { close(); h += ol ? `<ol style="counter-reset:q ${ol[1] - 1}">` : '<ul>'; list = k; } h += '<li>' + (ul ? ul[1] : ol[2]) + '</li>'; continue; }
    if (!l.trim()) { flush(); continue; }   // a blank line between numbered items keeps one list (1, 2, 3 — not 1, 1, 1)
    close();
    const hd = /^#+\s*(.+)$/.exec(l) || /^(?:<b>)?([^<>.!?]{2,40}:)(?:<\/b>)?\s*$/.exec(l);   // "## Title" or a short "Klausimai:" line
    if (hd) { flush(); h += `<h4>${hd[1].replace(/:$/, '')}</h4>`; continue; }
    para.push(l);
  }
  flush(); close();
  return h;
}

// ---------- render ----------
let glowed = false, plist = null, logOf = null;
function render() {
  const app = $('#app'); app.hidden = false;
  if (!glowed) { glowed = true; const a = document.createElement('div'); a.className = 'aura'; a.setAttribute('aria-hidden', 'true'); a.innerHTML = '<b><i></i></b><i></i>'; a.onanimationend = () => a.remove(); document.body.append(a); }   // the opening light, once
  if (!app.firstChild) {
    app.innerHTML = `
<header class="top"><span class="brand"><span class="mark" aria-hidden="true">AI</span><b>AI.NGINEER</b></span>
<span class="grow"></span><span class="pc" id="pc" role="status"><i></i><span></span></span>
<span class="who">${esc(me.display_name)}</span><button type="button" class="btn ghost sm" id="out">${t('Sign out', 'Atsijungti')}</button></header>
<nav class="side" aria-label="${t('Projects', 'Projektai')}"><div class="stop"><button type="button" class="btn newchat" id="newchat" title="${t('New project', 'Naujas projektas')}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg><span>${t('New project', 'Naujas projektas')}</span></button><button type="button" class="ibtn" id="sidet" aria-expanded="true" title="${t('Collapse the project list', 'Suskleisti projektų sąrašą')}"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M6 3v10" stroke="currentColor" stroke-width="1.5"/></svg><span class="sr">${t('Project list', 'Projektų sąrašas')}</span></button></div>
<h2>${t('Projects', 'Projektai')}</h2><ul class="plist" id="plist"></ul></nav>
<div class="dropsheet" id="dropsheet" hidden><div><b>${t('Drop here', 'Paleiskite čia')}</b><span>${t('Photos, sketches, PDF, DXF or STEP are added to the message', 'Nuotraukos, eskizai, PDF, DXF ar STEP bus pridėti prie žinutės')}</span></div></div>
<aside class="right" aria-label="${t('Results', 'Rezultatai')}"><div class="rtop"><div class="seg" role="group" aria-label="${t('View', 'Rodinys')}" id="rtabs"><button type="button" data-v="live" aria-pressed="false">${t('Live', 'Gyvai')}</button><button type="button" data-v="3d" aria-pressed="true">${t('3D view', '3D vaizdas')}</button></div><button type="button" class="btn ghost" id="big" aria-pressed="false">${t('Enlarge', 'Padidinti')}</button></div>
<div class="vbar" id="vbar"><div class="seg sm" role="group" aria-label="${t('Camera direction', 'Kameros kryptis')}" id="cams"><button type="button" data-cam="iso" title="${t('3D view', 'Erdvinis vaizdas')}">3D</button><button type="button" data-cam="front" title="${t('From the front', 'Iš priekio')}">${t('Front', 'Priekis')}</button><button type="button" data-cam="side" title="${t('From the side', 'Iš šono')}">${t('Side', 'Šonas')}</button><button type="button" data-cam="top" title="${t('From above', 'Iš viršaus')}">${t('Top', 'Viršus')}</button></div><label class="tg"><input type="checkbox" id="vedges" checked> ${t('Edges', 'Briaunos')}</label><label class="tg"><input type="checkbox" id="vxray"> ${t('X-ray', 'Peršviesti')}</label><div class="seg sm vtg" role="group" aria-label="Kas matoma" id="vtg"><button type="button" data-tg="fasadai" aria-pressed="true" title="Rodyti arba paslėpti fasadus" hidden>Fasadai</button><button type="button" data-tg="prietaisai" aria-pressed="true" title="Rodyti arba paslėpti buitinę techniką: orkaitę, kaitlentę, plautuvę…" hidden>Technika</button><button type="button" data-tg="fit" aria-pressed="false" title="Plokštės permatomos, matosi bėgeliai, lankstai, ekscentrikai" hidden>Matyti furnitūrą</button><button type="button" data-tg="jt" aria-pressed="false" title="Plokštės permatomos, matosi tik jungtys: kuo ir kur sujungta" hidden>Jungtys</button></div><span class="jtkey" id="jtkey" hidden></span><details class="vlayers" id="vlayers" hidden><summary>${t('Show', 'Rodyti')}</summary><ul></ul></details><label class="tg ex">${t('Explode', 'Išskleisti')} <input type="range" id="vexp" min="0" max="100" value="0" aria-label="${t('Explode the parts', 'Išskleisti detales')}"></label><button type="button" class="mchip" id="mchip" disabled title="${t('Download the CAD model (.sc), opens in SolidCraft', 'Atsisiųsti CAD modelį (.sc), atidaromą SolidCraft programoje')}"><span id="mname">${t('No model yet', 'Modelio dar nėra')}</span></button><span id="scinfo"></span></div>
<div class="view" id="view" data-v="3d"><div class="pane" id="v3d"><div class="ph">${t('No model yet', 'Dar nėra modelio')}</div><div class="vinfo" id="vinfo" hidden></div><div class="vsize" id="vsize"></div><div class="vhint">${t('Rotate — mouse · Pan — right button · Zoom — wheel · Click a cabinet, again for a part · Esc — back', 'Sukti — pelė · Stumti — dešinys klavišas · Artinti — ratukas · Spustelėkite spintelę, dar kartą — detalę · Esc — atgal')}</div></div><div class="pane" id="vlive"><div class="shot"><div class="ph">${LIVE_PH()}</div></div><div class="rp" id="rp" hidden><button type="button" id="rpplay" aria-label="${t('Play the build', 'Rodyti kūrimo eigą')}"></button><input type="range" id="rpr" min="0" max="1000" value="0" aria-label="${t('Build step', 'Kūrimo žingsnis')}"><button type="button" class="op" id="rpopen" aria-pressed="false" hidden>${t('Open doors and drawers', 'Atidaryti duris ir stalčius')}</button></div></div></div>
<div class="rzbar" id="rzbar" hidden><span class="rzmsg" id="rzmsg" role="status"></span><label class="tg"><input type="checkbox" id="rztog" checked> Kartu su gretimomis</label><button type="button" class="btn ghost sm" id="rzundo" disabled>Atgal</button></div>
<section class="cab" id="cab" hidden aria-label="${t('Selected cabinet', 'Pasirinkta spintelė')}"></section>
<div class="dock"><details class="pop" id="dparts"><summary>${t('Furniture', 'Baldai')} <span class="n" id="nparts">0</span></summary><div class="popin"><ul class="pieces" id="pieces"></ul></div></details>
<details class="pop" id="dfins"><summary>${t('Final versions', 'Galutinės versijos')} <span class="n" id="nfins">0</span></summary><div class="popin"><div class="finals" id="finals"></div></div></details>
<div class="dlall" id="dlall" hidden></div></div></aside>
<main class="main"><div class="split" id="split" role="separator" aria-orientation="vertical" aria-label="${t('Resize the chat', 'Keisti pokalbio plotį')}" tabindex="0"></div><div class="log" id="log" aria-live="polite"></div>
<form class="composer" id="comp"><div class="cin"><div class="cbox"><label class="sr" for="msg">${t('Message', 'Žinutė')}</label>
<div class="chips" id="chips"></div>
<textarea id="msg" rows="1" placeholder="${t('Describe the furniture: sizes, fronts, fittings…', 'Aprašykite baldą: matmenys, fasadai, furnitūra…')}"></textarea>
<div class="cbar"><label class="ibtn attach" tabindex="0" title="${t('Add a photo, sketch, PDF, DXF or STEP (or drag / Cmd+V)', 'Pridėti nuotrauką, eskizą, PDF, DXF ar STEP (arba vilkite / Cmd+V)')}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l5.8-5.8a2.3 2.3 0 0 1 3.3 3.3L6.3 11.3a1.2 1.2 0 0 1-1.7-1.7L10 4.2" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${t('Add a file', 'Pridėti failą')}</span><input type="file" id="file" multiple hidden accept="image/*,.pdf,.dxf,.step,.stp"></label>
<div class="seg sm eng" role="group" aria-label="Kas projektuoja" id="eng"><button type="button" data-eng="claude-code" aria-pressed="true" title="Claude · Opus 5.5">Claude</button><button type="button" data-eng="codex" aria-pressed="false" title="Codex · GPT-6.3 Astra">Codex</button></div>
<span class="grow"></span><span class="khint">${t('Enter — send · Shift+Enter — new line', 'Enter — siųsti · Shift+Enter — nauja eilutė')}</span>
<button type="button" class="btn ghost sm" id="stop" hidden>${t('Stop', 'Stabdyti')}</button>
<button type="submit" class="sendb" id="send" title="${t('Send (Enter)', 'Siųsti (Enter)')}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sr">${t('Send', 'Siųsti')}</span></button></div></div>
<div class="crow"><button type="button" class="link2" id="reset" title="${t('The AI forgets this project’s earlier conversation; the model stays', 'Claude pamirš ankstesnį šio projekto pokalbį; modelis lieka')}">${t('New conversation', 'Naujas pokalbis')}</button>
<span class="grow"></span>
<button type="button" class="btn warn sm" id="fin" title="${t('Make the final files: CAD, STEP, 3D, a summary; for kitchens also drawings and CNC programs', 'Paruošti galutinius failus: CAD, STEP, 3D, santrauką, virtuvėms — brėžinius ir CNC')}">${t('Confirm the project', 'Patvirtinti projektą')}</button></div></div></form></main>`;
    bind();
  }
  // PC status
  const run = Object.values(pc.jobs || {}).some(j => j.status === 'running');
  const pcEl = $('#pc');
  pcEl.dataset.s = !online() ? 'off' : run ? 'busy' : 'on';
  pcEl.lastChild.textContent = !online() ? t('Offline', 'Biuro kompiuteris neprisijungęs') : (run ? t('Working', 'Dirba') : t('Ready', 'Pasiruošęs'));
  // projects
  const list = projects();
  if (cur && !hub.projects[cur] && !sending) cur = null;   // while sending, a poll may still hold the list from before the new project
  const pl = list.map(p => `<li><button type="button" data-p="${esc(p.id)}" aria-current="${p.id === cur}"><b>${esc(p.name)}</b><small>${runningReq(p.id) ? t('working…', 'dirba…') : when(p.updated)}${((pc.projects[p.id] || {}).finals || []).length ? ' · v' + pc.projects[p.id].finals.length : ''}</small></button></li>`).join('') || `<li class="muted">${t('No projects yet', 'Dar nėra projektų')}</li>`;
  if (pl !== plist) { const f = document.activeElement?.dataset?.p; $('#plist').innerHTML = plist = pl; if (f) [...$('#plist').querySelectorAll('[data-p]')].find(b => b.dataset.p === f)?.focus(); }
  drawProject();
}

function drawProject() {
  const log = $('#log'), P = cur && pc.projects[cur], H = cur && hub.projects[cur];
  const busy = cur && runningReq(cur);
  $('#comp').querySelectorAll('textarea,button,input').forEach(el => { el.disabled = sending; });
  $('#fin').disabled = !cur || sending || !!busy; $('#reset').disabled = !cur || sending || !!busy;
  $('#stop').hidden = !busy || !pc.jobs[busy.id];
  drawEng();   // after the line above that enables every composer button
  $('#comp .crow').hidden = !cur;
  if (!cur) {
    const ex = LANG === 'lt'
      ? ['Spinta 2000×600×2400, 3 durys, viduje lentynos ir pakabos strypas', 'Virtuvė pagal pridėtą brėžinį — reikia brėžinių ir CNC programų', 'Komoda 1200×450×800 su 4 stalčiais, push-to-open']
      : ['Wardrobe 2000×600×2400, 3 doors, shelves and a hanging rail inside', 'Kitchen from the attached drawing — I need drawings and CNC programs', 'Chest of drawers 1200×450×800 with 4 drawers, push-to-open'];
    const h = `<div class="empty"><h2>${t('What are we designing?', 'Ką projektuojame?')}</h2><p>${t('Describe the furniture below and press Send — you can add a sketch, a photo or a PDF. The project is created for you.', 'Aprašykite baldą žemiau ir spauskite Siųsti — galite pridėti eskizą, nuotrauką ar PDF. Projektas susikurs pats.')}</p><div class="ex">${ex.map(x => `<button type="button" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>${online() ? '' : pcHelp()}</div>`;
    if (h !== lastDraw) { log.innerHTML = h; lastDraw = h; }
    drawRight(null); return;
  }
  // history from the PC + this page's requests it hasn't answered yet
  const chat = (P && P.chat) || [];
  let h = '';
  // the PC's history only counts files: find the request it came from, which has them
  const reqs = reqsOf(cur), used = new Set();
  const nOf = f => Array.isArray(f) ? f.length : +f || 0;
  const srcOf = m => { const q = reqs.find(q => !used.has(q.id) && q.kind === 'chat' && (q.files || []).length && (q.text || '') === (m.text || '') && q.ts <= m.ts + 5000); if (q) used.add(q.id); return q; };
  for (const m of chat) {
    if (m.role === 'user') { const q = m.files ? srcOf(m) : null; h += `<div class="msg me"><div class="meta">${m.finalize ? t('CONFIRMED · ', 'PATVIRTINTA · ') : ''}${when(m.ts)}${nOf(m.files) ? ' · ' + nFiles(nOf(m.files)) : ''}</div>${q ? pics(q.files) : ''}${m.text ? md(m.text) : (m.finalize ? `<p>${t('Make the final version', 'Paruošti galutinę versiją')}</p>` : '')}</div>`; }
    else h += ai(`<div class="meta"><b>AI.NGINEER</b> ${when(m.ts)}${m.provider || m.model ? `<span class="etag">${esc((ENG_NAME[m.provider] || 'Claude') + (m.model ? ' · ' + modelName(m.model) : ''))}</span>` : ''}${m.text ? `<button type="button" class="copy" data-copy>${t('Copy', 'Kopijuoti')}</button>` : ''}</div><div class="md">${m.text ? md(m.text) : ''}</div>${m.errorCode ? `<p class="etext">${esc(ERR[m.errorCode] || ERR.generic)}</p>` : ''}`, m.errorCode ? 'err' : '');
  }
  for (const q of reqsOf(cur)) {
    const j = pc.jobs[q.id], done = j && j.status === 'done';
    if (isRz(q)) continue;
    if (q.kind === 'reset') { if (!done) h += ai(`<div class="phase"><span class="spin"></span>${t('Starting a new conversation…', 'Pradedamas naujas pokalbis…')}</div>`, 'work'); continue; }
    if (done && !j.errorCode) continue;                                   // answered: it's in the history now
    if (done && chat.some(m => m.role === 'assistant' && m.errorCode && m.ts >= (j.started || q.ts) - 1000)) continue;   // the failure is in the history too
    const mine = chat.find(m => m.role === 'user' && (m.text || '') === (q.text || '') && !!m.finalize === (q.kind === 'finalize') && m.ts >= q.ts - 5000);
    if (done && chat.some(m => m !== mine && m.role === 'user' && m.ts > (j.ts || j.started || q.ts))) continue;   // an old failure: the talk went on
    if (!mine) h += `<div class="msg me"><div class="meta">${q.kind === 'finalize' ? t('CONFIRMED · ', 'PATVIRTINTA · ') : ''}${when(q.ts)}${(q.files || []).length ? ' · ' + nFiles(q.files.length) : ''}</div>${pics(q.files)}${q.text ? md(q.text) : (q.kind === 'finalize' ? `<p>${t('Make the final version', 'Paruošti galutinę versiją')}</p>` : '')}</div>`;
    if (!j) h += ai(`<div class="phase">${online() ? `<span class="spin"></span>${t('Waiting in the queue', 'Laukia eilėje biuro kompiuteryje')}` : `<span class="dot"></span>${t('ai.ngineer is offline — the request runs when it is back', 'Biuro kompiuteris neprisijungęs — užklausa bus atlikta, kai jis prisijungs')}`}</div>`, 'work');
    else if (j.status !== 'done') h += ai(`<div class="phase"><span class="spin"></span>${esc(PHASE[j.phase] || PHASE.work)}${j.steps ? ` <span class="mono muted">${esc(j.steps)} ${t('steps', 'žingsn.')}</span>` : ''}</div>${(j.notes || []).length ? '<ul class="notes">' + j.notes.slice(-4).map(n => `<li>${esc(n.length > 280 ? n.slice(0, 277) + '…' : n)}</li>`).join('') + '</ul>' : ''}`, 'work');
    else h += ai(`<p class="etext">${esc(ERR[j.errorCode] || ERR.generic)}</p>${j.error ? `<p class="mono muted" style="font-size:12px">${esc(j.error.slice(0, 300))}</p>` : ''}`, 'err');
  }
  if (!h) h = `<div class="empty"><h2>${esc(H ? H.name : '')}</h2><p>${t('Describe what to design. For example: “Wardrobe 2000×600×2400, 3 doors, shelves and a rail inside”.', 'Aprašykite, ką projektuoti. Pvz.: „Spinta 2000×600×2400, 3 durys, viduje lentynos ir pakaba“.')}</p></div>`;
  if (h !== lastDraw) { const atEnd = logOf !== cur || log.scrollHeight - log.scrollTop - log.clientHeight < 80; logOf = cur; log.innerHTML = h; lastDraw = h; loadPics(log); if (atEnd || sending) log.scrollTop = log.scrollHeight; }
  drawRight(P);
}

// pictures sent with a message, shown in it (fetched once from storage, then kept)
const picUrls = new Map(), picDone = new Map();   // path → loading promise / path → ready blob URL
const isPic = n => /\.(png|jpe?g|gif|webp|bmp)$/i.test(n);
function pics(files) {
  const ps = (files || []).filter(f => isPic(f.name || f.path));
  return ps.length ? `<div class="pics">${ps.map(f => `<a href="#" data-pic="${esc(f.path)}" title="${esc(f.name)}"><img alt="${esc(f.name)}"${picDone.get(f.path) ? ` src="${picDone.get(f.path)}"` : ''}></a>`).join('')}</div>` : '';
}
function loadPics(root) {
  root.querySelectorAll('[data-pic] img:not([src])').forEach(async img => {
    const p = img.parentElement.dataset.pic;
    if (!picUrls.has(p)) picUrls.set(p, fetchObj(p, 1).then(b => { const u = URL.createObjectURL(b); picDone.set(p, u); return u; }).catch(e => { picUrls.delete(p); throw e; }));
    try { img.src = await picUrls.get(p); } catch {}
  });
}

function drawRight(P) {
  const m = P && P.model, busy = cur && runningReq(cur);
  scModel(m);
  $('#scinfo').innerHTML = m ? `${busy ? `<span class="live"><i></i>${t('changing', 'keičiamas')}</span> ` : ''}${when(m.mtime)} · ${size(m.size || 0)}` : '';
  const d = P && P.design, pieces = (d && d.pieces) || [];
  $('#pieces').innerHTML = pieces.map(p => `<li><button type="button" data-piece="${esc(p.id)}"><span class="id">${esc(p.id)}</span><span>${esc(p.name || p.type || '')}</span><span class="dim">${esc([p.width, p.height, p.depth].filter(v => v != null).join('×'))}</span></button></li>`).join('') || '<li class="muted">—</li>';
  const fins = (P && P.finals) || [];
  $('#nparts').textContent = pieces.length; $('#nfins').textContent = fins.length;
  drawDlAll(P);
  // rebuilt only when the versions change: a poll must not replace a "Visi failai" button while its ZIP is being made
  const fk = cur + '|' + JSON.stringify(fins);
  if ($('#finals').dataset.k !== fk) ($('#finals').dataset.k = fk, $('#finals').innerHTML = fins.slice().reverse().map(f => `<div class="fin"><div class="fh"><b>v${esc(f.version)}</b> <small>${when(f.ts)}</small><button type="button" class="fall" data-all="${esc(f.version)}"><span class="t">${t('All files (ZIP)', 'Visi failai (ZIP)')}</span></button></div><ul>${f.files.map(x => `<li><button type="button" data-dl="${esc(x.path)}" data-name="${esc(x.name)}">${esc(label(x.name))}</button><small>${size(x.size || 0)}</small></li>`).join('')}</ul></div>`).join('') || `<p class="muted">${t('Press “Confirm the project” when the design is right.', 'Paspauskite „Patvirtinti projektą“, kai dizainas tinka.')}</p>`);
  preview(P && P.preview);
  rzBar();
  drawLive();
}
function label(n) {
  if (/_brezinai\.pdf$/i.test(n)) return t('Drawings (PDF)', 'Brėžiniai (PDF)');
  if (/_gamyba\.zip$/i.test(n)) return t('Production pack: CNC, report list (ZIP)', 'Gamybos paketas: CNC, reportlist (ZIP)');
  if (/\.step$/i.test(n)) return t('STEP, whole assembly (for other CAD programs)', 'STEP, visas surinkimas (kitoms CAD programoms)');
  if (/\.glb$/i.test(n)) return t('3D model (GLB)', '3D modelis (GLB)');
  if (/\.sc$/i.test(n)) return t('SolidCraft file, whole assembly (.sc)', 'SolidCraft failas, visas surinkimas (.sc)');
  if (/\.md$/i.test(n)) return t('Summary', 'Santrauka');
  return n;
}

// ---------- "Atsisiųsti viską": one ZIP of a version's files, sorted into folders ----------
// From a confirmed version (its files, the production ZIP unpacked) or, before any, from the current draft
// (the Builder package, the CAD model and the 3D file).
const DIR = LANG === 'lt'
  ? { cnc: 'CNC programos (XXL)/', dwg: 'Brėžiniai/', lists: 'Detalių sąrašai/', studio: 'Builder/', cad: '3D ir CAD/', other: 'Kita/' }
  : { cnc: 'CNC programs (XXL)/', dwg: 'Drawings/', lists: 'Part lists/', studio: 'Cabinet Studio/', cad: '3D and CAD/', other: 'Other/' };
const FOLDERS = [
  [/\.xxl$/i, DIR.cnc],
  [/_brezinai\.pdf$/i, DIR.dwg],
  [/\.pdf$/i, DIR.dwg],
  [/(reportlist.*\.xlsx|_detales\.csv|\.xlsx|\.csv)$/i, DIR.lists],
  [/(_projektas\.json|_pastabos\.txt)$/i, DIR.studio],
  [/\.(sc|step|stp|glb|dxf)$/i, DIR.cad],
  [/\.(md|txt)$/i, ''],
];
const folderOf = n => { const f = FOLDERS.find(([re]) => re.test(n)); return f ? f[1] : DIR.other; };
const DRAFT = t('draft', 'juodraštis');
let fflate = null;
const getFflate = () => fflate || (fflate = import('./vendor/fflate.js'));
function packSource(P, version) {
  const fins = (P && P.finals) || [];
  const f = version != null ? fins.find(x => x.version === version) : fins[fins.length - 1];
  if (f) return { label: 'v' + f.version, files: f.files.map(x => ({ path: x.path, name: x.name })) };
  const files = [];
  if (P && P.pack) files.push({ path: P.pack.path, name: t('package.zip', 'paketas.zip'), zip: true, v: P.pack.mtime });
  if (P && P.model) files.push({ path: P.model.path, name: t('model.sc', 'modelis.sc'), v: P.model.mtime });
  if (P && P.preview) files.push({ path: P.preview.path, name: t('model.glb', 'modelis.glb'), v: P.preview.mtime });
  return files.length ? { label: DRAFT, files } : null;
}
const building = new Set();   // ZIPs being made now (project|version): one at a time each, whichever button was pressed
async function downloadAll(version, btn) {
  const P = pc.projects[cur], src = packSource(P, version), bk = cur + '|' + (version || 'draft'); if (!src || btn.disabled || building.has(bk)) return;
  building.add(bk);
  const pname = (hub.projects[cur] || {}).name || P.name || t('project', 'projektas');
  const base = pname.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  const lab = btn.querySelector('.t') || btn, was = lab.textContent;
  btn.disabled = true;
  try {
    const { unzipSync, zipSync, strToU8 } = await getFflate();
    const out = {}, uniq = p => { if (!out[p]) return p; const i = p.lastIndexOf('.'), b = i > p.lastIndexOf('/') ? p.slice(0, i) : p, e = p.slice(b.length); let n = 2; while (out[b + '-' + n + e]) n++; return b + '-' + n + e; },
      put = (name, data) => { const p = uniq(folderOf(name) + name.split('/').pop()); out[p] = [data, { level: /\.(zip|pdf|xlsx|glb|png|jpe?g)$/i.test(p) ? 0 : 6 }]; };
    let i = 0;
    for (const f of src.files) {
      lab.textContent = `${t('Preparing…', 'Ruošiama…')} ${++i}/${src.files.length}`;
      const data = new Uint8Array(await (await fetchObj(f.path, f.v)).arrayBuffer());
      // the production ZIP goes in unpacked: CNC programs, drawings, lists, Builder project, each in its folder
      if (f.zip || /_gamyba\.zip$/i.test(f.name)) { for (const [n, d] of Object.entries(unzipSync(data))) if (!n.endsWith('/') && d.length) put(n, d); }
      else put(f.name, data);
    }
    if (P.design) out[t('project_ai.ngineer.json', 'projektas_AI.NGINEER.json')] = [strToU8(JSON.stringify(P.design, null, 2)), { level: 6 }];
    const count = k => Object.keys(out).filter(p => p.startsWith(k)).length;
    const readme = [`${pname} — ${src.label}`, `${t('Made', 'Paruošta')} ${new Date().toLocaleString(LOC)} (AI.NGINEER)`, '',
      ...[[DIR.cnc, t('CNC programs (SCM)', 'CNC programos (SCM)')], [DIR.dwg, t('Drawings', 'Brėžiniai')], [DIR.lists, t('Part lists, report list', 'Detalių sąrašai, reportlist')], [DIR.studio, t('Cabinet Studio project (Projects → Import)', 'Builder projektas (Projektai → Importuoti)')], [DIR.cad, t('3D and CAD files', '3D ir CAD failai')]]
        .filter(([k]) => count(k)).map(([k, d]) => `${k.padEnd(22)} ${String(count(k)).padStart(4)}  ${d}`)].join('\n');
    out[t('CONTENTS.txt', 'TURINYS.txt')] = [strToU8(readme + '\n'), { level: 6 }];
    lab.textContent = t('Compressing…', 'Glaudinama…');
    await new Promise(r => setTimeout(r, 30));
    const zip = zipSync(out);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    a.download = `${base}_${src.label === DRAFT ? t('draft', 'juodrastis') : src.label}_${t('all_files', 'visi_failai')}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
    lab.textContent = `${t('Downloaded', 'Atsisiųsta')} · ${nFiles(Object.keys(out).length)}`;
    setTimeout(() => { lab.textContent = was; }, 4000);
  } catch (e) { alert(t('Could not prepare it: ', 'Nepavyko paruošti: ') + e.message); lab.textContent = was; }
  btn.disabled = false; building.delete(bk);
}
function drawDlAll(P) {
  const el = $('#dlall'), src = packSource(P);
  if (!src) { el.hidden = true; return; }
  const fin = src.label !== DRAFT;
  // CNC programs and drawings are made only when the project is confirmed; a draft has the Builder project and the 3D model
  const has = fin ? src.files.map(f => f.name).join(' ') : '';
  const what = fin ? [/_gamyba\.zip/.test(has) ? t('CNC, drawings, Cabinet Studio JSON, part lists', 'CNC, brėžiniai, Builder JSON, detalių sąrašai') : (/_brezinai/.test(has) ? t('drawings', 'brėžiniai') : ''), '3D, CAD'].filter(Boolean).join(', ')
    : [P.pack ? t('Cabinet Studio JSON, part list', 'Builder JSON, detalių sąrašas') : '', '3D, CAD'].filter(Boolean).join(', ') + t(' · CNC and drawings once confirmed', ' · CNC ir brėžiniai — patvirtinus');
  // the whole assembly as one CAD file, each with its own button: STEP for other programs, .sc for SolidCraft
  const one = fin ? [[/\.step$/i, 'STEP', t('whole assembly', 'visas surinkimas'), t('The whole assembly as a STEP file, for other CAD programs', 'Visas surinkimas STEP failu, kitoms CAD programoms')], [/\.sc$/i, 'SolidCraft', t('whole assembly', 'visas surinkimas'), t('The whole assembly as a SolidCraft file (.sc)', 'Visas surinkimas SolidCraft failu (.sc)')]]
    .map(([re, name, sub, tip]) => { const f = src.files.find(x => re.test(x.name)); return f ? `<button type="button" class="dlone" data-dl="${esc(f.path)}" data-name="${esc(f.name)}" title="${esc(tip)}"><b>${name}</b><small>${esc(sub)}</small></button>` : ''; }).join('') : '';
  const k = src.label + '|' + what + '|' + one;
  if (el.dataset.k === k && !el.hidden) return;
  el.dataset.k = k; el.hidden = false;
  el.innerHTML = one + `<button type="button" class="dlbtn" data-all=""><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7.2 8 10.7l3.5-3.5M3 13.5h10" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span><span class="t">${t('Download everything', 'Atsisiųsti viską')}</span><small>${fin ? t('Final ', 'Galutinė ') + esc(src.label) : t('Draft — not confirmed yet', 'Juodraštis — dar nepatvirtinta')} · ${esc(what)}</small></span></button>`;
}

// ---------- 3D viewer: the PC's preview.glb. Cabinets are the model's groups (SP3 B2 Plautuvė 600 → SP3 KAIRE, SP3 DURYS1…) ----------
let three = null, shownPrev = null, shownProj = null; const prevFail = { key: null, n: 0, at: 0 };
async function preview(p) {
  const key = p ? p.path + '@' + p.mtime : null;
  if (key === shownPrev) return; shownPrev = key;
  const view = $('#v3d'), ph = msg => { view.querySelectorAll('.ph').forEach(x => x.remove()); if (msg) view.insertAdjacentHTML('afterbegin', `<div class="ph">${msg}</div>`); };
  if (!p) { if (three) three.clear(); shownProj = null; ph(t('No model yet', 'Dar nėra modelio')); return; }
  if (prevFail.key === key && Date.now() < prevFail.at) { shownPrev = undefined; return; }
  const proj = cur;
  try {
    const T = await initThree();   // first: without 3D there is no reason to download the model
    if (shownPrev !== key) return;
    const buf = await (await fetchObj(p.path, p.mtime)).arrayBuffer();
    if (shownPrev !== key) return;
    if (await T.show(buf, shownProj === proj, () => shownPrev !== key) === false) return;   // the same project updated: keep the camera and selection
    shownProj = proj; prevFail.key = null; ph('');
  } catch (e) {
    if (shownPrev !== key) return;
    if (e.noGL) return ph(t('This browser cannot show 3D. Turn on graphics acceleration or use another browser.', 'Ši naršyklė nerodo 3D. Įjunkite grafikos spartinimą arba naudokite kitą naršyklę.'));
    if (shownProj !== proj && three) { three.clear(); shownProj = null; }
    prevFail.n = prevFail.key === key ? prevFail.n + 1 : 0; prevFail.key = key; prevFail.at = Date.now() + Math.min(60000, 2500 * 2 ** prevFail.n);   // again soon, then less and less often
    shownPrev = undefined; ph(t('Could not open the 3D view', 'Nepavyko atidaryti 3D vaizdo'));
  }
}
// what a part is, from its name
const CATS = { korpusas: 'Korpusas', fasadai: 'Fasadai', stalciai: 'Stalčiai', lentynos: 'Lentynos', kojos: 'Kojos', furnitura: 'Furnitūra', stalvirsis: 'Stalviršis', prietaisai: 'Buitinė technika', patalpa: 'Patalpa' };
// jungtys modelyje: jas prideda biuro kompiuteris (furniture-ai/lib/connectors.js)
const JT3 = /^(Konfirmatai|Ekscentrikai|Kaiščiai|Lentynų laikikliai)$/;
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
  if (/^(koja|cokol)|(^|[-_ ])(leg|koj)/.test(t)) return 'kojos';
  return 'korpusas';
}
let threeP = null;
const initThree = () => threeP || (threeP = makeThree().catch(e => { if (!e.noGL) threeP = null; throw e; }));   // once, even when two previews arrive together
async function makeThree() {
  const THREE = await import('three');
  const [{ GLTFLoader }, { OrbitControls }, { RoomEnvironment }, { makeResize }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/controls/OrbitControls.js'), import('three/examples/jsm/environments/RoomEnvironment.js'), import('./resize3d.js')]);
  const view = $('#v3d');
  let r; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { e.noGL = true; throw e; }
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.toneMapping = THREE.LinearToneMapping; r.toneMappingExposure = 0.47;   // a front shows the real colour of its board: brighter, and light grey turns white
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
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
  const cabEdge = new THREE.LineBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.8 });
  const hiEdge = new THREE.LineBasicMaterial({ color: 0xff5a1f });
  const hiColor = new THREE.Color(0xff5a1f), black = new THREE.Color(0), hwColor = new THREE.Color(0x1769c2);
  let root = null, parts = [], cabs = new Map(), center = new THREE.Vector3(), R = 1, hover = null;
  // selection: a cabinet, and maybe one part in it
  const st = { edges: true, xray: false, fit: false, exp: 0, cab: null, part: null, solo: false, off: new Set(), cabOff: new Set(), hidden: new Set() };

  let dirty = true;
  const want = () => { dirty = true; };
  ctl.addEventListener('change', want);
  const size = () => { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; const vw = $('#view'), rt = $('.right'); rt.style.setProperty('--ct', vw.offsetTop + 9 + 'px'); rt.style.setProperty('--ch', Math.max(260, vw.offsetHeight - 18) + 'px');   // the cabinet card stays inside the 3D window, whatever wraps above it
    r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); want(); };
  new ResizeObserver(size).observe(view); size();
  const tipEl = document.createElement('div'); tipEl.className = 'rztip'; tipEl.hidden = true; view.append(tipEl);
  const rz = makeResize({ THREE, scene, cam, ctl, canvas: r.domElement, el: view, tip: tipEl, parts: () => parts, want, together: () => $('#rztog').checked, exploded: () => st.exp > 0, onChange: ch => rzSend('resize', ch), arrows: RZ_ARROWS });
  const cabN = () => { const m = st.cab && /^SP(\d+)$/.exec(st.cab); return m ? +m[1] : null; };
  const rzSync = () => rz.sync(canRz() ? rzPieces(cur) : [], cabN());
  let tween = null;
  (function loop(t) {
    requestAnimationFrame(loop);
    if (tween) { const k = Math.min(1, (t - tween.t0) / 420), e = 1 - Math.pow(1 - k, 3); cam.position.lerpVectors(tween.p0, tween.p1, e); ctl.target.lerpVectors(tween.c0, tween.c1, e); if (k >= 1) tween = null; dirty = true; }
    ctl.update();
    if (dirty) { dirty = false; rz.frame(); r.render(scene, cam); }
  })(0);

  const boxOf = ms => { const b = new THREE.Box3(); ms.forEach(m => { if (m.visible) b.expandByObject(m); }); if (b.isEmpty()) ms.forEach(m => b.expandByObject(m)); return b; };
  const look = (dir, focus, instant, side = 0) => {   // side: pixels on the right that the cabinet card covers
    const box = boxOf(focus && focus.length ? focus : parts.filter(m => m.visible));
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    // as near as the model's outline allows from this side (a ball round it left it small in a wide window)
    const n = dir.clone().normalize(), right = new THREE.Vector3(0, 1, 0).cross(n); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize();
    const up = n.clone().cross(right), tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), vw = view.clientWidth || 1, th = tv * cam.aspect * (1 - side / vw), k = 1.16;
    let dist = 0.1;
    for (let i = 0; i < 8; i++) { const v = new THREE.Vector3((i & 1 ? 1 : -1) * s.x / 2, (i & 2 ? 1 : -1) * s.y / 2, (i & 4 ? 1 : -1) * s.z / 2), d = v.dot(n); dist = Math.max(dist, d + k * Math.abs(v.dot(up)) / tv, d + k * Math.abs(v.dot(right)) / th); }
    c.addScaledVector(right, tv * cam.aspect * dist * side / vw);
    const p1 = c.clone().add(n.multiplyScalar(dist));
    if (instant) { cam.position.copy(p1); ctl.target.copy(c); ctl.update(); want(); }
    else tween = { t0: performance.now(), p0: cam.position.clone(), p1, c0: ctl.target.clone(), c1: c };
  };
  const DIR = { iso: new THREE.Vector3(1, 0.75, 1.5), front: new THREE.Vector3(0, 0.12, 1), side: new THREE.Vector3(1, 0.12, 0), top: new THREE.Vector3(0, 1, 0.001) };
  const curDir = () => cam.position.clone().sub(ctl.target);

  const shown = m => {
    const u = m.userData;
    if (st.fit === 'jt' && u.cat === 'furnitura' && !u.jt) return false;   // „Jungtys“: be lankstų ir bėgelių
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
      if (hw) { if (!u.col) u.col = m.material.color.clone(); m.material.color.copy(st.fit === true ? hwColor : u.col); if (st.fit && !isPart) m.material.emissive.copy(black); }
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
    el.innerHTML = st.part ? `<b>${esc(st.part)}</b><span>${esc(d.join(' × '))} mm</span>` : `<b>${esc(cabs.get(st.cab).title)}</b><span>${esc(d.join(' × '))} mm · ${t('click again for a part', 'spustelėkite dar kartą — detalė')}</span>`;
    el.hidden = false;
  };
  const changed = () => { paint(); explode(); info(); cabCard(); rzSync(); rzBar(); };
  // pixels of the 3D window under the cabinet card: the picked cabinet and its arrows go beside it
  const cardSide = () => { const el = $('#cab'), w = !el.hidden && getComputedStyle(el).position === 'absolute' ? el.offsetWidth + 14 : 0; return w < view.clientWidth * .6 ? w : 0; };
  const select = (cab, part, frame) => {
    const was = st.cab; st.cab = cab; st.part = part;
    if (cab !== was) { st.solo = false; st.cabOff.clear(); if (!rzWait) rzNote = null; }
    changed();
    if (frame && cab) look(curDir(), part ? parts.filter(m => m.userData.name === part) : cabs.get(cab).meshes, false, cardSide());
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
    const d = designOf(c), dims = d && d.width != null ? [d.width, d.height, d.depth] : c.size;
    const cats = [...new Set(c.meshes.map(m => m.userData.cat))];
    const names = [...new Set(c.meshes.map(m => m.userData.name))], rp = canRz() && d && d.width != null ? rzPieces(cur).find(p => p.id === d.id) : null;
    const k = st.cab + '|' + cur;
    const keepForm = el.dataset.k === k;   // re-render the top, keep what the user is typing
    const form = keepForm ? el.querySelector('.cedit') : null;
    el.innerHTML = `<div class="chead"><div><b>${esc(c.title)}</b><span>${esc(dims.join(' × '))} mm · ${names.length} ${t('parts', 'detal.')}</span></div><button type="button" class="ibtn" data-c="close" title="${t('Close (Esc)', 'Uždaryti (Esc)')}" aria-label="${t('Close', 'Uždaryti')}">×</button></div>
<div class="crow2"><button type="button" class="btn sm${st.solo ? '' : ' ghost'}" data-c="solo" aria-pressed="${st.solo}">${st.solo ? t('Show the whole kitchen', 'Rodyti visą virtuvę') : t('Only this cabinet', 'Tik ši spintelė')}</button><button type="button" class="btn sm ghost" data-c="fit">${t('Zoom in', 'Priartinti')}</button></div>
${cats.length > 1 ? `<div class="ccats">${cats.map(ct => `<label class="tg"><input type="checkbox" data-cat="${ct}"${st.cabOff.has(st.cab + '|' + ct) ? '' : ' checked'}> ${CATS[ct]}</label>`).join('')}</div>` : ''}
<details class="cparts"${el.querySelector('.cparts[open]') ? ' open' : ''}><summary>${t('Parts', 'Detalės')} (${names.length})</summary><ul>${names.map(n => { const ms = c.meshes.filter(m => m.userData.name === n), dd = dimsOf(ms).sort((a, b) => b - a); return `<li class="${st.part === n ? 'on' : ''}"><button type="button" data-part="${esc(n)}"><span>${esc(n.replace(c.key, '').trim() || n)}</span><small>${dd.join('×')}</small></button><button type="button" class="eye${st.hidden.has(n) ? ' off' : ''}" data-eye="${esc(n)}" aria-label="${st.hidden.has(n) ? t('Show', 'Rodyti') : t('Hide', 'Slėpti')} ${esc(n)}">${st.hidden.has(n) ? '◌' : '●'}</button></li>`; }).join('')}</ul></details>`;
    if (form) el.appendChild(form);
    else el.insertAdjacentHTML('beforeend', `<form class="cedit"><h3>${t('Change the cabinet', 'Keisti spintelę')}</h3>
<div class="cdims"><label>${t('Width', 'Plotis')}<input type="number" name="w" value="${esc(dims[0])}" min="50" max="4000" step="1"></label><label>${t('Height', 'Aukštis')}<input type="number" name="h" value="${esc(dims[1])}" min="50" max="3000" step="1"></label><label>${t('Depth', 'Gylis')}<input type="number" name="d" value="${esc(dims[2])}" min="50" max="1200" step="1"></label>${rp ? `<label>Nuo sienos<input type="number" name="x" value="${esc(rp.x)}" min="0" max="20000" step="any"></label>${rp.type === 'wall' ? `<label>Nuo grindų<input type="number" name="z" value="${esc(rp.z)}" min="0" max="4000" step="any"></label>` : ''}` : ''}</div>
${quickHtml(rp)}<div class="cq">${(LANG === 'lt' ? ['Pridėti lentyną', 'Durys → stalčiai', 'Stalčiai → durys', 'Kitas fasado dekoras', 'Push-to-open', 'Pašalinti spintelę'] : ['Add a shelf', 'Doors → drawers', 'Drawers → doors', 'Another front decor', 'Push-to-open', 'Remove the cabinet']).map(q => `<button type="button" data-q="${q}">${q}</button>`).join('')}</div>
<textarea name="t" rows="2" placeholder="${t('What else to change? E.g. one shelf lower, the handle on the left', 'Ką dar pakeisti? Pvz.: viena lentyna žemiau, rankenėlė kairėje')}"></textarea>
<div class="crow2"><span class="cmsg"></span><button type="submit" class="btn warn sm">${t('Send the change', 'Siųsti pakeitimą')}</button></div></form>`);
    const f = el.querySelector('.cedit');
    if (form) { const was = (f.dataset.dims || '').split(','); [f.w, f.h, f.d].forEach((i, n) => { if (i.value === was[n]) i.value = dims[n] ?? ''; }); }   // sizes the user has not touched follow the model
    f.dataset.dims = dims.join(','); f.querySelector('h3').innerHTML = t('Change the cabinet', 'Keisti spintelę') + (st.part ? ` <small>· ${t('selected', 'pažymėta')} ${esc(st.part)}</small>` : '');
    el.dataset.k = k; el.hidden = false;
  }
  $('#cab').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c === 'close') select(null, null);
    else if (b.dataset.c === 'solo') { st.solo = !st.solo; changed(); look(st.solo ? DIR.iso : curDir(), st.solo ? cabs.get(st.cab).meshes : null, false, cardSide()); }
    else if (b.dataset.c === 'fit') look(curDir(), cabs.get(st.cab).meshes, false, cardSide());
    else if (b.dataset.part) select(st.cab, st.part === b.dataset.part ? null : b.dataset.part, false);
    else if (b.dataset.eye) { const n = b.dataset.eye; st.hidden.has(n) ? st.hidden.delete(n) : st.hidden.add(n); if (st.part === n) st.part = null; changed(); }
    else if (b.dataset.qk) { const p = rz.piece(cabN()); if (!p) return; const v = b.dataset.v; rzSend('quick', [{ n: p.n, [b.dataset.qk]: v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v, ...(b.dataset.sec ? { sec: +b.dataset.sec } : {}) }]); }
    else if (b.dataset.jt) { const p = rz.piece(cabN()); if (p) rzSend('quick', jointOps(p.n, b.dataset.jt, b.dataset.id, b.dataset.v)); }
    else if (b.dataset.q) { const t = e.target.closest('form').t; t.value = (t.value.trim() ? t.value.trim() + '; ' : '') + b.dataset.q.toLowerCase(); t.focus(); }
  });
  $('#cab').addEventListener('toggle', e => { if (e.target.classList.contains('jts')) jtOpen = e.target.open; }, true);
  $('#cab').addEventListener('change', e => { const s = e.target; if (s.dataset.jt) { const p = rz.piece(cabN()); if (p) rzSend('quick', jointOps(p.n, s.dataset.jt, s.dataset.id, s.value)); return; } const ct = e.target.dataset.cat; if (!ct) return; const k = st.cab + '|' + ct; e.target.checked ? st.cabOff.delete(k) : st.cabOff.add(k); changed(); });
  $('#cab').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, c = cabs.get(st.cab); if (!c) return;
    const old = f.dataset.dims.split(',').map(Number), nw = [f.w.value, f.h.value, f.d.value].map(Number), lab = LANG === 'lt' ? ['plotis', 'aukštis', 'gylis'] : ['width', 'height', 'depth'];
    const ch = nw.map((v, i) => v && v !== old[i] ? `${lab[i]} ${old[i]} → ${v} mm` : '').filter(Boolean);
    const txt = f.t.value.trim(), rp = canRz() && rz.piece(cabN());
    const mv = rp ? ['x', 'z'].filter(k => f[k] && f[k].value !== '' && Math.abs(+f[k].value - rp[k]) > 0.05) : [];
    if (rp && !txt && (ch.length || mv.length)) {   // tik skaičiai: perskaičiuoja Builder, be Claude
      const own = (i, k, v) => nw[i] && nw[i] !== old[i] ? nw[i] - ((rp.add || {})[k] || 0) : v;   // įrašomas bendras dydis, skaičiuojamas korpusas
      const list = rz.typed(cabN(), { W: own(0, 'W', rp.width), H: own(1, 'H', rp.height), D: own(2, 'D', rp.depth), x: mv.includes('x') ? +f.x.value : rp.x, z: mv.includes('z') ? +f.z.value : rp.z });
      if (list.length) rzSend('resize', list); else rzSay((rp.fixed || []).includes('W') && nw[0] !== old[0] ? 'Plotis pagal prietaisą – nekeičiamas.' : RZ_ERR.range, true);
      return;
    }
    if (rp) for (const k of mv) ch.push(`${k === 'x' ? 'nuo sienos' : 'nuo grindų'} ${rp[k]} → ${+f[k].value} mm`);
    if (!ch.length && !txt) { f.querySelector('.cmsg').textContent = t('Write what to change', 'Įrašykite, ką pakeisti'); return; }
    const msg = LANG === 'lt'
      ? `Spintelė ${c.title} (dabar ${old.join('×')} mm)${st.part ? `, detalė ${st.part}` : ''}: ${[...ch, txt].filter(Boolean).join('; ')}.`
      : `Cabinet ${c.title} (now ${old.join('×')} mm)${st.part ? `, part ${st.part}` : ''}: ${[...ch, txt].filter(Boolean).join('; ')}.`;
    f.querySelector('button[type=submit]').disabled = true;
    const sent = await send('chat', msg, { alone: true });
    f.querySelector('button[type=submit]').disabled = false;
    if (!sent) { f.querySelector('.cmsg').textContent = sending ? t('Wait until the previous message is sent, then try again', 'Palaukite, kol išsiųs ankstesnę žinutę, ir bandykite dar kartą') : t('Not sent — try again', 'Neišsiųsta — bandykite dar kartą'); return; }
    f.t.value = ''; f.dataset.dims = nw.join(',');
    f.querySelector('.cmsg').textContent = t('Sent — the model updates when the change is done', 'Išsiųsta — modelis atsinaujins, kai pakeitimas bus atliktas');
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
    for (const b of document.querySelectorAll('#vtg [data-tg]')) { const k = b.dataset.tg; b.hidden = k === 'jt' ? !parts.some(m => m.userData.jt) : !have.has(k === 'fit' ? 'furnitura' : k); b.setAttribute('aria-pressed', String(k === 'fit' ? st.fit === true : k === 'jt' ? st.fit === 'jt' : !st.off.has(k))); }
    $('#jtkey').hidden = st.fit !== 'jt'; if (st.fit === 'jt') $('#jtkey').innerHTML = [['k', 'Konfirmatai'], ['e', 'Ekscentrikai'], ['d', 'Kaiščiai'], ['l', 'Lentynų laikikliai']].filter(x => parts.some(m => m.userData.jt && m.userData.name.endsWith(x[1]))).map(x => `<span class="${x[0]}">${x[1]}</span>`).join('');
    $('#vtg').hidden = !document.querySelector('#vtg [data-tg]:not([hidden])');
  };
  $('#vtg').onclick = e => { const b = e.target.closest('[data-tg]'); if (!b) return; const k = b.dataset.tg;
    if (k === 'fit' || k === 'jt') { const v = k === 'jt' ? 'jt' : true; st.fit = st.fit === v ? false : v; if (st.fit) st.off.delete('furnitura'); } else st.off.has(k) ? st.off.delete(k) : st.off.add(k);
    layers(); changed(); };
  $('#vlayers').addEventListener('change', e => { const c = e.target.dataset.layer; if (!c) return; e.target.checked ? st.off.delete(c) : st.off.add(c); toggles(); changed(); });

  three = {
    rz, cabN, clear() { if (root) { scene.remove(root); freeModel(root); } root = null; parts = []; cabs = new Map(); st.cab = st.part = null; info(); cabCard(); rz.sync([], null); $('#vsize').textContent = ''; want(); },   // rodyklės dingsta kartu su modeliu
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
        const cbox = new Map([...cabs].map(([k, c]) => { const b = new THREE.Box3(); c.meshes.forEach(m => b.expandByObject(m)); const z = b.getSize(new THREE.Vector3()); c.size = [mm(z.x), mm(z.y), mm(z.z)]; return [k, b]; }));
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
          m.userData = { edges: ed, p0: m.position.clone(), name, cab: x.key, cat: catOf(rest, x.comp), noEdge: JT3.test(rest), jt: JT3.test(rest),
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
    refit() { look(curDir(), st.solo && st.cab ? cabs.get(st.cab).meshes : null, false, cardSide()); },
    cam(v) { look(DIR[v], st.solo && st.cab ? cabs.get(st.cab).meshes : null, false, cardSide()); },
    set(k, v) { st[k] = v; if (k === 'exp') explode(); else paint(); },
    has: () => !!root,
    // from Live: a part by its name in the file (or only the cabinet it is in), shown even if it was hidden here
    pickPart(name, cabOnly, dir) {
      const n = name.replace(/_/g, ' ').trim(), m = parts.find(m => m.userData.name === n); if (!m) return;
      const u = m.userData; st.hidden.delete(u.name); st.off.delete(u.cat); st.cabOff.delete(u.cab + '|' + u.cat); if (st.cab !== u.cab) st.solo = false;
      layers(); select(u.cab, cabOnly ? null : u.name); look(dir || curDir(), st.solo ? cabs.get(u.cab).meshes : null, false, cardSide());   // from the side it was looked at in Live
    },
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
    + (q.shelves != null ? step('Lentynos', 'shelves', q.shelves, 0, 12) : '') + (q.nDoors ? seg('Durys', 'nDoors', [[1, '1'], [2, '2']], q.nDoors) : '') + (q.nDrawers ? step('Stalčiai', 'nDrawers', q.nDrawers, 1, 6) : '') + '</div>' + jointsHtml(q);
}
// jungtys: visos iš karto, kiekviena atskirai (tipas ir kiekis), nesujungtos plokštės, nugara ir lentynos (furniture-ai/lib/resize.js)
const JT = [['confirmat', 'Konfirmatai'], ['cam', 'Ekscentrikai'], ['dowel', 'Kaiščiai']];
let jtOpen = false;
function jointsHtml(q) {
  const js = q.joints || []; if (!js.length && !(q.loose || []).length) return '';
  const all = js.length && js.every(j => j.type === js[0].type) ? js[0].type : '';
  const seg = (lab, k, opts, cur) => `<div class="qr"><span>${lab}</span><div class="seg sm" role="group" aria-label="${lab}">${opts.map(([v, t]) => `<button type="button" data-jt="${k}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</div></div>`;
  const sel = (k, id, cur, opts, lab) => `<select data-jt="${k}" data-id="${esc(id)}" aria-label="${esc(lab)}">${cur ? '' : '<option value="" selected disabled>Skirtingos</option>'}${opts.map(([v, t]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  return `<details class="jts"${jtOpen ? ' open' : ''}><summary>Jungtys (${js.length})</summary>${(q.issues || []).map(i => `<p class="jbad">${esc(i)}</p>`).join('')}`
    + (js.length ? seg('Visos čia', 'all', JT, all) + seg('Visame projekte', 'proj', JT, '') : '')
    + (q.back ? seg('Nugara', 'back', [['nail', 'Prikalta'], ['in', 'Įleista']], q.back) : '') + ('shelfFix' in q ? seg('Lentynos', 'shelf', [['false', 'Ant laikiklių'], ['true', 'Fiksuotos']], q.shelfFix) : '')
    + `<ul>${js.map(j => `<li><span>${esc(j.name)}</span><div>${sel('one', j.key, j.type, JT, j.name)}<button type="button" class="jn" data-jt="n" data-id="${esc(j.key)}" data-v="${j.n - 1}"${j.n <= 1 ? ' disabled' : ''} aria-label="${esc(j.name)}: mažiau">−</button><b>${j.n}</b><button type="button" class="jn" data-jt="n" data-id="${esc(j.key)}" data-v="${j.n + 1}"${j.n >= 12 ? ' disabled' : ''} aria-label="${esc(j.name)}: daugiau">+</button></div></li>`).join('')}`
    + `${(q.loose || []).map(b => `<li><span>${esc(b)}</span><div>${sel('board', b, 'none', [['none', 'Nesujungta'], ...JT], b)}</div></li>`).join('')}</ul></details>`;
}
function jointOps(n, k, id, v) {
  if (k === 'proj') return rzPieces(cur).filter(p => p.n && ((p.quick || {}).joints || []).length).map(p => ({ n: p.n, joinAll: v }));
  return [{ n, ...(k === 'all' ? { joinAll: v } : k === 'back' ? { back: v } : k === 'shelf' ? { shelfFix: v === 'true' } : k === 'one' ? { joint: id, type: v } : k === 'board' ? { board: id, type: v } : { joint: id, count: +v }) }];
}
// ---------- dydžio keitimas tempiant (resize3d.js): užklausa kompiuteriui, atsakymas ir „Atgal“ ----------
const RZ_ERR = { clash: 'Nepakeista – susikirstų: ', room: 'Nepakeista – netelpa patalpoje.', complex: 'Taip pakeisti nepavyko. Parašykite, ką keisti, pokalbyje.', build: 'Nepakeista – tokio dydžio pagaminti nepavyksta.', range: 'Nepakeista – netinkamas dydis.', same: 'Toks dydis jau yra.', busy: 'Palaukite, kol bus baigta dabartinė užduotis.', bad: 'Nepakeista – patikrinkite skaičius.', no_undo: 'Nebėra ko grąžinti.', no_joint: 'Tokios jungties čia nebėra – atverkite spintelę iš naujo.', no_touch: 'Nepakeista – šios plokštės briaunos nieko neliečia, todėl jungti nėra prie ko.', no_room: 'Nepakeista – tiek jungčių čia netelpa.', no_door: 'Šios durys taip nekeičiamos.', two_doors: 'Dvi durys – lankstai abiejuose šonuose.', no_shelf: 'Čia lentynų nėra.', no_drawer: 'Čia stalčių nėra.', many: 'Kelios dalys – parašykite, kurią keisti.', old: 'Projektas iš ankstesnės versijos – parašykite pokalbyje „atnaujink projektą“, tada dydžius bus galima tempti.', made: 'Nepakeista – modelis nepasikeitė taip, kaip prašyta. Parašykite pokalbyje.', no_cabinets: 'Šį projektą pirmiausia pakeiskite pokalbyje – tada bus galima tempti.', generic: 'Nepakeista. Pabandykite dar kartą.' };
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
const rzNames = (pid, l) => { const ps = rzPieces(pid); return [...new Set((l || []).map(x => String(x).split(' × ').map(n => { const m = /^SP(\d+)$/.exec(n), p = m && ps.find(q => q.n === +m[1]); return p ? p.id : n.replace(/^STALVIRSIS.*/, 'stalviršis'); }).sort().join(' × ')))].join(', '); };
async function rzSend(kind, changes) {
  const back = () => { document.querySelectorAll('#cab select[data-jt]').forEach(s => { const o = [...s.options].find(x => x.defaultSelected); if (o) s.value = o.value; }); if (three) three.rz.cancel(); };   // nepakeista: sąrašuose vėl tai, kas yra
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
  const first = String(text || '').split('\n').map(x => x.trim()).find(Boolean) || '';
  let n = first.replace(/[„“"«»]/g, '').split(/\s+/).slice(0, 6).join(' ');
  if (n.length > 48) n = n.slice(0, 47).replace(/\s+\S*$/, '') + '…';
  n = n.replace(/[,.:;!?\-–—]+$/, '');
  return n ? n[0].toUpperCase() + n.slice(1) : (pending[0] ? pending[0].name.replace(/\.[^.]+$/, '') : t('Project ', 'Projektas ') + new Date().toLocaleDateString(LOC));
}
async function send(kind, text, opt = {}) {   // opt.alone: a message from elsewhere (the cabinet card): leave the message box and its files alone
  if (sending || (!cur && kind !== 'chat')) return false;
  sending = true; drawProject(); let ok = false;
  try {
    let pid = cur; const add = kind === 'chat' && !opt.alone ? pending.slice() : [];
    if (!pid) {
      const name = nameFrom(text);
      const id = uid('p'); await mutateHub(d => { d.projects[id] = { name, created: Date.now(), by: me.display_name }; });
      pid = id; if (!cur) cur = pid; try { localStorage.setItem('ain.cur', cur); } catch {} lastDraw = '';
    }
    const id = uid('q');
    const files = [];
    for (const f of add) {
      const p = `${pid}/in/${id}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`;
      await upload(p, f); files.push({ name: f.name, path: p, size: f.size });
    }
    await mutateHub(d => d.requests.push({ id, pid, kind, text: text || '', files, ts: Date.now(), by: me.display_name, provider: engNow(), lang: LANG }));
    if (kind === 'chat' && !opt.alone) { pending.forEach(dropThumb); pending = []; $('#msg').value = ''; chips(); }
    ok = true;
  } catch (e) { alert(t('Could not send: ', 'Nepavyko išsiųsti: ') + e.message); }
  sending = false; render();
  return ok;
}
const thumbs = new WeakMap();
const dropThumb = f => { const u = thumbs.get(f); if (u) { URL.revokeObjectURL(u); thumbs.delete(f); } };
const thumb = f => { if (!/^image\//.test(f.type)) return ''; if (!thumbs.has(f)) thumbs.set(f, URL.createObjectURL(f)); return `<img src="${thumbs.get(f)}" alt="">`; };
function chips() {
  $('#chips').innerHTML = pending.map((f, i) => `<span class="chip${f.type.startsWith('image/') ? ' pic' : ''}">${thumb(f)}<span class="cn">${esc(f.name)}</span> <button type="button" data-rm="${i}" aria-label="${t('Remove', 'Pašalinti')} ${esc(f.name)}">×</button></span>`).join('');
}
let pasteN = 0;
function addFiles(list, pasted) {
  for (let f of list) {
    if (f.size > 25 * 1048576) { alert(f.name + t(': too large (up to 25 MB)', ': per didelis (iki 25 MB)')); continue; }
    // a screenshot from the clipboard is always "image.png": give each its own name
    if (pasted || !f.name || /^image\.(png|jpe?g|gif|webp)$/i.test(f.name)) {
      const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\W.*/, '');
      const d = new Date(), p = n => String(n).padStart(2, '0');
      f = new File([f], `${t('pasted', 'iklijuota')}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${++pasteN}.${ext}`, { type: f.type });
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
    if (!/^image\//.test(b.type) && b.type !== 'application/pdf') throw new Error('not a picture');
    const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || '').replace(/[^\w.\-]+/g, '_') || t('picture', 'paveikslelis');
    addFiles([new File([b], /\.\w{2,4}$/.test(name) ? name : name + '.' + (b.type.split('/')[1] || 'png'), { type: b.type })]);
  } catch (e) { alert(t('This picture could not be taken from that page. Save it on the computer and drag the file in, or copy it (right click → Copy image) and paste with Cmd+V.', 'Šios nuotraukos iš to puslapio paimti nepavyko. Išsaugokite ją kompiuteryje ir nutempkite failą, arba nukopijuokite (dešinys pelės klavišas → Kopijuoti vaizdą) ir įklijuokite Cmd+V.')); }
}
async function download(p, name) {
  try { const b = await fetchObj(p); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  catch (e) { alert(t('Could not download: ', 'Nepavyko atsisiųsti: ') + e.message); }
}

function bind() {
  $('#out').onclick = () => { W.logout(); location.reload(); };

  $('#eng').onclick = e => { const b = e.target.closest('button[data-eng]'); if (!b || b.disabled) return; eng = b.dataset.eng; try { localStorage.setItem('ain.eng', eng); } catch {} drawEng(); };
  $('#newchat').onclick = () => { cur = null; try { localStorage.removeItem('ain.cur'); } catch {} lastDraw = ''; shownPrev = undefined; liveReset(); pending.forEach(dropThumb); pending = []; chips(); if (three) three.clear(); shownProj = null; render(); $('#msg').focus(); };
  $('#log').addEventListener('click', e => { const a = e.target.closest('[data-pic]'); if (!a) return; e.preventDefault(); const u = picDone.get(a.dataset.pic); if (u) window.open(u, '_blank'); });
  $('#log').addEventListener('click', e => { const b = e.target.closest('[data-ex]'); if (!b) return; const t = $('#msg'); t.value = b.dataset.ex; t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  $('#rtabs').onclick = e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); };
  $('#big').onclick = () => { const on = $('.right').classList.toggle('fullmode'); $('#big').textContent = on ? t('Shrink', 'Sumažinti') : t('Enlarge', 'Padidinti'); $('#big').setAttribute('aria-pressed', on); if (three) setTimeout(() => three.refit(), 80); };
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
  $('#rpplay').onclick = () => live && (live.playing() ? live.pause() : live.play());
  $('#rpr').oninput = e => live && live.seek(e.target.value / 1000);
  $('#rpopen').onclick = () => { if (live) { live.open(!live.isOpen()); $('#rpopen').setAttribute('aria-pressed', live.isOpen()); } };
  $('#plist').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; cur = b.dataset.p; try { localStorage.setItem('ain.cur', cur); } catch {} lastDraw = ''; shownPrev = undefined; liveReset(); pending.forEach(dropThumb); pending = []; chips(); if (three) three.clear(); shownProj = null; render(); };
  $('#comp').onsubmit = e => { e.preventDefault(); const t = $('#msg').value.trim(); if (!t && !pending.length) return $('#msg').focus(); send('chat', t); };
  // Enter sends, Shift+Enter is a new line; the box grows with the text
  $('#msg').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#comp').requestSubmit(); } };
  const grow = () => { const t = $('#msg'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, innerHeight * 0.4) + 'px'; };
  $('#msg').addEventListener('input', grow); window.addEventListener('resize', grow);
  const setVal = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  Object.defineProperty($('#msg'), 'value', { get() { return setVal.get.call(this); }, set(v) { setVal.set.call(this, v); requestAnimationFrame(grow); } });
  // answers: copy the text
  $('#log').addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (!b) return; const md = b.closest('.bd').querySelector('.md'); navigator.clipboard.writeText(md.innerText).then(() => { b.textContent = t('Copied', 'Nukopijuota'); setTimeout(() => { b.textContent = t('Copy', 'Kopijuoti'); }, 1500); }); });
  // the project list folds to a narrow rail
  const side = on => { $('#app').classList.toggle('sidecol', !on); $('#sidet').setAttribute('aria-expanded', on); $('#sidet').title = on ? t('Collapse the project list', 'Suskleisti projektų sąrašą') : t('Expand the project list', 'Išskleisti projektų sąrašą'); try { localStorage.setItem('ain.side', on ? '1' : '0'); } catch {} };
  let sideOpen = true; try { const v = localStorage.getItem('ain.side'); sideOpen = v ? v === '1' : innerWidth > 1200; } catch {}
  side(sideOpen);
  $('#sidet').onclick = () => side($('#app').classList.contains('sidecol'));
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'b' && !e.shiftKey && !e.altKey) { e.preventDefault(); $('#sidet').click(); } });
  $('#file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };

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
  $('#fin').onclick = () => { const txt = $('#msg').value.trim(); if (confirm(t('Make the final version: the CAD file, STEP, 3D and a summary (for kitchens also drawings and CNC programs)?', 'Paruošti galutinę versiją: CAD failą, STEP, 3D, santrauką (virtuvėms — brėžinius ir CNC programas)?'))) send('finalize', txt).then(ok => { if (ok && $('#msg').value.trim() === txt) $('#msg').value = ''; }); };
  $('#reset').onclick = () => { if (confirm(t('Start a new conversation? The project and the model stay; the AI only forgets the earlier conversation.', 'Pradėti naują pokalbį? Projektas ir modelis lieka, AI tik pamirš ankstesnį pokalbį.'))) send('reset', ''); };
  $('#stop').onclick = async () => { const q = runningReq(cur), pid = cur; if (!q) return; try { await mutateHub(d => d.requests.push({ id: uid('s'), pid, kind: 'stop', target: q.id, ts: Date.now() })); } catch (e) { alert(e.message); } };
  // one list open at a time; a click elsewhere or Esc closes it
  const pops = [$('#dparts'), $('#dfins')];
  pops.forEach(d => { d.ontoggle = () => { if (d.open) pops.forEach(o => { if (o !== d) o.open = false; }); }; });
  document.addEventListener('pointerdown', e => pops.forEach(d => { if (d.open && !d.contains(e.target)) d.open = false; }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') pops.forEach(d => { if (d.open) { d.open = false; d.querySelector('summary').focus(); } }); });
  $('#pieces').onclick = e => { const b = e.target.closest('[data-piece]'); if (!b) return; $('#dparts').open = false; if (three && three.pick(b.dataset.piece)) setView('3d'); const t = $('#msg'); t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + b.dataset.piece + ' '; t.focus(); };
  $('#finals').onclick = e => { const a = e.target.closest('[data-all]'); if (a) return downloadAll(Number(a.dataset.all), a); const b = e.target.closest('[data-dl]'); if (b) download(b.dataset.dl, b.dataset.name); };
  $('#dlall').onclick = async e => { const a = e.target.closest('[data-all]'); if (a) return downloadAll(null, a);
    const b = e.target.closest('[data-dl]'); if (!b || b.disabled) return; b.disabled = true; try { await download(b.dataset.dl, b.dataset.name); } finally { b.disabled = false; } };
}

// ---------- live view: the design being built, as an animation of its 3D model (live.js) ----------
const PLAY = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>';
let live = null, liveP = null, liveOff = false, autoJob = null, liveUrl = null, livePic = null;
const lv = { proj: null, key: null, job: null, at0: null, busy: false, played: false };
let liveNext = 0;
const initLive = () => liveP || (liveP = import('./live.js').then(m => {
  try { live = m.createLive($('#vlive .shot'), { lang: LANG, still: matchMedia('(prefers-reduced-motion:reduce)').matches, onTime: liveTime, onEdit: liveEdit }); }
  catch { liveOff = true; $('#vlive .shot').innerHTML = `<div class="ph">${LIVE_PH()}</div>`; }   // no 3D graphics here
}, () => { liveP = null; liveNext = Date.now() + 10000; }));   // not downloaded: again later
function liveTime({ time, T, playing }) {
  const b = $('#rpplay'); if (b.dataset.on !== String(playing)) { b.dataset.on = playing; b.innerHTML = playing ? PAUSE : PLAY; b.setAttribute('aria-label', playing ? t('Pause', 'Sustabdyti') : t('Play the build', 'Rodyti kūrimo eigą')); }
  const r = $('#rpr'); r.disabled = !T; r.value = T ? Math.round(time / T * 1000) : 1000;
  if (live) { const o = $('#rpopen'); o.hidden = !live.opens(); o.setAttribute('aria-pressed', live.isOpen()); }
}
// "Edit in 3D view": the same part, picked there, with its card for changes
async function liveEdit(p) {
  const pid = cur; setView('3d');
  try { const v = await initThree(); for (let i = 0; i < 40 && cur === pid && !v.has(); i++) await new Promise(ok => setTimeout(ok, 250)); if (cur === pid && p.one) v.pickPart(p.part || p.any, !p.part, p.dir); } catch {}
}
function liveReset() { lv.proj = lv.key = lv.job = null; lv.played = false; if (live) { live.clear(); live.state(null); } }
function liveJob() {   // the running request of this project, else its latest one
  const qs = reqsOf(cur).filter(q => pc.jobs[q.id] && !isRz(q));
  return qs.find(q => pc.jobs[q.id].status !== 'done') || qs[qs.length - 1] || null;
}
async function drawLive() {
  const q = cur && liveJob(), j = q && pc.jobs[q.id], rq = cur && reqsOf(cur).find(q => !isRz(q) && (pc.jobs[q.id] || {}).status !== 'done'), running = !!rq, P = pc.projects[cur], pv = P && P.preview;
  // a new request started on the open project: show it working
  if (j && j.status !== 'done' && autoJob !== q.id) { autoJob = q.id; setView('live'); }
  if ($('#view').dataset.v !== 'live' && !running) return;
  if (!live && !liveOff) { if (Date.now() < liveNext) return; await initLive(); return live || liveOff ? drawLive() : undefined; }   // again from the start: another project may be open by now
  if (liveOff) return livePicture(j);
  if (lv.proj !== cur) { live.clear(); lv.proj = cur; lv.key = lv.job = null; lv.played = false; }
  const key = pv ? pv.path + '@' + pv.mtime : null;
  if (running && lv.job !== rq.id) { lv.job = rq.id; lv.at0 = key; }   // the model this request started from
  const phase = running && q && q.id === rq.id && j ? j.phase : '', step = /^(check|save|update|sync|replay)$/.test(phase) ? 2 : /^(model|prepare|drawings)$/.test(phase) || (pv && pv.live && key !== lv.at0) ? 1 : 0;
  live.state(running && rq ? { running: true, phase: step, text: rq.kind === 'finalize' && phase ? PHASE[phase] : '', started: rq.ts, fresh: !!(lv.key && lv.key === key && key !== lv.at0) } : null);
  $('#rp').hidden = !live.has();
  if (!key || key === lv.key || lv.busy) return;
  lv.busy = true; const proj = cur;
  try {
    const buf = await (await fetchObj(pv.path, pv.mtime)).arrayBuffer(); if (cur !== proj || lv.proj !== proj) return;
    // opened first during a request: the old model stands still; a new or changed model builds itself, also the first time Live is looked at
    const old = running && key === lv.at0; if (await live.load(buf, { animate: !old, stale: () => cur !== proj || lv.proj !== proj }) === null) return; lv.key = key; lv.played = lv.played || !old;
    if (running && rq) live.state({ running: true, phase: step, text: '', started: rq.ts, fresh: key !== lv.at0 }); else live.state(null);
    $('#rp').hidden = false;
  } catch (e) { console.error("live view:", e); } finally { lv.busy = false; if (cur !== proj) drawLive(); }
}
// a computer without 3D graphics: the engine's own picture
async function livePicture(j) {
  if (!j || !j.live) return; const key = j.live.path + '#' + j.live.n + '@' + j.live.ts; if (key === livePic) return; livePic = key;
  try { const u = URL.createObjectURL(await fetchObj(j.live.path)); $('#vlive .shot').innerHTML = `<img alt="${t('The model right now', 'Modelio vaizdas dabar')}" src="${u}">`; if (liveUrl) URL.revokeObjectURL(liveUrl); liveUrl = u; } catch { livePic = null; }
}

// ---------- right panel ----------
function setView(v) {
  if (v !== 'live' && v !== '3d') v = '3d';
  $('#view').dataset.v = v;
  $('#rtabs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === v));
  $('#vbar').hidden = v !== '3d'; rzBar(); $('.right').classList.toggle('inlive', v === 'live');   // the cabinet card belongs to the 3D view
  try { localStorage.setItem('ain.view', v); } catch {}
  if (v === 'live' && me) drawLive();
}
let scFile = null, scKey = null;
const fileName = () => ((hub.projects[cur] || {}).name || t('model', 'modelis')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_') + '.sc';
async function scModel(m) {
  $('#mchip').style.display = !m && pc.agents && pc.agents.resize ? 'none' : '';   // 3D versija CAD failo nedaro
  const key = m ? cur + '|' + m.path + '@' + m.mtime : null;
  if (key === scKey) return; scKey = key; scFile = null;
  const chip = $('#mchip');
  chip.disabled = true;
  $('#mname').textContent = m ? t('Preparing the model…', 'Ruošiamas modelis…') : t('No model yet', 'Modelio dar nėra');
  if (!m) return;
  try {
    const blob = await fetchObj(m.path, m.mtime);
    if (scKey !== key) return;
    scFile = new File([blob], fileName(), { type: 'application/octet-stream' });
    chip.disabled = false;
    $('#mname').textContent = '⤓ ' + scFile.name;
  } catch (e) { if (scKey === key) { scKey = undefined; $('#mname').textContent = t('Could not download the model', 'Modelio atsisiųsti nepavyko'); } }
}
// drag the panel's left edge to make it wider or narrower
function splitter() {
  const shell = $('#app'), sp = $('#split');
  const set = w => { w = Math.round(Math.max(320, Math.min(innerWidth - 260 - 360, w))); shell.style.setProperty('--cw', w + 'px'); return w; };
  try { const w = +localStorage.getItem('ain.cw'); if (w) set(w); } catch {}
  sp.onpointerdown = e => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('on'); document.body.classList.add('resizing');
    sp.onpointermove = ev => set(innerWidth - ev.clientX);
    sp.onpointerup = ev => { sp.onpointermove = sp.onpointerup = null; sp.classList.remove('on'); document.body.classList.remove('resizing'); try { localStorage.setItem('ain.cw', set(innerWidth - ev.clientX)); } catch {} };
  };
  sp.onkeydown = e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = set($('.main').offsetWidth + (e.key === 'ArrowLeft' ? 40 : -40)); try { localStorage.setItem('ain.cw', w); } catch {} };
}

// ---------- start ----------
const out = e => e.status === 401 && !W.signedIn();   // really signed out, not just without a connection
async function poll() {
  try { await load(); render(); } catch (e) { if (out(e)) return location.reload(); }
  setTimeout(poll, document.hidden ? 15000 : 3000);
}
me = await W.requireArea(AREA, { title: 'AI.NGINEER' });
for (let wait = null; ;) {
  try {
    await load(); if (wait) wait.remove(); break;
  } catch (e) {
    if (out(e)) { location.reload(); break; }
    if (!wait) { wait = document.createElement('p'); wait.className = 'nonet'; wait.setAttribute('role', 'status'); wait.textContent = t('No connection. Trying again…', 'Nėra ryšio. Bandoma dar kartą…'); document.body.append(wait); }
    await pause(3000);
  }
}
render(); try { setView(localStorage.getItem('ain.view') || '3d'); } catch {} $('#msg').focus(); setTimeout(poll, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load().then(render).catch(() => {}); });
