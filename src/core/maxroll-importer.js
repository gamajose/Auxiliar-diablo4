'use strict';

const { SLOT_LABELS, familyOfSlot, computeSets } = require('./build-model');

/**
 * Maxroll D4 planner import.
 * Accepts a planner link (maxroll.gg/d4/planner/<id>[#n]), a build-guide link (the planner id is
 * read from the guide page) or a bare planner id. Profile JSON comes from the public planner API.
 */

const PROFILE_API = 'https://planners.maxroll.gg/profiles/d4/';
const PLANNER_RX = /maxroll\.gg\/d4\/planner\/([a-z0-9]{6,12})/i;
const GUIDE_RX = /maxroll\.gg\/d4\/(build-guides|guides)\//i;
const BARE_ID_RX = /^[a-z0-9]{6,12}$/i;
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) d4-build-hud' };

/** Maxroll profile item keys -> HUD slots. Weapons 7..12 fill weapon1..4 in order. */
const KEY_TO_SLOT = {
  4: 'helm',
  5: 'chest',
  6: 'offhand',
  13: 'gloves',
  14: 'pants',
  15: 'boots',
  16: 'ring1',
  17: 'ring2',
  18: 'amulet',
  20: 'seal',
  21: 'charm1',
  22: 'charm2',
  23: 'charm3',
  24: 'charm4',
  25: 'charm5',
  26: 'charm6'
};
const WEAPON_KEYS = [7, 8, 9, 10, 11, 12];

function isMaxrollInput(input) {
  const s = String(input || '').trim();
  return PLANNER_RX.test(s) || GUIDE_RX.test(s) || BARE_ID_RX.test(s);
}

async function fetchText(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Planner id (+ optional profile index from "#3") from any accepted input. */
async function resolvePlannerId(input) {
  const s = String(input || '').trim();
  let m = s.match(PLANNER_RX);
  if (m) {
    const hash = s.match(/#(\d+)/);
    return { id: m[1], profileIndex: hash ? Number(hash[1]) : null };
  }
  if (GUIDE_RX.test(s)) {
    const html = await fetchText(s);
    const ids = [...html.matchAll(/planner\/([a-z0-9]{6,12})(?:#(\d+))?/gi)]
      .map((x) => ({ id: x[1], profileIndex: x[2] ? Number(x[2]) : null }))
      .filter((x) => !/^(assets|static|builds|external|autoloader)$/i.test(x.id) && /\d/.test(x.id));
    if (!ids.length) throw new Error('Guia sem planner');
    return ids[0];
  }
  if (BARE_ID_RX.test(s)) return { id: s, profileIndex: null };
  throw new Error('Link inválido');
}

function mapAffixList(list, db, { skipUniqueAspect = true } = {}) {
  const out = [];
  for (const e of list || []) {
    const nid = Number(e.nid);
    const affix = db.affixBySno.get(nid);
    if (!affix) {
      if (skipUniqueAspect && db.uniqueBySno.has(nid)) continue;
      continue;
    }
    if (out.some((x) => x.key === affix.key)) continue;
    out.push({ key: affix.key, id: affix.id, pt: affix.pt, greater: Boolean(e.greater), values: e.values || [] });
  }
  return out;
}

function convertItem(slot, item, db) {
  const info = db.itemInfo(item.id) || {};
  const unique = db.uniqueByItem.get(item.id) || null;
  const aspects = (item.aspects || [])
    .map((a) => db.aspectBySno.get(Number(a.nid)))
    .filter(Boolean)
    .map((a) => ({ id: a.id, name: a.pt, desc: a.ptDesc }));
  const setId = info.set || null;
  const set = setId ? { id: setId, name: (db.setInfo(setId) || {}).pt || setId } : null;

  let rarity = 'Legendary';
  if (unique || /_Unique_|MythicUnique/i.test(item.id)) rarity = item.mythic || /Mythic/i.test(item.id) ? 'Mythic' : 'Unique';
  else if (set) rarity = 'Set';
  else if (/Rare/i.test(item.id)) rarity = 'Rare';

  return {
    slot,
    family: familyOfSlot(slot),
    label: SLOT_LABELS[slot] || slot,
    itemId: item.id,
    itemName: unique ? unique.pt : info.pt || item.name || '',
    itemType: info.type || '',
    itemTypeName: db.data.itemTypeNames ? db.data.itemTypeNames[info.type] || '' : '',
    img: info.img || 0,
    rarity,
    mythic: Boolean(item.mythic),
    unique: unique ? { id: unique.id, name: unique.pt, desc: unique.ptDesc } : null,
    aspects,
    set,
    affixes: mapAffixList(item.explicits, db),
    implicits: mapAffixList(item.implicits, db),
    tempered: mapAffixList(item.tempered, db),
    sockets: (item.sockets || []).filter(Boolean)
  };
}

/**
 * Maxroll profile JSON (as returned by the API) -> build model.
 */
function convertMaxrollProfile(json, db, { sourceUrl = '', plannerId = '' } = {}) {
  const data = typeof json.data === 'string' ? JSON.parse(json.data) : json.data;
  if (!data || !Array.isArray(data.profiles)) throw new Error('Perfil sem dados');

  const variants = [];
  data.profiles.forEach((p, idx) => {
    const itemsMap = p.items || {};
    if (!Object.keys(itemsMap).length && !(p.skillBar || []).length) return;
    const slots = [];
    for (const [key, itemIdx] of Object.entries(itemsMap)) {
      const k = Number(key);
      const item = data.items[itemIdx];
      if (!item || !item.id) continue;
      let slot = KEY_TO_SLOT[k];
      if (!slot && WEAPON_KEYS.includes(k)) {
        const n = slots.filter((s) => s.family === 'weapon').length + 1;
        slot = `weapon${Math.min(n, 4)}`;
      }
      if (!slot) continue;
      slots.push(convertItem(slot, item, db));
    }
    const skills = (p.skillBar || [])
      .filter(Boolean)
      .map((id) => {
        const s = db.skillInfo(id);
        return { id, name: s ? s.pt : id.replace(/^[A-Za-z]+_/, '').replace(/_/g, ' '), icon: s ? s.icon : 0 };
      });
    variants.push({
      id: `v${idx}`,
      name: p.name || `Perfil ${idx + 1}`,
      level: p.level || 0,
      cls: p.class,
      skills,
      slots,
      sets: computeSets(slots, db)
    });
  });
  if (!variants.length) throw new Error('Perfil vazio');

  const cls = variants[0].cls ?? json.class;
  return {
    id: `maxroll:${plannerId || json.id}`,
    source: 'maxroll',
    url: sourceUrl || `https://maxroll.gg/d4/planner/${plannerId || json.id}`,
    name: json.name || 'Build Maxroll',
    cls,
    className: db.className(cls),
    importedAt: new Date().toISOString(),
    defaultVariant: Math.min(Math.max(0, Number(data.activeProfile) || 0), variants.length - 1),
    variants
  };
}

async function importMaxroll(input, db) {
  const { id, profileIndex } = await resolvePlannerId(input);
  const res = await fetch(`${PROFILE_API}${id}`, { headers: UA });
  if (!res.ok) throw new Error(res.status === 404 ? 'Planner não encontrado' : `HTTP ${res.status}`);
  const json = await res.json();
  const build = convertMaxrollProfile(json, db, { sourceUrl: String(input).trim(), plannerId: id });
  if (profileIndex !== null && profileIndex >= 0 && profileIndex < build.variants.length) build.defaultVariant = profileIndex;
  return build;
}

module.exports = { importMaxroll, convertMaxrollProfile, resolvePlannerId, isMaxrollInput, KEY_TO_SLOT };
