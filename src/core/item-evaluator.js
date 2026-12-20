'use strict';

const { slotsForFamily } = require('./build-model');

/**
 * Scores a parsed tooltip item against the active build variant.
 *
 * Verdicts (best first):
 *   perfect  every wanted affix + a greater affix where the build wants one (or the build's unique with GA)
 *   upgrade  better than what is equipped in that slot
 *   good     serves the build (most wanted affixes / build unique / set piece)
 *   keep     not for this slot but worth keeping: build aspect to extract, mythic, set piece
 *   trash    nothing the build uses
 *   unknown  tooltip not readable
 */

const VERDICT_RANK = { unknown: 0, trash: 1, keep: 2, good: 3, upgrade: 4, perfect: 5 };

function wantWeight(a, idx) {
  return (a.greater ? 1.6 : 1) * (idx < 4 ? 1 : 0.6);
}

function variantAspects(variant) {
  const out = new Map();
  for (const s of variant.slots || []) for (const a of s.aspects || []) out.set(a.id, { ...a, slot: s.slot });
  return out;
}

function variantUniques(variant) {
  const out = new Map();
  for (const s of variant.slots || []) if (s.unique) out.set(s.unique.id, { ...s.unique, slot: s.slot });
  return out;
}

function scoreAgainstSlot(item, slot) {
  const desired = slot.affixes || [];
  const tempered = slot.tempered || [];
  const implicits = slot.implicits || [];
  const itemByKey = new Map();
  for (const a of item.affixes || []) if (!itemByKey.has(a.key)) itemByKey.set(a.key, a);

  const capacity = Math.max(1, Math.min(desired.length, Math.max(3, itemByKey.size)));
  const weights = desired.map((a, i) => wantWeight(a, i));
  const maxWeight = [...weights].sort((x, y) => y - x).slice(0, capacity).reduce((s, w) => s + w, 0) || 1;

  const matched = [];
  const missing = [];
  let got = 0;
  let greaterOnDesired = 0;
  desired.forEach((want, i) => {
    const have = itemByKey.get(want.key);
    if (have) {
      got += weights[i];
      if (have.greater) greaterOnDesired += 1;
      matched.push({ key: want.key, pt: want.pt, wantGreater: want.greater, greater: have.greater, value: have.value, text: have.text });
    } else {
      missing.push({ key: want.key, pt: want.pt, wantGreater: want.greater });
    }
  });

  const desiredKeys = new Set(desired.map((a) => a.key));
  const temperedHits = [];
  for (const t of tempered) {
    const have = itemByKey.get(t.key);
    if (have && !desiredKeys.has(t.key)) temperedHits.push({ key: t.key, pt: t.pt, value: have.value });
  }
  const implicitKeys = new Set(implicits.map((a) => a.key));
  const extra = [...itemByKey.values()]
    .filter((a) => !desiredKeys.has(a.key) && !implicitKeys.has(a.key) && !temperedHits.some((t) => t.key === a.key))
    .map((a) => ({ key: a.key, pt: a.pt, greater: a.greater, value: a.value, text: a.text }));

  const greaterTotal = [...itemByKey.values()].filter((a) => a.greater).length;
  const wantedGreaterHit = matched.filter((m) => m.wantGreater && m.greater).length;

  let score = (got / maxWeight) * 100;
  score += greaterOnDesired * 6 + wantedGreaterHit * 4 + temperedHits.length * 4;

  let aspectInSlot = false;
  if (item.aspect && (slot.aspects || []).some((a) => a.id === item.aspect.id)) {
    aspectInSlot = true;
    score += 18;
  }
  let uniqueInSlot = false;
  if (item.unique && slot.unique && slot.unique.id === item.unique.id) {
    uniqueInSlot = true;
    score = Math.max(score, 72) + greaterOnDesired * 4;
  } else if (item.unique && slot.unique && slot.unique.id !== item.unique.id) {
    score *= 0.35;
  }
  if (item.ancestral) score += 3;

  return {
    slot: slot.slot,
    slotLabel: slot.label,
    score: Math.max(0, Math.min(100, Math.round(score))),
    capacity,
    matchedCount: matched.length,
    matched,
    missing,
    extra,
    temperedHits,
    greaterOnDesired,
    wantedGreaterHit,
    greaterTotal,
    aspectInSlot,
    uniqueInSlot
  };
}

function compareValues(a, b, desired) {
  const out = [];
  const bByKey = new Map((b.affixes || []).map((x) => [x.key, x]));
  for (const want of desired || []) {
    const x = (a.affixes || []).find((q) => q.key === want.key);
    const y = bByKey.get(want.key);
    if (!x && !y) continue;
    const va = x ? x.value : null;
    const vb = y ? y.value : null;
    let diff = null;
    if (va !== null && vb !== null && Number.isFinite(va) && Number.isFinite(vb)) diff = Number((va - vb).toFixed(2));
    out.push({ key: want.key, pt: want.pt, item: va, equipped: vb, diff, onlyItem: Boolean(x && !y), onlyEquipped: Boolean(y && !x) });
  }
  return out;
}

/**
 * @param item     parsed tooltip (tooltip-parser)
 * @param variant  active build variant
 * @param options  { equipped: parsed tooltip of the item worn in that slot (optional) }
 */
function evaluateItem(item, variant, options = {}) {
  const result = {
    verdict: 'unknown',
    score: 0,
    slot: null,
    slotLabel: '',
    tags: [],
    best: null,
    aspect: null,
    unique: null,
    set: null,
    compare: null
  };
  if (!item) return result;
  if (!variant) {
    result.verdict = 'unknown';
    return result;
  }

  const aspects = variantAspects(variant);
  const uniques = variantUniques(variant);

  if (item.aspect) {
    const hit = aspects.get(item.aspect.id);
    result.aspect = { id: item.aspect.id, name: item.aspect.name, inBuild: Boolean(hit), slot: hit ? hit.slot : null };
  }
  if (item.unique) {
    const hit = uniques.get(item.unique.id);
    result.unique = { id: item.unique.id, name: item.unique.name, inBuild: Boolean(hit), slot: hit ? hit.slot : null };
  }

  // Charms & seals: judged by the exact piece / its set.
  if (item.family === 'charm' || item.family === 'seal') {
    const slots = slotsForFamily(variant, item.family);
    const named = item.namedItem;
    const exact = named && slots.find((s) => s.itemId === named.id);
    const sameSet = named && named.set && slots.find((s) => s.set && s.set.id === named.set);
    const uniqueHit = item.unique && slots.find((s) => s.unique && s.unique.id === item.unique.id);
    const target = exact || uniqueHit || sameSet || slots[0] || null;
    result.slot = target ? target.slot : null;
    result.slotLabel = target ? target.label : '';
    if (named && named.set) result.set = { id: named.set, name: (variant.sets || []).find((s) => s.id === named.set)?.name || named.name, inBuild: Boolean(sameSet) };
    if (exact || uniqueHit) {
      result.verdict = 'perfect';
      result.score = 100;
      result.tags.push(uniqueHit ? 'unique' : 'set');
    } else if (sameSet) {
      result.verdict = 'good';
      result.score = 70;
      result.tags.push('set');
    } else {
      result.verdict = item.rarity === 'Mythic' || item.rarity === 'MythicUnique' ? 'keep' : 'trash';
      result.score = result.verdict === 'keep' ? 40 : 5;
    }
    if (target) result.best = scoreAgainstSlot(item, target);
    return result;
  }

  const candidates = slotsForFamily(variant, item.family);
  if (!candidates.length) {
    result.verdict = result.aspect && result.aspect.inBuild ? 'keep' : 'trash';
    if (result.aspect && result.aspect.inBuild) result.tags.push('aspect');
    return result;
  }

  const scored = candidates.map((s) => scoreAgainstSlot(item, s)).sort((a, b) => b.score - a.score);
  const best = scored[0];
  result.best = best;
  result.slot = best.slot;
  result.slotLabel = best.slotLabel;
  result.score = best.score;

  const readable = (item.affixes || []).length > 0 || item.unique || item.aspect;
  if (!readable) {
    result.verdict = 'unknown';
    return result;
  }

  const allWanted = best.matchedCount >= best.capacity && best.capacity >= 2;
  const nearlyAll = best.matchedCount >= Math.max(2, best.capacity - 1);
  const rank = item.rarity;

  if (best.uniqueInSlot || (result.unique && result.unique.inBuild)) {
    result.tags.push('unique');
    result.verdict = best.greaterOnDesired >= 2 || (best.greaterOnDesired >= 1 && allWanted) ? 'perfect' : 'good';
  } else if (allWanted && (best.greaterOnDesired >= 1 || best.wantedGreaterHit >= 1)) {
    result.verdict = 'perfect';
  } else if (allWanted || nearlyAll) {
    result.verdict = 'good';
  } else if (result.aspect && result.aspect.inBuild) {
    result.verdict = 'keep';
    result.tags.push('aspect');
  } else if (rank === 'Mythic' || rank === 'MythicUnique') {
    result.verdict = 'keep';
    result.tags.push('mythic');
  } else {
    result.verdict = 'trash';
  }
  if (best.aspectInSlot || (result.aspect && result.aspect.inBuild)) {
    if (!result.tags.includes('aspect')) result.tags.push('aspect');
  }
  if (best.greaterOnDesired) result.tags.push('greater');
  if (item.ancestral) result.tags.push('ancestral');

  // Compare with the equipped piece (same tooltip screen or the saved one).
  const equipped = options.equipped || null;
  if (equipped) {
    const slotSpec = candidates.find((s) => s.slot === best.slot);
    const eq = scoreAgainstSlot(equipped, slotSpec);
    const delta = best.score - eq.score;
    result.compare = {
      equippedName: equipped.name,
      equippedScore: eq.score,
      delta,
      itemPowerDelta: (item.itemPower || 0) - (equipped.itemPower || 0),
      values: compareValues(item, equipped, slotSpec.affixes),
      better: delta >= 5 || (delta >= 0 && (item.itemPower || 0) - (equipped.itemPower || 0) >= 20)
    };
    if (result.compare.better && VERDICT_RANK[result.verdict] < VERDICT_RANK.upgrade && result.verdict !== 'trash') {
      result.verdict = 'upgrade';
    } else if (result.compare.better && result.verdict === 'trash' && best.matchedCount >= 2) {
      result.verdict = 'upgrade';
    }
  }
  return result;
}

module.exports = { evaluateItem, scoreAgainstSlot, VERDICT_RANK };
