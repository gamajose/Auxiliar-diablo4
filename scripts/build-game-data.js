'use strict';

/**
 * Builds src/core/data/d4-db.json, the compact game database the HUD loads at start.
 *
 * Sources (downloaded on demand into src/core/data/raw and .cache):
 *  - Diablo4Companion (MIT, github.com/josdemmers/Diablo4Companion): affixes, aspects, uniques,
 *    item types and runes in pt-BR and en-US, with the game's SNO ids.
 *  - Maxroll D4 planner game data (data.min.json + data.ptbr.json): skill names/icons in pt-BR,
 *    class names, item images. Used to show what an imported Maxroll build contains.
 *
 * Run: npm run data
 */

const fs = require('fs');
const path = require('path');
const { canonicalKey } = require('../src/core/text-norm');

const ROOT = path.join(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'src/core/data/raw');
const CACHE_DIR = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'src/core/data/d4-db.json');

const D4C_BASE = 'https://raw.githubusercontent.com/josdemmers/Diablo4Companion/master/D4Companion/Data/';
const MAXROLL_BASE = 'https://assets-ng.maxroll.gg/d4-tools/game/';

async function fetchToFile(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 d4-build-hud' } });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

/** Removes Maxroll gender markers ("[ms]", "[fs]") from localized names. */
function cleanLoc(s) {
  return String(s || '').replace(/^\[[mfn][sp]\]/i, '').replace(/\{[^}]*\}/g, '').trim();
}

/** Lookup by every individual id of a group (pt and en group the same ids differently). */
function byId(list) {
  const map = new Map();
  for (const x of list) {
    const ids = x.IdNameList && x.IdNameList.length ? x.IdNameList : [x.IdName || x.Name];
    for (const id of ids) if (!map.has(id)) map.set(id, x);
    if (x.IdName && !map.has(x.IdName)) map.set(x.IdName, x);
  }
  return {
    get(idOrJoined) {
      if (map.has(idOrJoined)) return map.get(idOrJoined);
      for (const part of String(idOrJoined || '').split(';')) if (map.has(part)) return map.get(part);
      return undefined;
    }
  };
}

async function main() {
  const d4cFiles = ['Affixes', 'Aspects', 'Uniques', 'ItemTypes', 'Runes'];
  for (const f of d4cFiles) {
    for (const lang of ['ptBR', 'enUS']) {
      await fetchToFile(`${D4C_BASE}${f}.${lang}.json`, path.join(RAW_DIR, `${f}.${lang}.json`));
    }
  }
  await fetchToFile(`${MAXROLL_BASE}data.min.json`, path.join(CACHE_DIR, 'maxroll-data.min.json'));
  await fetchToFile(`${MAXROLL_BASE}data.ptbr.json`, path.join(CACHE_DIR, 'maxroll-data.ptbr.json'));
  await fetchToFile(`${MAXROLL_BASE}data.enus.json`, path.join(CACHE_DIR, 'maxroll-data.enus.json'));

  const raw = (f, lang) => readJson(path.join(RAW_DIR, `${f}.${lang}.json`));

  // --- Affixes ---
  const affEn = byId(raw('Affixes', 'enUS'));
  const affixes = raw('Affixes', 'ptBR').map((a) => {
    const en = affEn.get(a.IdName);
    return {
      id: a.IdName.split(';')[0],
      names: a.IdNameList,
      snos: a.IdSnoList.map(Number),
      pt: a.Description,
      en: en ? en.Description : '',
      key: canonicalKey(a.Description),
      type: a.AffixType,
      cls: a.AllowedForPlayerClass,
      temper: Boolean(a.IsTemperingAvailable)
    };
  });

  // --- Aspects (legendary powers) ---
  const aspEn = byId(raw('Aspects', 'enUS'));
  const aspects = raw('Aspects', 'ptBR').map((a) => {
    const en = aspEn.get(a.IdName);
    return {
      id: a.IdName.split(';')[0],
      snos: a.IdSnoList.map(Number),
      pt: a.Name,
      ptDesc: a.Description,
      en: en ? en.Name : '',
      enDesc: en ? en.Description : '',
      key: canonicalKey(a.Description),
      cls: a.AllowedForPlayerClass,
      cat: a.Category
    };
  });

  // --- Uniques ---
  const uniEn = byId(raw('Uniques', 'enUS'));
  const uniques = raw('Uniques', 'ptBR').map((u) => {
    const en = uniEn.get(u.IdName);
    return {
      id: u.IdName.split(';')[0],
      snos: u.IdSnoList.map(Number),
      items: [...new Set([...(u.IdNameItemList || []), u.IdNameItemActor].filter(Boolean))],
      pt: u.Name,
      ptDesc: u.Description,
      en: en ? en.Name : '',
      enDesc: en ? en.Description : '',
      key: canonicalKey(u.Description),
      cls: u.AllowedForPlayerClass
    };
  });

  // --- Item type lines ("Botas Lendárias Ancestrais") ---
  const itEn = raw('ItemTypes', 'enUS');
  const itemTypes = raw('ItemTypes', 'ptBR').map((t, i) => ({
    pt: t.Name,
    en: itEn[i] && itEn[i].Type === t.Type && itEn[i].Rarerity === t.Rarerity ? itEn[i].Name : '',
    rarity: t.Rarerity,
    type: t.Type
  }));

  // --- Runes ---
  const runeEn = byId(raw('Runes', 'enUS'));
  const runes = raw('Runes', 'ptBR').map((r) => ({
    id: r.IdName,
    pt: r.Name,
    en: (runeEn.get(r.IdName) || {}).Name || '',
    kind: r.RuneType,
    ptDesc: r.Description
  }));

  // --- Maxroll: classes, skills, items ---
  const mx = readJson(path.join(CACHE_DIR, 'maxroll-data.min.json'));
  const mxPt = readJson(path.join(CACHE_DIR, 'maxroll-data.ptbr.json'));
  const mxEn = readJson(path.join(CACHE_DIR, 'maxroll-data.enus.json'));

  const classes = {};
  for (const [idx, c] of Object.entries(mx.classes)) {
    const loc = (mxPt.classes || {})[idx] || {};
    classes[idx] = { en: c.name, pt: loc.nameMale || c.name, skills: c.skills || [] };
  }

  const skills = {};
  for (const c of Object.values(mx.classes)) {
    for (const sid of c.skills || []) {
      const s = mx.skills[sid];
      if (!s) continue;
      const loc = (mxPt.skills || {})[sid] || {};
      skills[sid] = {
        pt: cleanLoc(loc.name) || sid,
        en: cleanLoc(((mxEn.skills || {})[sid] || {}).name),
        icon: (s.icons || []).find((x) => x) || 0,
        cat: s.category,
        cls: s.class
      };
    }
  }

  const items = {};
  for (const [iid, it] of Object.entries(mx.items)) {
    if (!/Unique|Legendary|Talisman|Charm|Seal/i.test(iid)) continue;
    const loc = (mxPt.items || {})[iid] || {};
    const entry = { pt: cleanLoc(loc.name), en: cleanLoc(((mxEn.items || {})[iid] || {}).name), img: it.image || 0, type: it.type || '' };
    if (it.set) entry.set = it.set;
    items[iid] = entry;
  }

  // Talisman sets: pieces + 2/3/5-piece bonuses with pt-BR text
  const locDesc = (affixName) => {
    const loc = (mxPt.affixes || {})[affixName];
    if (!loc || !loc.desc) return '';
    return String(loc.desc)
      .replace(/\{\/?c[^}]*\}|\{\/?u\}|\{\/?b\}|\{icon:[^}]*\}/g, '')
      .replace(/\[[^\]]*\]/g, '#')
      .replace(/\\#/g, '')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };
  const sets = {};
  for (const [sid, s] of Object.entries(mx.itemSets || {})) {
    const pieces = Object.entries(mx.items)
      .filter(([, it]) => it.set === sid)
      .map(([iid]) => iid);
    sets[sid] = {
      pt: cleanLoc(((mxPt.itemSets || {})[sid] || {}).name) || sid,
      en: cleanLoc(((mxEn.itemSets || {})[sid] || {}).name),
      pieces,
      bonuses: (s.bonuses || []).map((b) => ({ required: b.required, pt: locDesc(b.affix) }))
    };
  }

  const itemTypeNames = {};
  for (const [k, v] of Object.entries(mxPt.itemTypes || {})) itemTypeNames[k] = cleanLoc(v.name);

  const db = {
    version: mx.version,
    generatedAt: new Date().toISOString(),
    affixes,
    aspects,
    uniques,
    itemTypes,
    runes,
    classes,
    skills,
    items,
    sets,
    itemTypeNames
  };

  fs.writeFileSync(OUT, JSON.stringify(db));
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`d4-db.json: ${affixes.length} afixos, ${aspects.length} aspectos, ${uniques.length} únicos, ${Object.keys(skills).length} skills, ${Object.keys(items).length} itens (${kb} KB) · game ${mx.version}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
