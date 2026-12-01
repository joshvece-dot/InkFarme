/* Exposes the same shape as the Claude desktop bridge the studio already understands,
   so saving goes straight to Documents/Inkframe. */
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
