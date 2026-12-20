'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  shell,
  screen,
  protocol,
  net,
  clipboard
} = require('electron');

const { getGameDb } = require('../core/game-db');
const { BuildStore } = require('../core/build-store');
const { parseScan } = require('../core/tooltip-parser');
const { evaluateItem, VERDICT_RANK } = require('../core/item-evaluator');
const { importMaxroll, isMaxrollInput } = require('../core/maxroll-importer');
const { convertMobalyticsState, isMobalyticsUrl, MOBALYTICS_CAPTURE_SCRIPT } = require('../core/mobalytics-importer');
const { SLOT_ORDER } = require('../core/build-model');
const { WinHelper } = require('./win-helper');

const DEV = process.env.D4HUD_DEV === '1';
const DEV_NO_PROTECT = DEV && process.env.D4HUD_NO_PROTECT === '1';

const ICON_HOSTS = {
  mx: (id) => `https://assets-ng.maxroll.gg/d4-tools/images/webp/${id}.webp`
};

let db;
let store;
let helper;
let overlayWin = null;
let popupWin = null;
let hubWin = null;
let scanTimer = null;
let iconDir = '';
let diagDir = '';

const scanner = {
  busy: false,
  lastCursor: { x: -1, y: -1 },
  restSince: 0,
  scannedThisRest: false,
  retry: 0,
  lastHash: '',
  popupRect: null, // tooltip rect (physical px) the popup belongs to
  lastD4: null,
  lastScan: null,
  lastResult: null
};

// ---------------------------------------------------------------------------
// Icon cache: d4icon://mx/<id> -> Maxroll CDN, kept on disk.
// ---------------------------------------------------------------------------
protocol.registerSchemesAsPrivileged([
  { scheme: 'd4icon', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

function registerIconProtocol() {
  protocol.handle('d4icon', async (request) => {
    const u = new URL(request.url);
    const host = u.hostname;
    const id = u.pathname.replace(/^\/+/, '').replace(/[^\w.-]/g, '');
    const remote = ICON_HOSTS[host] ? ICON_HOSTS[host](id) : null;
    if (!remote || !id) return new Response('', { status: 404 });
    const file = path.join(iconDir, `${host}-${id}.webp`);
    try {
      if (fs.existsSync(file)) {
        return new Response(fs.readFileSync(file), { headers: { 'content-type': 'image/webp' } });
      }
      const res = await net.fetch(remote);
      if (!res.ok) return new Response('', { status: res.status });
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFile(file, buf, () => {});
      return new Response(buf, { headers: { 'content-type': 'image/webp' } });
    } catch (_) {
      return new Response('', { status: 502 });
    }
  });
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
function equippedEvaluations() {
  const variant = store.getActiveVariant();
  const out = {};
  if (!variant) return out;
  for (const [slot, e] of Object.entries(store.getEquipped())) {
    const ev = evaluateItem(e.item, variant);
    out[slot] = { verdict: ev.verdict, score: ev.score };
  }
  return out;
}

function getFullState() {
  const build = store.getActiveBuild();
  return {
    builds: store.listBuilds(),
    build,
    variantIndex: store.getActiveVariantIndex(),
    settings: store.getSettings(),
    equipped: store.getEquipped(),
    equippedEval: equippedEvaluations(),
    history: store.getHistory().slice(0, 200),
    slotOrder: SLOT_ORDER,
    scanner: { active: Boolean(scanner.lastD4), lastResult: scanner.lastResult }
  };
}

function broadcast(channel, payload) {
  for (const w of [overlayWin, popupWin, hubWin]) {
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function pushState() {
  broadcast('state:update', getFullState());
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------
function isPointOnAnyDisplay(x, y) {
  return screen.getAllDisplays().some((d) => {
    const b = d.bounds;
    return x >= b.x - 50 && x <= b.x + b.width - 40 && y >= b.y - 10 && y <= b.y + b.height - 30;
  });
}

const OVERLAY_SIZE = { width: 420, height: 56 };

function createOverlayWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const saved = store.getSettings().overlayBounds;
  const ok = saved && isPointOnAnyDisplay(saved.x, saved.y);
  overlayWin = new BrowserWindow({
    ...OVERLAY_SIZE,
    x: ok ? saved.x : wa.x + 18,
    y: ok ? saved.y : wa.y + 14,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    title: 'D4 HUD',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (!DEV_NO_PROTECT) overlayWin.setContentProtection(true); // keeps the HUD out of our own OCR captures
  overlayWin.loadFile(path.join(__dirname, '../renderer/overlay.html'));
  overlayWin.on('moved', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const b = overlayWin.getBounds();
    store.updateSettings({ overlayBounds: { x: b.x, y: b.y } });
  });
  overlayWin.on('closed', () => {
    overlayWin = null;
  });
}

const POPUP_SIZE = { width: 340, height: 520 };

function createPopupWindow() {
  popupWin = new BrowserWindow({
    ...POPUP_SIZE,
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    title: 'D4 HUD Item',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  popupWin.setAlwaysOnTop(true, 'screen-saver');
  popupWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  popupWin.setIgnoreMouseEvents(true);
  if (!DEV_NO_PROTECT) popupWin.setContentProtection(true);
  popupWin.loadFile(path.join(__dirname, '../renderer/popup.html'));
  popupWin.on('closed', () => {
    popupWin = null;
  });
}

function createHubWindow(tab) {
  if (hubWin && !hubWin.isDestroyed()) {
    hubWin.show();
    hubWin.focus();
    if (tab) hubWin.webContents.send('hub:tab', tab);
    return;
  }
  hubWin = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0b0907',
    autoHideMenuBar: true,
    title: 'D4 Build HUD',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  hubWin.loadFile(path.join(__dirname, '../renderer/hub.html'));
  if (tab) hubWin.webContents.once('did-finish-load', () => hubWin && hubWin.webContents.send('hub:tab', tab));
  hubWin.on('closed', () => {
    hubWin = null;
  });
}

function setOverlayLock(locked) {
  store.updateSettings({ locked });
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(false);
  pushState();
}

function toggleOverlay() {
  if (!overlayWin || overlayWin.isDestroyed()) {
    createOverlayWindow();
    return;
  }
  if (overlayWin.isVisible()) overlayWin.hide();
  else {
    overlayWin.showInactive();
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
  }
}

/** Physical-pixel rect (OCR space) -> DIP rect (window space). */
function toDip(rect) {
  if (process.platform !== 'win32' || typeof screen.screenToDipRect !== 'function') return rect;
  const r = screen.screenToDipRect(null, { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.w), height: Math.round(rect.h) });
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}

function toPhysical(b) {
  if (process.platform !== 'win32' || typeof screen.dipToScreenRect !== 'function') return { x: b.x, y: b.y, w: b.width, h: b.height };
  const r = screen.dipToScreenRect(null, b);
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}

/** Puts the card beside the tooltips, on the side with room, top-aligned with the hovered item. */
function placePopup(hoveredRect, allRects) {
  if (!popupWin || popupWin.isDestroyed()) return;
  const union = toDip(allRects.reduce((u, r) => {
    const x0 = Math.min(u.x, r.x);
    const y0 = Math.min(u.y, r.y);
    return { x: x0, y: y0, w: Math.max(u.x + u.w, r.x + r.w) - x0, h: Math.max(u.y + u.h, r.y + r.h) - y0 };
  }, hoveredRect));
  const hov = toDip(hoveredRect);
  const display = screen.getDisplayNearestPoint({ x: Math.round(hov.x + hov.w / 2), y: Math.round(hov.y + 10) });
  const b = display.bounds;
  const pad = 14;
  const { width: W, height: H } = POPUP_SIZE;

  const roomRight = b.x + b.width - (union.x + union.w);
  const roomLeft = union.x - b.x;
  let x;
  if (roomRight >= W + pad * 2) x = union.x + union.w + pad;
  else if (roomLeft >= W + pad * 2) x = union.x - W - pad;
  else x = hov.x + hov.w + pad; // overlap the far tooltip rather than the hovered one
  let y = hov.y - 30;
  x = Math.max(b.x + pad, Math.min(x, b.x + b.width - W - pad));
  y = Math.max(b.y + pad, Math.min(y, b.y + b.height - H - pad));
  popupWin.setBounds({ x: Math.round(x), y: Math.round(y), width: W, height: H });
}

function showPopup(payload, hoveredRect, allRects) {
  if (!popupWin || popupWin.isDestroyed()) createPopupWindow();
  placePopup(hoveredRect, allRects);
  popupWin.webContents.send('popup:show', payload);
  if (!popupWin.isVisible()) popupWin.showInactive();
  popupWin.setAlwaysOnTop(true, 'screen-saver');
  scanner.popupRect = hoveredRect;
}

function hidePopup() {
  scanner.popupRect = null;
  if (popupWin && !popupWin.isDestroyed() && popupWin.isVisible()) popupWin.hide();
}

// ---------------------------------------------------------------------------
// Scanner: OCR the game when the cursor rests (hover), evaluate, alert.
// ---------------------------------------------------------------------------
function ourWindowRects() {
  // Overlay and card are always on top; the hub only covers the game while it has focus.
  return [overlayWin, popupWin, hubWin && hubWin.isFocused() ? hubWin : null]
    .filter((w) => w && !w.isDestroyed() && w.isVisible())
    .map((w) => toPhysical(w.getBounds()));
}

function scanRegionFor(fg) {
  const r = fg && fg.rect;
  if (r && r.w >= 640 && r.h >= 480) return r;
  const p = screen.getPrimaryDisplay();
  return toPhysical(p.bounds);
}

function playAlert(verdict) {
  const s = store.getSettings();
  if (!s.soundEnabled) return;
  if ((VERDICT_RANK[verdict] || 0) < (VERDICT_RANK[s.alertMin] || 3)) return;
  const target = overlayWin && !overlayWin.isDestroyed() ? overlayWin : popupWin;
  if (target && !target.isDestroyed()) target.webContents.send('sound:play', { verdict, volume: s.volume });
}

async function runScan(fg, source = 'auto') {
  if (scanner.busy) return null;
  scanner.busy = true;
  try {
    const settings = store.getSettings();
    const region = scanRegionFor(fg);
    const savePath = source === 'manual' ? path.join(diagDir, 'last-scan.png') : null;
    const scan = await helper.scan(region, { scale: settings.ocrScale || 1, savePath });
    if (!scan) return null;
    return handleScan(scan, fg, source, region, savePath);
  } finally {
    scanner.busy = false;
  }
}

/** OCR result -> tooltips -> evaluation -> card, sound, history, equipped capture. */
function handleScan(scan, fg, source, region, savePath = null, excludeRects = ourWindowRects()) {
  const settings = store.getSettings();
  const cursor = fg ? fg.cursor : null;
  const parsed = parseScan(scan, db, { cursor, excludeRects });
  scanner.lastScan = {
    at: Date.now(),
    source,
    ms: scan.ms,
    ocrMs: scan.ocrMs,
    lang: scan.lang,
    region,
    cursor,
    lines: scan.lines.slice(0, 400),
    tooltips: parsed.tooltips,
    image: savePath && fs.existsSync(savePath) ? `file://${savePath.replace(/\\/g, '/')}?t=${Date.now()}` : null
  };
  if (hubWin && !hubWin.isDestroyed()) hubWin.webContents.send('diag:scan', scanner.lastScan);

  const variant = store.getActiveVariant();
  // Save every equipped tooltip we see (comparison panel or character screen).
  for (const eq of parsed.tooltips.filter((t) => t.equipped)) {
    const evEq = evaluateItem(eq, variant);
    if (evEq.slot) store.saveEquipped(pickEquippedSlot(eq, evEq.slot, variant), eq);
  }

  const item = parsed.hovered;
  if (!item) {
    if (source === 'auto' && scanner.retry < 1) {
      scanner.retry += 1;
      scanner.scannedThisRest = false;
      scanner.restSince = Date.now() - Math.max(0, (settings.restMs || 200) - 220);
    } else if (source === 'auto') {
      hidePopup();
    }
    return parsed;
  }
  scanner.retry = 0;

  const sameFamilyEquipped = parsed.equipped.find((e) => e.family === item.family) || null;
  const firstEval = evaluateItem(item, variant);
  const equipped = item.equipped ? null : sameFamilyEquipped || (firstEval.slot ? store.getEquippedItem(firstEval.slot) : null);
  const ev = equipped ? evaluateItem(item, variant, { equipped }) : firstEval;

  const isNewItem = item.hash !== scanner.lastHash;
  scanner.lastHash = item.hash;
  const payload = {
    item,
    eval: ev,
    equippedUsed: Boolean(equipped),
    equippedFromScreen: Boolean(sameFamilyEquipped),
    build: variant ? { name: store.getActiveBuild().name, variant: variant.name } : null,
    settings: { showTrash: settings.popupShowTrash }
  };
  scanner.lastResult = { at: Date.now(), name: item.name, verdict: ev.verdict, score: ev.score, slotLabel: ev.slotLabel, rarity: item.rarity };

  if (!item.equipped) {
    const { isNew } = store.addHistory(item, ev);
    if ((isNew || source === 'manual') && isNewItem) playAlert(ev.verdict);
    else if (source === 'manual') playAlert(ev.verdict);
  }

  const showCard = settings.popupEnabled && (ev.verdict !== 'trash' || settings.popupShowTrash || source === 'manual');
  if (showCard) showPopup(payload, item.rect, parsed.tooltips.map((t) => t.rect));
  else hidePopup();

  broadcast('scan:result', scanner.lastResult);
  pushState();
  return parsed;
}

/** Rings: keep each saved ring in its own slot (same name -> same slot, else the emptier one). */
function pickEquippedSlot(item, slot, variant) {
  if (item.family !== 'ring' || !variant) return slot;
  const eq = store.getEquipped();
  for (const s of ['ring1', 'ring2']) {
    if (eq[s] && eq[s].item && eq[s].item.name === item.name) return s;
  }
  if (!eq.ring1) return 'ring1';
  if (!eq.ring2) return 'ring2';
  return eq.ring1.at <= eq.ring2.at ? 'ring1' : 'ring2';
}

async function scannerTick() {
  if (scanner.busy || !helper) return;
  const fg = await helper.foreground();
  if (!fg) return;
  if (!fg.isD4) {
    if (!fg.isSelf && !scanner.devHold) {
      scanner.lastD4 = null;
      hidePopup();
    }
    return;
  }
  scanner.lastD4 = fg;
  const settings = store.getSettings();
  if (!settings.scanEnabled) return;

  const c = fg.cursor;
  const moved = Math.hypot(c.x - scanner.lastCursor.x, c.y - scanner.lastCursor.y) > 6;
  const now = Date.now();
  if (moved) {
    scanner.lastCursor = c;
    scanner.restSince = now;
    scanner.scannedThisRest = false;
    scanner.retry = 0;
    // The card stays until the next scan (after the cursor rests) replaces or hides it.
    return;
  }
  if (!scanner.scannedThisRest && now - scanner.restSince >= (settings.restMs || 200)) {
    scanner.scannedThisRest = true;
    await runScan(fg, 'auto');
  }
}

function startScanner() {
  scanTimer = setInterval(() => {
    scannerTick().catch(() => {});
  }, 90);
}

async function scanNow() {
  const fg = (await helper.foreground()) || scanner.lastD4;
  return runScan(fg && fg.isD4 ? fg : scanner.lastD4 || fg, 'manual');
}

// ---------------------------------------------------------------------------
// Build import
// ---------------------------------------------------------------------------
function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function importMobalytics(url) {
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await win.loadURL(url).catch(() => {});
    for (let i = 0; i < 50 && !win.isDestroyed(); i++) {
      const json = await win.webContents.executeJavaScript(MOBALYTICS_CAPTURE_SCRIPT).catch(() => '');
      if (json) return convertMobalyticsState(json, db, { sourceUrl: url });
      await waitMs(400);
    }
    throw new Error('Página sem dados da build');
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

async function importBuild(input) {
  const url = String(input || '').trim();
  if (!url) return { ok: false, error: 'Link vazio' };
  try {
    let build;
    if (isMobalyticsUrl(url)) build = await importMobalytics(url);
    else if (isMaxrollInput(url)) build = await importMaxroll(url, db);
    else return { ok: false, error: 'Link não suportado' };
    store.upsertBuild(build);
    pushState();
    return { ok: true, build: { id: build.id, name: build.name, variants: build.variants.length } };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle('state:get', () => getFullState());
  ipcMain.handle('db:meta', () => ({
    classes: db.classes,
    version: db.data.version
  }));
  ipcMain.handle('build:import', (_e, url) => importBuild(url));
  ipcMain.handle('build:reimport', async (_e, id) => {
    const b = store.state.builds.find((x) => x.id === id);
    return b ? importBuild(b.url) : { ok: false, error: 'Build não encontrada' };
  });
  ipcMain.handle('build:select', (_e, id) => {
    store.setActiveBuild(id);
    pushState();
    return { ok: true };
  });
  ipcMain.handle('build:remove', (_e, id) => {
    store.removeBuild(id);
    pushState();
    return { ok: true };
  });
  ipcMain.handle('variant:select', (_e, idx) => {
    store.setActiveVariant(idx);
    pushState();
    return { ok: true };
  });
  ipcMain.handle('settings:update', (_e, patch) => {
    store.updateSettings(patch || {});
    pushState();
    return { ok: true };
  });
  ipcMain.handle('equipped:clear', (_e, slot) => {
    store.clearEquipped(slot || null);
    pushState();
    return { ok: true };
  });
  ipcMain.handle('history:remove', (_e, id) => {
    store.removeHistory(id);
    pushState();
    return { ok: true };
  });
  ipcMain.handle('history:clear', () => {
    store.clearHistory();
    pushState();
    return { ok: true };
  });
  ipcMain.handle('history:evaluate', (_e, { id, againstId } = {}) => {
    const h = store.getHistory();
    const a = h.find((x) => x.id === id);
    if (!a) return null;
    const variant = store.getActiveVariant();
    const b = againstId ? h.find((x) => x.id === againstId) : null;
    const against = b ? b.item : null;
    return evaluateItem(a.item, variant, against ? { equipped: against } : {});
  });
  ipcMain.handle('equipped:evaluate', (_e, slot) => {
    const it = store.getEquippedItem(slot);
    return it ? evaluateItem(it, store.getActiveVariant()) : null;
  });
  ipcMain.handle('scan:now', async () => {
    const parsed = await scanNow();
    return { ok: Boolean(parsed), tooltips: parsed ? parsed.tooltips.length : 0 };
  });
  ipcMain.handle('diag:last', () => scanner.lastScan);
  ipcMain.handle('clipboard:read', () => clipboard.readText());
  ipcMain.handle('link:open', (_e, url) => {
    if (/^https:\/\/(www\.)?(maxroll\.gg|mobalytics\.gg)\//i.test(String(url || ''))) shell.openExternal(url);
    return { ok: true };
  });
  if (DEV) {
    // Feeds a recorded OCR scan through the real pipeline (card, sound, history).
    ipcMain.handle('dev:scanFixture', (_e, name) => {
      const file = path.join(__dirname, '../../tests/fixtures', path.basename(String(name || 'scan-boots-compare.json')));
      const scan = JSON.parse(fs.readFileSync(file, 'utf8'));
      const fg = { cursor: { x: 900, y: 300 }, rect: { x: 0, y: 0, w: 1920, h: 1080 } };
      scanner.devHold = true; // keep the card on screen although the game is not in front
      const parsed = handleScan(scan, fg, 'manual', fg.rect, null, []);
      return { ok: Boolean(parsed && parsed.hovered) };
    });
  }
  if (DEV) {
    ipcMain.handle('dev:windows', () =>
      Object.fromEntries(Object.entries({ overlayWin, popupWin, hubWin }).map(([k, w]) => [k, w && !w.isDestroyed() ? { visible: w.isVisible(), bounds: w.getBounds(), top: w.isAlwaysOnTop() } : null]))
    );
  }
  ipcMain.on('window:hub', (_e, tab) => createHubWindow(tab));
  ipcMain.on('window:toggleOverlay', () => toggleOverlay());
  ipcMain.on('overlay:lock', (_e, locked) => setOverlayLock(Boolean(locked)));
  ipcMain.on('popup:hide', () => hidePopup());
  ipcMain.on('popup:height', (_e, h) => {
    if (!popupWin || popupWin.isDestroyed()) return;
    const b = popupWin.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    const height = Math.max(120, Math.min(Math.round(Number(h) || POPUP_SIZE.height), area.height - 28));
    const y = Math.min(b.y, area.y + area.height - height - 14);
    popupWin.setBounds({ x: b.x, y, width: b.width, height });
  });
  ipcMain.on('sound:test', (_e, verdict) => {
    const s = store.getSettings();
    const target = overlayWin && !overlayWin.isDestroyed() ? overlayWin : hubWin;
    if (target) target.webContents.send('sound:play', { verdict, volume: s.volume });
  });
}

// ---------------------------------------------------------------------------
app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'd4-build-hud');
  iconDir = path.join(dataDir, 'icons');
  diagDir = path.join(dataDir, 'diag');
  fs.mkdirSync(iconDir, { recursive: true });
  fs.mkdirSync(diagDir, { recursive: true });

  db = getGameDb();
  store = new BuildStore(dataDir);
  helper = new WinHelper();
  helper.start();

  registerIconProtocol();
  registerIpc();
  createOverlayWindow();
  createPopupWindow();
  createHubWindow(store.getActiveBuild() ? null : 'import');
  startScanner();

  globalShortcut.register('Alt+D', () => {
    scanNow().catch(() => {});
  });
  globalShortcut.register('Alt+H', () => toggleOverlay());
  globalShortcut.register('Alt+M', () => {
    store.updateSettings({ soundEnabled: !store.getSettings().soundEnabled });
    pushState();
  });
  globalShortcut.register('Alt+S', () => {
    store.updateSettings({ scanEnabled: !store.getSettings().scanEnabled });
    if (!store.getSettings().scanEnabled) hidePopup();
    pushState();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (scanTimer) clearInterval(scanTimer);
  if (helper) helper.stop();
  if (store) store.flush();
});

app.on('window-all-closed', () => app.quit());

