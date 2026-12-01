/* Inkframe Studio — desktop shell.
   Loads the studio from app/index.html and gives it a small, fenced file bridge:
   it can only read and write inside Documents/Inkframe. */
'use strict';
const { app, BrowserWindow, ipcMain, Menu, shell, dialog } = require('electron');
const path = require('path');
const fsp = require('fs/promises');
const fs = require('fs');

const isMac = process.platform === 'darwin';
const ROOT = () => path.join(app.getPath('documents'), 'Inkframe');

/* "~/Documents/Inkframe/x" (the path style the studio uses) -> absolute path, refused outside the Inkframe folder */
function resolveSafe(p) {
  if (typeof p !== 'string' || !p) throw new Error('No path given');
  let abs;
  if (p === '~' || p.startsWith('~/')) {
    const rest = p.slice(2);
    abs = rest.startsWith('Documents/') || rest === 'Documents'
      ? path.join(app.getPath('documents'), rest.replace(/^Documents\/?/, ''))
      : path.join(app.getPath('home'), rest);
  } else abs = path.resolve(p);
  abs = path.normalize(abs);
  const root = ROOT();
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('Inkframe only reads and writes inside Documents/Inkframe');
  return abs;
}

/* ---------- window state ---------- */
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return { width: 1440, height: 900 }; } }
function saveState(win) {
  try { const b = win.getNormalBounds(); fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch (e) { }
}

let win = null;
function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width || 1440, height: st.height || 900,
    minWidth: 900, minHeight: 600,
    title: 'Inkframe Studio',
    backgroundColor: '#17181b',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => saveState(win));
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  /* keep the studio in its window: web links open in the browser, nothing else navigates */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https:\/\//i.test(url)) shell.openExternal(url); }
  });
  /* downloads (fallback saves) get a normal Save dialog */
  win.webContents.session.on('will-download', (e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('documents'), 'Inkframe', item.getFilename()) });
  });
}

/* ---------- file bridge ---------- */
const wrap = fn => async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (err) { return { ok: false, err: String(err && err.message || err) }; } };
ipcMain.handle('fs:mkdir', wrap(async p => { await fsp.mkdir(resolveSafe(p), { recursive: true }); }));
ipcMain.handle('fs:writeFile', wrap(async (p, data, enc) => {
  const abs = resolveSafe(p); await fsp.mkdir(path.dirname(abs), { recursive: true });
  const tmp = abs + '.saving';
  await fsp.writeFile(tmp, typeof data === 'string' ? data : Buffer.from(data), typeof data === 'string' ? (enc || 'utf8') : undefined);
  await fsp.rename(tmp, abs); // never leave a half-written project behind
}));
ipcMain.handle('fs:readFile', wrap(async (p, enc) => { const b = await fsp.readFile(resolveSafe(p)); return enc ? b.toString(enc) : new Uint8Array(b); }));
ipcMain.handle('fs:readdir', wrap(async p => (await fsp.readdir(resolveSafe(p), { withFileTypes: true })).map(d => ({ name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory() }))));
ipcMain.handle('fs:stat', wrap(async p => { const s = await fsp.stat(resolveSafe(p)); return { size: s.size, mtimeMs: s.mtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory() }; }));
ipcMain.handle('fs:exists', wrap(async p => { try { await fsp.access(resolveSafe(p)); return true; } catch (e) { if (/only reads and writes/.test(e.message)) throw e; return false; } }));
ipcMain.handle('fs:reveal', wrap(async p => { const abs = resolveSafe(p || '~/Documents/Inkframe'); await fsp.mkdir(fs.existsSync(abs) && fs.statSync(abs).isFile() ? path.dirname(abs) : abs, { recursive: true }); if (fs.existsSync(abs) && fs.statSync(abs).isFile()) shell.showItemInFolder(abs); else await shell.openPath(abs); }));
/* macOS needs a menu for Cmd+C/V in text fields; the studio keeps its own shortcuts, so this runs the command directly */
ipcMain.handle('edit', (_e, cmd) => { const wc = win && win.webContents; if (wc && ['copy', 'cut', 'paste', 'selectAll', 'undo', 'redo'].includes(cmd)) wc[cmd](); });

/* ---------- menu ----------
   Shortcuts are shown but not registered, so every key still reaches the studio (Ctrl/Cmd+Z, S, O, E…). */
function buildMenu() {
  const noKey = (label, accelerator, click) => ({ label, accelerator, registerAccelerator: false, click });
  const t = [];
  if (isMac) t.push({ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] });
  t.push({ label: 'File', submenu: [
    { label: 'Show Inkframe folder', click: () => { fs.mkdirSync(ROOT(), { recursive: true }); shell.openPath(ROOT()); } },
    { type: 'separator' },
    isMac ? { role: 'close' } : { role: 'quit' }
  ] });
  t.push({ label: 'View', submenu: [
    { role: 'togglefullscreen' },
    noKey('Actual size', 'CmdOrCtrl+Shift+0', () => win && win.webContents.setZoomFactor(1)),
    { type: 'separator' },
    { label: 'Developer tools', click: () => win && win.webContents.toggleDevTools() }
  ] });
  t.push({ label: 'Help', submenu: [
    { label: 'About Inkframe Studio', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Inkframe Studio', message: 'Inkframe Studio ' + app.getVersion(), detail: 'Projects save to Documents/Inkframe and exports to Documents/Inkframe/Exports.' }) }
  ] });
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAboutPanelOptions && app.setAboutPanelOptions({ applicationName: 'Inkframe Studio', applicationVersion: app.getVersion() });
    buildMenu(); createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}
module.exports = { resolveSafe }; // for tests
