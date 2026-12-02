/* Inkframe Studio — desktop shell.
   Loads the studio from app/index.html and gives it a small, fenced file bridge:
   it can only read and write inside Documents/Inkframe, plus projects in the folder you choose or files you pick. */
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

/* ---------- updates ----------
   Each GitHub Release made by the workflow carries studio.html (the studio) and manifest.json ({ version, shell }).
   A newer studio is downloaded and used on the next start; if the desktop shell itself changed (shell number),
   the matching installer is downloaded and opened instead. */
const PKG = require('./package.json');
const SHELL = (PKG.inkframe && PKG.inkframe.shell) || 1, REPO = PKG.inkframe && PKG.inkframe.updateRepo;
const studioDir = () => path.join(app.getPath('userData'), 'studio');
const verNum = v => String(v || '0').replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
/* the version written inside a studio file itself (what its footer shows) — trusted over any label */
const verCache = new Map();
function htmlVersion(file) {
  try { const st = fs.statSync(file), k = file + '|' + st.mtimeMs; if (verCache.has(k)) return verCache.get(k);
    const m = /APP_VERSION = '([0-9.]+)'/.exec(fs.readFileSync(file, 'utf8')); const v = m ? m[1] : null; verCache.set(k, v); return v; } catch (e) { return null; }
}
const bundledStudio = () => path.join(__dirname, 'app', 'index.html'), downloadedStudio = () => path.join(studioDir(), 'index.html');
/* run whichever studio is newer: the one inside the app, or one downloaded by an update */
function studioPath() { const d = downloadedStudio(), dv = htmlVersion(d), bv = htmlVersion(bundledStudio()) || app.getVersion(); return dv && newer(dv, bv) ? d : bundledStudio(); }
const currentVersion = () => htmlVersion(studioPath()) || app.getVersion();
async function ghJSON(url) { const r = await fetch(url, { headers: { 'User-Agent': 'Inkframe-Studio', Accept: 'application/vnd.github+json' } }); if (!r.ok) throw new Error(r.status === 404 ? 'No releases found — the repository may be private or has no releases yet' : 'GitHub said ' + r.status); return r.json(); }
async function download(url, dest) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Inkframe-Studio', Accept: 'application/octet-stream' } }); if (!r.ok) throw new Error('Download failed (' + r.status + ')');
  const total = +r.headers.get('content-length') || 0, tmp = dest + '.part', out = fs.createWriteStream(tmp), reader = r.body.getReader(); let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; got += value.length; if (!out.write(Buffer.from(value))) await new Promise(res => out.once('drain', res)); if (total && win) win.setProgressBar(got / total); }
  await new Promise((res, rej) => out.end(err => err ? rej(err) : res())); if (win) win.setProgressBar(-1); await fsp.rename(tmp, dest); return dest;
}
let checking = false;
async function checkForUpdates(manual) {
  if (checking) return; if (!REPO) { if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Updates aren’t set up for this build', detail: 'Build the app with the GitHub workflow to turn on update checks.' }); return; }
  checking = true;
  try {
    const rel = await ghJSON(`https://api.github.com/repos/${REPO}/releases/latest`), assets = rel.assets || [];
    const ver = String(rel.tag_name || '').replace(/^v/, ''), mf = assets.find(a => a.name === 'manifest.json');
    const man = mf ? await (await fetch(mf.browser_download_url, { headers: { 'User-Agent': 'Inkframe-Studio' } })).json() : { version: ver, shell: SHELL };
    if (!newer(man.version || ver, currentVersion())) { if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Inkframe Studio is up to date', detail: 'You have version ' + currentVersion() + '.' }); return; }
    if ((man.shell || 1) > SHELL) { /* the desktop app itself changed: get the installer for this computer */
      const ext = process.platform === 'darwin' ? '.dmg' : process.platform === 'win32' ? '.exe' : '.AppImage';
      const a = assets.find(x => x.name.endsWith(ext)) || (process.platform === 'darwin' ? assets.find(x => x.name.endsWith('.zip') && /mac/i.test(x.name) && (process.arch === 'arm64') === /arm64/i.test(x.name)) : null); // Mac builds from GitHub are .zip files
      if (!a) return;
      const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Download and open', 'Later'], defaultId: 0, cancelId: 1, message: `Inkframe Studio ${man.version} is available`, detail: process.platform === 'darwin' ? 'This update includes a new app. It will download and open — if it’s a .zip, it unzips in Downloads; drag Inkframe Studio into Applications and choose Replace.' : 'This update includes a new installer. It will download and start; your projects are kept.' });
      if (response !== 0) return;
      const dest = await download(a.browser_download_url, path.join(app.getPath('downloads'), a.name));
      await shell.openPath(dest); if (process.platform === 'win32') setTimeout(() => app.quit(), 1500);
      return;
    }
    const st = assets.find(x => x.name === 'studio.html'); if (!st) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'This release has no studio file', detail: 'Run the GitHub workflow again so the release is complete.' }); return; }
    await fsp.mkdir(studioDir(), { recursive: true });
    const tmp = path.join(studioDir(), 'incoming.html'); await download(st.browser_download_url, tmp);
    const got = htmlVersion(tmp);
    if (!got || !newer(got, currentVersion())) { /* the release's studio file is not actually newer (e.g. app/index.html wasn't replaced before the build) */
      await fsp.rm(tmp, { force: true });
      if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'The update on GitHub is incomplete', detail: `Release ${man.version || ver} contains studio version ${got || 'unknown'}, so there is nothing newer to install. Upload the new index.html into the app folder of the repository and run the workflow again.` });
      return;
    }
    await fsp.rename(tmp, downloadedStudio()); await fsp.rm(path.join(studioDir(), 'version.txt'), { force: true });
    const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1, message: `Inkframe Studio ${got} is ready`, detail: 'Restart to use it. Save your work first — nothing saves automatically. (If you choose Later, it starts next time.)' });
    if (response === 0) { app.relaunch(); app.exit(0); }
  } catch (e) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Couldn’t check for updates', detail: String(e.message || e) }); }
  finally { checking = false; }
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
  /* unsaved changes: the studio asks to stay; confirm before closing or quitting */
  win.webContents.on('will-prevent-unload', e => {
    const c = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Cancel', 'Close without saving'], defaultId: 0, cancelId: 0, message: 'This project has unsaved changes', detail: `Choose Cancel, then save with ${isMac ? '⌘S' : 'Ctrl+S'} — or close without saving.` });
    if (c === 1) e.preventDefault(); // lets the window close
  });
  win.loadFile(studioPath());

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
/* exports: the system Save dialog chooses the name and folder; the app only writes where you picked */
const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
const getPref = k => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8'))[k]; } catch (e) { return undefined; } };
const setPref = (k, v) => { let o = {}; try { o = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch (e) { } o[k] = v; try { fs.mkdirSync(path.dirname(prefsFile()), { recursive: true }); fs.writeFileSync(prefsFile(), JSON.stringify(o)); } catch (e) { } };
ipcMain.handle('dialog:saveAs', wrap(async (name, data) => {
  const safe = String(name || 'inkframe-export').replace(/[\\/:*?"<>|]+/g, '').slice(0, 120) || 'inkframe-export', ext = path.extname(safe).slice(1).toLowerCase();
  let dir = getPref('exportDir'); if (!dir || !fs.existsSync(dir)) { dir = path.join(ROOT(), 'Exports'); fs.mkdirSync(dir, { recursive: true }); }
  const r = await dialog.showSaveDialog(win, { title: 'Save export', defaultPath: path.join(dir, safe), filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'All files', extensions: ['*'] }] : [] });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, typeof data === 'string' ? data : Buffer.from(data));
  setPref('exportDir', path.dirname(r.filePath));
  return r.filePath;
}));
/* ---------- projects: saved as files wherever you choose ----------
   The studio never keeps projects in app storage. It can read and write a project only inside your projects folder
   (default Documents/Inkframe, changeable) or a file you picked yourself in an Open or Save dialog. */
const projDir = () => { const d = getPref('projectsDir'); return d && fs.existsSync(d) ? d : ROOT(); };
const recentList = () => (getPref('recent') || []).filter(p => typeof p === 'string');
const picked = new Set(); // files chosen in a dialog
const inside = (abs, dir) => abs === dir || abs.startsWith(dir + path.sep);
function allowedProj(p) {
  const abs = path.resolve(String(p || ''));
  if (!/\.json$/i.test(abs)) throw new Error('Not an Inkframe project file');
  if (inside(abs, projDir()) || picked.has(abs) || recentList().includes(abs)) return abs;
  throw new Error('Open that file with File → Open first');
}
function addRecent(p) { picked.add(p); setPref('recent', [p, ...recentList().filter(x => x !== p)].slice(0, 20)); }
const projName = n => String(n || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/^\.+/, '').trim().slice(0, 100) || 'Untitled';
async function atomicWrite(abs, text) { await fsp.mkdir(path.dirname(abs), { recursive: true }); const tmp = abs + '.saving'; await fsp.writeFile(tmp, text, 'utf8'); await fsp.rename(tmp, abs); }
async function chooseProjectsDir() {
  const r = await dialog.showOpenDialog(win, { title: 'Choose where projects are saved', buttonLabel: 'Use this folder', defaultPath: projDir(), properties: ['openDirectory', 'createDirectory', 'promptToCreate'] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
  await fsp.mkdir(r.filePaths[0], { recursive: true }); setPref('projectsDir', r.filePaths[0]); return r.filePaths[0];
}
ipcMain.handle('proj:dir', wrap(async () => { const d = projDir(); await fsp.mkdir(d, { recursive: true }); return d; }));
ipcMain.handle('proj:chooseDir', wrap(chooseProjectsDir));
ipcMain.handle('proj:list', wrap(async () => {
  const d = projDir(); await fsp.mkdir(d, { recursive: true });
  const out = [], seen = new Set();
  for (const e of await fsp.readdir(d, { withFileTypes: true })) {
    if (!e.isFile() || !/\.json$/i.test(e.name) || /\.saving$/i.test(e.name)) continue;
    const abs = path.join(d, e.name); try { const s = await fsp.stat(abs); out.push({ path: abs, name: e.name, mtime: s.mtimeMs, here: true }); seen.add(abs); } catch (_) { }
  }
  for (const abs of recentList()) { if (seen.has(abs)) continue; try { const s = await fsp.stat(abs); out.push({ path: abs, name: path.basename(abs), mtime: s.mtimeMs, here: false }); } catch (_) { } }
  return { dir: d, items: out.sort((a, b) => b.mtime - a.mtime) };
}));
ipcMain.handle('proj:save', wrap(async o => {
  o = o || {}; let abs = null;
  if (o.path && !o.saveAs) { try { abs = allowedProj(o.path); } catch (e) { abs = null; } }
  if (!abs) {
    const r = await dialog.showSaveDialog(win, { title: o.saveAs ? 'Save a copy' : 'Save project', defaultPath: path.join(o.path && o.saveAs ? path.dirname(path.resolve(o.path)) : projDir(), projName(o.name) + '.inkframe.json'), filters: [{ name: 'Inkframe project', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null; abs = r.filePath;
  }
  await atomicWrite(abs, String(o.text || '')); addRecent(abs); return abs;
}));
ipcMain.handle('proj:writeNew', wrap(async (name, text) => {
  const d = projDir(), base = projName(name); let abs = path.join(d, base + '.inkframe.json'), n = 2;
  while (fs.existsSync(abs)) abs = path.join(d, `${base} ${n++}.inkframe.json`);
  await atomicWrite(abs, String(text || '')); addRecent(abs); return abs;
}));
ipcMain.handle('proj:open', wrap(async p => {
  let abs;
  if (p) abs = allowedProj(p);
  else {
    const r = await dialog.showOpenDialog(win, { title: 'Open project', defaultPath: projDir(), properties: ['openFile'], filters: [{ name: 'Inkframe project', extensions: ['json'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return null; abs = r.filePaths[0];
  }
  const text = await fsp.readFile(abs, 'utf8'); addRecent(abs); return { path: abs, text };
}));
ipcMain.handle('proj:reveal', wrap(async p => { if (p) shell.showItemInFolder(allowedProj(p)); else { const d = projDir(); await fsp.mkdir(d, { recursive: true }); await shell.openPath(d); } }));
ipcMain.handle('proj:rename', wrap(async (p, name) => {
  const abs = allowedProj(p), base = projName(name), dir = path.dirname(abs);
  let dest = path.join(dir, base + '.inkframe.json'), n = 2;
  while (dest !== abs && fs.existsSync(dest)) dest = path.join(dir, `${base} ${n++}.inkframe.json`);
  const text = await fsp.readFile(abs, 'utf8'); let out = text;
  try { const o = JSON.parse(text); o.name = String(name).slice(0, 60); out = JSON.stringify(o); } catch (e) { }
  await atomicWrite(dest, out); if (dest !== abs) await fsp.rm(abs, { force: true });
  setPref('recent', recentList().map(x => x === abs ? dest : x)); picked.delete(abs); picked.add(dest); return dest;
}));
ipcMain.handle('proj:trash', wrap(async p => { const abs = allowedProj(p); await shell.trashItem(abs); setPref('recent', recentList().filter(x => x !== abs)); picked.delete(abs); return true; }));
ipcMain.handle('proj:forget', wrap(async p => { setPref('recent', recentList().filter(x => x !== p)); }));
/* macOS needs a menu for Cmd+C/V in text fields; the studio keeps its own shortcuts, so this runs the command directly */
ipcMain.handle('edit', (_e, cmd) => { const wc = win && win.webContents; if (wc && ['copy', 'cut', 'paste', 'selectAll', 'undo', 'redo'].includes(cmd)) wc[cmd](); });

/* ---------- menu ----------
   Shortcuts are shown but not registered, so every key still reaches the studio (Ctrl/Cmd+Z, S, O, E…). */
function buildMenu() {
  const noKey = (label, accelerator, click) => ({ label, accelerator, registerAccelerator: false, click });
  const t = [];
  if (isMac) t.push({ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] });
  t.push({ label: 'File', submenu: [
    { label: 'Show projects folder', click: () => { const d = projDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } },
    { label: 'Choose projects folder…', click: async () => { if (await chooseProjectsDir() && win) win.webContents.executeJavaScript("typeof renderRecent === 'function' && !S.P && renderRecent()").catch(() => { }); } },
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
    { label: 'Check for updates…', click: () => checkForUpdates(true) },
    { label: 'About Inkframe Studio', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Inkframe Studio', message: 'Inkframe Studio ' + currentVersion(), detail: 'Projects save as files in ' + projDir() + ' (change it with File → Choose projects folder) or wherever you pick when saving.' }) }
  ] });
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAboutPanelOptions && app.setAboutPanelOptions({ applicationName: 'Inkframe Studio', applicationVersion: app.getVersion() });
    buildMenu(); createWindow();
    if (app.isPackaged) setTimeout(() => checkForUpdates(false), 6000); // quietly look for a newer version after start-up
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}
module.exports = { resolveSafe, checkForUpdates, studioPath, currentVersion, newer }; // for tests
