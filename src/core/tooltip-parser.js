'use strict';

const crypto = require('crypto');
const { normalize, extractNumbers, extractRange } = require('./text-norm');

/**
 * Turns OCR lines of a Diablo IV screen (pt-BR or en-US client) into item tooltips.
 *
 * A tooltip is anchored on its type line ("Botas Lendárias Ancestrais"): the item name sits
 * above it and the item power, stats, affixes and legendary power below, all in one column.
 * When the game shows the hovered item next to the equipped one, each gets its own column;
 * the one with the "EQUIPADO" header is the equipped item.
 */

const ITEM_POWER_RX = /(?:poder do item|poder de item|item power)\s*[:.]?\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:de\s+)?(?:poder do item|item power)/i;
const EQUIPPED_RX = /^\W*(equipad[oa]s?|equipped|atualmente equipad[oa])\W*$/i;
const REQ_LEVEL_RX = /(?:n[ií]vel necess[aá]rio|requires level|requer n[ií]vel)\s*[:.]?\s*(\d+)/i;
const SELL_RX = /(?:valor de venda|sell value)/i;
const DURABILITY_RX = /(?:durabilidade|durability)/i;
const SOCKET_RX = /(?:engaste vazio|empty socket)/i;
const FOOTER_RX = /(vinculad[oa]|account bound|n[aã]o (pode|é poss)|cannot be|clique com o bot|right[- ]click|requisitos n[aã]o|requirements not|somente\s|only\s|item de temporada|seasonal item|nao negoci|untradable|tradable|negoci[aá]vel)/i;
const BASE_STAT_RX = /^\W*[\d.,]+\s*(de\s+)?(armadura|armor|dano por segundo|damage per second)\s*$|dano por acerto|damage per hit|ataques? por segundo|attacks? per second|arma (r[aá]pida|lenta|muito r[aá]pida)|(fast|slow|very fast) weapon|chance de bloqueio\s*$|block chance\s*$/i;
const QUALITY_RX = /^\W*(qualidade|quality|obra-prima|masterwork|temperagem|tempering|rank|grau)\b/i;

/** Rough colour families used for rarity and the greater-affix bullet. */
function colorFamily(rgb) {
  if (!rgb || rgb.length < 3) return 'none';
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const sat = mx ? (mx - mn) / mx : 0;
  if (sat < 0.18) return mx > 170 ? 'white' : 'gray';
  if (b > r && b > g) return r > 150 ? 'purple' : 'blue';
  if (g > r && g > b) return 'green';
  if (r >= g && g >= b) {
    const gr = g / r;
    if (gr > 0.86) return 'yellow';
    if (gr > 0.68) return 'gold';
    if (gr > 0.42) return 'orange';
    return 'red';
  }
  if (r > g && b > g) return 'purple';
  return 'other';
}

/** Greater affixes have an orange/gold bullet instead of the grey dot. */
function isGreaterBullet(line) {
  const b = line.b || [];
  if (b.length < 4) return false;
  const fam = colorFamily(b);
  return (fam === 'orange' || fam === 'gold') && b[3] >= 6;
}

function cleanText(t) {
  return String(t || '')
    .replace(/^[\s•·◆◇♦●○▪■□*\-–—>»]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function rectOf(lines) {
  const x0 = Math.min(...lines.map((l) => l.x));
  const y0 = Math.min(...lines.map((l) => l.y));
  const x1 = Math.max(...lines.map((l) => l.x + l.w));
  const y1 = Math.max(...lines.map((l) => l.y + l.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function inRects(line, rects) {
  const cx = line.x + line.w / 2;
  const cy = line.y + line.h / 2;
  return (rects || []).some((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
}

function median(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Splits the screen's lines into tooltip columns, one per type-line anchor.
 */
function findTooltipColumns(lines, db) {
  const anchors = [];
  for (const line of lines) {
    const t = cleanText(line.t);
    if (t.length < 4 || t.length > 60) continue;
    const type = db.matchItemType(t);
    if (type) anchors.push({ line, type });
  }
  // A type line can be matched twice by OCR noise; keep the best one per spot.
  anchors.sort((a, b) => a.line.x - b.line.x || a.line.y - b.line.y);
  const unique = [];
  for (const a of anchors) {
    const dup = unique.find((u) => Math.abs(u.line.x - a.line.x) < 30 && Math.abs(u.line.y - a.line.y) < 30);
    if (dup) {
      if (a.type.score > dup.type.score) Object.assign(dup, a);
    } else {
      unique.push(a);
    }
  }

  const columns = unique.map((a) => {
    const h = a.line.h || 14;
    return {
      anchor: a,
      left: a.line.x - Math.max(30, h * 2.5),
      right: a.line.x + Math.max(380, h * 34),
      top: a.line.y - Math.max(90, h * 7),
      lines: []
    };
  });

  // Neighbouring tooltips: the boundary sits halfway between their anchors.
  for (const c of columns) {
    for (const o of columns) {
      if (o === c || o.anchor.line.x <= c.anchor.line.x) continue;
      const overlapY = Math.abs(o.anchor.line.y - c.anchor.line.y) < 600;
      if (overlapY && o.left < c.right) {
        const mid = (c.anchor.line.x + o.anchor.line.x) / 2 + 40;
        c.right = Math.min(c.right, Math.max(c.anchor.line.x + 120, o.left + 10, mid - 40));
      }
    }
  }
  return columns;
}

function collectColumnLines(col, lines) {
  const a = col.anchor.line;
  const inCol = lines.filter((l) => l.x >= col.left && l.x < col.right && l.x + l.w <= col.right + 80);
  const sorted = inCol.sort((p, q) => p.y - q.y || p.x - q.x);
  const idx = sorted.indexOf(a);
  const lineH = median(sorted.map((l) => l.h)) || a.h || 14;

  // Up: item name (1-2 lines, larger font) and the "EQUIPADO" header.
  const above = [];
  let prevTop = a.y;
  for (let i = idx - 1; i >= 0; i--) {
    const l = sorted[i];
    if (l.y < col.top) break;
    if (prevTop - (l.y + l.h) > Math.max(26, lineH * 2.2)) break;
    above.unshift(l);
    prevTop = l.y;
    if (above.length >= 4) break;
  }

  // Down: everything until a large vertical gap (end of the tooltip).
  const below = [];
  let prevBottom = a.y + a.h;
  const gapMax = Math.max(64, lineH * 4.5);
  for (let i = idx + 1; i < sorted.length; i++) {
    const l = sorted[i];
    if (l === a) continue;
    if (l.y - prevBottom > gapMax) break;
    below.push(l);
    prevBottom = Math.max(prevBottom, l.y + l.h);
  }
  return { above, below, lineH };
}

function parseTooltip(col, lines, db) {
  const { above, below, lineH } = collectColumnLines(col, lines);
  const anchorLine = col.anchor.line;
  const type = col.anchor.type;

  let equipped = false;
  const nameLines = [];
  for (const l of above) {
    const t = cleanText(l.t);
    if (EQUIPPED_RX.test(t)) {
      equipped = true;
      continue;
    }
    if (t.length < 2) continue;
    nameLines.push(l);
  }
  const name = nameLines.map((l) => cleanText(l.t)).join(' ').trim();
  const nameColor = nameLines.length ? colorFamily(nameLines[0].c) : 'none';

  const item = {
    name,
    nameColor,
    typeLine: cleanText(anchorLine.t),
    family: type.family,
    itemType: type.type,
    rarity: type.rarity,
    ancestral: Boolean(type.ancestral),
    equipped,
    itemPower: 0,
    requiredLevel: 0,
    emptySockets: 0,
    baseStats: [],
    affixes: [],
    aspect: null,
    unique: null,
    namedItem: null,
    powerText: '',
    unknownLines: [],
    rect: null,
    lineHeight: lineH
  };

  const paragraphs = [];
  let para = [];
  const flushPara = () => {
    if (para.length) paragraphs.push(para);
    para = [];
  };

  for (let i = 0; i < below.length; i++) {
    const l = below[i];
    const t = cleanText(l.t);
    if (!t) continue;

    if (EQUIPPED_RX.test(t)) {
      item.equipped = true;
      continue;
    }
    const ip = t.match(ITEM_POWER_RX);
    if (ip) {
      const n = extractNumbers(ip[1] || ip[2])[0];
      if (n) item.itemPower = n;
      flushPara();
      continue;
    }
    const req = t.match(REQ_LEVEL_RX);
    if (req) {
      item.requiredLevel = Number(req[1]) || 0;
      flushPara();
      continue;
    }
    if (SOCKET_RX.test(t)) {
      item.emptySockets += 1;
      flushPara();
      continue;
    }
    if (SELL_RX.test(t) || DURABILITY_RX.test(t) || FOOTER_RX.test(t) || QUALITY_RX.test(t)) {
      flushPara();
      continue;
    }
    if (BASE_STAT_RX.test(t) && !/^\s*\+/.test(t)) {
      item.baseStats.push({ text: t, value: extractNumbers(t)[0] || 0 });
      flushPara();
      continue;
    }

    // Affix: one line, or two when the game wraps a long affix.
    let match = db.matchAffix(t);
    let consumed = 0;
    if ((!match || match.score < 0.97) && i + 1 < below.length) {
      const next = below[i + 1];
      const joined = `${t} ${cleanText(next.t)}`;
      const sameBlock = next.y - (l.y + l.h) < lineH * 1.2 && Math.abs(next.x - l.x) < lineH * 3;
      if (sameBlock) {
        const m2 = db.matchAffix(joined);
        if (m2 && (!match || m2.score > match.score + 0.03)) {
          match = m2;
          consumed = 1;
        }
      }
    }
    // Affix lines carry a number or a bullet icon; a bare phrase is the tail of a power paragraph.
    const full = match ? (consumed ? `${t} ${cleanText(below[i + 1].t)}` : t) : '';
    const hasBullet = Array.isArray(l.b) && l.b.length >= 4 && l.b[3] >= 6;
    if (match && !/\d/.test(full) && !hasBullet && !/^(indestrut|indestructible)/i.test(full)) match = null;
    if (match) {
      flushPara();
      item.affixes.push({
        text: full,
        id: match.affix.id,
        key: match.affix.key,
        pt: match.affix.pt,
        value: extractNumbers(full)[0] ?? null,
        range: extractRange(full),
        greater: isGreaterBullet(l),
        bullet: colorFamily(l.b),
        textColor: colorFamily(l.c),
        score: Number(match.score.toFixed(3))
      });
      i += consumed;
      continue;
    }

    // Anything else: part of the legendary/unique power paragraph (or noise).
    const prev = para[para.length - 1];
    if (prev && l.y - (prev.y + prev.h) > lineH * 1.6) flushPara();
    para.push(l);
  }
  flushPara();

  // Legendary/unique power: the longest paragraph that matches an aspect or unique power.
  let bestPower = null;
  for (const p of paragraphs) {
    const text = p.map((l) => cleanText(l.t)).join(' ');
    const asp = db.matchAspect(text);
    const uni = db.matchUniqueDesc(text);
    const cand = [asp && { kind: 'aspect', ref: asp.aspect, score: asp.score }, uni && { kind: 'unique', ref: uni.unique, score: uni.score }]
      .filter(Boolean)
      .sort((x, y) => y.score - x.score)[0];
    if (cand && (!bestPower || cand.score > bestPower.score)) bestPower = { ...cand, text };
    if (!cand) item.unknownLines.push(text);
  }
  if (bestPower) {
    item.powerText = bestPower.text;
    if (bestPower.kind === 'aspect') item.aspect = { id: bestPower.ref.id, name: bestPower.ref.pt, score: Number(bestPower.score.toFixed(3)) };
    else item.unique = { id: bestPower.ref.id, name: bestPower.ref.pt, score: Number(bestPower.score.toFixed(3)) };
  }

  // Unique by name beats the power paragraph (names are short and OCR well).
  if (name && db.rarityRank(item.rarity) >= 4) {
    const byName = db.matchUniqueName(name);
    if (byName) item.unique = { id: byName.unique.id, name: byName.unique.pt, score: Number(byName.score.toFixed(3)) };
  }
  if (name && (item.family === 'charm' || item.family === 'seal')) {
    const named = db.matchNamedItem(name);
    if (named) item.namedItem = { id: named.item.id, name: named.item.pt, set: named.item.set || null };
  }

  item.rect = rectOf([...nameLines, anchorLine, ...below].filter(Boolean));
  item.hash = crypto
    .createHash('sha1')
    .update([normalize(item.name), item.typeLine, item.itemPower, ...item.affixes.map((a) => `${a.key}:${a.value}`)].join('|'))
    .digest('hex')
    .slice(0, 16);
  return item;
}

/**
 * Main entry: OCR scan -> { tooltips, hovered, equipped }.
 * `cursor` (screen px) picks the hovered tooltip; `excludeRects` drops our own windows.
 */
function parseScan(scan, db, { cursor = null, excludeRects = [] } = {}) {
  if (!scan || !Array.isArray(scan.lines)) return { tooltips: [], hovered: null, equipped: [] };
  const lines = scan.lines
    .filter((l) => l && typeof l.t === 'string' && l.t.trim().length >= 2)
    .filter((l) => !inRects(l, excludeRects));

  const columns = findTooltipColumns(lines, db);
  const tooltips = columns.map((c) => parseTooltip(c, lines, db)).filter((t) => t.typeLine);

  const notEquipped = tooltips.filter((t) => !t.equipped);
  const pool = notEquipped.length ? notEquipped : tooltips;
  let hovered = null;
  if (pool.length) {
    if (cursor) {
      const dist = (t) => {
        const r = t.rect;
        const dx = cursor.x < r.x ? r.x - cursor.x : cursor.x > r.x + r.w ? cursor.x - (r.x + r.w) : 0;
        const dy = cursor.y < r.y ? r.y - cursor.y : cursor.y > r.y + r.h ? cursor.y - (r.y + r.h) : 0;
        return Math.hypot(dx, dy);
      };
      hovered = [...pool].sort((a, b) => dist(a) - dist(b))[0];
    } else {
      hovered = pool[0];
    }
  }
  return { tooltips, hovered, equipped: tooltips.filter((t) => t.equipped && t !== hovered) };
}

module.exports = { parseScan, colorFamily, isGreaterBullet, cleanText };
