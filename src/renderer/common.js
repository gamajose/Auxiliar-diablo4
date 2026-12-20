'use strict';

/* Shared renderer helpers: SVG icon set, verdict/rarity metadata, sound synth. */

(function () {
  const S = (body, extra = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;

  const ICONS = {
    eye: S('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: S('<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
    sound: S('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.4 5.6a9 9 0 0 1 0 12.8"/>'),
    mute: S('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>'),
    grid: S('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
    lock: S('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    unlock: S('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/>'),
    move: S('<path d="M12 2v20M2 12h20"/><path d="m9 5 3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>'),
    star: S('<path d="m12 2.8 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9z" fill="currentColor" stroke="none"/>'),
    up: S('<circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 4-4 4 4M12 8.5V17"/>'),
    check: S('<path d="m4.5 12.5 4.8 4.8L19.5 7"/>', 'stroke-width="2.6"'),
    gem: S('<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M12 21 8 9l4-6 4 6z"/>'),
    x: S('<path d="M6 6l12 12M18 6 6 18"/>', 'stroke-width="2.6"'),
    question: S('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9a2.8 2.8 0 0 1 5.4 1c0 2-2.7 2.3-2.7 4"/><path d="M12 17.5h.01"/>'),
    scan: S('<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 12h10"/>'),
    sword: S('<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/>'),
    helm: S('<path d="M4 13a8 8 0 0 1 16 0v4h-5v-3H9v3H4z"/><path d="M12 5v6"/>'),
    chest: S('<path d="M7 3 3 6v6l3 1v8h12v-8l3-1V6l-4-3-2 3h-6z"/>'),
    gloves: S('<path d="M7 21v-6L5 9a1.5 1.5 0 0 1 2.8-1L9 11V4.5a1.5 1.5 0 0 1 3 0V10V3.5a1.5 1.5 0 0 1 3 0V10V5a1.5 1.5 0 0 1 3 0v9l-2 7z"/>'),
    pants: S('<path d="M6 3h12l1 18h-5l-2-11-2 11H5z"/><path d="M6 7h12"/>'),
    boots: S('<path d="M7 3h6v9l6 3a2 2 0 0 1 1 2v2H4v-4l3-2z"/><path d="M4 19h16"/>'),
    amulet: S('<path d="M5 3c0 5 3 8 7 9 4-1 7-4 7-9"/><path d="m12 13 3 3-3 5-3-5z"/>'),
    ring: S('<circle cx="12" cy="14" r="7"/><path d="m9 4 3 3 3-3-3-2z"/>'),
    shield: S('<path d="M12 21s8-3.5 8-10V5l-8-3-8 3v6c0 6.5 8 10 8 10z"/>'),
    seal: S('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/>'),
    charm: S('<path d="M12 2 4 7v10l8 5 8-5V7z"/><path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4"/>'),
    link: S('<path d="M10 14a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1 1"/><path d="M14 10a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1-1"/>'),
    download: S('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>'),
    paste: S('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h4"/>'),
    bin: S('<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>'),
    refresh: S('<path d="M20 11a8 8 0 0 0-14.6-4.4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.4L21 15"/><path d="M21 20v-5h-5"/>'),
    search: S('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    compare: S('<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/><path d="M10 12h4"/>'),
    gear: S('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    history: S('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'),
    sets: S('<circle cx="8" cy="8" r="5"/><circle cx="16" cy="16" r="5"/><path d="M11.5 11.5 12.5 12.5"/>'),
    build: S('<path d="M12 21s8-3.5 8-10V5l-8-3-8 3v6c0 6.5 8 10 8 10z"/><path d="m9 8 6 6M15 8l-6 6"/>'),
    anvil: S('<path d="M3 7h13a5 5 0 0 1-5 5v3h3v3H6v-3h3v-3a6 6 0 0 1-6-5z"/><path d="M16 7h5"/>'),
    spark: S('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'),
    play: S('<path d="M7 4v16l13-8z" fill="currentColor"/>'),
    close: S('<path d="M6 6l12 12M18 6 6 18"/>'),
    plus: S('<path d="M12 5v14M5 12h14"/>'),
    minus: S('<path d="M5 12h14"/>'),
    bolt: S('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
    filter: S('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'),
    skull: S('<path d="M12 2a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6" fill="currentColor"/><circle cx="15" cy="11" r="1.6" fill="currentColor"/><path d="M10 19v2M14 19v2"/>'),
    external: S('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    tag: S('<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.5"/>')
  };

  const FAMILY_ICON = {
    helm: 'helm',
    chest: 'chest',
    gloves: 'gloves',
    pants: 'pants',
    boots: 'boots',
    amulet: 'amulet',
    ring: 'ring',
    weapon: 'sword',
    offhand: 'shield',
    seal: 'seal',
    charm: 'charm'
  };

  const VERDICTS = {
    perfect: { icon: 'star', color: '#f5c04a', glow: 'rgba(245,192,74,.55)', label: 'PERFEITO' },
    upgrade: { icon: 'up', color: '#39e08a', glow: 'rgba(57,224,138,.45)', label: 'UPGRADE' },
    good: { icon: 'check', color: '#9bd65f', glow: 'rgba(155,214,95,.38)', label: 'SERVE' },
    keep: { icon: 'gem', color: '#ef8a3c', glow: 'rgba(239,138,60,.38)', label: 'GUARDAR' },
    trash: { icon: 'x', color: '#7d7268', glow: 'rgba(125,114,104,.25)', label: 'LIXO' },
    unknown: { icon: 'question', color: '#8f8a84', glow: 'rgba(143,138,132,.2)', label: '?' }
  };
  const VERDICT_ORDER = ['perfect', 'upgrade', 'good', 'keep', 'trash', 'unknown'];

  const RARITY = {
    Normal: '#d6d0c4',
    Magic: '#7f9bff',
    Rare: '#f2d553',
    Legendary: '#ef8a3c',
    Set: '#4fd27a',
    Unique: '#d8b77a',
    Mythic: '#c79bff',
    MythicUnique: '#c79bff'
  };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function icon(name, cls = '') {
    return `<span class="ic ${cls}">${ICONS[name] || ''}</span>`;
  }

  function mxIcon(id) {
    return id ? `d4icon://mx/${id}` : '';
  }

  /** "+#% de velocidade de movimento" with the value put back in. */
  function affixText(pt, value) {
    const text = String(pt || '');
    if (value === null || value === undefined || value === '') return text.replace(/#/g, 'X');
    return text.replace('#', formatNum(value)).replace(/#/g, 'X');
  }

  function formatNum(n) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
    const x = Number(n);
    return Math.abs(x) >= 1000 ? x.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : x.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }

  function signed(n) {
    if (n === null || n === undefined) return '';
    return `${n > 0 ? '+' : ''}${formatNum(n)}`;
  }

  function timeAgo(ts) {
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.round(s / 60)}min`;
    if (s < 86400) return `${Math.round(s / 3600)}h`;
    return `${Math.round(s / 86400)}d`;
  }

  // ---------------- Sound (WebAudio synth, no files) ----------------
  let ctx = null;
  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function bell(ac, out, freq, start, dur, gain) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    g.connect(out);
    for (const [mult, amp, type] of [[1, 1, 'sine'], [2.01, 0.35, 'sine'], [3.98, 0.12, 'triangle']]) {
      const o = ac.createOscillator();
      const og = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, start);
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(start);
      o.stop(start + dur + 0.05);
    }
  }

  function playVerdict(verdict, volume = 0.6) {
    const ac = audio();
    const out = ac.createGain();
    out.gain.value = Math.max(0, Math.min(1, volume)) * 0.5;
    out.connect(ac.destination);
    const t = ac.currentTime + 0.02;
    if (verdict === 'perfect') {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(ac, out, f, t + i * 0.075, 1.1 - i * 0.08, 0.5));
      bell(ac, out, 2093, t + 0.42, 0.9, 0.18);
    } else if (verdict === 'upgrade') {
      bell(ac, out, 783.99, t, 0.5, 0.5);
      bell(ac, out, 1174.7, t + 0.11, 0.8, 0.5);
    } else if (verdict === 'good') {
      bell(ac, out, 1318.5, t, 0.55, 0.45);
    } else if (verdict === 'keep') {
      bell(ac, out, 440, t, 0.6, 0.45);
      bell(ac, out, 659.25, t + 0.09, 0.5, 0.3);
    } else if (verdict === 'trash') {
      bell(ac, out, 196, t, 0.25, 0.25);
    }
  }

  window.D4UI = { ICONS, FAMILY_ICON, VERDICTS, VERDICT_ORDER, RARITY, esc, icon, mxIcon, affixText, formatNum, signed, timeAgo, playVerdict };
})();
