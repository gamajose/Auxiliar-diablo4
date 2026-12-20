'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { canonicalKey, extractNumbers, similarity, slugify } = require('../src/core/text-norm');
const { getGameDb } = require('../src/core/game-db');
const { parseScan, colorFamily } = require('../src/core/tooltip-parser');
const { evaluateItem } = require('../src/core/item-evaluator');
const { convertMaxrollProfile, resolvePlannerId, isMaxrollInput } = require('../src/core/maxroll-importer');
const { convertMobalyticsState, isMobalyticsUrl } = require('../src/core/mobalytics-importer');
const { BuildStore } = require('../src/core/build-store');

const db = getGameDb();
const fixture = (name) => path.join(__dirname, 'fixtures', name);
const maxrollBuild = () => convertMaxrollProfile(require(fixture('maxroll-blessed-hammer.json')), db, { plannerId: 'wb6xyg0u' });
const endgame = () => maxrollBuild().variants.find((v) => v.name === 'Endgame');

test('canonical key ignores numbers, accents and filler words', () => {
  assert.equal(canonicalKey('+12,5% de velocidade de movimento'), canonicalKey('+#% de velocidade de movimento'));
  assert.equal(canonicalKey('+1.234 de vida máxima'), canonicalKey('+# da vida máxima'));
  assert.equal(slugify("Juggernaut's Aspect"), 'juggernauts-aspect');
});

test('numbers: pt-BR and en-US formats', () => {
  assert.deepEqual(extractNumbers('+1.234 de vida máxima'), [1234]);
  assert.deepEqual(extractNumbers('+12,5% de dano'), [12.5]);
  assert.deepEqual(extractNumbers('+1,234 Maximum Life'), [1234]);
  assert.deepEqual(extractNumbers('+8.5% Movement Speed [6.0 - 10.0]'), [8.5]);
});

test('similarity tolerates OCR letter swaps', () => {
  assert.ok(similarity('chance acerto critico', 'chance acerto critlco') > 0.85);
});

test('affix matching (exact and fuzzy OCR)', () => {
  assert.equal(db.matchAffix('+8,5% de velocidade de movimento').affix.pt, '+#% de velocidade de movimento');
  assert.equal(db.matchAffix('+3 para Martelo Abençoado').affix.pt, '+# para Martelo Abençoado');
  assert.match(db.matchAffix('+1i,3% de chance de acerto critlco').affix.pt, /chance de acerto crítico/);
  assert.equal(db.matchAffix('Valor de venda: 12.345'), null);
});

test('item type line -> slot family, rarity, ancestral', () => {
  const t = db.matchItemType('Botas Lendárias Ancestrais');
  assert.equal(t.family, 'boots');
  assert.equal(t.rarity, 'Legendary');
  assert.equal(t.ancestral, true);
  assert.equal(db.matchItemType('Ancestral Legendary Boots').family, 'boots');
  assert.equal(db.matchItemType('Anel Raro').family, 'ring');
});

test('colour families for rarity and greater-affix bullets', () => {
  assert.equal(colorFamily([235, 150, 40]), 'orange');
  assert.equal(colorFamily([120, 120, 120]), 'gray');
  assert.equal(colorFamily([200, 120, 230]), 'purple');
});

test('maxroll profile -> build model', () => {
  const b = maxrollBuild();
  assert.equal(b.className, 'Paladino');
  assert.deepEqual(b.variants.map((v) => v.name), ['Starter', 'Midgame', 'Endgame', 'Bossing']);
  const v = endgame();
  assert.ok(v.skills.some((s) => s.name === 'Martelo Abençoado'));
  const helm = v.slots.find((s) => s.slot === 'helm');
  assert.equal(helm.unique.name, 'Coroa de Lúcion');
  assert.equal(helm.rarity, 'Mythic');
  const boots = v.slots.find((s) => s.slot === 'boots');
  assert.equal(boots.aspects[0].name, 'do Zéfiro do Inquisidor');
  assert.ok(boots.affixes.some((a) => a.pt === '+#% de velocidade de movimento'));
  assert.ok(boots.affixes.find((a) => a.pt === '# de regeneração de Fé').greater);
  const sets = v.sets.map((s) => [s.name, s.count]);
  assert.deepEqual(sets, [['Epifania da Luz', 2], ['Fogo Radiante do Paraíso', 2]]);
  assert.equal(v.sets[0].bonuses.find((x) => x.required === 2).active, true);
});

test('maxroll link parsing', async () => {
  assert.deepEqual(await resolvePlannerId('https://maxroll.gg/d4/planner/wb6xyg0u#3'), { id: 'wb6xyg0u', profileIndex: 3 });
  assert.ok(isMaxrollInput('https://maxroll.gg/d4/build-guides/blessed-hammer-paladin-guide'));
  assert.ok(!isMaxrollInput('https://example.com/x'));
});

test('mobalytics state -> build model', () => {
  const raw = fs.readFileSync(fixture('mobalytics-dread-claws.json'), 'utf8');
  const b = convertMobalyticsState(raw, db, { sourceUrl: 'https://mobalytics.gg/diablo-4/builds/warlock-dread-claws' });
  assert.equal(b.className, 'Bruxo');
  assert.ok(b.variants.length >= 5);
  const v = b.variants.find((x) => x.name === 'End Game');
  assert.ok(v);
  const helm = v.slots.find((s) => s.slot === 'helm');
  assert.equal(helm.unique.name, 'Ricto do Terror');
  assert.equal(helm.affixes.length, 4);
  const ring1 = v.slots.find((s) => s.slot === 'ring1');
  assert.equal(ring1.aspects[0].name, 'da Paz Interior');
  assert.ok(v.sets.some((s) => s.name === 'Rito do Incógnito' && s.count === 4));
  assert.ok(isMobalyticsUrl('https://mobalytics.gg/diablo-4/builds/warlock-dread-claws'));
});

test('tooltip parser: hovered + equipped columns, greater affix, aspect', () => {
  const scan = require(fixture('scan-boots-compare.json'));
  const r = parseScan(scan, db, { cursor: { x: 900, y: 300 } });
  assert.equal(r.tooltips.length, 2);
  assert.equal(r.hovered.name, 'Sapatos Rúnicos');
  assert.equal(r.hovered.itemPower, 800);
  assert.equal(r.hovered.ancestral, true);
  assert.equal(r.hovered.emptySockets, 1);
  assert.equal(r.hovered.aspect.name, 'do Zéfiro do Inquisidor');
  const ms = r.hovered.affixes.find((a) => a.pt === '+#% de velocidade de movimento');
  assert.equal(ms.value, 17.5);
  assert.equal(ms.greater, true);
  assert.equal(r.hovered.affixes.length, 4, 'power paragraph tail must not become an affix');
  assert.equal(r.equipped.length, 1);
  assert.equal(r.equipped[0].name, 'Sapatos do Juramento');
});

test('tooltip parser ignores our own windows', () => {
  const scan = require(fixture('scan-boots-compare.json'));
  const r = parseScan(scan, db, { excludeRects: [{ x: 700, y: 150, w: 600, h: 600 }] });
  assert.equal(r.tooltips.length, 1);
  assert.equal(r.tooltips[0].equipped, true);
});

test('evaluator: perfect drop and upgrade compare against equipped', () => {
  const scan = require(fixture('scan-boots-compare.json'));
  const r = parseScan(scan, db, { cursor: { x: 900, y: 300 } });
  const ev = evaluateItem(r.hovered, endgame(), { equipped: r.equipped[0] });
  assert.equal(ev.slot, 'boots');
  assert.equal(ev.verdict, 'perfect');
  assert.ok(ev.compare.better);
  assert.equal(ev.compare.itemPowerDelta, 50);
  const ms = ev.compare.values.find((x) => x.pt === '+#% de velocidade de movimento');
  assert.equal(ms.diff, 7);
});

test('evaluator: trash and build aspect to keep', () => {
  const v = endgame();
  const junk = { family: 'gloves', rarity: 'Rare', affixes: [{ key: canonicalKey('+# de espinhos'), pt: '+# espinhos', value: 100 }] };
  assert.equal(evaluateItem(junk, v).verdict, 'trash');
  const aspectOnly = { ...junk, rarity: 'Legendary', aspect: { id: 'legendary_paladin_071', name: 'do Zéfiro do Inquisidor' } };
  assert.equal(evaluateItem(aspectOnly, v).verdict, 'keep');
});

test('evaluator: build unique is at least good', () => {
  const v = endgame();
  const crown = { family: 'helm', rarity: 'Unique', affixes: [], unique: { id: 'S05_BSK_Generic_002', name: 'Coroa de Lúcion' } };
  const ev = evaluateItem(crown, v);
  assert.ok(['good', 'perfect'].includes(ev.verdict));
  assert.ok(ev.tags.includes('unique'));
});

test('store: builds, variants, equipped, history dedupe', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd4hud-'));
  const st = new BuildStore(dir);
  const b = maxrollBuild();
  st.upsertBuild(b);
  assert.equal(st.getActiveBuild().id, b.id);
  assert.equal(st.getActiveVariant().name, 'Endgame');
  st.setActiveVariant(0);
  assert.equal(st.getActiveVariant().name, 'Starter');
  const item = { hash: 'abc', name: 'X', affixes: [] };
  assert.equal(st.addHistory(item, { verdict: 'good' }).isNew, true);
  assert.equal(st.addHistory(item, { verdict: 'good' }).isNew, false);
  assert.equal(st.getHistory().length, 1);
  st.saveEquipped('boots', item);
  st.flush();
  const again = new BuildStore(dir);
  assert.equal(again.getEquippedItem('boots').name, 'X');
  assert.equal(again.getActiveVariant().name, 'Starter');
});
