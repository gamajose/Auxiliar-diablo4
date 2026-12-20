'use strict';

/**
 * Shared build model used by every importer and by the evaluator.
 *
 * build = {
 *   id, source, url, name, cls, className, importedAt,
 *   variants: [{
 *     id, name, level,
 *     skills: [{ id, name, icon }],
 *     slots: [{ slot, family, label, itemId, itemName, rarity, unique, aspects[], set,
 *               affixes[{ key, id, pt, greater }], tempered[...], implicits[...], sockets[] }],
 *     sets: [{ id, name, count, bonuses[{ required, pt, active }] }]
 *   }]
 * }
 */

const SLOT_LABELS = {
  helm: 'Elmo',
  chest: 'Peitoral',
  gloves: 'Luvas',
  pants: 'Calças',
  boots: 'Botas',
  amulet: 'Amuleto',
  ring1: 'Anel 1',
  ring2: 'Anel 2',
  weapon1: 'Arma',
  weapon2: 'Arma 2',
  weapon3: 'Arma 3',
  weapon4: 'Arma 4',
  offhand: 'Mão secundária',
  seal: 'Selo',
  charm1: 'Talismã 1',
  charm2: 'Talismã 2',
  charm3: 'Talismã 3',
  charm4: 'Talismã 4',
  charm5: 'Talismã 5',
  charm6: 'Talismã 6'
};

/** Layout order on the paperdoll. */
const SLOT_ORDER = [
  'helm', 'chest', 'gloves', 'pants', 'boots',
  'amulet', 'ring1', 'ring2',
  'weapon1', 'weapon2', 'weapon3', 'weapon4', 'offhand',
  'seal', 'charm1', 'charm2', 'charm3', 'charm4', 'charm5', 'charm6'
];

function familyOfSlot(slot) {
  if (/^ring/.test(slot)) return 'ring';
  if (/^weapon/.test(slot)) return 'weapon';
  if (/^charm/.test(slot)) return 'charm';
  return slot;
}

/** Build slots that can hold an item of this family (rings fit both ring slots, etc). */
function slotsForFamily(variant, family) {
  return (variant.slots || []).filter((s) => s.family === family);
}

/** Set bonuses active for the variant's charms. */
function computeSets(slots, db) {
  const counts = new Map();
  for (const s of slots) {
    if (s.set) counts.set(s.set.id, (counts.get(s.set.id) || 0) + 1);
  }
  return [...counts.entries()].map(([id, count]) => {
    const info = db.setInfo(id) || { pt: id, bonuses: [] };
    return {
      id,
      name: info.pt,
      count,
      pieces: info.pieces || [],
      pieceInfo: (info.pieces || []).map((id) => {
        const it = db.itemInfo(id) || {};
        return { id, name: it.pt || id, img: it.img || 0 };
      }),
      bonuses: (info.bonuses || []).map((b) => ({ ...b, active: count >= b.required }))
    };
  });
}

module.exports = { SLOT_LABELS, SLOT_ORDER, familyOfSlot, slotsForFamily, computeSets };
