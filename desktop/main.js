/* Dėdės Baldai — desktop app (macOS, Windows)
   A window onto https://app.dedesbaldai.lt: the hub and every app in it, with no address bar.
   · app.dedesbaldai.lt opens inside the app; a hub tile (a new tab in the browser) opens as its own window
   · anything else (OneDrive, e-mail, Supabase dashboard, other sites) opens in the normal browser
   · sign-ins are kept between launches (the app's own browser profile)
   · camera (scanning), notifications, clipboard and full screen are allowed for app.dedesbaldai.lt only
   · no connection → a page that says so and tries again
   The apps themselves are the web pages: they update on the site, the desktop app needs no update for that. */
'use strict';
const { app, BrowserWindow, Menu, shell, session, nativeTheme, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const HOME = 'https://app.dedesbaldai.lt/';
const HOST = 'app.dedesbaldai.lt';
const BG = '#e6e8e3';
const IS_MAC = process.platform === 'darwin';

app.setName('Dėdės Baldai');
if (process.env.DB_SELFTEST) { try { require('./selftest.js')(); } catch (e) {} }
if (!app.requestSingleInstanceLock()) { app.quit(); }

/* ---------------------------------------------------------------- where links go */
const inApp = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === HOST; } catch (e) { return false; }
};
const blankish = (u) => !u || u === 'about:blank' || u.startsWith('blob:') || u.startsWith('data:');
const openOutside = (u) => {
  try { const x = new URL(u); if (['https:', 'http:', 'mailto:', 'tel:'].includes(x.protocol)) shell.openExternal(u); } catch (e) {}
};

/* ---------------------------------------------------------------- window size, remembered */
const STATE = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(STATE(), 'utf8')); } catch (e) { return {}; } }
function saveState(win) {
  try { if (win.isDestroyed() || win.isMinimized()) return; const b = win.getNormalBounds(); fs.writeFileSync(STATE(), JSON.stringify({ ...b, max: win.isMaximized() })); } catch (e) {}
}

/* ---------------------------------------------------------------- windows */
const OFFLINE = path.join(__dirname, 'offline.html');
function makeWindow(url, opts) {
  const first = !opts || !opts.child;
  const st = first ? loadState() : {};
  const win = new BrowserWindow({
    width: st.width || 1440, height: st.height || 920, x: st.x, y: st.y,
    minWidth: 760, minHeight: 520,
    title: 'Dėdės Baldai', backgroundColor: BG, show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: !IS_MAC,   // Windows: Alt shows the menu
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  if (first && st.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show(); }, 4000);
  if (first) { let t; const keep = () => { clearTimeout(t); t = setTimeout(() => saveState(win), 400); }; win.on('resize', keep); win.on('move', keep); win.on('close', () => saveState(win)); }
  wire(win);
  if (url) win.loadURL(url);
  return win;
}

function wire(win) {
  const wc = win.webContents;
  // links inside app.dedesbaldai.lt stay in this window; everything else goes to the browser
  wc.on('will-navigate', (e, u) => { if (!inApp(u) && !u.startsWith('file:')) { e.preventDefault(); openOutside(u); } });
  wc.on('will-redirect', (e, u) => { if (!inApp(u) && !u.startsWith('file:') && !u.includes('.supabase.co')) { e.preventDefault(); openOutside(u); } });
  // new tabs: an app → its own window; print/PDF windows the apps write into → a window too; other sites → browser
  wc.setWindowOpenHandler(({ url, features }) => {
    if (inApp(url)) return { action: 'allow', overrideBrowserWindowOptions: winOpts(features) };
    if (blankish(url)) return { action: 'allow', overrideBrowserWindowOptions: winOpts(features, true) };
    openOutside(url); return { action: 'deny' };
  });
  wc.on('did-create-window', (child) => { wire(child); child.once('ready-to-show', () => child.show()); setTimeout(() => { if (!child.isDestroyed() && !child.isVisible()) child.show(); }, 1500); });
  // no connection: the offline page, which tries again by itself
  wc.on('did-fail-load', (e, code, desc, u, isMain) => {
    if (!isMain || code === -3 /* aborted */ || !inApp(u)) return;
    wc.loadFile(OFFLINE, { query: { u } });
  });
  // the page title, with the app name
  wc.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t && !/^Dėdės Baldai$/.test(t) ? t : 'Dėdės Baldai'); });
}
function winOpts(features, small) {
  const o = { backgroundColor: BG, show: false, icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: !IS_MAC,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } };
  const w = /width=(\d+)/.exec(features || ''), h = /height=(\d+)/.exec(features || '');
  if (w) o.width = +w[1]; else o.width = small ? 1100 : 1440;
  if (h) o.height = +h[1]; else o.height = small ? 820 : 920;
  return o;
}

/* ---------------------------------------------------------------- permissions: our site only */
function permissions() {
  const ok = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock']);
  const allowed = (wc, perm, origin) => ok.has(perm) && (inApp(origin || (wc && wc.getURL()) || ''));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed(wc, perm, details && (details.requestingUrl || details.securityOrigin))));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed(wc, perm, origin));
  // let the pages know they run in the desktop app, if they ever need to
  session.defaultSession.setUserAgent(session.defaultSession.getUserAgent().replace(/Electron\/\S+\s?/, '') + ' DedesBaldaiDesktop/' + app.getVersion());
}

/* ---------------------------------------------------------------- menu (Lithuanian) */
function focused() { return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]; }
function menu() {
  const go = (f) => () => { const w = focused(); if (w) f(w.webContents, w); };
  const tpl = [];
  if (IS_MAC) tpl.push({ label: 'Dėdės Baldai', submenu: [
    { role: 'about', label: 'Apie Dėdės Baldai' }, { type: 'separator' },
    { role: 'hide', label: 'Slėpti Dėdės Baldai' }, { role: 'hideOthers', label: 'Slėpti kitas' }, { role: 'unhide', label: 'Rodyti visas' },
    { type: 'separator' }, { role: 'quit', label: 'Išeiti iš Dėdės Baldai' }] });
  tpl.push({ label: 'Failas', submenu: [
    { label: 'Naujas langas', accelerator: 'CmdOrCtrl+N', click: () => makeWindow(HOME, { child: true }) },
    { label: 'Spausdinti…', accelerator: 'CmdOrCtrl+P', click: go((wc) => wc.print()) },
    { type: 'separator' },
    IS_MAC ? { role: 'close', label: 'Uždaryti langą' } : { role: 'quit', label: 'Išeiti' }] });
  tpl.push({ label: 'Taisyti', submenu: [
    { role: 'undo', label: 'Atšaukti' }, { role: 'redo', label: 'Grąžinti' }, { type: 'separator' },
    { role: 'cut', label: 'Iškirpti' }, { role: 'copy', label: 'Kopijuoti' }, { role: 'paste', label: 'Įklijuoti' },
    { role: 'selectAll', label: 'Pažymėti viską' }] });
  tpl.push({ label: 'Rodinys', submenu: [
    { label: 'Centras', accelerator: 'CmdOrCtrl+Shift+H', click: go((wc) => wc.loadURL(HOME)) },
    { label: 'Atgal', accelerator: IS_MAC ? 'Cmd+[' : 'Alt+Left', click: go((wc) => { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }) },
    { label: 'Pirmyn', accelerator: IS_MAC ? 'Cmd+]' : 'Alt+Right', click: go((wc) => { if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }) },
    { type: 'separator' },
    { label: 'Perkrauti', accelerator: 'CmdOrCtrl+R', click: go((wc) => wc.reload()) },
    { label: 'Perkrauti be atminties', accelerator: 'CmdOrCtrl+Shift+R', click: go((wc) => wc.reloadIgnoringCache()) },
    { type: 'separator' },
    { role: 'resetZoom', label: 'Tikras dydis' }, { role: 'zoomIn', label: 'Didinti' }, { role: 'zoomOut', label: 'Mažinti' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: 'Visas ekranas' },
    { label: 'Kūrėjo įrankiai', accelerator: IS_MAC ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', click: go((wc) => wc.toggleDevTools()) }] });
  tpl.push({ label: 'Langas', submenu: IS_MAC
    ? [{ role: 'minimize', label: 'Sumažinti' }, { role: 'zoom', label: 'Išdidinti' }, { type: 'separator' }, { role: 'front', label: 'Visi langai į priekį' }]
    : [{ role: 'minimize', label: 'Sumažinti' }, { role: 'close', label: 'Uždaryti' }] });
  tpl.push({ label: 'Pagalba', submenu: [
    { label: 'Atidaryti naršyklėje', click: go((wc) => { const u = wc.getURL(); openOutside(inApp(u) ? u : HOME); }) },
    { label: 'Išvalyti prisijungimą ir atmintį…', click: async () => {
      const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Išvalyti', 'Atšaukti'], defaultId: 1, cancelId: 1,
        message: 'Išvalyti šios programos prisijungimą ir atmintį?', detail: 'Reikės vėl prisijungti. Duomenys debesyje lieka.' });
      if (r.response === 0) { await session.defaultSession.clearStorageData(); await session.defaultSession.clearCache(); BrowserWindow.getAllWindows().forEach((w) => w.webContents.loadURL(HOME)); }
    } },
    { label: 'Versija ' + app.getVersion(), enabled: false }] });
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

/* ---------------------------------------------------------------- start */
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  permissions(); menu();
  makeWindow(HOME);
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) makeWindow(HOME); });
});
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
// any web contents made anywhere (dev tools aside) follow the same rules
app.on('web-contents-created', (e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});
