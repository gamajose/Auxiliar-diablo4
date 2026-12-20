'use strict';

(() => {
  const { icon, VERDICTS, playVerdict } = window.D4UI;
  const $ = (id) => document.getElementById(id);
  let state = null;

  $('btnVariant').innerHTML = icon('refresh');
  $('btnHub').innerHTML = icon('grid');

  function render() {
    if (!state) return;
    const s = state.settings;
    const b = state.build;
    $('bar').classList.toggle('locked', Boolean(s.locked));
    $('btnLock').innerHTML = icon(s.locked ? 'lock' : 'unlock');
    $('btnLock').classList.toggle('on', !s.locked);

    if (b) {
      const v = b.variants[state.variantIndex] || b.variants[0];
      $('buildName').textContent = b.name;
      $('variantName').textContent = v ? v.name : '';
      $('clsIcon').textContent = (b.className || '?').slice(0, 1);
      $('btnVariant').style.display = b.variants.length > 1 ? '' : 'none';
    } else {
      $('buildName').textContent = '—';
      $('variantName').textContent = '';
      $('clsIcon').innerHTML = icon('plus');
      $('btnVariant').style.display = 'none';
    }

    $('btnScan').innerHTML = icon(s.scanEnabled ? 'eye' : 'eyeOff');
    $('btnScan').classList.toggle('scan-on', Boolean(s.scanEnabled));
    $('btnScan').classList.toggle('pulse', Boolean(s.scanEnabled && state.scanner && state.scanner.active));
    $('btnScan').classList.toggle('off', !s.scanEnabled);

    $('btnSound').innerHTML = icon(s.soundEnabled ? 'sound' : 'mute');
    $('btnSound').classList.toggle('off', !s.soundEnabled);

    renderLast(state.scanner && state.scanner.lastResult);
  }

  function renderLast(r) {
    const chip = $('lastChip');
    if (!r) {
      chip.className = 'last empty';
      chip.innerHTML = icon('scan');
      return;
    }
    const v = VERDICTS[r.verdict] || VERDICTS.unknown;
    chip.className = `last v-${r.verdict}`;
    chip.style.borderColor = v.color;
    chip.innerHTML = `${icon(v.icon)}<span>${r.score}</span>`;
    chip.title = r.name || '';
  }

  $('btnBuild').onclick = () => window.d4.openHub(state && state.build ? 'build' : 'import');
  $('btnVariant').onclick = () => {
    if (!state || !state.build) return;
    window.d4.selectVariant((state.variantIndex + 1) % state.build.variants.length);
  };
  $('btnScan').onclick = () => window.d4.updateSettings({ scanEnabled: !state.settings.scanEnabled });
  $('btnSound').onclick = () => window.d4.updateSettings({ soundEnabled: !state.settings.soundEnabled });
  $('btnHub').onclick = () => window.d4.openHub(null);
  $('lastChip').onclick = () => window.d4.openHub('drops');
  $('btnLock').onclick = () => window.d4.setLocked(!state.settings.locked);

  window.d4.onState((s) => {
    state = s;
    render();
  });
  window.d4.onScanResult((r) => {
    if (!state) return;
    state.scanner = { ...(state.scanner || {}), lastResult: r };
    renderLast(r);
    const chip = $('lastChip');
    chip.style.setProperty('--flash', (VERDICTS[r.verdict] || VERDICTS.unknown).color);
    chip.classList.remove('flash');
    void chip.offsetWidth;
    chip.classList.add('flash');
  });
  window.d4.onSound((p) => playVerdict(p.verdict, p.volume));

  window.d4.getState().then((s) => {
    state = s;
    render();
  });
})();
