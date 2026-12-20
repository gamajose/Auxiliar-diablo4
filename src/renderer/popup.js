'use strict';

(() => {
  const { icon, esc, VERDICTS, FAMILY_ICON, affixText, formatNum, signed } = window.D4UI;
  const card = document.getElementById('card');

  function affixRows(ev, item) {
    const best = ev.best;
    if (!best) {
      return (item.affixes || [])
        .map((a) => `<div class="row extra">${icon('minus')}<span class="txt">${esc(affixText(a.pt, a.value))}</span>${a.greater ? icon('star', 'ga') : ''}</div>`)
        .join('');
    }
    const rows = [];
    for (const m of best.matched) {
      rows.push(`<div class="row hit">${icon('check')}<span class="txt">${esc(affixText(m.pt, m.value))}</span>${m.greater ? icon('star', 'ga') : m.wantGreater ? icon('star', 'want-ga') : ''}</div>`);
    }
    for (const t of best.temperedHits || []) {
      rows.push(`<div class="row hit temper">${icon('anvil')}<span class="txt">${esc(affixText(t.pt, t.value))}</span></div>`);
    }
    for (const m of best.missing.slice(0, Math.max(0, best.capacity - best.matched.length + 1))) {
      rows.push(`<div class="row miss">${icon('x')}<span class="txt">${esc(affixText(m.pt, null))}</span>${m.wantGreater ? icon('star', 'want-ga') : ''}</div>`);
    }
    for (const x of best.extra) {
      rows.push(`<div class="row extra">${icon('minus')}<span class="txt">${esc(affixText(x.pt, x.value))}</span>${x.greater ? icon('star', 'ga') : ''}</div>`);
    }
    return rows.join('');
  }

  function compareBlock(ev) {
    const c = ev.compare;
    if (!c) return '';
    const cls = c.delta > 0 ? 'pos' : c.delta < 0 ? 'neg' : 'eq';
    const rows = (c.values || [])
      .map((v) => {
        let d = '';
        if (v.onlyItem) d = `<span class="d new">${icon('plus')}</span>`;
        else if (v.onlyEquipped) d = `<span class="d lost">${icon('minus')}</span>`;
        else if (v.diff !== null && v.diff !== 0) d = `<span class="d ${v.diff > 0 ? 'pos' : 'neg'}">${signed(v.diff)}</span>`;
        else return '';
        return `<div class="cmp-row"><span class="txt">${esc(affixText(v.pt, v.item ?? v.equipped))}</span>${d}</div>`;
      })
      .filter(Boolean)
      .join('');
    const ip = c.itemPowerDelta ? `<span class="pill">${icon('bolt')}${signed(c.itemPowerDelta)}</span>` : '';
    return `<div class="block">
      <div class="block-title">${icon('compare')}${esc(c.equippedName || '')}</div>
      <div class="cmp"><span class="delta ${cls}">${c.delta > 0 ? '▲' : c.delta < 0 ? '▼' : '='} ${Math.abs(c.delta)}</span>
        <span class="cmp-sub">${c.equippedScore} → ${ev.score}</span>${ip}</div>
      ${rows ? `<div class="cmp-rows">${rows}</div>` : ''}
    </div>`;
  }

  function render(p) {
    const { item, eval: ev } = p;
    const v = VERDICTS[ev.verdict] || VERDICTS.unknown;
    card.style.setProperty('--vc', v.color);
    card.style.setProperty('--vglow', v.glow);
    card.style.setProperty('--vbg', v.glow.replace(/[\d.]+\)$/, '0.16)'));

    const famIcon = FAMILY_ICON[item.family] || 'tag';
    const gaCount = (item.affixes || []).filter((a) => a.greater).length;
    const pills = [
      item.itemPower ? `<span class="pill">${icon('bolt')}${formatNum(item.itemPower)}</span>` : '',
      item.ancestral ? `<span class="pill anc">${icon('skull')}</span>` : '',
      gaCount ? `<span class="pill ga">${icon('star')}${gaCount}</span>` : '',
      item.emptySockets ? `<span class="pill">${'◯'.repeat(item.emptySockets)}</span>` : ''
    ].join('');

    let powerBlock = '';
    if (ev.unique) {
      powerBlock = `<div class="block"><div class="block-title">${icon('star')}${ev.unique.inBuild ? icon('check', 'v-good') : ''}</div><div class="aspect-name ${ev.unique.inBuild ? 'in' : ''}">${esc(ev.unique.name)}</div></div>`;
    } else if (ev.aspect) {
      powerBlock = `<div class="block"><div class="block-title">${icon('gem')}${ev.aspect.inBuild ? icon('check', 'v-good') : ''}</div><div class="aspect-name ${ev.aspect.inBuild ? 'in' : ''}">${esc(ev.aspect.name)}</div></div>`;
    } else if (ev.set) {
      powerBlock = `<div class="block"><div class="block-title">${icon('sets')}${ev.set.inBuild ? icon('check', 'v-good') : ''}</div><div class="aspect-name ${ev.set.inBuild ? 'in' : ''}">${esc(ev.set.name)}</div></div>`;
    }

    card.innerHTML = `
      <div class="head">
        <div class="badge">${icon(v.icon)}</div>
        <div class="head-main">
          <div class="verdict">${v.label}</div>
          <div class="slotline">${icon(famIcon)}<span>${esc(ev.slotLabel || item.typeLine || '')}</span></div>
        </div>
        <div class="score">${ev.verdict === 'unknown' ? '' : ev.score}</div>
      </div>
      <div class="name r-${esc(item.rarity)}">${esc(item.name || item.typeLine)}</div>
      <div class="meta">${pills}</div>
      <div class="rows">${affixRows(ev, item)}</div>
      ${powerBlock}
      ${compareBlock(ev)}
      ${p.build ? `<div class="foot">${icon('build')}<span>${esc(p.build.name)} · ${esc(p.build.variant)}</span></div>` : ''}
    `;
    card.classList.remove('hidden');
    // restart the entry animation
    card.style.animation = 'none';
    void card.offsetWidth;
    card.style.animation = '';
    // let the window follow the card height (the window ignores the mouse, so only looks matter)
    requestAnimationFrame(() => window.d4.popupHeight(Math.ceil(card.getBoundingClientRect().height) + 12));
  }

  window.d4.onPopup(render);
  window.d4.onSound((s) => window.D4UI.playVerdict(s.verdict, s.volume));
})();
