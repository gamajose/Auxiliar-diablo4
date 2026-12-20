'use strict';

/**
 * Text helpers shared by the game database, the tooltip parser and the build importers.
 * OCR output and game strings are compared through a "canonical key": lowercase, no accents,
 * no numbers/symbols and no filler words, so "+12,5% de dano crítico" and "+#% de dano crítico"
 * both become "dano critico".
 */

const STOPWORDS = new Set([
  // pt-BR
  'de', 'da', 'do', 'das', 'dos', 'a', 'o', 'as', 'os', 'e', 'em', 'no', 'na', 'nos', 'nas',
  'para', 'por', 'com', 'um', 'uma', 'ao', 'aos', 'se', 'que',
  // en-US
  'the', 'of', 'to', 'and', 'a', 'an', 'for', 'with', 'by', 'in', 'on', 'your', 'you'
]);

function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Lowercase, no accents, single spaces. */
function normalize(s) {
  return stripAccents(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Comparable key with numbers, symbols and filler words removed. */
function canonicalKey(s) {
  const words = normalize(s)
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w.length > 1 && !STOPWORDS.has(w));
  return words.join(' ');
}

/** Lowercase slug ("Maximum Life" -> "maximum-life"), used by Mobalytics ids. */
function slugify(s) {
  return normalize(s)
    .replace(/['’]/g, '')
    .replace(/[#%+]/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const bigramCache = new Map();

function bigrams(s) {
  const cached = bigramCache.get(s);
  if (cached) return cached;
  const out = new Map();
  const str = ` ${s} `;
  for (let i = 0; i < str.length - 1; i++) {
    const g = str.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  out.total = str.length - 1;
  if (bigramCache.size > 50000) bigramCache.clear();
  bigramCache.set(s, out);
  return out;
}

/** Sørensen–Dice similarity on character bigrams (0..1). Robust to OCR letter swaps. */
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  let A = bigrams(a);
  let B = bigrams(b);
  if (A.size > B.size) [A, B] = [B, A];
  let inter = 0;
  for (const [g, n] of A) {
    const m = B.get(g);
    if (m) inter += Math.min(n, m);
  }
  const total = A.total + B.total;
  return total ? (2 * inter) / total : 0;
}

/**
 * Numbers in a tooltip line, pt-BR or en-US formatted: "1.234" / "1,234" (thousands),
 * "12,5" / "12.5" (decimal). Range hints like "[10 - 15]" are dropped first.
 */
function extractNumbers(line) {
  const clean = String(line || '').replace(/\[[^\]]*\]/g, ' ');
  const matches = clean.match(/\d[\d.,]*/g) || [];
  return matches
    .map((m) => {
      let t = m.replace(/[.,]$/, '');
      if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '');
      else t = t.replace(',', '.');
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    })
    .filter((n) => n !== null);
}

/** "[10 - 15]" / "[10,5 - 15]" range shown by the game's advanced tooltip, if present. */
function extractRange(line) {
  const m = String(line || '').match(/\[\s*([\d.,]+)\s*[-–]\s*([\d.,]+)\s*\]/);
  if (!m) return null;
  const toNum = (t) => Number(t.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  const min = toNum(m[1]);
  const max = toNum(m[2]);
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

module.exports = {
  STOPWORDS,
  stripAccents,
  normalize,
  canonicalKey,
  slugify,
  similarity,
  extractNumbers,
  extractRange
};
