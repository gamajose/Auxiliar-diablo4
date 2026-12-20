'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('d4', {
  getState: () => ipcRenderer.invoke('state:get'),
  getDbMeta: () => ipcRenderer.invoke('db:meta'),
  importBuild: (url) => ipcRenderer.invoke('build:import', url),
  reimportBuild: (id) => ipcRenderer.invoke('build:reimport', id),
  selectBuild: (id) => ipcRenderer.invoke('build:select', id),
  removeBuild: (id) => ipcRenderer.invoke('build:remove', id),
  selectVariant: (idx) => ipcRenderer.invoke('variant:select', idx),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  clearEquipped: (slot) => ipcRenderer.invoke('equipped:clear', slot),
  evaluateEquipped: (slot) => ipcRenderer.invoke('equipped:evaluate', slot),
  removeHistory: (id) => ipcRenderer.invoke('history:remove', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  evaluateHistory: (id, againstId) => ipcRenderer.invoke('history:evaluate', { id, againstId }),
  scanNow: () => ipcRenderer.invoke('scan:now'),
  lastScan: () => ipcRenderer.invoke('diag:last'),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  openLink: (url) => ipcRenderer.invoke('link:open', url),
  openHub: (tab) => ipcRenderer.send('window:hub', tab || null),
  toggleOverlay: () => ipcRenderer.send('window:toggleOverlay'),
  setLocked: (locked) => ipcRenderer.send('overlay:lock', Boolean(locked)),
  hidePopup: () => ipcRenderer.send('popup:hide'),
  popupHeight: (h) => ipcRenderer.send('popup:height', h),
  testSound: (verdict) => ipcRenderer.send('sound:test', verdict),
  devScanFixture: (name) => ipcRenderer.invoke('dev:scanFixture', name),
  devWindows: () => ipcRenderer.invoke('dev:windows'),

  onState: (cb) => ipcRenderer.on('state:update', (_e, s) => cb(s)),
  onScanResult: (cb) => ipcRenderer.on('scan:result', (_e, r) => cb(r)),
  onPopup: (cb) => ipcRenderer.on('popup:show', (_e, p) => cb(p)),
  onSound: (cb) => ipcRenderer.on('sound:play', (_e, p) => cb(p)),
  onDiag: (cb) => ipcRenderer.on('diag:scan', (_e, d) => cb(d)),
  onHubTab: (cb) => ipcRenderer.on('hub:tab', (_e, t) => cb(t))
});
