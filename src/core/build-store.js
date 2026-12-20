'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  scanEnabled: true,
  soundEnabled: true,
  volume: 0.6,
  alertMin: 'good', // lowest verdict that plays a sound
  popupEnabled: true,
  popupShowTrash: true,
  ocrScale: 1,
  restMs: 200,
  locked: true,
  overlayBounds: null
};

const MAX_HISTORY = 300;

/** Local JSON persistence: builds, active variant, settings, captured equipped items and drop history. */
class BuildStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'store.json');
    fs.mkdirSync(dir, { recursive: true });
    this.state = this._load();
    this._saveTimer = null;
  }

  _load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        builds: Array.isArray(raw.builds) ? raw.builds : [],
        activeBuildId: raw.activeBuildId || null,
        activeVariants: raw.activeVariants || {},
        settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
        equipped: raw.equipped || {},
        history: Array.isArray(raw.history) ? raw.history : []
      };
    } catch (_) {
      return { builds: [], activeBuildId: null, activeVariants: {}, settings: { ...DEFAULT_SETTINGS }, equipped: {}, history: [] };
    }
  }

  save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 250);
  }

  flush() {
    clearTimeout(this._saveTimer);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.file);
  }

  // --- builds ---
  listBuilds() {
    return this.state.builds.map((b) => ({
      id: b.id,
      name: b.name,
      source: b.source,
      url: b.url,
      cls: b.cls,
      className: b.className,
      importedAt: b.importedAt,
      variants: b.variants.map((v) => v.name)
    }));
  }

  upsertBuild(build) {
    const i = this.state.builds.findIndex((b) => b.id === build.id);
    if (i >= 0) this.state.builds[i] = build;
    else this.state.builds.unshift(build);
    this.state.activeBuildId = build.id;
    if (this.state.activeVariants[build.id] === undefined) this.state.activeVariants[build.id] = build.defaultVariant || 0;
    this.save();
  }

  removeBuild(id) {
    this.state.builds = this.state.builds.filter((b) => b.id !== id);
    delete this.state.activeVariants[id];
    if (this.state.activeBuildId === id) this.state.activeBuildId = this.state.builds[0] ? this.state.builds[0].id : null;
    this.save();
  }

  setActiveBuild(id) {
    if (this.state.builds.some((b) => b.id === id)) {
      this.state.activeBuildId = id;
      this.save();
    }
  }

  getActiveBuild() {
    return this.state.builds.find((b) => b.id === this.state.activeBuildId) || this.state.builds[0] || null;
  }

  getActiveVariantIndex() {
    const b = this.getActiveBuild();
    if (!b) return 0;
    const idx = Number(this.state.activeVariants[b.id] ?? b.defaultVariant ?? 0);
    return Math.max(0, Math.min(b.variants.length - 1, idx));
  }

  setActiveVariant(idx) {
    const b = this.getActiveBuild();
    if (!b) return;
    this.state.activeVariants[b.id] = Math.max(0, Math.min(b.variants.length - 1, Number(idx) || 0));
    this.save();
  }

  getActiveVariant() {
    const b = this.getActiveBuild();
    return b ? b.variants[this.getActiveVariantIndex()] : null;
  }

  // --- settings ---
  getSettings() {
    return this.state.settings;
  }

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...(patch || {}) };
    this.save();
    return this.state.settings;
  }

  // --- equipped items (captured from "EQUIPADO" tooltips) ---
  getEquipped() {
    return this.state.equipped;
  }

  getEquippedItem(slot) {
    const e = this.state.equipped[slot];
    return e ? e.item : null;
  }

  saveEquipped(slot, item) {
    if (!slot || !item) return;
    this.state.equipped[slot] = { at: Date.now(), item: slimItem(item) };
    this.save();
  }

  clearEquipped(slot) {
    if (slot) delete this.state.equipped[slot];
    else this.state.equipped = {};
    this.save();
  }

  // --- drop history ---
  getHistory() {
    return this.state.history;
  }

  /** Adds a drop; the same item (hash) seen again within 90 s only refreshes the entry. */
  addHistory(item, evaluation) {
    const now = Date.now();
    const h = this.state.history;
    const existing = h.findIndex((x) => x.item.hash === item.hash && now - x.at < 90000);
    const entry = { id: `${now}-${item.hash}`, at: now, item: slimItem(item), eval: slimEval(evaluation) };
    if (existing >= 0) {
      entry.id = h[existing].id;
      h.splice(existing, 1);
    }
    h.unshift(entry);
    if (h.length > MAX_HISTORY) h.length = MAX_HISTORY;
    this.save();
    return { entry, isNew: existing < 0 };
  }

  removeHistory(id) {
    this.state.history = this.state.history.filter((x) => x.id !== id);
    this.save();
  }

  clearHistory() {
    this.state.history = [];
    this.save();
  }
}

function slimItem(item) {
  const { unknownLines, ...rest } = item;
  return { ...rest, unknownLines: (unknownLines || []).slice(0, 4) };
}

function slimEval(ev) {
  if (!ev) return null;
  return {
    verdict: ev.verdict,
    score: ev.score,
    slot: ev.slot,
    slotLabel: ev.slotLabel,
    tags: ev.tags,
    aspect: ev.aspect,
    unique: ev.unique,
    set: ev.set,
    best: ev.best,
    compare: ev.compare
  };
}

module.exports = { BuildStore, DEFAULT_SETTINGS };
