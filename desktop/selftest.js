// DB_SELFTEST=1 only (never in the shipped app: not in build.files): screenshots + the link rules, then quit
const { app, BrowserWindow, Menu } = require('electron');
const fs = require('fs');
module.exports = function () {
  const out = process.env.DB_SELFTEST_OUT || '/tmp/claude-0/tls'; const log = []; const _p = log.push.bind(log); log.push = (x) => { _p(x); fs.writeFileSync(out + '/selftest.txt', log.join('\n')); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (w, n) => { const img = await w.webContents.capturePage(); fs.writeFileSync(out + '/' + n + '.png', img.toPNG()); };
  app.whenReady().then(async () => {
    await wait(4500);
    const w = BrowserWindow.getAllWindows()[0];
    log.push('start: ' + w.webContents.getURL() + ' | ' + w.getTitle());
    await shot(w, 'w1');
    log.push('menu: ' + Menu.getApplicationMenu().items.map((i) => i.label).join(', '));
    const n0 = BrowserWindow.getAllWindows().length;
    await w.webContents.executeJavaScript(`(function(){var a=document.querySelector('a[href*="/offer/"]'); if(a){a.click(); return 'clicked tile'} window.open('https://app.dedesbaldai.lt/offer/','_blank','noopener'); return 'opened like a tile'})()`).then((r) => log.push('tile: ' + r));
    await wait(3500);
    const ws = BrowserWindow.getAllWindows(); log.push('windows: ' + n0 + ' -> ' + ws.length + ' ' + ws.map((x) => x.webContents.getURL()).join(' ; '));
    const nw = ws.find((x) => x !== w); if (nw) await shot(nw, 'w2');
    await w.webContents.executeJavaScript(`location.href='https://example.com/'`).catch(() => {}); await wait(1500);
    log.push('outside link → window stays at: ' + w.webContents.getURL());
    const p = await w.webContents.executeJavaScript(`(function(){var x=window.open('','_blank','width=460,height=300'); if(!x) return 'blocked'; x.document.write('<h1>Spausdinti</h1>'); return 'print window ok'})()`).catch((e) => 'err ' + e.message);
    log.push('print-style window: ' + p); await wait(800);
    await w.webContents.loadURL('https://app.dedesbaldai.lt:444/').catch(() => {}); await wait(2500);
    log.push('no connection → ' + w.webContents.getURL().replace(/\?.*/, '')); await shot(w, 'w3');
    fs.writeFileSync(out + '/selftest.txt', log.join('\n')); app.exit(0);
  });
};
