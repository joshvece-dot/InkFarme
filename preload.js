/* Exposes the same shape as the Claude desktop bridge the studio already understands,
   plus a projects API: projects are files in the folder you choose (never app storage). */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (!r || !r.ok) throw new Error(r ? r.err : 'Failed'); return r.v; };
const toPlain = d => (typeof d === 'string' ? d : d instanceof Uint8Array ? d : new Uint8Array(d));

contextBridge.exposeInMainWorld('inkframeDesktop', {
  standalone: true,
  fs: {
    mkdir: (p, o) => call('fs:mkdir', p, o),
    writeFile: (p, data, enc) => call('fs:writeFile', p, toPlain(data), enc),
    readFile: (p, enc) => call('fs:readFile', p, enc),
    readdir: p => call('fs:readdir', p),
    stat: p => call('fs:stat', p),
    exists: p => call('fs:exists', p),
    reveal: p => call('fs:reveal', p)
  },
  saveAs: (name, data) => call('dialog:saveAs', name, toPlain(data)),
  projects: {
    dir: () => call('proj:dir'),
    chooseDir: () => call('proj:chooseDir'),
    list: () => call('proj:list'),
    save: o => call('proj:save', o),
    writeNew: (name, text) => call('proj:writeNew', name, text),
    open: p => call('proj:open', p),
    reveal: p => call('proj:reveal', p),
    forget: p => call('proj:forget', p),
    rename: (p, name) => call('proj:rename', p, name),
    trash: p => call('proj:trash', p)
  },
  permissions: { state: async () => 'granted', request: async names => Object.fromEntries((names || []).map(n => [n, 'granted'])) },
  app: { dock: { setIcon: async () => { } } },
  install: { state: async () => 'installed', request: async () => 'installed' }
});

/* macOS: with no menu accelerators, ⌘C/⌘V/⌘X in text fields need running directly.
   Outside text fields the studio handles ⌘C/⌘X itself; ⌘V needs the native paste so the page gets its paste event
   (that is how images from other apps arrive). */
if (process.platform === 'darwin') {
  const editable = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  window.addEventListener('keydown', e => {
    if (!e.metaKey || e.ctrlKey || e.altKey || !editable(e.target)) return;
    const cmd = { c: 'copy', x: 'cut', v: 'paste', a: 'selectAll', z: e.shiftKey ? 'redo' : 'undo' }[e.key.toLowerCase()];
    if (cmd) { e.stopImmediatePropagation(); e.preventDefault(); ipcRenderer.invoke('edit', cmd); }
  }, true);
  window.addEventListener('keydown', e => {
    if (e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'v' && !editable(e.target) && !e.defaultPrevented) ipcRenderer.invoke('edit', 'paste');
  });
}
