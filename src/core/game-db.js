'use strict';

const path = require('path');
const { canonicalKey, normalize, similarity } = require('./text-norm');

/** Tooltip type-line "type" (from the game's item types) -> HUD slot family. */
const TYPE_TO_FAMILY = {
  helm: 'helm',
  chest: 'chest',
  gloves: 'gloves',
  pants: 'pants',
  boots: 'boots',
  amulet: 'amulet',
  ring: 'ring',
  weapon: 'weapon',
  ranged: 'weapon',
  offhand: 'offhand',
  charm: 'charm',
  horadricseal: 'seal',
  rune: 'rune',
  sigil: 'sigil'
};

const RARITY_RANK = { Normal: 0, Magic: 1, Rare: 2, Legendary: 3, Set: 3, Unique: 4, Mythic: 5, MythicUnique: 5 };

class GameDb {
  constructor(data) {
    this.data = data;
    this.affixes = data.affixes;
    this.aspects = data.aspects;
    this.uniques = data.uniques;
    this.itemTypes = data.itemTypes;
    this.classes = data.classes;
    this.skills = data.skills;
    this.items = data.items;
    this.sets = data.sets || {};
    this.runes = data.runes || [];

    this.affixBySno = new Map();
    this.affixByName = new Map();
    this.affixByKey = new Map();
    for (const a of this.affixes) {
      for (const s of a.snos) if (!this.affixBySno.has(s)) this.affixBySno.set(s, a);
      for (const n of a.names) if (!this.affixByName.has(n)) this.affixByName.set(n, a);
      if (a.key && !this.affixByKey.has(a.key)) this.affixByKey.set(a.key, a);
      a.enKey = canonicalKey(a.en);
    }

    this.aspectBySno = new Map();
    for (const a of this.aspects) {
      for (const s of a.snos) this.aspectBySno.set(s, a);
      a.nameKey = canonicalKey(a.pt);
      a.enNameKey = canonicalKey(a.en);
      a.enKey = canonicalKey(a.enDesc);
    }

    this.uniqueBySno = new Map();
    this.uniqueByItem = new Map();
    for (const u of this.uniques) {
      for (const s of u.snos) this.uniqueBySno.set(s, u);
      for (const it of u.items) this.uniqueByItem.set(it, u);
      u.nameKey = canonicalKey(u.pt);
      u.enNameKey = canonicalKey(u.en);
    }

    this.itemTypeKeys = this.itemTypes
      .filter((t) => t.type && TYPE_TO_FAMILY[t.type])
      .map((t) => ({ ...t, ptKey: normalize(t.pt), enKey: normalize(t.en) }));

    // Talisman/charm item names (set pieces and unique charms) by canonical name
    this.namedItems = [];
    for (const [id, it] of Object.entries(this.items)) {
      if (it.pt) this.namedItems.push({ id, ...it, key: canonicalKey(it.pt) });
    }
  }

  static load(file = path.join(__dirname, 'data/d4-db.json')) {
    return new GameDb(require(file));
  }

  /** Same stat regardless of which internal group holds it ("de vida máxima" == "da vida máxima"). */
  affixKey(affix) {
    return affix ? affix.key : '';
  }

  /**
   * Best affix for an OCR line. Exact canonical key first, then fuzzy (Dice >= minScore).
   * Returns { affix, score } or null.
   */
  matchAffix(text, minScore = 0.84) {
    const key = canonicalKey(text);
    if (!key || key.length < 4) return null;
    const exact = this.affixByKey.get(key);
    if (exact) return { affix: exact, score: 1 };
    let best = null;
    let bestScore = 0;
    for (const a of this.affixes) {
      if (!a.key) continue;
      const lenRatio = Math.min(a.key.length, key.length) / Math.max(a.key.length, key.length);
      if (lenRatio < 0.6) continue;
      const s = Math.max(similarity(key, a.key), a.enKey ? similarity(key, a.enKey) : 0);
      if (s > bestScore) {
        bestScore = s;
        best = a;
      }
    }
    return best && bestScore >= minScore ? { affix: best, score: bestScore } : null;
  }

  /** Legendary power paragraph -> aspect (by description). */
  matchAspect(text, minScore = 0.72) {
    const key = canonicalKey(text);
    if (!key || key.length < 12) return null;
    let best = null;
    let bestScore = 0;
    for (const a of this.aspects) {
      const s = Math.max(similarity(key, a.key), a.enKey ? similarity(key, a.enKey) : 0);
      if (s > bestScore) {
        bestScore = s;
        best = a;
      }
    }
    return best && bestScore >= minScore ? { aspect: best, score: bestScore } : null;
  }

  /** Unique power paragraph -> unique (by description). */
  matchUniqueDesc(text, minScore = 0.72) {
    const key = canonicalKey(text);
    if (!key || key.length < 12) return null;
    let best = null;
    let bestScore = 0;
    for (const u of this.uniques) {
      const s = similarity(key, u.key);
      if (s > bestScore) {
        bestScore = s;
        best = u;
      }
    }
    return best && bestScore >= minScore ? { unique: best, score: bestScore } : null;
  }

  /** Item name line -> unique (by name). */
  matchUniqueName(text, minScore = 0.86) {
    const key = canonicalKey(text);
    if (!key || key.length < 4) return null;
    let best = null;
    let bestScore = 0;
    for (const u of this.uniques) {
      const s = Math.max(similarity(key, u.nameKey), u.enNameKey ? similarity(key, u.enNameKey) : 0);
      if (s > bestScore) {
        bestScore = s;
        best = u;
      }
    }
    return best && bestScore >= minScore ? { unique: best, score: bestScore } : null;
  }

  /** Item name line -> named talisman/charm/set piece. */
  matchNamedItem(text, minScore = 0.88) {
    const key = canonicalKey(text);
    if (!key || key.length < 4) return null;
    let best = null;
    let bestScore = 0;
    for (const it of this.namedItems) {
      if (!/Charm|Seal|Talisman/i.test(it.id) && !it.set) continue;
      const s = similarity(key, it.key);
      if (s > bestScore) {
        bestScore = s;
        best = it;
      }
    }
    return best && bestScore >= minScore ? { item: best, score: bestScore } : null;
  }

  /**
   * Tooltip type line ("Botas Lendárias Ancestrais", "Ancestral Legendary Boots") ->
   * { family, type, rarity, ancestral, score }.
   */
  matchItemType(text, minScore = 0.86) {
    const norm = normalize(text).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (norm.length < 4 || norm.length > 60) return null;
    let best = null;
    let bestScore = 0;
    for (const t of this.itemTypeKeys) {
      const s = Math.max(similarity(norm, t.ptKey), t.enKey ? similarity(norm, t.enKey) : 0);
      if (s > bestScore) {
        bestScore = s;
        best = t;
      }
    }
    if (!best || bestScore < minScore) return null;
    return {
      family: TYPE_TO_FAMILY[best.type],
      type: best.type,
      rarity: best.rarity,
      ancestral: /ancestra/i.test(norm) || /ancestral/i.test(best.pt),
      horadric: /horadric/i.test(norm),
      label: best.pt,
      score: bestScore
    };
  }

  rarityRank(r) {
    return RARITY_RANK[r] ?? 0;
  }

  className(idx) {
    const c = this.classes[String(idx)];
    return c ? c.pt : '';
  }

  skillInfo(id) {
    return this.skills[id] || null;
  }

  itemInfo(id) {
    return this.items[id] || null;
  }

  setInfo(id) {
    return this.sets[id] || null;
  }
}

let shared = null;
function getGameDb() {
  if (!shared) shared = GameDb.load();
  return shared;
}

module.exports = { GameDb, getGameDb, TYPE_TO_FAMILY, RARITY_RANK };
