'use strict';

const path = require('path');
const { spawn } = require('child_process');

const D4_PROC_RX = /^Diablo IV/i;
const D4_TITLE_RX = /^Diablo IV$/i;

/**
 * Talks to win-helper.ps1 (one long-lived Windows PowerShell process): foreground window +
 * cursor, screen OCR with colour hints, and window focus. Commands are queued one at a time.
 */
class WinHelper {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.stopped = false;
    this.buffer = '';
    this.queue = [];
    this.pending = null;
  }

  start() {
    if (process.platform !== 'win32' || this.proc) return;
    this.stopped = false;
    const scriptPath = path.join(__dirname, 'win-helper.ps1');
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this._onStdout(chunk));
    this.proc.stderr.on('data', () => {});
    this.proc.on('exit', () => {
      this.proc = null;
      this.ready = false;
      this._flush(null);
      if (!this.stopped) setTimeout(() => !this.stopped && !this.proc && this.start(), 1500);
    });
  }

  stop() {
    this.stopped = true;
    this._flush(null);
    if (this.proc) {
      try { this.proc.stdin.write('EXIT\n'); } catch (_) {}
      try { this.proc.kill(); } catch (_) {}
      this.proc = null;
      this.ready = false;
    }
  }

  _flush(val) {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.resolve(val);
      this.pending = null;
    }
    while (this.queue.length) this.queue.shift().resolve(val);
  }

  _onStdout(chunk) {
    this.buffer += chunk;
    let nl = this.buffer.indexOf('\n');
    while (nl !== -1) {
      const line = this.buffer.slice(0, nl).replace(/\r$/, '');
      this.buffer = this.buffer.slice(nl + 1);
      nl = this.buffer.indexOf('\n');
      if (!line.trim()) continue;
      if (line.trim() === 'READY') {
        this.ready = true;
        this._drain();
        continue;
      }
      if (line.startsWith('RES:') && this.pending) {
        const cur = this.pending;
        this.pending = null;
        clearTimeout(cur.timer);
        cur.resolve(line.slice(4));
        this._drain();
      }
    }
  }

  _send(cmd, timeoutMs) {
    if (process.platform !== 'win32' || this.stopped) return Promise.resolve(null);
    if (!this.proc) this.start();
    return new Promise((resolve) => {
      this.queue.push({ cmd, timeoutMs, resolve });
      this._drain();
    });
  }

  _drain() {
    if (!this.ready || !this.proc || this.pending || !this.queue.length) return;
    const item = this.queue.shift();
    const cur = { resolve: item.resolve, timer: null };
    cur.timer = setTimeout(() => {
      if (this.pending === cur) {
        this.pending = null;
        item.resolve(null);
        this._drain();
      }
    }, item.timeoutMs);
    this.pending = cur;
    try {
      this.proc.stdin.write(`${item.cmd}\n`);
    } catch (_) {
      clearTimeout(cur.timer);
      this.pending = null;
      item.resolve(null);
      this._drain();
    }
  }

  /** Foreground window + cursor position (physical pixels). */
  async foreground() {
    const raw = await this._send('FG', 1000);
    if (!raw) return null;
    const p = raw.split('|');
    const processName = p[1] || '';
    const title = p.slice(8).join('|');
    return {
      hwnd: p[0] || '0',
      processName,
      cursor: { x: Number(p[2]) || 0, y: Number(p[3]) || 0 },
      rect: { x: Number(p[4]) || 0, y: Number(p[5]) || 0, w: (Number(p[6]) || 0) - (Number(p[4]) || 0), h: (Number(p[7]) || 0) - (Number(p[5]) || 0) },
      title,
      isD4: D4_PROC_RX.test(processName) || D4_TITLE_RX.test(title),
      isSelf: /^electron$/i.test(processName) || /^D4 (HUD|Build)/i.test(title)
    };
  }

  /** OCR of a screen rectangle. Returns { lines:[{t,x,y,w,h,c,b}], ms, ... } or null. */
  async scan(rect, { scale = 1, savePath = null } = {}) {
    const x = Math.round(rect.x);
    const y = Math.round(rect.y);
    const w = Math.max(16, Math.round(rect.w));
    const h = Math.max(16, Math.round(rect.h));
    const save = savePath ? savePath.replace(/\s/g, '_') : '-';
    const raw = await this._send(`SCAN ${x} ${y} ${w} ${h} ${Number(scale).toFixed(2)} ${save}`, 8000);
    if (!raw || raw.startsWith('ERR')) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  async focus(hwnd) {
    if (!hwnd || hwnd === '0') return false;
    return (await this._send(`FOCUS ${hwnd}`, 1000)) === 'OK';
  }
}

module.exports = { WinHelper, D4_PROC_RX };
