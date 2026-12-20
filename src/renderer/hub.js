'use strict';

(() => {
  const { icon, esc, VERDICTS, VERDICT_ORDER, FAMILY_ICON, mxIcon, affixText, formatNum, signed, timeAgo, playVerdict } = window.D4UI;
  const $ = (id) => document.getElementById(id);

  const TAB_ICONS = { build: 'build', drops: 'history', sets: 'sets', import: 'download', reader: 'scan', settings: 'gear' };
  const FAMILIES = ['helm', 'chest', 'gloves', 'pants', 'boots', 'amulet', 'ring', 'weapon', 'offhand', 'charm', 'seal'];

  let state = null;
  let lastScan = null;
  const ui = {
    tab: 'build',
    slot: null,
    dropId: null,
    pinnedId: null,
    verdicts: new Set(),
    families: new Set(),
    q: '',
    importing: false
  };

  // ---------------------------------------------------------------- tabs
  document.querySelectorAll('.tabbtn').forEach((b) => {
    b.innerHTML = icon(TAB_ICONS[b.dataset.tab]);
    b.onclick = () => switchTab(b.dataset.tab);
  });

  function switchTab(tab) {
    ui.tab = tab;
    document.querySelectorAll('.tabbtn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${tab}`));
    render();
    if (tab === 'reader' && !lastScan) window.d4.lastScan().then((d) => d && ((lastScan = d), renderReader()));
    if (tab === 'import') setTimeout(() => $('iUrl').focus(), 50);
  }

  function variant() {
    if (!state || !state.build) return null;
    return state.build.variants[state.variantIndex] || state.build.variants[0];
  }

  function slotIconHtml(s, size = 48) {
    if (s.img) return `<img src="${mxIcon(s.img)}" width="${size}" height="${size}" alt="" />`;
    if (s.iconUrl) return `<img src="${esc(s.iconUrl)}" width="${size}" height="${size}" alt="" />`;
    return icon(FAMILY_ICON[s.family] || 'tag');
  }

  function ringHtml(score, verdict) {
    const v = VERDICTS[verdict] || VERDICTS.unknown;
    return `<div class="ring" style="--p:${Math.max(0, Math.min(100, score || 0))};--c:${v.color}"><span style="color:${v.color}">${score ?? '—'}</span></div>`;
  }

  // ---------------------------------------------------------------- build tab
  function renderBuild() {
    const b = state && state.build;
    const v = variant();
    const has = Boolean(b && v);
    for (const id of ['bSkills']) $(id).classList.toggle('hidden', !has);
    document.querySelector('#tab-build .bhead').classList.toggle('hidden', !has);
    document.querySelector('#tab-build .bbody').classList.toggle('hidden', !has);
    $('bEmpty').classList.toggle('hidden', has);
    if (!has) {
      $('bEmpty').innerHTML = `<button id="bEmptyGo">${icon('download')}</button>`;
      $('bEmptyGo').onclick = () => switchTab('import');
      return;
    }

    $('bClass').textContent = (b.className || '?').slice(0, 1);
    $('bName').textContent = b.name;
    $('bSub').textContent = `${b.className || ''} · ${b.source}`;
    $('bLink').innerHTML = icon('external');
    $('bLink').onclick = () => window.d4.openLink(b.url);
    $('bVariants').innerHTML = b.variants
      .map((x, i) => `<button data-i="${i}" class="${i === state.variantIndex ? 'active' : ''}">${esc(x.name)}</button>`)
      .join('');
    $('bVariants').querySelectorAll('button').forEach((btn) => (btn.onclick = () => window.d4.selectVariant(Number(btn.dataset.i))));

    $('bSkills').innerHTML = (v.skills || [])
      .map((s) => {
        const src = s.icon ? mxIcon(s.icon) : s.iconUrl || '';
        return `<div class="skill" title="${esc(s.name)}"><div class="sk-ic">${src ? `<img src="${esc(src)}" alt="" />` : icon('bolt')}</div><div class="sk-name">${esc(s.name)}</div></div>`;
      })
      .join('');

    const order = state.slotOrder || [];
    const slots = [...v.slots].sort((a, b2) => order.indexOf(a.slot) - order.indexOf(b2.slot));
    if (!ui.slot || !slots.some((s) => s.slot === ui.slot)) ui.slot = slots[0] ? slots[0].slot : null;
    const eqEval = state.equippedEval || {};
    $('bDoll').innerHTML = slots
      .map((s) => {
        const ev = eqEval[s.slot];
        const vc = ev ? (VERDICTS[ev.verdict] || VERDICTS.unknown).color : '';
        const name = s.itemName || (s.aspects[0] && s.aspects[0].name) || '';
        return `<button class="slot ${s.slot === ui.slot ? 'active' : ''}" data-slot="${s.slot}">
          <div class="s-ic">${slotIconHtml(s)}</div>
          <div class="s-txt">
            <div class="s-label">${icon(FAMILY_ICON[s.family] || 'tag')}${esc(s.label)}</div>
            <div class="s-name r-${esc(s.rarity)}">${esc(name)}</div>
          </div>
          ${ev ? `<span class="s-eq" style="color:${vc}">${ev.score}</span>` : ''}
        </button>`;
      })
      .join('');
    $('bDoll').querySelectorAll('.slot').forEach((el) => (el.onclick = () => {
      ui.slot = el.dataset.slot;
      renderBuild();
    }));
    renderSlotDetail(slots.find((s) => s.slot === ui.slot));
  }

  function affList(list, kind) {
    return list
      .map((a, i) => {
        const lead = kind === 'tmp' ? icon('anvil') : `<span class="n">${i + 1}</span>`;
        return `<div class="aff ${kind}">${lead}<span class="t">${esc(affixText(a.pt, null))}</span>${a.greater ? icon('star', 'ga') : ''}</div>`;
      })
      .join('');
  }

  async function renderSlotDetail(s) {
    const box = $('bDetail');
    if (!s) {
      box.innerHTML = `<div class="empty">${icon('build')}</div>`;
      return;
    }
    const name = s.itemName || (s.aspects[0] && s.aspects[0].name) || s.label;
    let power = '';
    if (s.unique) power += `<div class="powertxt uniq"><b>${esc(s.unique.name)}</b>${esc(affixText(s.unique.desc, null))}</div>`;
    for (const a of s.aspects || []) power += `<div class="powertxt" style="margin-top:6px"><b>${esc(a.name)}</b>${esc(affixText(a.desc || '', null))}</div>`;
    const sockets = (s.sockets || []).length ? `<div class="chiprow">${s.sockets.map((x) => `<span class="mini-chip">${icon('gem')}${esc(prettyId(x))}</span>`).join('')}</div>` : '';

    box.innerHTML = `
      <div class="d-title">
        <div class="d-ic">${slotIconHtml(s, 54)}</div>
        <div><div class="d-name r-${esc(s.rarity)}">${esc(name)}</div>
        <div class="d-sub">${icon(FAMILY_ICON[s.family] || 'tag')}${esc(s.label)}${s.itemTypeName ? ` · ${esc(s.itemTypeName)}` : ''}${s.set ? ` · <span class="r-Set">${esc(s.set.name)}</span>` : ''}</div></div>
      </div>
      ${power ? `<div class="d-sec">${power}</div>` : ''}
      ${s.affixes.length ? `<div class="d-sec"><div class="d-sec-t">${icon('tag')}<span class="grow"></span>${icon('star', 'v-perfect')}${s.affixes.filter((a) => a.greater).length}</div>${affList(s.affixes, '')}</div>` : ''}
      ${s.implicits.length ? `<div class="d-sec"><div class="d-sec-t">${icon('shield')}</div>${affList(s.implicits, '')}</div>` : ''}
      ${s.tempered.length ? `<div class="d-sec"><div class="d-sec-t">${icon('anvil')}</div>${affList(s.tempered, 'tmp')}</div>` : ''}
      ${sockets ? `<div class="d-sec"><div class="d-sec-t">${icon('gem')}</div>${sockets}</div>` : ''}
      <div class="d-sec" id="eqSec"></div>
    `;

    const eq = state.equipped && state.equipped[s.slot];
    const sec = $('eqSec');
    if (!eq) {
      sec.innerHTML = `<div class="d-sec-t">${icon('chest')}</div><div class="eqcard" style="opacity:.45;display:flex;justify-content:center">${icon('question')}</div>`;
      return;
    }
    const ev = await window.d4.evaluateEquipped(s.slot);
    if (!ev || ui.slot !== s.slot) return;
    const best = ev.best;
    const hits = best ? best.matched.map((m) => `<div class="aff hit">${icon('check')}<span class="t">${esc(affixText(m.pt, m.value))}</span>${m.greater ? icon('star', 'ga') : ''}</div>`).join('') : '';
    const miss = best ? best.missing.slice(0, 6).map((m) => `<div class="aff miss">${icon('x')}<span class="t">${esc(affixText(m.pt, null))}</span></div>`).join('') : '';
    sec.innerHTML = `
      <div class="d-sec-t">${icon('chest')}<span class="grow"></span><span>${timeAgo(eq.at)}</span>
        <button class="ibtn danger" id="eqClear" title="Esquecer" style="width:26px;height:26px">${icon('bin')}</button></div>
      <div class="eqcard">
        <div class="eqhead">${ringHtml(ev.score, ev.verdict)}<div class="eqname r-${esc(eq.item.rarity)}">${esc(eq.item.name || eq.item.typeLine)}</div>
        ${eq.item.itemPower ? `<span class="mini-chip">${icon('bolt')}${formatNum(eq.item.itemPower)}</span>` : ''}</div>
        <div style="margin-top:8px">${hits}${miss}</div>
      </div>`;
    $('eqClear').onclick = () => window.d4.clearEquipped(s.slot);
  }

  function prettyId(id) {
    return String(id || '')
      .replace(/^(Gem_|Rune_|Item_Rune_)/, '')
      .replace(/_/g, ' ');
  }

  // ---------------------------------------------------------------- drops tab
  function filteredHistory() {
    const h = (state && state.history) || [];
    const q = ui.q.trim().toLowerCase();
    return h.filter((x) => {
      const v = (x.eval && x.eval.verdict) || 'unknown';
      if (ui.verdicts.size && !ui.verdicts.has(v)) return false;
      if (ui.families.size && !ui.families.has(x.item.family)) return false;
      if (q) {
        const hay = `${x.item.name} ${x.item.typeLine} ${(x.item.affixes || []).map((a) => a.pt).join(' ')} ${x.item.aspect ? x.item.aspect.name : ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderDropsToolbar() {
    const h = (state && state.history) || [];
    const count = (fn) => h.filter(fn).length;
    $('fVerdicts').innerHTML = VERDICT_ORDER.filter((v) => v !== 'unknown')
      .map((v) => {
        const meta = VERDICTS[v];
        const n = count((x) => x.eval && x.eval.verdict === v);
        return `<button class="chip ${ui.verdicts.has(v) ? 'on' : ''}" data-v="${v}" style="color:${meta.color}" title="${meta.label}">${icon(meta.icon)}<span class="cnt">${n}</span></button>`;
      })
      .join('');
    $('fVerdicts').querySelectorAll('.chip').forEach((c) => (c.onclick = () => {
      toggleSet(ui.verdicts, c.dataset.v);
      renderDrops();
    }));
    const fams = FAMILIES.filter((f) => h.some((x) => x.item.family === f));
    $('fFamilies').innerHTML = fams
      .map((f) => `<button class="chip ${ui.families.has(f) ? 'on' : ''}" data-f="${f}" style="color:var(--text-2)">${icon(FAMILY_ICON[f])}</button>`)
      .join('');
    $('fFamilies').querySelectorAll('.chip').forEach((c) => (c.onclick = () => {
      toggleSet(ui.families, c.dataset.f);
      renderDrops();
    }));
  }

  function toggleSet(set, v) {
    if (set.has(v)) set.delete(v);
    else set.add(v);
  }

  function renderDrops() {
    renderDropsToolbar();
    const list = filteredHistory();
    if (!list.some((x) => x.id === ui.dropId)) ui.dropId = list[0] ? list[0].id : null;
    $('dList').innerHTML = list.length
      ? list
          .map((x) => {
            const v = (x.eval && x.eval.verdict) || 'unknown';
            const meta = VERDICTS[v];
            const ga = (x.item.affixes || []).filter((a) => a.greater).length;
            return `<div class="drow ${x.id === ui.dropId ? 'active' : ''} ${x.id === ui.pinnedId ? 'pinned' : ''}" data-id="${x.id}">
              <div class="vi" style="color:${meta.color}">${icon(meta.icon)}</div>
              <div class="dn"><b class="r-${esc(x.item.rarity)}">${esc(x.item.name || x.item.typeLine)}</b>
                <small>${icon(FAMILY_ICON[x.item.family] || 'tag')}${esc((x.eval && x.eval.slotLabel) || x.item.typeLine)}${x.item.itemPower ? ` · ${icon('bolt')}${formatNum(x.item.itemPower)}` : ''}${ga ? ` · <span class="v-perfect" style="display:inline-flex;gap:2px;align-items:center">${icon('star')}${ga}</span>` : ''}${x.item.ancestral ? ` · <span style="color:var(--blood-2);display:inline-flex">${icon('skull')}</span>` : ''}</small></div>
              <div class="ds" style="color:${meta.color}">${x.eval ? x.eval.score : ''}</div>
              <div class="dt">${timeAgo(x.at)}</div>
              <button class="pin" data-pin="${x.id}" title="Comparar">${icon('compare')}</button>
            </div>`;
          })
          .join('')
      : `<div class="empty">${icon('history')}</div>`;
    $('dList').querySelectorAll('.drow').forEach((row) => (row.onclick = (e) => {
      const pin = e.target.closest('[data-pin]');
      if (pin) {
        ui.pinnedId = ui.pinnedId === pin.dataset.pin ? null : pin.dataset.pin;
      } else {
        ui.dropId = row.dataset.id;
      }
      renderDrops();
    }));
    renderDropDetail();
  }

  async function renderDropDetail() {
    const box = $('dDetail');
    const h = (state && state.history) || [];
    const x = h.find((e) => e.id === ui.dropId);
    if (!x) {
      box.innerHTML = `<div class="empty">${icon('scan')}</div>`;
      return;
    }
    const pinned = ui.pinnedId && ui.pinnedId !== x.id ? h.find((e) => e.id === ui.pinnedId) : null;
    let ev = x.eval || {};
    if (pinned) {
      const res = await window.d4.evaluateHistory(x.id, pinned.id);
      if (res) ev = res;
      if (ui.dropId !== x.id) return;
    }
    const v = VERDICTS[ev.verdict] || VERDICTS.unknown;
    const it = x.item;
    const best = ev.best;
    const rows = [];
    if (best) {
      for (const m of best.matched) rows.push(`<div class="aff hit">${icon('check')}<span class="t">${esc(affixText(m.pt, m.value))}</span>${m.greater ? icon('star', 'ga') : ''}</div>`);
      for (const t of best.temperedHits || []) rows.push(`<div class="aff hit tmp">${icon('anvil')}<span class="t">${esc(affixText(t.pt, t.value))}</span></div>`);
      for (const m of best.missing) rows.push(`<div class="aff miss">${icon('x')}<span class="t">${esc(affixText(m.pt, null))}</span>${m.wantGreater ? icon('star', 'want-ga') : ''}</div>`);
      for (const e2 of best.extra) rows.push(`<div class="aff miss">${icon('minus')}<span class="t">${esc(affixText(e2.pt, e2.value))}</span>${e2.greater ? icon('star', 'ga') : ''}</div>`);
    } else {
      for (const a of it.affixes || []) rows.push(`<div class="aff">${icon('minus')}<span class="t">${esc(affixText(a.pt, a.value))}</span>${a.greater ? icon('star', 'ga') : ''}</div>`);
    }
    let power = '';
    if (it.unique) power = `<div class="powertxt uniq"><b>${esc(it.unique.name)}</b>${esc(it.powerText || '')}</div>`;
    else if (it.aspect) power = `<div class="powertxt"><b>${esc(it.aspect.name)}</b>${esc(it.powerText || '')}</div>`;

    let cmp = '';
    const c = ev.compare;
    if (c) {
      const vals = (c.values || [])
        .map((q) => {
          let d = '';
          if (q.onlyItem) d = `<span class="v-good">${icon('plus')}</span>`;
          else if (q.onlyEquipped) d = `<span style="color:var(--blood-2)">${icon('minus')}</span>`;
          else if (q.diff) d = `<span style="color:${q.diff > 0 ? 'var(--upgrade)' : 'var(--blood-2)'};font-weight:700">${signed(q.diff)}</span>`;
          else return '';
          return `<div class="aff"><span class="t">${esc(affixText(q.pt, q.item ?? q.equipped))}</span>${d}</div>`;
        })
        .join('');
      const dc = c.delta > 0 ? 'var(--upgrade)' : c.delta < 0 ? 'var(--blood-2)' : 'var(--text-2)';
      cmp = `<div class="d-sec"><div class="vsbar">${icon('compare')}<b class="serif" style="flex:1">${esc(c.equippedName || '')}</b>
        <span class="serif" style="font-size:20px;font-weight:700;color:${dc}">${c.delta > 0 ? '▲' : c.delta < 0 ? '▼' : '='} ${Math.abs(c.delta)}</span>
        ${c.itemPowerDelta ? `<span class="mini-chip">${icon('bolt')}${signed(c.itemPowerDelta)}</span>` : ''}</div>${vals}</div>`;
    }

    box.innerHTML = `
      <div class="d-title">
        ${ringHtml(ev.score, ev.verdict)}
        <div style="flex:1;min-width:0"><div class="d-name r-${esc(it.rarity)}">${esc(it.name || it.typeLine)}</div>
        <div class="d-sub"><span style="color:${v.color};font-weight:700;letter-spacing:1px">${v.label}</span>${icon(FAMILY_ICON[it.family] || 'tag')}${esc(ev.slotLabel || '')}</div></div>
        <button class="ibtn danger" id="dDel" title="Remover">${icon('bin')}</button>
      </div>
      <div class="chiprow">
        <span class="mini-chip">${esc(it.typeLine)}</span>
        ${it.itemPower ? `<span class="mini-chip">${icon('bolt')}${formatNum(it.itemPower)}</span>` : ''}
        <span class="mini-chip">${icon('history')}${timeAgo(x.at)}</span>
      </div>
      <div class="d-sec">${rows.join('')}</div>
      ${power ? `<div class="d-sec">${power}</div>` : ''}
      ${cmp}
    `;
    $('dDel').onclick = () => window.d4.removeHistory(x.id);
  }

  $('fSearchIc').innerHTML = icon('search');
  $('fSearch').oninput = (e) => {
    ui.q = e.target.value;
    renderDrops();
  };
  $('dClear').innerHTML = icon('bin');
  $('dClear').onclick = () => window.d4.clearHistory();

  // ---------------------------------------------------------------- sets tab
  function renderSets() {
    const v = variant();
    const grid = $('sGrid');
    if (!v) {
      grid.innerHTML = `<div class="empty">${icon('sets')}</div>`;
      return;
    }
    const cards = (v.sets || []).map((s) => {
      const owned = new Map();
      for (const sl of v.slots) if (sl.set && sl.set.id === s.id) owned.set(sl.itemId, (owned.get(sl.itemId) || 0) + 1);
      const pieces = (s.pieceInfo || s.pieces.map((id) => ({ id }))).map((p) => {
        const n = owned.get(p.id) || 0;
        return `<div class="piece ${n ? 'have' : ''}" title="${esc(p.name || '')}">${p.img ? `<img src="${mxIcon(p.img)}" alt="" />` : icon('charm')}${n > 1 ? `<span class="x2">×${n}</span>` : ''}</div>`;
      });
      const bonuses = (s.bonuses || [])
        .map((b) => `<div class="bonus ${b.active ? 'on' : ''}"><span class="req">${b.required}</span><span>${esc(b.pt)}</span></div>`)
        .join('');
      return `<div class="scard"><div class="stitle">${icon('sets')}<b>${esc(s.name)}</b><span class="scount" style="color:var(--set)">${s.count}</span></div>
        <div class="pieces">${pieces.join('')}</div>${bonuses}</div>`;
    });
    const talis = v.slots.filter((s) => (s.family === 'charm' || s.family === 'seal') && !s.set);
    if (talis.length) {
      cards.push(`<div class="scard talis"><div class="stitle">${icon('charm')}<b style="color:var(--gold)">${talis.length}</b></div>
        ${talis.map((t) => `<div class="aff"><span class="d-ic" style="width:34px;height:34px;display:grid;place-items:center">${t.img ? `<img src="${mxIcon(t.img)}" width="32" height="32" alt=""/>` : icon(FAMILY_ICON[t.family])}</span><span class="t r-${esc(t.rarity)} serif" style="font-weight:700">${esc(t.itemName)}</span></div>`).join('')}</div>`);
    }
    grid.innerHTML = cards.length ? cards.join('') : `<div class="empty">${icon('sets')}</div>`;
  }

  // ---------------------------------------------------------------- import tab
  $('iLinkIc').innerHTML = icon('link');
  $('iPaste').innerHTML = icon('paste');
  $('iGo').innerHTML = icon('download');
  $('iPaste').onclick = async () => {
    $('iUrl').value = (await window.d4.readClipboard()).trim();
    $('iUrl').focus();
  };
  $('iUrl').onkeydown = (e) => {
    if (e.key === 'Enter') doImport();
  };
  $('iGo').onclick = () => doImport();

  async function doImport(url) {
    const target = (url || $('iUrl').value).trim();
    if (!target || ui.importing) return;
    ui.importing = true;
    $('iGo').disabled = true;
    $('iGo').innerHTML = icon('refresh', 'spin');
    $('iStatus').className = 'istatus';
    $('iStatus').innerHTML = `${icon('refresh', 'spin')}`;
    const res = await window.d4.importBuild(target);
    ui.importing = false;
    $('iGo').disabled = false;
    $('iGo').innerHTML = icon('download');
    if (res.ok) {
      $('iStatus').className = 'istatus ok';
      $('iStatus').innerHTML = `${icon('check')}<b class="serif">${esc(res.build.name)}</b><span>· ${res.build.variants}</span>`;
      $('iUrl').value = '';
    } else {
      $('iStatus').className = 'istatus err';
      $('iStatus').innerHTML = `${icon('x')}<span>${esc(res.error)}</span>`;
    }
  }

  function renderImport() {
    const list = (state && state.builds) || [];
    const active = state && state.build ? state.build.id : null;
    $('iList').innerHTML = list
      .map((b) => `<div class="bcard ${b.id === active ? 'active' : ''}">
        <div class="emblem serif">${esc((b.className || '?').slice(0, 1))}</div>
        <div class="bc-txt"><b>${esc(b.name)}</b><small><span class="src ${b.source === 'maxroll' ? 'mx' : 'mb'}">${esc(b.source)}</span>${esc(b.className || '')} · ${b.variants.length} · ${timeAgo(Date.parse(b.importedAt))}</small></div>
        <div class="acts">
          <button class="ibtn ${b.id === active ? 'on' : ''}" data-act="use" data-id="${esc(b.id)}" title="Usar">${icon('check')}</button>
          <button class="ibtn" data-act="re" data-id="${esc(b.id)}" title="Atualizar">${icon('refresh')}</button>
          <button class="ibtn" data-act="open" data-id="${esc(b.id)}" title="Abrir">${icon('external')}</button>
          <button class="ibtn danger" data-act="del" data-id="${esc(b.id)}" title="Remover">${icon('bin')}</button>
        </div></div>`)
      .join('');
    $('iList').querySelectorAll('[data-act]').forEach((btn) => (btn.onclick = async () => {
      const id = btn.dataset.id;
      const b = list.find((x) => x.id === id);
      if (btn.dataset.act === 'use') window.d4.selectBuild(id);
      if (btn.dataset.act === 'del') window.d4.removeBuild(id);
      if (btn.dataset.act === 'open' && b) window.d4.openLink(b.url);
      if (btn.dataset.act === 're' && b) {
        btn.innerHTML = icon('refresh', 'spin');
        await doImport(b.url);
      }
    }));
  }

  // ---------------------------------------------------------------- reader tab
  $('rScan').innerHTML = `${icon('scan')}<span class="kbd" style="background:rgba(0,0,0,.25)">Alt+D</span>`;
  $('rScan').onclick = async () => {
    $('rScan').disabled = true;
    await window.d4.scanNow();
    $('rScan').disabled = false;
  };

  function swatch(c) {
    if (!c || c.length < 3) return '<span class="sw" style="opacity:.2"></span>';
    return `<span class="sw" style="background:rgb(${c[0]},${c[1]},${c[2]})"></span>`;
  }

  function renderReader() {
    const d = lastScan;
    if (!d) {
      $('rStats').innerHTML = '';
      $('rShot').innerHTML = `<div class="empty">${icon('scan')}</div>`;
      $('rTips').innerHTML = '';
      $('rLines').innerHTML = '';
      return;
    }
    $('rStats').innerHTML = [
      `<span class="mini-chip">${icon('history')}${d.ms} ms</span>`,
      `<span class="mini-chip">${icon('tag')}${d.lines.length}</span>`,
      `<span class="mini-chip">${icon('compare')}${d.tooltips.length}</span>`,
      `<span class="mini-chip">${esc(d.lang || '')}</span>`,
      `<span class="mini-chip">${d.region.w}×${d.region.h}</span>`
    ].join('');
    $('rShot').innerHTML = d.image ? `<img src="${esc(d.image)}" alt="" />` : `<div class="empty">${icon('scan')}</div>`;
    $('rTips').innerHTML = d.tooltips
      .map((t) => `<div class="rtip"><div style="display:flex;gap:8px;align-items:center"><b class="r-${esc(t.rarity)}" style="flex:1">${esc(t.name || '—')}</b>${t.equipped ? `<span class="mini-chip">${icon('chest')}</span>` : ''}<span class="mini-chip">${icon('bolt')}${t.itemPower || '—'}</span></div>
        <div style="color:var(--text-2);margin:4px 0">${esc(t.typeLine)}</div>
        ${(t.affixes || []).map((a) => `<div class="aff">${a.greater ? icon('star', 'ga') : icon('minus')}<span class="t">${esc(a.text)}</span><span style="color:var(--muted)">${a.score}</span></div>`).join('')}
        ${t.aspect ? `<div class="aff">${icon('gem')}<span class="t" style="color:var(--ember)">${esc(t.aspect.name)}</span><span style="color:var(--muted)">${t.aspect.score}</span></div>` : ''}
        ${t.unique ? `<div class="aff">${icon('star')}<span class="t" style="color:var(--gold)">${esc(t.unique.name)}</span><span style="color:var(--muted)">${t.unique.score}</span></div>` : ''}
        ${(t.unknownLines || []).map((u) => `<div class="aff" style="color:var(--muted)">${icon('question')}<span class="t">${esc(u)}</span></div>`).join('')}
      </div>`)
      .join('');
    $('rLines').innerHTML = d.lines
      .map((l) => `<div class="rl">${swatch(l.c)}${swatch(l.b)}<span class="pos">${l.x},${l.y}</span><span class="tx">${esc(l.t)}</span></div>`)
      .join('');
  }

  // ---------------------------------------------------------------- settings tab
  function renderSettings() {
    const s = state.settings;
    const sw = (key) => `<button class="switch ${s[key] ? 'on' : ''}" data-key="${key}"></button>`;
    const vpick = VERDICT_ORDER.filter((v) => v !== 'unknown')
      .map((v) => {
        const meta = VERDICTS[v];
        const on = VERDICT_ORDER.indexOf(v) <= VERDICT_ORDER.indexOf(s.alertMin);
        return `<button class="${on ? 'on' : ''}" data-alert="${v}" style="color:${meta.color}" title="${meta.label}">${icon(meta.icon)}</button>`;
      })
      .join('');
    const test = VERDICT_ORDER.filter((v) => v !== 'unknown' && v !== 'trash')
      .map((v) => `<button class="on" data-test="${v}" style="color:${VERDICTS[v].color}" title="${VERDICTS[v].label}">${icon('play')}</button>`)
      .join('');
    const scales = [1, 1.5, 2].map((x) => `<button class="${Number(s.ocrScale) === x ? 'on' : ''}" data-scale="${x}">${x}×</button>`).join('');
    $('setGrid').innerHTML = `
      <div class="scell" title="Leitor no hover">${icon('eye')}<div class="grow"><span class="kbd">Alt+S</span></div>${sw('scanEnabled')}</div>
      <div class="scell" title="Card do item">${icon('tag')}<div class="grow"></div>${sw('popupEnabled')}</div>
      <div class="scell" title="Card também para lixo">${icon('x')}<div class="grow"></div>${sw('popupShowTrash')}</div>
      <div class="scell" title="Som">${icon('sound')}<div class="grow"><input id="sVol" type="range" min="0" max="1" step="0.05" value="${s.volume}" /><span class="valtag">${Math.round(s.volume * 100)}%</span></div>${sw('soundEnabled')}</div>
      <div class="scell" title="Tocar som a partir de">${icon('bolt')}<div class="grow"><div class="vpick">${vpick}</div></div></div>
      <div class="scell" title="Testar sons">${icon('play')}<div class="grow"><div class="vpick">${test}</div></div></div>
      <div class="scell" title="Escala do OCR">${icon('search')}<div class="grow"><div class="seg2">${scales}</div></div></div>
      <div class="scell" title="Espera do mouse parado">${icon('history')}<div class="grow"><input id="sRest" type="range" min="80" max="700" step="20" value="${s.restMs}" /><span class="valtag">${s.restMs} ms</span></div></div>
      <div class="scell" title="Atalhos"><div class="keys">
        <div class="keyrow">${icon('scan')}<span class="kbd">Alt+D</span></div>
        <div class="keyrow">${icon('eye')}<span class="kbd">Alt+S</span></div>
        <div class="keyrow">${icon('sound')}<span class="kbd">Alt+M</span></div>
        <div class="keyrow">${icon('eyeOff')}<span class="kbd">Alt+H</span></div>
      </div></div>
      <div class="scell" title="Itens equipados capturados">${icon('chest')}<div class="grow"><span class="valtag" style="text-align:left">${Object.keys(state.equipped || {}).length}</span></div><button class="ibtn danger" id="sEqClear" title="Esquecer todos">${icon('bin')}</button></div>
    `;
    $('setGrid').querySelectorAll('.switch').forEach((b) => (b.onclick = () => window.d4.updateSettings({ [b.dataset.key]: !s[b.dataset.key] })));
    $('setGrid').querySelectorAll('[data-alert]').forEach((b) => (b.onclick = () => window.d4.updateSettings({ alertMin: b.dataset.alert })));
    $('setGrid').querySelectorAll('[data-test]').forEach((b) => (b.onclick = () => playVerdict(b.dataset.test, s.volume)));
    $('setGrid').querySelectorAll('[data-scale]').forEach((b) => (b.onclick = () => window.d4.updateSettings({ ocrScale: Number(b.dataset.scale) })));
    $('sVol').onchange = (e) => window.d4.updateSettings({ volume: Number(e.target.value) });
    $('sVol').oninput = (e) => (e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`);
    $('sRest').onchange = (e) => window.d4.updateSettings({ restMs: Number(e.target.value) });
    $('sRest').oninput = (e) => (e.target.nextElementSibling.textContent = `${e.target.value} ms`);
    $('sEqClear').onclick = () => window.d4.clearEquipped(null);
  }

  // ---------------------------------------------------------------- main render
  function render() {
    if (!state) return;
    const dropsBtn = document.querySelector('.tabbtn[data-tab="drops"]');
    const fresh = state.history && state.history[0] && Date.now() - state.history[0].at < 15000;
    dropsBtn.innerHTML = icon(TAB_ICONS.drops) + (fresh ? '<span class="dot"></span>' : '');
    if (ui.tab === 'build') renderBuild();
    if (ui.tab === 'drops') renderDrops();
    if (ui.tab === 'sets') renderSets();
    if (ui.tab === 'import') renderImport();
    if (ui.tab === 'reader') renderReader();
    if (ui.tab === 'settings') renderSettings();
  }

  window.d4.onState((s) => {
    state = s;
    render();
  });
  window.d4.onDiag((d) => {
    lastScan = d;
    if (ui.tab === 'reader') renderReader();
  });
  window.d4.onHubTab((t) => t && switchTab(t));
  window.d4.onSound((p) => playVerdict(p.verdict, p.volume));

  window.d4.getState().then((s) => {
    state = s;
    switchTab(s.build ? 'build' : 'import');
  });
})();
