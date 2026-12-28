/* CNC Studio — jobs and exported files in the workshop cloud (table cnc_files, db/workshop/0023_cnc_files.sql).
   Save (Ctrl+S) puts the job in the cloud; downloading is a separate choice. Same name + PIN sign-in as the other apps.
   Every job carries an id (S.job.jid) that is also its row in the cloud, so Undo across jobs never saves one job over another.
   A save goes through only if the cloud still has the version this browser opened (`rev`); one person edits a job at a time
   (project-lock.js). The working copy stays in this browser as before, also without internet or sign-in. */
(() => {
  const W = window.WorkshopAuth, PL = window.ProjectLock, CNC = window.CNC;
  if (!W || !CNC) return;
  const $ = (id) => document.getElementById(id), S = () => CNC.S, toast = CNC.toast;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => 'job-' + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));

  /* ---------- what this browser knows: job id → the version it last opened or saved ---------- */
  let links = {}; try { links = JSON.parse(localStorage.getItem('cnc.cloud') || '{}') || {}; } catch (e) {}
  const keepLinks = () => { const ids = Object.keys(links); if (ids.length > 300) ids.sort((a, b) => (links[a].t || 0) - (links[b].t || 0)).slice(0, ids.length - 300).forEach((k) => delete links[k]); try { localStorage.setItem('cnc.cloud', JSON.stringify(links)); } catch (e) {} };
  const setLink = (id, rev, sg) => { links[id] = { rev, sig: sg, t: Date.now() }; keepLinks(); };
  const jid = () => S().job.jid || (S().job.jid = newId());
  const content = () => { const s = S(), { jid: _, ...job } = s.job; return { job, vecs: s.vecs, tps: s.tps, dims: s.dims, bodies: s.bodies }; };
  function hash(str) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return ((a >>> 0).toString(36) + (b >>> 0).toString(36)); }
  const sig = () => hash(JSON.stringify(content()));
  const payload = () => { const c = content(), used = new Set(c.tps.flatMap((t) => [t.toolId, t.p && t.p.roughId])); return { app: 'cnc-studio', v: 1, ...c, tools: S().tools.filter((t) => used.has(t.id)) }; };
  const infoOf = (o) => ({ W: o.job.W, H: o.job.H, T: o.job.T, shapes: o.vecs.length, tps: o.tps.length, bodies: (o.bodies || []).length });
  const empty = () => { const s = S(); return !s.vecs.length && !s.tps.length && !(s.bodies || []).length; };

  /* ---------- state shown next to the job's name ---------- */
  let ro = null, busy = false, state = '';
  function show() {
    const el = $('cloudState'), dot = $('docTab').querySelector('i'); if (!el) return;
    const l = links[jid()], st = busy ? 'saving' : ro ? 'view' : !l ? (empty() ? '' : 'none') : l.sig === sig() ? 'saved' : 'dirty'; state = st;
    const T = { '': ['', ''], saving: ['Saving…', 'Saving to the cloud'], view: ['View only', 'Someone else is editing this job'], none: ['Not in cloud', 'This job is only in this browser. Press Save to put it in the cloud'], saved: ['Saved', 'Saved in the cloud'], dirty: ['Not saved', 'There are changes that are not in the cloud yet. Press Save'] }[st];
    el.textContent = T[0]; $('docTab').title = (T[1] ? T[1] + ' · ' : '') + 'Click for job settings';
    dot.style.background = st === 'saved' ? 'var(--ok)' : st === 'dirty' || st === 'none' ? 'var(--amber)' : 'var(--muted)';
  }
  const unsaved = () => state === 'dirty' || state === 'none';

  /* ---------- requests ---------- */
  const T = 'cnc_files';
  const get = (q) => W.rest(`${T}?${q}`);
  const patch = (id, rev, body, sel = 'rev,updated_at,by_name') => W.rest(`${T}?id=eq.${encodeURIComponent(id)}${rev ? `&rev=eq.${rev}` : ''}&select=${sel}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  const post = (row) => W.rest(`${T}?select=rev,updated_at,by_name`, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
  const meta = async (id) => (await get(`id=eq.${encodeURIComponent(id)}&select=id,name,rev,deleted,updated_at,by_name`))[0] || null;
  function failed(e, what) {
    console.warn('cloud', e);
    toast(e && e.status === 401 ? 'Your sign-in has ended. Press Save to sign in again' : e && e.status === 403 ? 'Your account can\'t use the CNC Studio cloud' : `${what} — the cloud can't be reached. Your work is still in this browser`);
  }
  // sign in with name + PIN when needed; open windows step aside, because the sign-in card can't show above them
  async function signIn() {
    if (W.signedIn()) return true;
    const open = [...document.querySelectorAll('dialog[open]')]; open.forEach((d) => d.close());
    const me = await W.gate({ lang: 'en', title: 'CNC Studio', allowSkip: true, skipLabel: 'Not now' });
    open.forEach((d) => { if (!d.open) d.showModal(); });
    return !!me;
  }
  const when = (iso) => { const d = new Date(iso), n = new Date(), hm = d.toTimeString().slice(0, 5), day = (x) => x.toDateString(); return day(d) === day(n) ? `today ${hm}` : day(d) === day(new Date(n - 864e5)) ? `yesterday ${hm}` : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hm}`; };

  /* ---------- small question window ---------- */
  const st = document.createElement('style');
  st.textContent = `
  .doctab #cloudState{font-weight:400;font-size:12px;color:var(--muted);flex:none}
  #dlgAsk{width:min(440px,94vw)}#dlgAsk .opts{display:grid;gap:8px}#dlgAsk .opts button{min-height:40px;justify-content:flex-start;padding:6px 12px}
  #dlgCloud{width:min(820px,96vw);height:min(720px,92vh);max-height:92vh}
  #dlgCloud .cw{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;height:100%}
  #dlgCloud header,#dlgCloud .cbar,#dlgCloud footer{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 16px}
  #dlgCloud header{border-bottom:1px solid var(--line)}#dlgCloud header h2{margin:0;font-size:14px}#dlgCloud footer{border-top:1px solid var(--line)}
  #dlgCloud .cbar input{flex:1 1 180px;min-height:34px}
  #dlgCloud .clist{overflow:auto;padding:0 16px 8px}
  #dlgCloud .cr{display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}
  #dlgCloud .cr .nm{flex:1 1 auto;min-width:0}#dlgCloud .cr b{display:block;font-size:14px;overflow-wrap:anywhere}#dlgCloud .cr small{display:block;color:var(--muted);font-size:12px;margin-top:2px}
  #dlgCloud .cr .lk{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:9px;background:var(--accent-soft);font-size:12px;font-weight:400}
  #dlgCloud .cr button{min-height:34px}#dlgCloud .msg{padding:36px 8px;text-align:center;color:var(--muted)}
  @media(max-width:700px){#dlgCloud .cr{flex-wrap:wrap}#dlgCloud .cr .nm{flex-basis:100%}.doctab #cloudState{display:none}}`;
  document.head.appendChild(st);
  const mk = (id, label) => { const d = document.createElement('dialog'); d.id = id; d.setAttribute('aria-label', label); document.body.appendChild(d); d.addEventListener('keydown', (e) => e.stopPropagation()); return d; };
  const askDlg = mk('dlgAsk', 'Question'), win = mk('dlgCloud', 'Jobs and files in the cloud');
  // buttons: [value, label, primary]; with input: resolves { v, text }
  function ask(title, html, buttons, input) {
    return new Promise((res) => {
      askDlg.innerHTML = `<form class="dlg" method="dialog"><h2>${esc(title)}</h2><div>${html}</div>${input ? `<label>${esc(input.label)}<input type="text" id="askIn" maxlength="180" value="${esc(input.value)}" autocomplete="off"></label><p class="hint" id="askMsg" role="alert" style="margin:0;color:var(--bad)"></p>` : ''}
        <div class="opts">${buttons.map(([v, l, p]) => `<button type="${p ? 'submit' : 'button'}" data-v="${v}" class="${p ? 'pri' : ''}">${esc(l)}</button>`).join('')}<button type="button" class="ghost" data-v="">Cancel</button></div></form>`;
      let out = null; const inp = $('askIn');
      const go = (v) => { const text = inp ? inp.value.trim() : ''; if (v && input && input.check && v === buttons[0][0]) { const m = input.check(text); if (m) { $('askMsg').textContent = m; inp.focus(); return; } } out = v ? { v, text } : null; askDlg.close(); };
      askDlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); go(buttons.find((b) => b[2])[0]); });
      askDlg.querySelectorAll('[data-v]').forEach((b) => { if (b.type !== 'submit') b.addEventListener('click', () => go(b.dataset.v)); });
      askDlg.onclose = () => res(out);
      askDlg.showModal(); if (inp) { inp.focus(); inp.select(); }
    });
  }

  /* ---------- one editor at a time ---------- */
  let lockFor = null, opening = false;
  const L = PL ? PL.create({
    app: 'cnc', lang: () => 'en',
    edit: () => { ro = null; show(); if (!opening) newest(); },
    view: (who) => { ro = who || {}; show(); },
    copy: () => { ro = null; if (!opening) saveCopy(); },
    leave: () => { ro = null; if (!opening) { lockFor = null; CNC.blank(); openWindow('job'); } }
  }) : null;
  function lock() { // the job on screen changed (opened, Undo, new job): take the new one, let go of the old one
    if (!L || opening) return; const id = links[jid()] && W.signedIn() ? jid() : null; if (id === lockFor) return;
    lockFor = id; ro = null; if (id) L.open(id, S().job.name || ''); else L.close();
  }
  // this browser may hold an older version than the cloud (saved meanwhile on another computer)
  async function newest() {
    const id = jid(), l = links[id]; if (!l || !W.signedIn()) return;
    try {
      const m = await meta(id); if (!m || m.deleted || m.rev === l.rev || jid() !== id || busy) return;
      if (l.sig !== sig()) { toast(`${m.by_name || 'Someone'} saved a newer version of this job ${when(m.updated_at)}. You'll be asked what to do when you save`); return; }
      const row = (await get(`id=eq.${encodeURIComponent(id)}&select=id,name,rev,data`))[0]; if (!row || jid() !== id || links[id].sig !== sig()) return;
      apply(row); toast(`Loaded the newer version, saved by ${m.by_name || '?'} ${when(m.updated_at)}`);
    } catch (e) { /* no connection: go on with the copy in this browser */ }
  }
  function apply(row) { CNC.loadJob({ ...row.data, job: { ...row.data.job, name: row.name } }, { jid: row.id }); setLink(row.id, row.rev, sig()); show(); }

  /* ---------- save ---------- */
  const nameTaken = async (name, not) => (await get(`kind=eq.job&deleted=is.false&name=eq.${encodeURIComponent(name)}&select=id,by_name,updated_at`)).find((r) => r.id !== not);
  async function askName(title, value) {
    let v = value;
    for (let note = ''; ;) {
      const a = await ask(title, note, [['save', 'Save to cloud', 1], ['dl', 'Download to this computer instead']], { label: 'Job name', value: v, check: (t) => (t ? '' : 'Type a name') });
      if (!a) return null; if (a.v === 'dl') { CNC.downloadJob(); return null; }
      const t = await nameTaken(a.text, jid()); if (!t) return a.text;
      v = a.text; note = `<p class="hint" style="margin:0;color:var(--bad)">There is already a job called <b>${esc(a.text)}</b> (${esc(t.by_name || '?')}, ${when(t.updated_at)}). Use another name.</p>`;
    }
  }
  async function save() {
    if (busy) return;
    if (ro) { toast('View only: make a copy or take over editing in the bar at the bottom'); return; }
    if (empty()) { toast('Nothing to save yet — draw or import something first'); return; }
    try { if (!(await signIn())) return; } catch (e) { failed(e, 'Not signed in'); return; }
    try {
      const l = links[jid()];
      if (!l) { const n = S().job.name && S().job.name !== 'New job' ? S().job.name : ''; const name = await askName('Save the job to the cloud', n); if (!name) return; if (name !== S().job.name) { S().job.name = name; CNC.changed({ now: true }); } }
      await write(l ? l.rev : 0);
    } catch (e) { failed(e, 'Not saved'); }
  }
  // rev 0 = a new row
  async function write(rev) {
    const id = jid(), o = payload(), sg = sig(), name = String(o.job.name || 'Job').slice(0, 200); busy = true; show(); let r = null;
    try {
      if (rev) r = (await patch(id, rev, { name, info: infoOf(o), data: o, deleted: false }))[0];
      else { try { r = (await post({ id, kind: 'job', name, info: infoOf(o), data: o }))[0]; } catch (e) { if (e.status !== 409) throw e; } }
    } finally { busy = false; show(); }
    if (!r) return conflict(id);
    setLink(id, r.rev, sg); show(); lock(); toast(`Saved to the cloud: ${name}`);
  }
  async function conflict(id) {
    const m = await meta(id);
    if (!m) { delete links[id]; return write(0); }
    const gone = m.deleted, who = `<b>${esc(m.by_name || '?')}</b> ${gone ? 'deleted this job' : 'saved a newer version of this job'} ${when(m.updated_at)}.`;
    const a = await ask(gone ? 'This job was deleted from the cloud' : 'There is a newer version in the cloud', `<p style="margin:0">${who}</p>`,
      gone ? [['mine', 'Put it back with my version', 1], ['copy', 'Save mine as a new job']] : [['copy', 'Save mine as a copy', 1], ['open', 'Open the newer version (Undo brings mine back)'], ['mine', 'Replace it with mine']]);
    if (!a || jid() !== id) return;
    if (a.v === 'mine') return write(m.rev);
    if (a.v === 'copy') return saveCopy();
    const row = (await get(`id=eq.${encodeURIComponent(id)}&select=id,name,rev,data`))[0]; if (row) apply(row);
  }
  async function saveCopy() {
    if (empty()) return;
    try {
      if (!(await signIn())) return;
      const old = jid(), n = await askName('Save as a copy', `${S().job.name || 'Job'} copy`); if (!n || jid() !== old) { lockFor = undefined; lock(); return; }
      ro = null; S().job.jid = newId(); S().job.name = n; CNC.changed({ now: true }); await write(0);
    } catch (e) { failed(e, 'Not saved'); }
  }

  /* ---------- exported files and stack sheets ---------- */
  // list: [{ kind:'nc'|'dxf', name, text }] — the same file of the same job is replaced
  async function saveFiles(list) {
    if (!list.length) return false;
    try {
      if (!(await signIn())) return false;
      const job = jid(), jn = S().job.name || 'Job';
      const have = await get(`job_id=eq.${encodeURIComponent(job)}&kind=in.(nc,dxf)&deleted=is.false&select=id,kind,name`);
      for (const f of list) {
        const name = f.name.slice(0, 200), info = { size: f.text.length }, h = have.find((x) => x.kind === f.kind && x.name === name);
        if (h) { if (!(await patch(h.id, 0, { body: f.text, info, job_name: jn })).length) throw new Error('not written'); }
        else await post({ id: newId().replace('job-', 'file-'), kind: f.kind, name, job_id: job, job_name: jn, info, body: f.text });
      }
      toast(list.length === 1 ? `Saved to the cloud: ${list[0].name}` : `${list.length} files saved to the cloud`); return true;
    } catch (e) { failed(e, 'Not saved'); return false; }
  }
  // jobs: [{ job, vecs, tps }] — one cloud job per sheet; sheets saved before from the same job are replaced
  async function saveSheets(jobs) {
    try {
      if (!(await signIn())) return;
      const from = jid(), old = await get(`kind=eq.job&job_id=eq.${encodeURIComponent(from)}&deleted=is.false&select=id,name,rev,by_name,updated_at`);
      if (old.length) {
        const locks = L ? (await L.list()).filter((x) => old.some((o) => o.id === x.project)) : [];
        const a = await ask('Replace the sheets in the cloud?', `<p style="margin:0">${old.length} sheet${old.length === 1 ? '' : 's'} of this job ${old.length === 1 ? 'is' : 'are'} already in the cloud (${esc(old[0].by_name || '?')}, ${when(old[0].updated_at)}).${locks.length ? ` <b>${esc(locks[0].name)}</b> has one open right now.` : ''}</p>`, [['yes', `Replace with ${jobs.length} new sheet${jobs.length === 1 ? '' : 's'}`, 1]]);
        if (!a) return;
      }
      for (const j of jobs) {
        const { jid: _, ...job } = j.job, used = new Set(j.tps.flatMap((t) => [t.toolId, t.p && t.p.roughId])), o = { app: 'cnc-studio', v: 1, job, vecs: j.vecs, tps: j.tps, dims: [], bodies: [], tools: S().tools.filter((t) => used.has(t.id)) };
        await post({ id: newId(), kind: 'job', name: job.name.slice(0, 200), job_id: from, job_name: S().job.name || 'Job', info: infoOf(o), data: o });
      }
      for (const o of old) await patch(o.id, 0, { deleted: true });   // the old ones go only after the new ones are in
      toast(`${jobs.length} sheet${jobs.length === 1 ? '' : 's'} saved to the cloud — open them with File › Open Job`);
    } catch (e) { failed(e, 'Not all sheets were saved'); }
  }

  /* ---------- the window: jobs and files ---------- */
  let tab = 'job', rows = null, locks = {}, q = '', err = '', sure = null, reqN = 0;
  async function openWindow(t) {
    if (!(await signIn())) { if (t !== 'nc') $('jobFile').click(); return; }
    tab = t || 'job'; q = ''; sure = null; frame(); if (!win.open) win.showModal(); load();
  }
  async function load() {
    const n = ++reqN; rows = null; err = ''; list();
    try {
      const [r, l] = await Promise.all([get(`kind=${tab === 'job' ? 'eq.job' : 'in.(nc,dxf)'}&deleted=is.false&select=id,kind,name,job_id,job_name,info,rev,updated_at,by_name&order=updated_at.desc&limit=1000`), L && tab === 'job' ? L.list() : []]);
      if (n !== reqN) return; rows = r; locks = {}; l.forEach((x) => { if (!(x.self && x.project === L.current)) locks[x.project] = x; });
    } catch (e) { if (n !== reqN) return; console.warn('cloud', e); err = e.status === 403 ? 'Your account can\'t use the CNC Studio cloud.' : 'The cloud can\'t be reached right now.'; }
    list();
  }
  function frame() {
    win.innerHTML = `<div class="cw"><header><h2>Cloud</h2><div class="seg"><button data-ct="job" aria-pressed="${tab === 'job'}">Jobs</button><button data-ct="nc" aria-pressed="${tab !== 'job'}">Exported files</button></div><span style="flex:1"></span><button class="sm" data-cx>Close</button></header>
      <div class="cbar"><input type="text" id="cloudQ" placeholder="${tab === 'job' ? 'Search jobs by name or person' : 'Search files by name, job or person'}" aria-label="Search" value="${esc(q)}" autocomplete="off"></div>
      <div class="clist" id="cloudList" aria-live="polite"></div>
      <footer><button data-cpc>Open a file from this computer…</button><span style="flex:1"></span><span class="hint" id="cloudMe" style="margin:0"></span></footer></div>`;
    W.me().then((m) => { const el = $('cloudMe'); if (el && m) el.textContent = `Signed in: ${m.display_name}`; });
  }
  const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1e3)) + ' kB');
  function list() {
    const el = $('cloudList'); if (!el) return;
    if (err) { el.innerHTML = `<div class="msg">${esc(err)}<br><br><button data-cre>Try again</button></div>`; return; }
    if (!rows) { el.innerHTML = '<div class="msg">Loading…</div>'; return; }
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), r = rows.filter((x) => { const s = `${x.name} ${x.job_name || ''} ${x.by_name || ''}`.toLowerCase(); return w.every((k) => s.includes(k)); });
    if (!r.length) { el.innerHTML = `<div class="msg">${rows.length ? 'Nothing matches the search.' : tab === 'job' ? 'No jobs in the cloud yet. Press Save in a job to put it here.' : 'No files yet. In Export, press “To cloud” next to a file.'}</div>`; return; }
    el.innerHTML = r.map((x) => {
      const i = x.info || {}, lk = locks[x.id], here = x.id === jid(), del = `<button class="ghost" data-cdel="${esc(x.id)}" aria-label="Delete ${esc(x.name)}" ${lk ? 'disabled title="Open right now"' : ''}>Delete</button>`;
      if (x.gone) return `<div class="cr"><div class="nm"><b style="opacity:.6">${esc(x.name)}</b><small>Deleted</small></div><button data-cback="${esc(x.id)}">Undo</button></div>`;
      const act = sure === x.id ? `<span>Delete for everyone?</span><button data-cyes="${esc(x.id)}" style="color:var(--bad)">Delete</button><button data-cno>Keep</button>` : `<button class="pri" ${x.kind === 'job' ? 'data-copen' : 'data-cget'}="${esc(x.id)}">${x.kind === 'job' ? 'Open' : 'Download'}</button>${del}`;
      return `<div class="cr"><div class="nm"><b>${esc(x.name)}${here ? '<span class="lk">open here</span>' : ''}${lk ? `<span class="lk">🔒 ${esc(lk.self ? 'open in another window' : lk.name)}</span>` : ''}</b><small>${esc(x.by_name || '?')} · ${when(x.updated_at)}${x.kind === 'job' ? ` · ${i.W}×${i.H}×${i.T} mm · ${i.tps} toolpath${i.tps === 1 ? '' : 's'}` : ` · ${kb(i.size)}`}${x.job_name && x.job_name !== x.name ? ` · from ${esc(x.job_name)}` : ''}</small></div>${act}</div>`;
    }).join('');
  }
  async function openJob(id, name) {
    if (id === jid() && links[id] && !unsaved()) { win.close(); return; }
    if (unsaved() && !confirm('The job on screen has changes that are not in the cloud. Open another one? Undo brings it back.')) return;
    opening = true; let mode = 'edit';
    try {
      const row = (await get(`id=eq.${encodeURIComponent(id)}&deleted=is.false&select=id,name,rev,data`))[0];
      if (!row) { toast('This job is no longer in the cloud'); load(); return; }
      win.close();
      if (L) mode = await L.open(id, name);
      if (mode === 'leave') { win.showModal(); return; }
      // the last editor may have saved while the question was open
      const now = mode === 'edit' ? (await get(`id=eq.${encodeURIComponent(id)}&select=id,name,rev,data`))[0] || row : row;
      apply(now); lockFor = mode === 'copy' ? null : id;
      if (mode !== 'view') ro = null;
      toast(`${row.name} opened`);
    } catch (e) { failed(e, 'Not opened'); } finally { opening = false; if (mode === 'leave') { lockFor = undefined; lock(); } show(); }
    if (mode === 'copy') saveCopy();
  }
  win.addEventListener('input', (e) => { if (e.target.id === 'cloudQ') { q = e.target.value; list(); } });
  win.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, row = (id) => rows.find((x) => x.id === id);
    if ('cx' in d) return win.close();
    if (d.ct) { tab = d.ct; sure = null; q = ''; frame(); load(); return; }
    if ('cre' in d) return load();
    if ('cpc' in d) { win.close(); $('jobFile').click(); return; }
    if (d.copen) return openJob(d.copen, row(d.copen).name);
    if (d.cget) { b.disabled = true; try { const f = (await get(`id=eq.${encodeURIComponent(d.cget)}&select=name,body`))[0]; if (f) await CNC.saveFile(f.name, f.body); } catch (x) { failed(x, 'Not downloaded'); } b.disabled = false; return; }
    if (d.cdel) { sure = d.cdel; return list(); }
    if ('cno' in d) { sure = null; return list(); }
    if (d.cyes || d.cback) {
      const id = d.cyes || d.cback, x = row(id); sure = null; b.disabled = true;
      try { const r = (await patch(id, x.rev, { deleted: !!d.cyes }, 'rev'))[0]; if (!r) { toast('It was changed meanwhile — the list is refreshed'); return load(); } x.rev = r.rev; x.gone = !!d.cyes; if (links[id]) { if (d.cyes) delete links[id]; keepLinks(); show(); lock(); } } catch (y) { failed(y, 'Not changed'); }
      list();
    }
  });

  /* ---------- wiring ---------- */
  window.CNCCLOUD = { save, saveCopy, saveFiles, saveSheets, open: openWindow, newId, touched() { show(); lock(); }, get state() { return state; } };
  W.onChange(() => { lockFor = undefined; show(); lock(); });
  if (!S().job.jid) { jid(); CNC.persist(); } show(); lock();
})();
