'use strict';

const { SLOT_LABELS, familyOfSlot, computeSets } = require('./build-model');
const { slugify, similarity } = require('./text-norm');

/**
 * Mobalytics D4 build import. The page keeps the whole build in
 * window.__PRELOADED_STATE__.diablo4State (Apollo cache); the main process loads the page in a
 * hidden window, runs MOBALYTICS_CAPTURE_SCRIPT and hands the JSON here.
 * Mobalytics names everything by English slugs ("maximum-life", "rictus-of-terror"), matched
 * against the English names in the game database.
 */

const MOBALYTICS_URL_RX = /^https:\/\/(www\.)?mobalytics\.gg\/diablo-4\/(profile\/[^/]+\/)?builds\//i;

const MOBALYTICS_CAPTURE_SCRIPT = `(() => {
  const st = window.__PRELOADED_STATE__ && window.__PRELOADED_STATE__.diablo4State;
  return st ? JSON.stringify(st) : '';
})()`;

function isMobalyticsUrl(url) {
  return MOBALYTICS_URL_RX.test(String(url || '').trim());
}

/** Finds the build document (the object whose data has buildVariants) anywhere in the state. */
function findBuildDocument(root) {
  const seen = new Set();
  const stack = [root];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== 'object' || seen.has(o)) continue;
    seen.add(o);
    if (o.data && typeof o.data === 'object' && o.data.buildVariants) return o;
    for (const v of Object.values(o)) if (v && typeof v === 'object') stack.push(v);
  }
  return null;
}

function mapSlot(slug, weaponCount) {
  const s = String(slug || '').toLowerCase();
  if (s === 'helm') return 'helm';
  if (s === 'chest-armor' || s === 'chest') return 'chest';
  if (s === 'gloves') return 'gloves';
  if (s === 'pants') return 'pants';
  if (s === 'boots') return 'boots';
  if (s === 'amulet') return 'amulet';
  if (s === 'ring-1') return 'ring1';
  if (s === 'ring-2') return 'ring2';
  if (s === 'offhand') return 'offhand';
  if (/seal$/.test(s)) return 'seal';
  const charm = s.match(/charm-(\d)$/);
  if (charm) return `charm${charm[1]}`;
  if (/weapon/.test(s)) return `weapon${Math.min(4, weaponCount + 1)}`;
  return null;
}

class SlugIndex {
  constructor(db) {
    this.db = db;
    this.affixes = db.affixes.filter((a) => a.en).map((a) => ({ a, slug: slugify(a.en), words: slugify(a.en).replace(/-/g, ' ') }));
    this.aspects = db.aspects.filter((a) => a.en).map((a) => ({ a, slug: slugify(a.en) }));
    this.uniques = db.uniques.filter((u) => u.en).map((u) => ({ u, slug: slugify(u.en) }));
    this.items = Object.entries(db.items)
      .filter(([, it]) => it.en)
      .map(([id, it]) => ({ id, it, slug: slugify(it.en) }));
    this.skills = Object.entries(db.skills)
      .filter(([, s]) => s.en)
      .map(([id, s]) => ({ id, s, slug: slugify(s.en) }));
  }

  affix(id) {
    const raw = String(id || '').toLowerCase();
    if (!raw) return null;
    const words = raw.split('-');
    // Tempering ids carry the recipe first ("worldly-endurance-maximum-life"): try suffixes too.
    const tries = [raw];
    for (let k = 1; k <= Math.min(3, words.length - 1); k++) tries.push(words.slice(k).join('-'));
    tries.push(raw.replace(/^ranks-(to|of)-/, ''));
    let best = null;
    let bestScore = 0;
    for (const t of tries) {
      const exact = this.affixes.find((x) => x.slug === t);
      if (exact) return exact.a;
      const tw = t.replace(/-/g, ' ');
      for (const x of this.affixes) {
        const sc = similarity(tw, x.words);
        if (sc > bestScore) {
          bestScore = sc;
          best = x.a;
        }
      }
    }
    return bestScore >= 0.8 ? best : null;
  }

  aspect(slug) {
    const s = String(slug || '').toLowerCase()
      .replace(/-(barbarian|druid|necromancer|rogue|sorcerer|sorceress|spiritborn|paladin|warlock)$/, '');
    const core = s.replace(/^aspect-of-(the-)?/, '').replace(/-aspect$/, '');
    let best = null;
    let bestScore = 0;
    for (const x of this.aspects) {
      const xs = x.slug.replace(/^(aspect-)?of-(the-)?/, '').replace(/-aspect$/, '');
      if (xs === core) return x.a;
      const sc = similarity(core, xs);
      if (sc > bestScore) {
        bestScore = sc;
        best = x.a;
      }
    }
    return bestScore >= 0.82 ? best : null;
  }

  unique(slug) {
    const s = String(slug || '').toLowerCase();
    const exact = this.uniques.find((x) => x.slug === s);
    if (exact) return exact.u;
    let best = null;
    let bestScore = 0;
    for (const x of this.uniques) {
      const sc = similarity(s, x.slug);
      if (sc > bestScore) {
        bestScore = sc;
        best = x.u;
      }
    }
    return bestScore >= 0.85 ? best : null;
  }

  item(slug, typeRx) {
    const s = String(slug || '').toLowerCase();
    const pool = this.items.filter((x) => !typeRx || typeRx.test(x.id));
    const exact = pool.find((x) => x.slug === s);
    if (exact) return exact;
    let best = null;
    let bestScore = 0;
    for (const x of pool) {
      const sc = similarity(s, x.slug);
      if (sc > bestScore) {
        bestScore = sc;
        best = x;
      }
    }
    return bestScore >= 0.86 ? best : null;
  }

  skill(name, cls) {
    const s = slugify(name);
    const pool = this.skills.filter((x) => cls === undefined || cls === null || x.s.cls === cls);
    return (pool.find((x) => x.slug === s) || this.skills.find((x) => x.slug === s) || null);
  }
}

function statList(list, index) {
  const out = [];
  for (const st of (list || []).filter(Boolean)) {
    const a = index.affix(st.id);
    if (!a || out.some((x) => x.key === a.key)) continue;
    out.push({ key: a.key, id: a.id, pt: a.pt, greater: Boolean(st.isGreater), mobalytics: st.id });
  }
  return out;
}

function convertSlot(slotId, entry, index, db) {
  const g = entry.gameEntity || {};
  const m = g.modifiers || {};
  const type = String(g.type || '');
  let unique = null;
  let aspects = [];
  let itemId = '';
  let itemName = g.title || '';
  let set = null;
  let rarity = 'Legendary';

  if (type === 'uniqueItems') {
    const u = index.unique(g.slug);
    if (u) {
      unique = { id: u.id, name: u.pt, desc: u.ptDesc };
      itemName = u.pt;
      itemId = u.items[0] || '';
    }
    rarity = m.isMythic || (g.entity && g.entity.mythic) ? 'Mythic' : 'Unique';
  } else if (type === 'aspects') {
    const a = index.aspect(g.slug);
    if (a) {
      aspects = [{ id: a.id, name: a.pt, desc: a.ptDesc }];
      itemName = a.pt;
    }
  } else if (type === 'charms' || type === 'seals') {
    const hit = index.item(g.slug, /Talisman|Charm|Seal/i);
    if (hit) {
      itemId = hit.id;
      itemName = hit.it.pt || g.title;
      if (hit.it.set) set = { id: hit.it.set, name: (db.setInfo(hit.it.set) || {}).pt || hit.it.set };
      rarity = set ? 'Set' : /Unique|Mythic/i.test(hit.id) ? 'Unique' : 'Legendary';
      const u = db.uniqueByItem.get(hit.id);
      if (u) unique = { id: u.id, name: u.pt, desc: u.ptDesc };
    } else {
      const u = index.unique(g.slug);
      if (u) {
        unique = { id: u.id, name: u.pt, desc: u.ptDesc };
        itemName = u.pt;
        rarity = 'Unique';
      }
    }
  }

  return {
    slot: slotId,
    family: familyOfSlot(slotId),
    label: SLOT_LABELS[slotId] || slotId,
    itemId,
    itemName,
    itemType: '',
    itemTypeName: '',
    img: itemId && db.itemInfo(itemId) ? db.itemInfo(itemId).img : 0,
    iconUrl: g.iconUrl || '',
    rarity,
    mythic: rarity === 'Mythic',
    unique,
    aspects,
    set,
    affixes: statList(m.gearStats, index),
    implicits: statList(m.implicitStats, index),
    tempered: statList(m.temperingStats, index),
    sockets: (m.socketStats || []).filter(Boolean).map((s) => s.slug)
  };
}

/**
 * diablo4State (object or JSON string) -> build model.
 */
function convertMobalyticsState(state, db, { sourceUrl = '' } = {}) {
  const root = typeof state === 'string' ? JSON.parse(state) : state;
  const doc = findBuildDocument(root);
  if (!doc) throw new Error('Página sem dados da build');

  const index = new SlugIndex(db);
  const values = (doc.data.buildVariants && doc.data.buildVariants.values) || [];
  const titles = new Map();
  for (const c of doc.content || []) {
    for (const v of (c.data && c.data.childrenVariants) || []) titles.set(String(v.id), v.title);
  }
  const classTag = ((doc.tags && doc.tags.data) || []).find((t) => t.groupSlug === 'class');
  const className = classTag ? classTag.name : '';
  const clsEntry = Object.entries(db.classes).find(([, c]) => c.en.toLowerCase() === className.toLowerCase());
  const cls = clsEntry ? Number(clsEntry[0]) : null;

  const variants = [];
  values.forEach((v, idx) => {
    const slotsRaw = (v.genericBuilder && Array.isArray(v.genericBuilder.slots)) ? v.genericBuilder.slots : [];
    if (!slotsRaw.length) return;
    const slots = [];
    let weapons = 0;
    for (const entry of slotsRaw) {
      const slotId = mapSlot(entry.gameSlotSlug, weapons);
      if (!slotId || !entry.gameEntity) continue;
      if (slotId.startsWith('weapon')) weapons += 1;
      slots.push(convertSlot(slotId, entry, index, db));
    }
    const skills = (((v.assignedSkills || {}).skills) || [])
      .filter((s) => s && s.skill)
      .sort((a, b) => (a.position || 0) - (b.position || 0))
      .map((s) => {
        const hit = index.skill(s.skill.name, cls);
        return hit
          ? { id: hit.id, name: hit.s.pt, icon: hit.s.icon }
          : { id: s.skill.slug, name: s.skill.name, icon: 0, iconUrl: s.skill.iconUrl || '' };
      });
    variants.push({
      id: `v${idx}`,
      name: titles.get(String(v.id)) || `Variante ${idx + 1}`,
      level: 0,
      cls,
      skills,
      slots,
      sets: computeSets(slots, db)
    });
  });
  if (!variants.length) throw new Error('Build sem variantes');

  const preview = String(doc.data.previewVariantId || '');
  const defIdx = values.findIndex((v) => String(v.id) === preview);
  return {
    id: `mobalytics:${doc.slugifiedName || doc.id}`,
    source: 'mobalytics',
    url: sourceUrl,
    name: doc.data.name || 'Build Mobalytics',
    cls,
    className: cls !== null ? db.className(cls) : className,
    importedAt: new Date().toISOString(),
    defaultVariant: defIdx >= 0 && defIdx < variants.length ? defIdx : variants.length - 1,
    variants
  };
}

module.exports = { convertMobalyticsState, isMobalyticsUrl, MOBALYTICS_CAPTURE_SCRIPT, findBuildDocument };
